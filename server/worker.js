// RunTheTown's own small server: a Cloudflare Worker in front of the public search and map
// data services the app uses. Every phone used to call them directly, which their usage
// rules do not allow for an app with many users (Nominatim: one request a second for the
// whole app, no autocomplete; the public Overpass servers: not as an app's backend). Here
// the requests are made from one place, with a proper identification, cached at the edge
// so the same question is asked only once, and the provider behind each route can change
// without an app update.
//
// Routes (GET unless said otherwise, all answer JSON, CORS open):
//   /search?q=&lat=&lon=&lang=&limit=     place autocomplete (Photon; when Photon turns us
//                                          away and a GEOAPIFY_KEY is set, Geoapify stands in)
//   /nominatim/search?...  /nominatim/reverse?...  /nominatim/lookup?...   (Nominatim)
//   /overpass?data=<query>                 street data (the Overpass mirrors, in turn);
//                                          also POST with the form body data=<query>, as the app sends it
//   /                                      a one-line "ok" for monitoring
//   /account, /account/...                 the optional sign-in and what an account keeps
//                                          (accounts.js, which lists its own routes)
//   /live/<id>                             a run shared live, for whoever has its link (live.js)
//   /hotels/...                            hotel cards: a hotel proves itself, then gets a card (hotels.js)
//   POST /failure                          "no route here": an anonymous note a runner chose to send (failures.js)
//   /locals?lat=&lon=&r=                   "where locals run": the ground enough added runs crossed (locals.js)
// Every ten minutes it also asks the search service a question of its own, counts whether
// it was answered, and once a week writes the owner the count (watch.js, the `scheduled`
// handler below).
//
// Secrets and settings come from wrangler.toml / the dashboard: CONTACT_EMAIL (sent only with
// Nominatim requests, as its policy asks), ALLOWED_ORIGINS (who may call us), GEOAPIFY_KEY
// (a secret; without it there is no stand-by search), and those of the accounts (accounts.js).

import { accounts } from './accounts.js';
import { watchSearch } from './watch.js';
import { liveView, sweepLive } from './live.js';
import { hotels } from './hotels.js';
import { failureNote } from './failures.js';
import { localSquares } from './locals.js';

