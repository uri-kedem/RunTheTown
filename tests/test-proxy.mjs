// The proxy (server/worker.js) driven in Node: a stand-in for Cloudflare's edge cache and
// for the public servers behind it, so every route is asked the way the app asks it.
import worker from '../server/worker.js';
import { PROXY, searchUrl, nominatimUrl, overpassEndpoints, OVERPASS_HOMES, PUBLIC_OVERPASS } from '../js/services.js';

let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };

// Cloudflare's cache: answers kept by address.
const kept = new Map();
globalThis.caches = { default: { match: async (req) => kept.get(req.url)?.clone(), put: async (req, res) => { kept.set(req.url, res); } } };

// The servers behind the proxy. `upstream(url, init)` answers; every call is noted.
const realFetch = globalThis.fetch;
let upstream = async () => new Response('{}');
const asked = [];
globalThis.fetch = async (url, init = {}) => { asked.push({ url: String(url), init }); return upstream(String(url), init); };

const env = { CONTACT_EMAIL: 'runs@example.org', ALLOWED_ORIGINS: 'https://uri-kedem.github.io,capacitor://localhost,http://localhost:8080' };
const call = (path, init = {}) => worker.fetch(new Request(`https://proxy.test${path}`, init), env);
const okJson = (v) => new Response(JSON.stringify(v), { status: 200 });
const fromHost = (a) => new URL(a.url).host;

// The app's addresses.
{
  check(/^https:\/\/[a-z0-9.-]+\.workers\.dev$/.test(PROXY), 'the app is pointed at the proxy');
  check(searchUrl('?q=x') === `${PROXY}/search?q=x` && nominatimUrl('/reverse?lat=1') === `${PROXY}/nominatim/reverse?lat=1`, 'search and place lookups go through it');
  const list = overpassEndpoints();
  check(list[0] === `${PROXY}/overpass` && PUBLIC_OVERPASS.every((u) => list.includes(u)) && OVERPASS_HOMES === 1, 'street data asks the proxy first and keeps the public servers behind it');
}

// One question asked two ways (the search box asks our proxy, and the search service itself
// when the proxy is slow or fails): the first good answer wins.
{
  const { firstAnswer, directSearchUrl, directNominatimUrl } = await import('../js/services.js');
  const after = (ms, v, fail = false) => () => new Promise((res, rej) => setTimeout(() => (fail ? rej(new Error(v)) : res(v)), ms));
  check(directSearchUrl('?q=x&lat=32.08') === 'https://photon.komoot.io/api/?q=x&lat=32.08' && directNominatimUrl('/search?q=x') === 'https://nominatim.openstreetmap.org/search?q=x', 'the second way is the public service itself, asked the same question');
  let second = 0;
  const quick = await firstAnswer(after(10, 'proxy'), () => { second++; return 'direct'; }, 60);
  check(quick.value === 'proxy' && quick.by === 'first' && second === 0, 'a proxy that answers in time is the only one asked');
  const t1 = Date.now();
  const slow = await firstAnswer(after(400, 'proxy'), after(10, 'direct'), 40);
  check(slow.value === 'direct' && slow.by === 'second' && Date.now() - t1 < 200, 'a proxy that is slow: the service itself is asked too, and its answer is taken');
  const t2 = Date.now();
  const refused = await firstAnswer(after(5, '403', true), after(10, 'direct'), 5000);
  check(refused.value === 'direct' && Date.now() - t2 < 300, 'a proxy that refuses: the service itself is asked at once, not after the wait');
  const late = await firstAnswer(after(60, 'proxy'), after(10, 'gone', true), 20);
  check(late.value === 'proxy' && late.by === 'first', 'the second way failing does not lose the first way\'s answer');
  const both = await firstAnswer(after(5, 'proxy down', true), after(5, 'service down', true), 50).then(() => null, (e) => e.message);
  check(both === 'proxy down', 'both failed: that is said, with what the first way said');
  const alone = await firstAnswer(after(5, 'only way', true), null, 10).then(() => null, (e) => e.message);
  check(alone === 'only way' && (await firstAnswer(after(5, 'fine'), null, 10)).value === 'fine', 'with no second way the first stands alone');
}

