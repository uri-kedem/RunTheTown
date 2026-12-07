// A run shared live (server/live.js behind server/worker.js, and the app's side of it in
// js/live.js), driven in Node: a real SQLite database stands in for Cloudflare's D1, as in
// the account tests, and the server's clock is moved by hand.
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
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response(JSON.stringify({ features: [{ properties: { name: 'x' } }] }));

let clock = Date.parse('2026-12-07T06:00:00Z');
const outbox = [];
const DB = d1();
const env = { DB, now: () => clock, ALLOWED_ORIGINS: 'https://runthetown.app,capacitor://localhost', sendMail: async (to, mail) => { outbox.push({ to, ...mail }); } };
const call = async (method, path, { body, token, origin = 'https://runthetown.app' } = {}) => {
  const headers = { 'CF-Connecting-IP': '203.0.113.9' };
  if (origin) headers.Origin = origin;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(`https://proxy.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  return { status: res.status, data, headers: res.headers };
};
const minutes = (n) => { clock += n * 60000; };
async function signIn(email) {
  await call('POST', '/account/email/start', { body: { email } });
  const code = outbox.at(-1).text.match(/\b(\d{6})\b/)[1];
  return (await call('POST', '/account/email/verify', { body: { email, code, device: 'iPhone' } })).data;
}
const rows = () => DB.raw.prepare('SELECT COUNT(*) AS n FROM live').get().n;

const ROUTE = [[32.08, 34.77], [32.081, 34.771], [32.082, 34.772], [32.08, 34.77]];
const dana = await signIn('dana@example.org');
const ruth = await signIn('ruth@example.org');

// Who may share.
{
  const guest = await call('POST', '/account/live', { body: { name: 'Guest', route: ROUTE } });
  check(guest.status === 401 && rows() === 0, 'a guest cannot share a run: only a signed-in runner');
  const other = await call('GET', '/live/abcdefghijklmnopqrstuvwx', { origin: 'https://example.com' });
  check(other.status === 403, 'another website cannot read a shared run through us');
}

// Sharing, reporting, and what the link shows.
let id;
{
  const made = await call('POST', '/account/live', { token: dana.token, body: { name: 'Dana Kay <b>', route: ROUTE, plannedKm: 5 } });
  id = made.data?.id;
  check(made.status === 200 && /^[A-Za-z0-9_-]{24}$/.test(id), 'a signed-in runner gets a link id: long and random');
  let seen = await call('GET', `/live/${id}`, { origin: 'https://runthetown.app' });
  check(seen.status === 200 && seen.data.name === 'Dana' && seen.data.state === 'running' && seen.data.at === null && seen.data.route.length === 4 && seen.data.plannedKm === 5 && seen.data.trail.length === 0, 'the link shows the first name and the planned route before the first position');
  check(seen.headers.get('Cache-Control') === 'no-store' && !JSON.stringify(seen.data).includes('example.org') && !('user_id' in seen.data), 'what the link shows is never kept on the way, and says nothing of the account');

  minutes(1);
  const put = await call('PUT', `/account/live/${id}`, { token: dana.token, body: { lat: 32.0812345678, lon: 34.7712345678, km: 0.21, secs: 62, state: 'running', pts: [[32.0805, 34.7705], [32.0812345678, 34.7712345678], ['x', 3], [95, 10]] } });
  seen = await call('GET', `/live/${id}`);
  check(put.status === 200 && seen.data.at[0] === 32.08123 && seen.data.at[1] === 34.77123 && seen.data.km === 0.21 && seen.data.secs === 62, 'a report moves the runner on the link, to the metre');
  check(seen.data.trail.length === 2 && seen.data.updated === clock && seen.data.now === clock, 'the line run grows by the good points of the report, and the page is told the server\'s time');

  const stranger = await call('PUT', `/account/live/${id}`, { token: ruth.token, body: { lat: 1, lon: 1 } });
  const strangerStop = await call('DELETE', `/account/live/${id}`, { token: ruth.token });
  seen = await call('GET', `/live/${id}`);
  check(stranger.status === 404 && strangerStop.status === 200 && seen.status === 200 && seen.data.at[0] === 32.08123, 'another runner can neither move nor stop a run that is not theirs');
  const noKey = await call('PUT', `/account/live/${id}`, { body: { lat: 1, lon: 1 } });
  check(noKey.status === 401, 'nor can anyone holding only the link');

  const paused = await call('PUT', `/account/live/${id}`, { token: dana.token, body: { lat: 32.0815, lon: 34.7715, km: 0.3, secs: 90, state: 'paused' } });
  seen = await call('GET', `/live/${id}`);
  check(paused.status === 200 && seen.data.state === 'paused', 'a pause is shown as a pause');

  // A long run: the line kept stays bounded.
  for (let i = 0; i < 40; i++) await call('PUT', `/account/live/${id}`, { token: dana.token, body: { lat: 32.08 + i * 1e-4, lon: 34.77, km: 0.3 + i * 0.1, secs: 100 + i * 30, state: 'running', pts: Array.from({ length: 60 }, (_, k) => [32.08 + (i * 60 + k) * 1e-5, 34.77]) } });
  seen = await call('GET', `/live/${id}`);
  check(seen.data.trail.length <= 1500 && seen.data.trail.length > 700 && Math.abs(seen.data.trail.at(-1)[0] - (32.08 + 2399e-5)) < 1e-6, `a long run keeps a thinned line (${seen.data.trail.length} points) that still ends where the runner is`);
}

// The end of the run: shown as finished for two hours, then erased.
{
  minutes(30);
  const end = await call('PUT', `/account/live/${id}`, { token: dana.token, body: { lat: 32.0801, lon: 34.7701, km: 5.02, secs: 1850, state: 'finished' } });
  let seen = await call('GET', `/live/${id}`);
  check(end.status === 200 && seen.data.state === 'finished' && seen.data.ended === clock && seen.data.km === 5.02, 'the run ends: the link says finished, with the distance and where');
  const late = await call('PUT', `/account/live/${id}`, { token: dana.token, body: { lat: 40, lon: 10, state: 'running' } });
  seen = await call('GET', `/live/${id}`);
  check(late.status === 404 && seen.data.at[0] === 32.0801, 'after the end nothing more is taken: where the runner goes next is not shown');
  minutes(119);
  check((await call('GET', `/live/${id}`)).status === 200, 'one hour and fifty-nine minutes later the link still shows the finished run');
  minutes(2);
  check((await call('GET', `/live/${id}`)).status === 404 && rows() === 1, 'two hours after the end the link shows nothing any more');
  await worker.scheduled({ scheduledTime: clock }, env, { waitUntil: () => {} });
  await new Promise((r) => setTimeout(r, 20));
  check(rows() === 0, 'and the proxy\'s next round erases the run from the database');
}

// Stopping, a second share, silence, and a deleted account.
{
  const one = (await call('POST', '/account/live', { token: dana.token, body: { name: 'Dana', route: ROUTE } })).data.id;
  const two = (await call('POST', '/account/live', { token: dana.token, body: { name: 'Dana', route: ROUTE } })).data.id;
  check(one !== two && (await call('GET', `/live/${one}`)).status === 404 && (await call('GET', `/live/${two}`)).status === 200 && rows() === 1, 'a new share takes the place of the runner\'s last one: the older link stops');
  const stop = await call('DELETE', `/account/live/${two}`, { token: dana.token });
  check(stop.status === 200 && (await call('GET', `/live/${two}`)).status === 404 && rows() === 0, 'the runner stops sharing: erased at once');

  const silent = (await call('POST', '/account/live', { token: dana.token, body: { name: 'Dana', route: ROUTE } })).data.id;
  await call('PUT', `/account/live/${silent}`, { token: dana.token, body: { lat: 32.08, lon: 34.77, km: 1, secs: 300 } });
  minutes(359);
  check((await call('GET', `/live/${silent}`)).status === 200, 'a run that fell silent (a phone gone flat) stays on its link for a while, with when it was last heard');
  minutes(2);
  await worker.scheduled({ scheduledTime: clock }, env, { waitUntil: () => {} });
  await new Promise((r) => setTimeout(r, 20));
  check((await call('GET', `/live/${silent}`)).status === 404 && rows() === 0, 'after six hours of silence it is erased');

  const hers = (await call('POST', '/account/live', { token: ruth.token, body: { name: 'Ruth', route: ROUTE } })).data.id;
  await call('DELETE', '/account', { token: ruth.token });
  check((await call('GET', `/live/${hers}`)).status === 404 && rows() === 0, 'deleting the account erases its shared run');
  check((await call('GET', '/live/short')).status === 404 && (await call('GET', '/live/' + 'x'.repeat(24))).status === 404, 'a link that never was answers like one that was erased');
}

// The app's side (js/liveshare.js), talking to the same server.
{
  const { LiveShare, sharedRun, sharedRunStatus, shareLink, shareIdIn, SHARE_SITE } = await import('../js/liveshare.js');
  const { Account } = await import('../js/account.js');
  const kept = new Map();
  const storage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  let online = true;
  const sent = [];
  const toServer = async (url, init = {}) => {
    if (!online) throw new TypeError('offline');
    sent.push(`${init.method || 'GET'} ${new URL(url).pathname}`);
    return worker.fetch(new Request(url, { ...init, headers: { ...(init.headers || {}), Origin: 'capacitor://localhost', 'CF-Connecting-IP': '203.0.113.20' } }), env);
  };
  const account = new Account({ server: 'https://proxy.test', storage, fetch: toServer, runs: { all: async () => [] }, now: () => clock });
  const view = (id) => sharedRun(id, { fetchImpl: toServer, server: 'https://proxy.test' });

  const guestShare = new LiveShare({ account, now: () => clock });
  const refused = await guestShare.start({ name: 'Guest', route: ROUTE }).then(() => 'opened', (e) => e.status);
  check(refused === 401 && !guestShare.active, 'the app of a guest cannot open a share');

  account.arrive(await signIn('noa@example.org'));
  const overs = [];
  const quiets = [];
  const share = new LiveShare({ account, now: () => clock, onOver: (why) => overs.push(why), onQuiet: (q) => quiets.push(q) });
  const link = await share.start({ name: 'Noa Levi', route: ROUTE, plannedKm: 5 });
  const id = shareIdIn(new URL(link).search);
  check(share.active && link === shareLink(share.id) && link.startsWith(`${SHARE_SITE}?live=`) && id === share.id, 'a signed-in runner opens a share and gets the link to send');
  check(shareIdIn('?live=short') === '' && shareIdIn('?to=1') === '' && shareIdIn(`?live=${id}&x=1`) === id, 'the page knows a share link from any other address');
  let run = await view(id);
  check(run.name === 'Noa' && sharedRunStatus(run).state === 'waiting', 'before the first position the link says the run is about to begin');

  // Positions every second; a report every fifteen.
  sent.length = 0;
  for (let s = 1; s <= 31; s++) { clock += 1000; await share.note({ lat: 32.08 + s * 3e-5, lon: 34.77, km: s * 0.0033, secs: s, state: 'running' }); }
  const reports = sent.filter((x) => x.startsWith('PUT')).length;
  run = await view(id);
  check(reports === 3, `positions come every second and are reported about every fifteen (${reports} reports in 31 seconds)`);
  check(run.at && Math.abs(run.at[0] - (32.08 + 31 * 3e-5)) < 2e-5 && run.trail.length >= 9 && run.trail.length <= 12 && sharedRunStatus(run).state === 'running', `the link follows the runner, the line drawn from points some eight metres apart (${run.trail.length})`);

  // A pause is reported at once, and so is going on.
  sent.length = 0;
  clock += 1000; await share.note({ lat: 32.081, lon: 34.77, km: 0.11, secs: 32, state: 'paused' });
  check(sent.length === 1 && sharedRunStatus(await view(id)).state === 'paused', 'a pause is reported at once');
  clock += 1000; await share.note({ lat: 32.081, lon: 34.77, km: 0.11, secs: 32, state: 'running' });
  check(sent.length === 3 && sharedRunStatus(await view(id)).state === 'running', 'and so is going on');

  // No connection: nothing is lost, and the link says the runner has not been heard from.
  online = false;
  for (let s = 1; s <= 120; s++) { clock += 1000; await share.note({ lat: 32.081 + s * 3e-5, lon: 34.77, km: 0.11 + s * 0.0033, secs: 32 + s, state: 'running' }); }
  check(share.quiet && quiets.join() === 'true', 'the runner\'s own phone is told, once, that its reports are not getting through (the button then says "no signal")');
  online = true;
  run = await view(id);
  const quiet = sharedRunStatus(run);
  check(share.active && quiet.state === 'silent' && quiet.agoSecs >= 119 && quiet.agoSecs <= 122, `two minutes with no connection: the link says last heard from two minutes ago (${quiet.agoSecs} s)`);
  for (let s = 121; s <= 126; s++) { clock += 1000; await share.note({ lat: 32.081 + s * 3e-5, lon: 34.77, km: 0.11 + s * 0.0033, secs: 32 + s, state: 'running' }); }
  run = await view(id);
  check(sharedRunStatus(run).state === 'running' && run.trail.length >= 45 && Math.abs(run.trail.at(-1)[0] - (32.081 + 126 * 3e-5)) < 2e-4, `back in reach, within seconds, the stretch run meanwhile is drawn too (${run.trail.length} points)`);

  check(!share.quiet && quiets.join() === 'true,false', 'and that they are getting through again');

  // The end.
  const ended = await share.finish({ lat: 32.0801, lon: 34.7701, km: 5.01, secs: 1800 }, { pause: async () => {} });
  run = await view(id);
  check(ended === true && !share.active && run.state === 'finished' && run.km === 5.01 && sharedRunStatus(run).state === 'finished', 'ending the run tells the link it is finished');
  sent.length = 0;
  clock += 20000;
  const after = share.note({ lat: 40, lon: 10, km: 6, secs: 2000, state: 'running' });
  check(after === null && sent.length === 0, 'after the end the app reports nothing more');

  // Ending with no connection: tried a few times, then given up without an error.
  const second = new LiveShare({ account, now: () => clock });
  await second.start({ name: 'Noa', route: ROUTE });
  online = false;
  const gaveUp = await second.finish({ lat: 32.08, lon: 34.77, km: 1, secs: 300 }, { tries: 3, pause: async () => {} });
  online = true;
  check(gaveUp === false && !second.active, 'a run ended with no connection: the app tries, gives up quietly, and the server erases the silent share by itself');

  // Stopped by the runner, and a share the server no longer has.
  const third = new LiveShare({ account, now: () => clock, onOver: (why) => overs.push(why) });
  await third.start({ name: 'Noa', route: ROUTE });
  const thirdId = third.id;
  await third.stop();
  const stopped = await view(thirdId).then(() => 'shown', (e) => e.status);
  check(stopped === 404 && !third.active, 'the runner stops sharing: the link shows nothing at once');
  const fourth = new LiveShare({ account, now: () => clock, onOver: (why) => overs.push(why) });
  await fourth.start({ name: 'Noa', route: ROUTE });
  const fifth = new LiveShare({ account, now: () => clock });
  await fifth.start({ name: 'Noa', route: ROUTE }); // a newer share, from the same account
  clock += 20000;
  await fourth.note({ lat: 32.08, lon: 34.77, km: 0.1, secs: 30, state: 'running' });
  check(!fourth.active && overs.at(-1) === 'gone', 'a share replaced by a newer one is told so, and stops reporting');
  await fifth.stop();
  online = false;
  const unreachable = await view(id).then(() => 'shown', (e) => e.status);
  online = true;
  check(unreachable === 0, 'a link opened with no connection says so, apart from a link that is over');
}

globalThis.fetch = realFetch;
console.log(failures ? `\n${failures} live-sharing test(s) FAILED` : '\nAll live-sharing tests passed');
process.exit(failures ? 1 : 0);