const PHOTON = 'https://photon.komoot.io/api/';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const GEOAPIFY = 'https://api.geoapify.com/v1/geocode/autocomplete';
// In the app's own order: the first has been the most dependable.
const OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
// How the proxy names itself to the services behind it. The contact address goes to
// Nominatim alone, whose usage policy asks for one; the others get the name.
const AGENT = 'RunTheTown-proxy/1.0';
// How long an answer is kept at the edge. Places and streets change slowly.
// Each kind of answer is fresh for a while and kept for longer: on a day a public server
// does not answer, an older copy (of a search, of the streets and traffic lights) is far
// better than none.
const TTL = { search: 7 * 86400, searchKeep: 30 * 86400, nominatim: 30 * 86400, nominatimKeep: 90 * 86400, overpass: 3 * 86400, overpassKeep: 30 * 86400 };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    // Accounts: the runner's own data, never cached, and only for the app itself.
    if (url.pathname === '/account' || url.pathname.startsWith('/account/')) {
      const answer = (body, status = 200) => json(body, status, { ...cors, 'Cache-Control': 'no-store' });
      if (!originAllowed(origin, env)) return answer({ error: 'origin not allowed' }, 403);
      return accounts(request, env, url, answer);
    }
    // "Where locals run" (locals.js): counts, the same for everyone, so kept at the edge for some hours.
    if (request.method === 'GET' && url.pathname === '/locals') {
      if (!originAllowed(origin, env)) return json({ error: 'origin not allowed' }, 403, cors);
      try {
        const [body, status] = await localSquares(env, url);
        return json(body, status, { ...cors, 'Cache-Control': status === 200 ? 'public, max-age=21600' : 'no-store' });
      } catch {
        return json({ per: 5000, cells: [] }, 200, { ...cors, 'Cache-Control': 'no-store' });
      }
    }
    // "No route here" (failures.js): a note the runner chose to send, with nothing of who sent it.
    if (request.method === 'POST' && url.pathname === '/failure') {
      const answer = (body, status = 200) => json(body, status, { ...cors, 'Cache-Control': 'no-store' });
      if (!originAllowed(origin, env)) return answer({ error: 'origin not allowed' }, 403);
      try {
        const text = await request.text();
        const [body, status] = await failureNote(env, text.length <= 2000 ? JSON.parse(text || '{}') : null, request.headers.get('CF-Connecting-IP') || 'local', env.now ? env.now() : Date.now());
        return answer(body, status);
      } catch {
        return answer({ error: 'not taken' }, 400);
      }
    }
    // Hotel cards (hotels.js): never cached. The owner's page to approve a hotel is opened
    // from an e-mail, so it comes with no Origin. Its two buttons post a form from a page
    // that sends no referrer, and a browser then writes the Origin as the word "null": that
    // is let through, since what proves the owner is the key the form carries, not where it
    // came from. Another site's page is still turned away. The rest is the app's.
    if (url.pathname.startsWith('/hotels/')) {
      const deciding = url.pathname === '/hotels/decide';
      const plain = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' };
      const answer = (body, status = 200) => json(body, status, { ...cors, ...plain });
      const page = (text, status = 200) => new Response(text, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', ...plain } });
      if (!deciding && !originAllowed(origin, env)) return answer({ error: 'origin not allowed' }, 403);
      if (deciding && origin && origin !== 'null' && origin !== url.origin) {
        return page('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Not from here · RunTheTown</title></head><body style="margin:0;padding:24px 16px;background:#faf9f6;color:#111315;font:16px/1.5 -apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif"><main style="max-width:520px;margin:0 auto"><h1 style="font-size:22px;margin:0 0 16px">Not from here</h1><p>This page answers only the link in the message RunTheTown sent you. Open that message and use its link again.</p></main></body></html>', 403);
      }
      return hotels(request, env, url, { json: answer, html: page, overpass: (query) => overpass(query, cors, env) });
    }
    // A run shared live, read by whoever has its link: never cached, and only for the app's own page.
    if (request.method === 'GET' && url.pathname.startsWith('/live/')) {
      const answer = (body, status = 200) => json(body, status, { ...cors, 'Cache-Control': 'no-store' });
      if (!originAllowed(origin, env)) return answer({ error: 'origin not allowed' }, 403);
      try {
        const [body, status] = await liveView(env, url.pathname.slice('/live/'.length), env.now ? env.now() : Date.now());
        return answer(body, status);
      } catch {
        return answer({ error: 'the server failed' }, 500);
      }
    }
    // Street-data queries are long: the app posts them as a form, like Overpass itself takes them.
    const posted = request.method === 'POST' && url.pathname === '/overpass';
    if (request.method !== 'GET' && !posted) return json({ error: 'GET only' }, 405, cors);
    // Which of our three services this is, for the tally of how each fares (see `tally`).
    const route = url.pathname === '/search' ? 'search' : url.pathname.startsWith('/nominatim/') ? 'nominatim' : url.pathname === '/overpass' ? 'overpass' : '';
    if (!originAllowed(origin, env)) {
      if (route) tally(env, ctx, route, 'refused: origin');
      return json({ error: 'origin not allowed' }, 403, cors);
    }
    let res;
    try {
      if (url.pathname === '/') return new Response('RunTheTown proxy ok\n', { headers: cors });
      if (url.pathname === '/search') {
        res = await proxy(photonUrl(url), TTL.search, cors, { keep: TTL.searchKeep });
        // Photon gave nothing, not even an older answer: the stand-by, when there is one.
        if (!res.ok && env.GEOAPIFY_KEY) res = (await standby(url, env, cors)) || res;
      }
      else if (/^\/nominatim\/(search|reverse|lookup)$/.test(url.pathname)) res = await proxy(nominatimUrl(url, env, request), TTL.nominatim, cors, { contact: env.CONTACT_EMAIL, keep: TTL.nominatimKeep, waitMs: 9000 });
      else if (url.pathname === '/overpass') res = await overpass(posted ? new URLSearchParams(await request.text()).get('data') : url.searchParams.get('data'), cors, env);
      else return json({ error: 'no such route' }, 404, cors);
    } catch (err) {
      res = json({ error: String(err?.message || err) }, 502, cors);
    }
    if (route) tally(env, ctx, route, res.ok ? (res.headers.get('X-Cache') || 'ok').toLowerCase() : `failed: ${await failureOf(res)}`);
    return res;
  },
  // The Cron Trigger of wrangler.toml: the search watch (watch.js). Its outcomes are counted
  // in the tally as the route "watch", beside what the runners' own searches met.
  async scheduled(event, env, ctx) {
    const now = event?.scheduledTime || Date.now();
    const round = watchSearch(env, { photon: PHOTON, agent: AGENT, tally: (outcome) => tally(env, ctx, 'watch', outcome, now), now }).catch(() => null);
    ctx?.waitUntil?.(round);
    // The same round erases the shared runs whose time is up (live.js).
    ctx?.waitUntil?.(sweepLive(env, now).catch(() => {}));
    return round;
  },
};

