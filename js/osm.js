// Fetches runnable paths and landscape features from OpenStreetMap (Overpass API).
// fetchTiles downloads raw JSON per tile (cacheable); parseOverpass turns it into data.

// Public Overpass servers differ a lot in speed and rate limits. Map data is
// downloaded in tiles on a fixed grid, spread over two main servers with
// fallbacks, and each tile is cached on the device (see cache.js).
import { overpassEndpoints, OVERPASS_HOMES } from './services.js';

export const ENDPOINTS = overpassEndpoints();
const ATTEMPT_TIMEOUT_MS = 75000;

const RUNNABLE =
  'footway|path|pedestrian|living_street|residential|service|cycleway|steps|unclassified|' +
  'tertiary|tertiary_link|secondary|secondary_link|primary|primary_link|trunk|road';

// Surfaces as OSM tags them, grouped the way OpenMapTiles does (paved / unpaved).
const UNPAVED = /^(unpaved|compacted|dirt|earth|fine_gravel|grass|grass_paver|gravel|gravel_turf|ground|ice|mud|pebblestone|rock|salt|sand|snow|soil|stone|woodchips)$/;
const PAVED = /^(paved|asphalt|chipseal|cobblestone|concrete|concrete:lanes|concrete:plates|metal|paving_stones|sett|unhewn_cobblestone|wood|bricks?|tiles|rubber|tartan)$/;
export function surfaceKind(tags = {}) {
  const s = String(tags.surface || '').split(';')[0].trim().toLowerCase();
  return UNPAVED.test(s) ? 'unpaved' : PAVED.test(s) ? 'paved' : null;
}
/**
 * The way as the runner's network sees it: null when it is not for running on
 * (dirt tracks, bridleways, mountain-bike or hiking trails, anything unpaved),
 * otherwise { highway, rough } where rough marks a bare path of unknown surface.
 */
export function runnableTags(tags) {
  const h = tags.highway;
  if (!h || h === 'bridleway' || tags.mtb_scale || tags.sac_scale) return null;
  // A trunk road is kept only as a city street: not an expressway, slip road or tunnel.
  if (h === 'trunk' && (tags.motorroad === 'yes' || tags.expressway === 'yes' || (tags.tunnel && tags.tunnel !== 'no'))) return null;
  const surf = surfaceKind(tags);
  // Country ways (unpaved roads and paths, dirt tracks): in the network, but only switched
  // on when the made network cannot carry the run (see RouteEngine.plan).
  if (surf === 'unpaved') return { highway: h === 'track' ? 'path' : h, rough: 1, country: 1 };
  if (h === 'track') return surf === 'paved' ? { highway: 'service', rough: 0 } : { highway: 'path', rough: 1, country: 1 };
  // A shared foot-and-bike path (bicycle=designated) is a made surface: promenades, boardwalks
  // and park paths are mapped that way, and they run on for kilometres.
  const bike = isBikeRoute(h, tags.bicycle, tags.foot);
  return { highway: h, rough: h === 'path' && surf !== 'paved' && !bike ? 1 : 0, bike };
}

// 1 for a car-free way that is part of a bike route: a cycleway open to walkers, or a
// footway / path / pedestrian street where bikes are designated. Long continuous bike
// routes trace the promenades and boardwalks of a city.
export function isBikeRoute(highway, bicycle, foot) {
  if (foot === 'no') return 0;
  if (highway === 'cycleway') return 1;
  if (/^(footway|path|pedestrian|living_street)$/.test(highway || '') && /^(designated|yes)$/.test(bicycle || '')) return 1;
  return 0;
}
// Long runs cover a much bigger area. They skip separately-mapped sidewalks
// (the street itself is the route), service alleys, tracks and steps, and keep
// only traffic lights as stops. In a city like Tel Aviv that cuts the data
// several times over.
const RUNNABLE_LONG =
  'footway|path|pedestrian|living_street|residential|cycleway|unclassified|' +
  'tertiary|tertiary_link|secondary|secondary_link|primary|primary_link|trunk';

