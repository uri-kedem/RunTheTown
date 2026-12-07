// "Where locals run" (server/locals.js, js/locals.js, and the line on a route card): a count
// per square of ground of the runs that signed-in runners chose to add, never the runs.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../server/worker.js';
import { runSquares, LOCALS_PER_DEGREE, LOCALS_MIN_RUNS } from '../server/locals.js';
import { localsTrack, fetchLocalSquares, addRunToLocals } from '../js/locals.js';
import { wayMarks, markAlong } from '../js/osm.js';
import { makeProjection } from '../js/geo.js';

let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let args = [];
    const st = {
      bind: (...a) => { args = a; return st; },
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => { db.prepare(sql).run(...args); return { success: true }; },
    };
    return st;
  };
  return { raw: db, prepare, batch: async (list) => { for (const s of list) await s.run(); } };
}
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
let clock = Date.parse('2026-12-07T10:00:00Z');
const outbox = [];
const DB = d1();
const env = { DB, now: () => clock, ALLOWED_ORIGINS: 'https://runthetown.app,capacitor://localhost', sendMail: async (to, mail) => { outbox.push({ to, ...mail }); } };
const toServer = (url, init = {}) => worker.fetch(new Request(url, { ...init, headers: { ...(init.headers || {}), Origin: 'https://runthetown.app', 'CF-Connecting-IP': '203.0.113.60' } }), env);
const call = async (method, path, { body, token } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await toServer(`https://proxy.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, data, headers: res.headers };
};
async function signIn(email) {
  clock += 61000;
  await call('POST', '/account/email/start', { body: { email } });
  return (await call('POST', '/account/email/verify', { body: { email, code: outbox.at(-1).text.match(/\b(\d{6})\b/)[1], device: 'iPhone' } })).data;
}
// A run of 3 km due north along one street, a fix every 5 m.
const street = (lon, n = 600) => Array.from({ length: n + 1 }, (_, i) => [32.08 + i * 4.5e-5, lon]);
const RUN = street(34.77);
const heat = () => DB.raw.prepare('SELECT * FROM heat').all();

// What a run becomes.
{
  const squares = runSquares(RUN);
  const lats = squares.map((s) => Number(s.split(':')[0]) / LOCALS_PER_DEGREE);
  check(squares.length > 100 && squares.length < 160, `a 3 km run is the squares it crosses, some twenty metres each (${squares.length})`);
  check(Math.min(...lats) > 32.08 + 0.0025 && Math.max(...lats) < 32.107 - 0.0025, 'without its first and last 300 metres: where the runner lives is not in it');
  check(runSquares(street(34.77, 200)).length === 0, 'a run too short to leave anything once its ends are off adds nothing');
  const jump = [...street(34.77, 300), ...street(34.80, 300)];
  check(!runSquares(jump).some((s) => { const lon = Number(s.split(':')[1]) / LOCALS_PER_DEGREE; return lon > 34.772 && lon < 34.798; }), 'a jump of the GPS draws no line across the town');
  check(runSquares(null).length === 0 && runSquares([['x', 1], [200, 5]]).length === 0, 'rubbish adds nothing');
}

// Who may add, and when the ground shows.
{
  const guest = await call('POST', '/account/locals', { body: { pts: RUN } });
  check(guest.status === 401 && heat().length === 0, 'a guest adds nothing: only a logged-in runner can');
  const dana = await signIn('dana@example.org');
  const first = await call('POST', '/account/locals', { token: dana.token, body: { pts: RUN } });
  check(first.status === 200 && first.data.squares > 100 && heat().length === first.data.squares, 'a logged-in runner\'s run is counted, square by square');
  check(Object.keys(heat()[0]).sort().join() === 'cell,lat5,lon5,n,updated' && !JSON.stringify(heat()).includes(dana.account.id), 'the table holds a count per square, and nothing of who ran');
  let seen = await call('GET', '/locals?lat=32.09&lon=34.77&r=3000');
  check(seen.status === 200 && seen.data.cells.length === 0, 'one run shows nothing: a square is shown only once several runs crossed it');
  for (let i = 1; i < LOCALS_MIN_RUNS; i++) await call('POST', '/account/locals', { token: dana.token, body: { pts: RUN } });
  await call('POST', '/account/locals', { token: dana.token, body: { pts: street(34.79) } }); // another street, once
  seen = await call('GET', '/locals?lat=32.09&lon=34.77&r=3000');
  check(seen.data.cells.length === first.data.squares && seen.data.cells.every(([, lon5]) => lon5 === Math.round(34.77 * LOCALS_PER_DEGREE)), `after ${LOCALS_MIN_RUNS} runs the street shows, and the street run once does not`);
  check(/max-age=21600/.test(seen.headers.get('Cache-Control')) && (await call('GET', '/locals?lat=40&lon=10&r=3000')).data.cells.length === 0, 'the answer is the same for everyone (kept some hours on the way), and a far place has none');
  let last;
  for (let i = 0; i < 12; i++) last = await call('POST', '/account/locals', { token: dana.token, body: { pts: RUN } });
  check(last.status === 429, 'one account cannot add run after run in a day');
}

// The app's side.
{
  const { Account } = await import('../js/account.js');
  const kept = new Map();
  const storage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  const account = new Account({ server: 'https://proxy.test', storage, fetch: toServer, runs: { all: async () => [] }, now: () => clock });
  const track = RUN.map((p, i) => [p[0], p[1], i]);
  const thin = localsTrack(track);
  check(thin.length > 200 && thin.length < 260 && thin[0].length === 2, `a track is handed in as a point every dozen metres, without its times (${thin.length} of ${track.length})`);
  check((await addRunToLocals(account, track)) === false, 'the app of a guest hands nothing in');
  account.arrive(await signIn('noa@example.org'));
  const before = heat().reduce((a, r) => a + r.n, 0);
  check((await addRunToLocals(account, track)) === true && heat().reduce((a, r) => a + r.n, 0) > before, 'a logged-in runner\'s saved run is handed in');
  check((await addRunToLocals(account, track.slice(0, 10))) === false, 'a few steps are not a run');
  const squares = await fetchLocalSquares(32.09, 34.77, 3000, { fetchImpl: toServer, server: 'https://proxy.test' });
  check(squares.length > 100 && Math.abs(squares[0][1] - 34.77) < 1e-4, 'the app reads the ground runners use around a start');
  check((await fetchLocalSquares(32.09, 34.77, 3000, { fetchImpl: async () => { throw new Error('offline'); }, server: 'https://proxy.test' })).length === 0, 'with no connection there is simply none');
  // Laid on the map as marks: a street along the squares is "locals run", a parallel one 60 m away is not.
  const proj = makeProjection(32.09, 34.77);
  const marks = wayMarks(squares.map((p) => ({ pts: [p] })), proj);
  const along = (lon) => { const [x0, y0] = proj.toXY(32.088, lon), [x1, y1] = proj.toXY(32.092, lon); return markAlong(marks, x0, y0, x1, y1); };
  check(along(34.77) === 'yes' && along(34.77065) !== 'yes', 'a street that runs along those squares counts, one a block away does not');
}

// The route card: the line appears when a fair share of the route is on that ground, and
// the routes themselves are the same with or without it (it is shown, not planned by).
{
  const { RouteEngine } = await import('../js/engine.js');
  const { ElevationGrid } = await import('../js/elevation.js');
  const { syntheticOverpass, hillElevation, CENTER } = await import('./synthetic-city.mjs');
  const { makeMockMapBackend } = await import('./mock-vectortiles.mjs');
  const fakeElev = async (proj, radius) => {
    const n = 30, step = (2 * radius) / (n - 1), v = new Float32Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) v[r * n + c] = hillElevation(c * step - radius, r * step - radius);
    return new ElevationGrid(proj, radius, n, v);
  };
  const plan = async (mark) => {
    const engine = new RouteEngine({ fetchImpl: makeMockMapBackend(syntheticOverpass()), fetchElevationImpl: fakeElev, useCache: false, scanPauseMs: 0 });
    if (mark) { const load = engine.loadArea.bind(engine); engine.loadArea = async (...a) => { const area = await load(...a); area.graph.locals.fill(1); return area; }; }
    return engine.plan({ lat: CENTER[0], lon: CENTER[1], distanceKm: 5, prefs: { green: true, water: true, quiet: true }, terrain: 'any' });
  };
  const line = (r) => r.highlights.find((h) => /local runners/.test(h));
  const plain = await plan(false);
  const marked = await plan(true);
  check(plain.length > 0 && plain.every((r) => !line(r) && r.stats.localsFrac === 0), 'where nothing is known of local runners, a route card says nothing of them');
  check(marked.every((r) => line(r) === '100% on paths local runners use' && r.stats.localsFrac === 1), 'a route on ground runners use says so on its card');
  check(JSON.stringify(marked.map((r) => [r.name, Math.round(r.distance)])) === JSON.stringify(plain.map((r) => [r.name, Math.round(r.distance)])), 'the routes offered, and their order, are the same either way: it is shown, not planned by');
}

console.log(failures ? `\n${failures} test(s) FAILED` : '\nAll where-locals-run tests passed');
process.exit(failures ? 1 : 0);