// Search: only the app's parameters reach Photon, and the same question is asked once.
{
  upstream = async () => okJson({ features: [{ properties: { name: 'Tel Aviv' } }] });
  const a = await call('/search?q=tel%20aviv&limit=12&lang=en&lat=32.08&lon=34.77&secret=1');
  const body = await a.json();
  check(a.status === 200 && body.features.length === 1 && a.headers.get('X-Cache') === 'MISS', 'search answers with Photon\'s JSON');
  check(!/example\.org/.test(asked[0].url + asked[0].init.headers['User-Agent']), 'the contact address is not sent to the search service');
  check(asked.length === 1 && asked[0].url.startsWith('https://photon.komoot.io/api/?') && asked[0].url.includes('q=tel+aviv') && !asked[0].url.includes('secret'), 'only the known parameters are passed on');
  const b = await call('/search?q=tel%20aviv&limit=12&lang=en&lat=32.08&lon=34.77');
  check(b.headers.get('X-Cache') === 'HIT' && asked.length === 1, 'the second ask is answered from the cache');
  check((await call('/search?limit=3')).status === 502, 'a search without text is refused');
  asked.length = 0;
  await call('/search?q=cafe&lat=32.08537&lon=34.78179');
  const sent = new URL(asked[0].url).searchParams;
  check(sent.get('lat') === '32.09' && sent.get('lon') === '34.78', 'the position goes to the search service to the nearest kilometre only');
  await call('/search?q=cafe&lat=32.08911&lon=34.78402');
  check(asked.length === 1, 'so two runners a few hundred metres apart share one answer');
}

// A search service having a bad minute (what left a runner's suggestions empty on Nov 16):
// a refused connection is tried once more, a server that hangs is given a few seconds and
// not for ever, and when it will not answer an older answer to the same question is used.
{
  const realTimeout = globalThis.setTimeout;
  const realAbortTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => realAbortTimeout.call(AbortSignal, Math.max(20, Math.round(ms / 100))); // the suite does not wait out real seconds
  asked.length = 0;
  let n = 0;
  upstream = async () => (++n === 1 ? new Response('down', { status: 521 }) : okJson({ features: [{ properties: { name: 'Hartglas' } }] }));
  const again = await call('/search?q=hart&lat=32.18&lon=34.84');
  check(again.status === 200 && (await again.json()).features[0].properties.name === 'Hartglas' && asked.length === 2 && again.headers.get('X-Tries') === '2', 'a refused connection is tried once more, and the runner gets the suggestions');
  // Turned away twice: the refusal goes back to the app at once (it is the app that asks again, in a
  // fresh request, which is what gets through), and nothing is kept.
  asked.length = 0;
  upstream = async () => new Response('busy', { status: 521 });
  const t2 = Date.now();
  const refused = await call('/search?q=givat%20zeev&lat=32.17&lon=34.84');
  const said = await refused.json();
  check(refused.status === 502 && said.error === 'upstream 521' && said.tries === 2 && asked.length === 2 && Date.now() - t2 < 1500, 'two refusals: the app is told within a second, to ask again itself');
  upstream = async () => okJson({ features: [{ properties: { name: 'Givat Zeev' } }] });
  const fresh2 = await call('/search?q=givat%20zeev&lat=32.17&lon=34.84');
  check(fresh2.status === 200 && fresh2.headers.get('X-Cache') === 'MISS' && (await fresh2.json()).features[0].properties.name === 'Givat Zeev', 'and the app\'s next request for the same search is answered');
  asked.length = 0;
  // (Node lets a process end while only a time limit is pending: the ticking keeps it alive.)
  upstream = (url, init) => new Promise((resolve, reject) => { const tick = setInterval(() => {}, 10); init.signal?.addEventListener('abort', () => { clearInterval(tick); reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })); }); });
  const t = Date.now();
  const hung = await call('/search?q=hartz&lat=32.18&lon=34.84');
  check(hung.status === 502 && /did not answer in time/.test((await hung.json()).error) && asked.length === 2 && Date.now() - t < 5600, 'a search service that hangs is given up on within the time the runner is kept waiting');
  asked.length = 0;
  upstream = async () => new Response('not found', { status: 400 });
  check((await call('/search?q=hartx&lat=32.18&lon=34.84')).status === 502 && asked.length === 1, 'an answer that says the question itself is wrong is not asked twice');
  // Eight days on, the kept answer for "hart" is no longer fresh; the service is down.
  const realNow = Date.now;
  Date.now = () => realNow() + 8 * 86400 * 1000;
  asked.length = 0;
  upstream = async () => new Response('down', { status: 521 });
  const stale = await call('/search?q=hart&lat=32.18&lon=34.84');
  check(stale.status === 200 && stale.headers.get('X-Cache') === 'STALE' && (await stale.json()).features[0].properties.name === 'Hartglas' && asked.length === 2, 'the service down: last week\'s answer to the same search is served');
  Date.now = realNow;
  AbortSignal.timeout = realAbortTimeout;
  globalThis.setTimeout = realTimeout;
}

