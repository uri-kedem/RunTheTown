// Offline engine test on a synthetic city. Run: node tests/test-planner.mjs
import { RouteEngine } from '../js/engine.js';
import { stopsText, LANDSCAPE_SHARE, placeNameChoices } from '../js/planner.js';
import { PlaceNames } from '../js/placenames.js';
import { makeProjection } from '../js/geo.js';
import { parseOverpass, fetchStops, fetchUnlit, gridBboxFor, litKind, STOP, classifyFeature, buriedWater } from '../js/osm.js';
import { LIT } from '../js/graph.js';
import { sunAltitude, darkForRun } from '../js/geo.js';
import { ElevationGrid } from '../js/elevation.js';
import { syntheticOverpass, hillElevation, CENTER } from './synthetic-city.mjs';
import { makeMockMapBackend } from './mock-vectortiles.mjs';

const city = syntheticOverpass();
const fakeElev = async (proj, radius) => {
  const n = 30;
  const step = (2 * radius) / (n - 1);
  const v = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) v[r * n + c] = hillElevation(c * step - radius, r * step - radius);
  return new ElevationGrid(proj, radius, n, v);
};

const engine = new RouteEngine({ fetchImpl: makeMockMapBackend(city), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
let failures = 0;
const check = (cond, msg) => {
  console.log(`  ${cond ? 'PASS' : 'FAIL'} ${msg}`);
  if (!cond) failures++;
};
const fmt = (r) =>
  `${r.type === 'outback' ? '[O&B] ' : ''}lights ${r.stats.signals} cross ${r.stats.crossings} | ${(r.distance / 1000).toFixed(2)} km | green ${(r.stats.greenFrac * 100) | 0}% water ${(r.stats.waterFrac * 100) | 0}% ` +
  `prom ${(r.stats.promFrac * 100) | 0}% busy ${(r.stats.busyFrac * 100) | 0}% repeat ${(r.stats.repeatFrac * 100) | 0}% gain ${Math.round(r.stats.gain)} m | ${r.name}`;

const loopsOnly = (rs) => rs.filter((r) => r.type === 'loop');
async function run(label, opts, { all = false } = {}) {
  const t = Date.now();
  const routes = await engine.plan({ lat: CENTER[0], lon: CENTER[1], ...opts });
  console.log(`\n${label} (${Date.now() - t} ms)`);
  routes.forEach((r) => console.log('   ' + fmt(r)));
  // Loop checks ignore the extra out-and-back; when only landscape runs are offered
  // (all there-and-backs), those are what we check.
  return all || !loopsOnly(routes).length ? routes : loopsOnly(routes);
}

const best = (rs, key) => Math.max(...rs.map((r) => r.stats[key]));

for (const km of [3, 5, 10, 15]) {
  const rs = await run(`${km} km, no preferences`, { distanceKm: km, prefs: {}, terrain: 'any' }, { all: true });
  const landscapeOnly = rs.every((r) => r.stats.promFrac >= LANDSCAPE_SHARE);
  check(rs.length === 3 || landscapeOnly, `returns 3 options, or only landscape runs (${rs.length} offered, all ≥ 60% promenade / park path: ${landscapeOnly})`);
  const promOf = (r) => r.stats.promFrac + 0.5 * Math.max(r.stats.waterFrac, r.stats.greenFrac);
  check(promOf(rs[0]) >= Math.max(...rs.map(promOf)) - 0.09, 'the first option is the promenade / park / waterfront run');
  check(rs.every((r) => Math.abs(r.distance / 1000 - km) / km < 0.08), 'all within 8% of target distance');
  check(loopsOnly(rs).every((r) => r.stats.repeatFrac < 0.2), 'little back-tracking on the loops');
  // No two options are the same run (an out-and-back's streets count twice, so two
  // there-and-backs along one street are a full overlap, not half).
  const shareOf = (a, b) => { const sb = new Set(b.latlngs.map((p) => p.join(','))); let n = 0; for (const p of a.latlngs) if (sb.has(p.join(','))) n++; return n / Math.min(a.latlngs.length, b.latlngs.length); };
  check(rs.every((a, i) => rs.every((b, j) => i === j || shareOf(a, b) < 0.9)), 'no two options share 90% of their points');
}

const plain = await run('6 km plain', { distanceKm: 6, prefs: {}, terrain: 'any' });
check(plain.some((r) => r.stats.promFrac >= 0.15), 'plain routes use the pedestrian street / boulevard walkway (promenades)');
check(plain.every((r) => /^(All of it on|\d+% on|Mostly quiet streets|City streets)/.test(r.highlights[0]) && !r.highlights.some((h) => /turn/.test(h))), 'cards open with where the run goes and show no turn counts');
check(plain.every((r) => r.highlights.some((h) => /^\d+ m climb · \d+ m descent$/.test(h)) && r.highlights.some((h) => /traffic light/.test(h) && /road crossing/.test(h))), 'cards state climb & descent, traffic lights and road crossings');
console.log('   card: ' + plain[0].highlights.join(' | '));
check(stopsText({ stopsKnown: false, signals: 0, crossings: 2 }) === '2 road crossings' && !/light|unknown/.test(stopsText({ stopsKnown: false, signals: 0, crossings: 0 })), 'with the traffic-light source down, the card says nothing about lights');

// Unmarked tracks: the city has a dirt track, an unpaved wadi trail, a mountain-bike
// singletrack and a bare (surface-less) trail through a wood, all cutting diagonally
// through the grid. No route may use them; the paved garden path of the same shape is fine.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const xy = ([la, lo]) => [(lo - CENTER[1]) * kx, (la - CENTER[0]) * ky];
  const onLine = (p, a, b) => { const [x, y] = p; const cross = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (Math.abs(cross) / len > 3) return false; const t = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / (len * len); return t > -0.01 && t < 1.01; };
  // ... plus the footpath through the army base, the private drive and (as a last resort only) the factory alley.
  const BAD = [[[-800, -800], [800, 800]], [[-800, 800], [800, -800]], [[900, -1500], [1500, -900]], [[900, -900], [1700, -100]], [[-1700, -1700], [-900, -900]], [[-800, -1250], [-300, -1250]], [[300, -1700], [1100, -900]]];
  const GOOD = [[-1500, -900], [-900, -1500]];
  const usesLine = (r, [a, b]) => { const pts = r.latlngs.map(xy); let n = 0; for (let i = 1; i < pts.length; i++) if (onLine(pts[i - 1], a, b) && onLine(pts[i], a, b) && Math.abs(pts[i][0] - pts[i - 1][0]) > 50 && Math.abs(pts[i][1] - pts[i - 1][1]) > 50) n++; return n; };
  let bad = 0, good = 0, tested = 0;
  for (const km of [4, 6, 8, 12]) for (const prefs of [{}, { green: true }, { quiet: true }]) {
    const rs = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: km, prefs, terrain: 'any' });
    for (const r of rs) { tested++; for (const L of BAD) bad += usesLine(r, L); good += usesLine(r, GOOD); }
  }
  check(bad === 0, `no route uses the dirt track, the unpaved trail, the singletrack, the wood trail, the army-base path, the private drive or the factory alley (${tested} routes checked)`);
  console.log(`   the paved garden path of the same shape is allowed (used in ${good} segments)`);
  const area = engine.area || engine.lastArea;
  const g = area?.graph;
  if (g) {
    let rough = 0; for (let e = 0; e < g.m; e++) rough += g.rough[e];
    console.log(`   graph: ${g.m} edges, ${rough} rough (bare paths of unknown surface), ${g.skippedWild} bare paths dropped in open country`);
    check(rough > 0 && g.skippedWild >= 1, 'the bare park path stays (penalised) while the bare wood trail is dropped');
    check(g.skippedClosed >= 1, `the path through the army base is not in the network (${g.skippedClosed} ways dropped on closed ground)`);
    const named = (nm) => { let n = 0; for (let e = 0; e < g.m; e++) if (g.names[g.edgeName[e]]?.name === nm) n++; return n; };
    check(g.skippedAfloat >= 2 && named('Pontoon 100') === 0 && named('Pontoon 250') === 0 && named('Marina Promenade') > 0, `the marina pontoons are out, the promenade stays (${g.skippedAfloat} afloat ways dropped, promenade edges ${named('Marina Promenade')})`);
    let quay = 0, tayelet = 0;
    for (let i = 0; i < g.n; i++) { if (g.y[i] < -10 && g.y[i] > -390) { if (Math.abs(g.x[i] - 2080) < 2) quay++; if (Math.abs(g.x[i] - 2020) < 2) tayelet++; } }
    check(quay === 0 && tayelet > 0, `the unnamed dock quay along the basin is out, the promenade 80 m inland is in (quay nodes ${quay}, promenade nodes ${tayelet})`);
    console.log(`   dropped as private: ${area?.audit?.dropped?.private ?? 'n/a'}`);
  }
}

// Trunk roads (highway=trunk). The quarter east of the river hangs off "Route 90
// Boulevard", a trunk, like Eilat's streets hang off Route 90: routes from there must
// exist (the trunk keeps the network in one piece), while routes from the centre, where
// the grid offers alternatives, must not run along it. Its slip road is never used.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const ll = (x, y) => [CENTER[0] + y / ky, CENTER[1] + x / kx];
  const xy = ([la, lo]) => [(lo - CENTER[1]) * kx, (la - CENTER[0]) * ky];
  const [la, lo] = ll(2600, 300);
  let quarter = [];
  try { quarter = await engine.plan({ lat: la, lon: lo, distanceKm: 5, prefs: {}, terrain: 'any' }); } catch (err) { console.log('   ' + err.message); }
  console.log(`\n5 km from the trunk-road quarter: ${quarter.map(fmt).join('\n   ') || 'no route'}`);
  check(quarter.length >= 1 && quarter.every((r) => Math.abs(r.distance - 5000) / 5000 < 0.1), `routes exist from the quarter that hangs off the trunk (${quarter.length} options)`);
  check(quarter.length >= 1 && quarter.some((r) => r.type === 'loop'), 'at least one of them is a loop (over the trunk bridge into town)');
  check(quarter.every((r) => r.stats.trunkFrac < 0.35), 'the trunk is used only to get in and out, not run along');
  const onSlip = (r) => r.latlngs.map(xy).some(([x, y]) => x > 3050 && y < -50);
  check(!quarter.some(onSlip), 'no route uses the trunk slip road');
  const g = engine.area.graph;
  let trunkEdges = 0; for (let e = 0; e < g.m; e++) if (g.hw[e] === 6) trunkEdges++;
  check(trunkEdges >= 10 && trunkEdges <= 14, `the trunk is in the network (${trunkEdges} edges), its slip road is not`);
  const centre = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 8, prefs: {}, terrain: 'any' });
  check(centre.every((r) => r.stats.trunkFrac === 0), 'routes from the centre never run along the trunk');
}
const green = await run('6 km parks', { distanceKm: 6, prefs: { green: true }, terrain: 'any' });
check(best(green, 'greenFrac') >= best(plain, 'greenFrac') - 0.05, 'park preference finds (about) the greenest routes');
check(green.every((r) => r.stats.greenFrac > 0.25), 'all park options are >25% green');
// The river is 1.9 km from the start, so test a distance that can reach it.
const plain10 = await run('10 km plain', { distanceKm: 10, prefs: {}, terrain: 'any' });
const water = await run('10 km waterfront', { distanceKm: 10, prefs: { water: true }, terrain: 'any' });
// Max possible here without repeating streets is ~33% (grid streets out and back).
check(water[0].stats.waterFrac > 0.25, 'waterfront preference gives >25% along water');
check(best(water, 'waterFrac') >= best(plain10, 'waterFrac') - 0.01, 'waterfront preference is at least as much along the water as no preference');
const quiet = await run('6 km quiet', { distanceKm: 6, prefs: { quiet: true }, terrain: 'any' });
check(quiet[0].stats.busyFrac <= plain[0].stats.busyFrac + 0.01, 'quiet preference does not add busy roads');
const flat = await run('8 km flat', { distanceKm: 8, prefs: {}, terrain: 'flat' });
const hilly = await run('8 km hilly', { distanceKm: 8, prefs: {}, terrain: 'hilly' });
check(hilly[0].stats.gain > flat[0].stats.gain * 1.5, 'hilly gives clearly more climbing than flat');

