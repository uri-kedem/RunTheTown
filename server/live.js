// A run shared live: the runner sends a link, and whoever opens it sees where the runner is.
//
// Uri's decisions (Dec 6, 2026): the runner shares by a link, sent each run with the phone's
// own share sheet (the app stores no contact); only a signed-in runner can share; when the
// run ends the link shows "finished" for two hours and then everything is erased; the page
// shows the runner's first name from the profile.
//
// What is kept, and only while a run is shared: the first name, the planned route, where the
// runner is now, the line run so far, the distance and the time. Nothing is written when a
// run is not shared. The link holds a long random id, which is all that protects it: whoever
// has the link can look, nobody else can find it.
//
// Routes:
//   POST   /account/live        {name, route, plannedKm}                 -> {id}    (signed in)
//   PUT    /account/live/<id>   {lat, lon, km, secs, state, pts}         -> {ok}    (its owner)
//   DELETE /account/live/<id>                                            -> {ok}    (its owner: erased at once)
//   GET    /live/<id>                                                    what the link shows (anyone with the link)
//
// The first three come through accounts.js, which knows who is asking; the last through
// worker.js. Erasing is done by `sweepLive`, on the proxy's ten-minute round.

/** A finished run stays on its link this long, then it is erased (his number). */
export const LIVE_FINISHED_MS = 2 * 3600000;
/** A shared run that stopped reporting (a phone switched off, an app closed) is erased after this long. */
export const LIVE_SILENT_MS = 6 * 3600000;
/** The most a request about a shared run may weigh. */
export const LIVE_MAX_BYTES = 120000;
const MAX_ROUTE_POINTS = 1500;
const MAX_TRAIL_POINTS = 1500;
const MAX_NEW_POINTS = 60; // in one report
const STATES = new Set(['running', 'paused', 'finished']);
const ID = /^[A-Za-z0-9_-]{20,40}$/;

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const round5 = (v) => Math.round(v * 1e5) / 1e5; // a metre
const point = (p) => (Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]) && Math.abs(+p[0]) <= 90 && Math.abs(+p[1]) <= 180 ? [round5(+p[0]), round5(+p[1])] : null);
const points = (list, max) => (Array.isArray(list) ? list.slice(0, max).map(point).filter(Boolean) : []);
const number = (v, max) => (Number.isFinite(+v) && +v >= 0 ? Math.min(+v, max) : 0);
// The first name only, as plain text: what the page says is running.
const firstName = (v) => String(v || '').replace(/[\u0000-\u001f<>]/g, '').trim().split(/\s+/)[0]?.slice(0, 30) || '';
// A line of more points than may be kept keeps every second one: its shape stays.
const thinned = (line, max) => { while (line.length > max) line = line.filter((_, i) => i % 2 === 0 || i === line.length - 1); return line; };

const gone = (row, now) => !row || (row.ended && now - row.ended > LIVE_FINISHED_MS) || now - row.updated > LIVE_SILENT_MS;

/**
 * The owner's routes. `read()` gives the request's JSON. Answers [body, status].
 */
export async function liveOwner(env, user, method, path, read, now) {
  if (method === 'POST' && path === '/account/live') {
    const b = await read();
    const route = thinned(points(b.route, 20000), MAX_ROUTE_POINTS);
    const id = b64url(crypto.getRandomValues(new Uint8Array(18)));
    // One shared run at a time: a new one takes the place of the last.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM live WHERE user_id = ?').bind(user.id),
      env.DB.prepare('INSERT INTO live (id, user_id, name, started, updated, ended, state, km, secs, planned_km, route, trail) VALUES (?, ?, ?, ?, ?, 0, ?, 0, 0, ?, ?, ?)')
        .bind(id, user.id, firstName(b.name), now, now, 'running', number(b.plannedKm, 1000), JSON.stringify(route), '[]'),
    ]);
    return [{ id }, 200];
  }
  const id = path.match(/^\/account\/live\/([^/]+)$/)?.[1];
  if (!id || !ID.test(id)) return [{ error: 'no such route' }, 404];
  const row = await env.DB.prepare('SELECT * FROM live WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  if (method === 'DELETE') {
    await env.DB.prepare('DELETE FROM live WHERE id = ? AND user_id = ?').bind(id, user.id).run();
    return [{ ok: true }, 200];
  }
  if (method !== 'PUT') return [{ error: 'no such route' }, 404];
  // Erased, taken over by a newer share, or finished: the app is told to stop reporting.
  if (gone(row, now) || row.ended) return [{ error: 'no such share' }, 404];
  const b = await read();
  const at = point([b.lat, b.lon]);
  const state = STATES.has(b.state) ? b.state : 'running';
  let trail = [];
  try { trail = JSON.parse(row.trail || '[]'); } catch { /* starts again */ }
  trail = thinned(trail.concat(points(b.pts, MAX_NEW_POINTS)), MAX_TRAIL_POINTS);
  await env.DB.prepare('UPDATE live SET updated = ?, ended = ?, state = ?, lat = ?, lon = ?, km = ?, secs = ?, trail = ? WHERE id = ?')
    .bind(now, state === 'finished' ? now : 0, state, at ? at[0] : row.lat, at ? at[1] : row.lon, number(b.km, 1000), Math.round(number(b.secs, 7 * 86400)), JSON.stringify(trail), id).run();
  return [{ ok: true }, 200];
}

/**
 * What the link shows, for anyone who has it. Answers [body, status]: 404 for a link that
 * never was or has been erased, with nothing to tell the two apart.
 */
export async function liveView(env, id, now) {
  if (!env.DB) return [{ error: 'not set up' }, 503];
  if (!ID.test(id || '')) return [{ error: 'no such share' }, 404];
  const row = await env.DB.prepare('SELECT * FROM live WHERE id = ?').bind(id).first();
  if (gone(row, now)) return [{ error: 'no such share' }, 404];
  const parse = (text) => { try { return JSON.parse(text || '[]'); } catch { return []; } };
  return [{
    name: row.name || '',
    state: row.state,
    started: row.started,
    updated: row.updated,
    ended: row.ended || 0,
    now, // the server's clock, so the page can say "20 seconds ago" whatever the viewer's clock says
    at: row.lat == null ? null : [row.lat, row.lon],
    km: row.km || 0,
    secs: row.secs || 0,
    plannedKm: row.planned_km || 0,
    route: parse(row.route),
    trail: parse(row.trail),
  }, 200];
}

/** Erases what is due: runs finished two hours ago, and runs that fell silent. */
export async function sweepLive(env, now) {
  if (!env.DB) return;
  await env.DB.prepare('DELETE FROM live WHERE (ended > 0 AND ended < ?) OR updated < ?').bind(now - LIVE_FINISHED_MS, now - LIVE_SILENT_MS).run();
}
