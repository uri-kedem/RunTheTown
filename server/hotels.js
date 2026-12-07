// Hotel cards: a hotel proves it is the hotel, and only then gets a card whose code opens
// running routes from its front door.
//
// Uri's decisions (Dec 6, 2026): any hotel may ask for a card on a public page
// (runthetown.app/hotels); a guest who scans the code gets routes at once, with no sign-up
// page; and "make sure hotels verify themselves and not just any weirdo with a name can get
// the link printed". So:
//
//   1. The hotel gives its name, the place of its door, and a work e-mail address, and
//      types back a six-digit code sent to that address: the address is really theirs.
//   2. The address is compared with the hotels the map itself shows at that spot. When it is
//      at the web domain of one of them (reception@grandhotel.example for a hotel whose
//      website on the map is www.grandhotel.example), the hotel has verified itself and the
//      card is approved at once.
//   3. Anything else (a free mail address, a hotel the map lists no website for) waits for
//      the owner: a message goes to CONTACT_EMAIL with the request and a link to a page
//      with Approve and Decline. No card exists until then.
//   4. An approved hotel gets its card by e-mail: a link, with a key of its own, to the page
//      that prints it. The code on the card holds only the hotel's number
//      (runthetown.app/?hotel=<id>), which this server answers for approved hotels alone:
//      a card cannot be made up by typing a name into a link.
//
// Routes (JSON unless said):
//   POST /hotels/start   {name, lat, lon, address, km, mode, email, lang}  sends the code
//   POST /hotels/verify  {email, code}               -> {status: 'approved', id, key} | {status: 'pending'}
//   GET  /hotels/card?id=&key=                       the hotel's own card (its key came by e-mail)
//   GET  /hotels/place/<id>                          what a guest's phone asks: {name, lat, lon, km, mode}
//   GET  /hotels/decide?id=&key=                     the owner's page (HTML): the request, Approve, Decline
//   POST /hotels/decide  (form: id, key, ok)         the owner's answer; the hotel is written to
//
// What is kept (table `hotels`): the hotel's name, its door, the distance and kind it chose,
// the e-mail address that asked, and how it was verified. Nothing about any guest.

import { sendMail, mailReady } from './accounts.js';

const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const SITE = 'https://runthetown.app/';
/** How near the door a hotel of the map must be to count as "this hotel". */
export const HOTEL_NEAR_M = 150;
// Mail anyone can open an address at: never proof of being a hotel.
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'yahoo.com', 'ymail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.de', 'gmx.net', 'web.de', 'mail.com', 'yandex.com', 'yandex.ru', 'mail.ru', 'qq.com', '163.com', 'walla.co.il', 'walla.com', 'bezeqint.net', 'netvision.net.il', 'zahav.net.il', '012.net.il']);
// Websites a hotel is often listed under on the map that are not its own.
const NOT_ITS_OWN = new Set(['booking.com', 'expedia.com', 'hotels.com', 'tripadvisor.com', 'agoda.com', 'airbnb.com', 'facebook.com', 'instagram.com', 'google.com', 'wikipedia.org']);
const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu']);

class Refusal extends Error {
  constructor(status, error, extra = {}) { super(error); this.status = status; this.extra = extra; }
}
const refuse = (status, error, extra) => { throw new Refusal(status, error, extra); };

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomKey = (bytes = 24) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
// A hotel's number: short enough for a small code, long enough not to be guessed in bulk.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const randomId = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => ALPHABET[b % ALPHABET.length]).join('');
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The domain a web address or an e-mail address belongs to: "www.grand.co.il/rooms" and "x@mail.grand.co.il" are both grand.co.il. */
export function siteDomain(value) {
  let host = String(value || '').trim().toLowerCase();
  if (host.includes('@')) host = host.split('@').pop();
  host = host.replace(/^[a-z]+:\/\//, '').split(/[/?#:]/)[0].replace(/^www\./, '');
  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return '';
  const three = labels.length >= 3 && labels.at(-1).length === 2 && SECOND_LEVEL.has(labels.at(-2));
  return labels.slice(three ? -3 : -2).join('.');
}

/**
 * Has this address verified the hotel by itself? True when it is at the web domain of one
 * of the hotels the map shows at the door (`places`: [{ name, website, email }]), and that
 * domain is the hotel's own (not a free mail service, not a booking site).
 */
export function verifiedByDomain(email, places) {
  const domain = siteDomain(email);
  if (!domain || FREE_MAIL.has(domain) || NOT_ITS_OWN.has(domain)) return false;
  return places.some((p) => [p.website, p.email].some((v) => v && siteDomain(v) === domain));
}

// The hotels the map shows near a point, with the website and the e-mail it lists for each.
// `overpass(query)` is the worker's own way to the street-data servers (cached, mirrored).
async function hotelsOnTheMap(env, lat, lon, overpass) {
  if (env.hotelsOnTheMap) return env.hotelsOnTheMap(lat, lon); // the tests' stand-in
  if (!overpass) return [];
  const query = `[out:json][timeout:20];nwr(around:${HOTEL_NEAR_M},${lat.toFixed(5)},${lon.toFixed(5)})[tourism~"^(hotel|hostel|guest_house|motel|apartment|resort|chalet)$"];out tags center 12;`;
  try {
    const res = await overpass(query);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.elements || []).map((e) => e.tags || {}).map((t) => ({ name: t.name || '', website: t.website || t['contact:website'] || t.url || '', email: t.email || t['contact:email'] || '' }));
  } catch {
    return [];
  }
}