// Out & back: the river is too far for a loop to spend much time on it, so the
// promenade option (first) is a there-and-back along the water.
const ob = await run('6 km waterfront (out & back expected)', { distanceKm: 6, prefs: { water: true }, terrain: 'any' }, { all: true });
const outback = ob.find((r) => r.type === 'outback');
check(!!outback, 'offers an out-and-back option');
check(ob.length === 3 || ob.every((r) => r.stats.promFrac >= LANDSCAPE_SHARE), 'still 3 options, or landscape runs only');
check(outback && Math.abs(outback.distance - 6000) / 6000 < 0.03, 'out-and-back within 3% of distance');
check(ob[0] === outback && outback.stats.waterFrac >= Math.max(...ob.filter((r) => r.type === 'loop').map((r) => r.stats.waterFrac)) + 0.1, 'the out-and-back along the water comes first, clearly more waterfront than the loops');
check(outback && outback.turnaround, 'out-and-back has a turnaround point');
const lat0 = outback.latlngs[0], latN = outback.latlngs[outback.latlngs.length - 1];
check(Math.abs(lat0[0] - latN[0]) < 1e-9 && Math.abs(lat0[1] - latN[1]) < 1e-9, 'out-and-back returns to start');
const noOb = await run('6 km parks (park is close, loops are scenic)', { distanceKm: 6, prefs: { green: true }, terrain: 'any' }, { all: true });
console.log('   out & back offered:', noOb.some((r) => r.type === 'outback'));

// Stop avoidance, precise check: two ways from A to B. The direct street is
// 1000 m with 3 signalized junctions; a parallel street is 1300 m with none.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const ll = (x, y) => ({ lat: CENTER[0] + y / ky, lon: CENTER[1] + x / kx });
  const els = [];
  let id = 1;
  const node = (x, y, tags) => { els.push({ type: 'node', id, ...ll(x, y), ...(tags ? { tags } : {}) }); return id++; };
  const A = node(0, 0), B = node(1000, 0);
  const sigs = [250, 500, 750].map((x) => node(x, 0, { highway: 'traffic_signals' }));
  const sideStubs = [250, 500, 750].map((x) => node(x, -100)); // make the signal nodes real junctions
  const p1 = node(0, 150), p2 = node(1000, 150);
  els.push({ type: 'way', id: 1, nodes: [A, ...sigs, B], tags: { highway: 'residential' } });
  els.push({ type: 'way', id: 2, nodes: [A, p1, p2, B], tags: { highway: 'residential' } });
  sigs.forEach((sgn, i) => els.push({ type: 'way', id: 10 + i, nodes: [sgn, sideStubs[i]], tags: { highway: 'residential' } }));
  const { Graph } = await import('../js/graph.js');
  const { makeProjection } = await import('../js/geo.js');
  const g = new Graph(parseOverpass({ elements: els }), makeProjection(...CENTER), null, null);
  const len = (p) => p.edges.reduce((a, e) => a + g.len[e], 0);
  g.stopWeight = 0;
  const direct = g.shortestPath(0, 4); // A is index 0, B is index 4 (order of first appearance)
  g.stopWeight = 1;
  const avoid = g.shortestPath(0, 4);
  console.log(`\nstop avoidance: ignoring -> ${Math.round(len(direct))} m, avoiding -> ${Math.round(len(avoid))} m`);
  check(Math.abs(len(direct) - 1000) < 5, 'without avoidance takes the short street with 3 lights');
  check(Math.abs(len(avoid) - 1300) < 5, 'with avoidance takes the 300 m longer street with no lights');
}

// Whole-route check: same request with and without avoiding stops.
const withStops = await run('8 km, ignoring stops', { distanceKm: 8, prefs: { avoidStops: false }, terrain: 'any' });
const noStops = await run('8 km, avoiding stops', { distanceKm: 8, prefs: {}, terrain: 'any' });
const sig = (rs) => rs.reduce((a, r) => a + r.stats.signals, 0) / rs.length;
console.log(`   avg traffic lights per route: ignoring ${sig(withStops).toFixed(1)}, avoiding ${sig(noStops).toFixed(1)}`);
check(sig(noStops) <= sig(withStops), 'avoiding never adds traffic lights');
check(noStops.every((r) => Math.abs(r.distance - 8000) / 8000 < 0.08), 'still within 8% of distance');

// Messy city: break ways into single segments and drop 25% of them.
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const messy = () => {
  const json = syntheticOverpass();
  const out = [];
  let wayId = 1e6;
  for (const el of json.elements) {
    if (el.type === 'way' && el.nodes) {
      for (let i = 0; i + 1 < el.nodes.length; i++) {
        if (rand() > 0.25) out.push({ ...el, id: wayId++, nodes: [el.nodes[i], el.nodes[i + 1]] });
      }
    } else out.push(el);
  }
  return { elements: out };
};
const messyEngine = new RouteEngine({ fetchImpl: makeMockMapBackend(messy()), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
for (const km of [4, 8, 12]) {
  const t = Date.now();
  const rs = loopsOnly(await messyEngine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: km, prefs: { green: true, quiet: true }, terrain: 'any' }));
  console.log(`\nmessy city ${km} km (${Date.now() - t} ms)`);
  rs.forEach((r) => console.log('   ' + fmt(r)));
  check(rs.length >= 2, 'finds at least 2 options');
  check(rs.every((r) => Math.abs(r.distance / 1000 - km) / km < 0.1), 'all within 10% of target');
  check(rs.every((r) => r.stats.repeatFrac < 0.25), 'limited back-tracking');
}

// Sightseeing: only landmarks worth a detour, English names where available.
{
  const plain = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 8, prefs: {}, terrain: 'any' });
  const tour = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 8, prefs: { sights: true }, terrain: 'any' });
  console.log('\n8 km sightseeing');
  tour.forEach((r) => console.log(`   ${fmt(r)} | ${r.sights.map((x) => x.name).join(', ')}`));
  const names = tour.flatMap((r) => r.sights.map((x) => x.name));
  const kinds = new Set(tour.flatMap((r) => r.sights.map((x) => x.kind)));
  check(tour.some((r) => r.theme.startsWith('Sightseeing')), 'offers sightseeing routes');
  check(Math.max(...tour.map((r) => r.sights.length)) >= 3, 'best tour passes at least 3 landmarks');
  check(Math.max(...tour.map((r) => r.sights.length)) > Math.max(...plain.map((r) => r.sights.length)), 'more landmarks than without the preference');
  check(!names.some((n) => /Fountain|Gallery|Synagogue|Plaque|פסל/.test(n)), 'fountains, galleries, synagogues, plaques and unnamed art are not sights');
  check([...kinds].every((k) => /museum|monument|memorial|castle|fort|ruins|viewpoint|theatre|artwork|clock tower/.test(k)), `only landmark kinds (${[...kinds].join(', ')})`);
  check(tour.every((r) => Math.abs(r.distance - 8000) / 8000 < 0.1), 'tours within 10% of the distance');
}

// Running spots: the athletics track and the big park, each with a lap route.
{
  const routes = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 8, prefs: {}, terrain: 'any' });
  const places = routes.places;
  console.log('\nrunning spots: ' + places.map((p) => `${p.kind} ${p.name} (${p.lapM} m lap, ${Math.round(p.fromStart)} m away)`).join(' | '));
  const track = places.find((p) => p.kind === 'track');
  const park = places.find((p) => p.kind === 'park');
  check(track && track.name === 'Central Stadium' && track.lapM === 400, 'finds the athletics track, named after its stadium, 400 m lap');
  check(park && park.name === 'Central Park' && park.lapM >= 1500 && park.lapM <= 5000 && park.loop.stats.greenFrac >= 0.9, 'finds the park with an inner loop on its paths');
  check(!places.some((p) => p.name === 'Park Fountain'), 'no stray places');
  const stadium = places.find((p) => p.kind === 'stadium');
  check(stadium && stadium.name === 'Riverside Athletics Stadium' && !stadium.ring && engine.routeAtPlace(stadium) === null, 'an athletics stadium known only by name is listed (3 km away), without a lap route');
  check(!places.some((p) => /Hoops|Football/.test(p.name)), 'basketball arenas and football stadiums are not running spots');
  for (const p of places.filter((q) => q.ring)) {
    const r = engine.routeAtPlace(p);
    const laps = r.cues.filter((c) => c.type === 'lap');
    console.log(`   ${r.name}: ${(r.distance / 1000).toFixed(2)} km, ${r.place.laps} laps, ${r.cues.length} cues, ${r.latlngs.length} points | ${r.highlights.join(' · ')}`);
    check(Math.abs(r.distance - 8000) / 8000 < 0.12, `${p.kind} lap route close to 8 km`);
    check(r.place.laps >= 2 && laps.length === r.place.laps, `${p.kind} route has a lap cue per lap`);
    check(r.cues[0].type === 'depart' && r.cues[r.cues.length - 1].type === 'arrive' && r.cues.every((c, i) => !i || c.at >= r.cues[i - 1].at), `${p.kind} cues in order`);
    check(r.highlights.some((h) => /to get there and back/.test(h)), `${p.kind} route runs there and back`);
    check(r.latlngs.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1])), `${p.kind} route has valid points`);
  }
}

// Running spots before any search: the preview loads the map once; the plan reuses it.
{
  const fetchImpl = makeMockMapBackend(syntheticOverpass());
  const eng = new RouteEngine({ fetchImpl, fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
  const [spots, routes] = await Promise.all([
    eng.previewSpots(CENTER[0], CENTER[1], { distanceKm: 5 }),
    eng.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 5, prefs: {}, terrain: 'any' }),
  ]);
  console.log(`\npreview: ${spots.map((p) => `${p.kind} ${p.name}`).join(', ')} | tiles fetched: ${fetchImpl.calls.tiles}`);
  check(spots.length === 3 && spots.some((p) => p.kind === 'track' && p.ring) && spots.some((p) => p.kind === 'park') && spots.some((p) => p.kind === 'stadium'), 'preview finds the track, the park and the far stadium');
  check(fetchImpl.calls.tiles <= 30, 'preview and plan share one map download');
  const lap = eng.routeAtPlace(spots.find((p) => p.kind === 'track'), { lat: CENTER[0], lon: CENTER[1], distanceKm: 5, prefs: {} });
  check(lap.type === 'laps' && Math.abs(lap.distance - 5000) / 5000 < 0.15 && lap.sights.length === 0, 'lap route from the preview, no sight callouts without the option');
  check(routes.every((r) => r.sights.length === 0 && !r.highlights.some((h) => /sight/.test(h))), 'plain routes mention no sights');
}

