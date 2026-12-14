// The runner and their runs, kept on the phone.
//
// Profile: name and a small photo in localStorage ('rtt-profile'). Runs: one record
// per completed run in IndexedDB (cache.js `runStore`): when, how far, how long, the pace, the
// route's name and type, the planned line, the GPS track actually run, and a picture of the
// route over the map (drawn here from the map tiles, so the journal needs no network to show
// it later). There is no server yet; the journal can be exported as a file.

import { runStore } from './cache.js';
import { tileXY } from './elevation.js';
import { haversine, makeProjection } from './geo.js';

const PROFILE_KEY = 'rtt-profile';

export function loadProfile(storage = globalThis.localStorage) {
  try {
    const p = JSON.parse(storage?.getItem(PROFILE_KEY) || 'null');
    if (p && typeof p === 'object') return { name: String(p.name || ''), photo: typeof p.photo === 'string' ? p.photo : null, photoFull: typeof p.photoFull === 'string' ? p.photoFull : null, since: p.since || null, skipped: !!p.skipped };
  } catch {
    /* defaults */
  }
  return null;
}

export function saveProfile(profile, storage = globalThis.localStorage) {
  // photo: the avatar (a 320 px circle); photoFull: the same crop at 800 px for viewing.
  const slim = { name: String(profile.name || '').trim().slice(0, 80), photo: profile.photo || null, photoFull: profile.photoFull || null, since: profile.since || new Date().toISOString(), skipped: !!profile.skipped };
  try {
    storage?.setItem(PROFILE_KEY, JSON.stringify(slim));
  } catch {
    /* storage full (a big photo): keep it without the big copy, then without any photo */
    try { storage?.setItem(PROFILE_KEY, JSON.stringify({ ...slim, photoFull: null })); } catch { try { storage?.setItem(PROFILE_KEY, JSON.stringify({ ...slim, photo: null, photoFull: null })); } catch {} }
  }
  return slim;
}


// A photo from the camera roll, shrunk to a small square JPEG data URL (browser only).
export function shrinkPhoto(file, { size = 160, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        const s = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
        resolve(c.toDataURL('image/jpeg', quality));
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('not an image')); };
    img.src = url;
  });
}

// Every n-th point plus the corners, so a track of thousands of fixes stays a few hundred points.
export function simplifyTrack(points, { maxPoints = 600, minStep = 8 } = {}) {
  if (!points || points.length <= 2) return points || [];
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    const last = out[out.length - 1];
    if (haversine(last[0], last[1], p[0], p[1]) >= minStep) out.push(p);
  }
  out.push(points[points.length - 1]);
  if (out.length <= maxPoints) return out;
  const step = out.length / maxPoints;
  const thin = [];
  for (let i = 0; i < out.length; i += step) thin.push(out[Math.floor(i)]);
  if (thin[thin.length - 1] !== out[out.length - 1]) thin.push(out[out.length - 1]);
  return thin;
}

/**
 * A run record from the live run. `track` = [[lat, lon], …] fixes actually run (in order),
 * `route` = the planned route (latlngs, name, type, distance, place), `stats` = the navigator's
 * figures (odometer m, elapsed ms), `start` = { lat, lon, label }.
 */