// Tile size in degrees of latitude (longitude is scaled to keep tiles ~square).
export const TILE_DEG = { full: 0.03, long: 0.06 };

function toBbox(s, w, n, e) {
  return [s, w, n, e].map((v) => v.toFixed(5)).join(',');
}

export function bboxFor(lat, lon, radius) {
  const dLat = radius / 110574;
  const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  return toBbox(lat - dLat, lon - dLon, lat + dLat, lon + dLon);
}

// The same box with its sides moved out to a fixed grid (0.02 degrees, about 2 km): runners
// who start near each other then ask for exactly the same box, so the answer one of them
// got is the answer the proxy has ready for the next.
export const STOPS_GRID_DEG = 0.02;
export function gridBboxFor(lat, lon, radius, step = STOPS_GRID_DEG) {
  const dLat = radius / 110574;
  const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const down = (v) => Math.floor(v / step + 1e-9) * step;
  const up = (v) => Math.ceil(v / step - 1e-9) * step;
  return [down(lat - dLat), down(lon - dLon), up(lat + dLat), up(lon + dLon)].map((v) => v.toFixed(2)).join(',');
}

// Grid tiles covering the circle (lat, lon, radius), nearest first.
export function tilesFor(lat, lon, radius, mode = 'full') {
  const size = TILE_DEG[mode];
  const sizeLon = size / Math.cos((lat * Math.PI) / 180);
  const dLat = radius / 110574;
  const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const tiles = [];
  for (let iy = Math.floor((lat - dLat) / size); iy <= Math.floor((lat + dLat) / size); iy++) {
    for (let ix = Math.floor((lon - dLon) / sizeLon); ix <= Math.floor((lon + dLon) / sizeLon); ix++) {
      const s = iy * size;
      const w = ix * sizeLon;
      const cy = s + size / 2;
      const cx = w + sizeLon / 2;
      tiles.push({
        key: `${mode}:${size}:${ix}:${iy}`,
        s, w, n: s + size, e: w + sizeLon,
        contains: (la, lo) => la >= s && la < s + size && lo >= w && lo < w + sizeLon,
        dist: Math.hypot((cy - lat) * 110574, (cx - lon) * 111320 * Math.cos((lat * Math.PI) / 180)),
      });
    }
  }
  return tiles.sort((a, b) => a.dist - b.dist);
}

// One request per tile: runnable ways, the stops on them, their nodes, and the
// parks/water features of the tile.
export function tileQuery(t, mode = 'full') {
  const long = mode === 'long';
  const ways = long
    ? `way["highway"~"^(${RUNNABLE_LONG})$"]["footway"!~"^(sidewalk|crossing)$"]`
    : `way["highway"~"^(${RUNNABLE})$"]["service"!~"^(parking_aisle|driveway|drive-through)$"]`;
  const stops = long
    ? 'node(w.r)["highway"="traffic_signals"];out qt;'
    : 'node(w.r)["highway"~"^(traffic_signals|crossing|stop)$"];out qt;node(w.r)["crossing"];out qt;';
  return (
    `[out:json][timeout:90][bbox:${toBbox(t.s, t.w, t.n, t.e)}];` +
    `${ways}["access"!~"^(private|no)$"]["foot"!~"^(no|private)$"]["area"!="yes"]->.r;.r out body qt;` +
    stops +
    '.r >;out skel qt;' +
    '(way["leisure"~"^(park|garden|nature_reserve|recreation_ground|golf_course|marina)$"];' +
    'relation["leisure"~"^(park|garden|nature_reserve)$"];' +
    'way["landuse"~"^(forest|grass|meadow|recreation_ground|village_green|military|railway|quarry|industrial|garages)$"];relation["landuse"~"^(forest|military)$"];' +
    'way["amenity"~"^(hospital|school|college|university|prison)$"];way["military"];' +
    'way["natural"~"^(wood|scrub|heath|grassland|wetland|water|beach|coastline)$"];relation["natural"~"^(wood|water)$"];' +
    'way["waterway"~"^(river|canal|stream|riverbank)$"];);out geom qt;'
  );
}