// Fluent routes: turn costs in the search should cut the number of turns.
{
  const turnsFor = async (turnWeight) => {
    let turns = 0, km = 0;
    for (const [d, prefs] of [[5, {}], [6, { quiet: true }], [8, { green: true }], [8, { sights: true }], [10, { water: true }], [12, {}]]) {
      const rs = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: d, prefs, terrain: 'any', turnWeight });
      for (const r of rs) { turns += r.stats.turns; km += r.distance / 1000; }
    }
    return turns / km;
  };
  const without = await turnsFor(0);
  const withTurns = await turnsFor(1);
  console.log(`\nturns per km: without turn costs ${without.toFixed(2)}, with ${withTurns.toFixed(2)}`);
  check(withTurns < without * 0.88, 'turn costs give at least 12% fewer turns');
  check(withTurns < 2, 'under 2 turns per km on the grid city');
}

// Promenade loops: from a start by the river, an 8 km run should be a loop — out along
// the west-bank promenade, back on the east-bank path over the footbridges — not only
// a there-and-back, and still a landscape run.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const at = (x, y) => ({ lat: CENTER[0] + y / ky, lon: CENTER[1] + x / kx });
  const rs = await engine.plan({ ...at(1900, 0), distanceKm: 8, prefs: {}, terrain: 'any' });
  console.log('\nby the river 8 km: ' + rs.map((r) => `${r.type} ${r.name} ${(r.distance / 1000).toFixed(2)} km prom ${(r.stats.promFrac * 100) | 0}% repeat ${(r.stats.repeatFrac * 100) | 0}%`).join(' | '));
  const loop = rs.find((r) => r.type === 'loop');
  check(!!loop && loop.stats.promFrac >= 0.8 && loop.stats.repeatFrac < 0.15, `a promenade loop over both banks is offered (${loop ? `prom ${(loop.stats.promFrac * 100) | 0}%, repeat ${(loop.stats.repeatFrac * 100) | 0}%` : 'no loop'})`);
  check(rs.every((r) => r.stats.promFrac >= LANDSCAPE_SHARE), 'and every option is a landscape run');
}

// Ramat Aviv: a river bank 1 km east of home and the sea 3 km west. Whenever the run is
// long enough to reach the sea, the first option is the beach promenade, not the river.
{
  const coastal = syntheticOverpass({ size: 12000, spacing: 100, riverX: 1000, seaX: -3000, fullGrid: true });
  const eng = new RouteEngine({ fetchImpl: makeMockMapBackend(coastal), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
  for (const km of [8, 10, 12]) {
    const rs = await eng.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: km, prefs: {}, terrain: 'any' });
    console.log(`\nRamat Aviv ${km} km: ` + rs.map((r) => `${r.name} sea ${(r.stats.seaFrac * 100) | 0}% water ${(r.stats.waterFrac * 100) | 0}%`).join(' | '));
    // The beach comes first — unless the way there is mostly streets while a park path
    // or river promenade can carry the whole run: then only landscape runs are offered.
    const seaFirst = rs[0].stats.seaFrac >= 0.15 && /sea/i.test(rs[0].name);
    const landscapeOnly = rs.every((r) => r.stats.promFrac >= LANDSCAPE_SHARE);
    check((rs.length === 3 && seaFirst) || landscapeOnly, `${km} km from home: the beach promenade first (${seaFirst}), or landscape runs only (${landscapeOnly}, ${rs.length} offered)`);
    check(rs.every((r) => Math.abs(r.distance / 1000 - km) / km < 0.1), 'within 10% of the distance');
  }
  {
    // The beach promenade is a bare-surface path with bikes designated: a bike route, so not rough,
    // and it counts as the promenade (prom 1) — never a ×3 trail.
    const g = eng.area.graph;
    let promEdges = 0, roughBike = 0, bikeEdges = 0;
    for (let e = 0; e < g.m; e++) if (g.bike[e]) { bikeEdges++; if (g.rough[e]) roughBike++; if (g.prom[e] >= 1 && g.sea[e] > 0) promEdges++; }
    check(bikeEdges > 50 && roughBike === 0 && promEdges > 50, `the seafront bike route is a promenade, not a trail (${bikeEdges} bike edges, ${roughBike} rough, ${promEdges} seaside promenade edges)`);
  }
  {
    // The harbour basin on the coast is found from the tiles alone (a water polygon in the
    // sea): its unnamed quay is out of the network, the promenade detour around it is in.
    const g = eng.area.graph;
    let quay = 0, detour = 0;
    for (let i = 0; i < g.n; i++) { if (g.y[i] > 2010 && g.y[i] < 2290) { if (Math.abs(g.x[i] - (-3000 + 115)) < 2) quay++; if (Math.abs(g.x[i] - (-3000 + 160)) < 2) detour++; } }
    check(quay === 0 && detour > 0, `the harbour quay is out, the promenade detour stays (quay nodes ${quay}, detour nodes ${detour})`);
  }
  const short = await eng.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 4, prefs: {}, terrain: 'any' });
  check(short.length === 3 && short.every((r) => r.stats.seaFrac === 0), '4 km from home: the sea is out of reach, three routes anyway');
}

// One way, point to point: from the centre west along the busy avenue to a point 1.6 km away.
// The best way leaves the avenue for the car-free Market Lane and the quiet streets; the
// shortest safe way is the avenue itself (it has sidewalks; its four lights do not count for
// the shortest). Every card ends at the finish and keeps off roads without a sidewalk.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const ll = (x, y) => [CENTER[0] + y / ky, CENTER[1] + x / kx];
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * ky, (a[1] - b[1]) * kx);
  const trunkCap = (r) => Math.min(0.1 * r.distance, 300 + 0.02 * r.distance);
  const B = ll(-1600, 0);
  const t = Date.now();
  const rs = await engine.planOneWay({ lat: CENTER[0], lon: CENTER[1], toLat: B[0], toLon: B[1], destName: 'Founders Memorial', distanceKm: 0, prefs: {}, terrain: 'any' });
  console.log(`\none way, 1.6 km west (${Date.now() - t} ms)`);
  rs.forEach((r) => console.log(`   ${r.kind}: ${(r.distance / 1000).toFixed(2)} km | prom ${(r.stats.promFrac * 100) | 0}% busy ${(r.stats.busyFrac * 100) | 0}% lights ${r.stats.signals} | ${r.name} | ${r.highlights.join(' / ')}`));
  check(rs.length >= 2 && rs.every((r) => r.type === 'oneway'), `at least two one-way cards (${rs.length})`);
  check(rs.every((r) => dist(r.latlngs[r.latlngs.length - 1], B) <= 40), 'every card ends within 40 m of the finish');
  check(rs.every((r) => dist(r.latlngs[0], CENTER) <= 40), 'every card starts at the start');
  check(rs.every((r) => r.stats.trunkFrac * r.distance <= trunkCap(r)), 'no card runs on a road without a sidewalk beyond a crossing');
  const scenic = rs[0], shortest = rs.find((r) => r.kind === 'shortest');
  check(scenic.kind === 'scenic' && !!shortest, 'the best way comes first, the shortest safe way is among the cards');
  check(shortest && shortest.distance <= scenic.distance + 1, 'the shortest way is no longer than the best way');
  check(shortest && scenic.stats.promFrac + scenic.stats.greenFrac > shortest.stats.promFrac + shortest.stats.greenFrac + 0.2, 'the best way has clearly more promenade and park under its feet than the shortest');
  check(shortest && Math.abs(shortest.distance - 1600) < 60 && shortest.stats.signals >= 3, 'the shortest safe way is the avenue (1.6 km, with its traffic lights)');
  check(rs.every((r) => /^(Best|Seaside|Waterfront|Park|Promenade|Quiet|Shortest) way to Founders Memorial$/.test(r.name)), `cards are named for the ground and the finish (${rs.map((r) => r.name).join(' | ')})`);
  check(rs.every((r) => r.highlights.some((h) => /^One way: finishes at Founders Memorial/.test(h))), 'cards say the run ends at the finish, not back at the start');
  check(rs.every((r) => r.cues[r.cues.length - 1].type === 'arrive' && /destination/.test(r.cues[r.cues.length - 1].text)), 'the last cue arrives at the destination');
  check(rs.every((r) => r.dest && dist(r.dest, B) <= 40 && r.destName === 'Founders Memorial'), 'cards carry the finish point and its name');

  // A wish well beyond the way there: a third, longer card comes to the wish by going round
  // through the park, and the direct cards are unchanged.
  const wish = await engine.planOneWay({ lat: CENTER[0], lon: CENTER[1], toLat: B[0], toLon: B[1], destName: 'Founders Memorial', distanceKm: 5, prefs: {}, terrain: 'any' });
  console.log('   wish 5 km: ' + wish.map((r) => `${r.kind} ${(r.distance / 1000).toFixed(2)} km`).join(' | '));
  const longer = wish.find((r) => r.kind === 'stretched');
  check(wish.length === 3 && !!longer, 'a 5 km wish adds a longer way round');
  check(longer && Math.abs(longer.distance - 5000) / 5000 <= 0.1, 'the longer way comes within 10% of the wish');
  check(longer && dist(longer.latlngs[longer.latlngs.length - 1], B) <= 40 && longer.stats.repeatFrac <= 0.1, 'it still ends at the finish and hardly repeats a street');
  check(longer && longer.stats.greenFrac >= 0.3 && /^Longer .* way to Founders Memorial$/.test(longer.name) && longer.highlights.some((h) => /long way round/.test(h)), `it goes through the park and says so (${longer?.name})`);
  check(wish.filter((r) => r.kind !== 'stretched').every((r) => Math.abs(r.distance - rs.find((o) => o.kind === r.kind).distance) < 1), 'the direct cards do not change with the wish');

  // A finish beyond the longest run is refused with a plain message.
  let refused = null;
  try { await engine.planOneWay({ lat: CENTER[0], lon: CENTER[1], toLat: CENTER[0] + 0.5, toLon: CENTER[1], distanceKm: 5, prefs: {}, terrain: 'any' }); } catch (err) { refused = err.message; }
  check(/further than the longest run/.test(refused || ''), `a finish 55 km away is refused: ${refused}`);
}