export function makeRun({ route, track, odometer, elapsed, startedAt, start, settings, country = false, rerouted = false, finished = true }) {
  const paceSecPerKm = odometer > 50 ? elapsed / 1000 / (odometer / 1000) : null;
  return {
    id: `${startedAt}-${Math.random().toString(36).slice(2, 8)}`,
    time: startedAt, // ISO, when the run started
    endedAt: new Date().toISOString(),
    distance: Math.round(odometer),
    elapsed: Math.round(elapsed),
    pace: paceSecPerKm,
    finished, // reached the end of the route (else stopped early)
    name: route?.name || 'Run',
    nameLocal: route?.nameLocal || null, // a route named for a place: the same name with the place as written locally
    type: route?.type || 'loop',
    planned: Math.round(route?.distance || 0),
    place: route?.place ? { kind: route.place.kind, name: route.place.name } : null,
    start: start ? { lat: start.lat, lon: start.lon, label: start.label } : null,
    city: start?.town?.name || null, // the town of the start, as the map names it (English when it has it), for "towns run"
    cityLocal: start?.town?.local || null, // and as it is written locally
    dest: route?.type === 'oneway' && route.dest ? { lat: route.dest[0], lon: route.dest[1], label: route.destName || '' } : null, // a one-way run's finish
    units: settings?.units || 'km',
    country,
    rerouted,
    latlngs: route?.latlngs || [],
    track: simplifyTrack(track),
    onPlan: matchShare(simplifyTrack(track), route?.latlngs || []), // share of the track on the planned line (null without a track)
    picture: null, // a JPEG data URL, added by drawRunPicture
  };
}

/**
 * The run as a GPX 1.1 file: one track of the fixes actually run (the planned line when
 * there is no track). A fix is [lat, lon, secondsSinceStart]; fixes recorded before the
 * time was kept get their time from the distance covered at the run's average pace, so
 * every point carries a timestamp (Strava and Garmin refuse tracks without them).
 */
/**
 * A planned route as a GPX file: one track with no times, which a watch's app (Garmin
 * Connect, Coros, Suunto…) opens as a course to follow. `route`: { name, latlngs }.
 */