async function attempt(url, query, outerSignal, fetchImpl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ATTEMPT_TIMEOUT_MS);
  const onAbort = () => ctrl.abort();
  outerSignal?.addEventListener('abort', onAbort);
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      body: 'data=' + encodeURIComponent(query),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: ctrl.signal,
    });
    if (!res.ok) throw Object.assign(new Error(`map server returned ${res.status}`), { status: res.status });
    const json = await res.json();
    if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error('map server timed out');
    return json;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener('abort', onAbort);
  }
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Downloads tiles with a small worker pool: two workers per main server, each
 * falling back to the other servers if its own is slow or refuses. Cached tiles
 * are skipped. Returns { elements, failed: [tile keys] } and never throws for
 * individual tile failures (the caller decides if enough of the map loaded).
 */
export async function fetchTiles(tiles, mode, { cache = null, onProgress = () => {}, signal, fetchImpl = fetch } = {}) {
  const results = new Map();
  for (const t of tiles) {
    const hit = cache ? await cache.get(t.key) : null;
    if (hit) results.set(t.key, hit);
  }
  const queue = tiles.filter((t) => !results.has(t.key));
  const failed = [];
  let done = tiles.length - queue.length;
  onProgress(done, tiles.length);

  // A server that just failed or timed out is tried last for a while, so one
  // slow server doesn't make every remaining piece wait for its timeout.
  const coolOff = new Map(); // url -> time until which it's deprioritised
  const isCool = (url) => (coolOff.get(url) || 0) > Date.now();

  const worker = async (home) => {
    while (queue.length) {
      const t = queue.shift();
      // This worker's own server first, then the others in their order.
      const base = [...new Set([ENDPOINTS[home % OVERPASS_HOMES], ...ENDPOINTS])];
      const order = [...base.filter((u) => !isCool(u)), ...base.filter(isCool)];
      let json = null;
      for (let i = 0; i < order.length && !json; i++) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          json = await attempt(order[i], tileQuery(t, mode), signal, fetchImpl);
        } catch (err) {
          if (err.name === 'AbortError' && signal?.aborted) throw err;
          coolOff.set(order[i], Date.now() + 60000);
          await wait(err.status === 429 ? 2500 : 500); // back off before the next server
        }
      }
      if (json) {
        results.set(t.key, json.elements);
        cache?.put(t.key, json.elements);
      } else {
        failed.push(t.key);
      }
      onProgress(++done, tiles.length);
    }
  };
  await Promise.all([worker(0), worker(1), worker(0), worker(1)]);

  // Ways and relations crossing tile borders come back from several tiles: keep one copy.
  const seen = new Set();
  const elements = [];
  for (const t of tiles) {
    for (const el of results.get(t.key) || []) {
      const key = el.type[0] + el.id + (el.tags ? 't' : '');
      if (seen.has(key)) continue;
      seen.add(key);
      elements.push(el);
    }
  }
  return { elements, failed };
}

const GREEN = {
  leisure: /^(park|garden|nature_reserve|recreation_ground|golf_course)$/,
  landuse: /^(forest|grass|meadow|recreation_ground|village_green)$/,
  natural: /^(wood|scrub|heath|grassland|wetland)$/,
};

// A waterway that runs under the ground (in a tunnel, a culvert or a pipe, or covered over):
// no water to a runner. It makes no waterfront and names no route.
export const buriedWater = (tags = {}) => (!!tags.tunnel && tags.tunnel !== 'no') || tags.covered === 'yes' || tags.location === 'underground';

// Seaside features (coastline, beaches) also count as 'sea' — see seaFeature().
export function classifyFeature(tags = {}) {
  if (tags.natural === 'coastline') return { kind: 'water', shape: 'line', buffer: 110 };
  if (tags.waterway) {
    if (buriedWater(tags)) return null;
    const width = parseFloat(tags.width) || (tags.waterway === 'river' ? 40 : 10);
    return { kind: 'water', shape: 'line', buffer: 60 + width / 2 };
  }
  if (tags.natural === 'beach') return { kind: 'water', shape: 'area', buffer: 60 };
  if (tags.natural === 'water' || tags.leisure === 'marina') return { kind: 'water', shape: 'edge', buffer: 70 };
  for (const [k, re] of Object.entries(GREEN)) {
    if (tags[k] && re.test(tags[k])) return { kind: 'green', shape: 'area', buffer: 15 };
  }
  return null;
}