// The search box's first answers come from the map already on the phone: street names
// that begin with what was typed, the nearest first, with a point on the street.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 5, prefs: {}, terrain: 'any' });
  const oak = engine.streetsNamed('oak', { near: CENTER, limit: 4 });
  console.log(`\nstreets named "oak": ${oak.map((s) => `${s.name} (${Math.round(Math.hypot((s.lat - CENTER[0]) * ky, (s.lon - CENTER[1]) * kx))} m)`).join(', ')}`);
  check(oak.length === 4 && oak.every((s) => /^Oak Street/.test(s.name) && Number.isFinite(s.lat) && Number.isFinite(s.lon)), 'four streets whose name begins with what was typed');
  const far = (s) => Math.hypot((s.lat - CENTER[0]) * ky, (s.lon - CENTER[1]) * kx);
  check(oak.every((s, i) => !i || far(s) >= far(oak[i - 1]) - 1) && far(oak[0]) < 250, 'the nearest first');
  const g = engine.area.graph;
  const on = (s) => { for (let e = 0; e < g.m; e++) if (g.names[g.edgeName[e]]?.name === s.name && Math.abs((g.lat[g.ea[e]] + g.lat[g.eb[e]]) / 2 - s.lat) < 1e-9 && Math.abs((g.lon[g.ea[e]] + g.lon[g.eb[e]]) / 2 - s.lon) < 1e-9) return true; return false; };
  check(oak.every(on), 'each with a point that lies on that street');
  check(engine.streetsNamed('prom', { near: CENTER }).some((s) => s.name === 'River Promenade') && engine.streetsNamed('avenue 8', { near: CENTER }).length > 0, 'a word inside the name counts too ("prom" finds River Promenade)');
  check(engine.streetsNamed('הירק', { near: CENTER })[0]?.local === 'רחוב הירקון', 'the local name is searched as well as the English one');
  check(engine.streetsNamed('o').length === 0 && engine.streetsNamed('zzz').length === 0 && new RouteEngine({ useCache: false }).streetsNamed('oak').length === 0, 'one letter, no match, or no map loaded: nothing, and no error');
}

// One street name, two towns (Ben Yehuda is a street in Herzliya, in Ra'anana, in Tel Aviv):
// the map on the phone holds both, and the search box must offer both, each with its town.
{
  const two = syntheticOverpass();
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const at = (x, y) => ({ lat: CENTER[0] + y / ky, lon: CENTER[1] + x / kx });
  let id = 9000000;
  const node = (x, y, tags) => { const n = { type: 'node', id: id++, ...at(x, y), ...(tags ? { tags } : {}) }; two.elements.push(n); return n.id; };
  const street = (pts, name) => two.elements.push({ type: 'way', id: id++, nodes: pts.map(([x, y]) => node(x, y)), tags: { highway: 'residential', name } });
  street([[-2600, -2250], [-2500, -2250], [-2400, -2250], [-2300, -2250]], 'Ben Yehuda'); // in the west town
  street([[1100, 2650], [1200, 2650], [1300, 2650]], 'Ben Yehuda'); // in the north-east town, 5 km away
  street([[1100, 2750], [1200, 2750]], 'Ben Yehuda Lane'); // and a lane off it
  street([[-2600, -2150], [-2500, -2150]], 'Zamir'); // in one town only
  node(-2400, -2000, { place: 'town', name: 'Westville' });
  node(1300, 2400, { place: 'town', name: 'Eastham', 'name:en': 'Eastham' });
  const eng = new RouteEngine({ fetchImpl: makeMockMapBackend(two), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0 });
  await eng.loadArea(CENTER[0], CENTER[1], 3400, () => {});
  const here = [at(-2000, -2000).lat, at(-2000, -2000).lon]; // the runner stands in the west town
  const before = eng.streetsNamed('ben yehuda', { near: here });
  check(before.filter((s) => s.name === 'Ben Yehuda').length === 1 && before[0].town === null, 'before the town labels are read, the name is offered once (the nearer street), with no town');
  await eng.streetTowns();
  const rows = eng.streetsNamed('ben yehuda', { near: here });
  console.log(`\nstreets named "ben yehuda": ${rows.map((s) => `${s.name} in ${s.town}`).join(' | ')}`);
  const same = rows.filter((s) => s.name === 'Ben Yehuda');
  check(same.length === 2 && same[0].town === 'Westville' && same[1].town === 'Eastham', 'the same name in two towns is offered twice, each with its town, the nearer first');
  check(Math.abs(same[0].lat - at(-2350, -2250).lat) < 1e-3 && Math.abs(same[1].lat - at(1150, 2650).lat) < 1e-3 && Math.abs(same[1].lon - at(1150, 2650).lon) < 2e-3, 'and each row leads to its own street');
  check(rows.some((s) => s.name === 'Ben Yehuda Lane' && s.town === 'Eastham'), 'a street that begins with the same words is offered too, with its town');
  const zamir = eng.streetsNamed('zamir', { near: here });
  check(zamir.length === 1 && zamir[0].town === 'Westville', 'a name found in one town is offered once, with that town');
  const oak = eng.streetsNamed('oak street -4', { near: CENTER });
  check(oak.length === 1 && oak[0].name === 'Oak Street -4', `one long street across the town is one row, not one per stretch (${oak.map((o) => `${o.name} in ${o.town}`).join(', ')})`);
  check((await eng.streetTowns()) === undefined && eng.fetchImpl.calls.tiles > 0, 'the labels are read once per map');

  // The towns themselves answer from the phone too (a demo's searches all hung on the
  // search service on Dec 4, 2026): the labels of the region, read once, with no map
  // loaded and no search service asked.
  node(-200, 3000, { place: 'city', name: 'חיפה', 'name:en': 'Haifa', rank: 5 });
  node(2500, -2800, { place: 'town', name: 'Orléans', rank: 9 });
  node(2900, 2900, { place: 'town', name: 'Hadera', rank: 9 });
  node(3000, -100, { place: 'village', name: 'Hamlet', rank: 12 });
  const fresh = new RouteEngine({ fetchImpl: makeMockMapBackend(two), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0 });
  check(fresh.placesNamed('ha').length === 0, 'before the region is read, no town is offered (and no error)');
  const tilesBefore = fresh.fetchImpl.calls.tiles;
  await fresh.regionTowns(CENTER[0], CENTER[1]);
  const tilesRead = fresh.fetchImpl.calls.tiles - tilesBefore;
  const names = (q, o) => fresh.placesNamed(q, { near: CENTER, ...o }).map((p) => `${p.name}:${p.kind}`).join(',');
  console.log(`\ntowns on the phone: "ha" -> ${names('ha', { limit: 5 })} | "חי" -> ${names('חי')} | "orleans" -> ${names('orleans')} | ${tilesRead} tiles read`);
  check(!fresh.area && tilesRead >= 1 && tilesRead <= 8, 'the region is a handful of tiles, read with no map loaded');
  check(names('ha', { limit: 5 }) === 'Haifa:city,Hadera:town', 'a city comes before a town, and a village is left to the map around the start');
  check(fresh.placesNamed('חי')[0]?.name === 'Haifa' && fresh.placesNamed('חי')[0]?.local === 'חיפה', 'a town is found by its name as written locally');
  check(names('orleans') === 'Orléans:town' && names('ville') === '' && names('west') === 'Westville:town', 'accents need not be typed; a match is at the start of the name or of a word in it');
  check(Math.abs(fresh.placesNamed('haifa')[0].lat - at(-200, 3000).lat) < 2e-3 && Math.abs(fresh.placesNamed('haifa')[0].lon - at(-200, 3000).lon) < 2e-3, 'and the row leads to the town');
  await fresh.regionTowns(CENTER[0] + 0.01, CENTER[1] + 0.01);
  check(fresh.fetchImpl.calls.tiles - tilesBefore === tilesRead, 'the same region is not read twice');
  // No connection and nothing kept: nothing offered, no error, and it is asked for again later.
  const cut = new RouteEngine({ fetchImpl: async () => { throw new Error('offline'); }, fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0 });
  await cut.regionTowns(CENTER[0], CENTER[1]);
  check(cut.region === null && cut.placesNamed('ha').length === 0 && cut.regionFailedAt > 0, 'with no connection there are no towns to offer, and the region is asked for again later');
}

// Is it dark? The sun's height at a place and a moment, against known sunsets.
{
  const alt = (la, lo, t) => sunAltitude(la, lo, new Date(t));
  console.log(`\nsun: Tel Aviv noon ${alt(32.08, 34.78, '2026-06-21T09:42:00Z').toFixed(1)}, sunset ${alt(32.08, 34.78, '2026-06-21T16:50:00Z').toFixed(1)}, midnight ${alt(32.08, 34.78, '2026-06-21T21:42:00Z').toFixed(1)}`);
  check(Math.abs(alt(32.08, 34.78, '2026-06-21T09:42:00Z') - 81.4) < 0.6, 'midsummer noon in Tel Aviv: the sun 81 degrees up');
  check(Math.abs(alt(32.08, 34.78, '2026-06-21T16:50:00Z') + 0.8) < 0.6 && Math.abs(alt(51.5, -0.12, '2026-12-21T08:04:00Z') + 0.8) < 0.6 && Math.abs(alt(-33.87, 151.21, '2026-11-15T08:35:00Z') + 0.8) < 0.6, 'on the horizon at the published sunset and sunrise (Tel Aviv, London, Sydney)');
  check(!darkForRun(32.08, 34.78, new Date('2026-06-21T09:42:00Z'), 60), 'a midday run is not in the dark');
  check(darkForRun(32.08, 34.78, new Date('2026-06-21T21:00:00Z'), 30), 'a run at midnight is');
  check(darkForRun(32.08, 34.78, new Date('2026-06-21T16:30:00Z'), 60) && !darkForRun(32.08, 34.78, new Date('2026-06-21T16:30:00Z'), 10), 'an hour\'s run that starts 20 minutes before sunset ends in the dark; ten minutes do not');
}

