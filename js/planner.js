// Loop planner: designs candidate loops in many directions, fits each to the
// target distance, scores them against the runner's preferences and returns
// the best few distinct options.

import { HW, LIT } from './graph.js';
import { bearingName, bearingNameFine, haversine } from './geo.js';
import { buildCues } from './cues.js';

const BASE_COST = [0.85, 2.5, 1.0, 1.25, 1.6, 2.2, 6.0]; // by HW class (path, steps, local, tertiary, secondary, primary, trunk / no sidewalk)
const QUIET_COST = [0.7, 2.5, 0.95, 1.6, 2.4, 3.5, 8.0];
// A village (see Graph.village): the least significant ways first. Lanes, paths and service
// roads are cheap; the through-roads that cross the village (tertiary and up) cost like
// busy city arterials, so a loop uses one only for a necessary link or crossing.
const VILLAGE_COST = [0.8, 2.5, 0.95, 2.6, 3.4, 4.5, 8.0];
const COUNTRY_LANE_COST = 1.1; // an unpaved lane or track in country mode: a small road, not a trail
// A bare path with no surface tag (most likely a dirt trail) counts as three times its
// length, so it is only ever used when there is no made surface to run on at all.
export const ROUGH_COST = 3;
// After dark (prefs.dark) a lit street beats an unlit park path (Uri's decision, Nov 15,
// 2026): a way the map says has no street lighting loses everything the landscape gives
// it and counts as twice its length, so a quiet street (1.0) or a tertiary road (1.25) is
// taken before it (1.7), and only a primary road is worse. It also stops counting as
// landscape: the "landscape runs only" rule looks at the lit park paths and promenades.
export const UNLIT_COST = 2;
// The share of a run that counts as landscape: by day its park paths, boardwalks and
// promenades; after dark those of them the map does not say are unlit.
const landOf = (s) => s.landFrac ?? s.promFrac;

export function applyPreferences(g, { prefs = {}, terrain = 'any' }) {
  const table = g.village ? VILLAGE_COST : prefs.quiet ? QUIET_COST : BASE_COST;
  g.stopWeight = prefs.avoidStops === false ? 0 : 1; // avoid lights & crosswalks (on by default)
  for (let e = 0; e < g.m; e++) {
    let c = table[g.hw[e]];
    if (g.country?.[e] && !g.allowCountry) { g.costF[e] = g.costB[e] = Infinity; continue; } // unpaved roads and tracks: off in a town
    if (g.country?.[e]) c = COUNTRY_LANE_COST; // country mode: the lanes are the village's streets
    else if (g.rough[e]) c = BASE_COST[HW.PATH] * ROUGH_COST; // no landscape bonus can make a trail attractive
    else if (prefs.dark && g.lit?.[e] === LIT.NO) c *= UNLIT_COST; // after dark an unlit path is no landscape
    else {
      // Parks and waterfronts always pull the route in (more when asked for);
      // promenades, boardwalks and park paths most of all: they are the point of the app.
      c *= 1 - (prefs.green ? 0.5 : 0.25) * g.green[e];
      c *= 1 - (prefs.water ? 0.55 : 0.25) * g.water[e];
      c *= 1 - 0.3 * g.sea[e]; // the seaside beats a river bank or a lake shore
      c *= 1 - 0.45 * g.prom[e];
    }
    let f = c;
    let b = c;
    if (g.hasElevation && terrain !== 'any') {
      const grade = (g.z[g.eb[e]] - g.z[g.ea[e]]) / g.len[e];
      if (terrain === 'flat') {
        const k = 1 + 15 * Math.abs(grade);
        f *= k;
        b *= k;
      } else {
        // Hilly: reward climbing (whichever direction goes up).
        if (grade > 0) f *= Math.max(0.45, 1 - 10 * grade);
        else b *= Math.max(0.45, 1 + 10 * grade);
      }
    }
    g.costF[e] = f;
    g.costB[e] = b;
  }
}

// How much the seaside lifts a route: full credit once ~30% of it runs by the sea
// (a 10 km run with 3 km of beach promenade), so it beats a run along a river bank.
export function seaBoost(seaFrac) {
  return 1.2 * Math.min(1, seaFrac / 0.3);
}

function nodeAttrs(g) {
  if (g._nodeGreen) return;
  g._nodeGreen = new Float32Array(g.n);
  g._nodeWater = new Float32Array(g.n);
  g._nodeProm = new Float32Array(g.n);
  g._nodeSea = new Float32Array(g.n);
  for (let e = 0; e < g.m; e++) {
    for (const v of [g.ea[e], g.eb[e]]) {
      g._nodeGreen[v] = Math.max(g._nodeGreen[v], g.green[e]);
      g._nodeWater[v] = Math.max(g._nodeWater[v], g.water[e]);
      g._nodeSea[v] = Math.max(g._nodeSea[v], g.sea[e]);
      g._nodeProm[v] = Math.max(g._nodeProm[v], g.prom[e]);
    }
  }
}

const sleep = () => new Promise((r) => setTimeout(r, 0));

/**
 * @param g        Graph (preferences already applied with applyPreferences)
 * @param opts     { startXY: [x, y], distance: meters, prefs, terrain, count, bearings, onProgress }
 */