// A marina basin and its quays (within ~35 m of the water): docks, where a footway or
// service road is a quay or a pontoon, not a running route (see Graph).
export const DOCK = { kind: 'dock', shape: 'area', buffer: 35 };

export function ringsOf(el) {
  let rings = [];
  if (el.type === 'way' && el.geometry) rings = [el.geometry.filter(Boolean).map((p) => [p.lat, p.lon])];
  else if (el.members) rings = el.members.filter((m) => m.type === 'way' && m.geometry).map((m) => m.geometry.filter(Boolean).map((p) => [p.lat, p.lon]));
  return rings.filter((r) => r.length >= 2);
}

// What the sidewalk tag says: 'no' (none at all), 'yes' (one side or both, or mapped
// separately), or null when the tag is missing or unclear.
export function sidewalkKind(tags = {}) {
  const v = tags.sidewalk || tags['sidewalk:both'];
  if (!v) return null;
  if (/^(no|none)$/.test(v)) return tags['sidewalk:left'] === 'yes' || tags['sidewalk:right'] === 'yes' ? 'yes' : 'no';
  if (/^(both|left|right|separate|yes|lane)$/.test(v)) return 'yes';
  return null;
}

// What the lit tag says: 'no' (no street lighting), 'yes' (lit at night), or null when the
// tag is missing or unclear.
export function litKind(tags = {}) {
  const v = tags.lit;
  if (!v) return null;
  if (/^(no|disused)$/.test(v)) return 'no';
  if (/^(yes|24\/7|automatic|limited|sunset-sunrise|dusk-dawn)$/.test(v)) return 'yes';
  return null;
}

// Tags the tiles leave out (sidewalk, lit) come from Overpass as ways with their geometry:
// [{ no: true|false, pts: [[lat, lon], …] }]. They are laid on a grid of 12 m cells, each
// cell a tagged way passes through holding its answer ('no' or 'yes'); a tile road or a
// stretch of one is then asked what the cells along it say.
const MARK_CELL = 12;
const markKey = (x, y) => `${Math.round(x / MARK_CELL)}:${Math.round(y / MARK_CELL)}`;
export function wayMarks(ways, proj) {
  if (!ways?.length) return null;
  const marks = new Map(); // cell -> 'no' | 'yes'
  for (const w of ways) {
    const xy = w.pts.map(([la, lo]) => proj.toXY(la, lo));
    for (let i = 0; i < xy.length; i++) {
      const [x0, y0] = xy[i];
      marks.set(markKey(x0, y0), w.no ? 'no' : 'yes');
      if (i + 1 < xy.length) {
        const [x1, y1] = xy[i + 1];
        const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (MARK_CELL / 2));
        for (let k = 1; k < steps; k++) marks.set(markKey(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps), w.no ? 'no' : 'yes');
      }
    }
  }
  return marks;
}

// The answer of the cell at (x, y) or of one next to it: a tagged way within ~12 m.
function markAt(marks, x, y) {
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const hit = marks.get(markKey(x + dx * MARK_CELL, y + dy * MARK_CELL));
    if (hit) return hit;
  }
  return null;
}

// Feels a line of points (a point every ~10 m between them), counting the answers: a
// side path that merely touches a tagged way at one end is mostly out of its reach.
function feelLine(marks, xy, tally) {
  let prev = null;
  for (const [x, y] of xy) {
    if (prev) {
      const steps = Math.ceil(Math.hypot(x - prev[0], y - prev[1]) / 10);
      for (let k = 1; k < steps; k++) tally(markAt(marks, prev[0] + ((x - prev[0]) * k) / steps, prev[1] + ((y - prev[1]) * k) / steps));
    }
    tally(markAt(marks, x, y));
    prev = [x, y];
  }
}