// The lights request: a box on a fixed grid, so runners near each other ask the same
// question (and the proxy answers the second from its cache), with the lighting tags.
{
  const a = gridBboxFor(32.0632, 34.7706, 4000);
  const b = gridBboxFor(32.0611, 34.7689, 4000);
  const [s, w, n, e] = a.split(',').map(Number);
  check(a === b, `starts 300 m apart ask for the same box (${a})`);
  check(s <= 32.0632 - 4000 / 110574 && n >= 32.0632 + 4000 / 110574 && w <= 34.7706 - 0.042 && e >= 34.7706 + 0.042 && n - s < 0.13, 'the box holds the whole area, and little more');
  check(gridBboxFor(-33.8712, 151.2046, 3000) === gridBboxFor(-33.8690, 151.2060, 3000) && gridBboxFor(40.7501, -73.9861, 3000) === gridBboxFor(40.7513, -73.9849, 3000), 'south of the equator and west of Greenwich too');
  let asked = '';
  const answer = { elements: [
    { type: 'node', id: 1, lat: 32.06, lon: 34.77, tags: { highway: 'traffic_signals' } },
    { type: 'way', id: 2, tags: { highway: 'footway', lit: 'no' }, geometry: [{ lat: 32.06, lon: 34.77 }, { lat: 32.061, lon: 34.77 }] },
    { type: 'way', id: 3, tags: { highway: 'path', lit: 'yes' }, geometry: [{ lat: 32.062, lon: 34.77 }, { lat: 32.063, lon: 34.77 }] },
    { type: 'way', id: 4, tags: { highway: 'path', lit: 'unknown' }, geometry: [{ lat: 32.064, lon: 34.77 }, { lat: 32.065, lon: 34.77 }] },
  ] };
  const fetchImpl = async (url, opts) => { asked = decodeURIComponent(String(opts.body).replace(/^data=/, '')); return { ok: true, status: 200, json: async () => answer }; };
  const stops = await fetchStops(32.0632, 34.7706, 4000, { fetchImpl });
  check(asked.includes(`[bbox:${a}]`) && asked.includes('traffic_signals') && !asked.includes('"lit"'), 'the lights request names the grid box, and asks nothing about lighting (a daytime runner does not pay for it)');
  check(stops.length === 1 && stops[0][2] === STOP.SIGNAL, 'the lights are read from the answer');
  const unlit = await fetchUnlit(32.0632, 34.7706, 4000, { fetchImpl });
  check(asked.includes(`[bbox:${a}]`) && asked.includes('way["highway"]["lit"~"^(no|disused)$"]') && !/yes/.test(asked), 'the after-dark request asks for the unlit ways of the same box, and not for the many lit ones');
  check(unlit.length === 1 && unlit[0].no === true && unlit[0].pts.length === 2, 'only the ways said to be unlit are read from its answer');
  check((await fetchUnlit(32.0632, 34.7706, 4000, { fetchImpl: async () => ({ ok: false, status: 504 }) })) === null, 'no answer: null, not an exception');
  check(litKind({ lit: 'no' }) === 'no' && litKind({ lit: '24/7' }) === 'yes' && litKind({ lit: 'yes' }) === 'yes' && litKind({}) === null && litKind({ lit: 'unknown' }) === null, 'lit tag values are read');
}

// After dark: north of the start the river promenade has no street lighting (the map says
// so); of the rest, and of the east-bank path, nothing is said. By day the run goes
// either way; after dark it keeps off the unlit stretch, says so when it cannot, and is
// still a landscape run.
{
  const cityAtNight = syntheticOverpass();
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const unlit = [];
  for (let y = 500; y <= 3500; y += 50) unlit.push({ lat: CENTER[0] + y / ky, lon: CENTER[1] + 1950 / kx });
  cityAtNight.lit = [{ type: 'way', id: 990001, tags: { highway: 'footway', lit: 'no' }, geometry: unlit }];
  const eng = new RouteEngine({ fetchImpl: makeMockMapBackend(cityAtNight), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
  const start = { lat: CENTER[0] + 500 / ky, lon: CENTER[1] + 1900 / kx }; // by the river, where the unlit stretch begins
  const fetched = eng.fetchImpl.calls;
  await eng.plan({ ...start, distanceKm: 8, prefs: {}, terrain: 'any' });
  check(!fetched.unlit, 'a daytime plan does not ask about street lighting');
  const night = await eng.plan({ ...start, distanceKm: 8, prefs: { dark: true }, terrain: 'any' });
  check(fetched.unlit === 1, 'a plan after dark asks once, on the map already loaded');
  // The same daytime plan again, now that the graph knows the unlit stretch: the cards
  // can be measured against it, and the plan itself must not change with the knowledge.
  const day = await eng.plan({ ...start, distanceKm: 8, prefs: {}, terrain: 'any' });
  const g = eng.area.graph;
  const count = (pick) => { let k = 0; for (let e2 = 0; e2 < g.m; e2++) if (pick(e2, g.names[g.edgeName[e2]]?.name || '', (g.y[g.ea[e2]] + g.y[g.eb[e2]]) / 2 + 500)) k++; return k; };
  const north = count((e2, nm, y) => nm === 'River Promenade' && y > 600);
  const south = count((e2, nm, y) => nm === 'River Promenade' && y < 400);
  check(north > 20 && count((e2, nm, y) => nm === 'River Promenade' && y > 600 && g.lit[e2] === LIT.NO) >= 0.95 * north, 'the unlit stretch of the promenade is known as unlit, though the map tiles carry no such tag');
  check(south > 20 && count((e2, nm, y) => nm === 'River Promenade' && y < 400 && g.lit[e2] !== LIT.UNKNOWN) === 0, 'the rest of the promenade, of which the map says nothing, stays unknown');
  check(count((e2, nm) => /^(Oak|Elm) Street/.test(nm)) > 500 && count((e2, nm) => /^(Oak|Elm) Street|Avenue|East Bank Path/.test(nm) && g.lit[e2] !== LIT.UNKNOWN) === 0, 'the streets and the other bank stay unknown');
  check(count((e2, nm) => !nm && g.lit[e2] === LIT.NO) === 0, 'a connector or footbridge that only touches the unlit promenade does not take its tag');
  const share = (rs) => rs.reduce((a, r) => a + r.stats.unlitFrac * r.distance, 0) / rs.reduce((a, r) => a + r.distance, 0);
  const line = (r) => r.highlights.find((h) => /without street lights/.test(h));
  console.log(`\nby the river 8 km, by day:     ${day.map((r) => `${r.name} unlit ${(r.stats.unlitFrac * 100) | 0}% prom ${(r.stats.promFrac * 100) | 0}%`).join(' | ')}`);
  console.log(`by the river 8 km, after dark: ${night.map((r) => `${r.name} unlit ${(r.stats.unlitFrac * 100) | 0}% prom ${(r.stats.promFrac * 100) | 0}% ${line(r) ? `[${line(r)}]` : ''}`).join(' | ')}`);
  check(share(day) > 0.1 && day.some((r) => r.stats.unlitFrac > 0.25), `by day the unlit stretch is run like any other (${(share(day) * 100) | 0}% of the cards)`);
  check(night[0].stats.unlitFrac < 0.05 && share(night) < share(day) * 0.75, `after dark the first card keeps off it and the others have less of it (${(share(night) * 100) | 0}%; first card ${(night[0].stats.unlitFrac * 100) | 0}%)`);
  check(night.every((r, i) => !i || r.stats.unlitFrac >= night[i - 1].stats.unlitFrac - 0.02), 'the cards come in order of how lit they are, when all are landscape runs');
  check(night.every((r) => r.stats.landFrac >= LANDSCAPE_SHARE), 'and every option is still a landscape run, on the lit promenade alone');
  check(day.every((r) => !line(r)), 'by day no card speaks of street lights');
  check(night.every((r) => (r.stats.unlitFrac * r.distance >= 125) === !!line(r)), 'after dark a card with an unlit stretch says how long it is');
}

// After dark a lit street beats an unlit park path (Uri's decision): here both river banks
// are unlit from end to end. By day the run is on them, as the landscape rule wants;
// after dark it is on the streets, and what little is left unlit is said on the card.
{
  const darkBanks = syntheticOverpass();
  for (const el of darkBanks.elements) if (el.type === 'way' && /^(River Promenade|East Bank Path)$/.test(el.tags?.name || '')) el.tags = { ...el.tags, lit: 'no' };
  const eng = new RouteEngine({ fetchImpl: makeMockMapBackend(darkBanks), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
  const kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const start = { lat: CENTER[0], lon: CENTER[1] + 1900 / kx };
  const night = await eng.plan({ ...start, distanceKm: 8, prefs: { dark: true }, terrain: 'any' });
  const day = await eng.plan({ ...start, distanceKm: 8, prefs: {}, terrain: 'any' });
  const line = (r) => r.highlights.find((h) => /without street lights/.test(h));
  console.log(`\nunlit river banks, by day:     ${day.map((r) => `${r.name} unlit ${(r.stats.unlitFrac * 100) | 0}% prom ${(r.stats.promFrac * 100) | 0}%`).join(' | ')}`);
  console.log(`unlit river banks, after dark: ${night.map((r) => `${r.name} unlit ${(r.stats.unlitFrac * 100) | 0}% prom ${(r.stats.promFrac * 100) | 0}% ${line(r) ? `[${line(r)}]` : ''}`).join(' | ')}`);
  check(day.every((r) => r.stats.promFrac >= LANDSCAPE_SHARE && r.stats.unlitFrac > 0.5), 'by day every option runs the river banks, lit or not');
  check(night.length >= 2 && night.every((r) => r.stats.unlitFrac < 0.1), `after dark every option keeps to the streets (${night.map((r) => `${(r.stats.unlitFrac * 100) | 0}%`).join(', ')} unlit)`);
  check(night.every((r) => Math.abs(r.distance - 8000) / 8000 < 0.12 && r.stats.trunkFrac * r.distance <= 460), 'they are still 8 km runs, and none takes a road without a sidewalk to stay in the light');
  check(night.every((r) => r.stats.landFrac < 0.3), 'an unlit promenade does not count as landscape after dark');
}

// No answer about traffic lights (the street-data servers are down): the junctions of the
// avenues are taken to have one, so routes are still steered round them; the cards do not
// count a guess as a light.
{
  const eng = new RouteEngine({ fetchImpl: makeMockMapBackend(syntheticOverpass(), { overpass: { failRate: 1 } }), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0, cityScan: true });
  const rs = await eng.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 6, prefs: {}, terrain: 'any' });
  const g = eng.area.graph;
  const guessed = [];
  for (let v = 0; v < g.n; v++) if (g.stop[v] === STOP.SIGNAL) guessed.push(v);
  const avenuesAt = (v) => { const set = new Set(); for (let k = g.adjStart[v]; k < g.adjStart[v + 1]; k++) { const nm = g.names[g.edgeName[g.adjEdge[k]]]?.name || ''; if (/Avenue|Boulevard/.test(nm)) set.add(nm); } return set.size; };
  console.log(`\nno lights data: ${guessed.length} junctions taken to have a light | ${rs.map((r) => `${r.name}: ${stopsText(r.stats)}`).join(' | ')}`);
  check(rs.stopsUnknown && g.stopsGuessed === true && g.stopsKnown === false, 'the plan says the lights are unknown, and the graph that it guessed');
  check(guessed.length >= 10 && guessed.every((v) => avenuesAt(v) >= 2), `the guesses are the junctions where two main roads meet (${guessed.length})`);
  check(rs.every((r) => !/traffic light/.test(stopsText(r.stats)) && r.highlights.every((h) => !/traffic light/.test(h))), 'no card counts traffic lights');
  check(rs.every((r) => stopsText(r.stats) === (r.stats.crossings + r.stats.signals === 0 ? 'No road crossings' : r.stats.crossings + r.stats.signals === 1 ? '1 road crossing' : `${r.stats.crossings + r.stats.signals} road crossings`)), 'a guessed light on the way counts as the road crossing it is');
  const known = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 6, prefs: {}, terrain: 'any' });
  check(!known.stopsUnknown && engine.area.graph.stopsGuessed === false && known.every((r) => /traffic light/.test(stopsText(r.stats))), 'with the lights fetched nothing is guessed');
}