export function routeGpx(route) {
  const esc = (s) => String(s || '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  const name = esc(route.name || 'RunTheTown route');
  const pts = (route.latlngs || []).map((p) => `   <trkpt lat="${(+p[0]).toFixed(6)}" lon="${(+p[1]).toFixed(6)}"></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RunTheTown" xmlns="http://www.topografix.com/GPX/1/1">
 <metadata><name>${name}</name></metadata>
 <trk>
  <name>${name}</name>
  <type>running</type>
  <trkseg>
${pts}
  </trkseg>
 </trk>
</gpx>
`;
}

export function runGpx(run) {
  const pts = (run.track?.length > 1 ? run.track : run.latlngs) || [];
  const startMs = Date.parse(run.time) || Date.now();
  const esc = (s) => String(s || '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  // Cumulative distance along the points, for the fixes without a time of their own.
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  const total = cum[cum.length - 1] || 1;
  const elapsedS = (run.elapsed || 0) / 1000;
  const when = (p, i) => new Date(startMs + 1000 * (p[2] != null ? p[2] : (elapsedS * cum[i]) / total)).toISOString();
  const trk = pts.map((p, i) => `   <trkpt lat="${(+p[0]).toFixed(6)}" lon="${(+p[1]).toFixed(6)}"><time>${when(p, i)}</time></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="RunTheTown" xmlns="http://www.topografix.com/GPX/1/1">
 <metadata><name>${esc(run.name)}</name><time>${new Date(startMs).toISOString()}</time></metadata>
 <trk>
  <name>${esc(run.name)}</name>
  <type>running</type>
  <trkseg>
${trk}
  </trkseg>
 </trk>
</gpx>
`;
}

/**
 * The runner's usual pace (seconds per km): the median of their last ten real runs of a
 * kilometre or more; `fallback` (a gentle 6:00 min/km) until there are any.
 */
export function usualPace(runs, fallback = 360) {
  const paces = (runs || []).filter((r) => r.pace > 0 && r.distance >= 1000).sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, 10).map((r) => r.pace).sort((a, b) => a - b);
  if (!paces.length) return fallback;
  const mid = paces.length >> 1;
  return paces.length % 2 ? paces[mid] : (paces[mid - 1] + paces[mid]) / 2;
}

// How much of the track ran on the planned line: the share of track points within `tol` m of
// it. The distance is to the line itself, each stretch between two of its points, never to the
// points alone: on a straight street the map gives a point only every hundred metres or two, and
// measured to the points a run exactly on its route came out at 63% (found on Dec 14, 2026,
// with a run fed along its own line). Brute force: a kept track has a few hundred points.
export function matchShare(track, latlngs, tol = 30) {
  if (!track?.length || !latlngs?.length) return null;
  // Metres on flat ground around the track's first point: exact enough across one run.
  const { toXY } = makeProjection(track[0][0], track[0][1]);
  const line = latlngs.map(([la, lo]) => toXY(la, lo));
  const tol2 = tol * tol;
  let on = 0;
  for (const [la, lo] of track) {
    const [px, py] = toXY(la, lo);
    let near = false;
    for (let i = 0; i < line.length && !near; i++) {
      const [ax, ay] = line[i], [bx, by] = line[i + 1] || line[i]; // the last point stands for itself (and a line of one point is that point)
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      near = ex * ex + ey * ey <= tol2;
    }
    if (near) on++;
  }
  return on / track.length;
}

// A picture to share: the route picture with the figures on it (1080 x 1350, JPEG data URL).
export function drawShareCard(run, { title = 'RunTheTown', stats = [], who = '' } = {}) {
  if (typeof document === 'undefined') return null;
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#111315';
  g.fillRect(0, 0, W, H);
  return new Promise((resolve) => {
    const finish = () => {
      g.fillStyle = '#fff';
      g.font = '800 64px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
      g.fillText(run.name, 60, 860, W - 120);
      g.font = '500 34px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
      g.fillStyle = '#a9afb8';
      g.fillText([who, new Date(run.time).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean).join(' · '), 60, 915, W - 120);
      // One size for all the figures: the largest that lets the widest one (a time over an
      // hour, "1:03:34") fit its column with a gap, so the figures never run into each other.
      const col = (W - 120) / Math.max(1, stats.length);
      const figure = (px) => `800 ${px}px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif`;
      let size = 88;
      g.font = figure(size);
      const widest = Math.max(0, ...stats.map(([value]) => g.measureText(String(value)).width));
      if (widest > col - 36) size = Math.max(48, Math.floor((size * (col - 36)) / widest));
      stats.forEach(([value, label], i) => {
        const x = 60 + i * col;
        g.fillStyle = '#fff';
        g.font = figure(size);
        g.fillText(value, x, 1090);
        g.fillStyle = '#a9afb8';
        g.font = '500 32px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
        g.fillText(label, x, 1140);
      });
      g.fillStyle = '#ff5500';
      g.font = '800 40px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
      g.fillText(title, 60, 1270);
      g.fillStyle = '#646a73';
      g.font = '500 26px -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
      g.fillText('Routes for runners in a new city · Map © OpenStreetMap', 60, 1312);
      resolve(c.toDataURL('image/jpeg', 0.88));
    };
    if (!run.picture) { g.fillStyle = '#181b20'; g.fillRect(60, 60, W - 120, 700); finish(); return; }
    const img = new Image();
    img.onload = () => {
      // The route picture, cover-fitted into a rounded frame.
      const fw = W - 120, fh = 700;
      g.save();
      g.beginPath();
      g.roundRect(60, 60, fw, fh, 36);
      g.clip();
      const k = Math.max(fw / img.width, fh / img.height);
      g.drawImage(img, 60 + (fw - img.width * k) / 2, 60 + (fh - img.height * k) / 2, img.width * k, img.height * k);
      g.restore();
      finish();
    };
    img.onerror = finish;
    img.src = run.picture;
  });
}

// ---- The picture: map tiles with the run as it was actually run (the planned line only when there is no track) ----

const TILE = 256;

function bounds(pts) {
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (const [la, lo] of pts) { if (la < minLat) minLat = la; if (la > maxLat) maxLat = la; if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo; }
  return { minLat, maxLat, minLon, maxLon };
}

/**
 * Draws the run over the map into a canvas and returns a JPEG data URL. `snapshot(pts, { width,
 * height, pad })` (the app's vector-map snapshot) gives the map picture and a lat/lon-to-pixel
 * function; without it, or when it fails (offline, no WebGL), the run is drawn on a plain
 * background with the same framing.
 */
export async function drawRunPicture(run, { snapshot = null, width = 640, height = 400, pad = 36, quality = 0.82 } = {}) {
  const pts = (run.track?.length > 1 ? run.track : run.latlngs) || [];
  if (pts.length < 2 || typeof document === 'undefined') return null;
  const b = bounds(pts);
  // The zoom at which the whole run fits inside the picture (minus the padding).
  let z = 18;
  let fx0, fy0, fx1, fy1;
  for (; z > 2; z--) {
    [fx0, fy0] = tileXY(b.maxLat, b.minLon, z);
    [fx1, fy1] = tileXY(b.minLat, b.maxLon, z);
    if ((fx1 - fx0) * TILE <= width - 2 * pad && (fy1 - fy0) * TILE <= height - 2 * pad) break;
  }
  const cx = (fx0 + fx1) / 2, cy = (fy0 + fy1) / 2; // picture centre in tile units
  const plainPx = (lat, lon) => { const [tx, ty] = tileXY(lat, lon, z); return [width / 2 + (tx - cx) * TILE, height / 2 + (ty - cy) * TILE]; };
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(0, 0, width, height);
  let base = null;
  if (snapshot) {
    try { base = await snapshot(pts, { width, height, pad }); } catch { base = null; }
  }
  let toPx = plainPx;
  if (base?.canvas) {
    ctx.drawImage(base.canvas, 0, 0, width, height);
    toPx = base.project;
  }
  draw(ctx, run, toPx);
  base?.release?.();
  try {
    return c.toDataURL('image/jpeg', quality);
  } catch {
    // A tainted canvas: the same picture on a plain background.
    const c2 = document.createElement('canvas');
    c2.width = width;
    c2.height = height;
    const ctx2 = c2.getContext('2d');
    ctx2.fillStyle = '#eef1f5';
    ctx2.fillRect(0, 0, width, height);
    draw(ctx2, run, plainPx);
    return c2.toDataURL('image/jpeg', quality);
  }
  function draw(g, r, px) {
    const line = (list, color, w, dash = null) => {
      if (!list || list.length < 2) return;
      g.beginPath();
      list.forEach(([la, lo], i) => { const [x, y] = px(la, lo); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.lineCap = g.lineJoin = 'round';
      g.setLineDash(dash || []);
      g.strokeStyle = color;
      g.lineWidth = w;
      g.stroke();
      g.setLineDash([]);
    };
    // A soft white wash so the lines read on any map.
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(0, 0, width, height);
    // What was run, in orange; the planned line stands in only for a run with no GPS track.
    const ran = r.track?.length > 1 ? r.track : r.latlngs;
    line(ran, '#111315', 10); line(ran, '#ff5500', 6); // the orange track with its dark edge, as on the run
    const s = (r.track?.length ? r.track : r.latlngs)[0];
    const e = (r.track?.length ? r.track : r.latlngs).slice(-1)[0];
    for (const [p, fill] of [[e, '#111315'], [s, '#ff5500']]) {
      const [x, y] = px(p[0], p[1]);
      g.beginPath(); g.arc(x, y, 8, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
      g.beginPath(); g.arc(x, y, 5.5, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
    }
    return true;
  }
}

// ---- The journal ----

export const journal = {
  async save(run) { await runStore.put(run); return run; },
  async list() { return runStore.list(); },
  async get(id) { return runStore.get(id); },
  async remove(id) { return runStore.remove(id); },
  async exportJson() {
    const runs = await runStore.list({ full: true });
    return JSON.stringify({ app: 'RunTheTown', exported: new Date().toISOString(), profile: loadProfile(), runs }, null, 1);
  },
  // Totals for the profile card.
  async totals() {
    const runs = await runStore.list();
    return { runs: runs.length, distance: runs.reduce((a, r) => a + (r.distance || 0), 0), elapsed: runs.reduce((a, r) => a + (r.elapsed || 0), 0) };
  },
};
