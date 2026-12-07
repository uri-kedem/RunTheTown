// "Where locals run": which paths runners really use, gathered from runs that signed-in
// runners chose to add (Uri, Dec 6, 2026: built on both the map's own marks and our runners'
// runs; the map's marks are read by the app itself, osm.js).
//
// What is kept is not runs but a count per small square of ground (about twenty metres a
// side): how many added runs passed through it. A run is added without its first and last
// 300 metres (where a runner lives), with no name and no account beside it, and a square is
// shown to the app only once several runs have crossed it. Nothing here can say who ran
// where, or when.
//
// Routes:
//   POST /account/locals   {pts: [[lat, lon], ...]}     a run to add (signed in; through accounts.js)
//   GET  /locals?lat=&lon=&r=                           the squares around a place that enough runs crossed

/** Squares to a degree: 1/5000 of a degree is about 22 m north to south. */
export const LOCALS_PER_DEGREE = 5000;
/** A square is shown once this many added runs crossed it. */
export const LOCALS_MIN_RUNS = 5;
const TRIM_M = 300; // left off both ends of every run
const MIN_RUN_M = 1500; // a shorter run is not added: too little is left once its ends are off
const MAX_POINTS = 6000;
const MAX_SQUARES = 2500; // of one run (some 50 km)
const RUNS_A_DAY = 12; // per account

const R = 6371000;
const metres = (a, b) => {
  const x = ((b[1] - a[1]) * Math.PI) / 180 * Math.cos(((a[0] + b[0]) * Math.PI) / 360);
  const y = ((b[0] - a[0]) * Math.PI) / 180;
  return Math.hypot(x, y) * R;
};
const good = (p) => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) && Math.abs(+p[0]) <= 90 && Math.abs(+p[1]) <= 180;

/** The squares a run crosses, without its first and last 300 m: ['lat5:lon5', ...]. Empty for a run too short to add. */
export function runSquares(pts) {
  const line = (Array.isArray(pts) ? pts.slice(0, MAX_POINTS) : []).filter(good).map((p) => [+p[0], +p[1]]);
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + metres(line[i - 1], line[i]));
  const total = along[along.length - 1] || 0;
  if (total < MIN_RUN_M) return [];
  const squares = new Set();
  const add = (lat, lon) => squares.add(`${Math.round(lat * LOCALS_PER_DEGREE)}:${Math.round(lon * LOCALS_PER_DEGREE)}`);
  for (let i = 1; i < line.length && squares.size < MAX_SQUARES; i++) {
    const gap = along[i] - along[i - 1];
    if (gap > 120) continue; // a jump of the GPS, or a pause carried elsewhere: no line is drawn across it
    const steps = Math.max(1, Math.ceil(gap / 10));
    for (let k = 0; k <= steps; k++) {
      const d = along[i - 1] + (gap * k) / steps;
      if (d < TRIM_M || d > total - TRIM_M) continue;
      add(line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * k) / steps, line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * k) / steps);
    }
  }
  return [...squares];
}

/** Adds a run of a signed-in runner. Answers [body, status]. The account is used for the daily limit alone. */
export async function addLocalRun(env, user, body, now) {
  const key = `locals:${user.id}`;
  const row = await env.DB.prepare('SELECT start, n FROM limits WHERE key = ?').bind(key).first();
  if (row && now - row.start <= 86400000 && row.n >= RUNS_A_DAY) return [{ error: 'too many' }, 429];
  if (!row || now - row.start > 86400000) await env.DB.prepare('INSERT INTO limits (key, start, n) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET start = excluded.start, n = 1').bind(key, now).run();
  else await env.DB.prepare('UPDATE limits SET n = n + 1 WHERE key = ?').bind(key).run();
  const squares = runSquares(body?.pts);
  // Twenty squares to a statement (four values each: a query takes a hundred at most).
  const statements = [];
  for (let i = 0; i < squares.length; i += 20) {
    const chunk = squares.slice(i, i + 20);
    const values = [];
    for (const s of chunk) { const [lat5, lon5] = s.split(':').map(Number); values.push(s, lat5, lon5, now); }
    statements.push(env.DB.prepare(`INSERT INTO heat (cell, lat5, lon5, n, updated) VALUES ${chunk.map(() => '(?, ?, ?, 1, ?)').join(', ')} ON CONFLICT (cell) DO UPDATE SET n = n + 1, updated = excluded.updated`).bind(...values));
  }
  for (let i = 0; i < statements.length; i += 40) await env.DB.batch(statements.slice(i, i + 40));
  return [{ ok: true, squares: squares.length }, 200];
}

/** The squares around a place that enough runs crossed: {per, cells: [[lat5, lon5], ...]}. Answers [body, status]. */
export async function localSquares(env, url) {
  if (!env.DB) return [{ per: LOCALS_PER_DEGREE, cells: [] }, 200];
  const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
  const r = Math.min(12000, Math.max(500, Number(url.searchParams.get('r')) || 3000));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return [{ error: 'no place' }, 400];
  const dLat = (r / 111320) * LOCALS_PER_DEGREE;
  const dLon = dLat / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  const { results = [] } = await env.DB.prepare('SELECT lat5, lon5 FROM heat WHERE lat5 BETWEEN ? AND ? AND lon5 BETWEEN ? AND ? AND n >= ? LIMIT 20000')
    .bind(Math.floor(lat * LOCALS_PER_DEGREE - dLat), Math.ceil(lat * LOCALS_PER_DEGREE + dLat), Math.floor(lon * LOCALS_PER_DEGREE - dLon), Math.ceil(lon * LOCALS_PER_DEGREE + dLon), LOCALS_MIN_RUNS).all();
  return [{ per: LOCALS_PER_DEGREE, cells: results.map((c) => [c.lat5, c.lon5]) }, 200];
}