/** What the marks say along the straight stretch (x0, y0)-(x1, y1): 'no', 'yes' or null. */
export function markAlong(marks, x0, y0, x1, y1) {
  let no = 0, yes = 0, cnt = 0;
  feelLine(marks, [[x0, y0], [x1, y1]], (hit) => { cnt++; if (hit === 'no') no++; else if (hit === 'yes') yes++; });
  return no / cnt > 0.5 ? 'no' : yes / cnt > 0.5 ? 'yes' : null;
}

// Stamps the sidewalk tag from Overpass onto the tile roads it runs along (tile roads carry
// no sidewalk tag): a bigger road that runs within ~12 m of a tagged way for most of its
// length takes its answer. (Street lighting is read per stretch instead: see Graph.)
export function applySidewalkTags(osm, sidewalks, proj) {
  const marks = wayMarks(sidewalks, proj);
  if (!marks) return 0;
  let stamped = 0;
  for (const road of osm.roads) {
    if (road.tags.sidewalk || !/^(tertiary|secondary|primary|trunk|unclassified)/.test(road.tags.highway)) continue;
    let no = 0, yes = 0, cnt = 0;
    const xy = [];
    for (const id of road.nodes) {
      const p = osm.nodes.get(id);
      if (p) xy.push(proj.toXY(p[0], p[1]));
    }
    feelLine(marks, xy, (hit) => { cnt++; if (hit === 'no') no++; else if (hit === 'yes') yes++; });
    if (cnt && no / cnt > 0.5) { road.tags = { ...road.tags, sidewalk: 'no' }; stamped++; }
    else if (cnt && yes / cnt > 0.5) { road.tags = { ...road.tags, sidewalk: 'yes' }; stamped++; }
  }
  return stamped;
}

// The sea apart from other water: land within reach of the coastline or a beach.
export function seaFeature(tags = {}) {
  if (tags.natural === 'coastline') return { kind: 'sea', shape: 'line', buffer: 110 };
  if (tags.natural === 'beach') return { kind: 'sea', shape: 'area', buffer: 60 };
  return null;
}

// Open country (woods, scrub, heath, nature reserves): a bare path here is a dirt trail.
export function wildFeature(tags = {}) {
  if (/^(wood|scrub|heath|grassland|wetland)$/.test(tags.natural || '') || tags.landuse === 'forest' || tags.leisure === 'nature_reserve') return { kind: 'wild', shape: 'area', buffer: 20 };
  // Land a runner cannot pass through (its paths leave the network) and fenced compounds
  // (their small paths and alleys are a last resort).
  if (/^(military|railway|quarry)$/.test(tags.landuse || '') || tags.military || tags.amenity === 'prison') return { kind: 'closed', shape: 'area', buffer: 5 };
  if (tags.leisure === 'marina') return DOCK;
  if (/^(industrial|garages)$/.test(tags.landuse || '') || /^(hospital|school|college|university)$/.test(tags.amenity || '')) return { kind: 'compound', shape: 'area', buffer: 0 };
  return null;
}

// Turns Overpass JSON into { nodes: Map(id -> [lat, lon]), roads: [...], features: [...] }.
// A feature carries `rings`: arrays of [lat, lon] (all member lines for relations).
// Where a runner may have to stop: 2 = traffic light, 1 = crosswalk/stop sign, 0 = none.
export const STOP = { NONE: 0, CROSSING: 1, SIGNAL: 2 };
export function stopKind(tags = {}) {
  if (tags.crossing === 'no') return STOP.NONE;
  if (tags.highway === 'traffic_signals' || tags.crossing === 'traffic_signals') return STOP.SIGNAL;
  if (/^(pelican|toucan|puffin|pegasus)$/.test(tags.crossing_ref || '')) return STOP.SIGNAL;
  if (tags['crossing:signals'] === 'yes') return STOP.SIGNAL;
  if (tags.highway === 'crossing' || tags.highway === 'stop' || tags.crossing) return STOP.CROSSING;
  return STOP.NONE;
}