// ---- Where a run starts ----
// The run starts on the street of the address that was searched, at that street's point
// nearest the building (Uri, Dec 15, 2026: "I want it to be on the same route that was typed
// in the nearest point to the building itself"). The search service gives one point for an
// address, often the middle of the building; the street nearest that point may be the one
// behind it (Shenkin 50 lies 26 m from Melchett and 43 m from Shenkin), and a run from there
// went round the block to reach Shenkin. Google and Waze know each building's entrance; the
// open map rarely does, but the search names the street. A pin, a location or a link with no
// street, or a street the map does not show within START_STREET_M of the address, starts on
// the nearest street as before.
export const START_STREET_M = 300;
// One street name as it can be compared: small letters, no accents or points, and no word
// for "street" (the search writes "Shenkin", the map "Shenkin"; "Rue de Rivoli", "Rivoli").
const STREET_WORDS = /\b(street|st|road|rd|avenue|ave|boulevard|blvd|lane|ln|rehov|rechov|rue|via|calle|strasse|straße)\b|רחוב|רח'|שד'|שדרות/g;
export function streetKey(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(STREET_WORDS, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function placeStart(g, startXY, { street = null, filter, scoreFn }) {
  const nearest = g.nearest(startXY[0], startXY[1], { maxDist: 800, filter, scoreFn });
  const key = streetKey(street);
  if (!key || !g.edgeName || !g.names) return nearest;
  const named = new Set();
  g.names.forEach((n, id) => { if (n && (streetKey(n.name) === key || streetKey(n.local) === key)) named.add(id); });
  if (!named.size) return nearest;
  const onStreet = (i) => { for (let k = g.adjStart[i]; k < g.adjStart[i + 1]; k++) if (named.has(g.edgeName[g.adjEdge[k]])) return true; return false; };
  const typed = g.nearest(startXY[0], startXY[1], { maxDist: START_STREET_M, filter: (i) => filter(i) && onStreet(i), scoreFn });
  return typed >= 0 ? typed : nearest;
}

export async function planLoops(g, opts) {
  const { startXY, startStreet = null, distance: D, prefs = {}, terrain = 'any', count = 3, bearings = 10, onProgress } = opts;
  nodeAttrs(g);

  const maxComp = Math.max(...g.compSize);
  // The start goes on the street of the address searched (placeStart), else on the nearest
  // street or made path; a bare path (unknown surface) is used only when nothing better lies
  // within ~250 m more.
  const start = placeStart(g, startXY, {
    street: startStreet,
    filter: (i) => g.compSize[g.comp[i]] >= Math.min(300, maxComp * 0.5) && (g.allowCountry || !g.nodeCountryOnly?.[i]),
    scoreFn: (i, d) => d + (g.nodeRough[i] ? 250 : 0),
  });
  if (start < 0) throw new Error('No runnable paths found near the start point. Try moving the pin onto a street.');
  const comp = g.comp[start];

  const snapScore = (i, d) =>
    d - (prefs.green ? 160 * g._nodeGreen[i] : 0) - (prefs.water ? 160 * g._nodeWater[i] : 0) - 120 * g._nodeProm[i];
  const sx = g.x[start];
  const sy = g.y[start];

  // Two families of candidates: round loops in evenly spaced directions, and
  // loops stretched toward attractive places (water/parks) within reach.
  const jobs = [];
  for (let b = 0; b < bearings; b++) jobs.push({ bearing: (360 / bearings) * b, dir: b % 2 ? 1 : -1 });
  const anchors = findAnchors(g, { start, comp, D, prefs });
  for (const [k, anchor] of anchors.filter((a) => a.band === 0).entries()) {
    jobs.push({ anchor, dir: k % 2 ? 1 : -1 });
  }
  // Triangles through two attractive points, so the loop can run *along* a
  // river or park rather than just touching it.
  const pairs = [];
  const seenPairs = new Set();
  for (let i = 0; i < anchors.length; i++) {
    for (let j = 0; j < anchors.length; j++) {
      if (i === j || anchors[i].sector === anchors[j].sector) continue;
      const A = anchors[i];
      const B = anchors[j];
      const est = 1.25 * (A.d + B.d) + 1.05 * Math.hypot(A.dx - B.dx, A.dy - B.dy);
      const cross = A.dx * B.dy - A.dy * B.dx;
      if (cross < 0) continue; // each unordered pair once, in one direction
      const key = A.node + ':' + B.node;
      if (seenPairs.has(key) || A.node === B.node) continue;
      seenPairs.add(key);
      if (Math.abs(est - D) / D < 0.15) pairs.push({ pair: [A.node, B.node], est: Math.abs(est - D) });
    }
  }
  pairs.sort((p, q) => p.est - q.est);
  for (const p of pairs.slice(0, 20)) jobs.push(p);

  const candidates = [];
  for (let j = 0; j < jobs.length; j++) {
    const job = jobs[j];
    let cand;
    if (job.pair) {
      const route = routeThrough(g, [start, ...job.pair, start]);
      if (route) {
        const err = Math.abs(route.length - D) / D;
        if (err < 0.1) cand = { ...route, err };
      }
    } else {
      cand = fitLoop(g, { start, sx, sy, comp, D, snapScore, ...job });
    }
    if (cand) candidates.push(cand);
    onProgress?.((j + 1) / jobs.length);
    await sleep();
  }
  // A town hemmed in by sea, desert or a border (Eilat, say) may fit no round loop
  // of this size, while a long thin loop along its main axis fits fine: try those
  // before giving up on loops altogether.
  if (candidates.length < count) {
    for (let b = 0; b < bearings; b++) {
      const cand = fitLoop(g, { start, sx, sy, comp, D, snapScore, bearing: (360 / bearings) * b + 180 / bearings, dir: b % 2 ? 1 : -1, thin: true });
      if (cand) candidates.push(cand);
      await sleep();
    }
  }
  if (prefs.sights) {
    onProgress?.(1);
    candidates.push(...(await sightseeingTours(g, { start, comp, D })));
  }
  const outbacks = outAndBacks(g, { start, D, prefs, terrain });
  // Several out-and-backs on one promenade, for a long run a single one cannot keep on it
  // (a tour is ranked by its landmarks instead).
  const shuttles = prefs.sights ? [] : promenadeShuttles(g, { start, D, prefs, terrain });
  // Promenade loops: the scenic way out, then a different scenic way back (the other
  // bank of the river, the parallel park path) — a loop where a there-and-back was the
  // only landscape run before.
  candidates.push(...(await promenadeLoops(g, { start, D, prefs, terrain })));
  if (!candidates.length && !outbacks.length && !shuttles.length) {
    throw new Error("Couldn't build a route here. Try a shorter distance or another start point.");
  }

  for (const c of candidates) {
    c.stats = routeStats(g, c, D, prefs);
    c.score = scoreRoute(c.stats, prefs, terrain);
  }
  // A road with no sidewalk (an arterial, a country road) is for crossing a river, not for
  // running: loops with more of it than a crossing's worth (10%, and never more than 300 m
  // plus 2% of the distance, so a long run cannot hide 2 km of it) are dropped whenever
  // anything else exists; among the rest, the ones with the least of it come first.
  const trunkCap = (c) => Math.min(0.1 * c.stats.distance, 300 + 0.02 * D);
  const safe = candidates.filter((c) => c.stats.trunkFrac * c.stats.distance <= trunkCap(c));
  if (safe.length) candidates.splice(0, candidates.length, ...safe);
  else { const least = Math.min(...candidates.map((c) => c.stats.trunkFrac)); candidates.splice(0, candidates.length, ...candidates.filter((c) => c.stats.trunkFrac <= least + 0.03)); }
  candidates.sort((a, b) => b.score - a.score);

  // Option 1 is the promenade run: of every loop and there-and-back, the one with the
  // most promenade, boardwalk, park path and waterfront under its feet (loops win ties;
  // a there-and-back is fine when that is where the promenade is). Then the best
  // distinct loops fill the remaining slots, so the runner always gets `count` options.
  const chosen = [];
  const promenadeOf = (r) => {
    const s = r.stats;
    // With a landscape picked, that landscape counts as much as the promenade itself.
    const landscape = prefs.water ? s.waterFrac : prefs.green ? s.greenFrac : 0.5 * Math.max(s.waterFrac, s.greenFrac);
    // The seaside counts on top: when the beach is within reach, that is the run to offer,
    // even with a few plain kilometres to get there (Ramat Aviv: the Yarkon is 1 km
    // away, the sea 3 km — the beach promenade is the run).
    // After dark only the lit promenade counts, and what is unlit counts against the run:
    // the best-lit comes first.
    return landOf(s) + landscape + seaBoost(s.seaFrac) - (r.type === 'outback' ? (r.shuttle ? 0.12 : 0.08) : 0) - (prefs.dark ? 2.5 * (s.unlitFrac || 0) : 0);
  };
  const pool = [...candidates, ...outbacks, ...shuttles].filter((r) => r.stats.distErr <= 0.08);
  // Several out-and-backs on the promenade are the first card when that is what keeps most
  // of the run on it (Uri, Dec 4, 2026): SHUTTLE_SHARE of the run or more. Two different
  // out-and-backs are his preferred run of the kind (his own 24 km on the Tel Aviv
  // seafront): they come before one out-and-back run again unless that one has clearly
  // more promenade or seaside (ten points), and they lead unless a single out-and-back has
  // clearly more. One out-and-back run again has to beat running it once. A loop that is itself
  // mostly on the landscape, and nearly as much as they are, is the nicer run and stays first.
  const fit = shuttles.filter((sh) => pool.includes(sh) && landOf(sh.stats) >= SHUTTLE_SHARE);
  const two = fit.find((sh) => sh.shuttle.arms === 2);
  const one = fit.find((sh) => sh.shuttle.arms === 1);
  // (The seaside counts on top here too: a river bank both ways does not come before the seafront twice.)
  const worth = (r) => landOf(r.stats) + seaBoost(r.stats.seaFrac);
  const liked = two && (!one || worth(two) >= worth(one) - 0.1) ? two : one;
  const shuttle = liked && pool.every((r) => r === liked || r.shuttle
    || (r.type !== 'outback' ? landOf(r.stats) < SHUTTLE_SHARE || landOf(liked.stats) >= landOf(r.stats) + 0.08
      : landOf(liked.stats) >= landOf(r.stats) + (liked.shuttle.arms === 2 ? -0.1 : 0.03))) ? liked : null;
  const leads = !!shuttle;
  // Landscape runs only: when any run keeps LANDSCAPE_SHARE of its length on park paths,
  // boardwalks and promenades, nothing else is offered — a run that is 80% streets is no
  // fun, even if it touches the beach. Fewer than `count` options is fine then.
  const scenicPool = prefs.sights ? [] : pool.filter((r) => landOf(r.stats) >= LANDSCAPE_SHARE).sort((a, b) => promenadeOf(b) - promenadeOf(a));
  if (scenicPool.length) {
    if (leads) chosen.push(shuttle);
    for (const limit of [0.5, 0.7]) {
      for (const r of scenicPool) {
        if (chosen.length >= count) break;
        if (!chosen.includes(r) && chosen.every((o) => overlap(g, r, o) < limit)) chosen.push(r);
      }
    }
    await refitToDistance(g, chosen, { D, prefs, terrain });
    return finish(g, chosen, start, prefs);
  }
  const promenade = pool.slice().sort((a, b) => promenadeOf(b) - promenadeOf(a))[0];
  if (promenade && promenadeOf(promenade) >= 0.25 && !prefs.sights) chosen.push(promenade); // a tour is ranked by its landmarks instead
  // Distinct options: never two routes that share 90% of their streets.
  for (const limit of [0.45, 0.7, 0.9]) {
    for (const c of candidates) {
      if (chosen.length >= count) break;
      if (chosen.includes(c)) continue;
      if (chosen.every((o) => overlap(g, c, o) < limit)) chosen.push(c);
    }
  }
  for (const o of outbacks) {
    if (chosen.length >= count) break;
    if (!chosen.includes(o) && chosen.every((c) => overlap(g, o, c) < 0.7)) chosen.push(o);
  }
  if (!chosen.length) chosen.push(...outbacks.slice(0, count));
  // Order: the promenade run first, then by score.
  chosen.sort((a, b) => (chosen[0] === promenade && (a === promenade || b === promenade) ? (a === promenade ? -1 : 1) : b.score - a.score));
  await refitToDistance(g, chosen, { D, prefs, terrain });
  return finish(g, chosen, start, prefs);
}

// ---- The last fit to the distance ----
// The runner asked for a distance, and the card should say that distance (Uri, Dec 14,
// 2026: "it sometimes shows too much kilometres or not enough"). The candidates are fitted
// roughly, many of them and fast; the two or three that become cards are fitted again
// here, to within FIT_GOAL of the distance. An out-and-back moves its turnaround along
// its own way (`slide`). A loop changes one stretch of itself (reshaped): the whole loop
// made larger or smaller would not do, as its far points snap to the most scenic street
// for hundreds of metres around, so a size 3% up changes nothing or adds a kilometre.
// Which routes are offered and in what order is settled before this, so the landscape
// rules do not move; and a fitted route replaces its card only when it is as good a run:
// nearly as much of it on the landscape (FIT_LAND_COST), all of the landscape the runner
// picked (green, water, quiet streets; flat or hilly), no more busy street, road without
// a sidewalk or traffic light, no more of it run twice, as different from the other
// cards, and with every landmark of a tour. One traffic light more is allowed only when
// that is what brings the run to the distance (FIT_GOAL), and when no way without it
// does (Uri, Dec 15, 2026: "if and only if it is only one more that gives the exact
// distance I permit it").
export const FIT_GOAL = 0.01;
// An out-and-back's turnaround can stand anywhere along a street: it is moved when the run
// is more than this off the distance (Uri, Dec 15, 2026).
export const OUTBACK_FIT_M = 10;
// What the right distance may cost: this much of the run's share on the landscape, and
// never the landscape run itself (a route with LANDSCAPE_SHARE of it keeps that).
const FIT_LAND_COST = 0.05;

async function refitToDistance(g, chosen, { D, prefs, terrain }) {
  for (let at = 0; at < chosen.length; at++) {
    const r = chosen[at];
    // Several out-and-backs on a promenade are laid out to the metre, or run a promenade
    // end to end that is a little short: neither is for refitting.
    // An out-and-back is moved to the metre (OUTBACK_FIT_M): only its turnaround moves.
    if (r.shuttle || !r.edges?.length) continue;
    if (r.slide ? Math.abs(r.length - D) <= OUTBACK_FIT_M : r.stats.distErr <= FIT_GOAL) continue;
    await sleep(); // a card's fit is a hundred searches or more: the page breathes between cards
    const others = chosen.filter((o) => o !== r);
    const was = r.stats;
    const asked = ['green', 'water', 'quiet'].filter((k) => prefs[k]).map((k) => `${k}Frac`);
    // `light`: one traffic light more than the card had is allowed (see take). `trimmed`: the
    // same way, only turning back earlier: every metre of it was in the card, so its shares
    // are not what is paid (a waterfront run shortened at its far end has a little less
    // waterfront); only a landscape run stays one.
    const asGood = (s, c, light = false, trimmed = false) =>
      (trimmed || landOf(s) >= landOf(was) - FIT_LAND_COST) && (landOf(was) < LANDSCAPE_SHARE || landOf(s) >= LANDSCAPE_SHARE)
      // A landscape the runner picked is not what the distance is paid with; nor are busy streets.
      && (trimmed || asked.every((k) => s[k] >= was[k] - 0.005)) && s.busyFrac <= was.busyFrac + 0.03
      && s.trunkFrac * s.distance <= was.trunkFrac * was.distance + 10
      && s.roughFrac <= Math.max(0.1, was.roughFrac) && s.repeatFrac <= was.repeatFrac + 0.03
      && (s.unlitFrac || 0) <= (was.unlitFrac || 0) + 0.02 && s.signals <= was.signals + (light ? 1 : 0) && s.crossings <= was.crossings + 2
      // A flat run asked for stays as flat, a hilly one as hilly.
      && (terrain !== 'flat' || s.gainPerKm <= was.gainPerKm + 1) && (terrain !== 'hilly' || s.gainPerKm >= was.gainPerKm - 1)
      && (!prefs.sights || s.sightsValue >= was.sightsValue)
      && others.every((o) => overlap(g, c, o) < Math.max(0.7, overlap(g, r, o) + 0.05));
    let best = r;
    const tried = []; // every route the fit made, for the second look with one light more
    const take = (made, light = false, trimmed = false) => {
      if (!light) tried.push(made);
      const c = { ...r, ...made };
      c.stats = routeStats(g, c, D, prefs);
      if (c.stats.distErr >= best.stats.distErr || !asGood(c.stats, c, light, trimmed)) return false;
      if (light && c.stats.distErr > FIT_GOAL) return false; // one light more only for the distance itself
      c.score = scoreRoute(r.type === 'outback' ? { ...c.stats, repeatFrac: 0 } : c.stats, prefs, terrain);
      best = c;
      return true;
    };
    if (r.slide) {
      // Each way tried; the nearest the distance that passes is kept (a straight-on one first
      // where two reach it).
      for (const made of r.slide(D / 2)) take(made, false, made.length < r.length);
    } else if (r.type !== 'outback') {
      for (let pass = 0; pass < 2 && best.stats.distErr > FIT_GOAL; pass++) {
        const from = best;
        for (const made of reshaped(g, from, D)) if (take(made)) break;
        if (best === from) break;
      }
    }
    // Not at the distance without a light more: the routes already made are looked at once
    // more, and the nearest that reaches the distance with exactly one light more is taken.
    if (best.stats.distErr > FIT_GOAL) {
      tried.sort((p, q) => Math.abs(p.length - D) - Math.abs(q.length - D));
      for (const made of tried) if (take(made, true)) break;
    }
    // What the card was before its fit, for the tests (a leading _ is not saved with a route).
    if (best !== r) best._fitFrom = { signals: was.signals, distance: was.distance };
    chosen[at] = best;
  }
}

// A loop nearer the distance by one change: where it is too long, the short way between
// two of its points instead of the stretch between them; where it is too short, another
// way round a stretch. Every 2% along the loop, stretches of three lengths are tried; the
// rest of the loop costs four times over while a way is searched, as when the loop was
// made (routeThrough), so the new stretch does not run on it twice. Returns the routes
// that come nearer the distance, nearest first, twelve at most; [] when no change does.
function reshaped(g, r, D) {
  const { nodes, edges } = r;
  const n = nodes.length;
  const along = new Float64Array(n);
  for (let i = 1; i < n; i++) along[i] = along[i - 1] + g.len[edges[i - 1]];
  const total = along[n - 1];
  const longer = total < D; // the loop has to grow
  const miss = Math.abs(D - total);
  const spans = (longer ? [1.5, 3, 6] : [2, 4, 8]).map((f) => Math.min(total / 3, Math.max(300, f * miss)));
  const price = new Map();
  for (const e of edges) if (!price.has(e)) price.set(e, g.penalty[e]);
  for (const [e, p] of price) g.penalty[e] = 4 * p;
  const ways = [];
  let i = 0;
  for (let k = 0; k < 48; k++) {
    while (i < n - 2 && along[i] < (k * total) / 48) i++;
    let j = i;
    for (const span of spans) {
      while (j < n - 1 && along[j] - along[i] < span) j++;
      if (along[j] - along[i] < span || nodes[i] === nodes[j]) break;
      // The short way may use the stretch's own streets; another way round may not.
      if (!longer) for (let m = i; m < j; m++) g.penalty[edges[m]] = price.get(edges[m]);
      const way = g.shortestPath(nodes[i], nodes[j]);
      if (!longer) for (let m = i; m < j; m++) g.penalty[edges[m]] = 4 * price.get(edges[m]);
      if (way) ways.push({ i, j, way });
    }
  }
  for (const [e, p] of price) g.penalty[e] = p;
  // Each change joined up and measured as it would be run: a street run out and straight
  // back again is taken out (... X Y X ... -> ... X ...), which can undo a good deal more
  // than the stretch where the new way doubles back along the loop.
  const routes = [];
  const seen = new Set();
  for (const { i: a, j: b, way } of ways) {
    const stack = [];
    for (const v of [...nodes.slice(0, a), ...way.nodes, ...nodes.slice(b + 1)]) {
      if (stack.length >= 2 && stack[stack.length - 2] === v) stack.pop();
      else if (stack[stack.length - 1] !== v) stack.push(v);
    }
    if (stack.length < 4 || stack[0] !== nodes[0] || stack[stack.length - 1] !== nodes[n - 1]) continue;
    const made = { nodes: stack, edges: [], length: 0 };
    for (let m = 0; m + 1 < stack.length; m++) {
      const e = g.edgeBetween(stack[m], stack[m + 1]);
      made.edges.push(e);
      made.length += g.len[e];
    }
    if (Math.abs(made.length - D) > miss - 1 || seen.has(Math.round(made.length))) continue;
    seen.add(Math.round(made.length));
    routes.push(made);
  }
  return routes.sort((p, q) => Math.abs(p.length - D) - Math.abs(q.length - D)).slice(0, 12);
}

// A run is a landscape run when this share of it is park path, boardwalk or promenade.
export const LANDSCAPE_SHARE = 0.6;

function finish(g, chosen, start, prefs) {
  const out = chosen.map((c) => describe(g, c, start, prefs));
  // A route is named for a place on the map when the map names one (see placeNameChoices):
  // the first of its names that no earlier route of this search has taken; when all are
  // taken (two loops along one river), its first name with the direction it heads in.
  // Where the map names nothing, the compass name stands, kept distinct by a finer
  // direction, then a suffix.
  const used = new Set();
  out.forEach((r, i) => {
    const choices = placeNameChoices(g, chosen[i], r, start);
    let pick = choices.find((c) => !used.has(c.name));
    for (const heading of choices.length && !pick ? [bearingName(r.heading), bearingNameFine(r.heading)] : []) {
      if (!pick && !used.has(`${choices[0].name} (${heading})`)) pick = { name: `${choices[0].name} (${heading})`, local: `${choices[0].local} (${heading})` };
    }
    if (pick) {
      r.name = pick.name;
      if (pick.local !== pick.name) r.nameLocal = pick.local; // the same name with the places as written locally (shown in Hebrew)
    } else {
      if (used.has(r.name)) r.name = `${r.theme} to the ${bearingNameFine(r.heading)}`;
      if (used.has(r.name)) r.name += ' (alt)';
    }
    used.add(r.name);
  });
  return out;
}

// ---- Names by place ----
// A traveller cannot find "southwest" on the map, but can find the marina, the park and
// the river (Uri, Nov 27, 2026). A park or a water names a route when it carries a
// quarter of it, the same share the theme asks of park paths and waterfront.
const NAME_SHARE = 0.25;
// A place within 150 m of the far end is where the run goes "to"; one passed up to 600 m
// before it (and never more than 30% of the way back) is a place the run goes "past".
const NAME_TO_M = 150;
const NAME_PAST_M = 600;
// A run shorter than this from start to far end goes nowhere worth naming.
const NAME_MIN_REACH_M = 400;

// What a planned route does among the named places of the map: the park and the water
// that carry most of it, the places at its far end (best first) and the places passed
// shortly before it, and the lakes it goes round. null when the map names nothing.
function routePlaces(g, route, start) {
  const P = g.places;
  if (!P || !P.list.length || !route.edges?.length) return null;
  const L = P.list;
  let total = 0;
  const parks = new Map();
  const waters = new Map();
  for (const e of route.edges) {
    total += g.len[e];
    if (g.parkName[e] >= 0) parks.set(g.parkName[e], (parks.get(g.parkName[e]) || 0) + g.len[e]);
    if (g.waterName[e] >= 0) waters.set(g.waterName[e], (waters.get(g.waterName[e]) || 0) + g.len[e]);
  }
  const top = (m) => {
    let best = -1;
    for (const [id, len] of m) if (len / total >= NAME_SHARE && (best < 0 || len > m.get(best))) best = id;
    return best;
  };
  // The far end: the turnaround of an out-and-back, the point of a loop furthest from the start.
  const sx = g.x[start];
  const sy = g.y[start];
  const from = (v) => Math.hypot(g.x[v] - sx, g.y[v] - sy);
  let far = route.type === 'outback' && route.turnaround != null ? route.turnaround : start;
  if (far === start) for (const v of route.nodes) if (from(v) > from(far)) far = v;
  const reach = from(far);
  const fx = g.x[far];
  const fy = g.y[far];
  // A place at the start as well is not where the run goes.
  const atStart = new Set(P.near(sx, sy, 1.5).map((c) => c.id));
  const ends = reach >= NAME_MIN_REACH_M ? P.near(fx, fy).filter((c) => !atStart.has(c.id)) : [];
  // On the outer half of the way: a marina, a great sight, a stadium, a lake, or a park of
  // some size (2.5 hectares). Not a garden, and not a neighbourhood, whose label is not a spot.
  const passed = new Map();
  if (reach >= NAME_MIN_REACH_M) {
    for (const v of route.nodes) {
      if (from(v) < Math.max(NAME_MIN_REACH_M, 0.5 * reach)) continue;
      const toFar = Math.hypot(g.x[v] - fx, g.y[v] - fy);
      if (toFar > NAME_PAST_M) continue;
      for (const c of P.near(g.x[v], g.y[v], 0.6)) {
        const k = L[c.id].kind;
        if (k === 'district' || (k === 'park' && L[c.id].cells < 40) || atStart.has(c.id)) continue;
        if (!passed.has(c.id) || toFar < passed.get(c.id)) passed.set(c.id, toFar);
      }
    }
  }
  const known = new Set(ends.map((c) => c.id));
  const rest = [...passed].filter(([id]) => !known.has(id)).sort((a, b) => a[1] - b[1]);
  for (const [id, d] of rest) if (d <= NAME_TO_M) ends.push({ id, score: 1 });
  const past = rest.filter(([, d]) => d > NAME_TO_M && d <= Math.max(300, Math.min(NAME_PAST_M, 0.3 * reach))).map(([id]) => ({ id }));
  // A lake whose label lies inside the line of a loop is a lake the loop goes round.
  const around = new Set();
  if (route.type !== 'outback') {
    for (const q of P.points) {
      if (q.kind !== 'lake') continue;
      let inside = false;
      for (let i = 0, j = route.nodes.length - 1; i < route.nodes.length; j = i++) {
        const xi = g.x[route.nodes[i]], yi = g.y[route.nodes[i]], xj = g.x[route.nodes[j]], yj = g.y[route.nodes[j]];
        if (yi > q.y !== yj > q.y && q.x < ((xj - xi) * (q.y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) around.add(q.id);
    }
  }
  return { park: top(parks), water: top(waters), ends, past, around };
}

// "Along the Spree", but "along La Seine" and "along Lake Bled": a river takes the article
// unless its name brings one.
const NAME_OWN_ARTICLE = /^(the|la|le|les|el|los|las|il|lo|der|die|das|de|het|rio|río)\s|^l'/i;

/**
 * The names a route could carry, best first, as [{ name, local }] (`local` = the same
 * name with each place as it is written locally). Empty when the map names nothing the
 * route does, and for one-way runs, which are named for their finish already.
 *   out and back: "Along the sea to Tel-Aviv Marina and back", "Along the Spree to
 *     Kleiner Tiergarten and back", "Through Hyde Park and back", "Out & back to Old Mill";
 *     "past" for a place shortly before the far end.
 *   several out-and-backs: two different ones for both far ends, "Along the sea to Jaffa
 *     Port and to Tel-Aviv Port and back"; one run again, "... and back, twice".
 *   loop: "Loop through Hyde Park", "Loop along the Spree", "Loop around Lake Bled",
 *     else the theme and the place at its far point: "Seaside loop to Tel-Aviv Marina".
 * finish() adds the direction in brackets when two routes would carry one name.
 */
export function placeNameChoices(g, route, r, start) {
  if (r.type !== 'outback' && r.type !== 'loop') return [];
  const rp = routePlaces(g, route, start);
  if (!rp) return [];
  const L = g.places.list;
  const out = [];
  let add = (tpl, ...ids) => {
    const fill = (key) => tpl.replace(/\{(\d)\}/g, (_, k) => L[ids[k]][key]);
    out.push({ name: fill('name'), local: fill('local') });
  };
  const { park, water } = rp;
  const along = water < 0 ? '' : L[water].kind === 'river' && !NAME_OWN_ARTICLE.test(L[water].name) ? 'along the {0}' : 'along {0}';
  const Along = along && 'A' + along.slice(1);
  const theme = r.theme;
  const sights = /^Sightseeing/.test(theme);
  if (r.type === 'outback') {
    // By a named river or lake the name says which, also where the theme says "sea": the
    // Tagus at Lisbon is sea to the map.
    const sea = / along the sea$/.test(theme);
    const wet = sea || / along the water$/.test(theme);
    const green = / through the green$/.test(theme);
    const carrier = wet && water >= 0 ? water : green && park >= 0 ? park : -1;
    const how = (verb, id) => {
      if (sights) add(`Sightseeing out & back ${verb} {0}`, id);
      else if (wet && water >= 0) add(`${Along} ${verb} {1} and back`, water, id);
      else if (wet) add(`Along the ${sea ? 'sea' : 'water'} ${verb} {0} and back`, id);
      else if (green && park >= 0) add(`Through {0} ${verb} {1} and back`, park, id);
      else if (green) add(`Through the green ${verb} {0} and back`, id);
      else add(`Out & back ${verb} {0}`, id);
    };
    const others = (list) => list.filter((c) => c.id !== carrier).slice(0, 2);
    // Two different out-and-backs are named for both far ends, in running order: "Along
    // the sea to Jaffa Port and to Tel-Aviv Port and back". With one end unnamed, for what
    // they run along; describe() says "both ways" where the map names nothing.
    if (route.shuttle?.arms === 2) {
      const ends = route.shuttle.tips.map((tip) => {
        const p = tip === route.turnaround ? rp : routePlaces(g, { ...route, turnaround: tip }, start);
        const to = p && others(p.ends)[0];
        const past = p && others(p.past)[0];
        return to ? ['to', to.id] : past ? ['past', past.id] : null;
      });
      if (ends[0] && ends[1] && ends[0][1] !== ends[1][1]) {
        const [[v1, a], [v2, b]] = ends;
        if (wet && water >= 0) add(`${Along} ${v1} {1} and ${v2} {2} and back`, water, a, b);
        else if (wet) add(`Along the ${sea ? 'sea' : 'water'} ${v1} {0} and ${v2} {1} and back`, a, b);
        else if (green && park >= 0) add(`Through {0} ${v1} {1} and ${v2} {2} and back`, park, a, b);
        else if (green) add(`Through the green ${v1} {0} and ${v2} {1} and back`, a, b);
        else add(`Out & back ${v1} {0} and ${v2} {1}`, a, b);
      }
      if (wet && water >= 0) add(`${Along} and back, both ways`, water);
      if (green && park >= 0) add('Through {0} and back, both ways', park);
      return out;
    }
    // One out-and-back run again says how often: "... to Tel-Aviv Marina and back, twice".
    const again = route.shuttle ? `, ${timesText(route.shuttle.rounds)}` : '';
    if (again) {
      const plain = add;
      add = (tpl, ...ids) => plain(tpl + again, ...ids);
    }
    for (const c of others(rp.ends)) how('to', c.id);
    if (!sights && wet && water >= 0) add(`${Along} and back`, water);
    if (!sights && green && park >= 0) add('Through {0} and back', park);
    for (const c of others(rp.past)) how('past', c.id);
  } else {
    const plain = /^Hilly /.test(theme) ? 'Hilly loop' : 'Loop';
    const isPark = /park loop$/i.test(theme);
    const isWater = /(waterfront|seaside) loop$/i.test(theme);
    const byPark = () => {
      if (park >= 0 && !sights) add(`${isPark ? plain : theme} through {0}`, park);
    };
    const byWater = () => {
      if (water < 0 || sights) return;
      add(`${isWater ? plain : theme} ${rp.around.has(water) ? 'around {0}' : along}`, water);
    };
    // A waterfront loop is named for its water first, any other for its park first.
    if (isWater) { byWater(); byPark(); } else { byPark(); byWater(); }
    // "Park loop to Central Park" says park twice: "Loop to Central Park".
    const lead = (id) => (isPark && L[id].kind === 'park' ? plain : theme);
    for (const c of rp.ends.slice(0, 2)) add(`${lead(c.id)} to {0}`, c.id);
    for (const c of rp.past.slice(0, 2)) add(`${lead(c.id)} past {0}`, c.id);
  }
  return out;
}

// There-and-back routes: follow the most scenic path out to a turnaround point
// at half the distance, then return the same way. Uses one full Dijkstra tree
// (preference-weighted), measuring real length and scenic length along it.
function outAndBacks(g, { start, D, prefs, terrain, count = 3 }) {
  const { order, prevArc } = g.shortestTree(start);
  const L = new Float64Array(g.n);
  const S = new Float64Array(g.n);
  const Sea = new Float64Array(g.n);
  const half = D / 2;
  const cands = [];
  for (const u of order) {
    if (u === start) continue;
    const e = g.adjEdge[prevArc[u]];
    const p = g.other(e, u);
    L[u] = L[p] + g.len[e];
    S[u] = S[p] + g.len[e] * scenicOf(g, e, prefs);
    Sea[u] = Sea[p] + g.len[e] * g.sea[e];
    if (Math.abs(L[u] - half) <= 0.0125 * D) cands.push(u);
  }
  // Most scenic first; a turnaround on the seaside ranks above any river or park bank.
  const rank = (u) => S[u] / L[u] + seaBoost(Sea[u] / L[u]);
  cands.sort((a, b) => rank(b) - rank(a));
  const parent = (v) => g.other(g.adjEdge[prevArc[v]], v);
  const wayTo = (u) => {
    const out = [u];
    while (out[out.length - 1] !== start) out.push(parent(out[out.length - 1]));
    return out.reverse(); // start ... u
  };
  // Out along `out` (start ... the last junction or bend before the turnaround) and back the
  // same way. `part`: the turnaround stands `m` metres along the street from that last point
  // (edge `e`, towards node `to`), between two junctions (see turnPart).
  const thereAndBack = (out, part = null) => {
    const nodes = out.concat(out.slice(0, -1).reverse());
    const edges = [];
    let length = 0;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const e = g.edgeBetween(nodes[i], nodes[i + 1]);
      edges.push(e);
      length += g.len[e];
    }
    const route = { nodes, edges, length, type: 'outback', turnaround: out[out.length - 1], turnIdx: out.length - 1 };
    if (part) { route.part = part; route.length += 2 * part.m; }
    return route;
  };

  const picked = [];
  const sectorsUsed = new Set();
  for (const u of cands) {
    if (picked.length >= count) break;
    const sector = Math.round(
      ((Math.atan2(g.x[u] - g.x[start], g.y[u] - g.y[start]) * 180) / Math.PI + 360) / 45,
    ) % 8;
    if (sectorsUsed.has(sector)) continue;
    const route = thereAndBack(wayTo(u));
    // slide: the same way out with its turnaround exactly `reach` metres from the start
    // (Uri, Dec 15, 2026: "you can always turn around a bit earlier ... if the route after
    // the turnaround point continues, no reason not to continue a bit"): back along it when
    // the scenic point lies past that, on along the same street when it lies short, the
    // turnaround between two junctions where need be. For the last fit of a card
    // (refitToDistance). The ways to try, best first: [] when the turnaround cannot move.
    route.slide = (reach) => {
      // Back along the way out to the point at `reach`, or on along the way the planner
      // mapped beyond `u` (around a corner if need be) to it: within a metre of a junction
      // the junction is the turnaround.
      const at = (a, v) => {
        const part = turnPart(g, a, v, reach - L[a]);
        return part ? thereAndBack(wayTo(a), part) : thereAndBack(wayTo(reach - L[a] < 1 ? a : v));
      };
      if (L[u] >= reach) {
        let v = u;
        while (parent(v) !== start && L[parent(v)] > reach) v = parent(v);
        return [at(parent(v), v)];
      }
      const ways = [];
      // Straight on along the same street first, as a runner would.
      const on = streetOn(g, wayTo(u), reach - L[u]);
      if (on) ways.push(thereAndBack(on.out, on.part));
      // Then the planner's own way on past u: of the stretches it maps through the point at
      // `reach`, the most scenic; where none reaches that far, its furthest point.
      // What lies beyond u, in one pass: the tree's order puts every point after the one it
      // is reached from.
      const beyond = new Uint8Array(g.n);
      beyond[u] = 1;
      let best = null;
      let furthest = null;
      for (const w of order) {
        if (w === start || w === u) continue;
        const pw = parent(w);
        if (!beyond[pw]) continue;
        beyond[w] = 1;
        if (L[pw] <= reach && L[w] >= reach) { if (!best || rank(w) > rank(best[1])) best = [pw, w]; }
        else if (L[w] < reach && (!furthest || L[w] > L[furthest])) furthest = w;
      }
      if (best) ways.push(at(best[0], best[1]));
      else if (furthest) ways.push(thereAndBack(wayTo(furthest)));
      return ways;
    };
    if (picked.some((o) => overlap(g, route, o) > 0.5)) continue;
    route.stats = routeStats(g, route, D, prefs);
    if (route.stats.roughFrac > 0.1 || route.stats.trunkFrac > 0.1) continue; // not a there-and-back on a trail of unknown surface or along an arterial
    route.score = scoreRoute({ ...route.stats, repeatFrac: 0 }, prefs, terrain);
    sectorsUsed.add(sector);
    picked.push(route);
  }
  return picked;
}

// A turnaround `m` metres along the street from node `from` towards node `to`: null when it
// falls (within a metre) on one of the two, which are turnarounds as they are.
function turnPart(g, from, to, m) {
  const e = g.edgeBetween(from, to);
  if (m < 1 || g.len[e] - m < 1) return null;
  return { e, from, to, m };
}

// A way out that goes on `more` metres past its end, along the same street: at each junction
// the way that carries the street's name on, else the straightest, never back, never onto a
// way the planner may not use (a road with no sidewalk, a trail of unknown surface, a way
// switched off), never round onto itself. { out, part }: the way out to the last junction or
// bend, and the turnaround part-way along the next stretch; null when the street ends at once.
function streetOn(g, out, more) {
  const on = out.slice();
  const used = new Set(on);
  let left = more;
  for (let steps = 0; steps < 60; steps++) {
    const cur = on[on.length - 1];
    const prev = on[on.length - 2];
    const inE = g.edgeBetween(prev, cur);
    const inName = g.edgeName?.[inE] ?? -1;
    const hin = Math.atan2(g.x[cur] - g.x[prev], g.y[cur] - g.y[prev]);
    let best = null;
    for (let k = g.adjStart[cur]; k < g.adjStart[cur + 1]; k++) {
      const e = g.adjEdge[k];
      const w = g.adjNode[k];
      if (e === inE || used.has(w) || g.arcCost(k) === Infinity || g.hw[e] === HW.TRUNK || g.rough[e]) continue;
      let turn = Math.abs(Math.atan2(g.x[w] - g.x[cur], g.y[w] - g.y[cur]) - hin);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      if (turn > (50 * Math.PI) / 180) continue; // a corner is not the street going on
      const score = (inName >= 0 && g.edgeName[e] === inName ? 0 : 1) * 10 + turn;
      if (!best || score < best.score) best = { w, e, score };
    }
    if (!best) break; // the street ends here
    if (g.len[best.e] >= left) {
      const part = turnPart(g, cur, best.w, left);
      return part || g.len[best.e] - left >= 1 ? { out: on, part } : { out: [...on, best.w], part: null };
    }
    left -= g.len[best.e];
    on.push(best.w);
    used.add(best.w);
  }
  return on.length > out.length ? { out: on, part: null } : null;
}

// Loops made of a scenic leg out (the out-and-back tree) and a different way back:
// turnarounds a little short of half the distance, in every direction, the outbound
// edges priced ×4 for the return. Kept when the loop fits the distance, repeats little
// and stays a landscape run (LANDSCAPE_SHARE of promenade / park path).
async function promenadeLoops(g, { start, D, prefs, terrain, perSector = 3, maxLoops = 4 }) {
  const { order, prevArc } = g.shortestTree(start);
  const L = new Float64Array(g.n);
  const S = new Float64Array(g.n);
  const Sea = new Float64Array(g.n);
  const bySector = new Map();
  for (const u of order) {
    if (u === start) continue;
    const e = g.adjEdge[prevArc[u]];
    const p = g.other(e, u);
    L[u] = L[p] + g.len[e];
    S[u] = S[p] + g.len[e] * scenicOf(g, e, prefs);
    Sea[u] = Sea[p] + g.len[e] * g.sea[e];
    // The way back is usually a little longer than the way out (it is the second choice).
    if (L[u] < 0.4 * D || L[u] > 0.5 * D) continue;
    if (S[u] / L[u] < LANDSCAPE_SHARE) continue; // only a scenic leg out can make a landscape loop
    const sector = Math.round(((Math.atan2(g.x[u] - g.x[start], g.y[u] - g.y[start]) * 180) / Math.PI + 360) / 45) % 8;
    if (!bySector.has(sector)) bySector.set(sector, []);
    bySector.get(sector).push(u);
  }
  const rank = (u) => S[u] / L[u] + seaBoost(Sea[u] / L[u]);
  const loops = [];
  // Each way back is a full path search on a big graph (a few seconds in a big city, and
  // worth it: a landscape loop beats a fast answer through the streets): best directions
  // first, a few tries each, turnarounds nearest 0.46·D among the top-ranked so the loop
  // fits the distance.
  for (const us of bySector.values()) us.sort((a, b) => rank(b) - rank(a));
  const sectors = [...bySector.values()].sort((a, b) => rank(b[0]) - rank(a[0]));
  for (const us of sectors) {
    const top = us.slice(0, 8).sort((a, b) => Math.abs(L[a] - 0.46 * D) - Math.abs(L[b] - 0.46 * D));
    us.splice(0, us.length, ...top);
    let tried = 0;
    const triedAt = [];
    for (let k = 0; k < us.length && tried < perSector; k++) {
      const u = us[k];
      // Spread the tries along the leg: skip turnarounds within 5% of D of one already tried.
      if (triedAt.some((lv) => Math.abs(lv - L[u]) < 0.05 * D)) continue;
      tried++;
      triedAt.push(L[u]);
      const out = [u];
      while (out[out.length - 1] !== start) out.push(g.other(g.adjEdge[prevArc[out[out.length - 1]]], out[out.length - 1]));
      out.reverse();
      const outEdges = [];
      for (let i = 0; i + 1 < out.length; i++) outEdges.push(g.edgeBetween(out[i], out[i + 1]));
      const saved = outEdges.map((e) => g.penalty[e]);
      for (const e of outEdges) g.penalty[e] *= 4;
      const back = g.shortestPath(u, start, { fromArc: -1 });
      outEdges.forEach((e, i) => (g.penalty[e] = saved[i]));
      if (!back) continue;
      const nodes = out.concat(back.nodes.slice(1));
      const edges = outEdges.concat(back.edges);
      let length = 0;
      for (const e of edges) length += g.len[e];
      if (Math.abs(length - D) / D > 0.08) continue;
      const route = { nodes, edges, length, type: 'loop', turnaround: u };
      route.stats = routeStats(g, route, D, prefs);
      if (route.stats.repeatFrac > 0.25 || landOf(route.stats) < LANDSCAPE_SHARE || route.stats.roughFrac > 0.1 || route.stats.trunkFrac > 0.1) continue;
      if (loops.some((o) => overlap(g, route, o) > 0.6)) continue;
      route.score = scoreRoute(route.stats, prefs, terrain);
      loops.push(route);
      if (loops.length >= maxLoops) return loops;
      await sleep();
    }
  }
  return loops;
}

// ---- Several out-and-backs on one promenade ----
// A long run by a seafront or a river bank: when the promenade can carry the run, the run
// stays on it, even if that means out and back and out and back (Uri, Dec 4, 2026, from
// his own 24 km in Tel Aviv: to the promenade, south to its end, back past where he
// joined it to the port, and back). Two different out-and-backs from the point where the
// runner meets the promenade when it runs both ways from there; the same one again when it
// runs one way only; more rounds only when the distance needs them.
// The stretch between one turnaround and the next is never shorter than this: nobody
// shuttles on a short piece.
export const SHUTTLE_LEG_M = 5000;
// An out-and-back to one side is worth its turnaround from this length on (and from a
// fifth of the stretch between the two turnarounds: no stub beside a long arm).
const SHUTTLE_ARM_MIN_M = 2000;
// A promenade is still one promenade across a break: a quiet street by the water (a
// harbour quay, the lane through a port between two stretches of boardwalk: Tel Aviv's
// seafront has both) up to 800 m, of which 150 m may be anything else (a road it
// crosses, a block away from the water).
const SHUTTLE_GAP_M = 800;
const SHUTTLE_PLAIN_GAP_M = 150;
// "Most of the run on the promenade": the share from which such a run can be the first card.
export const SHUTTLE_SHARE = 0.7;
// The way from the door to the promenade and back may take this share of the run at most.
const SHUTTLE_ACCESS_SHARE = 0.3;
// A promenade a little too short for the distance is still run end to end: the run may
// come out this much shorter than asked (24 km asked, 23.3 km on the whole seafront).
const SHUTTLE_SHORT = 0.05;

// One path tree (from Graph.shortestTree) read as promenade arms. For every node: its
// distance from the root (`L`), the worth of that way as promenade (`P`), its parent and
// the edge from it (`par`, `ein`), and the promenades that lead on from it (`arms[u]`,
// longest first, one per branch, four at most): { ext: metres to the furthest point of
// that promenade, tip: that point, child: the first node of the branch, lead / plain:
// metres off the promenade at its beginning (all of them / those not on a quiet street
// by the water), sea: its metres by the sea }.
function promenadeArms(g, tree, root, onProm) {
  const L = new Float64Array(g.n);
  const P = new Float64Array(g.n);
  const par = new Int32Array(g.n).fill(-1);
  const ein = new Int32Array(g.n).fill(-1);
  for (const u of tree.order) {
    if (u === root) continue;
    const e = g.adjEdge[tree.prevArc[u]];
    ein[u] = e;
    par[u] = g.other(e, u);
    L[u] = L[par[u]] + g.len[e];
    // What a metre is worth to a promenade run: one on a promenade, half as much again by the sea.
    P[u] = P[par[u]] + (onProm(e) ? g.len[e] * (1 + 0.5 * g.sea[e]) : 0);
  }
  const quay = (e) => (g.hw[e] === HW.PATH || g.hw[e] === HW.LOCAL) && !g.rough[e] && g.water[e] >= 0.5;
  const arms = new Array(g.n);
  // Children before parents: a promenade grows back from its far end towards the root.
  for (let i = tree.order.length - 1; i > 0; i--) {
    const u = tree.order[i];
    const e = ein[u];
    const on = onProm(e);
    const best = arms[u]?.[0] || (on ? { ext: 0, tip: u, lead: 0, plain: 0, sea: 0 } : null);
    if (!best) continue;
    const lead = on ? 0 : best.lead + g.len[e];
    const plain = on ? 0 : best.plain + (quay(e) ? 0 : g.len[e]);
    if (lead > SHUTTLE_GAP_M || plain > SHUTTLE_PLAIN_GAP_M) continue; // too long off the promenade: what lies beyond is another place
    const list = arms[par[u]] || (arms[par[u]] = []);
    list.push({ ext: best.ext + g.len[e], tip: best.tip, lead, plain, child: u, sea: best.sea + g.len[e] * g.sea[e] });
    list.sort((a, b) => b.ext - a.ext);
    if (list.length > 4) list.length = 4;
  }
  return { L, P, par, ein, arms, order: tree.order };
}

// The nodes from `root` out to `tip` along the tree, root first.
function armChain(t, root, tip) {
  const chain = [tip];
  while (chain[chain.length - 1] !== root) {
    const p = t.par[chain[chain.length - 1]];
    if (p < 0) return null;
    chain.push(p);
  }
  return chain.reverse();
}

// Two arms are two different out-and-backs when they part ways: 800 m along each, the
// runner is far from the other. A cycle path beside the boardwalk is the same promenade.
function armsDiverge(g, t, c, a, b) {
  const pointAt = (arm) => {
    let v = arm.tip;
    const reach = Math.min(arm.ext, 800);
    while (v !== c && t.L[v] - t.L[c] > reach) v = t.par[v];
    return v;
  };
  const p = pointAt(a);
  const q = pointAt(b);
  const dp = Math.hypot(g.x[p] - g.x[c], g.y[p] - g.y[c]);
  const dq = Math.hypot(g.x[q] - g.x[c], g.y[q] - g.y[c]);
  return Math.hypot(g.x[p] - g.x[q], g.y[p] - g.y[q]) >= 0.5 * (dp + dq) && dp > 100 && dq > 100;
}

/**
 * The promenade runs of several out-and-backs (the best of two different ones, then the
 * best of one run again), or [] when no promenade in reach can carry one: the way to the
 * promenade, then from the point where the runner meets it (the pivot) out to a turnaround
 * and back, once each way or as many rounds as the distance takes, and home the way they came. Every stretch between two turnarounds is SHUTTLE_LEG_M or
 * longer. The route is an out-and-back to the rest of the app (type 'outback', run the
 * same way there and back) with `turns`, every turnaround in running order.
 */
export function promenadeShuttles(g, { start, D, prefs = {}, terrain = 'any' }) {
  if (D < 2 * SHUTTLE_LEG_M) return [];
  // A promenade, a boardwalk, a waterside or park path (0.7 and up in Graph.prom, which
  // keeps 0.7 as a 32-bit number just under it): a bike lane beside a street (0.6) or a
  // street that is merely called an avenue (0.5) is not one.
  const onProm = (e) => g.prom[e] >= 0.65 && !g.rough[e] && g.hw[e] !== HW.TRUNK && !(prefs.dark && g.lit?.[e] === LIT.NO);
  // From the start: where the way out meets a promenade, and the forks of a promenade.
  const t0 = promenadeArms(g, g.shortestTree(start), start, onProm);
  const pivots = [];
  for (let c = 0; c < g.n; c++) {
    const list = t0.arms[c];
    if (!list || t0.L[c] > 0.5 * SHUTTLE_ACCESS_SHARE * D) continue;
    const first = c === start || !onProm(t0.ein[c]); // the runner steps onto the promenade here
    // (From the start a far stretch of the promenade may be nearer by another street, so
    // an arm looks shorter here than it is: the pivot's own search below measures it.)
    let reach = first && list[0].ext >= SHUTTLE_ARM_MIN_M ? list[0].ext : 0;
    let sea = reach ? list[0].sea : 0;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (list[j].ext < SHUTTLE_ARM_MIN_M || list[i].ext + list[j].ext <= reach) continue;
        if (armsDiverge(g, t0, c, list[i], list[j])) { reach = list[i].ext + list[j].ext; sea = list[i].sea + list[j].sea; }
      }
    }
    // The pivot with the most promenade for the least way there; the seaside counts on
    // top, as it does everywhere in the planner.
    if (reach) pivots.push({ c, score: Math.min(reach, D / 2) + 0.5 * Math.min(sea, D / 2) - 2 * t0.L[c] });
  }
  pivots.sort((a, b) => b.score - a.score);
  // A path search each: the best few, no two of them the same spot.
  const picked = [];
  for (const p of pivots) {
    if (picked.length >= 10) break;
    if (picked.every((o) => Math.hypot(g.x[p.c] - g.x[o.c], g.y[p.c] - g.y[o.c]) > 600)) picked.push(p);
  }

  const routes = [];
  for (const { c } of picked) {
    // The promenade as it runs from the pivot itself: from the start, a far stretch of it
    // may be nearer by another street, which would cut the arm short.
    const t = c === start ? t0 : promenadeArms(g, g.shortestTree(c), c, onProm);
    const toPivot = armChain(t0, start, c);
    if (!toPivot) continue;
    // Where the out-and-backs part: the pivot, or a fork of the promenade just past it
    // (a link path that meets the boardwalk 20 m on: the two ways along it part there).
    const sites = [c];
    for (const v of t.order) {
      if (v !== c && t.L[v] <= 300 && t.arms[v]?.length > 1) sites.push(v);
    }
    for (const v of sites) {
      const access = toPivot.concat(armChain(t, c, v).slice(1));
      const a = t0.L[c] + t.L[v]; // the way from the door to where the out-and-backs part
      const from = (u) => t.L[u] - t.L[v];
      // Not the promenade the runner came by: an arm back along the way from the door, or
      // one that ends nearer home than the pivot, is the way home, not an out-and-back.
      const list = (t.arms[v] || []).filter((arm) => arm.child !== access[access.length - 2] && t0.L[arm.tip] >= t0.L[c]);
      if (!list.length) continue;
      const W = D - 2 * a; // metres to run on the promenade
      let pair = null;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (list[j].ext < SHUTTLE_ARM_MIN_M || (pair && list[i].ext + list[j].ext <= pair[0].ext + pair[1].ext)) continue;
          if (armsDiverge(g, t, v, list[i], list[j])) pair = [list[i], list[j]];
        }
      }
      // The places of an arm where a runner can turn around: its nodes on the promenade,
      // nearest the pivot first.
      const stands = (arm) => {
        const out = [];
        for (let u = arm.tip; u !== v; u = t.par[u]) if (onProm(t.ein[u])) out.push(u);
        return out.reverse();
      };
      // The one nearest to `x` metres from the pivot.
      const standAt = (spots, x) => {
        let lo = 0, hi = spots.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (from(spots[mid]) < x) lo = mid + 1;
          else hi = mid;
        }
        return lo > 0 && x - from(spots[lo - 1]) < from(spots[lo]) - x ? spots[lo - 1] : spots[lo];
      };
      // `inner`: where one out-and-back run again turns round on the near side (a node of
      // its arm; the pivot itself when not given).
      const build = (rounds, tips, inner = v) => {
        const chains = tips.map((tip) => armChain(t, v, tip));
        if (chains.some((ch) => !ch)) return;
        const innerAt = chains.length === 1 ? Math.max(0, chains[0].indexOf(inner)) : 0;
        const nodes = [start];
        const turns = [];
        const edges = [];
        let length = 0;
        const walk = (path) => {
          for (const u of path) {
            const e = g.edgeBetween(nodes[nodes.length - 1], u);
            edges.push(e);
            length += g.len[e];
            nodes.push(u);
          }
        };
        walk(access.slice(1));
        if (chains.length === 2) {
          for (let r = 0; r < rounds; r++) {
            for (const ch of chains) {
              walk(ch.slice(1));
              turns.push({ node: ch[ch.length - 1], at: length });
              walk(ch.slice(0, -1).reverse());
            }
          }
        } else {
          // One arm: out to its far turnaround, then back to the inner one and out again
          // for every further round, and home.
          const ch = chains[0];
          walk(ch.slice(1));
          turns.push({ node: ch[ch.length - 1], at: length });
          for (let r = 1; r < rounds; r++) {
            walk(ch.slice(innerAt, -1).reverse());
            turns.push({ node: ch[innerAt], at: length });
            walk(ch.slice(innerAt + 1));
            turns.push({ node: ch[ch.length - 1], at: length });
          }
          walk(ch.slice(0, -1).reverse());
        }
        walk(access.slice(0, -1).reverse());
        const route = { nodes, edges, length, type: 'outback', turnaround: tips[0], turns, shuttle: { rounds, arms: tips.length, tips, pivot: v } };
        route.stats = routeStats(g, route, D, prefs);
        const s = route.stats;
        if (s.distErr > SHUTTLE_SHORT + 0.01 || s.roughFrac > 0.1 || s.trunkFrac * s.distance > Math.min(0.1 * s.distance, 300 + 0.02 * D) || landOf(s) < LANDSCAPE_SHARE) return;
        route.score = scoreRoute({ ...s, repeatFrac: 0 }, prefs, terrain);
        routes.push(route);
      };
      // Two different out-and-backs, the longer one first, in as few rounds as the
      // promenade allows.
      for (let rounds = 1; pair; rounds++) {
        let H = W / (2 * rounds); // from one turnaround to the next
        if (H < SHUTTLE_LEG_M) break;
        const E = pair[0].ext + pair[1].ext;
        if (H > E && 2 * a + 2 * rounds * E >= (1 - SHUTTLE_SHORT) * D) H = E; // end to end, a little short
        if (H > E) continue;
        // Where to turn on each side: the two points, H apart, with the most promenade
        // between them (a turnaround before a break in the promenade, not after it); among
        // equals, each arm in proportion to its length.
        const s0 = stands(pair[0]);
        const s1 = stands(pair[1]);
        let best = null;
        const least = Math.max(SHUTTLE_ARM_MIN_M, 0.2 * H);
        for (const u of s0) {
          const x = H - from(u);
          if (from(u) < least || x < least || x > pair[1].ext + 50 || !s1.length) continue;
          const w = standAt(s1, x);
          const value = t.P[u] + t.P[w] - 3 * Math.abs(from(u) + from(w) - H) - 0.02 * Math.abs(from(u) - (H * pair[0].ext) / E);
          if (!best || value > best.value) best = { value, u, w };
        }
        if (best) build(rounds, from(best.u) >= from(best.w) ? [best.u, best.w] : [best.w, best.u]);
        break;
      }
      // The same out-and-back again, where the promenade runs one way only (once is the
      // plain out-and-back the planner already has): out to a far turnaround, then back
      // to an inner one and out again, `rounds` times out in all. The inner turnaround is
      // the pivot or a point further along, whichever keeps the most promenade under the
      // feet (the stretch of seafront again, not the path that led to it).
      const s0 = stands(list[0]);
      for (let rounds = 2; s0.length; rounds++) {
        if (W / (2 * rounds) < SHUTTLE_LEG_M) break;
        let best = null;
        for (const u of s0) {
          const x = from(u);
          const leg = (W - 2 * x) / (2 * (rounds - 1)); // between the far turnaround and the inner one
          if (leg < SHUTTLE_LEG_M || leg > x + 50) continue;
          const w = x - leg < 50 ? v : standAt(s0, x - leg);
          const value = 2 * (t.P[u] - t.P[v]) + 2 * (rounds - 1) * (t.P[u] - t.P[w]) - 2 * Math.abs(from(u) - from(w) - leg);
          if (!best || value > best.value) best = { value, u, w };
        }
        // A promenade a little too short for the distance: end to end, from the pivot.
        if (!best && W / (2 * rounds) > list[0].ext && 2 * a + 2 * rounds * list[0].ext >= (1 - SHUTTLE_SHORT) * D) best = { u: s0[s0.length - 1], w: v };
        if (!best) continue;
        build(rounds, [best.u], best.w);
        break;
      }
    }
  }
  // The best of each kind (two different out-and-backs, one run again): the most
  // promenade, the seaside above any other, fewer turnarounds before more, the full
  // distance before a short one.
  const rank = (r) => landOf(r.stats) + seaBoost(r.stats.seaFrac) - 0.15 * (r.turns.length - 2) - r.stats.distErr;
  routes.sort((p, q) => rank(q) - rank(p));
  return [routes.find((r) => r.shuttle.arms === 2), routes.find((r) => r.shuttle.arms === 1)].filter(Boolean);
}

