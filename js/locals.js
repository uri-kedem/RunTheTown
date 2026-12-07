// "Where locals run", the app's side (the server's is server/locals.js, which says what is
// kept: a count per square of ground, never a run). Two things: reading the ground enough
// added runs crossed, to show on a route card how much of the route runners really use; and
// handing in a run, for a signed-in runner who switched that on in Settings.

import { PROXY } from './services.js';
import { haversine } from './geo.js';

/**
 * The squares around a place that enough added runs crossed, as their centres:
 * [[lat, lon], ...]. Empty when there are none, or when the server could not be asked.
 */
export async function fetchLocalSquares(lat, lon, radius, { fetchImpl = fetch, server = PROXY } = {}) {
  if (!server) return [];
  try {
    const res = await fetchImpl(`${server}/locals?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&r=${Math.round(radius + 1500)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const per = Number(data?.per) || 5000;
    return (data?.cells || []).map(([a, b]) => [a / per, b / per]);
  } catch {
    return [];
  }
}

/** A run's track as it is handed in: a point every dozen metres, and no more than 5,000 of them. */
export function localsTrack(track, { every = 12, max = 5000 } = {}) {
  const out = [];
  for (const p of track || []) {
    if (!Number.isFinite(p?.[0]) || !Number.isFinite(p?.[1])) continue;
    const last = out[out.length - 1];
    if (!last || haversine(last[0], last[1], p[0], p[1]) >= every) out.push([Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]);
    if (out.length >= max) break;
  }
  return out;
}

/** Hands a saved run in (`account`: the signed-in Account). Resolves true when it was taken; never throws. */
export async function addRunToLocals(account, track) {
  const pts = localsTrack(track);
  if (!account?.signedIn || pts.length < 20) return false;
  try { await account.api('POST', '/account/locals', { pts }); return true; } catch { return false; }
}
