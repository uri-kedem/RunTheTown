// A run shared live, the app's side (the server's is server/live.js, which says what Uri
// decided on Dec 6, 2026): the runner sends a link, and whoever opens it sees the run.
//
// Two halves. `LiveShare` is the runner's: it opens the share, then reports where the
// runner is every few seconds for as long as the run lasts, and says when it ends. The
// rest is the contact's: `sharedRun` reads what a link shows, and `sharedRunStatus` says
// how to word it. Nothing here runs unless a signed-in runner chose to share that run.

import { haversine } from './geo.js';
import { PROXY } from './services.js';

/** Where the link leads: the website, which shows the run in the app's own map. */
export const SHARE_SITE = 'https://runthetown.app/';
// How often the runner's position is reported, and the least a point of the line run adds.
const SHARE_EVERY_MS = 15000;
const SHARE_POINT_M = 8;
// After a report that did not get through, the next one is tried this soon.
const SHARE_RETRY_MS = 5000;
// The most points sent in one report (the server takes no more), and kept waiting while
// the phone has no connection (a long tunnel: the line is thinned, not lost).
const SHARE_REPORT_POINTS = 60;
const SHARE_WAITING_POINTS = 900;
/** A running runner not heard from for this long is shown as "last seen", not as running. */
export const SHARE_SILENT_S = 90;

/** The link a contact opens for the share `id`. */
export const shareLink = (id, site = SHARE_SITE) => `${site}?live=${encodeURIComponent(id)}`;
/** The share id in a page address ("?live=…"), or '' when it has none. */
export function shareIdIn(search) {
  const id = new URLSearchParams(search || '').get('live') || '';
  return /^[A-Za-z0-9_-]{20,40}$/.test(id) ? id : '';
}

/**
 * One run being shared. `account` is the signed-in Account (its `api` talks to the server);
 * `onOver(why)` is called when the server no longer takes reports for this share ('gone':
 * it was erased or a newer share took its place; 'signedout').
 */
export class LiveShare {
  constructor({ account, now = () => Date.now(), every = SHARE_EVERY_MS, onOver = () => {}, onQuiet = () => {} }) {
    this.account = account;
    this.now = now;
    this.every = every;
    this.onOver = onOver;
    this.onQuiet = onQuiet; // called when reports stop getting through, and again when they do
    this.failed = 0; // reports in a row that did not get through
    this.id = '';
    this.waiting = []; // points of the line run not yet reported
    this.reported = null; // the last point the server has
    this.last = null; // the latest { lat, lon, km, secs, state }
    this.sentAt = 0;
    this.sentState = '';
    this.sending = null;
    this.over = false;
  }

  /** Is this run being shared right now? */
  get active() { return !!this.id && !this.over; }
  get link() { return this.id ? shareLink(this.id) : ''; }
  /** Two reports in a row did not get through: whoever follows sees an old place. */
  get quiet() { return this.active && this.failed >= 2; }

  /**
   * Opens the share and returns its link. `name`: the runner's name as in the profile (the
   * server keeps the first name); `route`: the planned line, [[lat, lon], ...]. Throws the
   * account's error when it cannot be opened (not signed in, no connection).
   */
  async start({ name = '', route = [], plannedKm = 0 } = {}) {
    const answer = await this.account.api('POST', '/account/live', { name, route: route.map((p) => [p[0], p[1]]), plannedKm });
    this.id = answer.id;
    this.over = false;
    this.waiting = [];
    this.sentAt = 0;
    this.sentState = '';
    return this.link;
  }

