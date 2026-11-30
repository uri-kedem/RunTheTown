// Vector-tile specifics: decoding, stitching streets across tile borders, and
// repairing "T" junctions whose shared point the tiles simplified away.
// Run: node tests/test-vectortiles.mjs
import { osmFromVectorTiles, vtTilesFor, fetchVectorTiles, pickTown, townAt, lonLatToTile } from '../js/vectortiles.js';
import { LandscapeGrid } from '../js/landscape.js';
import { PlaceNames, placeNameOk } from '../js/placenames.js';
import { Graph } from '../js/graph.js';
import { makeProjection } from '../js/geo.js';
import { makeMockMapBackend } from './mock-vectortiles.mjs';
import { CENTER } from './synthetic-city.mjs';

let failures = 0;
const check = (cond, msg) => { console.log(`  ${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const ky = 110574, kx = 111320 * Math.cos((CENTER[0] * Math.PI) / 180);
const ll = (x, y) => ({ lat: CENTER[0] + y / ky, lon: CENTER[1] + x / kx });

async function build(elements, radius = 1500) {
  const fetchImpl = makeMockMapBackend({ elements });
  const tiles = vtTilesFor(CENTER[0], CENTER[1], radius);
  const { buffers } = await fetchVectorTiles(tiles, { fetchImpl });
  const osm = osmFromVectorTiles(tiles, buffers);
  const g = new Graph(osm, makeProjection(...CENTER), null, null);
  return { osm, g, parts: g.compSize.length, tiles: tiles.length };
}

// 1) A street crossing several tile borders (long segments, no vertex near the borders).
{
  const els = [];
  let id = 1;
  const pts = [-1400, -300, 800, 1400].map((x) => { els.push({ type: 'node', id, ...ll(x, 37) }); return id++; });
  els.push({ type: 'way', id: 1, nodes: pts, tags: { highway: 'residential' } });
  const { g, parts, tiles } = await build(els);
  let len = 0; for (let e = 0; e < g.m; e++) len += g.len[e];
  console.log(`\nstreet across tile borders (${tiles} tiles)`);
  check(parts === 1, `stays one connected street (${parts} part(s))`);
  check(Math.abs(len - 2800) < 10, `length preserved (${len.toFixed(1)} m vs 2800 m)`);
}

// 2) A footpath ending 1.5 m short of a street, mid-block (simplified-away junction).
{
  const els = [];
  els.push({ type: 'node', id: 1, ...ll(-300, 0) }, { type: 'node', id: 2, ...ll(300, 0) });
  els.push({ type: 'node', id: 3, ...ll(40, 1.5) }, { type: 'node', id: 4, ...ll(40, 200) });
  els.push({ type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'residential' } });
  els.push({ type: 'way', id: 2, nodes: [3, 4], tags: { highway: 'footway' } });
  const { parts } = await build(els);
  console.log('\nT-junction with the shared point missing');
  check(parts === 1, `path gets connected to the street (${parts} part(s))`);
}

// 3) A path that really ends 30 m away from the street must NOT be joined.
{
  const els = [];
  els.push({ type: 'node', id: 1, ...ll(-300, 0) }, { type: 'node', id: 2, ...ll(300, 0) });
  els.push({ type: 'node', id: 3, ...ll(40, 30) }, { type: 'node', id: 4, ...ll(40, 200) });
  els.push({ type: 'way', id: 1, nodes: [1, 2], tags: { highway: 'residential' } });
  els.push({ type: 'way', id: 2, nodes: [3, 4], tags: { highway: 'footway' } });
  const { parts } = await build(els);
  console.log('\npath that genuinely ends 30 m away');
  check(parts === 2, `stays separate (${parts} part(s))`);
}

// The town a start is in, for the journal's "towns run". The labels and ranks are as the map
// service gave them on Nov 27, 2026.
{
  const places = [
    { class: 'city', rank: 3, name: 'Tel Aviv', local: 'תל אביב–יפו', lat: 32.08, lon: 34.78 },
    { class: 'town', rank: 13, name: 'Bnei Brak', local: 'בני ברק', lat: 32.084, lon: 34.834 },
    { class: 'town', rank: 14, name: 'Herzliya', local: 'הרצליה', lat: 32.166, lon: 34.843 },
    { class: 'village', rank: 15, name: 'Kfar Shmaryahu', local: 'כפר שמריהו', lat: 32.185, lon: 34.82 },
    { class: 'suburb', rank: 20, name: 'Neve Avivim', local: 'נווה אביבים', lat: 32.116, lon: 34.80 },
    { class: 'town', rank: 13, name: '', local: '', lat: 32.115, lon: 34.80 },
  ];
  const north = pickTown(places, 32.115, 34.80);
  check(north?.name === 'Tel Aviv' && north.local === 'תל אביב–יפו', `a start in a suburb belongs to the city, with its local name (${north?.name})`);
  check(pickTown(places, 32.085, 34.833)?.name === 'Tel Aviv', 'a town that has grown into a great city is filed under the city');
  check(pickTown(places, 32.166, 34.844)?.name === 'Herzliya', 'a town beyond the city\'s reach keeps its own name');
  check(pickTown(places, 32.185, 34.821)?.name === 'Kfar Shmaryahu', 'a start in a village belongs to the village, not to the town down the road');
  check(pickTown(places, 31.2, 34.2) === null && pickTown([], 32.08, 34.78) === null, 'far from any town, or with no labels, no town is named');
  check(pickTown([{ class: 'suburb', rank: 20, name: 'Neve Avivim', lat: 32.116, lon: 34.80 }], 32.116, 34.80) === null, 'a neighbourhood is not a town');
  // Central Park: New York's label is 9 km south, a small town's across the river 3.4 km away.
  const ny = [{ class: 'city', rank: 1, name: 'New York', local: 'New York', lat: 40.7128, lon: -74.006 }, { class: 'town', rank: 13, name: 'Guttenberg', local: 'Guttenberg', lat: 40.792, lon: -74.004 }];
  check(pickTown(ny, 40.7812, -73.9665)?.name === 'New York', 'a run in Central Park is a New York run, though another town\'s label is nearer');
  // London: Greenwich has its own label, and so has Westminster (a "city" of rank 12).
  const london = [{ class: 'city', rank: 1, name: 'London', local: 'London', lat: 51.5074, lon: -0.1278 }, { class: 'city', rank: 12, name: 'Westminster', local: 'Westminster', lat: 51.4975, lon: -0.1357 }, { class: 'town', rank: 13, name: 'Greenwich', local: 'Greenwich', lat: 51.4826, lon: -0.0077 }];
  check(pickTown(london, 51.4826, -0.0077)?.name === 'London' && pickTown(london, 51.4975, -0.1357)?.name === 'London', 'a run in Greenwich or in Westminster is a London run');
  check(pickTown(london, 51.75, -0.34) === null, 'thirty kilometres out, London no longer answers for the run');
  // The synthetic map carries no place labels: the lookup answers "none" and does not throw.
  const none = await townAt(CENTER[0], CENTER[1], { fetchImpl: makeMockMapBackend({ elements: [] }) }).catch((err) => `threw ${err.message}`);
  check(none === null, `a map without place labels names no town (${none})`);
}

// The names a route can be called by: parks (an outline in one layer, the name as a label in
// another, and cut in pieces at tile edges), rivers and lakes, and named points.
{
  const proj = makeProjection(...CENTER);
  const rect = (x0, y0, x1, y1, tags) => ({ type: 'way', id: 0, tags, geometry: [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => ll(x, y)) });
  const line = (pts, tags) => ({ type: 'way', id: 0, tags, geometry: pts.map(([x, y]) => ll(x, y)) });
  const label = (x, y, tags) => ({ type: 'node', id: 0, ...ll(x, y), tags });
  // A tile border near the middle of the map, so that the great park lies across it.
  const tx = lonLatToTile(CENTER[1], CENTER[0])[0];
  const bx = ((Math.round(tx) / 2 ** 14) * 360 - 180 - CENTER[1]) * kx;
  const els = [
    rect(bx - 400, 100, bx + 500, 700, { leisure: 'park' }),
    label(bx + 50, 300, { leisure: 'park', name: 'הגן הגדול', 'name:en': 'Grand Park' }), // at the middle of the park's stretch: its own label
    label(bx - 300, 600, { leisure: 'park', name: 'Rose Corner' }), // a garden inside it, with no outline of its own
    rect(-1200, -900, -1000, -700, { leisure: 'park' }),
    label(-1150, -850, { leisure: 'park', name: 'Pocket Park' }), // the only label in a small park, not at its middle
    rect(-1300, 900, -1000, 1200, { leisure: 'park' }),
    label(-1150, 1050, { leisure: 'park', name: 'גן בלי שם לועזי' }), // no name a traveller can read
    line([[900, -1400], [900, 1400]], { waterway: 'river', name: 'Mill River' }),
    line([[-1400, -1000], [0, -1000]], { waterway: 'stream', tunnel: 'yes', name: 'Hidden Brook' }), // under the street
    rect(-600, -600, -300, -400, { natural: 'water', name: 'Mirror Lake' }),
    rect(300, 900, 500, 1100, { natural: 'water', leisure: 'marina', name: 'Town Marina' }),
    label(300, -1200, { place: 'neighbourhood', name: 'Old Quarter' }),
    label(-900, 300, { place: 'city', name: 'Testville' }), // a whole town is not a place a run goes to
  ];
  els.forEach((el, i) => { el.id = i + 1; });
  const radius = 1500;
  const tiles = vtTilesFor(CENTER[0], CENTER[1], radius);
  const { buffers } = await fetchVectorTiles(tiles, { fetchImpl: makeMockMapBackend({ elements: els }) });
  const osm = osmFromVectorTiles(tiles, buffers);
  const grid = new LandscapeGrid(proj, radius, 25);
  grid.addFeatures(osm.features);
  grid.finish();
  const P = new PlaceNames(proj, radius, 25).build(osm.named, grid, osm.sights);
  const nameAt = (id) => (id >= 0 ? P.list[id].name : null);
  console.log(`\nnames from the tiles: ${osm.named.areas.length} park pieces, ${osm.named.labels.length} park labels, ${osm.named.waters.length} named waters, ${osm.named.points.length} points`);
  const great = osm.named.areas.filter((a) => a.rings[0].some(([, lon]) => Math.abs((lon - CENTER[1]) * kx - (bx + 500)) < 2) || a.rings[0].some(([, lon]) => Math.abs((lon - CENTER[1]) * kx - (bx - 400)) < 2));
  check(great.length >= 2 && new Set(great.map((a) => a.of)).size === 1, `a park cut by a tile edge arrives in pieces that are known as one park (${great.length} pieces)`);
  check(new Set(osm.named.areas.map((a) => a.of)).size === 3, 'three parks in all: pieces of different parks are not joined');
  check(nameAt(P.parkAt(bx - 300, 400)) === 'Grand Park' && nameAt(P.parkAt(bx + 400, 400)) === 'Grand Park', 'both sides of the tile edge carry the park\'s name');
  check(P.list[P.parkAt(bx + 400, 400)].local === 'הגן הגדול', 'with the name as it is written locally');
  check(nameAt(P.parkAt(bx - 300, 600)) === 'Grand Park', 'the park is named by the label at the middle of its stretch, not by the garden inside it');
  check(P.points.some((q) => q.kind === 'garden' && nameAt(q.id) === 'Rose Corner'), 'the garden inside is kept as a spot a run can turn at');
  check(nameAt(P.parkAt(-1100, -800)) === 'Pocket Park', 'a park with a single label takes it, wherever it sits');
  check(P.parkAt(-1150, 1000) === -1 && !P.list.some((p) => /[֐-׿]/.test(p.name)), 'a park named in Hebrew letters only names no route');
  check(osm.named.waters.some((w) => w.name === 'Mill River') && !osm.named.waters.some((w) => w.name === 'Hidden Brook'), 'a river is named along its line; one that runs under the street is left out');
  // The buried brook is no water at all: the street above it is no waterfront (Uri, Nov 30, 2026).
  check(grid.at('water', 960, 0) === 1 && grid.at('water', -700, -970) === 0 && grid.at('water', -700, -1000) === 0, 'the ground beside an open river is by the water; the ground over a buried one is not');
  check(nameAt(P.waterAt(960, 0)) === 'Mill River' && nameAt(P.waterAt(840, -700)) === 'Mill River' && P.waterAt(1200, 0) === -1, 'both banks of the river carry its name, 300 m away nothing does');
  check(nameAt(P.waterAt(-450, -500)) === 'Mirror Lake' && nameAt(P.waterAt(-450, -340)) === 'Mirror Lake' && P.list[P.waterAt(-450, -340)].kind === 'lake', 'a lake takes the name of the label in it, and gives it to its shore');
  const atMarina = P.near(400, 1000);
  check(atMarina.length && nameAt(atMarina[0].id) === 'Town Marina' && P.list[atMarina[0].id].kind === 'harbour', 'a marina is a place a run can go to');
  check(P.near(350, -1150).some((c) => nameAt(c.id) === 'Old Quarter') && !P.near(350, -1700).some((c) => nameAt(c.id) === 'Old Quarter'), 'a neighbourhood counts near its label, not 500 m from it');
  check(!P.list.some((p) => p.name === 'Testville'), 'a town\'s own label is not a place a run goes to');
  check(nameAt(P.near(bx, 400)[0]?.id) === 'Grand Park', 'a point inside a park is at that park');
  check(placeNameOk('Parc de la Villette') && !placeNameOk('2364') && !placeNameOk('גן העצמאות') && !placeNameOk('Edifício na Rua do Arco da Graça, esquina com a Calçada') && !placeNameOk(''), 'a name must be readable: Latin letters, not a number, not a sentence');
}

// Water names across the water: an estuary's river names the seafront, a river that only
// ends in the sea does not, and a great lake keeps its name though the landscape calls it sea.
{
  const proj = makeProjection(...CENTER);
  const half = 1000;
  const mk = () => new PlaceNames(proj, half, 25);
  const n = mk().n;
  const lineOf = (pts) => pts.map(([x, y]) => proj.toLatLon(x, y));
  const seaWest = new Uint8Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < 30; c++) seaWest[r * n + c] = 1; // the sea up to x = -250
  const shore = [-230, -500]; // on land, a few metres from the water
  const estuary = mk().build({ waters: [{ kind: 'river', name: 'Tagus River', local: 'Rio Tejo', pts: lineOf([[-800, -900], [-800, 900]]) }] }, { seaBody: seaWest });
  check(estuary.waterAt(...shore) >= 0 && estuary.list[estuary.waterAt(...shore)].local === 'Rio Tejo', 'a river whose line runs through the sea (an estuary) names the seafront beside it');
  const mouth = mk().build({ waters: [{ kind: 'river', name: 'Nahal Yarkon', local: 'נחל ירקון', pts: lineOf([[900, 500], [-260, 500]]) }] }, { seaBody: seaWest });
  check(mouth.waterAt(...shore) === -1 && mouth.waterAt(300, 540) >= 0, 'a river that merely ends in the sea names its own banks, not the beach a kilometre along');
  const marina = mk().build({ waters: [{ kind: 'lake', name: 'Tel Aviv Marina', local: 'Tel Aviv Marina', pts: lineOf([[-400, 0]]) }] }, { seaBody: seaWest });
  check(marina.waterAt(...shore) === -1, 'a label standing in the sea (a marina basin) does not name the coast');
  const lake = mk().build({ waters: [{ kind: 'lake', name: 'Lake Zurich', local: 'Zürichsee', pts: lineOf([[-700, 0]]) }] }, { seaBody: seaWest, greatLake: seaWest });
  check(lake.waterAt(...shore) >= 0 && lake.list[lake.waterAt(...shore)].name === 'Lake Zurich', 'a great lake that the landscape counts as sea still gives its name to its shore');
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
