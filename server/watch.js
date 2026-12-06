// The search watch. Every ten minutes (a Cron Trigger, wrangler.toml) the proxy asks the
// search service a question of its own and counts whether it was answered; once a week it
// writes the owner one message with the count. On Dec 4, 2026 search failed all evening
// during a demo and nothing recorded it; this is the record, and the weekly look at it.
//
// It began (Dec 6, 2026) as an alarm that wrote at once when two checks in a row failed, and
// again when search was back. In its first hour that was three messages, and Uri asked for
// one a week instead: "how many tests have failed total and the average". The service turns
// the proxy away often enough (two of the first four checks) that an alarm per failure is
// noise; the app has other ways to an answer (js/services.js, js/cities.js).
//
// The question is the proxy's own (a well-known street, taken in turn from a short list):
// nothing a runner typed is in it, and nothing about a runner is in the message.
//
// A check is three tries a few seconds apart, and fails when none was answered. Every check
// is counted in the hourly tally (table `health`, route "watch": "ok", "ok on try 2",
// "failed: upstream 521"), which is what the weekly message adds up.
//
// Settings: DB (the tables `health` and `watch` of schema.sql), the mail service of
// accounts.js (MAIL_FROM, RESEND_API_KEY), and where to write: ALERT_EMAIL, else CONTACT_EMAIL.

import { sendMail, mailReady } from './accounts.js';

const QUESTIONS = ['Rothschild Boulevard Tel Aviv', 'Oxford Street London', 'Unter den Linden Berlin', 'Rue de Rivoli Paris', 'Broadway New York', 'Herzl Street Haifa'];
// One check: a try, and two more after these pauses when it was turned away.
const TRY_PAUSES_MS = [0, 4000, 8000];
const TRY_WAIT_MS = 5000;
export const WATCH_EVERY_MIN = 10;
// The owner reads the message where he lives, at the start of his week: Sunday morning.
const OWNER_TIMEZONE = 'Asia/Jerusalem';
const REPORT_DAY = 'Sun';
const REPORT_HOUR = 8;
const DAY_MS = 86400000;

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
const hourOf = (ms) => new Date(ms).toISOString().slice(0, 13); // '2026-12-06T18', as the tally writes it
const count = (n) => Number(n).toLocaleString('en-US');

// Is it the owner's Sunday morning (or later that day)?
function reportDay(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: OWNER_TIMEZONE, weekday: 'short', hour: '2-digit', hour12: false }).formatToParts(new Date(now));
  const part = (type) => parts.find((p) => p.type === type)?.value;
  return part('weekday') === REPORT_DAY && Number(part('hour')) >= REPORT_HOUR;
}

/** The week's message, from the tally rows [{ outcome, n }] of the checks between two times. */
export function weeklyMail(rows, from, to) {
  const tests = rows.reduce((sum, r) => sum + r.n, 0);
  const failures = rows.filter((r) => r.outcome.startsWith('failed'));
  const failed = failures.reduce((sum, r) => sum + r.n, 0);
  const days = Math.max((to - from) / DAY_MS, 1 / 24);
  const perDay = (failed / days).toFixed(1);
  const share = tests ? ((100 * failed) / tests).toFixed(1) : '0.0';
  const why = failures.sort((a, b) => b.n - a.n).map((r) => `${r.outcome.replace(/^failed:\s*/, '')} (${count(r.n)})`).join(', ');
  const lines = [
    `The proxy's test searches from ${clock(from)} to ${clock(to)} (Israel time):`,
    '',
    `Tests made: ${count(tests)} (one every ${WATCH_EVERY_MIN} minutes)`,
    `Failed in total: ${count(failed)} (${share}% of them)`,
    `Average: ${perDay} failed a day`,
  ];
  if (why) lines.push('', `What the search service said when a test failed: ${why}.`);
  if (!tests) lines.push('', 'No test was recorded. The tests themselves may have stopped: tell Claude.');
  lines.push('', 'A failed test means the search service gave the proxy no answer in three tries. The app then asks the service directly and finds cities from its own lists, so runners may not have noticed.');
  return { subject: `RunTheTown search tests: ${count(failed)} of ${count(tests)} failed this week`, text: lines.join('\n') };
}

// The weekly message, when it is due: on the owner's Sunday morning, a week after the last
// one (and whatever the day once more than eight days have gone by, so a Sunday the mail
// service was down is made up for). The row "report" of the table `watch` holds when the
// last one went out; the first round ever only writes that row, so the first message comes
// after a week of counting, not at once. Counted are the whole hours since the last
// message: every hour of the tally lands in exactly one message.
async function weeklyReport(env, now) {
  const row = await env.DB.prepare('SELECT checked FROM watch WHERE service = ?1').bind('report').first();
  const mark = () => env.DB.prepare('INSERT INTO watch (service, checked) VALUES (?1, ?2) ON CONFLICT (service) DO UPDATE SET checked = ?2').bind('report', now).run();
  if (!row) { await mark(); return false; }
  const since = now - row.checked;
  if (!((reportDay(now) && since > 6 * DAY_MS) || since > 8 * DAY_MS)) return false;
  const to = env.ALERT_EMAIL || env.CONTACT_EMAIL || '';
  if (!to || !mailReady(env)) return false;
  const { results = [] } = await env.DB.prepare("SELECT outcome, SUM(n) AS n FROM health WHERE route = 'watch' AND hour >= ?1 AND hour < ?2 GROUP BY outcome").bind(hourOf(row.checked), hourOf(now)).all();
  // A message that could not be sent leaves the row as it was: the next round tries again.
  try { await sendMail(env, to, weeklyMail(results, row.checked, now)); } catch { return false; }
  await mark();
  return true;
}

/**
 * One round: check the search service, count the outcome in the tally (`tally(outcome)`,
 * route "watch"), and send the weekly message when it is due. Returns what happened, for
 * the tests: { ok, sent } with sent true when the weekly message went out.
 */
export async function watchSearch(env, { photon, agent, tally = () => {}, now = Date.now() }) {
  if (!env.DB) return null;
  const pause = env.watchPause || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const result = await checkSearch({ photon, agent, pause, now });
  tally(result.ok ? (result.tries > 1 ? `ok on try ${result.tries}` : 'ok') : `failed: ${result.why}`);
  const sent = await weeklyReport(env, now);
  return { ok: result.ok, sent };
}