// A river under the street is no water (Uri, Nov 30, 2026): the backup map reads it the same way.
{
  console.log('\na waterway under the ground');
  check(classifyFeature({ waterway: 'river' })?.kind === 'water' && classifyFeature({ waterway: 'stream', tunnel: 'no' })?.kind === 'water', 'an open river or stream is water');
  check(classifyFeature({ waterway: 'river', tunnel: 'yes' }) === null && classifyFeature({ waterway: 'stream', tunnel: 'culvert' }) === null && classifyFeature({ waterway: 'stream', covered: 'yes' }) === null && classifyFeature({ waterway: 'canal', location: 'underground' }) === null, 'one in a tunnel, a culvert, covered over or marked underground is not');
  check(!buriedWater({ waterway: 'river' }) && !buriedWater({}) && buriedWater({ tunnel: 'flooded' }), 'any kind of tunnel counts, none does not');
  const line = (lon) => [{ lat: 32.08, lon }, { lat: 32.09, lon }];
  const read = parseOverpass({ elements: [{ type: 'way', id: 1, tags: { waterway: 'river', name: 'Tyburn', tunnel: 'yes' }, geometry: line(34.78) }, { type: 'way', id: 2, tags: { waterway: 'river', name: 'Mill River' }, geometry: line(34.79) }] });
  check(read.features.length === 1 && read.named.waters.length === 1 && read.named.waters[0].name === 'Mill River', 'the backup map keeps the open river, as water and by name, and drops the buried one');
}

// Routes are named for a place a traveller can find on the map (Uri, Nov 27, 2026): the park
// or river that carries the run, the place at its far end. The compass stays where the map
// names nothing.
{
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const at = (x, y) => ({ lat: CENTER[0] + y / ky, lon: CENTER[1] + x / kx });
  const none = { green: false, water: false, quiet: false, sights: false };
  const COMPASS = / to the (north|south|east|west)[a-z-]*( \(alt\))?$/;
  const mk = (data) => new RouteEngine({ fetchImpl: makeMockMapBackend(data), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0 });
  const show = (label, rs) => console.log(`\n${label}: ` + rs.map((r) => `${r.name}${r.nameLocal ? ` [${r.nameLocal}]` : ''}`).join(' | '));
  // The river as a foreign map writes it: a local name, and an English one.
  const named = syntheticOverpass();
  for (const el of named.elements) if (el.tags?.waterway === 'river') el.tags = { ...el.tags, name: 'נחל האבן', 'name:en': 'Stone River' };
  const eng = mk(named);

  const river = await eng.plan({ ...at(1900, 0), distanceKm: 6, prefs: none, terrain: 'any' });
  show('by the river 6 km', river);
  const loopBy = river.find((r) => r.type === 'loop');
  const backBy = river.find((r) => r.type === 'outback');
  check(river.every((r) => r.stats.waterFrac >= 0.5 && /Stone River/.test(r.name) && !COMPASS.test(r.name)), 'every route along the river is named for the river, none for a compass direction');
  check(loopBy?.name === 'Loop along the Stone River' && backBy?.name === 'Along the Stone River and back', `a loop and an out-and-back along it say so in their own way (${loopBy?.name} / ${backBy?.name})`);
  check(loopBy.nameLocal === 'Loop along the נחל האבן' && backBy.nameLocal === 'Along the נחל האבן and back', 'each carries the same name with the river as it is written locally');
  check(new Set(river.map((r) => r.name)).size === river.length, 'the names of one search are all different');
  const second = river.filter((r) => r.type === 'loop')[1];
  check(!second || /^Loop along the Stone River \((north|south|east|west)[a-z-]*\)$/.test(second.name), `a second loop along the same river keeps the river and adds where it heads (${second?.name})`);
  check(river.every((r) => r.theme && !/Stone River/.test(r.theme) && Number.isFinite(r.heading)), 'the theme and the heading of a route are as before');

  const park = await eng.plan({ ...at(-900, 700), distanceKm: 4, prefs: { ...none, green: true }, terrain: 'any' });
  show('in the park 4 km', park);
  check(park[0].name === 'Loop through Central Park' && park[0].nameLocal === undefined, 'a loop on the park\'s paths is named for the park (a name that is the same locally is not repeated)');
  const west = await eng.plan({ ...at(-2300, 700), distanceKm: 3, prefs: none, terrain: 'any' });
  show('west of the park 3 km', west);
  check(west.some((r) => /^(Loop|Quiet streets loop|City loop) (to|past) Central Park$/.test(r.name)), 'a loop that only reaches the park is named for where it goes');
  check(new Set(west.map((r) => r.name)).size === west.length && west.every((r) => !/^Park loop (to|past|through) Central Park/.test(r.name)), 'distinct names, and never "Park loop ... Central Park"');
  const tour = await eng.plan({ ...at(0, 0), distanceKm: 6, prefs: { ...none, sights: true }, terrain: 'any' });
  show('tour 6 km', tour);
  check(tour.filter((r) => r.theme.startsWith('Sightseeing')).every((r) => r.name.startsWith('Sightseeing')), 'a tour is still called a sightseeing route, with or without a place');

  // With the map tiles down, the backup map names the same river (it gives the name on the river itself).
  const backup = new RouteEngine({ fetchImpl: makeMockMapBackend(named, { vtDown: true }), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0 });
  const viaBackup = await backup.plan({ ...at(1900, 0), distanceKm: 6, prefs: none, terrain: 'any' });
  show('by the river 6 km, backup map', viaBackup);
  check(backup.area.source === 'overpass' && viaBackup.some((r) => /Stone River/.test(r.name) && /נחל האבן/.test(r.nameLocal || '')), 'the backup map names routes by place too');

  // The same city with nothing named but its streets: every route keeps its compass name.
  const bare = syntheticOverpass();
  for (const el of bare.elements) if (el.tags?.name && !el.tags.highway) { el.tags = { ...el.tags }; delete el.tags.name; }
  const plain = mk(bare);
  const bareRiver = await plain.plan({ ...at(1900, 0), distanceKm: 6, prefs: none, terrain: 'any' });
  const barePark = await plain.plan({ ...at(-900, 700), distanceKm: 4, prefs: { ...none, green: true }, terrain: 'any' });
  show('nothing named, by the river and in the park', [...bareRiver, ...barePark]);
  check([...bareRiver, ...barePark].every((r) => COMPASS.test(r.name) && r.nameLocal === undefined), 'where the map names nothing the compass name stands');
  check(bareRiver.some((r) => /^Waterfront loop to the /.test(r.name)) && bareRiver.some((r) => /^Out & back along the water to the /.test(r.name)) && /^Park loop to the /.test(barePark[0].name), 'and reads as it did before');
  check(new Set(bareRiver.map((r) => r.name)).size === bareRiver.length, 'compass names stay distinct too');
}