/**
 * Rerouting for a runner who left the line: the best way from where they are to the
 * route further on (`joinIdx`, a vertex of route.latlngs), then the rest of the route.
 * Returns { latlngs, cues, sights, distance, joined } or null when no sensible way exists
 * (no street near the runner, nothing near the join point, or a detour over 4x the
 * straight distance). Cue and sight positions are rebased onto the new line.
 */
export function rejoinRoute(g, proj, from, route, joinIdx) {
  if (!route?.latlngs || joinIdx <= 0 || joinIdx >= route.latlngs.length) return null;
  const [fx, fy] = proj.toXY(from.lat, from.lon);
  const [jx, jy] = proj.toXY(route.latlngs[joinIdx][0], route.latlngs[joinIdx][1]);
  const a = g.nearest(fx, fy, { maxDist: 200, scoreFn: (i, d) => d + (g.nodeRough[i] ? 250 : 0) });
  const b = g.nearest(jx, jy, { maxDist: 60 });
  if (a < 0 || b < 0) return null;
  const straight = Math.hypot(jx - fx, jy - fy);
  let piece;
  if (a === b) piece = { nodes: [a], edges: [] };
  else {
    piece = g.shortestPath(a, b);
    if (!piece) return null;
  }
  let pieceLen = 0;
  for (const e of piece.edges) pieceLen += g.len[e];
  if (pieceLen > 4 * straight + 400) return null; // a detour that long is not a way back
  const pieceLL = piece.nodes.map((v) => [g.lat[v], g.lon[v]]);
  const pieceCues = piece.edges.length ? buildCues(g, piece).filter((c) => c.type !== 'arrive') : [];
  // The old route's own measure, to rebase its sights.
  const alongOld = new Float64Array(route.latlngs.length);
  for (let i = 1; i < route.latlngs.length; i++) alongOld[i] = alongOld[i - 1] + haversine(route.latlngs[i - 1][0], route.latlngs[i - 1][1], route.latlngs[i][0], route.latlngs[i][1]);
  const shift = pieceLen - alongOld[joinIdx];
  const base = pieceLL.length - 1; // index of the join point on the new line
  const rest = route.latlngs.slice(joinIdx);
  const latlngs = pieceLL.concat(rest.slice(1));
  const restCues = (route.cues || [])
    .filter((c) => c.type !== 'depart' && c.idx != null && c.idx > joinIdx)
    .map((c) => ({ ...c, idx: c.idx - joinIdx + base, at: c.at + shift, pre: false, now: false }));
  const cues = [...pieceCues, ...restCues];
  if (!cues.length || cues[0].type !== 'depart') {
    const h = pieceLL.length > 1 ? pieceLL : latlngs;
    const dy = h[1][0] - h[0][0];
    const dx = (h[1][1] - h[0][1]) * Math.cos((h[0][0] * Math.PI) / 180);
    cues.unshift({ type: 'depart', at: 0, idx: 0, compass: bearingName((Math.atan2(dx, dy) * 180) / Math.PI), street: null, lat: latlngs[0][0], lon: latlngs[0][1], text: 'Head out' });
  }
  const sights = (route.sights || []).filter((s) => s.at > alongOld[joinIdx] - 100).map((s) => ({ ...s, at: s.at + shift }));
  let distance = pieceLen;
  for (let i = joinIdx + 1; i < route.latlngs.length; i++) distance += haversine(route.latlngs[i - 1][0], route.latlngs[i - 1][1], route.latlngs[i][0], route.latlngs[i][1]);
  return { ...route, latlngs, cues, sights, distance, joined: joinIdx, rerouted: true };
}