export function parseOverpass(json) {
  const nodes = new Map();
  const stops = new Map(); // node id -> STOP kind
  const roads = [];
  const features = [];
  // What a route can be named for (see placenames.js). The backup map gives each park and
  // river whole and with its own name, so nothing has to be joined or matched to a label.
  const named = { areas: [], labels: [], waters: [], points: [] };
  for (const el of json.elements || []) {
    if (el.type !== 'node') continue;
    nodes.set(el.id, [el.lat, el.lon]);
    if (el.tags) {
      const k = stopKind(el.tags);
      if (k > (stops.get(el.id) || 0)) stops.set(el.id, k);
    }
  }
  for (const el of json.elements || []) {
    if (el.type === 'way' && el.nodes && !el.geometry && el.tags?.highway) {
      const run = runnableTags(el.tags);
      if (run) roads.push({ id: el.id, nodes: el.nodes, tags: run.rough || run.bike || run.country || run.highway !== el.tags.highway ? { ...el.tags, highway: run.highway, rough: run.rough, bike: run.bike, country: run.country || 0 } : el.tags });
      continue;
    }
    if (el.type !== 'way' && el.type !== 'relation') continue;
    const cls = classifyFeature(el.tags);
    const wild = wildFeature(el.tags); // open country, closed ground, fenced compounds
    const sea = seaFeature(el.tags);
    if (!cls && !wild) continue;
    let rings = [];
    if (el.type === 'way' && el.geometry) {
      rings = [el.geometry.filter(Boolean).map((p) => [p.lat, p.lon])];
    } else if (el.members) {
      rings = el.members
        .filter((m) => m.type === 'way' && m.geometry)
        .map((m) => m.geometry.filter(Boolean).map((p) => [p.lat, p.lon]));
    }
    rings = rings.filter((r) => r.length >= 2);
    if (rings.length) {
      const name = el.tags['name:en'] || el.tags.name;
      if (name) {
        const local = el.tags.name || name;
        if (/^(park|garden|nature_reserve)$/.test(el.tags.leisure || '')) named.areas.push({ rings, name, local });
        else if (/^(river|canal|stream)$/.test(el.tags.waterway || '') && !buriedWater(el.tags)) for (const pts of rings) named.waters.push({ kind: 'river', name, local, pts });
        else if (el.tags.natural === 'water' && el.tags.leisure !== 'marina') named.waters.push({ kind: 'lake', name, local, pts: [ringMiddle(rings[0])] });
      }
      if (cls) features.push({ ...cls, rings, relation: el.type === 'relation' });
      if (wild) features.push({ ...wild, rings, relation: el.type === 'relation' });
      if (sea) features.push({ ...sea, rings, relation: el.type === 'relation' });
    }
  }
  return { nodes, stops, roads, features, named };
}

// The middle of a ring's corners: where a lake's name is put.
function ringMiddle(ring) {
  let lat = 0;
  let lon = 0;
  for (const p of ring) {
    lat += p[0];
    lon += p[1];
  }
  return [lat / ring.length, lon / ring.length];
}

// One small Overpass question, asked of the first server (our proxy, or the two main
// public ones side by side): its JSON, or an exception when none answers in time.
async function askOverpass(query, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const ctrls = [];
  const one = async (url) => {
    const ctrl = new AbortController();
    ctrls.push(ctrl);
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error('status ' + res.status);
      const json = await res.json();
      if (json.remark && /error|timed out/i.test(json.remark)) throw new Error('timed out');
      return json;
    } finally {
      clearTimeout(timer);
    }
  };
  const json = await Promise.any(ENDPOINTS.slice(0, OVERPASS_HOMES).map(one));
  ctrls.forEach((c) => c.abort());
  return json;
}

