// Hotel cards (server/hotels.js): a hotel proves it is the hotel before it gets a card.
// Driven in Node over a real SQLite database (the tables of server/schema.sql), with a list
// in place of the mail service and a stand-in for what the map shows at a hotel's door.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { hotels, siteDomain, verifiedByDomain } from '../server/hotels.js';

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

let clock = Date.parse('2026-12-07T08:00:00Z');
const outbox = [];
let mailWorks = true;
const DB = d1();
// What the map shows at the door: the Grand, with its own website.
let onTheMap = [{ name: 'Grand Hotel', website: 'https://www.grandhotel.example/rooms', email: '' }];
const env = {
  DB, now: () => clock, CONTACT_EMAIL: 'owner@example.org',
  sendMail: async (to, mail) => { if (!mailWorks) throw new Error('mail down'); outbox.push({ to, ...mail }); },
  hotelsOnTheMap: async () => onTheMap,
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const html = (page, status = 200) => new Response(page, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const call = async (method, path, { body, form, ip = '203.0.113.5' } = {}) => {
  const init = { method, headers: { 'CF-Connecting-IP': ip } };
  if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
  if (form) { init.body = new URLSearchParams(form).toString(); init.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  const url = new URL(`https://proxy.test${path}`);
  const res = await hotels(new Request(url, init), env, url, { json, html, overpass: null });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* a page */ }
  return { status: res.status, data, text };
};
const codeIn = (mail) => mail.text.match(/\b(\d{6})\b/)?.[1];
const REQUEST = { name: 'Grand Hotel', lat: 32.08959123, lon: 34.77082456, address: 'Ha-Yarkon St 205, Tel Aviv', km: 8, mode: 'tour', lang: 'en' };
const rows = (where = '1=1') => DB.raw.prepare(`SELECT * FROM hotels WHERE ${where}`).all();

// Web domains.
{
  check(siteDomain('https://www.grandhotel.example/rooms') === 'grandhotel.example' && siteDomain('Reception@Mail.GrandHotel.example') === 'grandhotel.example', 'a website and an e-mail address of one hotel share a domain');
  check(siteDomain('http://grand.co.il') === 'grand.co.il' && siteDomain('desk@rooms.grand.co.uk') === 'grand.co.uk' && siteDomain('nothing') === '', 'also where a country puts "co" before its letters');
  const map = [{ name: 'Grand', website: 'https://www.grandhotel.example', email: 'info@grand-mail.example' }];
  check(verifiedByDomain('desk@grandhotel.example', map) && verifiedByDomain('x@grand-mail.example', map), 'an address at the hotel\'s own website, or at the domain of the e-mail the map lists, verifies it');
  check(!verifiedByDomain('grandhotel@gmail.com', [{ name: 'Grand', website: '', email: 'grandhotel@gmail.com' }]) && !verifiedByDomain('me@booking.com', [{ name: 'Grand', website: 'https://www.booking.com/hotel/grand' }]), 'a free mail address never does, nor one at a booking site the hotel is listed on');
  check(!verifiedByDomain('desk@otherhotel.example', map) && !verifiedByDomain('desk@grandhotel.example', []), 'nor an address at another domain, nor any address where the map shows no hotel');
}

// What is refused at the door.
{
  check((await call('POST', '/hotels/start', { body: { ...REQUEST, email: 'not an address' } })).status === 400, 'something that is not an address is refused');
  check((await call('POST', '/hotels/start', { body: { ...REQUEST, name: ' ', email: 'a@grandhotel.example' } })).status === 400 && (await call('POST', '/hotels/start', { body: { ...REQUEST, lat: 'x', email: 'a@grandhotel.example' } })).status === 400, 'so is a request with no name, or no place');
  check(outbox.length === 0 && rows().length === 0, 'and nothing is sent or kept for it');
}

// A hotel that verifies itself: an address at its own website.
let grand;
{
  const start = await call('POST', '/hotels/start', { body: { ...REQUEST, email: ' Desk@GrandHotel.example ' } });
  const mail = outbox.at(-1);
  check(start.status === 200 && mail.to === 'desk@grandhotel.example' && /^\d{6}$/.test(codeIn(mail)) && !JSON.stringify(start.data).includes(codeIn(mail)), 'a code goes to the address, and only there');
  check(rows()[0].status === 'unverified' && !JSON.stringify(rows()).includes(codeIn(mail)), 'the request waits unverified, and the code itself is not kept');
  const before = await call('GET', `/hotels/place/${rows()[0].id}`);
  check(before.status === 404, 'before the code is typed there is no hotel to open');
  const wrong = await call('POST', '/hotels/verify', { body: { email: 'desk@grandhotel.example', code: codeIn(mail) === '000000' ? '111111' : '000000' } });
  check(wrong.status === 400 && wrong.data.left === 4, 'a wrong code: four tries left');
  const ok = await call('POST', '/hotels/verify', { body: { email: 'DESK@grandhotel.example', code: ` ${codeIn(mail).slice(0, 3)} ${codeIn(mail).slice(3)}` } });
  grand = ok.data;
  check(ok.status === 200 && grand.status === 'approved' && /^[A-Za-z0-9]{10}$/.test(grand.id) && grand.key.length >= 30, 'the right code from an address at the hotel\'s own website: approved at once');
  check(rows()[0].how === 'domain' && !JSON.stringify(rows()).includes(grand.key), 'approved by its domain; only a hash of its key is kept');
  const ready = outbox.at(-1);
  check(ready.to === 'desk@grandhotel.example' && ready.text.includes(`https://runthetown.app/?hotels=${grand.id}~${grand.key}`) && !outbox.some((m) => m.to === 'owner@example.org'), 'the hotel gets the link to its card; the owner is not troubled');
  const again = await call('POST', '/hotels/verify', { body: { email: 'desk@grandhotel.example', code: codeIn(mail) } });
  check(again.status === 410, 'a code works once');
}

// The card, and what a guest's phone gets.
{
  const card = await call('GET', `/hotels/card?id=${grand.id}&key=${grand.key}`);
  check(card.status === 200 && card.data.status === 'approved' && card.data.name === 'Grand Hotel' && card.data.km === 8 && card.data.mode === 'tour', 'the hotel opens its card with its key');
  check((await call('GET', `/hotels/card?id=${grand.id}&key=wrong`)).status === 404 && (await call('GET', `/hotels/card?id=${grand.id}`)).status === 404, 'nobody opens it without the key');
  const place = await call('GET', `/hotels/place/${grand.id}`);
  check(place.status === 200 && place.data.name === 'Grand Hotel' && place.data.lat === 32.08959 && place.data.lon === 34.77082 && place.data.km === 8 && place.data.mode === 'tour', 'a guest\'s phone gets the name, the door, the distance and the kind of run');
  check(!('email' in place.data) && !JSON.stringify(place.data).includes('grandhotel.example'), 'and nothing of who asked for the card');
  check((await call('GET', '/hotels/place/NoSuchHotel')).status === 404, 'a number that is no hotel opens nothing');
}

// A hotel that cannot verify itself: it waits for the owner.
let inn;
{
  clock += 120000;
  await call('POST', '/hotels/start', { body: { ...REQUEST, name: 'Sea Inn <script>', email: 'seainn@gmail.com', km: 99, mode: 'x' } });
  const code = codeIn(outbox.at(-1));
  const res = await call('POST', '/hotels/verify', { body: { email: 'seainn@gmail.com', code } });
  inn = rows("email = 'seainn@gmail.com'")[0];
  check(res.status === 200 && res.data.status === 'pending' && !('key' in res.data) && !('id' in res.data), 'a free mail address proves nothing about a hotel: the request waits, and no card is handed out');
  check(inn.status === 'pending' && inn.name === 'Sea Inn script' && inn.km === 5 && inn.mode === 'run', 'what was typed is kept as plain text, with the distance and kind kept to what the app offers');
  check((await call('GET', `/hotels/place/${inn.id}`)).status === 404, 'a waiting hotel opens nothing for a guest');
  const toOwner = outbox.at(-1);
  const link = toOwner.text.match(/https:\/\/proxy\.test\/hotels\/decide\?id=[A-Za-z0-9]+&key=[\w-]+/)?.[0];
  check(toOwner.to === 'owner@example.org' && /Sea Inn/.test(toOwner.text) && /seainn@gmail\.com/.test(toOwner.text) && /Grand Hotel \| website: https:\/\/www\.grandhotel\.example/.test(toOwner.text) && !!link, 'the owner is written to, with who asks, where, and what the map shows there');
  const page = await call('GET', link.replace('https://proxy.test', ''));
  check(page.status === 200 && /Approve/.test(page.text) && /Decline/.test(page.text) && /Sea Inn script/.test(page.text) && !/<script>/.test(page.text), 'the link opens a page with Approve and Decline');
  check(rows("email = 'seainn@gmail.com'")[0].status === 'pending', 'opening the page decides nothing (a mail scanner that follows links approves no one)');
  const bad = await call('GET', `/hotels/decide?id=${inn.id}&key=guess`);
  check(bad.status === 404, 'the page does not open without the owner\'s key');
  const params = Object.fromEntries(new URL(link).searchParams);
  mailWorks = false;
  const unsent = await call('POST', '/hotels/decide', { form: { ...params, ok: '1' } });
  check(unsent.status === 502 && rows("email = 'seainn@gmail.com'")[0].status === 'pending', 'approved while the mail service is down: nothing is approved, to be done again');
  mailWorks = true;
  const yes = await call('POST', '/hotels/decide', { form: { ...params, ok: '1' } });
  const sent = outbox.at(-1);
  const key = sent.text.match(/\?hotels=[A-Za-z0-9]+~([\w-]+)/)?.[1];
  check(yes.status === 200 && /is approved/.test(yes.text) && sent.to === 'seainn@gmail.com' && !!key, 'Approve: the hotel is sent the link to its card');
  check(rows("email = 'seainn@gmail.com'")[0].how === 'owner' && (await call('GET', `/hotels/place/${inn.id}`)).status === 200 && (await call('GET', `/hotels/card?id=${inn.id}&key=${key}`)).status === 200, 'and from then on its code opens routes and its key opens the card');
  const twice = await call('POST', '/hotels/decide', { form: { ...params, ok: '0' } });
  check(/Already approved/.test(twice.text) && rows("email = 'seainn@gmail.com'")[0].status === 'approved', 'a decision is made once');
}

// Declined, and the limits.
{
  clock += 120000;
  onTheMap = [];
  await call('POST', '/hotels/start', { body: { ...REQUEST, name: 'Nobody Hotel', email: 'someone@nowhere.example' } });
  await call('POST', '/hotels/verify', { body: { email: 'someone@nowhere.example', code: codeIn(outbox.at(-1)) } });
  const toOwner = outbox.at(-1);
  check(/shows no hotel within/.test(toOwner.text), 'where the map shows no hotel at all, the owner is told so');
  const params = Object.fromEntries(new URL(toOwner.text.match(/https:\/\/proxy\.test\/hotels\/decide\?\S+/)[0]).searchParams);
  const before = outbox.length;
  const no = await call('POST', '/hotels/decide', { form: { ...params, ok: '0' } });
  const row = rows("email = 'someone@nowhere.example'")[0];
  check(/declined/.test(no.text) && row.status === 'declined' && outbox.length === before && (await call('GET', `/hotels/place/${row.id}`)).status === 404, 'Decline: no card, nothing sent, nothing opens');

  let last;
  for (let i = 0; i < 6; i++) last = await call('POST', '/hotels/start', { body: { ...REQUEST, email: 'again@grandhotel.example' }, ip: '203.0.113.77' });
  check(last.status === 429, 'one address cannot be sent code after code');
  const mails = outbox.length;
  mailWorks = false;
  const down = await call('POST', '/hotels/start', { body: { ...REQUEST, email: 'later@grandhotel.example' }, ip: '203.0.113.78' });
  mailWorks = true;
  check(down.status === 502 && outbox.length === mails, 'a code that could not be sent is said so');
  const none = await hotels(new Request('https://proxy.test/hotels/place/x'), { ...env, DB: undefined }, new URL('https://proxy.test/hotels/place/abcdefgh'), { json, html });
  check(none.status === 503, 'without a database, hotel cards answer "not set up"');
}

// Through the proxy itself (worker.js), as a browser sends it. The owner's page is served
// with "no referrer", so the browser posts its buttons with the Origin "null": refusing
// that (as the first version did) left every request waiting for ever.
{
  const { default: worker } = await import('../server/worker.js');
  clock += 3600000;
  onTheMap = [];
  await call('POST', '/hotels/start', { body: { ...REQUEST, name: 'Harbour Rooms', email: 'desk@harbour-mail.example' }, ip: '203.0.113.90' });
  await call('POST', '/hotels/verify', { body: { email: 'desk@harbour-mail.example', code: codeIn(outbox.at(-1)) }, ip: '203.0.113.90' });
  const params = Object.fromEntries(new URL(outbox.at(-1).text.match(/https:\/\/proxy\.test\/hotels\/decide\?\S+/)[0]).searchParams);
  const post = (origin) => worker.fetch(new Request('https://proxy.test/hotels/decide', {
    method: 'POST', body: new URLSearchParams({ ...params, ok: '1' }).toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(origin ? { Origin: origin } : {}) },
  }), { ...env, ALLOWED_ORIGINS: 'https://runthetown.app' });
  const other = await post('https://elsewhere.example');
  const otherText = await other.text();
  check(other.status === 403 && /<h1/.test(otherText) && rows("email = 'desk@harbour-mail.example'")[0].status === 'pending', 'a form posted from another site decides nothing, and says so on a readable page');
  const real = await post('null');
  check(real.status === 200 && /is approved/.test(await real.text()) && rows("email = 'desk@harbour-mail.example'")[0].status === 'approved', 'the owner\'s own button, which a browser posts with the Origin "null", approves');
}

console.log(failures ? `\n${failures} hotel test(s) FAILED` : '\nAll hotel tests passed');
process.exit(failures ? 1 : 0);
