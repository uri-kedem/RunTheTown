// The search alarm. Every ten minutes (a Cron Trigger, wrangler.toml) the proxy asks the
// search service a question of its own and writes to the owner when the answer stops
// coming, and once more when it is back. On Dec 4, 2026 search failed all evening during a
// demo and nobody knew until the person demonstrating saw it; this is what tells us first.
//
// The question is the proxy's own (a well-known street, taken in turn from a short list):
// nothing a runner typed is in it, and nothing about a runner is in the message.
//
// What a failed check means, and what it does not: the search service turns away a share of
// what comes from Cloudflare's addresses, where this runs, so one refusal is ordinary. A
// check is three tries a few seconds apart, and the message goes out only when two checks
// in a row had no answer at all: the proxy's way to the search service has then been shut
// for some twenty minutes. Phones ask the service directly when the proxy fails
// (js/services.js, firstAnswer), so runners may still be served; the message says so.
//
// Settings: DB (the table `watch` of schema.sql), the mail service of accounts.js
// (MAIL_FROM, RESEND_API_KEY), and where to write: ALERT_EMAIL, else CONTACT_EMAIL.

import { sendMail, mailReady } from './accounts.js';

const QUESTIONS = ['Rothschild Boulevard Tel Aviv', 'Oxford Street London', 'Unter den Linden Berlin', 'Rue de Rivoli Paris', 'Broadway New York', 'Herzl Street Haifa'];
// One check: a try, and two more after these pauses when it was turned away.
const TRY_PAUSES_MS = [0, 4000, 8000];
const TRY_WAIT_MS = 5000;
// How many checks in a row must fail before the owner is written to.
const FAILS_TO_ALARM = 2;
export const WATCH_EVERY_MIN = 10;
// The owner reads the times in the message where he lives.
const OWNER_TIMEZONE = 'Asia/Jerusalem';

/** One check of the search service: { ok, tries, why } (`why` when it failed, in a few words). */
async function checkSearch({ photon, agent, pause, now }) {
  const question = QUESTIONS[Math.floor(now / (WATCH_EVERY_MIN * 60000)) % QUESTIONS.length];
  let why = 'unreachable';
  let tries = 0;
  for (const wait of TRY_PAUSES_MS) {
    if (wait) await pause(wait);
    tries++;
    try {
      const res = await fetch(`${photon}?q=${encodeURIComponent(question)}&limit=1`, { signal: AbortSignal.timeout(TRY_WAIT_MS), headers: { Accept: 'application/json', 'User-Agent': agent } });
      if (!res.ok) { why = `upstream ${res.status}`; continue; }
      const data = await res.json();
      if (data?.features?.length) return { ok: true, tries, why: '' };
      why = 'answered with no place'; // it is up, and does not know a street every map has
    } catch (err) {
      why = err?.name === 'TimeoutError' ? 'did not answer in time' : 'unreachable';
    }
  }
  return { ok: false, tries, why };
}

const clock = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: OWNER_TIMEZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const MAILS = {
  // Sent once, the first time the alarm runs: it shows that a message can reach the owner.
  on: (result) => ({
    subject: 'RunTheTown: the search alarm is on',
    text: `From now on RunTheTown's proxy asks the search service a test question every ${WATCH_EVERY_MIN} minutes.\n\n${result.ok ? 'The first one was answered.' : `The first one was not answered (${result.why}).`}\n\nYou get a message like this one when ${FAILS_TO_ALARM} checks in a row get no answer, and one more when search answers again. Nothing else is sent.`,
  }),
  down: (since, result) => ({
    subject: 'RunTheTown: search is not answering the proxy',
    text: `The proxy's test search has had no answer ${FAILS_TO_ALARM} times in a row, since ${clock(since)} (Israel time).\n\nWhat the search service said: ${result.why}.\n\nWhat runners see: the app asks the search service directly when the proxy fails, and finds cities from the phone, so search may still work for them. One street search on your phone, on mobile data, tells you.\n\nYou get one more message when the test search is answered again.`,
  }),
  back: (since, now) => ({
    subject: 'RunTheTown: search is answering again',
    text: `The proxy's test search was answered at ${clock(now)} (Israel time). It had gone without an answer since ${clock(since)}.`,
  }),
};

/**
 * One round of the alarm: check, count the outcome in the tally, and write to the owner when
 * the state changed. `tally(outcome)` is the proxy's hourly count (route "watch"). Returns
 * what happened, for the tests: { ok, fails, sent } with sent 'on' | 'down' | 'back' | ''.
 */
export async function watchSearch(env, { photon, agent, tally = () => {}, now = Date.now() }) {
  if (!env.DB) return null;
  const pause = env.watchPause || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const result = await checkSearch({ photon, agent, pause, now });
  tally(result.ok ? (result.tries > 1 ? `ok on try ${result.tries}` : 'ok') : `failed: ${result.why}`);

  const row = await env.DB.prepare('SELECT fails, since, alarmed FROM watch WHERE service = ?1').bind('search').first();
  let fails = row?.fails || 0;
  let since = row?.since || 0;
  let alarmed = row?.alarmed || 0;
  const to = env.ALERT_EMAIL || env.CONTACT_EMAIL || '';
  // A message that could not be sent leaves the state as it was, so the next round tries again.
  const send = async (mail) => {
    if (!to || !mailReady(env)) return false;
    try { await sendMail(env, to, mail); return true; } catch { return false; }
  };

  let sent = '';
  if (!row) {
    // The first round ever says the alarm is on. When that message could not go out although
    // the mail service is set up, nothing is written down and the next round is the first again.
    if (await send(MAILS.on(result))) sent = 'on';
    else if (to && mailReady(env)) return { ok: result.ok, fails: 0, sent: '' };
  }
  if (result.ok) {
    if (alarmed && (await send(MAILS.back(since, now)))) { alarmed = 0; sent = 'back'; }
    fails = 0;
    if (!alarmed) since = 0;
  } else {
    if (!fails) since = now;
    fails++;
    if (fails >= FAILS_TO_ALARM && !alarmed && (await send(MAILS.down(since, result)))) { alarmed = 1; sent = 'down'; }
  }
  await env.DB.prepare('INSERT INTO watch (service, fails, since, alarmed, checked) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (service) DO UPDATE SET fails = ?2, since = ?3, alarmed = ?4, checked = ?5').bind('search', fails, since, alarmed, now).run();
  return { ok: result.ok, fails, sent };
}