/**
 * Traffic lights and crosswalks for an area (vector tiles don't carry them), with what else
 * the tiles leave out: marina basins and the sidewalk tag of the bigger roads. One small
 * query on a box of the fixed grid. Best-effort: returns [[lat, lon, kind], ...] (with
 * .docks and .sidewalks) or null if the servers don't answer in time.
 */
export async function fetchStops(lat, lon, radius, { long = false, fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const sel = long
    ? 'node["highway"="traffic_signals"];'
    : '(node["highway"~"^(traffic_signals|crossing|stop)$"];node["crossing"];);';
  // Marina basins come along (vector tiles don't tell a harbour from a lake): the
  // quays and pontoons around them are not running routes.
  // Roads that say whether they have a sidewalk come along too (the tiles drop the tag).
  const query = `[out:json][timeout:25][bbox:${gridBboxFor(lat, lon, radius)}];(${sel}way["leisure"="marina"];relation["leisure"="marina"];way["highway"~"^(tertiary|secondary|primary|trunk|unclassified)$"]["sidewalk"];);out geom qt;`;
  try {
    const json = await askOverpass(query, { fetchImpl, timeoutMs });
    const out = [];
    const docks = [];
    const sidewalks = []; // [{ no: true|false, pts: [[lat, lon], …] }] from the sidewalk tag
    for (const el of json.elements || []) {
      const k = el.type === 'node' && el.tags ? stopKind(el.tags) : 0;
      if (k) out.push([el.lat, el.lon, k]);
      if (el.type !== 'node' && el.tags?.leisure === 'marina') {
        const rings = ringsOf(el);
        if (rings.length) docks.push({ ...DOCK, rings, relation: el.type === 'relation' });
      }
      if (el.type === 'way' && el.tags?.sidewalk && el.geometry) {
        const sw = sidewalkKind(el.tags);
        if (sw) sidewalks.push({ no: sw === 'no', pts: el.geometry.filter(Boolean).map((p) => [p.lat, p.lon]) });
      }
    }
    out.docks = docks;
    out.sidewalks = sidewalks;
    return out;
  } catch {
    return null;
  }
}

/**
 * The ways an area's map says have no street lighting (the tiles drop the lit tag), for a
 * run after dark: [{ no: true, pts: [[lat, lon], …] }], or null if the servers don't
 * answer in time. Asked only when it is dark, and apart from the lights, because in a city
 * mapped as thoroughly as Berlin it is a big answer (about 11 MB there; a fraction of a
 * megabyte in most places). The ways mapped as lit are not asked for: they change no
 * route (a way is taken to be lit unless the map says otherwise) and there are five times
 * as many of them.
 */
/**
 * The ways the map itself marks as runners' ground: the ways of running routes and fitness
 * trails (relations), and paths tagged for running. [{ pts }], or null when the servers do
 * not answer. Thin: few towns have them mapped; the app adds what runners hand in (locals.js).
 */
export async function fetchRunnerWays(lat, lon, radius, { fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const query = `[out:json][timeout:20][bbox:${gridBboxFor(lat, lon, radius)}];rel["route"~"^(running|fitness_trail)$"]->.runs;(way(r.runs);way["highway"]["sport"~"running"];);out geom qt;`;
  try {
    const json = await askOverpass(query, { fetchImpl, timeoutMs });
    const ways = [];
    for (const el of json.elements || []) if (el.type === 'way' && el.geometry) ways.push({ pts: el.geometry.filter(Boolean).map((p) => [p.lat, p.lon]) });
    return ways;
  } catch {
    return null;
  }
}

export async function fetchUnlit(lat, lon, radius, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const query = `[out:json][timeout:25][bbox:${gridBboxFor(lat, lon, radius)}];way["highway"]["lit"~"^(no|disused)$"];out geom qt;`;
  try {
    const json = await askOverpass(query, { fetchImpl, timeoutMs });
    const ways = [];
    for (const el of json.elements || []) {
      if (el.type === 'way' && el.geometry && litKind(el.tags) === 'no') ways.push({ no: true, pts: el.geometry.filter(Boolean).map((p) => [p.lat, p.lon]) });
    }
    return ways;
  } catch {
    return null;
  }
}