/**
 * The way back the runner came: from where they are (`from`), along the part of the route
 * already run (up to vertex `seg`), to the start. Street-aware cues from the graph; the
 * polyline is re-threaded through graph nodes (a gap is bridged by the shortest path).
 * Null when the runner is not near a street.
 */
export function backRoute(g, proj, from, route, seg) {
  if (!route?.latlngs || seg < 0) return null;
  const [fx, fy] = proj.toXY(from.lat, from.lon);
  const here = g.nearest(fx, fy, { maxDist: 200, scoreFn: (i, d) => d + (g.nodeRough[i] ? 250 : 0) });
  if (here < 0) return null;
  const pts = route.latlngs.slice(0, Math.min(seg, route.latlngs.length - 1) + 1).reverse();
  const path = threadPath(g, [here, ...nearNodes(g, proj, pts, 6)]);
  if (!path?.edges.length) return null;
  let distance = 0;
  for (const e of path.edges) distance += g.len[e];
  const latlngs = path.nodes.map((v) => [g.lat[v], g.lon[v]]);
  const cues = buildCues(g, path);
  return { ...route, latlngs, cues, sights: [], distance, type: 'back', rerouted: true, turnedAround: true };
}

/**
 * "Take me back": the shortest way from where the runner is (`from`) to the run's start
 * (`start`, { lat, lon }; the route's first point when not given, but a rerouted line
 * begins where the runner rejoined it, so the app passes the start it remembers), on the
 * streets the planner prefers (its costs are still on the graph: sidewalks, parks, no busy
 * roads). Not the way they came, the short way. Null when the runner or the start is not
 * near a street, or the runner is already there.
 */