  /**
   * Where the runner is now: called at every position and every second of the run. A report
   * goes to the server when one is due (every few seconds, and at once when the run is
   * paused, goes on or ends). Returns the promise of the report under way, or null.
   */
  note({ lat, lon, km = 0, secs = 0, state = 'running' } = {}) {
    if (!this.active) return null;
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      const tail = this.waiting[this.waiting.length - 1] || this.reported;
      if (!tail || haversine(tail[0], tail[1], lat, lon) >= SHARE_POINT_M) {
        this.waiting.push([lat, lon]);
        // No connection for a long while: every second waiting point is let go, the shape stays.
        if (this.waiting.length > SHARE_WAITING_POINTS) this.waiting = this.waiting.filter((_, i) => i % 2 === 0 || i === this.waiting.length - 1);
      }
      this.last = { ...(this.last || {}), lat, lon };
    }
    this.last = { ...(this.last || {}), km, secs, state };
    const due = this.now() - this.sentAt >= this.every || state !== this.sentState || this.waiting.length > SHARE_REPORT_POINTS;
    return due ? this.report() : this.sending;
  }

  // One report at a time; what could not be sent waits for the next.
  report() {
    if (this.sending || !this.active || !this.last) return this.sending;
    const pts = this.waiting.slice(0, SHARE_REPORT_POINTS);
    const what = { ...this.last, pts };
    this.sentAt = this.now();
    this.sending = this.account.api('PUT', `/account/live/${this.id}`, what).then(() => {
      this.waiting = this.waiting.slice(pts.length);
      if (pts.length) this.reported = pts[pts.length - 1];
      this.sentState = what.state;
      if (this.failed >= 2) { this.failed = 0; this.onQuiet(false); }
      this.failed = 0;
      if (what.state === 'finished') this.over = true;
      return true;
    }, (err) => {
      // The server has no such share any more, or no longer knows this phone: it is over.
      if (err?.status === 404 || err?.status === 401) { this.over = true; this.onOver(err.status === 401 ? 'signedout' : 'gone'); }
      // Anything else (no connection, a busy server): the next report carries it, and that
      // one comes sooner than usual, so the link catches up soon after the phone is in reach.
      this.sentAt = this.now() - this.every + SHARE_RETRY_MS;
      if (!this.over && ++this.failed === 2) this.onQuiet(true);
      return false;
    }).finally(() => { this.sending = null; });
    return this.sending;
  }

  /**
   * The run has ended: the link then says "finished" (for two hours, then the server erases
   * it). Tried a few times, a moment apart, since the phone may be between networks.
   */
  async finish(at = {}, { tries = 4, pause = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    if (!this.active) return false;
    this.last = { ...(this.last || {}), ...at, state: 'finished' };
    for (let n = 0; n < tries && this.active; n++) {
      if (this.sending) await this.sending;
      if (!this.active) break;
      if (await this.report()) break;
      if (n < tries - 1) await pause(2000);
    }
    const done = this.over;
    this.over = true; // whatever happened, this phone reports no more
    return done;
  }

  /** The runner stops sharing: the server erases the run at once and the link stops. */
  async stop() {
    if (!this.id) return;
    const id = this.id;
    this.over = true;
    try { await this.account.api('DELETE', `/account/live/${id}`); } catch { /* the server erases a silent share by itself */ }
  }
}

/**
 * What a link shows, from the server: { name, state, started, updated, ended, now, at,
 * km, secs, plannedKm, route, trail }. Throws an error with `status` 404 for a link that
 * is over or never was, 0 when the server could not be reached.
 */
export async function sharedRun(id, { fetchImpl = (...a) => globalThis.fetch(...a), server = PROXY } = {}) {
  let res;
  try {
    res = await fetchImpl(`${server}/live/${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' }, cache: 'no-store' });
  } catch {
    throw Object.assign(new Error('offline'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'failed'), { status: res.status });
  return data;
}

/**
 * How a shared run stands, for the words on the page: { state, agoSecs } with state
 * 'waiting' (shared, no position yet), 'running', 'paused', 'finished', or 'silent' (it
 * should be running and has not been heard from for a while: a phone with no signal, or a
 * browser whose screen went off). `agoSecs`: how long ago the runner was last heard from,
 * by the server's own clock (the viewer's may be wrong).
 */
export function sharedRunStatus(run) {
  const agoSecs = Math.max(0, Math.round(((run.now || 0) - (run.updated || 0)) / 1000));
  if (run.state === 'finished') return { state: 'finished', agoSecs: Math.max(0, Math.round(((run.now || 0) - (run.ended || run.updated || 0)) / 1000)) };
  if (!run.at) return { state: agoSecs > SHARE_SILENT_S ? 'silent' : 'waiting', agoSecs };
  if (agoSecs > SHARE_SILENT_S) return { state: 'silent', agoSecs };
  return { state: run.state === 'paused' ? 'paused' : 'running', agoSecs };
}