// The wording, case by case, on a hand-made stretch of map: a straight way 2 km east from
// the start (and a square loop), with places put where each case needs them.
{
  const proj = makeProjection(...CENTER);
  const ll = (x, y) => { const [lat, lon] = proj.toLatLon(x, y); return { lat, lon }; };
  const world = (points = [], waters = [], seaBody = null) => {
    const P = new PlaceNames(proj, 3000, 25).build({ points: points.map(([kind, name, x, y, local]) => ({ kind, name, local: local || name, ...ll(x, y) })), waters: waters.map(([kind, name, pts, local]) => ({ kind, name, local: local || name, pts: pts.map(([x, y]) => proj.toLatLon(x, y)) })) }, { seaBody });
    return P;
  };
  // Nodes every 50 m; `shape` gives their coordinates. Every edge may lie by one water or in one park.
  const graph = (P, shape, { water = null, park = null } = {}) => {
    const g = { places: P, x: shape.map((p) => p[0]), y: shape.map((p) => p[1]), len: [], parkName: [], waterName: [] };
    for (let i = 0; i + 1 < shape.length; i++) {
      g.len.push(Math.hypot(shape[i + 1][0] - shape[i][0], shape[i + 1][1] - shape[i][1]));
      g.parkName.push(park ? P.byKey.get('park|' + park) ?? -1 : -1);
      g.waterName.push(water ? P.byKey.get(water) ?? -1 : -1);
    }
    return g;
  };
  const straight = Array.from({ length: 41 }, (_, i) => [i * 50, 0]);
  const outback = (g) => ({ type: 'outback', turnaround: 40, nodes: [...straight.keys(), ...[...straight.keys()].reverse().slice(1)], edges: [...Array(40).keys(), ...[...Array(40).keys()].reverse()] });
  const first = (g, route, theme, type = route.type) => placeNameChoices(g, route, { type, theme }, 0)[0];
  const all = (g, route, theme, type = route.type) => placeNameChoices(g, route, { type, theme }, 0).map((c) => c.name);

  console.log('\nthe wording of a name by place');
  let P = world([['harbour', 'Town Marina', 2060, 40, 'מרינה העיר']]);
  let g = graph(P, straight);
  let c = first(g, outback(g), 'Out & back along the sea');
  check(c?.name === 'Along the sea to Town Marina and back' && c.local === 'Along the sea to מרינה העיר and back', `a place at the far end: the run goes "to" it (${c?.name})`);
  check(first(g, outback(g), 'Out & back')?.name === 'Out & back to Town Marina' && first(g, outback(g), 'Out & back through the green')?.name === 'Through the green to Town Marina and back' && first(g, outback(g), 'Sightseeing out & back')?.name === 'Sightseeing out & back to Town Marina', 'each kind of out-and-back says it in its own words');
  P = world([['harbour', 'Town Marina', 1600, 60]]);
  g = graph(P, straight);
  check(first(g, outback(g), 'Out & back along the sea')?.name === 'Along the sea past Town Marina and back', 'a place 400 m before the far end: the run goes "past" it');
  P = world([['harbour', 'Town Marina', 900, 60], ['harbour', 'Home Marina', 60, 40], ['district', 'Far Quarter', 2500, 0]]);
  g = graph(P, straight);
  check(all(g, outback(g), 'Out & back along the sea').length === 0, 'a place half way, a place at the start and a neighbourhood 500 m beyond the end name nothing');
  P = world([['district', 'Far Quarter', 2200, 100], ['sight', 'Old Fort', 2000, 150]]);
  g = graph(P, straight);
  check(all(g, outback(g), 'Out & back').join(' | ') === 'Out & back to Old Fort | Out & back to Far Quarter', 'of two places at the far end the sight comes before the neighbourhood');
  const short = { type: 'outback', turnaround: 6, nodes: [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0], edges: [0, 1, 2, 3, 4, 5, 5, 4, 3, 2, 1, 0] };
  P = world([['harbour', 'Town Marina', 320, 30]]);
  check(all(graph(P, straight), short, 'Out & back').length === 0, 'a run that turns 300 m from the start goes nowhere worth naming');

  P = world([['harbour', 'Town Marina', 2060, 40]], [['river', 'Tagus River', [[0, -40], [2000, -40]], 'Rio Tejo']]);
  g = graph(P, straight, { water: 'river|Tagus River' });
  c = placeNameChoices(g, outback(g), { type: 'outback', theme: 'Out & back along the sea' }, 0);
  check(c[0].name === 'Along the Tagus River to Town Marina and back' && c[0].local === 'Along the Rio Tejo to Town Marina and back' && c[1].name === 'Along the Tagus River and back', 'by a named river the name says which, also where the map calls the water sea');
  check(all(g, outback(g), 'Out & back').every((n) => !/Tagus/.test(n)), 'a run that is not by the water by its theme is not named for the river');
  P = world([], [['river', 'La Seine', [[0, -40], [2000, -40]]], ['lake', 'Lake Bled', [[1000, 400]], 'Blejsko jezero']]);
  g = graph(P, straight, { water: 'river|La Seine' });
  check(first(g, outback(g), 'Out & back along the water')?.name === 'Along La Seine and back', 'a river whose name brings its own article gets no second one');
  g = graph(P, straight, { water: 'lake|Lake Bled' });
  c = first(g, outback(g), 'Out & back along the water');
  check(c?.name === 'Along Lake Bled and back' && c.local === 'Along Blejsko jezero and back', 'a lake takes no article');

  // A square loop of 800 m sides, a lake in its middle, a park along its first side.
  const square = [];
  for (let i = 0; i < 16; i++) square.push([i * 50, 0]);
  for (let i = 0; i < 16; i++) square.push([800, i * 50]);
  for (let i = 0; i < 16; i++) square.push([800 - i * 50, 800]);
  for (let i = 0; i <= 16; i++) square.push([0, 800 - i * 50]);
  const loop = { type: 'loop', nodes: [...square.keys()], edges: [...Array(square.length - 1).keys()] };
  P = world([], [['lake', 'Lake Bled', [[400, 400]]], ['river', 'Stone River', [[5000, 5000], [5001, 5000]]]]);
  g = graph(P, square, { water: 'lake|Lake Bled' });
  check(first(g, loop, 'Waterfront loop')?.name === 'Loop around Lake Bled' && first(g, loop, 'Hilly waterfront loop')?.name === 'Hilly loop around Lake Bled' && first(g, loop, 'City loop')?.name === 'City loop around Lake Bled', 'a loop with the lake inside it goes "around" the lake');
  g = graph(P, square, { water: 'river|Stone River' });
  check(first(g, loop, 'Seaside loop')?.name === 'Loop along the Stone River' && first(g, loop, 'Quiet streets loop')?.name === 'Quiet streets loop along the Stone River', 'a loop along a river says "along"');
  P = world([['sight', 'Old Fort', 820, 830]]);
  P.id('park', 'Central Park', 'הפארק המרכזי');
  g = graph(P, square, { park: 'Central Park' });
  c = placeNameChoices(g, loop, { type: 'loop', theme: 'Park loop' }, 0);
  check(c[0].name === 'Loop through Central Park' && c[0].local === 'Loop through הפארק המרכזי' && c[1].name === 'Park loop to Old Fort', `a park loop is named for its park first, then for its far point (${c.map((x) => x.name).join(' | ')})`);
  check(first(g, loop, 'Seaside loop')?.name === 'Seaside loop through Central Park' && first(g, loop, 'Sightseeing loop')?.name === 'Sightseeing loop to Old Fort', 'another theme keeps its own word; a tour is named for where it goes');
  check(placeNameChoices(g, loop, { type: 'oneway', theme: 'Best way' }, 0).length === 0 && placeNameChoices({ ...g, places: null }, loop, { type: 'loop', theme: 'Park loop' }, 0).length === 0, 'a one-way run and a map with no names get no name by place');
  // Several out-and-backs on one promenade: a straight way 2 km west and 2 km east of the
  // start (node 40), run out and back each way; and the plain out-and-back above run twice.
  const line = Array.from({ length: 81 }, (_, i) => [(i - 40) * 50, 0]);
  const seq = (a, b) => Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => a + (b > a ? k : -k));
  const bothNodes = [...seq(40, 80), ...seq(79, 0), ...seq(1, 40)];
  const both = { type: 'outback', turnaround: 80, shuttle: { arms: 2, rounds: 1, tips: [80, 0] }, nodes: bothNodes, edges: bothNodes.slice(1).map((v, k) => Math.min(v, bothNodes[k])) };
  const names2 = (g2, theme) => placeNameChoices(g2, both, { type: 'outback', theme }, 40).map((x) => x.name);
  P = world([['harbour', 'Town Marina', 2060, 40, 'מרינה העיר'], ['sight', 'Old Fort', -2000, 150]]);
  g = graph(P, line);
  c = placeNameChoices(g, both, { type: 'outback', theme: 'Out & back along the sea' }, 40)[0];
  check(c?.name === 'Along the sea to Town Marina and to Old Fort and back' && c.local === 'Along the sea to מרינה העיר and to Old Fort and back', `two different out-and-backs are named for both far ends, in running order (${c?.name})`);
  check(names2(g, 'Out & back')[0] === 'Out & back to Town Marina and to Old Fort' && names2(g, 'Out & back through the green')[0] === 'Through the green to Town Marina and to Old Fort and back', 'in every theme of an out-and-back');
  P = world([['harbour', 'Town Marina', 1600, 60], ['sight', 'Old Fort', -2000, 150]]);
  check(names2(graph(P, line), 'Out & back along the sea')[0] === 'Along the sea past Town Marina and to Old Fort and back', 'an end shortly past a place says "past"');
  P = world([['harbour', 'Town Marina', 2060, 40]]);
  check(names2(graph(P, line), 'Out & back along the sea').length === 0, 'with one end unnamed no place names the two (the card says "both ways")');
  P = world([['harbour', 'Town Marina', 2060, 40], ['sight', 'Old Fort', -2000, 150]], [['river', 'Stone River', [[-2000, -40], [2000, -40]]]]);
  g = graph(P, line, { water: 'river|Stone River' });
  check(names2(g, 'Out & back along the water').join(' | ') === 'Along the Stone River to Town Marina and to Old Fort and back | Along the Stone River and back, both ways', `by a named river the name says which (${names2(g, 'Out & back along the water').join(' | ')})`);
  P = world([['harbour', 'Town Marina', 2060, 40]]);
  g = graph(P, straight);
  const again = (rounds) => placeNameChoices(g, { ...outback(g), shuttle: { arms: 1, rounds, tips: [40] } }, { type: 'outback', theme: 'Out & back along the sea' }, 0)[0]?.name;
  check(again(2) === 'Along the sea to Town Marina and back, twice' && again(3) === 'Along the sea to Town Marina and back, 3 times', `one out-and-back run again says how often (${again(2)})`);
}

// ---- Several out-and-backs on one promenade (Uri, Dec 4, 2026) ----
// A town with a seafront promenade 9 km long, 900 m west of the centre: a long run stays on
// it, out and back each way from where the runner meets it, or the same way again where it
// runs one way only; no stretch between two turnarounds shorter than 5 km.
{
  const { SHUTTLE_LEG_M, SHUTTLE_SHARE, outbackReroute, rejoinRoute } = await import('../js/planner.js');
  const seaside = syntheticOverpass({ size: 9000, seaX: -900, riverX: 3000 });
  const town = new RouteEngine({ fetchImpl: makeMockMapBackend(seaside), fetchElevationImpl: async () => null, useCache: false, scanPauseMs: 0, cityScan: true });
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const at = (x, y) => ({ lat: CENTER[0] + y / ky, lon: CENTER[1] + x / kx });
  const plan = async (label, p, km, prefs = {}) => {
    const rs = await town.plan({ ...p, distanceKm: km, prefs, terrain: 'any' });
    console.log(`\n${label}, ${km} km`);
    rs.forEach((r) => console.log(`   ${fmt(r)}${r.turns ? ` | turns at ${r.turns.map((t) => (t.at / 1000).toFixed(1)).join(', ')} km` : ''}`));
    return rs;
  };
  const legs = (r) => r.turns.slice(1).map((t, i) => t.at - r.turns[i].at);
  const uturns = (r) => r.cues.filter((c) => c.type === 'uturn').length;
  const far = (a, b) => Math.hypot((a[0] - b[0]) * ky, (a[1] - b[1]) * kx);

  let rs = await plan('seaside town, from the centre', at(0, 0), 16);
  let r = rs[0];
  check(r.type === 'outback' && r.turns?.length === 2, `16 km: the first card is two out-and-backs on the promenade (${r.turns?.length} turnarounds)`);
  check(Math.abs(r.distance - 16000) <= 320 && far(r.latlngs[0], r.latlngs[r.latlngs.length - 1]) < 5, `the full distance, back at the start (${(r.distance / 1000).toFixed(2)} km)`);
  check(r.stats.promFrac >= 0.8 && r.stats.promFrac >= SHUTTLE_SHARE && rs.every((o) => o === r || o.stats.promFrac < r.stats.promFrac), `most of it on the promenade, more than any other card (${Math.round(r.stats.promFrac * 100)}%)`);
  check(legs(r).every((m) => m >= SHUTTLE_LEG_M), `the stretch between the two turnarounds is 5 km or more (${legs(r).map((m) => (m / 1000).toFixed(1)).join(', ')} km)`);
  check(r.turns[0].lat > CENTER[0] !== r.turns[1].lat > CENTER[0], 'one turnaround north of the start, one south: two different out-and-backs');
  check(uturns(r) === 2 && far(r.turnaround, [r.turns[0].lat, r.turns[0].lon]) < 1, 'a turn-around instruction at each; the first is the route\'s turnaround');
  check(r.highlights.some((h) => /^Turns around at \d+\.\d km and \d+\.\d km$/.test(h)) && !r.highlights.includes('Same way there and back'), `the card says where it turns around (${r.highlights.find((h) => /^Turns/.test(h))})`);
  check(r.name === 'Out & back along the sea, both ways', `where the map names no place the name says "both ways" (${r.name})`);
  // Off the line on such a run: led back onto the plan, which keeps its turnarounds. The way
  // home is not rebuilt from the way out, as it is for one out-and-back.
  {
    const area = town.area;
    const joinIdx = 30;
    const [la, lo] = r.latlngs[12];
    const from = { lat: la + 60 / ky, lon: lo };
    check(outbackReroute(area.graph, area.proj, from, r, joinIdx, r.latlngs.slice(0, 12)) === null, 'a detour on the way out does not rebuild the way home');
    const fresh = rejoinRoute(area.graph, area.proj, from, r, joinIdx);
    check(fresh && fresh.turns?.length === 2 && fresh.type === 'outback' && fresh.cues.filter((c) => c.type === 'uturn').length === 2, 'the reroute joins the line and keeps both turnarounds');
  }

  for (const km of [11, 12]) {
    rs = await plan('seaside town, from the centre', at(0, 0), km);
    check(rs.every((o) => !o.turns), `${km} km: no out-and-backs with a stretch under 5 km between turnarounds`);
  }

  rs = await plan('seaside town, from the centre', at(0, 0), 30);
  r = rs[0];
  check(r.turns?.length === 4 && legs(r).every((m) => m >= SHUTTLE_LEG_M) && Math.max(...legs(r)) - Math.min(...legs(r)) < 300, `30 km: two rounds, four turnarounds evenly apart (${legs(r).map((m) => (m / 1000).toFixed(1)).join(', ')} km)`);
  check(r.highlights.some((h) => /^Turns around 4 times: first at \d+\.\d km, then every \d+\.\d km$/.test(h)) && Math.abs(r.distance - 30000) <= 900 && r.stats.promFrac >= SHUTTLE_SHARE, `the card says how often and how far apart (${r.highlights.find((h) => /^Turns/.test(h))})`);

  rs = await plan('seaside town, from the south end of the promenade', at(-900, -4300), 24);
  r = rs[0];
  check(r.turns?.length === 3 && legs(r).every((m) => m >= SHUTTLE_LEG_M) && uturns(r) === 3, `24 km where the promenade runs one way only: the same out-and-back twice (${legs(r).map((m) => (m / 1000).toFixed(1)).join(', ')} km between turnarounds)`);
  check(/, twice$/.test(r.name) && far([r.turns[0].lat, r.turns[0].lon], [r.turns[2].lat, r.turns[2].lon]) < 1 && r.stats.promFrac >= 0.9, `named "... twice", the far turnaround the same both times (${r.name})`);

  rs = await plan('seaside town, a sightseeing tour', at(0, 0), 16, { sights: true });
  check(rs.every((o) => !o.turns), 'a tour is not turned into out-and-backs');
}

