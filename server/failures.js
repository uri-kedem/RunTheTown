// "No route here": an anonymous note that planning failed at a place, sent only when the
// runner taps to send it (roadmap, Nov 14, 2026: "an opt-in, anonymous 'route failed here'
// report"). Without it nobody knows where the planner comes up empty: the runner sees "no
// route", closes the app, and the place stays broken.
//
// What a note holds: where (to about a hundred metres), the distance and kind of run asked
// for, the landscape wishes, what the planner said, the app's build and language. No name,
// no account, no address of the phone, nothing typed by the runner; it cannot be tied to a
// person, and it is kept ninety days.
//
// Routes:
//   POST /failure   {lat, lon, km, mode, shape, prefs, reason, build, lang}   -> {ok}
// Read by the owner with:
//   npx wrangler d1 execute runthetown --remote --command "SELECT * FROM failures ORDER BY at DESC LIMIT 50"

const KEEP_DAYS = 90;
const word = (v, max = 24) => String(v ?? '').toLowerCase().replace(/[^a-z0-9 _:,.-]/g, '').trim().slice(0, max);

/** Takes one note. Answers [body, status]. `ip` is used for the limit alone and is not kept. */
export async function failureNote(env, body, ip, now) {
  if (!env.DB) return [{ error: 'not set up' }, 503];
  const lat = Number(body?.lat), lon = Number(body?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [{ error: 'no place' }, 400];
  // A phone that sends note after note is held to twenty an hour: counted by a key that
  // lasts the hour, in the limits table, and never written beside a note.
  const key = `failure:${ip}`;
  const row = await env.DB.prepare('SELECT start, n FROM limits WHERE key = ?').bind(key).first();
  if (row && now - row.start <= 3600000 && row.n >= 20) return [{ error: 'too many' }, 429];
  if (!row || now - row.start > 3600000) await env.DB.prepare('INSERT INTO limits (key, start, n) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET start = excluded.start, n = 1').bind(key, now).run();
  else await env.DB.prepare('UPDATE limits SET n = n + 1 WHERE key = ?').bind(key).run();
  const km = Number(body.km);
  await env.DB.prepare('INSERT INTO failures (at, lat, lon, km, mode, shape, prefs, reason, build, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(now, Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, Number.isFinite(km) && km > 0 && km < 500 ? Math.round(km * 10) / 10 : 0,
      word(body.mode, 8), word(body.shape, 12), word(body.prefs, 60), word(body.reason, 80), word(body.build, 12), word(body.lang, 5)).run();
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM failures WHERE at < ?').bind(now - KEEP_DAYS * 86400000).run();
  return [{ ok: true }, 200];
}