// The same limiter as the accounts' (table `limits`): at most `max` in `seconds`.
async function tooMany(env, key, max, seconds, now) {
  const row = await env.DB.prepare('SELECT start, n FROM limits WHERE key = ?').bind(key).first();
  if (!row || now - row.start > seconds * 1000) {
    await env.DB.prepare('INSERT INTO limits (key, start, n) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET start = excluded.start, n = 1').bind(key, now).run();
    return false;
  }
  if (row.n >= max) return true;
  await env.DB.prepare('UPDATE limits SET n = n + 1 WHERE key = ?').bind(key).run();
  return false;
}

async function readJson(request, maxBytes = 4000) {
  const body = await request.text();
  if (body.length > maxBytes) refuse(413, 'too large');
  try { const v = JSON.parse(body || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* refused below */ }
  refuse(400, 'not JSON');
}
function emailOf(value) {
  const email = String(value || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/.test(email)) refuse(400, 'not an e-mail address');
  return email;
}

const cardLink = (id, key) => `${SITE}?hotels=${id}~${key}`;
const MAILS = {
  code: (code, lang) => (lang === 'he'
    ? { subject: `${code} הוא הקוד שלך ב-RunTheTown`, text: `הקוד לכרטיס המלון ב-RunTheTown הוא ${code}\n\nהקוד תקף למשך ${CODE_MINUTES} דקות. אם לא ביקשת אותו, אפשר להתעלם מההודעה הזאת.` }
    : { subject: `${code} is your RunTheTown code`, text: `Your code for the RunTheTown hotel card is ${code}\n\nIt works for ${CODE_MINUTES} minutes. If you did not ask for it, you can ignore this message.` }),
  ready: (h, link) => (h.lang === 'he'
    ? { subject: `כרטיס RunTheTown של ${h.name} מוכן`, text: `הכרטיס של ${h.name} מוכן להדפסה:\n${link}\n\nהקישור הזה הוא שלכם בלבד: מי שמחזיק בו יכול להדפיס את הכרטיס. אורח שסורק את הקוד שעל הכרטיס מקבל מסלולי ריצה מפתח המלון.` }
    : { subject: `Your RunTheTown card for ${h.name} is ready`, text: `The card for ${h.name} is ready to print:\n${link}\n\nThis link is yours alone: whoever has it can print the card. A guest who scans the code on the card gets running routes from your front door.` }),
  waiting: (h, places, link) => ({
    subject: `RunTheTown: a hotel asks for a card (${h.name})`,
    text: [
      `A hotel card was asked for and could not be verified automatically.`,
      '',
      `Hotel name, as typed: ${h.name}`,
      `Address chosen: ${h.address || '(none)'}`,
      `The door on a map: https://www.openstreetmap.org/?mlat=${h.lat}&mlon=${h.lon}#map=18/${h.lat}/${h.lon}`,
      `Asked by (the address was confirmed with a code): ${h.email}`,
      '',
      places.length ? `Hotels the map shows within ${HOTEL_NEAR_M} m of that door:` : `The map shows no hotel within ${HOTEL_NEAR_M} m of that door.`,
      ...places.map((p) => `  ${p.name || '(no name)'} | website: ${p.website || 'none listed'} | e-mail: ${p.email || 'none listed'}`),
      '',
      `Approve or decline here (nothing happens until you press a button on that page):`,
      link,
    ].join('\n'),
  }),
};

/** Every /hotels route. `json(body, status)` and `html(page, status)` build the answer; `overpass(query)` asks the street-data servers. */
export async function hotels(request, env, url, { json, html, overpass }) {
  const now = env.now ? env.now() : Date.now();
  try {
    if (!env.DB) refuse(503, 'hotel cards are not set up');
    const path = url.pathname.replace(/\/+$/, '');
    const m = request.method;
    const ip = request.headers.get('CF-Connecting-IP') || 'local';

    if (m === 'POST' && path === '/hotels/start') {
      if (!mailReady(env)) refuse(503, 'hotel cards are not set up');
      const b = await readJson(request);
      const email = emailOf(b.email);
      const name = text(b.name, 60);
      const lat = Number(b.lat), lon = Number(b.lon);
      if (name.length < 2) refuse(400, 'no name');
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) refuse(400, 'no place');
      if (await tooMany(env, `hotel-ip:${ip}`, 10, 3600, now) || await tooMany(env, `hotel-mail:${email}`, 5, 3600, now)) refuse(429, 'too many tries');
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
      const km = [3, 5, 8, 10].includes(Number(b.km)) ? Number(b.km) : 5;
      // One request per address at a time: asking again starts over (and an approved card of
      // that address stays as it is until the new request is itself approved).
      await env.DB.prepare("DELETE FROM hotels WHERE email = ? AND status = 'unverified'").bind(email).run();
      await env.DB.prepare('INSERT INTO hotels (id, name, lat, lon, km, mode, address, email, lang, status, code_hash, code_expires, code_tries, key_hash, admin_hash, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)')
        .bind(randomId(), name, Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, km, b.mode === 'tour' ? 'tour' : 'run', text(b.address, 160), email, b.lang === 'he' ? 'he' : 'en', 'unverified', await sha256(`${email}:${code}`), now + CODE_MINUTES * 60000, '', '', now).run();
      try { await sendMail(env, email, MAILS.code(code, b.lang)); } catch { refuse(502, 'the code could not be sent'); }
      return json({ ok: true, minutes: CODE_MINUTES });
    }

    if (m === 'POST' && path === '/hotels/verify') {
      const b = await readJson(request);
      const email = emailOf(b.email);
      const code = String(b.code || '').replace(/\D/g, '');
      if (await tooMany(env, `hotel-verify:${ip}`, 40, 3600, now)) refuse(429, 'too many tries');
      const h = await env.DB.prepare("SELECT * FROM hotels WHERE email = ? AND status = 'unverified' ORDER BY created DESC").bind(email).first();
      if (!h || h.code_expires < now) refuse(410, 'the code has expired');
      if (h.code_tries >= CODE_TRIES) refuse(410, 'the code has expired');
      if ((await sha256(`${email}:${code}`)) !== h.code_hash) {
        await env.DB.prepare('UPDATE hotels SET code_tries = code_tries + 1 WHERE id = ?').bind(h.id).run();
        refuse(400, 'wrong code', { left: CODE_TRIES - h.code_tries - 1 });
      }
      // The address is theirs. Is it the hotel's own?
      const places = await hotelsOnTheMap(env, h.lat, h.lon, overpass);
      const key = randomKey();
      const admin = randomKey();
      if (verifiedByDomain(email, places)) {
        await env.DB.prepare("UPDATE hotels SET status = 'approved', how = 'domain', code_hash = NULL, key_hash = ?, admin_hash = ?, decided = ? WHERE id = ?").bind(await sha256(key), await sha256(admin), now, h.id).run();
        // The card is on the page already; the message is the way back to it another day.
        try { await sendMail(env, email, MAILS.ready(h, cardLink(h.id, key))); } catch { /* the page has shown it */ }
        return json({ status: 'approved', id: h.id, key });
      }
      await env.DB.prepare("UPDATE hotels SET status = 'pending', code_hash = NULL, key_hash = ?, admin_hash = ? WHERE id = ?").bind(await sha256(key), await sha256(admin), h.id).run();
      const owner = env.ALERT_EMAIL || env.CONTACT_EMAIL || '';
      if (owner) { try { await sendMail(env, owner, MAILS.waiting(h, places, `${url.origin}/hotels/decide?id=${h.id}&key=${admin}`)); } catch { /* it stays pending; seen in the table */ } }
      return json({ status: 'pending' });
    }

    if (m === 'GET' && path === '/hotels/card') {
      const h = await env.DB.prepare('SELECT * FROM hotels WHERE id = ?').bind(url.searchParams.get('id') || '').first();
      if (!h || !h.key_hash || (await sha256(url.searchParams.get('key') || '')) !== h.key_hash) refuse(404, 'no such card');
      return json({ status: h.status, id: h.id, name: h.name, km: h.km, mode: h.mode, address: h.address });
    }

    const place = path.match(/^\/hotels\/place\/([A-Za-z0-9]{6,20})$/);
    if (m === 'GET' && place) {
      const h = await env.DB.prepare("SELECT name, lat, lon, km, mode FROM hotels WHERE id = ? AND status = 'approved'").bind(place[1]).first();
      if (!h) refuse(404, 'no such hotel');
      return json(h);
    }

    if (path === '/hotels/decide') {
      const form = m === 'POST' ? new URLSearchParams(await request.text()) : url.searchParams;
      const h = await env.DB.prepare('SELECT * FROM hotels WHERE id = ?').bind(form.get('id') || '').first();
      if (!h || !h.admin_hash || (await sha256(form.get('key') || '')) !== h.admin_hash) return html(decidePage({ title: 'No such request', body: '<p>This link does not lead to a hotel request. It may have been used already.</p>' }), 404);
      if (m === 'POST' && h.status === 'pending') {
        const ok = form.get('ok') === '1';
        if (ok) {
          // The hotel's key to its card is set and the card sent; only then is the hotel
          // approved, so a message that could not go out leaves the request to be approved again.
          const key = randomKey();
          await env.DB.prepare('UPDATE hotels SET key_hash = ? WHERE id = ?').bind(await sha256(key), h.id).run();
          try { await sendMail(env, h.email, MAILS.ready(h, cardLink(h.id, key))); } catch {
            return html(decidePage({ title: 'Not sent', body: `<p>The card for <b>${escapeHtml(h.name)}</b> could not be sent to ${escapeHtml(h.email)} just now, so nothing was approved. Open the link from the message again in a few minutes.</p>` }), 502);
          }
          await env.DB.prepare("UPDATE hotels SET status = 'approved', how = 'owner', decided = ? WHERE id = ?").bind(now, h.id).run();
          return html(decidePage({ title: 'Approved', body: `<p><b>${escapeHtml(h.name)}</b> is approved. Its card has been sent to ${escapeHtml(h.email)}.</p>` }));
        }
        await env.DB.prepare("UPDATE hotels SET status = 'declined', decided = ? WHERE id = ?").bind(now, h.id).run();
        return html(decidePage({ title: 'Declined', body: `<p>The request for <b>${escapeHtml(h.name)}</b> is declined. No card exists and nothing was sent to ${escapeHtml(h.email)}.</p>` }));
      }
      if (h.status !== 'pending') return html(decidePage({ title: h.status === 'approved' ? 'Already approved' : 'Already declined', body: `<p>The request for <b>${escapeHtml(h.name)}</b> was ${escapeHtml(h.status)} before.</p>` }));
      const button = (ok, label) => `<form method="post" action="/hotels/decide"><input type="hidden" name="id" value="${escapeHtml(h.id)}"><input type="hidden" name="key" value="${escapeHtml(form.get('key'))}"><input type="hidden" name="ok" value="${ok}"><button class="${ok ? 'yes' : 'no'}">${label}</button></form>`;
      return html(decidePage({
        title: 'A hotel asks for a card',
        body: `<dl><dt>Hotel name</dt><dd>${escapeHtml(h.name)}</dd><dt>Address chosen</dt><dd>${escapeHtml(h.address || '(none)')}</dd><dt>Asked by</dt><dd>${escapeHtml(h.email)}</dd><dt>The door</dt><dd><a href="https://www.openstreetmap.org/?mlat=${h.lat}&mlon=${h.lon}#map=18/${h.lat}/${h.lon}" rel="noopener">See it on a map</a></dd></dl><div class="row">${button(1, 'Approve')}${button(0, 'Decline')}</div><p class="note">Approve sends the hotel its card. Decline sends nothing.</p>`,
      }));
    }
    refuse(404, 'no such route');
  } catch (err) {
    if (err instanceof Refusal) return json({ error: err.message, ...err.extra }, err.status);
    return json({ error: 'the server failed' }, 500);
  }
}

// The owner's page: plain, readable on a phone, with nothing fetched.
function decidePage({ title, body }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · RunTheTown</title><style>
body{margin:0;padding:24px 16px;background:#faf9f6;color:#111315;font:16px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}main{max-width:520px;margin:0 auto}h1{font-size:24px;letter-spacing:-.02em;margin:0 0 16px}
dl{margin:0 0 24px}dt{font-size:13px;font-weight:600;color:#646a73;margin-top:12px}dd{margin:0;font-size:17px;overflow-wrap:anywhere}.row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
button{width:100%;min-height:52px;border:0;border-radius:12px;font-family:inherit;font-size:17px;font-weight:700;cursor:pointer}.yes{background:#111315;color:#fff}.no{background:#f1f0ec;color:#b3261e}.note{font-size:13px;color:#646a73;margin-top:12px}a{color:#111315}
</style></head><body><main><h1>${escapeHtml(title)}</h1>${body}</main></body></html>`;
}