// ---- The distance on the card (Uri, Dec 14, 2026) ----
// The cards are fitted to the distance asked for after they are chosen: an out-and-back by
// moving its turnaround along its own way, a loop by changing one stretch of it. Before
// this, in these 28 plans, half the loops were more than 2% off (14 of 29 within it), six
// of them 5% or more, and half the out-and-backs more than 1.2% off (9 of 20 within it).
// Three in four of the plans pick a landscape, and a fit may take none of that away, so
// not every loop can be fitted.
{
  const { FIT_GOAL } = await import('../js/planner.js');
  const cards = [];
  for (const prefs of [{}, { quiet: true }, { green: true }, { water: true }]) {
    for (const km of [4, 5, 6, 8, 10, 12, 15]) {
      const rs = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: km, prefs, terrain: 'any' });
      rs.forEach((r) => cards.push({ km, r, off: Math.abs(r.distance / 1000 - km) / km }));
    }
  }
  const loops = cards.filter((c) => c.r.type === 'loop');
  const backs = cards.filter((c) => c.r.type === 'outback');
  const within = (list, limit) => list.filter((c) => c.off <= limit).length;
  const worst = (list) => `${(100 * Math.max(...list.map((c) => c.off))).toFixed(1)}%`;
  console.log(`\nthe distance on the card: ${cards.length} cards of 28 plans; loops within 2%: ${within(loops, 0.02)} of ${loops.length} (worst ${worst(loops)}); out-and-backs within 1.2%: ${within(backs, 0.012)} of ${backs.length} (worst ${worst(backs)})`);
  check(FIT_GOAL <= 0.01 && within(backs, 0.012) >= 0.85 * backs.length, `an out-and-back turns around at the distance asked for (${within(backs, 0.012)} of ${backs.length} within 1.2%)`);
  check(within(loops, 0.02) >= 0.65 * loops.length, `most loops come within 2% of the distance (${within(loops, 0.02)} of ${loops.length})`);
  check(loops.filter((c) => c.off >= 0.05).length <= 4 && cards.every((c) => c.off <= 0.08), `few cards are 5% off, none more than 8% (${loops.filter((c) => c.off >= 0.05).length} loops at 5% or more)`);
  // A fitted card is still a whole route: it ends where it starts, its last instruction is
  // the arrival, an out-and-back still has its turnaround on the line, and what the card
  // says of the distance is the length of the line.
  const flat = (a, b) => Math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
  const lineLength = (r) => r.latlngs.slice(1).reduce((sum, p, i) => sum + flat(r.latlngs[i], p), 0);
  check(cards.every(({ r }) => flat(r.latlngs[0], r.latlngs[r.latlngs.length - 1]) < 1 && r.cues[r.cues.length - 1].type === 'arrive' && Math.abs(lineLength(r) - r.distance) < 0.01 * r.distance),
    'every card ends where it starts, with an arrival, and its distance is the length of its line');
  check(backs.every(({ r }) => r.turnaround && r.latlngs.some((p) => flat(p, r.turnaround) < 1) && r.cues.filter((c) => c.type === 'uturn').length === 1), 'an out-and-back keeps its one turnaround, on its line');
}

// One traffic light more, and only one, and only for the distance itself (Uri, Dec 15,
// 2026). The test city: loops planned with the fit as it is, and again with the lights
// the fit may add counted; a card that gained a light is at the distance, and gained one.
{
  const { FIT_GOAL } = await import('../js/planner.js');
  const lightsOf = (r) => r.stats.signals;
  let gained = 0, checked = 0, wrong = [];
  for (const prefs of [{}, { quiet: true }, { green: true }, { water: true }]) {
    for (const km of [5, 6, 8, 10, 12, 15]) {
      const rs = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: km, prefs, terrain: 'any' });
      for (const r of rs) {
        if (r.type !== 'loop' || r._fitFrom == null) continue;
        checked++;
        const more = lightsOf(r) - r._fitFrom.signals;
        if (more > 0) gained++;
        if (more > 1 || (more === 1 && Math.abs(r.distance / 1000 - km) / km > FIT_GOAL)) wrong.push(`${km} km ${r.name}: ${more} more, ${(r.distance / 1000).toFixed(2)} km`);
      }
    }
  }
  console.log(`\nthe traffic lights a fit may add: ${checked} fitted loops, ${gained} with one light more`);
  check(checked > 0 && wrong.length === 0, `a fitted loop has at most one light more, and only when it is at the distance (${wrong.join('; ') || 'none wrong'})`);
}

// ---- Where a searched address's run starts (Uri, Dec 15, 2026) ----
// On the street of the address, at its point nearest the building, even where another street
// is nearer the pin (Shenkin 50: 26 m from Melchett behind it, 43 m from Shenkin). A pin 30 m
// north of one street and 70 m south of the next: with no street it starts on the nearer one
// as before; with the further one's name it starts there; with a name the map does not show
// near, as before.
{
  const { streetKey, START_STREET_M } = await import('../js/planner.js');
  const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
  const pin = { lat: CENTER[0] + 30 / ky, lon: CENTER[1] + 250 / kx };
  const ask = (street) => engine.plan({ ...pin, street, distanceKm: 5, prefs: {}, terrain: 'any' });
  const yOf = (r) => (r.latlngs[0][0] - CENTER[0]) * ky;
  const plain = await ask(null);
  const g = engine.area.graph;
  const proj = engine.area.proj;
  // The street 70 m north of the pin, by its name on the map.
  const [nx, ny] = proj.toXY(CENTER[0] + 100 / ky, CENTER[1] + 200 / kx);
  const far = g.nearest(nx, ny, { maxDist: 20 });
  let behind = null;
  for (let k = g.adjStart[far]; k < g.adjStart[far + 1]; k++) {
    const e = g.adjEdge[k];
    if (Math.abs(g.y[g.other(e, far)] - g.y[far]) < 5 && g.edgeName[e] >= 0) behind = g.names[g.edgeName[e]].name;
  }
  const typed = await ask(behind);
  const sloppy = await ask(`${behind} Street`.replace(/Street Street$/, 'Street'));
  const nowhere = await ask('No Such Street');
  console.log(`\nthe start of a searched address: no street y=${yOf(plain[0]).toFixed(0)} m; "${behind}" y=${yOf(typed[0]).toFixed(0)} m; unknown street y=${yOf(nowhere[0]).toFixed(0)} m`);
  check(Math.abs(yOf(plain[0])) < 10, 'with no street the run starts on the nearest street, as before');
  check(behind && Math.abs(yOf(typed[0]) - 100) < 10 && typed.every((r) => Math.abs(yOf(r) - 100) < 10), `with the address's street it starts on that street, though another is nearer (${behind})`);
  check(Math.abs(yOf(sloppy[0]) - 100) < 10 && streetKey('Shenkin Street') === streetKey('Shenkin') && streetKey('רחוב שינקין') === streetKey('שינקין'), 'the name is matched loosely: "Street", "רחוב", capitals');
  check(Math.abs(yOf(nowhere[0])) < 10 && START_STREET_M === 300, 'a street the map does not show near the address: the nearest street, as before');
  check(typed.every((r) => Math.abs(r.distance / 1000 - 5) / 5 <= 0.08), 'the distances stay as asked');
}

// ---- An out-and-back turns around where the distance is (Uri, Dec 15, 2026) ----
// "You can always turn around a bit earlier ... if the route after the turnaround point
// continues, no reason not to continue a bit": the turnaround stands anywhere along a street,
// back along the way out when the run is long, on along the same street when it is short.
{
  const { OUTBACK_FIT_M } = await import('../js/planner.js');
  const flat = (a, b) => Math.hypot((a[0] - b[0]) * 110574, (a[1] - b[1]) * 111320 * Math.cos((a[0] * Math.PI) / 180));
  const backs = [];
  for (const prefs of [{}, { quiet: true }, { green: true }, { water: true }]) {
    for (const km of [4, 5, 6, 8, 10, 12, 15]) {
      const rs = await engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: km, prefs, terrain: 'any' });
      for (const r of rs) if (r.type === 'outback' && !r.turns) backs.push({ km, r, off: r.distance - km * 1000 });
    }
  }
  const exact = backs.filter((b) => Math.abs(b.off) <= OUTBACK_FIT_M);
  const moved = backs.filter((b) => b.r._fitFrom);
  const longer = moved.filter((b) => b.r.distance > b.r._fitFrom.distance);
  console.log(`\nthe turnaround where the distance is: ${backs.length} out-and-backs, ${exact.length} within ${OUTBACK_FIT_M} m (worst ${Math.max(...backs.map((b) => Math.abs(b.off))).toFixed(0)} m); ${moved.length} moved, ${longer.length} of them on along the street`);
  check(exact.length >= 0.9 * backs.length && backs.every((b) => Math.abs(b.off) <= 0.05 * b.km * 1000), `out-and-backs are the distance asked to within ${OUTBACK_FIT_M} m (${exact.length} of ${backs.length})`);
  check(moved.length > 0 && moved.some((b) => b.r.distance < b.r._fitFrom.distance), 'a run that was long turns around earlier on its own way');
  // The turnaround is on the line, the voice's "Turn around" is said there, at half the
  // distance, and what the card says of the distance is the length of the line.
  const lineLength = (r) => r.latlngs.slice(1).reduce((sum, p, i) => sum + flat(r.latlngs[i], p), 0);
  const ok = backs.filter(({ r }) => {
    const u = r.cues.filter((c) => c.type === 'uturn');
    return u.length === 1 && flat(r.latlngs[u[0].idx], r.turnaround) < 1 && Math.abs(u[0].at - r.distance / 2) < 15 && Math.abs(lineLength(r) - r.distance) < 0.01 * r.distance
      && r.cues.every((c, i, all) => i === 0 || c.at >= all[i - 1].at) && r.cues[r.cues.length - 1].idx === r.latlngs.length - 1;
  });
  check(ok.length === backs.length, `"Turn around" is said at the turnaround, half way, on the line; the cues keep their order (${ok.length} of ${backs.length})`);
  // Between two junctions the turnaround is a point of its own on the line.
  const between = backs.filter(({ r }) => r.latlngs.some((p, i) => i > 0 && i < r.latlngs.length - 1 && flat(p, r.turnaround) < 0.5 && flat(r.latlngs[i - 1], r.latlngs[i + 1]) < 0.5));
  check(between.length > 0, `a turnaround between two junctions has its own point on the line (${between.length} cards)`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