// Nominatim: contact address, the phone's language, a long list of tracks kept whole.
{
  asked.length = 0;
  upstream = async () => okJson([]);
  await call('/nominatim/search?format=jsonv2&limit=40&extratags=1&namedetails=1&q=stadium&viewbox=34.69,32.15,34.86,32.01&bounded=1', { headers: { 'Accept-Language': 'en-US,en;q=0.9,he;q=0.8' } });
  const u = new URL(asked[0].url);
  check(u.origin === 'https://nominatim.openstreetmap.org' && u.pathname === '/search' && u.searchParams.get('viewbox') === '34.69,32.15,34.86,32.01' && u.searchParams.get('bounded') === '1', 'the city scan reaches Nominatim as the app wrote it');
  check(u.searchParams.get('email') === 'runs@example.org' && /runs@example\.org/.test(asked[0].init.headers['User-Agent']), 'with the contact address, as its rules ask');
  check(u.searchParams.get('accept-language') === 'en', 'and names in the phone\'s language');
  const ids = Array.from({ length: 50 }, (_, i) => `W${1234567890 + i}`).join(',');
  await call(`/nominatim/lookup?format=jsonv2&polygon_geojson=1&osm_ids=${ids}`);
  check(new URL(asked[1].url).searchParams.get('osm_ids') === ids, 'a lookup of fifty tracks is passed on whole');
  check((await call('/nominatim/details?x=1')).status === 404, 'other Nominatim pages are not offered');
}

// Who may call.
{
  upstream = async () => okJson({ features: [] });
  check((await call('/search?q=haifa', { headers: { Origin: 'https://example.com' } })).status === 403, 'another website is turned away');
  const phone = await call('/search?q=haifa', { headers: { Origin: 'capacitor://localhost' } });
  check(phone.status === 200 && phone.headers.get('Access-Control-Allow-Origin') === 'capacitor://localhost', 'the iPhone app is let in');
  check((await call('/search?q=haifa')).status === 200, 'and a caller with no origin (the native shell, curl)');
  check((await call('/search?q=haifa', { method: 'POST', body: 'x' })).status === 405, 'only street data may be posted');
}

