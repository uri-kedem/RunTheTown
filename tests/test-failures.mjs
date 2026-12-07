// "No route here" (server/failures.js): the anonymous note a runner may send when planning
// fails, and "log out everywhere" (server/accounts.js). Driven in Node over a real SQLite
// database, as the account tests are.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../server/worker.js';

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
let clock = Date.parse('2026-12-07T09:00:00Z');
const outbox = [];
const DB = d1();
const env = { DB, now: () => clock, ALLOWED_ORIGINS: 'https://runthetown.app,capacitor://localhost', sendMail: async (to, mail) => { outbox.push({ to, ...mail }); } };
const call = async (method, path, { body, token, origin = 'https://runthetown.app', ip = '203.0.113.40' } = {}) => {
  const headers = { 'CF-Connecting-IP': ip };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(`https://proxy.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, data };
};
const notes = () => DB.raw.prepare('SELECT * FROM failures ORDER BY rowid').all();

// The note.
{
  const NOTE = { lat: 32.0853219, lon: 34.7817654, km: 21.097, mode: 'run', shape: 'loop', prefs: 'water,quiet', reason: 'No route found within reach', build: '0f90b812', lang: 'he', name: 'Dana', email: 'dana@example.org', note: 'my house is here' };
  const sent = await call('POST', '/failure', { body: NOTE });
  const row = notes()[0];
  check(sent.status === 200 && notes().length === 1, 'a note that planning failed is taken');
  check(row.lat === 32.085 && row.lon === 34.782 && row.km === 21.1 && row.mode === 'run' && row.prefs === 'water,quiet' && row.reason === 'no route found within reach' && row.build === '0f90b812', 'it holds the place to a hundred metres, what was asked for and what the planner said');
  check(!JSON.stringify(row).includes('Dana') && !JSON.stringify(row).includes('example.org') && !JSON.stringify(row).includes('house') && !JSON.stringify(row).includes('203.0.113'), 'and nothing else that was sent with it: no name, no address, no words of the runner, no address of the phone');
  check(Object.keys(row).sort().join() === 'at,build,km,lang,lat,lon,mode,prefs,reason,shape', 'the table has no column a person could be kept in');
  check((await call('POST', '/failure', { body: { lat: 'x', lon: 3 } })).status === 400 && (await call('POST', '/failure', { body: NOTE, origin: 'https://example.com' })).status === 403, 'a note with no place, or from another website, is refused');
  await call('POST', '/failure', { body: { ...NOTE, reason: '<script>alert(1)</script> DROP TABLE', mode: 'tour"; --' } });
  check(notes()[1].reason === 'scriptalert1script drop table' && notes()[1].mode === 'tour --', 'what the planner said is kept as plain small letters');
  let last;
  for (let i = 0; i < 22; i++) last = await call('POST', '/failure', { body: NOTE, ip: '203.0.113.41' });
  check(last.status === 429 && notes().length === 22, 'one phone cannot flood the table: twenty notes an hour');
  clock += 3601000;
  check((await call('POST', '/failure', { body: NOTE, ip: '203.0.113.41' })).status === 200, 'an hour later its notes are taken again');
}

// Log out everywhere.
{
  const signIn = async (device) => {
    clock += 61000;
    await call('POST', '/account/email/start', { body: { email: 'ruth@example.org' } });
    return (await call('POST', '/account/email/verify', { body: { email: 'ruth@example.org', code: outbox.at(-1).text.match(/\b(\d{6})\b/)[1], device } })).data;
  };
  const phone = await signIn('iPhone');
  const laptop = await signIn('laptop');
  await call('PUT', '/account/profile', { token: phone.token, body: { profile: { name: 'Ruth' }, updated: clock } });
  const shared = await call('POST', '/account/live', { token: laptop.token, body: { name: 'Ruth', route: [[32.08, 34.77], [32.081, 34.771]] } });
  const out = await call('POST', '/account/signout/all', { token: phone.token });
  check(out.status === 200 && (await call('GET', '/account', { token: phone.token })).status === 401 && (await call('GET', '/account', { token: laptop.token })).status === 401, 'log out everywhere: no device of the account is signed in any more, this one included');
  check((await call('GET', `/live/${shared.data.id}`)).status === 404, 'a run being shared from one of them stops being shown');
  const back = await signIn('iPhone');
  check((await call('GET', '/account', { token: back.token })).data.profile?.name === 'Ruth', 'the account itself is untouched: logging in again finds the profile');
  check((await call('POST', '/account/signout/all', {})).status === 401, 'and it needs a signed-in device to ask');
}

console.log(failures ? `\n${failures} test(s) FAILED` : '\nAll failure-note and log-out tests passed');
process.exit(failures ? 1 : 0);