export function homeRoute(g, proj, from, route, { start = null } = {}) {
  if (!route?.latlngs?.length) return null;
  const origin = start || { lat: route.latlngs[0][0], lon: route.latlngs[0][1] };
  const [fx, fy] = proj.toXY(from.lat, from.lon);
  const here = g.nearest(fx, fy, { maxDist: 200, scoreFn: (i, d) => d + (g.nodeRough[i] ? 250 : 0) });
  if (here < 0) return null;
  // The start's node must be reachable from here: a street cut off from the network (a
  // cul-de-sac the map does not connect) is skipped for the nearest connected one.
  const [sx, sy] = proj.toXY(origin.lat, origin.lon);
  const home = g.nearest(sx, sy, { maxDist: 400, filter: (v) => !g.comp || g.comp[v] === g.comp[here] });
  if (home < 0 || here === home) return null;
  const path = g.shortestPath(here, home);
  if (!path?.edges?.length) return null;
  let distance = 0;
  for (const e of path.edges) distance += g.len[e];
  const latlngs = path.nodes.map((v) => [g.lat[v], g.lon[v]]);
  const cues = buildCues(g, path);
  return { ...route, latlngs, cues, sights: [], distance, type: 'back', rerouted: true, home: true };
}

// Graph nodes within maxDist m of the points, in order, without repeats.
function nearNodes(g, proj, pts, maxDist) {
  const nodes = [];
  for (const [la, lo] of pts) {
    const [x, y] = proj.toXY(la, lo);
    const v = g.nearest(x, y, { maxDist });
    if (v >= 0 && v !== nodes[nodes.length - 1]) nodes.push(v);
  }
  return nodes;
}

// A graph path through the nodes in order: a direct edge where there is one, the shortest
// path where there is not. Null when two of them cannot be connected.
function threadPath(g, nodes) {
  const path = { nodes: [nodes[0]], edges: [] };
  for (let i = 1; i < nodes.length; i++) {
    const a = path.nodes[path.nodes.length - 1];
    const b = nodes[i];
    if (a === b) continue;
    let e = -1;
    for (let k = g.adjStart[a]; k < g.adjStart[a + 1]; k++) if (g.adjNode[k] === b) { e = g.adjEdge[k]; break; }
    if (e >= 0) { path.nodes.push(b); path.edges.push(e); continue; }
    const p = g.shortestPath(a, b);
    if (!p) return null;
    path.nodes.push(...p.nodes.slice(1));
    path.edges.push(...p.edges);
  }
  return path;
}

