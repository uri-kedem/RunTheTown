// Where the app's outside services live. With PROXY empty the app talks to the public
// servers itself, as it always has. With PROXY set to the address of our own server
// (server/worker.js on Cloudflare; see server/README.md), place search, Nominatim and the
// street data go through it: one well-behaved caller with a cache, which is what those
// services' usage rules ask of an app on many phones, and a provider can then be changed
// without an app update. Map tiles, elevation, land cover and Wikipedia are unaffected.
export const PROXY = 'https://runthetown-proxy.runthetown.workers.dev';

export const PUBLIC_OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const PUBLIC_PHOTON = 'https://photon.komoot.io/api/';
const PUBLIC_NOMINATIM = 'https://nominatim.openstreetmap.org';
/** Place autocomplete (Photon) with the query string already built: `?q=…&limit=…`. */
export const searchUrl = (query) => (PROXY ? `${PROXY}/search${query}` : `${PUBLIC_PHOTON}${query}`);
/** A Nominatim call: `nominatimUrl('/search?format=jsonv2&q=…')`. */
export const nominatimUrl = (path) => (PROXY ? `${PROXY}/nominatim${path}` : `${PUBLIC_NOMINATIM}${path}`);
// The search box must not hang on one server. The same two questions asked of the public
// services themselves, for when our proxy does not answer (a network that cannot reach it,
// a bad hour at the proxy): null when there is no proxy, the first way being this one then.
/** The search service itself, for the same query string as `searchUrl`. */
export const directSearchUrl = (query) => (PROXY ? `${PUBLIC_PHOTON}${query}` : null);
/** Nominatim itself, for one look-up the runner asked for by hand (its rules allow that, and no more). */
export const directNominatimUrl = (path) => (PROXY ? `${PUBLIC_NOMINATIM}${path}` : null);

/**
 * One question asked two ways. `first()` is asked at once; `second()` when the first has
 * not answered within `afterMs`, or has failed, whichever comes sooner. Resolves with the
 * first good answer as { value, by: 'first' | 'second' }, and rejects (with the first
 * way's error) only when both have failed. `second` may be null: the first way alone.
 */
export function firstAnswer(first, second, afterMs) {
  return new Promise((resolve, reject) => {
    let open = 1, firstError = null, started = false, settled = false;
    const done = (value, by) => { if (settled) return; settled = true; clearTimeout(timer); resolve({ value, by }); };
    const failed = (err, wasFirst) => {
      if (wasFirst) firstError = err;
      open--;
      if (wasFirst) startSecond();
      if (!open && !settled) { settled = true; clearTimeout(timer); reject(firstError || err); }
    };
    const startSecond = () => {
      if (started || settled || !second) return;
      started = true;
      open++;
      Promise.resolve().then(second).then((v) => done(v, 'second'), (e) => failed(e, false));
    };
    const timer = second ? setTimeout(startSecond, afterMs) : null;
    Promise.resolve().then(first).then((v) => done(v, 'first'), (e) => failed(e, true));
  });
}
/**
 * The Overpass servers to try in turn. With the proxy it comes first and the public servers
 * stay behind it, so a day the proxy is down does not leave the app without its backup map.
 */
export const overpassEndpoints = () => (PROXY ? [`${PROXY}/overpass`, ...PUBLIC_OVERPASS] : PUBLIC_OVERPASS);
/**
 * How many of those servers share the first try: the two main public ones take turns;
 * the proxy takes every request (it spreads them over the public servers itself).
 */
export const OVERPASS_HOMES = PROXY ? 1 : 2;
