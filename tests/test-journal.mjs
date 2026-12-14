// The runner's profile and run records (pure parts; the picture and the store need a browser).
// Run: node tests/test-journal.mjs
import { loadProfile, saveProfile, simplifyTrack, makeRun, matchShare, runGpx, routeGpx, usualPace } from '../js/journal.js';

let failures = 0;
const check = (cond, msg) => { console.log(`  ${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failures++; };

const store = new Map();
const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
check(loadProfile(storage) === null, 'no profile at first');
const p = saveProfile({ name: '  Uri Kedem ', email: 'uri@example.com', photo: 'data:image/jpeg;base64,xx' }, storage);
const back = loadProfile(storage);
check(back.name === 'Uri Kedem' && back.photo === p.photo && back.since && !back.skipped, 'profile round-trips, trimmed');
check(!('email' in back) && !JSON.parse(store.get('rtt-profile')).email, 'an e-mail address is neither kept nor stored');
saveProfile({ name: '', photo: null, skipped: true }, storage);
check(loadProfile(storage).skipped === true, 'skipping is remembered');

// A straight 1 km track at 1 m steps: thinned to a few hundred points, ends kept.
const pts = [];
for (let i = 0; i <= 1000; i++) pts.push([32.08 + i / 110574, 34.78]);
const thin = simplifyTrack(pts);
check(thin.length <= 600 && thin[0] === pts[0] && thin[thin.length - 1] === pts[pts.length - 1] && thin.length > 50, `track thinned to ${thin.length} points, ends kept`);
check(simplifyTrack([[1, 1]]).length === 1 && simplifyTrack(null).length === 0, 'tiny or missing tracks are fine');

const run = makeRun({ route: { name: 'Park loop to the west', type: 'loop', distance: 5000, latlngs: pts.filter((_, i) => i % 20 === 0) }, track: pts, odometer: 4980, elapsed: 1500000, startedAt: '2026-11-06T06:00:00.000Z', start: { lat: 32.08, lon: 34.78, label: 'Hotel' }, settings: { units: 'km' }, finished: true });
check(run.id.startsWith('2026-11-06T06:00:00.000Z-') && run.distance === 4980 && run.elapsed === 1500000 && Math.abs(run.pace - 301.2) < 0.1 && run.name === 'Park loop to the west' && run.finished && run.start.label === 'Hotel' && run.track.length <= 600 && run.picture === null, 'run record from a live run');
check(run.city === null && run.cityLocal === null, 'a run whose start has no town carries none');
{
  // A route named for a place: the run keeps the name both ways, so My runs can show it in Hebrew.
  const byPlace = makeRun({ route: { name: 'Along the sea to Charles Clore Park and back', nameLocal: "Along the sea to פארק צ'ארלס קלור and back", type: 'outback', distance: 5000, latlngs: [] }, track: pts, odometer: 4980, elapsed: 1500000, startedAt: '2026-11-29T06:00:00.000Z', start: null, settings: { units: 'km' } });
  check(byPlace.name === 'Along the sea to Charles Clore Park and back' && byPlace.nameLocal === "Along the sea to פארק צ'ארלס קלור and back" && run.nameLocal === null, 'a run on a route named for a place keeps the name with the place as written locally; any other run has none');
}
{
  const inTown = makeRun({ route: { name: 'Loop', type: 'loop', distance: 5000, latlngs: [] }, track: pts, odometer: 4980, elapsed: 1500000, startedAt: '2026-11-27T06:00:00.000Z', start: { lat: 32.08, lon: 34.78, label: 'Hotel', town: { name: 'Tel Aviv-Yafo', local: 'תל אביב-יפו' } }, settings: { units: 'km' } });
  check(inTown.city === 'Tel Aviv-Yafo' && inTown.cityLocal === 'תל אביב-יפו' && inTown.start.town === undefined, 'a run is filed under the town of its start, in English and as written locally');
}
check(makeRun({ route: null, track: [], odometer: 20, elapsed: 10000, startedAt: 'x', start: null, settings: null }).pace === null, 'no pace for a few metres');
// On the planned line: a track along the line, then 100 m off for the second half.
const line = pts.filter((_, i) => i % 20 === 0);
const half = pts.map(([la, lo], i) => (i < 500 ? [la, lo] : [la, lo + 100 / 111320]));
check(matchShare(pts, line) > 0.95 && Math.abs(matchShare(half, line) - 0.5) < 0.05 && matchShare([], line) === null, 'share of the track on the planned line');
check(run.onPlan > 0.95, 'the run record carries it');
{
  // The fault of Dec 14, 2026: the share was measured to the route's points, and a straight
  // street has one only at each end. A kilometre of street given by its two ends; a runner on
  // it is on the line all the way, one 20 m beside it still is, one 100 m beside it is not.
  const street = [pts[0], pts[1000]];
  const beside = (m) => pts.map(([la, lo]) => [la, lo + m / (111320 * Math.cos((32.08 * Math.PI) / 180))]);
  check(matchShare(pts, street) === 1 && matchShare(beside(20), street) === 1 && matchShare(beside(100), street) === 0, 'on the planned line is measured to the line, not to its points: a straight street given by its two ends');
  // Past the end of the line the distance is to its last point: 20 m on is on it, 200 m on is not.
  const past = [[32.08 - 20 / 110574, 34.78], [32.08 - 200 / 110574, 34.78]];
  check(matchShare(past, street) === 0.5 && matchShare(pts, [pts[0]]) < 0.05, 'and a line ends at its ends: a point 200 m beyond is off it; a line of one point is that point');
  const straight = makeRun({ route: { name: 'Loop', type: 'loop', distance: 1000, latlngs: street }, track: pts, odometer: 1000, elapsed: 300000, startedAt: '2026-12-14T06:00:00.000Z', start: null, settings: { units: 'km' } });
  check(straight.onPlan === 1, 'a run kept after running exactly on such a route is all on its planned line');
}

// GPX: one track, every point with a timestamp. Fixes with a time (seconds since the start)
// keep it; older fixes without one get the time of the distance covered at the average pace.
{
  const timed = makeRun({ route: { name: 'Sea & <park>', type: 'loop', distance: 1000, latlngs: line }, track: pts.map((p, i) => [p[0], p[1], Math.round(i * 0.3)]), odometer: 1000, elapsed: 300000, startedAt: '2026-11-06T06:00:00.000Z', start: null, settings: { units: 'km' } });
  const gpx = runGpx(timed);
  const times = [...gpx.matchAll(/<time>([^<]+)<\/time>/g)].map((m) => m[1]);
  const trkpts = (gpx.match(/<trkpt /g) || []).length;
  check(gpx.startsWith('<?xml') && gpx.includes('<gpx version="1.1"') && gpx.includes('<name>Sea &amp; &lt;park&gt;</name>') && gpx.includes('<type>running</type>'), 'GPX 1.1 with the run name escaped');
  check(trkpts === timed.track.length && times.length === trkpts + 1 && times[1] === '2026-11-06T06:00:00.000Z' && times[times.length - 1] === '2026-11-06T06:05:00.000Z', `every point has its own time (${trkpts} points, last at the end of the run)`);
  const old = runGpx(run); // the record above: no time on the fixes, 25 minutes over 1 km
  const oldTimes = [...old.matchAll(/<time>([^<]+)<\/time>/g)].map((m) => Date.parse(m[1]));
  const mid = oldTimes[Math.floor((oldTimes.length + 1) / 2)];
  check(oldTimes[1] === Date.parse(run.time) && oldTimes[oldTimes.length - 1] === Date.parse(run.time) + 1500000 && Math.abs(mid - Date.parse(run.time) - 750000) < 60000, 'fixes without a time are spread over the run at the average pace');
  check(oldTimes.every((t, i) => !i || t >= oldTimes[i - 1]), 'timestamps never go backwards');
  const planned = runGpx({ name: 'Plan', time: '2026-11-06T06:00:00.000Z', elapsed: 0, track: [], latlngs: line });
  check((planned.match(/<trkpt /g) || []).length === line.length, 'a run without a GPS track exports the planned line');
}

// The usual pace: the median of the last ten real runs; a gentle default before any.
{
  const mk = (i, pace, distance = 5000) => ({ time: `2026-10-${String(1 + i).padStart(2, '0')}T06:00:00.000Z`, pace, distance });
  check(usualPace([]) === 360 && usualPace(null) === 360, 'no runs yet: 6:00 min/km');
  check(usualPace([mk(1, 330), mk(2, 20, 300)]) === 330, 'a few metres do not count');
  const many = [mk(1, 900), ...Array.from({ length: 10 }, (_, i) => mk(2 + i, 300 + i * 2))]; // an old slow walk, then ten runs
  check(usualPace(many) === 309, `median of the last ten runs (${usualPace(many)})`);
}

// A one-way run remembers where it ended, so "Run this route again" can restore the finish.
{
  const line = [[32.08, 34.78], [32.08, 34.79]];
  const ow = makeRun({ route: { name: 'Best way to the Museum', type: 'oneway', distance: 940, latlngs: line, dest: [32.08, 34.79], destName: 'City Museum' }, track: line, odometer: 950, elapsed: 300000, startedAt: '2026-11-14T06:00:00.000Z', start: { lat: 32.08, lon: 34.78, label: 'Hotel' }, settings: { units: 'km' } });
  check(ow.type === 'oneway' && ow.dest?.lat === 32.08 && ow.dest?.lon === 34.79 && ow.dest?.label === 'City Museum', 'a one-way run keeps its finish and its name');
  check(makeRun({ route: { name: 'Loop', type: 'loop', distance: 1000, latlngs: line }, track: line, odometer: 1000, elapsed: 300000, startedAt: '2026-11-14T06:00:00.000Z', start: null, settings: null }).dest === null, 'a loop has no finish');
}

// A planned route as a file for a watch: one track, no times, the name made safe.
{
  const gpx = routeGpx({ name: 'Along the sea to "Tel-Aviv Marina" & back <5 km>', latlngs: [[32.08, 34.77], [32.0812345678, 34.7712345678], [32.082, 34.772]] });
  check(gpx.startsWith('<?xml') && (gpx.match(/<trkpt /g) || []).length === 3 && /<trkpt lat="32.081235" lon="34.771235">/.test(gpx) && !/<time>/.test(gpx), 'a planned route becomes one track of its points, without times, for a watch to follow');
  check(/<name>Along the sea to &quot;Tel-Aviv Marina&quot; &amp; back &lt;5 km&gt;<\/name>/.test(gpx) && /<type>running<\/type>/.test(gpx), 'its name is written safely, and it is marked as a run');
  check((routeGpx({ latlngs: [] }).match(/<name>RunTheTown route<\/name>/g) || []).length === 2, 'a route with no name gets a plain one');
}

console.log(failures ? `\n${failures} FAILED` : '\nAll journal tests passed');
process.exit(failures ? 1 : 0);