/**
 * Rerouting on the way out of an out-and-back, for a runner who left the line (a closed
 * road, or a way they like better): the way back is changed to match. The new route is the
 * way from the runner to the line further on (`joinIdx`), the rest of the outward leg to the
 * turnaround, and then the whole way home along what was actually run: the outward rest
 * backwards, the detour backwards, and the GPS `track` of the run so far backwards (threaded
 * through the street graph, so the turns are called by name). Null when the runner is past
 * the turnaround (the usual rejoin applies), not near a street, or the track cannot be
 * followed on the graph.
 */
export function outbackReroute(g, proj, from, route, joinIdx, track) {
  if (!route?.latlngs || route.type !== 'outback' || !route.turnaround) return null;
  // Several out-and-backs: the way home is the rest of the plan, not the way out run
  // backwards, so the runner is simply led back onto the line (rejoinRoute).
  if (route.turns?.length > 1) return null;
  if (joinIdx <= 0 || joinIdx >= route.latlngs.length) return null;
  const [tx, ty] = proj.toXY(route.turnaround[0], route.turnaround[1]);
  let tIdx = -1, tBest = Infinity;
  route.latlngs.forEach(([la, lo], i) => { const [x, y] = proj.toXY(la, lo); const d = Math.hypot(x - tx, y - ty); if (d < tBest) { tBest = d; tIdx = i; } });
  if (tIdx < 0 || tBest > 30 || joinIdx > tIdx) return null; // joining past the turnaround: not the outward leg
  const [fx, fy] = proj.toXY(from.lat, from.lon);
  const [jx, jy] = proj.toXY(route.latlngs[joinIdx][0], route.latlngs[joinIdx][1]);
  const a = g.nearest(fx, fy, { maxDist: 200, scoreFn: (i, d) => d + (g.nodeRough[i] ? 250 : 0) });
  const b = g.nearest(jx, jy, { maxDist: 60 });
  if (a < 0 || b < 0) return null;
  const piece = a === b ? { nodes: [a], edges: [] } : g.shortestPath(a, b);
  if (!piece) return null;
  let pieceLen = 0;
  for (const e of piece.edges) pieceLen += g.len[e];
  if (pieceLen > 4 * Math.hypot(jx - fx, jy - fy) + 400) return null;
  const outRest = nearNodes(g, proj, route.latlngs.slice(joinIdx, tIdx + 1), 6);
  // The run so far, on the graph: GPS points are loose, so a wider net, and a sanity check
  // that the threaded path is about as long as the track (a wrong node would add a loop).
  const pts = (track || []).filter((_, i, arr) => i % 2 === 0 || i === arr.length - 1);
  const pre = nearNodes(g, proj, pts, 20);
  let trackLen = 0;
  for (let i = 1; i < pts.length; i++) trackLen += haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  const home = threadPath(g, [...pre, a]);
  if (!home) return null;
  let homeLen = 0;
  for (const e of home.edges) homeLen += g.len[e];
  if (trackLen > 300 && (homeLen > 1.4 * trackLen + 200 || homeLen < 0.5 * trackLen)) return null;
  const order = [...piece.nodes, ...outRest, ...[...outRest].reverse(), ...[...piece.nodes].reverse(), ...[...home.nodes].reverse()];
  const path = threadPath(g, order);
  if (!path?.edges.length) return null;
  let distance = 0;
  for (const e of path.edges) distance += g.len[e];
  const latlngs = path.nodes.map((v) => [g.lat[v], g.lon[v]]);
  const cues = buildCues(g, path);
  return { ...route, latlngs, cues, sights: [], distance, joined: joinIdx, rerouted: true, type: 'outback', backMatched: true };
}

// Attractive nodes (water or green, per preferences) that a loop of length D can
// reach: one per compass sector and distance band (band 0 ≈ 0.28·D away is
// used for single-anchor loops; all bands feed the two-anchor triangles).
function findAnchors(g, { start, comp, D, prefs }) {
  const sx = g.x[start];
  const sy = g.y[start];
  const ideals = [0.28 * D, 0.12 * D, 0.16 * D, 0.2 * D, 0.24 * D, 0.32 * D, 0.36 * D];
  const slots = new Array(8 * ideals.length).fill(null);
  for (let i = 0; i < g.n; i++) {
    if (g.comp[i] !== comp) continue;
    // Promenades, waterfronts and parks always draw loops toward them (a little more when asked for).
    const attr = Math.max(g._nodeWater[i] * (prefs.water ? 1 : 0.85), g._nodeGreen[i] * (prefs.green ? 1 : 0.85), g._nodeProm[i] >= 1 ? 1 : 0);
    if (attr < 0.66) continue;
    const dx = g.x[i] - sx;
    const dy = g.y[i] - sy;
    const d = Math.hypot(dx, dy);
    if (d < 0.1 * D || d > 0.4 * D) continue;
    const sector = Math.floor(((Math.atan2(dx, dy) / (2 * Math.PI) + 1) % 1) * 8);
    const seaBonus = g._nodeSea[i] >= 0.66 ? 0.1 * D : 0; // the seaside wins its slot over a river or park nearby
    for (let band = 0; band < ideals.length; band++) {
      const score = Math.abs(d - ideals[band]) - seaBonus;
      const k = sector * ideals.length + band;
      if (!slots[k] || score < slots[k].score) slots[k] = { node: i, score, d, dx, dy, sector, band };
    }
  }
  return slots.filter(Boolean);
}

// Fits a 4-point loop (start, side, far, side) to distance D. Without an anchor
// the shape is a square whose size is tuned; with an anchor the far point is
// pinned to it and only the loop's width is tuned.
function fitLoop(g, { start, sx, sy, comp, bearing, anchor, dir, D, snapScore, thin = false }) {
  let ux, uy, a, b;
  const P = D / 1.25; // ~25% road detour over straight lines
  if (thin) {
    // A long, narrow loop along one direction: out on one street, back on a parallel one.
    // Perimeter ≈ 4·√(a² + b²); with b = a/5 that gives a ≈ P/4.08.
    const rad = (bearing * Math.PI) / 180;
    ux = Math.sin(rad);
    uy = Math.cos(rad);
    a = P / 4.08;
    b = a / 5;
  } else if (anchor) {
    a = anchor.d / 2;
    ux = anchor.dx / anchor.d;
    uy = anchor.dy / anchor.d;
    b = Math.sqrt(Math.max((P / 4) ** 2 - a * a, (0.2 * a) ** 2));
    bearing = (Math.atan2(ux, uy) * 180) / Math.PI;
  } else {
    const rad = (bearing * Math.PI) / 180;
    ux = Math.sin(rad);
    uy = Math.cos(rad);
    a = b = P / 5.657; // square inscribed in a circle
  }
  const px = -uy * dir;
  const py = ux * dir;
  let best = null;

  for (let iter = 0; iter < 6; iter++) {
    const cx = sx + ux * a;
    const cy = sy + uy * a;
    const targets = [
      [cx + px * b, cy + py * b],
      anchor ? null : [cx + ux * a, cy + uy * a],
      [cx - px * b, cy - py * b],
    ];
    const waypoints = [start];
    let missed = 0; // targets with no street within reach (sea, desert, outside the map)
    for (const t of targets) {
      const w = t
        ? g.nearest(t[0], t[1], {
            maxDist: Math.max(250, Math.min(a, b) * 0.4),
            filter: (i) => g.comp[i] === comp,
            scoreFn: snapScore,
          })
        : anchor.node;
      if (w < 0) missed++;
      else if (w !== waypoints[waypoints.length - 1]) waypoints.push(w);
    }
    waypoints.push(start);
    if (waypoints.length < 4) {
      // Targets that fell in the sea or the desert: pull the loop in. Targets that
      // snapped onto one another (a tiny loop): push it out.
      const k = missed ? 0.75 : 1.3;
      b *= k;
      if (!anchor) a *= k;
      continue;
    }

    const route = routeThrough(g, waypoints);
    if (!route) break;
    const err = Math.abs(route.length - D) / D;
    if (!best || err < best.err) best = { ...route, err, bearing };
    if (err < 0.04) break;
    const k = Math.min(1.8, Math.max(0.5, D / route.length));
    if (anchor) {
      // Only width is free; perimeter grows roughly with sqrt(a^2 + b^2).
      const target = Math.sqrt(a * a + b * b) * k;
      b = Math.sqrt(Math.max(target * target - a * a, (0.1 * a) ** 2));
    } else {
      a *= k;
      b *= k;
    }
  }
  if (!best || best.err > 0.1) return null;
  return best;
}

// Routes through all waypoints, discouraging re-use of streets already run,
// then trims out-and-back spurs.
function routeThrough(g, waypoints) {
  const touched = [];
  let nodes = [waypoints[0]];
  let ok = true;
  let fromArc = -1;
  for (let i = 0; i + 1 < waypoints.length; i++) {
    const p = g.shortestPath(waypoints[i], waypoints[i + 1], { fromArc });
    if (!p) {
      ok = false;
      break;
    }
    fromArc = p.lastArc;
    for (const e of p.edges) {
      touched.push(e, g.penalty[e]);
      g.penalty[e] *= 4;
    }
    nodes = nodes.concat(p.nodes.slice(1));
  }
  for (let i = touched.length - 2; i >= 0; i -= 2) g.penalty[touched[i]] = touched[i + 1]; // undo in reverse order
  if (!ok) return null;

  // Remove immediate backtracks: ... X Y X ... -> ... X ...
  const stack = [];
  for (const v of nodes) {
    if (stack.length >= 2 && stack[stack.length - 2] === v) stack.pop();
    else if (stack[stack.length - 1] !== v) stack.push(v);
  }
  if (stack.length < 4) return null;
  const edges = [];
  let length = 0;
  for (let i = 0; i + 1 < stack.length; i++) {
    const e = g.edgeBetween(stack[i], stack[i + 1]);
    edges.push(e);
    length += g.len[e];
  }
  return { nodes: stack, edges, length };
}

// How scenic an edge is (0..1) for the runner's preferences. With no landscape
// preference, any park or waterfront counts.
export function scenicOf(g, e, prefs = {}) {
  if (g.rough[e] || g.hw[e] === HW.TRUNK) return 0; // a dirt trail or an arterial along the water is no asset for a runner
  if (prefs.dark && g.lit?.[e] === LIT.NO) return 0; // nor is an unlit path after dark
  if (!prefs.green && !prefs.water) return Math.min(1, Math.max(g.green[e], g.water[e], g.prom[e]) + 0.5 * g.sea[e]);
  return Math.min(1, (prefs.green ? g.green[e] : 0) + (prefs.water ? g.water[e] : 0) + 0.5 * g.prom[e] + 0.5 * g.sea[e]);
}

export function routeStats(g, route, D, prefs = {}) {
  let total = 0, green = 0, water = 0, sea = 0, quiet = 0, busy = 0, trunk = 0, gain = 0, loss = 0, repeated = 0, scenic = 0, prom = 0, rough = 0, country = 0, unlit = 0, land = 0, locals = 0;
  let signals = 0, crossings = 0;
  const seen = new Set();
  for (let i = 0; i < route.edges.length; i++) {
    const e = route.edges[i];
    const L = g.len[e];
    total += L;
    green += L * g.green[e];
    water += L * g.water[e];
    sea += L * g.sea[e];
    scenic += L * scenicOf(g, e, prefs);
    prom += L * g.prom[e];
    if (!(prefs.dark && g.lit?.[e] === LIT.NO)) land += L * g.prom[e];
    if (g.country?.[e]) country += L; // unpaved roads and tracks (country mode)
    else if (g.rough[e]) rough += L;
    if (g.hw[e] === HW.PATH || g.hw[e] === HW.LOCAL) quiet += L;
    if (g.hw[e] >= HW.SECONDARY) busy += L;
    if (g.hw[e] === HW.TRUNK) trunk += L;
    if (g.lit?.[e] === LIT.NO) unlit += L;
    if (g.locals?.[e]) locals += L;
    if (seen.has(e)) repeated += L;
    seen.add(e);
    const kind = g.stopOnArc(route.nodes[i], e, route.nodes[i + 1]);
    if (kind === 2) signals++;
    else if (kind === 1) crossings++;
    const dz = g.z[route.nodes[i + 1]] - g.z[route.nodes[i]];
    if (dz > 0) gain += dz;
    else loss -= dz;
  }
  // A turnaround between two junctions: the stretch to it from the last one, there and back.
  if (route.part) {
    const { e, m } = route.part;
    const L = 2 * m;
    total += L;
    green += L * g.green[e];
    water += L * g.water[e];
    sea += L * g.sea[e];
    scenic += L * scenicOf(g, e, prefs);
    prom += L * g.prom[e];
    if (!(prefs.dark && g.lit?.[e] === LIT.NO)) land += L * g.prom[e];
    if (g.country?.[e]) country += L;
    else if (g.rough[e]) rough += L;
    if (g.hw[e] === HW.PATH || g.hw[e] === HW.LOCAL) quiet += L;
    if (g.hw[e] >= HW.SECONDARY) busy += L;
    if (g.hw[e] === HW.TRUNK) trunk += L;
    if (g.lit?.[e] === LIT.NO) unlit += L;
    if (g.locals?.[e]) locals += L;
    repeated += seen.has(e) ? L : m; // the way back over it is run twice
  }
  const sights = passedSights(g, route);
  const turns = buildCues(g, route).filter((c) => c.type !== 'depart' && c.type !== 'arrive').length;
  return {
    sights,
    turns,
    turnsPerKm: turns / (total / 1000),
    sightsValue: sights.reduce((a, x) => a + x.weight, 0),
    distance: total,
    distErr: Math.abs(total - D) / D,
    greenFrac: green / total,
    waterFrac: water / total,
    seaFrac: sea / total, // by the sea (beach, seaside promenade)
    quietFrac: quiet / total,
    busyFrac: busy / total,
    trunkFrac: trunk / total, // roads with no sidewalk (arterials, country roads): tolerated for a crossing, never sought
    repeatFrac: repeated / total,
    scenicFrac: scenic / total,
    promFrac: prom / total,
    landFrac: land / total, // what counts as landscape: the promenade share, after dark without its unlit part
    roughFrac: rough / total,
    countryFrac: country / total,
    unlitFrac: unlit / total, // on ways the map says have no street lighting
    localsFrac: locals / total, // on ground local runners use (shown on the card; routes are not chosen by it)
    village: !!g.village,
    signals,
    crossings,
    stopsKnown: g.stopsKnown !== false, // false when the traffic-light query failed (busy servers)
    stopsPerKm: (signals + crossings) / (total / 1000),
    gain,
    loss,
    gainPerKm: gain / (total / 1000),
  };
}