// Street data: posted as the app posts it, the mirrors in turn, cached by the query.
{
  const query = '[out:json][timeout:25][bbox:32.07,34.76,32.09,34.78];(node["highway"="traffic_signals"];);out geom qt;';
  const post = (q) => call('/overpass', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  asked.length = 0;
  upstream = async (url, init) => {
    if (url.includes('maps.mail.ru')) return new Response('busy', { status: 504 });
    if (url.includes('overpass-api.de')) return new Response('<html>error</html>', { status: 200 });
    return okJson({ elements: [{ type: 'node', id: 1 }], asked: decodeURIComponent(String(init.body).replace(/^data=/, '')) });
  };
  const a = await post(query);
  const body = await a.json();
  check(a.status === 200 && body.elements.length === 1 && body.asked === query, 'a posted street query is answered, word for word');
  check(asked.length === 3 && fromHost(asked[0]) === 'maps.mail.ru' && a.headers.get('X-Upstream') === fromHost(asked[2]), 'a mirror that refuses or sends an error page is passed over');
  check(asked.every((c) => !/example\.org/.test(c.url + c.init.headers['User-Agent'] + c.init.body)), 'nor to the street-data servers');
  const b = await post(query);
  check(b.headers.get('X-Cache') === 'HIT' && asked.length === 3, 'the same query again costs the mirrors nothing');
  const g = await call('/overpass?data=' + encodeURIComponent(query));
  check(g.headers.get('X-Cache') === 'HIT', 'asked by address, it is the same cached answer');

  // A slow first mirror: the second is asked as well after a few seconds, and wins.
  asked.length = 0;
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => realTimeout(fn, ms >= 1000 ? ms / 100 : ms, ...rest); // the suite does not wait out real seconds
  upstream = (url, init) => new Promise((resolve, reject) => {
    if (!url.includes('maps.mail.ru')) return resolve(okJson({ elements: [] }));
    init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });
  const t = Date.now();
  const slow = await post(query + ' ');
  check(slow.status === 200 && slow.headers.get('X-Upstream') === 'overpass-api.de' && Date.now() - t < 2000, 'a mirror that hangs does not hold the answer up');
  globalThis.setTimeout = realTimeout;

  // An answer that is JSON but says the server gave up half-way is not passed on or kept.
  asked.length = 0;
  upstream = async (url) => (url.includes('maps.mail.ru')
    ? new Response(JSON.stringify({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 26 seconds.' }), { status: 200 })
    : okJson({ elements: [{ type: 'node', id: 3 }] }));
  const gaveUp = await post(query + ' remark');
  check(gaveUp.status === 200 && (await gaveUp.json()).elements.length === 1 && gaveUp.headers.get('X-Upstream') === 'overpass-api.de', 'a mirror that ran out of time is passed over like one that refused');

  upstream = async () => new Response('down', { status: 521 });
  const none = await post(query + '  ');
  const err = await none.json();
  check(none.status === 502 && PUBLIC_OVERPASS.every((u) => err.error.includes(new URL(u).host)), 'no mirror answering: an error that says what each one said');
  check((await post('')).status === 502 && (await post('x'.repeat(20001))).status === 502, 'an empty or endless query is refused');

  // An answer older than three days is asked for again; when no mirror answers, the old
  // one is served rather than nothing (the lights of last week beat no lights).
  const realNow = Date.now;
  const lights = query + ' lights';
  upstream = async () => okJson({ elements: [{ type: 'node', id: 7 }] });
  await post(lights);
  Date.now = () => realNow() + 4 * 86400 * 1000;
  asked.length = 0;
  upstream = async () => new Response('down', { status: 521 });
  const stale = await post(lights);
  check(stale.status === 200 && stale.headers.get('X-Cache') === 'STALE' && (await stale.json()).elements[0].id === 7 && asked.length === PUBLIC_OVERPASS.length, 'four days on with every mirror down: the older answer is served');
  upstream = async () => okJson({ elements: [{ type: 'node', id: 8 }] });
  const fresh = await post(lights);
  check(fresh.headers.get('X-Cache') === 'MISS' && (await fresh.json()).elements[0].id === 8, 'and replaced as soon as a mirror answers again');
  asked.length = 0;
  check((await post(lights)).headers.get('X-Cache') === 'HIT' && asked.length === 0, 'the new answer is fresh for three days');
  Date.now = realNow;
}

// The tally: how each service fared, counted by the hour, with nothing of who asked or what.
{
  const rows = new Map();
  const DB = { prepare: (sql) => ({ bind: (...args) => ({ run: async () => { if (/^INSERT INTO health/.test(sql)) { const key = args.join(' | '); rows.set(key, (rows.get(key) || 0) + 1); } } }) }) };
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  const counted = { ...env, DB };
  const ask = (path, init = {}) => worker.fetch(new Request(`https://proxy.test${path}`, init), counted, ctx);
  const hour = new Date().toISOString().slice(0, 13);
  upstream = async () => okJson({ features: [] });
  await ask('/search?q=tally%20street&lat=32.08&lon=34.78');
  await ask('/search?q=tally%20street&lat=32.08&lon=34.78');
  upstream = async () => new Response('down', { status: 521 });
  await ask('/search?q=tally%20avenue&lat=32.08&lon=34.78');
  await ask('/search?q=tally', { headers: { Origin: 'https://example.com' } });
  await ask('/nominatim/search?q=tally%20place');
  await Promise.all(waits);
  check(rows.get(`${hour} | search | miss`) === 1 && rows.get(`${hour} | search | hit`) === 1, 'an answered search is counted, fetched or from the cache');
  check(rows.get(`${hour} | search | failed: upstream 521`) === 1 && rows.get(`${hour} | nominatim | failed: upstream 521`) === 1, 'a failed one is counted with why it failed');
  check(rows.get(`${hour} | search | refused: origin`) === 1, 'so is a caller turned away for who it is');
  check([...rows.keys()].every((k) => !/tally|32\.08|example\.com/.test(k)), 'the tally holds no question, no position and no caller');
  check(waits.length === 5, 'and it is written after the answer has gone, never before it');
  upstream = async () => okJson({ features: [] });
  const broken = await worker.fetch(new Request('https://proxy.test/search?q=tally%20lane'), { ...env, DB: { prepare: () => { throw new Error('database down'); } } }, ctx).then((r) => r.status, (e) => `threw ${e.message}`);
  check(broken === 200, `a database that is down does not cost the runner the answer (${broken})`);
}

// The search alarm: the proxy's own test search every ten minutes, a message to the owner
// when two checks in a row had no answer, and one when it is back.
{
  let state = null; // the one row of the table `watch`
  const counted = [];
  const DB = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => (/FROM watch/.test(sql) ? state : null),
        run: async () => {
          if (/^INSERT INTO watch/.test(sql)) state = { fails: args[1], since: args[2], alarmed: args[3], checked: args[4] };
          if (/^INSERT INTO health/.test(sql)) counted.push(`${args[1]} | ${args[2]}`);
        },
      }),
    }),
  };
  const mails = [];
  let mailWorks = true;
  const watched = { ...env, DB, watchPause: async () => {}, sendMail: async (to, mail) => { if (!mailWorks) throw new Error('mail down'); mails.push({ to, ...mail }); } };
  const waits = [];
  let minute = 0;
  const T0 = Date.UTC(2026, 11, 6, 21, 0);
  const round = () => worker.scheduled({ scheduledTime: T0 + (minute += 10) * 60000 }, watched, { waitUntil: (p) => waits.push(p) });
  const up = async () => okJson({ features: [{ properties: { name: 'Rothschild Boulevard' } }] });
  const down = async () => new Response('down', { status: 521 });

  upstream = up;
  asked.length = 0;
  let r = await round();
  check(r.ok && r.sent === 'on' && mails.length === 1 && mails[0].to === 'runs@example.org' && /alarm is on/.test(mails[0].subject), 'the first round tells the owner the alarm is on');
  check(asked.length === 1 && fromHost(asked[0]) === 'photon.komoot.io' && /q=[A-Z]/.test(asked[0].url) && !/lat=|lon=/.test(asked[0].url), 'the test search is a question of the proxy itself, asked of the search service');
  r = await round();
  check(r.ok && !r.sent && mails.length === 1, 'an answered check sends nothing');

  // Turned away once, answered on the second try: an ordinary refusal, not a failure.
  let n = 0;
  upstream = async () => (++n === 1 ? down() : up());
  r = await round();
  check(r.ok && r.fails === 0 && mails.length === 1, 'a check answered on its second try is a good check');

  upstream = down;
  asked.length = 0;
  r = await round();
  check(!r.ok && r.fails === 1 && asked.length === 3 && mails.length === 1, 'one failed check (three tries) is not yet an alarm');
  mailWorks = false;
  r = await round();
  check(r.fails === 2 && !r.sent && mails.length === 1, 'a message that could not be sent is not counted as sent');
  mailWorks = true;
  r = await round();
  const alarm = mails[1];
  check(r.sent === 'down' && mails.length === 2 && /not answering/.test(alarm.subject) && /upstream 521/.test(alarm.text), 'two failed checks in a row: the owner is told, with what the service said');
  check(/since 6 Dec, 23:40 \(Israel time\)/.test(alarm.text), `the message says since when, in the owner's own time (${alarm.text.match(/since [^.]*/)?.[0]})`);
  r = await round();
  r = await round();
  check(mails.length === 2, 'while it stays down no further message goes out');

  upstream = up;
  r = await round();
  check(r.ok && r.sent === 'back' && mails.length === 3 && /answering again/.test(mails[2].subject) && /since 6 Dec, 23:40/.test(mails[2].text), 'the first answered check after an alarm says search is back');
  r = await round();
  check(!r.sent && mails.length === 3 && state.fails === 0 && state.alarmed === 0, 'and the alarm is set again for the next time');

  await Promise.all(waits);
  check(counted.includes('watch | ok') && counted.includes('watch | ok on try 2') && counted.includes('watch | failed: upstream 521'), 'every check is counted in the tally, as the route "watch"');
  check(mails.every((m) => !/@/.test(m.text)), 'no address is written into a message');

  // No database, or nobody to write to: the round ends quietly.
  const none = await worker.scheduled({ scheduledTime: T0 }, { ...env }, {});
  check(none === null, 'without a database there is no alarm, and no error');
  const broken = await worker.scheduled({ scheduledTime: T0 }, { ...env, DB: { prepare: () => { throw new Error('database down'); } } }, {});
  check(broken === null, 'a database that is down ends the round, without an error thrown');
}

globalThis.fetch = realFetch;
console.log(failures ? `\n${failures} FAILED` : '\nAll proxy tests passed');
process.exit(failures ? 1 : 0);
