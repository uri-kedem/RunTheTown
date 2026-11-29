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
export async function planLoops(g, opts) {
  const { startXY, distance: D, prefs = {}, terrain = 'any', count = 3, bearings = 10, onProgress } = opts;
  nodeAttrs(g);

  const maxComp = Math.max(...g.compSize);
  // The start goes on the nearest street or made path; a bare path (unknown surface)
  // is used only when nothing better lies within ~250 m more.
  const start = g.nearest(startXY[0], startXY[1], {
    maxDist: 800,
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
  // Promenade loops: the scenic way out, then a different scenic way back (the other
  // bank of the river, the parallel park path) — a loop where a there-and-back was the
  // only landscape run before.
  candidates.push(...(await promenadeLoops(g, { start, D, prefs, terrain })));
  if (!candidates.length && !outbacks.length) {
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
    return landOf(s) + landscape + seaBoost(s.seaFrac) - (r.type === 'outback' ? 0.08 : 0) - (prefs.dark ? 2.5 * (s.unlitFrac || 0) : 0);
  };
  const pool = [...candidates, ...outbacks].filter((r) => r.stats.distErr <= 0.08);
  // Landscape runs only: when any run keeps LANDSCAPE_SHARE of its length on park paths,
  // boardwalks and promenades, nothing else is offered — a run that is 80% streets is no
  // fun, even if it touches the beach. Fewer than `count` options is fine then.
  const scenicPool = prefs.sights ? [] : pool.filter((r) => landOf(r.stats) >= LANDSCAPE_SHARE).sort((a, b) => promenadeOf(b) - promenadeOf(a));
  if (scenicPool.length) {
    for (const limit of [0.5, 0.7]) {
      for (const r of scenicPool) {
        if (chosen.length >= count) break;
        if (!chosen.includes(r) && chosen.every((o) => overlap(g, r, o) < limit)) chosen.push(r);
      }
    }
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
  return finish(g, chosen, start, prefs);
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
  const add = (tpl, ...ids) => {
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

  const picked = [];
  const sectorsUsed = new Set();
  for (const u of cands) {
    if (picked.length >= count) break;
    const sector = Math.round(
      ((Math.atan2(g.x[u] - g.x[start], g.y[u] - g.y[start]) * 180) / Math.PI + 360) / 45,
    ) % 8;
    if (sectorsUsed.has(sector)) continue;
    const out = [u];
    while (out[out.length - 1] !== start) {
      const v = out[out.length - 1];
      out.push(g.other(g.adjEdge[prevArc[v]], v));
    }
    out.reverse(); // start ... turnaround
    const nodes = out.concat(out.slice(0, -1).reverse());
    const edges = [];
    let length = 0;
    for (let i = 0; i + 1 < nodes.length; i++) {
      const e = g.edgeBetween(nodes[i], nodes[i + 1]);
      edges.push(e);
      length += g.len[e];
    }
    const route = { nodes, edges, length, type: 'outback', turnaround: u };
    if (picked.some((o) => overlap(g, route, o) > 0.5)) continue;
    route.stats = routeStats(g, route, D, prefs);
    if (route.stats.roughFrac > 0.1 || route.stats.trunkFrac > 0.1) continue; // not a there-and-back on a trail of unknown surface or along an arterial
    route.score = scoreRoute({ ...route.stats, repeatFrac: 0 }, prefs, terrain);
    sectorsUsed.add(sector);
    picked.push(route);
  }
  return picked;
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
  let total = 0, green = 0, water = 0, sea = 0, quiet = 0, busy = 0, trunk = 0, gain = 0, loss = 0, repeated = 0, scenic = 0, prom = 0, rough = 0, country = 0, unlit = 0, land = 0;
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
    if (seen.has(e)) repeated += L;
    seen.add(e);
    const kind = g.stopOnArc(route.nodes[i], e, route.nodes[i + 1]);
    if (kind === 2) signals++;
    else if (kind === 1) crossings++;
    const dz = g.z[route.nodes[i + 1]] - g.z[route.nodes[i]];
    if (dz > 0) gain += dz;
    else loss -= dz;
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
  if (outback) highlights.push('Same way there and back');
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
  const countryM = Math.round((s.countryFrac * s.distance) / 50) * 50;
  if (countryM >= 100) highlights.push(`${countryM >= 1000 ? `${(countryM / 1000).toFixed(1)} km` : `${countryM} m`} on unpaved lanes and tracks`);

  // Elevation profile, downsampled to ~80 points.
  const profile = [];
  let d = 0;
  const step = Math.max(1, Math.floor(route.nodes.length / 80));
  for (let i = 0; i < route.nodes.length; i++) {
    if (i > 0) d += g.len[route.edges[i - 1]];
    if (i % step === 0 || i === route.nodes.length - 1) profile.push([d, g.z[route.nodes[i]]]);
  }

  const cues = buildCues(g, route);
  if (oneway) cues[cues.length - 1].text = 'You have arrived at your destination';
  return {
    name,
    theme,
    heading: headingDeg,
    distance: s.distance,
    stats: s,
    score: route.score,
    highlights,
    profile,
    latlngs: route.nodes.map((v) => [g.lat[v], g.lon[v]]),
    sights: sights.map(({ name, local, kind, lat, lon, at, side }) => ({ name, local, kind, lat, lon, at, side })),
    cues,
    hasElevation: g.hasElevation,
    type: oneway ? 'oneway' : outback ? 'outback' : 'loop',
    kind: oneway ? route.kind : undefined,
    turnaround: outback ? [g.lat[route.turnaround], g.lon[route.turnaround]] : null,
    dest: oneway ? [g.lat[route.nodes[route.nodes.length - 1]], g.lon[route.nodes[route.nodes.length - 1]]] : null,
    destName: oneway ? route.destName || null : undefined,
  };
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
export async function planOneWay(g, { startXY, destXY, distance: D, prefs = {}, terrain = 'any', destName = null }) {
  nodeAttrs(g);
  const maxComp = Math.max(...g.compSize);
  // Start and finish go on the nearest street or made path, like a loop's start; the finish
  // must be in the start's part of the network, or there is no way between them.
  const snapFilter = (i) => g.compSize[g.comp[i]] >= Math.min(300, maxComp * 0.5) && (g.allowCountry || !g.nodeCountryOnly?.[i]);
  const snapScore = (i, d) => d + (g.nodeRough[i] ? 250 : 0);
  const start = g.nearest(startXY[0], startXY[1], { maxDist: 800, filter: snapFilter, scoreFn: snapScore });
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