export function scoreRoute(s, prefs, terrain) {
  let score = 0;
  if (prefs.green) score += s.greenFrac;
  if (prefs.water) score += s.waterFrac;
  if (prefs.quiet) score += 0.8 * s.quietFrac;
  if (!prefs.green && !prefs.water && !prefs.quiet) score += 0.5 * (s.greenFrac + s.waterFrac) + 0.3 * s.quietFrac;
  score -= 0.6 * s.busyFrac;
  if (s.village) score -= 2.0 * s.busyFrac - 0.8 * s.quietFrac; // a village run lives on the lanes
  score -= 0.8 * s.trunkFrac; // on top of "busy": a trunk road is a last resort, like a trail
  score += 1.0 * landOf(s); // promenades, boardwalks, park paths: the best running there is
  score += 0.6 * s.seaFrac; // and the seaside above every other waterfront
  score -= 1.5 * s.roughFrac; // trails of unknown surface: a last resort
  if (prefs.dark) score -= 2 * (s.unlitFrac || 0); // after dark, the lit way wins
  score -= 4 * s.distErr;
  score -= 1.2 * s.repeatFrac;
  if (prefs.avoidStops !== false) {
    const km = s.distance / 1000;
    score -= 0.08 * (s.signals / km) + 0.02 * (s.crossings / km);
  }
  if (prefs.sights) score += 0.12 * Math.min(8, s.sightsValue);
  score -= 0.05 * Math.max(0, s.turnsPerKm - 1); // fluent routes: few turns
  if (terrain === 'flat') score -= 0.6 * Math.min(1, s.gainPerKm / 30);
  if (terrain === 'hilly') score += 0.8 * Math.min(1, s.gainPerKm / 40);
  return score;
}

// Share of the shorter route that runs on streets the other one also uses. Edges are
// counted as often as they are run (an out-and-back runs each twice), so two there-and-backs
// along the same street overlap fully, not by half.
function overlap(g, a, b) {
  const setB = new Set(b.edges);
  let shared = 0;
  for (const e of a.edges) if (setB.has(e)) shared += g.len[e];
  return shared / Math.min(a.length, b.length);
}

function describe(g, route, start, prefs = {}) {
  const s = route.stats;
  let cx = 0, cy = 0;
  for (const v of route.nodes) {
    cx += g.x[v];
    cy += g.y[v];
  }
  cx = cx / route.nodes.length - g.x[start];
  cy = cy / route.nodes.length - g.y[start];
  const headingDeg = (Math.atan2(cx, cy) * 180) / Math.PI;
  const heading = bearingName(headingDeg);

  // The name agrees with the card's first line (whereText): a seaside, waterfront or park
  // name needs real paths under the feet (a quarter of the run), not streets near the water.
  let theme = 'City loop';
  const onPaths = s.promFrac >= 0.25;
  if (onPaths && s.seaFrac >= 0.2 && g.openSea) theme = 'Seaside loop';
  else if (onPaths && s.waterFrac >= 0.25 && s.waterFrac >= s.greenFrac) theme = 'Waterfront loop';
  else if (onPaths && s.greenFrac >= 0.25) theme = 'Park loop';
  else if (s.promFrac >= 0.4) theme = 'Promenade loop';
  else if (s.quietFrac >= 0.75) theme = 'Quiet streets loop';
  if (s.countryFrac >= 0.5) theme = 'Country loop';
  if (g.hasElevation && s.gainPerKm >= 25) theme = 'Hilly ' + theme.toLowerCase();
  const outback = route.type === 'outback';
  if (outback) {
    theme = 'Out & back';
    if (s.seaFrac >= 0.15 && g.openSea) theme += ' along the sea'; // reaching the beach is the point, even with a plain way there
    else if (onPaths && s.waterFrac >= 0.25 && s.waterFrac >= s.greenFrac) theme += ' along the water';
    else if (onPaths && s.greenFrac >= 0.25) theme += ' through the green';
  }

  if (prefs.sights && s.sights.length >= 2) theme = outback ? 'Sightseeing out & back' : 'Sightseeing loop';
  // One way: named for the ground that carries it (the shortest way is called that), and
  // for where it ends rather than the direction it heads.
  const oneway = route.type === 'oneway';
  let name = `${theme} to the ${heading}`;
  // Several out-and-backs on one promenade: every turnaround in running order. Where the
  // map names no place, two different ones say "both ways" (they head two ways, so no
  // compass point is theirs) and one run again says how often.
  const turns = outback && route.turns?.length > 1 ? route.turns : null;
  if (turns) name = route.shuttle.arms === 2 ? `${theme}, both ways` : `${name}, ${timesText(route.shuttle.rounds)}`;
  if (oneway) {
    let what = 'Best';
    if (onPaths && s.seaFrac >= 0.2 && g.openSea) what = 'Seaside';
    else if (onPaths && s.waterFrac >= 0.25 && s.waterFrac >= s.greenFrac) what = 'Waterfront';
    else if (onPaths && s.greenFrac >= 0.25) what = 'Park';
    else if (s.promFrac >= 0.4) what = 'Promenade';
    else if (s.quietFrac >= 0.75) what = 'Quiet';
    if (route.kind === 'shortest') what = 'Shortest';
    if (route.kind === 'stretched') what = `Longer ${what === 'Best' ? 'scenic' : what.toLowerCase()}`;
    if (prefs.sights && s.sights.length >= 2 && route.kind !== 'shortest') what = 'Sightseeing';
    theme = `${what} way`;
    name = route.destName ? `${theme} to ${route.destName}` : `${theme} to the ${heading}`;
  }
  // The card states the facts a runner plans around: where the run goes (the share on
  // park paths and promenades), climb and descent, traffic lights and road crossings
  // (plus the landmarks on a sightseeing tour).
  const highlights = [];
  // Landmarks are only mentioned (card, map pins, voice) when sightseeing was asked for.
  const sights = prefs.sights ? s.sights : [];
  highlights.push(whereText(s, g));
  if (sights.length) highlights.push(sightsText(sights));
  if (turns) highlights.push(turnsText(turns));
  else if (outback) highlights.push('Same way there and back');
  if (oneway) highlights.push(`One way: finishes at ${route.destName || 'your destination'}, not back at the start`);
  if (oneway && route.kind === 'stretched' && route.directM) highlights.push(`Takes the long way round for your distance: the direct way is ${(route.directM / 1000).toFixed(1)} km`);
  if (g.hasElevation) highlights.push(climbText(s));
  highlights.push(stopsText(s));
  // Honest about the one thing a runner cannot see on the map: metres on a road with no sidewalk.
  const noSidewalkM = Math.round((s.trunkFrac * s.distance) / 50) * 50;
  if (noSidewalkM >= 100) highlights.push(`${noSidewalkM} m on a road with no sidewalk`);
  // After dark, the stretch the map says has no street lighting (most ways say nothing).
  const unlitM = prefs.dark ? Math.round(((s.unlitFrac || 0) * s.distance) / 50) * 50 : 0;
  if (unlitM >= 100) highlights.push(`${unlitM >= 1000 ? `${(unlitM / 1000).toFixed(1)} km` : `${unlitM} m`} without street lights`);
  // Where locals run: said when a fair share of the route is on ground runners really use.
  if ((s.localsFrac || 0) >= 0.2) highlights.push(`${Math.round(s.localsFrac * 20) * 5}% on paths local runners use`);
  const countryM = Math.round((s.countryFrac * s.distance) / 50) * 50;
  if (countryM >= 100) highlights.push(`${countryM >= 1000 ? `${(countryM / 1000).toFixed(1)} km` : `${countryM} m`} on unpaved lanes and tracks`);

  // Elevation profile, downsampled to ~80 points.
  const profile = [];
  let d = 0;
  const step = Math.max(1, Math.floor(route.nodes.length / 80));
  const part = outback && route.part ? route.part : null;
  for (let i = 0; i < route.nodes.length; i++) {
    if (i > 0) d += g.len[route.edges[i - 1]] + (part && i === route.turnIdx + 1 ? 2 * part.m : 0);
    if (i % step === 0 || i === route.nodes.length - 1) profile.push([d, g.z[route.nodes[i]]]);
  }

  const cues = buildCues(g, route);
  if (oneway) cues[cues.length - 1].text = 'You have arrived at your destination';
  let latlngs = route.nodes.map((v) => [g.lat[v], g.lon[v]]);
  let turnPoint = outback ? [g.lat[route.turnaround], g.lon[route.turnaround]] : null;
  if (part) {
    // The turnaround between two junctions: a point of its own on the line, where the voice
    // says "Turn around"; what comes after it is 2m further into the run.
    const t = part.m / g.len[part.e];
    turnPoint = [g.lat[part.from] + (g.lat[part.to] - g.lat[part.from]) * t, g.lon[part.from] + (g.lon[part.to] - g.lon[part.from]) * t];
    // The line goes out to the last junction (i), on to the turnaround, and back to that
    // junction: two points more, so everything after the turnaround moves two places on.
    const i = route.turnIdx;
    latlngs = [...latlngs.slice(0, i + 1), turnPoint, ...latlngs.slice(i)];
    const turnAt = cues.find((c) => c.type === 'uturn' && c.idx === i);
    for (const c of cues) {
      if (c === turnAt) { c.idx = i + 1; c.at += part.m; [c.lat, c.lon] = turnPoint; }
      else if (c.idx > i) { c.idx += 2; c.at += 2 * part.m; }
    }
    let alongTurn = 0;
    for (let k = 0; k < i; k++) alongTurn += g.len[route.edges[k]];
    for (const x of sights) if (x.at > alongTurn) x.at += 2 * part.m;
  }
  return {
    name,
    theme,
    heading: headingDeg,
    distance: s.distance,
    stats: s,
    score: route.score,
    highlights,
    profile,
    latlngs,
    sights: sights.map(({ name, local, kind, lat, lon, at, side }) => ({ name, local, kind, lat, lon, at, side })),
    cues,
    hasElevation: g.hasElevation,
    ...(route._fitFrom ? { _fitFrom: route._fitFrom } : {}),
    type: oneway ? 'oneway' : outback ? 'outback' : 'loop',
    kind: oneway ? route.kind : undefined,
    turnaround: turnPoint,
    // Every turnaround of a run of several out-and-backs, in running order: where, and how far into the run.
    turns: turns ? turns.map((t) => ({ lat: g.lat[t.node], lon: g.lon[t.node], at: t.at })) : undefined,
    dest: oneway ? [g.lat[route.nodes[route.nodes.length - 1]], g.lon[route.nodes[route.nodes.length - 1]]] : null,
    destName: oneway ? route.destName || null : undefined,
  };
}

// "twice", "3 times": how often one out-and-back is run.
export const timesText = (n) => (n === 2 ? 'twice' : `${n} times`);

// The card's line for a run of several out-and-backs: where the runner turns around. Two
// turnarounds are named by their distance into the run; more are evenly spaced.
export function turnsText(turns) {
  const km = (m) => `${(m / 1000).toFixed(1)} km`;
  if (turns.length === 2) return `Turns around at ${km(turns[0].at)} and ${km(turns[1].at)}`;
  return `Turns around ${turns.length} times: first at ${km(turns[0].at)}, then every ${km(turns[1].at - turns[0].at)}`;
}

function sightsText(list) {
  const names = list.map((x) => x.name);
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? ` +${names.length - 3} more` : '';
  return `Passes ${list.length} sight${list.length > 1 ? 's' : ''}: ${shown}${more}`;
}

/** "45 m climb · 42 m descent" */
export function climbText(s) {
  return `${Math.round(s.gain)} m climb · ${Math.round(s.loss ?? 0)} m descent`;
}

/**
 * "2 traffic lights · 5 road crossings" (crossings = streets to cross on foot, lit or not).
 * When the traffic-light data could not be fetched, the card says so rather than claiming none.
 */
// Where the run goes, in one line: the share on park paths, promenades and the seafront
// (the car-free ground the planner looks for first), and what the rest is.
export function whereText(s, g) {
  const pct = Math.round(s.promFrac * 20) * 5;
  const bySea = g.openSea && s.seaFrac >= 0.3;
  const ground = bySea ? 'the seafront promenade' : s.greenFrac >= s.waterFrac && s.greenFrac >= 0.2 ? 'park paths' : s.waterFrac >= 0.2 ? 'waterfront paths' : 'car-free paths';
  const restQuiet = s.promFrac < 0.99 ? Math.max(0, s.quietFrac - s.promFrac) / (1 - s.promFrac) : 1; // paths count as quiet too
  const rest = restQuiet >= 0.7 ? 'quiet streets' : 'streets';
  if (s.countryFrac >= 0.5) return `${Math.round(s.countryFrac * 20) * 5}% on unpaved lanes and tracks`;
  if (pct >= 95) return `All of it on ${ground}`;
  if (pct >= 60) return `${pct}% on ${ground}, the rest on ${rest}`;
  if (pct >= 25) return `${pct}% on ${ground}, ${100 - pct}% on ${rest}`;
  const near = s.waterFrac >= 0.25 ? ' near the water' : s.greenFrac >= 0.25 ? ' near the green' : '';
  return (restQuiet >= 0.7 ? 'Mostly quiet streets' : 'City streets') + near;
}

export function stopsText(s) {
  const n = (k, one, many) => (k === 0 ? `no ${many}` : k === 1 ? `1 ${one}` : `${k} ${many}`);
  // When the traffic-light source is down, the card simply says nothing about lights: the
  // junctions the graph guessed a light at are counted as the road crossings they surely are.
  const t = s.stopsKnown === false
    ? n(s.crossings + s.signals, 'road crossing', 'road crossings')
    : `${n(s.signals, 'traffic light', 'traffic lights')} · ${n(s.crossings, 'road crossing', 'road crossings')}`;
  return t[0].toUpperCase() + t.slice(1);
}

// ---------- Sightseeing ----------

const SIGHT_PASS_M = 60; // a sight counts as "passed" within 60 m of the route