// How each service fared, hour by hour: a count per hour, service and outcome ("search,
// answered from the cache, 212"; "search, failed: upstream 521, 9"), and nothing else. No
// question, no address, no person: it cannot say who searched for what. It is what tells a
// bad hour of the search service apart from a phone that never reached us, after the fact
// (on Dec 4, 2026 a demo's searches all failed and nothing recorded which it was). Read it
// with: npx wrangler d1 execute runthetown --remote --command "SELECT * FROM health ORDER BY hour DESC LIMIT 60"
function tally(env, ctx, route, outcome, at = Date.now()) {
  if (!env.DB) return;
  // The tally never costs the runner an answer: whatever goes wrong with it stays here.
  try {
    const hour = new Date(at).toISOString().slice(0, 13); // '2026-12-05T21', UTC
    let work = env.DB.prepare('INSERT INTO health (hour, route, outcome, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT (hour, route, outcome) DO UPDATE SET n = n + 1').bind(hour, route, String(outcome).slice(0, 80)).run();
    // Kept for sixty days; the old hours are cleared now and then, not on every request.
    if (Math.random() < 0.01) work = work.then(() => env.DB.prepare('DELETE FROM health WHERE hour < ?1').bind(new Date(Date.now() - 60 * 86400000).toISOString().slice(0, 13)).run());
    work = work.catch(() => {});
    if (ctx?.waitUntil) ctx.waitUntil(work);
  } catch {
    /* no tally this time */
  }
}
// Why an answer was a failure, in a few words: what our own error says, without what was asked.
async function failureOf(res) {
  try {
    const body = await res.clone().json();
    return String(body?.error || res.status).replace(/https?:\/\/\S+/g, '').slice(0, 60).trim() || String(res.status);
  } catch {
    return String(res.status);
  }
}

function originAllowed(origin, env) {
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.length) return true; // not configured: open (fine while testing)
  if (!origin) return true; // the native app (no Origin header) and curl
  return allowed.includes(origin);
}
function corsHeaders(origin, env) {
  return {
    'Access-Control-Allow-Origin': originAllowed(origin, env) && origin ? origin : '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept, Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (body, status, cors) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

// Only the parameters the app uses are passed on: nothing else reaches the provider.
function pick(url, keys) {
  const out = new URLSearchParams();
  // A track lookup names up to 50 places at once: that one parameter may be long.
  for (const k of keys) if (url.searchParams.has(k)) out.set(k, url.searchParams.get(k).slice(0, k === 'osm_ids' ? 800 : 300));
  return out;
}
function photonUrl(url) {
  const p = pick(url, ['q', 'lat', 'lon', 'lang', 'limit']);
  if (!p.get('q')) throw new Error('q missing');
  if (!p.get('limit') || +p.get('limit') > 15) p.set('limit', '12');
  // The position only leans the suggestions towards the runner: passed on to the nearest
  // kilometre, whatever the app sent (and nearby runners then share a cached answer).
  for (const k of ['lat', 'lon']) if (p.has(k) && Number.isFinite(+p.get(k))) p.set(k, (+p.get(k)).toFixed(2));
  return `${PHOTON}?${p}`;
}
function nominatimUrl(url, env, request) {
  const kind = url.pathname.split('/').pop();
  const p = pick(url, ['q', 'lat', 'lon', 'zoom', 'limit', 'viewbox', 'bounded', 'extratags', 'namedetails', 'polygon_geojson', 'osm_ids']);
  p.set('format', 'jsonv2');
  if (env.CONTACT_EMAIL) p.set('email', env.CONTACT_EMAIL);
  // Names in the phone's language, as when the phone asked Nominatim itself (only the
  // language, not the whole header, so one cached answer serves everyone who shares it).
  const lang = (request.headers.get('Accept-Language') || '').match(/^[a-z]{2,3}/i)?.[0]?.toLowerCase();
  if (lang) p.set('accept-language', lang);
  if (kind === 'search' && !p.get('q')) throw new Error('q missing');
  if (kind === 'lookup' && !p.get('osm_ids')) throw new Error('osm_ids missing');
  return `${NOMINATIM}/${kind}?${p}`;
}

// The answer from the edge cache when it is fresh, else from the provider (and kept). The
// runner is waiting with the keyboard open, so a provider is given a few seconds in all
// (`waitMs`) and two tries. The public search service turns away about one request in
// seven that comes from Cloudflare's shared addresses (a 521 or 503 within a third of a
// second, measured Nov 30, 2026). Trying again from inside the same request does not help
// (four tries over 2.6 s were all turned away, while a fresh request a moment later was
// answered), so the refusal is passed back quickly and it is the app that asks again
// (app.js, fetchSuggestions). When both tries fail, an older answer to the same question
// is better than none.
const TRY_PAUSES_MS = [0, 250];
async function proxy(upstream, ttl, cors, { contact = '', keep = ttl, waitMs = 5500 } = {}) {
  const cache = caches.default;
  const key = new Request(upstream, { method: 'GET' });
  const hit = await cache.match(key);
  const age = hit ? Date.now() - Number(hit.headers.get('X-Fetched') || 0) : Infinity;
  if (hit && age < ttl * 1000) return withCors(hit, cors, 'HIT');
  const started = Date.now();
  let failure = 'upstream unreachable';
  let tries = 0;
  for (const pause of TRY_PAUSES_MS) {
    const left = waitMs - (Date.now() - started) - pause;
    if (left < 400) break; // no time for another try worth making
    if (pause) await new Promise((r) => setTimeout(r, pause));
    tries++;
    try {
      const res = await fetch(upstream, { signal: AbortSignal.timeout(Math.min(3500, left)), headers: { Accept: 'application/json', 'User-Agent': contact ? `${AGENT} (${contact})` : AGENT } });
      if (res.ok) {
        const body = await res.text();
        const out = new Response(body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${keep}`, 'X-Fetched': String(Date.now()), 'X-Tries': String(tries) } });
        await cache.put(key, out.clone());
        return withCors(out, cors, 'MISS');
      }
      failure = `upstream ${res.status}`;
      if (res.status < 500 && res.status !== 429) break; // its answer to this very question: asking again changes nothing
    } catch (err) {
      failure = err?.name === 'TimeoutError' ? 'upstream did not answer in time' : 'upstream unreachable';
    }
  }
  return hit ? withCors(hit, cors, 'STALE') : json({ error: failure, tries }, 502, cors);
}
function withCors(res, cors, cacheState) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) h.set(k, v);
  h.set('X-Cache', cacheState);
  return new Response(res.body, { status: res.status, headers: h });
}

// The stand-by search: Geoapify, a second and unrelated service, asked only when Photon has
// turned the proxy away (and only when the secret GEOAPIFY_KEY is set: Uri opens the account,
// Dec 2026). Tried on Dec 6, 2026 against the searches that failed at a demo: better than
// Photon at a street in another town typed in English, weaker in Hebrew, so it stands in
// and does not replace. Its answer is rewritten into Photon's shape, which is what the app
// reads (photonToItem in app.js), and marked `provider: 'geoapify'` so the list can credit
// it, as its free plan requires. It is not kept at the edge: its terms on keeping answers
// were not found, and it is asked seldom. Returns null when it fails too: the caller then
// answers with Photon's failure, and the app asks Photon directly.
async function standby(url, env, cors) {
  const p = pick(url, ['q', 'lat', 'lon', 'lang', 'limit']);
  const ask = new URLSearchParams({ text: p.get('q'), limit: String(Math.min(+p.get('limit') || 12, 12)), format: 'json' });
  if (/^[a-z]{2}$/.test(p.get('lang') || '')) ask.set('lang', p.get('lang'));
  // The position leans the answers towards the runner, to the nearest kilometre as for Photon.
  if (Number.isFinite(+p.get('lat')) && Number.isFinite(+p.get('lon')) && p.has('lat') && p.has('lon')) ask.set('bias', `proximity:${(+p.get('lon')).toFixed(2)},${(+p.get('lat')).toFixed(2)}`);
  ask.set('apiKey', env.GEOAPIFY_KEY);
  try {
    const res = await fetch(`${GEOAPIFY}?${ask}`, { signal: AbortSignal.timeout(3500), headers: { Accept: 'application/json', 'User-Agent': AGENT } });
    if (!res.ok) return null;
    const data = await res.json();
    const features = (data?.results || []).filter((r) => Number.isFinite(r?.lat) && Number.isFinite(r?.lon)).map(geoapifyFeature);
    return new Response(JSON.stringify({ type: 'FeatureCollection', provider: 'geoapify', features }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Cache': 'STANDBY', ...cors } });
  } catch {
    return null;
  }
}
// One Geoapify result as a Photon feature. A street is a name with its town; an address is a
// street and a number; a named place keeps its address under the name; a town is a town.
function geoapifyFeature(r) {
  const kind = r.result_type || '';
  const place = /^(city|suburb|district|county|state|country|postcode)$/.test(kind);
  const [group = '', sort = ''] = String(r.category || '').split('.');
  const properties = {
    name: kind === 'building' ? undefined : r.name || (place ? r.city || r.suburb || r.state || r.country : r.street),
    street: kind === 'street' ? undefined : r.street,
    housenumber: r.housenumber,
    city: kind === 'city' ? undefined : r.city,
    district: r.district || r.suburb,
    country: r.country,
    osm_key: kind === 'street' ? 'highway' : place ? 'place' : group || 'place',
    osm_value: kind === 'street' ? 'residential' : place ? kind : sort || group,
    type: kind === 'street' ? 'street' : kind === 'city' ? 'city' : place ? 'district' : 'house',
  };
  for (const k of Object.keys(properties)) if (properties[k] === undefined || properties[k] === '') delete properties[k];
  return { type: 'Feature', geometry: { type: 'Point', coordinates: [r.lon, r.lat] }, properties };
}

// Overpass: the query goes to the first mirror; when it has not answered in 6 s (or has
// refused) the next one is asked as well, and the first good answer wins. The public
// mirrors have slow hours: this keeps one slow server from costing the runner a minute.
// Cached by the query text, so a city asked for twice costs the servers one request; a
// copy older than three days is refreshed, and still served when the refresh fails.
const OVERPASS_HEDGE_MS = 6000;
const OVERPASS_GIVE_UP_MS = 45000; // the app itself waits 75 s, then asks the mirrors directly
async function overpass(data, cors, env) {
  if (!data) throw new Error('data missing');
  if (data.length > 20000) throw new Error('query too long');
  const cache = caches.default;
  const key = new Request(`https://cache.runthetown.invalid/overpass/${await sha256(data)}`, { method: 'GET' });
  const hit = await cache.match(key);
  const age = hit ? Date.now() - Number(hit.headers.get('X-Fetched') || 0) : Infinity;
  if (hit && age < TTL.overpass * 1000) return withCors(hit, cors, 'HIT');
  const tried = []; // what each mirror said, for the error when none answered
  const stop = new AbortController();
  const giveUp = AbortSignal.any([stop.signal, AbortSignal.timeout(OVERPASS_GIVE_UP_MS)]);
  const ask = async (base) => {
    const res = await fetch(base, { method: 'POST', signal: giveUp, body: `data=${encodeURIComponent(data)}`, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': AGENT } });
    if (!res.ok) throw new Error(String(res.status));
    // The answer is passed on as the bytes it came in: a city's lights can be several
    // megabytes, and only its first and last lines need reading here.
    const body = await res.arrayBuffer();
    const text = new TextDecoder();
    if (!text.decode(body.slice(0, 200)).trimStart().startsWith('{')) throw new Error('not JSON'); // an HTML error page
    if (/"remark"\s*:\s*"[^"]*(error|timed out|out of memory)/i.test(text.decode(body.slice(-600)))) throw new Error('the server ran out of time');
    return { body, host: new URL(base).host };
  };
  const answer = await new Promise((resolve) => {
    let next = 0, waiting = 0, settled = false, timer = null;
    const finish = (value) => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); };
    const start = () => {
      clearTimeout(timer);
      if (settled || next >= OVERPASS.length) return;
      const base = OVERPASS[next++];
      waiting++;
      ask(base).then(finish, (err) => {
        tried.push(`${new URL(base).host}: ${err.message}`);
        waiting--;
        if (next < OVERPASS.length) start();
        else if (!waiting) finish(null);
      });
      timer = setTimeout(start, OVERPASS_HEDGE_MS);
    };
    start();
  });
  stop.abort(); // the mirrors still working on it are let go
  // No mirror answered: the older copy, when there is one, rather than nothing.
  if (!answer) return hit ? withCors(hit, cors, 'STALE') : json({ error: tried.join('; ') || 'no mirror answered' }, 502, cors);
  const out = new Response(answer.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${TTL.overpassKeep}`, 'X-Upstream': answer.host, 'X-Fetched': String(Date.now()) } });
  await cache.put(key, out.clone());
  return withCors(out, cors, 'MISS');
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