/**
 * Landmarks the route passes, in running order, each with how far along the
 * route it comes (m) and on which side ('left' / 'right' / 'ahead').
 */
export function passedSights(g, route) {
  if (!g.sights?.length) return [];
  const nodes = route.nodes;
  // Distance along the route at each node.
  const along = new Float64Array(nodes.length);
  for (let i = 1; i < nodes.length; i++) along[i] = along[i - 1] + g.len[route.edges[i - 1]];
  const out = [];
  for (const sg of g.sights) {
    let best = -1;
    let bestD = SIGHT_PASS_M;
    for (let i = 0; i < nodes.length; i++) {
      const v = nodes[i];
      const dx = g.x[v] - sg.x;
      if (dx > bestD || dx < -bestD) continue;
      const d = Math.hypot(dx, g.y[v] - sg.y);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) continue;
    const a = nodes[Math.max(0, best - 1)];
    const b = nodes[Math.min(nodes.length - 1, best + 1)];
    const dirX = g.x[b] - g.x[a];
    const dirY = g.y[b] - g.y[a];
    const vx = sg.x - g.x[nodes[best]];
    const vy = sg.y - g.y[nodes[best]];
    const cross = dirX * vy - dirY * vx;
    const side = Math.hypot(vx, vy) < 12 ? 'ahead' : cross > 0 ? 'left' : 'right';
    out.push({ ...sg, at: along[best], side });
  }
  return out.sort((p, q) => p.at - q.at);
}

/**
 * Loops that visit landmarks: for slices of the compass around the start, pick
 * the most interesting sights that fit the distance, visit them in a sweep,
 * route through them, then stretch or trim the loop to the target distance.
 */
async function sightseeingTours(g, { start, comp, D }) {
  const sx = g.x[start];
  const sy = g.y[start];
  const pool = [];
  for (const sg of g.sights || []) {
    if (g.comp[sg.node] !== comp || sg.node === start) continue;
    const dx = g.x[sg.node] - sx;
    const dy = g.y[sg.node] - sy;
    const d = Math.hypot(dx, dy);
    if (d < 120 || d > 0.45 * D) continue;
    pool.push({ ...sg, d, ang: (Math.atan2(dx, dy) + 2 * Math.PI) % (2 * Math.PI) });
  }
  if (!pool.length) return [];
  const est = (stops) => {
    let L = 0;
    let px = sx;
    let py = sy;
    for (const p of stops) {
      L += Math.hypot(g.x[p.node] - px, g.y[p.node] - py);
      px = g.x[p.node];
      py = g.y[p.node];
    }
    return 1.3 * (L + Math.hypot(px - sx, py - sy));
  };
  const seen = new Set();
  const tours = [];
  for (let a0 = 0; a0 < 360; a0 += 30) {
    for (const width of [90, 150, 210, 300]) {
      const lo = (a0 * Math.PI) / 180;
      const span = (width * Math.PI) / 180;
      const inWin = pool.filter((p) => ((p.ang - lo + 2 * Math.PI) % (2 * Math.PI)) <= span);
      if (!inWin.length) continue;
      const rel = (p) => (p.ang - lo + 2 * Math.PI) % (2 * Math.PI);
      // Greedy: most interesting first, keep if the sweep still fits the distance.
      let stops = [];
      for (const p of [...inWin].sort((x, y) => y.weight - x.weight)) {
        const trial = [...stops, p].sort((x, y) => rel(x) - rel(y));
        if (est(trial) <= D * 1.05) stops = trial;
        if (stops.length >= 10) break;
      }
      if (!stops.length) continue;
      const key = stops.map((p) => p.node).join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      tours.push(stops);
    }
  }
  const out = [];
  for (const stops of tours) {
    const route = fitTour(g, start, stops.map((p) => p.node), D);
    if (route) out.push(route);
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

// Routes start -> stops -> start, then lengthens a short tour by bending its
// longest leg outward (or drops the last stop if too long), up to 4 tries.
function fitTour(g, start, stopNodes, D) {
  let stops = [...stopNodes];
  let extra = null; // { after: index in stops, x, y }
  let best = null;
  for (let iter = 0; iter < 5; iter++) {
    const wps = [start, ...stops];
    if (extra) {
      const w = g.nearest(extra.x, extra.y, { maxDist: 400, filter: (i) => g.comp[i] === g.comp[start] });
      if (w >= 0) wps.splice(extra.after + 1, 0, w);
    }
    wps.push(start);
    const route = routeThrough(g, wps.filter((v, i) => i === 0 || v !== wps[i - 1]));
    if (!route) return best;
    const err = (route.length - D) / D;
    if (!best || Math.abs(err) < Math.abs(best.err)) best = { ...route, err: Math.abs(err), errSigned: err, type: 'sightseeing' };
    if (Math.abs(err) < 0.06) break;
    if (err > 0) {
      if (stops.length <= 1) break;
      stops = stops.slice(0, -1); // too long: drop the last (least central) stop
      extra = null;
      continue;
    }
    // Too short: bend the longest leg outward to add the missing distance.
    const pts = [start, ...stops, start];
    let li = 0;
    let lmax = -1;
    for (let i = 0; i + 1 < pts.length; i++) {
      const l = Math.hypot(g.x[pts[i + 1]] - g.x[pts[i]], g.y[pts[i + 1]] - g.y[pts[i]]);
      if (l > lmax) { lmax = l; li = i; }
    }
    const a = pts[li];
    const b = pts[li + 1];
    const mx = (g.x[a] + g.x[b]) / 2;
    const my = (g.y[a] + g.y[b]) / 2;
    const deficit = (-err * D) / 1.3 + (extra ? extra.h * 0.5 : 0);
    const half = Math.max(lmax / 2, 1);
    const h = Math.sqrt(Math.max(0, (half + deficit / 2) ** 2 - half * half));
    // Outward = away from the start (or perpendicular if the leg touches it).
    let ox = mx - g.x[start];
    let oy = my - g.y[start];
    if (Math.hypot(ox, oy) < 50) { ox = -(g.y[b] - g.y[a]); oy = g.x[b] - g.x[a]; }
    const n = Math.hypot(ox, oy) || 1;
    extra = { after: li, x: mx + (ox / n) * h, y: my + (oy / n) * h, h };
  }
  return best && best.err <= 0.12 ? best : null;
}

// ---------- One way (point to point) ----------

/**
 * A one-way run: from the start to a destination (the hotel to a landmark, an inland
 * start to the beach) and not back. The cards: the best way by the running rules (the
 * costs applyPreferences put on the graph: promenades and park paths first, quiet streets,
 * never a road without a sidewalk but for a crossing), the shortest safe way (plain
 * length, the same roads kept out), and, when the distance asked for is clearly longer
 * than the way there, a longer way that goes round by the most scenic ground within reach
 * so the run comes to that distance. The distance is a wish, not a promise: the way there
 * is as long as it is, and the direct cards say their real length.
 * @param g     Graph (preferences already applied with applyPreferences)
 * @param opts  { startXY, destXY, distance: the wish in metres, prefs, terrain, destName }
 */
export async function planOneWay(g, { startXY, startStreet = null, destXY, distance: D, prefs = {}, terrain = 'any', destName = null }) {
  nodeAttrs(g);
  const maxComp = Math.max(...g.compSize);
  // Start and finish go on the nearest street or made path, like a loop's start; the finish
  // must be in the start's part of the network, or there is no way between them.
  const snapFilter = (i) => g.compSize[g.comp[i]] >= Math.min(300, maxComp * 0.5) && (g.allowCountry || !g.nodeCountryOnly?.[i]);
  const snapScore = (i, d) => d + (g.nodeRough[i] ? 250 : 0);
  const start = placeStart(g, startXY, { street: startStreet, filter: snapFilter, scoreFn: snapScore });
  if (start < 0) throw new Error('No runnable paths found near the start point. Try moving the pin onto a street.');
  const dest = g.nearest(destXY[0], destXY[1], { maxDist: 800, filter: (i) => snapFilter(i) && g.comp[i] === g.comp[start], scoreFn: snapScore });
  if (dest < 0) throw new Error('No runnable way reaches the finish from this start. Try moving the finish pin onto a street.');
  if (dest === start) throw new Error('The finish is right at the start. Pick a place further away.');

  const asRoute = (p, kind) => {
    let length = 0;
    for (const e of p.edges) length += g.len[e];
    return { nodes: p.nodes, edges: p.edges, length, type: 'oneway', kind, destName };
  };
  const best = g.shortestPath(start, dest);
  if (!best?.edges?.length) throw new Error("Couldn't find a way from the start to the finish on the map. Try another finish.");
  const candidates = [asRoute(best, 'scenic')];
  await sleep();

  // The shortest safe way: every made way at its length, with only the rules kept (no
  // sidewalk, steps, dirt trails priced as always), no stop or turn costs.
  const saved = { costF: g.costF.slice(), costB: g.costB.slice(), stopWeight: g.stopWeight, turnWeight: g.turnWeight };
  try {
    for (let e = 0; e < g.m; e++) {
      if (g.costF[e] === Infinity) continue;
      const c = g.hw[e] === HW.TRUNK ? BASE_COST[HW.TRUNK] : g.hw[e] === HW.STEPS ? BASE_COST[HW.STEPS] : g.rough[e] ? ROUGH_COST : 1;
      g.costF[e] = g.costB[e] = c;
    }
    g.stopWeight = 0;
    g.turnWeight = 0;
    const p = g.shortestPath(start, dest);
    if (p?.edges?.length) candidates.push(asRoute(p, 'shortest'));
  } finally {
    g.costF.set(saved.costF);
    g.costB.set(saved.costB);
    g.stopWeight = saved.stopWeight;
    g.turnWeight = saved.turnWeight;
  }
  await sleep();

  // When the best way is the shortest way too, a second option that leans harder on parks
  // and water, if the map has any to lean on.
  if (candidates.length < 2 || overlap(g, candidates[0], candidates[1]) >= 0.9) {
    applyPreferences(g, { prefs: { ...prefs, green: true, water: true }, terrain });
    try {
      const p = g.shortestPath(start, dest);
      if (p?.edges?.length) {
        const r = asRoute(p, 'scenic');
        if (candidates.every((c) => overlap(g, r, c) < 0.9) && r.length <= 1.6 * candidates[0].length) candidates.push(r);
      }
    } finally {
      applyPreferences(g, { prefs, terrain });
    }
  }

  // The wish is clearly longer than the way there: a longer way round, through scenery.
  const direct = candidates[0].length;
  if (D >= 1.2 * direct && D - direct >= 800) {
    for (const r of stretchedWays(g, { start, dest, D, prefs, terrain })) {
      r.destName = destName;
      r.directM = direct;
      if (candidates.every((c) => overlap(g, r, c) < 0.8)) { candidates.push(r); break; }
    }
  }

  for (const c of candidates) {
    // A direct way is as long as it is: no distance error. The longer way is measured against the wish.
    c.stats = routeStats(g, c, c.kind === 'stretched' ? D : c.length, prefs);
    c.score = scoreRoute(c.stats, prefs, terrain);
  }
  // A road with no sidewalk is for a crossing, not for running (the same cap as a loop's);
  // ways with more of it go only when nothing else reaches the finish.
  const trunkCap = (c) => Math.min(0.1 * c.stats.distance, 300 + 0.02 * c.stats.distance);
  const safe = candidates.filter((c) => c.stats.trunkFrac * c.stats.distance <= trunkCap(c));
  const chosen = safe.length ? safe : candidates;
  // Order: the best way first, the shortest second, then the rest.
  const rank = (c) => (c.kind === 'scenic' && c === candidates[0] ? 0 : c.kind === 'shortest' ? 1 : c.kind === 'scenic' ? 2 : 3);
  chosen.sort((a, b) => rank(a) - rank(b));
  return finish(g, chosen, start, prefs);
}

// Longer ways from start to finish that come to the distance D: through a point v where
// the best way start→v plus the best way v→finish (two Dijkstra trees) measures D, the
// most scenic such points first; a way whose two legs run over each other is dropped.
function stretchedWays(g, { start, dest, D, prefs, terrain, count = 2 }) {
  const walk = (root) => {
    const { order, prevArc } = g.shortestTree(root);
    const L = new Float64Array(g.n);
    const S = new Float64Array(g.n);
    const Sea = new Float64Array(g.n);
    const seen = new Uint8Array(g.n);
    for (const u of order) {
      seen[u] = 1;
      if (u === root) continue;
      const e = g.adjEdge[prevArc[u]];
      const p = g.other(e, u);
      L[u] = L[p] + g.len[e];
      S[u] = S[p] + g.len[e] * scenicOf(g, e, prefs);
      Sea[u] = Sea[p] + g.len[e] * g.sea[e];
    }
    // The tree path from u back to the root, as nodes u … root.
    const chain = (u) => {
      const out = [u];
      while (out[out.length - 1] !== root) { const v = out[out.length - 1]; out.push(g.other(g.adjEdge[prevArc[v]], v)); }
      return out;
    };
    return { L, S, Sea, seen, chain };
  };
  const A = walk(start);
  const B = walk(dest);
  const cands = [];
  for (let v = 0; v < g.n; v++) {
    if (!A.seen[v] || !B.seen[v] || v === start || v === dest) continue;
    const total = A.L[v] + B.L[v];
    if (Math.abs(total - D) > 0.08 * D) continue;
    cands.push({ v, rank: (A.S[v] + B.S[v]) / total + seaBoost((A.Sea[v] + B.Sea[v]) / total) });
  }
  cands.sort((a, b) => b.rank - a.rank);
  const picked = [];
  for (const { v } of cands.slice(0, 60)) {
    if (picked.length >= count) break;
    const nodes = A.chain(v).reverse().concat(B.chain(v).slice(1)); // start … v … finish
    const edges = [];
    let length = 0;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const e = g.edgeBetween(nodes[i], nodes[i + 1]);
      edges.push(e);
      length += g.len[e];
    }
    const route = { nodes, edges, length, type: 'oneway', kind: 'stretched' };
    route.stats = routeStats(g, route, D, prefs);
    if (route.stats.repeatFrac > 0.1 || route.stats.roughFrac > 0.1 || route.stats.trunkFrac > 0.1) continue;
    if (picked.some((o) => overlap(g, route, o) > 0.7)) continue;
    route.score = scoreRoute(route.stats, prefs, terrain);
    picked.push(route);
  }
  return picked.sort((a, b) => b.score - a.score);
}
