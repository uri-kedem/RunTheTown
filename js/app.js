// UI: map, start point, preferences and route results.

import { RouteEngine, MAX_DISTANCE_KM, packRadius } from './engine.js';
import { Wheel, distanceWheel, timeWheel, paceWheel } from './wheel.js';
import { downloadPack, offlinePackAt, saveRouteForLater, savedRoutes, loadSavedRoute, deleteSavedRoute } from './offline.js';
import { rejoinRoute, backRoute, outbackReroute, homeRoute } from './planner.js';
import { haversine, darkForRun } from './geo.js';
import { Navigator, Voice, ScreenLock, GpsSource, SimulatedRun, paceShort, lenText, MILE, wristCue, spokenLength } from './navigation.js';
import { loadSettings, saveSettings, houseVoices } from './settings.js';
import { loadProfile, saveProfile, makeRun, drawRunPicture, drawShareCard, runGpx, routeGpx, usualPace, journal } from './journal.js';
import { Account, AccountError, accountMessage } from './account.js';
import { isNative, nativePlatform, NativeVoice, NativeGps, NativeScreenLock, nativeShare, nativeHealthSave, nativeChime, NativeLiveActivity, NativeWatch, nativeLocateOnce, nativeAppleSignIn, nativeGoogleSignIn, nativeShareLink, onNativeBack, nativeMinimize, watchNativeInsets, nativeBarIcons, nativeAskNotifications, nativeFetch, googleClientId, nativeHealthAvailable, nativeHealthAsk, nativeHealthSettings, nativeHealthGranted, onNativeRationale, nativeTick } from './native.js';
import { glCreateMap, glMarker, glPolyline, glCircleMarker, glLayerGroup, glBounds, glDivIcon, glSnapshot } from './glmap.js';
import { fallbackLinks, findStory } from './details.js';
import { searchUrl, nominatimUrl, directSearchUrl, directNominatimUrl, firstAnswer, PROXY } from './services.js';
import { loadCities, citiesReady, citiesNamed, cityPlain, cityCount } from './cities.js';
import { LiveShare, sharedRun, sharedRunStatus, shareIdIn, SHARE_SITE } from './liveshare.js';
import { qrSvg } from './qr.js';
import { addRunToLocals } from './locals.js';
import { REPORT_TO } from './contact.js';
import { tr, setLanguage, applyLanguage, watchLanguage, isHebrew, teachLocalForm, currentLanguage, LANGUAGES, LANGUAGE_NAMES } from './i18n.js';

// The routes offered side by side, on the map and (as --route-1 to 6 in style.css, lighter in
// the dark theme) on their cards. None is orange: orange is the route being run and the one
// primary action of a screen (DESIGN.md, the One Blaze Rule).
const COLORS = ['#0b5fff', '#b5179e', '#007a6c', '#6a4bd8', '#2e7d32', '#8a5a00'];
// On the night map the same six, lighter (the dark theme's --route-1 to 6): a line at a third of
// its strength, as a route not chosen is drawn, would be lost on the dark ground in the day's colours.
const COLORS_NIGHT = ['#5c9dff', '#f472d0', '#33d1be', '#b39dff', '#7bd88f', '#f2b84b'];
const SIGNAL = '#ff5500'; // the route being run, and the track that was run
const RUN_CASING = '#111315'; // its dark edge: orange alone is 2.8 to 1 on the day map's land and 1.8 to 1 on its water
const RUN_CASING_NIGHT = '#0a0c0e';
// The map's light or dark does not follow the theme alone (the night map comes at 19:00 with the
// bright theme too), so the lines ask the map itself.
const routeColor = (i) => (map.theme === 'dark' ? COLORS_NIGHT : COLORS)[i];
const offeredCasing = () => (map.theme === 'dark' ? RUN_CASING_NIGHT : '#fff'); // a light edge by day, a dark one at night
const runCasing = () => (map.theme === 'dark' ? RUN_CASING_NIGHT : RUN_CASING);
// Writing on a filled map label: ink or white, whichever reads better on that colour.
const inkOn = (hex) => { const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? MAP_INK : '#fff'; };
const DONE_GREY = '#7c828b'; // the part of the route already run
const MAP_INK = '#111315'; // writing on a white map label
const DEFAULT_VIEW = { center: [32.0853, 34.7818], zoom: 13 }; // Tel Aviv until we know better
const $ = (id) => document.getElementById(id);

// ---------- Settings (kept on the phone) ----------
const settings = loadSettings();
setLanguage(settings.language); // the interface language: English, or Hebrew (right to left)
// The look of the app: bright, or dark when the runner chose so in Settings. The style
// sheet does the rest (html[data-theme='dark']); the map goes dark with it (nightMap).
// The name of a route, a downloaded route or a saved run, for the page. One named for a
// place also carries the name with the place as written locally (nameLocal): the Hebrew
// interface is told of it here, so the page's translator can show it.
function nameOf(r) {
  if (r?.nameLocal) teachLocalForm(r.name, r.nameLocal);
  return r?.name || '';
}
function applyTheme() { document.documentElement.dataset.theme = settings.theme === 'dark' ? 'dark' : 'light'; }
applyTheme();
// Units on screen: numbers in km or miles, short lengths in m or ft.
const U = {
  get mi() { return settings.units === 'mi'; },
  get unit() { return settings.units === 'mi' ? 'mi' : 'km'; },
  num(m, dec = 1) { return (this.mi ? m / MILE : m / 1000).toFixed(dec); }, // "5.2"
  len(m) { return lenText(m, settings.units); }, // "5.2 km" / "450 m"
  lenShort(m) { return this.mi ? lenText(m, 'mi') : m >= 1000 ? `${(m / 1000).toFixed(1).replace(/\.0$/, '')} km` : `${Math.round(m / 10) * 10} m`; },
  toKm(v) { return this.mi ? v * (MILE / 1000) : v; }, // a typed distance -> km
  fromKm(km) { return this.mi ? km / (MILE / 1000) : km; },
  pace(secPerKm) { return paceShort(this.mi ? secPerKm * (MILE / 1000) : secPerKm); },
  paceLabel() { return this.mi ? 'min/mi' : 'min/km'; },
};

const state = {
  start: null, // { lat, lon, label }
  distanceKm: 5,
  planBy: 'km', // 'km' (the distance typed) or 'min' (minutes, turned into a distance at the runner's usual pace)
  minutes: 30,
  pace: 360, // the runner's usual pace, s/km, from the journal (null until the journal has a run)
  paceRange: null, // [p, p] s/km: the pace the runner chose for a run by time, on its wheel; nothing is assumed
  prefs: { green: false, water: false, quiet: false, sights: false },
  terrain: 'any',
  routes: [],
  selected: 0,
  spots: [], // running spots around the start, found before any search
  mode: 'run', // 'run' | 'tour'
  runStyle: 'streets', // Running mode: 'streets' (loops from here) | 'laps' (a track, stadium or park loop nearby) | 'oneway' (from here to a place)
  dest: null, // { lat, lon, label }: where a one-way run ends
};

// The city-wide look for tracks and stadiums asks Nominatim, whose rules do not allow an
// app's phones to do that themselves: it runs only through our own proxy.
const engine = new RouteEngine({ cityScan: !!PROXY, locals: !!PROXY });
let busy = false; // a route search is running
const isDesktop = () => window.matchMedia('(min-width: 900px)').matches;

// ---------- Map ----------
// What the planner is asked for: the runner's choices, and whether part of the run will be
// in the dark (the sun down at the start now, or before the run is over at an easy pace):
// after dark the planner prefers ways with street lighting.
function planPrefs() {
  const minutes = Math.min(240, Math.max(20, (state.distanceKm || 5) * 7));
  return { ...state.prefs, dark: !!state.start && darkForRun(state.start.lat, state.start.lon, new Date(), minutes) };
}

// The dark map style: always with the dark theme; with the bright one between 19:00 and
// 06:00 when the setting allows it.
const isNight = () => { const h = new Date().getHours(); return h >= 19 || h < 6; };
const nightMap = () => settings.theme === 'dark' || (!!settings.darkMap && isNight());
const map = glCreateMap('map', { zoomControl: isDesktop(), attributionControl: true, dark: nightMap() });
// A map that starts dark (the app opened after 7 pm) is marked so from the start: the mark was
// set only when the theme was next applied, up to ten minutes later, and until then the Android
// app showed dark status-bar icons, and a bright band, over the night map (found on Dec 13, 2026).
document.body.classList.toggle('map-dark', map.theme === 'dark');
map.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom, { animate: false });
function applyMapTheme() {
  const was = map.theme;
  map.setTheme(nightMap() ? 'dark' : 'light');
  document.body.classList.toggle('map-dark', map.theme === 'dark'); // read by the Android app, to colour the status bar's icons
  if (map.theme !== was) recolourLines();
}
// The map turned light or dark: the lines on it take the colours for that ground.
function recolourLines() {
  state.routes.forEach((r, i) => { r._layers?.line.setStyle({ color: routeColor(i) }); r._layers?.casing.setStyle({ color: offeredCasing() }); });
  if (nav.active) nav.active.lines?.[0]?.setStyle({ color: runCasing() });
  else if (state.routes.length && state.selected != null && kmLayer) drawKmMarkers(state.routes[state.selected], routeColor(state.selected));
}
setInterval(applyMapTheme, 10 * 60 * 1000);
// While planning, the map can be turned by hand (two fingers; a right-button or ctrl drag on
// a computer) to look at a route from any side; a compass button puts north back up. During
// a run the map turns with the runner instead, so turning by hand is off then.
map.setRotatable(true);
map.on('rotate', () => {
  if (nav.active) return;
  const b = map.getBearing();
  $('northBtn').hidden = Math.abs(b) < 0.5;
  $('northBtn').firstElementChild.style.transform = `rotate(${-b}deg)`; // the needle keeps pointing north
});
$('northBtn').addEventListener('click', () => { map.setBearing(null); $('northBtn').hidden = true; });

const routeLayer = glLayerGroup().addTo(map);
let startMarker = null;

function mapPadding() {
  // On a wide screen the sheet is a column at the side the page starts from: the left in English, the right in Hebrew.
  if (isDesktop()) return document.documentElement.dir === 'rtl' ? { paddingTopLeft: [40, 40], paddingBottomRight: [420, 40] } : { paddingTopLeft: [420, 40], paddingBottomRight: [40, 40] };
  return { paddingTopLeft: [24, 130], paddingBottomRight: [24, $('sheet').offsetHeight + 24] };
}

map.on('click', (e) => {
  if (state.routes.length) return; // while viewing results, taps select routes instead
  // Planning a one-way run with the start known: a tap on the map drops the finish pin.
  if (state.runStyle === 'oneway' && state.start) return setDest(e.latlng.lat, e.latlng.lng, 'your pin on the map');
  setStart(e.latlng.lat, e.latlng.lng, 'your pin on the map');
});

// ---------- Bottom sheet (peek / half / full) and the search bar ----------
// The search bar leaves once a start point is set; the "Start point" button brings it back.
const POS = ['peek', 'half', 'full'];
function setSheet(pos) {
  if (isDesktop()) return;
  const sheet = $('sheet');
  sheet.dataset.pos = pos;
  if (pos !== 'full') sheet.scrollTop = 0;
  // The strip of routes stays visible in peek (sticky under the handle).
  const strip = $('routeStrip');
  strip.hidden = !(pos === 'peek' && state.routes.length);
  sheet.style.setProperty('--peek', state.routes.length ? '118px' : '96px');
}
function sheetPos() { return $('sheet').dataset.pos || 'half'; }
// Where the sheet settles after a drag of `dy` pixels (up is negative) that began at `from`
// and left it `h` pixels tall on a screen `vh` tall. A short drag is enough (Uri, Dec 1,
// 2026: "even a small drag needs to be sufficient both up and down"): past SHEET_DRAG_PX
// the sheet goes one position the way it was dragged. It goes two at once, peek to full or
// full to peek, only when the finger carried it past where the middle position rests.
// Less than SHEET_DRAG_PX is a wobble of the finger: the sheet stays where it was.
const SHEET_DRAG_PX = 24;
function sheetAfterDrag(from, dy, h, vh) {
  if (Math.abs(dy) < SHEET_DRAG_PX) return from;
  const i = POS.indexOf(from);
  if (dy < 0) return POS[Math.min(2, i + (i === 0 && h > vh * 0.62 ? 2 : 1))];
  return POS[Math.max(0, i - (i === 2 && h < vh * 0.3 ? 2 : 1))];
}
{
  const grab = $('sheetGrab');
  let drag = null;
  grab.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, h: $('sheet').offsetHeight, moved: false }; grab.setPointerCapture(e.pointerId); $('sheet').classList.add('dragging'); });
  grab.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    if (Math.abs(dy) > 6) drag.moved = true;
    $('sheet').style.maxHeight = `${Math.max(80, Math.min(window.innerHeight * 0.88, drag.h - dy))}px`;
  });
  const end = (e) => {
    if (!drag) return;
    const dy = e.clientY - drag.y;
    const h = Math.max(80, drag.h - dy);
    $('sheet').classList.remove('dragging');
    $('sheet').style.maxHeight = '';
    if (!drag.moved) setSheet(sheetPos() === 'peek' ? 'half' : 'peek'); // a tap on the handle: peek <-> half
    else setSheet(sheetAfterDrag(sheetPos(), dy, h, window.innerHeight));
    drag = null;
    setTimeout(() => { if (state.routes[state.selected]) map.fitBounds(glBounds(state.routes[state.selected].latlngs), mapPadding()); }, 280);
  };
  grab.addEventListener('pointerup', end);
  grab.addEventListener('pointercancel', end);
}
function showSearch(show) {
  document.querySelector('.topbar').classList.toggle('start-set', !show);
}
// The "Start point" button and the "Starting from …" line both bring the search back.
function openStartSearch() {
  showSearch(true);
  setSheet('half');
  setTimeout(() => $('searchInput').focus(), 50);
}
$('mapBack').addEventListener('click', openStartSearch);
$('startLine').addEventListener('click', () => { if (state.start && !nav.active && !busy) openStartSearch(); });
// Likewise the "Finishing at …" line puts the cursor in the finish search.
$('destLine').addEventListener('click', () => { if (!nav.active && !busy) $('destInput').focus(); });
function renderRouteStrip() {
  const strip = $('routeStrip');
  strip.innerHTML = '';
  state.routes.forEach((r, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.setProperty('--c', `var(--route-${i + 1})`);
    b.className = i === state.selected ? 'on' : '';
    b.innerHTML = `<i></i>${escapeHtml(nameOf(r))}`;
    b.addEventListener('click', () => { lastTapped = i; selectRoute(i, { fit: true }); [...strip.children].forEach((c, k) => c.classList.toggle('on', k === i)); });
    strip.appendChild(b);
  });
}

// The map moves to the start and shows it in the middle of the part that can be seen (above the
// sheet on a phone, beside the panel on a wide screen), not in the middle of the screen, which
// the sheet half covers. While the cover is up the sheet has no size to go by (the phone's
// location often arrives then): the start is shown again when the planner opens.
let startToShow = false;
function showStart({ animate = true } = {}) {
  startToShow = document.body.dataset.view !== 'app';
  const pad = mapPadding();
  map.setView([state.start.lat, state.start.lon], Math.max(map.getZoom(), 14), { animate, offset: [(pad.paddingTopLeft[0] - pad.paddingBottomRight[0]) / 2, (pad.paddingTopLeft[1] - pad.paddingBottomRight[1]) / 2] });
}
// The town of the start, for the journal's "towns run": asked once the routes are found (the
// phone is online then) of the map service the map itself comes from.
function noteTown() {
  const s = state.start;
  if (!s || s.town !== undefined) return;
  s.town = null;
  engine.town(s.lat, s.lon).then((t) => { s.town = t; });
}
// `street`: the street of an address the runner searched, where the run then starts (see
// placeStart in planner.js); none for a pin, a location or a link.
function setStart(lat, lon, label, { pan = true, street = null } = {}) {
  state.start = street ? { lat, lon, label, street } : { lat, lon, label };
  showSearch(false);
  if (!startMarker) {
    startMarker = glMarker([lat, lon], {
      draggable: true,
      icon: glDivIcon({ className: '', html: '<div class="start-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 1000,
    }).addTo(map);
    startMarker.on('dragend', () => {
      const p = startMarker.getLatLng();
      if (nav.active || busy) { startMarker.setLatLng([state.start.lat, state.start.lon]); return; } // not while running or planning
      showPrefs();
      setStart(p.lat, p.lng, 'your pin on the map', { pan: false });
    });
  } else {
    startMarker.setLatLng([lat, lon]);
  }
  if (pan) showStart();
  $('startLine').innerHTML = `Starting from <b>${escapeHtml(label)}</b>`;
  updateGoButton();
  previewSpots();
}

// ---------- One way: the finish ----------
// The finish of a one-way run: a chequered pin, draggable like the start's. It is shown only
// while the One way style is chosen; the place is kept when the runner looks at another style.
let destMarker = null;
function setDest(lat, lon, label, { pan = true } = {}) {
  state.dest = { lat, lon, label };
  if (!destMarker) {
    destMarker = glMarker([lat, lon], {
      draggable: true,
      icon: glDivIcon({ className: '', html: '<div class="dest-pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 1000,
    });
    destMarker.on('dragend', () => {
      const p = destMarker.getLatLng();
      if (nav.active || busy) { destMarker.setLatLng([state.dest.lat, state.dest.lon]); return; } // not while running or planning
      showPrefs();
      setDest(p.lat, p.lng, 'your pin on the map', { pan: false });
    });
  } else {
    destMarker.setLatLng([lat, lon]);
  }
  showDestMarker(state.runStyle === 'oneway');
  if (pan && state.start) map.fitBounds(glBounds([[state.start.lat, state.start.lon], [lat, lon]]), mapPadding());
  else if (pan) map.setView([lat, lon], Math.max(map.getZoom(), 14));
  $('destLine').innerHTML = `Finishing at <b>${escapeHtml(label)}</b>`;
  $('destInput').value = label === 'your pin on the map' ? '' : label; // a pin dropped by hand is not a searched place
  $('destClear').hidden = !$('destInput').value;
  updateGoButton();
}
function clearDest() {
  state.dest = null;
  showDestMarker(false);
  $('destLine').textContent = 'Tap the map to drop the finish pin, or search above';
  updateGoButton();
}
let destShown = false;
function showDestMarker(show) {
  if (!destMarker) return;
  const want = show && !!state.dest;
  if (want === destShown) return;
  destShown = want;
  if (want) destMarker.addTo(map);
  else destMarker.remove();
}

// Tracks, stadiums and parks around the start, shown before any route is asked
// for. The map it downloads is the one the route search will use anyway.
let previewToken = 0;
function previewSpots() {
  const { start } = state;
  if (!start) return;
  const token = ++previewToken;
  const hint = $('spotsHint');
  hint.hidden = false;
  hint.textContent = 'Looking for running tracks and parks nearby…';
  clearTimeout(previewSpots.timer);
  const show = (spots, final) => {
    if (token !== previewToken) return; // the start moved meanwhile
    state.spots = spots;
    if (!state.routes.length) drawPlaces(spots, $('spotsPrefs'));
    hint.hidden = false;
    hint.textContent = spots.length
      ? `${spots.length} running spot${spots.length > 1 ? 's' : ''} nearby · tap one to plan your laps`
      : final ? 'No athletics tracks or stadiums near here' : 'Looking for running tracks and parks nearby…';
    $('spotsEmpty').hidden = !(final && !spots.length);
  };
  previewSpots.timer = setTimeout(async () => {
    try {
      // 1) Stadiums and tracks city-wide, from a quick lookup: pins within seconds.
      const scanned = await engine.scanSpots(start.lat, start.lon);
      if (token !== previewToken) return;
      show(await engine.spotsNear(start.lat, start.lon, 8500, { scanned }), false);
      // 2) Then the map around the start: parks with their loops, and streets to run to the spots.
      show(await engine.previewSpots(start.lat, start.lon, { distanceKm: Math.max(5, state.distanceKm || 5) }), true);
    } catch {
      if (token === previewToken) hint.hidden = true;
    }
  }, 350);
}

function updateGoButton() {
  // One way has no distance to type: the run is as long as the way from the start to the finish.
  const oneWay = state.runStyle === 'oneway';
  $('goBtn').disabled = busy || !state.start || (oneWay ? !state.dest : !state.distanceValid);
  // With no start yet the button names what is missing, instead of fading with no reason.
  // By time with no pace chosen, the button says that too (a grey button with its usual words gave no reason).
  const noPace = !oneWay && state.planBy === 'min' && !state.paceRange;
  $('goBtn').textContent = !state.start ? 'Set a start point first' : noPace ? 'Pick a pace first' : $('goBtn').classList.contains('working') ? 'Finding your routes…' : state.mode === 'tour' ? 'Find my tour routes' : 'Find my routes';
  renderOffline();
}

// ---------- Offline pack ----------
// "Download this area for offline use": on hotel Wi-Fi, before the run. The streets, heights
// and map picture around the start are kept on the phone for 14 days; planning, the map and
// the voice then work with no connection (search and landmark stories do not).
function renderOffline() {
  const btn = $('offlineBtn'), note = $('offlineNote');
  btn.hidden = !state.start || !!nav.active;
  btn.disabled = busy;
  const pack = state.start ? offlinePackAt(state.start.lat, state.start.lon) : null;
  note.hidden = !pack;
  if (pack) {
    const until = new Date(pack.time + 14 * 86400000).toLocaleDateString(isHebrew() ? 'he-IL' : undefined, { day: 'numeric', month: 'short' });
    note.textContent = `Saved on this phone until ${until}: the map and the streets within ${U.lenShort(pack.radius)}`;
    btn.textContent = 'Download this area again';
  } else btn.textContent = 'Download this area for offline use';
}
$('offlineBtn').addEventListener('click', async () => {
  if (!state.start || busy) return;
  if (navigator.onLine === false) return toast('You are offline. Download the area while you have a connection.', 'error');
  busy = true;
  updateGoButton();
  status('Getting ready…');
  try {
    const { lat, lon, label } = state.start;
    const pack = await downloadPack({ lat, lon, label, radius: packRadius(state.distanceKm), engine, onStatus: status });
    toast(`Saved for offline use: the map and the streets within ${U.lenShort(pack.radius)} of your start, for 14 days.${pack.missing ? ' A few map pieces did not load; the rest is saved.' : ''}`);
  } catch (err) {
    console.error(err);
    toast(err.message || 'The download did not finish. Try again on a better connection.', 'error');
  } finally {
    busy = false;
    status(null);
    updateGoButton();
  }
});

// ---------- Location ----------
function locate({ quiet = false } = {}) {
  const found = (lat, lon) => {
    $('locateBtn').classList.remove('busy');
    setStart(lat, lon, 'Your location');
  };
  const failed = () => {
    $('locateBtn').classList.remove('busy');
    if (!quiet) toast("Couldn't get your location. Search for a place or tap the map instead.", 'error');
  };
  // In the iPhone app the phone itself is asked, so the permission question is the app's
  // ("Allow RunTheTown…") and not the web view's, which would say "localhost".
  if (isNative()) {
    $('locateBtn').classList.add('busy');
    nativeLocateOnce().then((p) => found(p.lat, p.lon), failed);
    return;
  }
  if (!navigator.geolocation) return quiet || toast('Location is not available in this browser.', 'error');
  $('locateBtn').classList.add('busy');
  navigator.geolocation.getCurrentPosition((pos) => found(pos.coords.latitude, pos.coords.longitude), failed, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}
$('locateBtn').addEventListener('click', () => {
  showPrefs();
  locate();
});

// ---------- Search with autocomplete (Photon, built on OpenStreetMap) ----------
const ICONS = {
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  hotel: '<svg viewBox="0 0 24 24"><path d="M3 20V6M3 14h18v6M21 14v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="10.5" r="1.8"/></svg>',
  street: '<svg viewBox="0 0 24 24"><path d="M8 3 5 21M16 3l3 18M12 4v3M12 10v4M12 17v3"/></svg>',
  city: '<svg viewBox="0 0 24 24"><path d="M4 21V9l5-3v15M9 21V4l6 3v14M15 21v-9l5 2v7M3 21h18"/></svg>',
  park: '<svg viewBox="0 0 24 24"><path d="M12 22v-6M7 16h10l-5-13-5 13z"/></svg>',
  loc: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
};

function iconFor(p) {
  const v = p.osm_value || '';
  if (/hotel|hostel|guest_house|motel|apartment/.test(v)) return ICONS.hotel;
  if (p.osm_key === 'highway' || p.type === 'street') return ICONS.street;
  if (/park|garden|beach|nature/.test(v)) return ICONS.park;
  if (/city|town|village|suburb|neighbourhood|quarter/.test(v) || p.type === 'city' || p.type === 'district') return ICONS.city;
  return ICONS.pin;
}

function photonToItem(f) {
  const p = f.properties || {};
  const streetLine = [p.street, p.housenumber].filter(Boolean).join(' ');
  const main = p.name || streetLine || p.city || 'Unnamed place';
  // Under the name: the address when the row is a named place, then the town it is in, and
  // only the town (Uri, Nov 30, 2026: "make just city not country"). The quarter, the region
  // and the country the search service also sends are left out; a row that is a town itself
  // has nothing under it. Where the service names no town, the quarter or locality stands in.
  const town = p.city || p.district || p.locality || '';
  const secondary = [p.name ? streetLine : '', town !== main ? town : '']
    .filter(Boolean)
    .filter((x, i, arr) => arr.indexOf(x) === i)
    .join(', ');
  const [lon, lat] = f.geometry.coordinates;
  // The street the run starts on: an address's own street, or the street itself.
  const street = p.street || (p.osm_key === 'highway' || p.type === 'street' ? p.name : '') || null;
  return { main, secondary, lat, lon, street, icon: iconFor(p) };
}

// Bold the parts of the suggestion that match what was typed.
function highlight(text, query) {
  const words = query.trim().split(/\s+/).filter((w) => w.length > 0).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return escapeHtml(text);
  const re = new RegExp(`(${words.join('|')})`, 'gi');
  return text
    .split(re)
    .map((part, i) => (i % 2 ? `<b>${escapeHtml(part)}</b>` : escapeHtml(part)))
    .join('');
}

// One search box with its list of suggestions: the start point in the top bar, and the
// finish of a one-way run inside the sheet. `onPick(item)` gets the chosen place (or
// { isLocation: true } for "Your location", offered first in an empty box when
// `offerLocation` is set); `onClear` runs when the box is emptied with its button.
// The search box asks two ways (see fetchSuggestions). Our proxy first: it answers from its
// cache and is one polite caller for all phones. But the public search service turns away
// a share of what comes from Cloudflare's addresses, where the proxy runs (about one
// request in seven on Nov 30, 2026; on Dec 4 nearly all of them for an evening, and a demo's
// searches all ended in "not answering"); asked from the phone itself it answered 40 of 40
// while the proxy lost 3 of the same 40. So the moment the proxy fails, or when it has not
// answered within SEARCH_HEDGE_MS, the phone asks the service itself. SEARCH_WAIT_MS is
// how long both are given before the list says so and offers a plain look-up instead.
const SEARCH_WAIT_MS = 6000;
// When our proxy has not answered a search in this long, the search service itself is asked too.
const SEARCH_HEDGE_MS = 900;
// A search still unanswered after this long: the row that looks up what was typed is offered.
const SEARCH_SLOW_MS = 2500;
const SEARCH_ASKS = 3;
const SEARCH_ASK_PAUSE_MS = 300;
// Does a row still fit what is typed now? Every word typed must begin a word of the row
// (apostrophes aside: "Givat zeev" is the map's "Giv'at Ze'ev").
function rowFits(it, q) {
  const plain = (t) => String(t || '').toLowerCase().replace(/['’׳`]/g, '').split(/[\s,;:·()\/-]+/).filter(Boolean);
  const words = plain(`${it.main} ${it.secondary || ''}`);
  return plain(q).every((w) => words.some((x) => x.startsWith(w)));
}
function attachSearch({ input, list, clearBtn, onPick, onClear = null, offerLocation = false }) {
  const ac = { items: [], active: -1, timer: null, controller: null, query: '', pending: false, answered: [] };
  const prefix = input.id;

  // The streets of the map already on the phone that match what was typed: offered at
  // once, with no connection and no search service (see RouteEngine.streetsNamed). One
  // name is a street in several towns: each row says which town, as the map names it.
  function streetsOnTheMap(q) {
    const near = state.start ? [state.start.lat, state.start.lon] : null;
    return engine.streetsNamed(q, { near, limit: 3 }).map((s) => ({ main: isHebrew() ? s.local : s.name, secondary: (isHebrew() ? s.townLocal : s.town) || s.town || 'Street on your map', lat: s.lat, lon: s.lon, street: s.name, icon: ICONS.street, isLocal: true }));
  }
  // What the list can show before the service has answered for `q`: the streets of the
  // map, then the rows of its last answer that still fit (typing "Givat zeev" letter by
  // letter, the town found at "Givat z" stays on the list while "Givat ze" is asked).
  // The cities and towns the phone already knows by name that match what was typed:
  // offered at once, like the streets, with no search service. First those of the map
  // around the runner (the labels of its widest tiles, down to a village: see
  // RouteEngine.placesNamed), then the cities of the whole world from the list the app
  // carries (cities.js), so "Lisbon" is found from Tel Aviv with no service at all. Three
  // rows at most. A town's row has nothing under its name.
  const TOWN_ROWS = 3;
  function townsOnThePhone(q) {
    const c = state.start ? { lat: state.start.lat, lng: state.start.lon } : map.getCenter();
    const near = [c.lat, c.lng];
    const row = (p) => ({ main: (isHebrew() ? p.local : p.name) || p.name, secondary: '', lat: p.lat, lon: p.lon, icon: ICONS.city, isLocal: true, isPlace: true });
    const rows = engine.placesNamed(q, { near: state.start ? near : null, limit: 2 }).map(row);
    for (const p of citiesNamed(q, { near, limit: TOWN_ROWS })) {
      if (rows.length >= TOWN_ROWS) break;
      const r = row(p);
      // The same city from both: one name within a city's breadth, or one spot.
      const same = (o) => { const d = haversine(o.lat, o.lon, r.lat, r.lon); return d < 2500 || (d < 30000 && cityPlain(o.main) === cityPlain(r.main)); };
      if (!rows.some(same)) rows.push(r);
    }
    return rows;
  }
  // Everything the phone can offer by itself for `q`: towns first, then streets of the map.
  const fromThePhone = (q) => [...townsOnThePhone(q), ...streetsOnTheMap(q)];
  function rowsAtOnce(q) {
    const near = fromThePhone(q);
    const kept = ac.answered.filter((it) => rowFits(it, q) && !near.some((n) => sameStreet(n, it)));
    return [...near, ...kept].slice(0, 6);
  }
  // A row of the phone's own and a row of the service are the same thing: same name, same
  // spot (a street within a few hundred metres; a town's two labels may lie kilometres
  // apart, and one may be the longer form of the other: "Tel Aviv" and "Tel Aviv-Yafo").
  const sameStreet = (a, b) => {
    if (!(a.isPlace || b.isPlace)) return a.main.toLowerCase() === b.main.toLowerCase() && haversine(a.lat, a.lon, b.lat, b.lon) < 600;
    const [x, y] = [cityPlain(a.main), cityPlain(b.main)];
    const alike = x === y || (!a.secondary && !b.secondary && (x.startsWith(y + ' ') || y.startsWith(x + ' ')));
    return alike && haversine(a.lat, a.lon, b.lat, b.lon) < 8000;
  };

  // Suggestions for what was typed, in two steps. On the keystroke itself (beginSearch) the
  // runner sees that the search is on its way, with what is known already: any street of
  // the loaded map that matches, and what the service said a letter ago. A moment later
  // (fetchSuggestions, once the typing pauses) the search service is asked; it gets
  // SEARCH_WAIT_MS, and when it is slow, down or has nothing, the list still offers a way
  // on: the rows it has, and one that looks up exactly what was typed. The list is never
  // left silent.
  function beginSearch(q) {
    ac.controller?.abort();
    ac.controller = null;
    ac.pending = true;
    renderSuggestions(rowsAtOnce(q), q, { note: 'Searching…' });
    // The towns of the map's streets are read once per map; when they come in while this
    // search is still waiting, its rows are written again with them.
    if (!engine.area?.towns) engine.streetTowns().then(() => { if (ac.pending && input.value.trim() === q) renderSuggestions(rowsAtOnce(q), q, { note: 'Searching…' }); });
    // The same for the list of the world's cities, read the first time a search box is used.
    if (!citiesReady()) loadCities().then((ok) => { if (ok && ac.pending && input.value.trim() === q) renderSuggestions(rowsAtOnce(q), q, { note: 'Searching…' }); });
    // The same for the towns of the region, around the start or, before there is one,
    // around what the map shows.
    if (!engine.region) {
      const c = state.start ? { lat: state.start.lat, lng: state.start.lon } : map.getCenter();
      engine.regionTowns(c.lat, c.lng).then(() => { if (ac.pending && input.value.trim() === q) renderSuggestions(rowsAtOnce(q), q, { note: 'Searching…' }); });
    }
  }
  async function fetchSuggestions(q) {
    ac.controller?.abort();
    const ctrl = (ac.controller = new AbortController());
    const c = state.start ? { lat: state.start.lat, lng: state.start.lon } : map.getCenter();
    // The position only leans the suggestions towards where the runner is: to the nearest
    // kilometre is enough, and nothing finer leaves the phone with a search.
    const query = `?q=${encodeURIComponent(q)}&limit=12&lang=en&lat=${c.lat.toFixed(2)}&lon=${c.lng.toFixed(2)}`;
    const ask = async (url) => {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(res.status);
      return res.json();
    };
    // Our proxy. With the service itself as a second way, one refusal is enough to go
    // there; without one (no proxy configured), the same question is asked again.
    const direct = directSearchUrl(query);
    const asks = direct ? 1 : SEARCH_ASKS;
    const askProxy = async () => {
      for (let n = 1; ; n++) {
        try {
          return await ask(searchUrl(query));
        } catch (err) {
          if (err.name === 'AbortError' || n >= asks) throw err;
          await new Promise((r) => setTimeout(r, SEARCH_ASK_PAUSE_MS)); // turned away: the same question again, in a moment
          if (ctrl.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
      }
    };
    let late = false;
    const limit = setTimeout(() => { late = true; ctrl.abort(); }, SEARCH_WAIT_MS);
    // The runner is still waiting after a moment: the row that looks up exactly what was
    // typed joins the list, so there is always something to tap while the service is slow.
    const slow = setTimeout(() => { if (ac.pending && input.value.trim() === q) renderSuggestions(rowsAtOnce(q), q, { note: 'Searching…', manual: true }); }, SEARCH_SLOW_MS);
    try {
      // Asked two ways, so that one server having a bad hour, or a network that cannot
      // reach it, does not leave the list empty: our proxy first, and when it has not
      // answered within SEARCH_HEDGE_MS (or has failed), the search service itself.
      const { value: data } = await firstAnswer(askProxy, direct ? () => ask(direct) : null, SEARCH_HEDGE_MS);
      if (input.value.trim() !== q) return; // user kept typing
      // Long streets come back once per OSM segment: keep one of each.
      const seen = new Set();
      const items = (data.features || []).map(photonToItem).filter((it) => {
        const key = `${it.main}|${it.secondary}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      ac.answered = items;
      // A street the map on the phone offers and the service knows too is listed once, in
      // the service's words (it knows the town and the quarter for certain); the map's
      // other streets stay on top, being the ones nearest the runner.
      const mapped = fromThePhone(q);
      const near = mapped.filter((n) => !items.some((it) => sameStreet(n, it)));
      const known = items.filter((it) => mapped.some((n) => sameStreet(n, it)));
      const rest = items.filter((it) => !known.includes(it));
      ac.pending = false;
      // The credit names the service that answered: our proxy says so when it was its stand-by.
      renderSuggestions([...known, ...near, ...rest].slice(0, 6), q, { credit: items.length > 0 && (data.provider === 'geoapify' ? 'Geoapify' : 'Photon'), manual: !items.length });
    } catch (err) {
      if (err.name === 'AbortError' && !late) return; // a newer search took its place
      if (input.value.trim() !== q) return;
      ac.pending = false;
      renderSuggestions(rowsAtOnce(q), q, { note: 'Suggestions are not answering right now.', manual: true });
    } finally {
      clearTimeout(limit);
      clearTimeout(slow);
    }
  }

  // The list under the box. `note`: a quiet line at its end ("Searching…"). `manual`: a row
  // that looks up exactly what was typed. `credit`: the search service to credit under the
  // list ('Photon' or 'Geoapify'), when the rows are a service's.
  function renderSuggestions(items, q, { note = '', manual = false, credit = false } = {}) {
    ac.items = items.slice();
    ac.query = q;
    ac.active = -1;
    list.innerHTML = '';
    if (!q) {
      // Empty box: offer the runner's own location first, like a maps app (for the start only).
      ac.items = offerLocation ? [{ main: 'Your location', secondary: 'Use GPS', icon: ICONS.loc, isLocation: true }] : [];
      if (!ac.items.length) return closeList();
    }
    if (q && !items.length && !note) list.innerHTML = `<li class="muted">${escapeHtml('No matching places')}</li>`;
    if (q && manual) ac.items.push({ main: `Search for “${q}”`, secondary: 'Looks up exactly what you typed', icon: ICONS.pin, isManual: true });
    ac.items.forEach((it, i) => {
      const li = document.createElement('li');
      li.id = `${prefix}-sugg-${i}`;
      li.setAttribute('role', 'option');
      li.innerHTML = `<span class="ico${it.isLocation ? ' loc' : ''}">${it.icon}</span>
        <span class="txt"><span class="main">${it.isLocation || it.isManual ? escapeHtml(it.main) : highlight(it.main, q)}</span>
        <small>${escapeHtml(it.secondary || '')}</small></span>`;
      li.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the box
      li.addEventListener('click', () => choose(i));
      li.addEventListener('mousemove', () => setActive(i));
      list.appendChild(li);
    });
    if (note) list.insertAdjacentHTML('beforeend', `<li class="muted" role="presentation">${escapeHtml(note)}</li>`);
    if (q && credit) list.insertAdjacentHTML('beforeend', `<li class="powered" role="presentation">${credit === 'Geoapify' ? 'Powered by Geoapify · © OpenStreetMap' : 'Search by Photon · © OpenStreetMap'}</li>`);
    openList();
  }

  function openList() {
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  function closeList() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function setActive(i) {
    ac.active = i;
    [...list.querySelectorAll('li[role=option]')].forEach((li, k) => li.classList.toggle('active', k === i));
    if (i >= 0) input.setAttribute('aria-activedescendant', `${prefix}-sugg-${i}`);
  }

  function choose(i) {
    const it = ac.items[i];
    if (!it) return;
    clearTimeout(ac.timer); // a search about to start for what was typed is no longer wanted
    closeList();
    input.blur();
    if (it.isLocation) {
      input.value = '';
      clearBtn.hidden = true;
      return onPick({ isLocation: true });
    }
    if (it.isManual) return lookUp(input.value.trim());
    input.value = it.main;
    clearBtn.hidden = false;
    onPick(it);
  }

  // Enter: the highlighted suggestion, else the first one, else one plain geocode (Nominatim).
  // While the suggestions are still on their way, Enter looks up what was typed as it is.
  function submit() {
    if (ac.active >= 0) return choose(ac.active);
    const q = input.value.trim();
    if (!q) return;
    if (!ac.pending && ac.items.length && ac.query === q && !ac.items[0].isLocation) return choose(0);
    return lookUp(q);
  }

  // One plain look-up of exactly what was typed (Nominatim): the first place found is taken.
  async function lookUp(q) {
    if (!q) return;
    clearTimeout(ac.timer);
    ac.controller?.abort(); // the suggestions for it are no longer waited for
    ac.pending = false;
    closeList();
    input.blur();
    // The runner is told the look-up is on its way, and it is not waited for for ever.
    status('Searching\u2026');
    const ctrl = new AbortController();
    const limit = setTimeout(() => ctrl.abort(), 2 * SEARCH_WAIT_MS);
    try {
      // One look-up, asked two ways like the suggestions: our proxy, and when it is slow
      // or turns the question away, Nominatim itself.
      const path = `/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
      const ask = async (url) => {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error(res.status);
        const list = await res.json();
        if (!Array.isArray(list)) throw new Error('no list');
        return list;
      };
      const direct = directNominatimUrl(path);
      const { value: [hit] } = await firstAnswer(() => ask(nominatimUrl(path)), direct ? () => ask(direct) : null, 2 * SEARCH_HEDGE_MS);
      status('');
      if (!hit) return toast('No places found for that search.', 'error');
      const it = { main: hit.display_name.split(', ')[0], lat: +hit.lat, lon: +hit.lon };
      input.value = it.main;
      clearBtn.hidden = false;
      onPick(it);
    } catch {
      status('');
      toast('Search is unavailable right now. Tap the map instead.', 'error');
    } finally {
      clearTimeout(limit);
    }
  }

  input.addEventListener('input', () => {
    const q = input.value.trim();
    clearBtn.hidden = !input.value;
    clearTimeout(ac.timer);
    if (!q) { ac.controller?.abort(); ac.pending = false; return renderSuggestions([], ''); }
    if (q.length < 2) return;
    beginSearch(q);
    ac.timer = setTimeout(() => fetchSuggestions(q), 220);
  });
  input.addEventListener('focus', () => {
    loadCities(); // the list of the world's cities, ready by the time a letter is typed
    if (!input.value.trim()) renderSuggestions([], '');
    else if (ac.items.length) openList();
  });
  input.addEventListener('blur', () => setTimeout(closeList, 120));
  input.addEventListener('keydown', (e) => {
    const n = ac.items.length;
    if (e.key === 'ArrowDown' && n) {
      e.preventDefault();
      if (list.hidden) openList();
      setActive((ac.active + 1) % n);
    } else if (e.key === 'ArrowUp' && n) {
      e.preventDefault();
      setActive((ac.active - 1 + n) % n);
    } else if (e.key === 'Escape') {
      closeList();
    } else if (e.key === 'Enter' && !input.form) {
      e.preventDefault(); // a box outside a form (the finish) submits from here
      submit();
    }
  });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    clearBtn.hidden = true;
    input.focus();
    renderSuggestions([], '');
    onClear?.();
  });
  return { submit, close: closeList };
}

const startSearch = attachSearch({
  input: $('searchInput'), list: $('searchResults'), clearBtn: $('clearBtn'), offerLocation: true,
  onPick: (it) => { showPrefs(); if (it.isLocation) return locate(); setStart(it.lat, it.lon, it.main, { street: it.street }); },
});
$('searchForm').addEventListener('submit', (e) => { e.preventDefault(); startSearch.submit(); });
// The finish of a one-way run, searched from inside the sheet.
attachSearch({
  input: $('destInput'), list: $('destResults'), clearBtn: $('destClear'),
  onPick: (it) => setDest(it.lat, it.lon, it.main),
  onClear: clearDest,
});

// ---------- Preferences ----------
const MIN_KM = 1;
const LONG_RUN_KM = 15;
state.distanceValid = true;

// The runner turns a wheel to the distance, or to the time: nothing is typed. The wheel
// shows the unit on screen (the planner works in km); how it works is in js/wheel.js.
const limits = () => ({ min: Math.round(U.fromKm(MIN_KM) * 10) / 10, max: Math.round(U.fromKm(MAX_DISTANCE_KM) * 10) / 10 });
const MIN_MIN = 10, MAX_MIN = 360; // minutes, when the run is planned by time
// The planner's distance as the wheel shows it: in the unit on screen, to one decimal.
const shownDistance = () => Math.round(U.fromKm(state.distanceKm) * 10) / 10;
// The tick under the finger as a row passes the band: the phones' own (the website has none).
const wheelTick = () => { nativeTick(); };
// A value as the row and a screen reader give it: "5.3 km", "45 min", "1 h 30 min" (pairs of a number and its unit).
const wheelParts = (v, byTime) => (!byTime ? [[v, U.unit]] : v < 60 ? [[v, 'min']] : v % 60 ? [[Math.floor(v / 60), 'h'], [v % 60, 'min']] : [[v / 60, 'h']]);
const wheelSaid = (byTime) => (v) => wheelParts(v, byTime).map(([n, u]) => `${n} ${tr(u)}`).join(' ');
// The words on a wheel's sliders and beside its columns, for a distance or for a time.
function wheelWords(box, byTime) {
  const [a, b] = box.querySelectorAll('input');
  const [w1, w2] = box.querySelectorAll('.wheel-word');
  a.setAttribute('aria-label', byTime ? 'Hours' : U.mi ? 'Miles' : 'Kilometers');
  b.setAttribute('aria-label', byTime ? 'Minutes' : U.mi ? 'Tenths of a mile' : 'Tenths of a kilometer');
  w1.textContent = byTime ? 'h' : '';
  w2.textContent = byTime ? 'min' : U.unit;
}
const planWheel = new Wheel($('distanceWheel'), { onChange: () => readDistance(), onTick: wheelTick });
// The wheel set to what the planner holds: the minutes, or the distance (every tenth has its row).
function showOnWheel() {
  const byTime = state.planBy === 'min';
  const { min, max } = limits();
  planWheel.show(byTime ? timeWheel(MIN_MIN, MAX_MIN) : distanceWheel(min, max), byTime ? state.minutes : shownDistance(), wheelSaid(byTime));
  wheelWords($('distanceWheel'), byTime);
}
// The row over the wheel says the choice, the number as large as it always was.
function writeWheelRow() {
  const byTime = state.planBy === 'min';
  $('distanceRowName').textContent = byTime ? 'Time' : 'Distance';
  $('distanceNow').innerHTML = wheelParts(planWheel.value, byTime).map(([n, u]) => `<b data-no-i18n>${n}</b><span>${u}</span>`).join('');
}
// An opened wheel is brought wholly into view: above the bar of the main button, which lies
// over the foot of the sheet (on a small phone the wheel's last rows were under it), and under
// the sheet's own top.
function revealWheel(box) {
  const sheet = $('sheet');
  const r = box.getBoundingClientRect();
  const foot = Math.min(sheet.getBoundingClientRect().bottom, $('goBtn').closest('.go-bar').getBoundingClientRect().top) - 8;
  const head = sheet.getBoundingClientRect().top + 28; // under the handle
  if (r.bottom > foot) sheet.scrollTop += Math.min(r.bottom - foot, r.top - head);
  else if (r.top < head) sheet.scrollTop -= head - r.top;
}
let wheelLifted = null; // where the sheet rested before the distance's wheel lifted it
let timeLifted = null; // where the sheet rested before a tap on Time lifted it
// The wheel opens under its row and closes again. Opening lifts the sheet, so all of the wheel
// is in view (a phone's sheet rests half open, with the wheel's foot under the button).
function openWheel(open) {
  const was = !$('distanceWheel').hidden;
  $('distanceWheel').hidden = !open;
  $('distanceRow').setAttribute('aria-expanded', String(open));
  if (!open) {
    // The sheet the wheel lifted goes back to where it rested, and the map is seen again. (Not
    // by time: there the sheet stays up for the pace.)
    if (was && wheelLifted && state.planBy === 'km') setSheet(wheelLifted);
    wheelLifted = null;
    return;
  }
  openPaceWheel(false); // one wheel at a time: two would fill the sheet
  planWheel.place();
  if (sheetPos() !== 'full') { wheelLifted = sheetPos(); setSheet('full'); }
  setTimeout(() => revealWheel($('distanceBox')), 280); // once the sheet has risen
}
$('distanceRow').addEventListener('click', () => openWheel($('distanceWheel').hidden));
function readDistance() {
  const v = planWheel.value;
  const msg = $('distanceMsg');
  let ok = true;
  writeWheelRow();
  if (state.planBy === 'min') {
    // So many minutes at the pace the runner chose. No pace is assumed: without one, no search.
    const range = state.paceRange;
    ok = !!range;
    state.minutes = v;
    const km = (sPerKm) => Math.max(MIN_KM, Math.min(MAX_DISTANCE_KM, Math.round(((v * 60) / sPerKm) * 10) / 10));
    if (ok) state.distanceKm = km((range[0] + range[1]) / 2);
    // How far that is stands in the time's own box, where the eye is while the wheels turn. What
    // is missing (a pace) is said by the pace's box and by the main button, not by a red line.
    $('distanceAbout').textContent = ok ? `About ${U.len(state.distanceKm * 1000)}` : '';
    $('distanceAbout').hidden = !ok;
    msg.textContent = ok && state.distanceKm > LONG_RUN_KM ? 'Long run: the first map download for this area takes a few seconds longer.' : '';
  } else {
    $('distanceAbout').hidden = true;
    // The distance is taken from the wheel only when the runner turned it: a distance set from
    // elsewhere stays exactly what it was (4.9 km shown as 3 miles is still planned as 4.9 km).
    if (v !== shownDistance()) state.distanceKm = Math.round(U.toKm(v) * 10) / 10;
    msg.textContent = state.distanceKm > LONG_RUN_KM ? 'Long run: the first map download for this area takes a few seconds longer.' : '';
  }
  state.distanceValid = ok;
  updateGoButton();
}
// Distance or time on the wheel: each keeps the value it had.
function setPlanBy(by) {
  state.planBy = by;
  setSegment('planBy', by);
  $('paceBox').hidden = by !== 'min';
  if (by !== 'min') openPaceWheel(false);
  if (by === 'min') $('distanceHint').textContent = `${MIN_MIN}–${MAX_MIN} min`;
  else { const { min, max } = limits(); $('distanceHint').textContent = `${min}–${max} ${U.unit}`; }
  showOnWheel();
  readDistance();
}
$('planBy').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b || b.dataset.v === state.planBy) return;
  setPlanBy(b.dataset.v);
  // By time the runner needs the pace next: the sheet rises so its box is in view, above the
  // button (at its resting height it lay under it).
  if (b.dataset.v === 'min') {
    if (sheetPos() !== 'full') { timeLifted = sheetPos(); setSheet('full'); }
    setTimeout(() => revealWheel($('paceBox')), 280);
  } else if ($('distanceWheel').hidden) {
    // Back to the distance, the sheet Time lifted goes back to where it rested, and the map is
    // seen again (as when the distance's wheel closes).
    if (timeLifted && sheetPos() === 'full') setSheet(timeLifted);
    timeLifted = null;
  } else {
    // Back to the distance with its wheel open: the wheel is lifted into view as when it was
    // opened (a tap on the map lowers the sheet and left the open wheel under the button).
    timeLifted = null; // the wheel's closing decides where the sheet goes
    if (sheetPos() !== 'full') { wheelLifted = sheetPos(); setSheet('full'); }
    setTimeout(() => revealWheel($('distanceBox')), 280);
  }
});
// A distance chosen elsewhere (a run from the journal, laps at a track) is a distance: the wheel shows it as one, exactly.
function setDistanceKm(km) {
  state.distanceKm = Math.round(km * 10) / 10;
  setPlanBy('km');
}
// The pace of a run by time. It is chosen on a wheel of its own (minutes and seconds a
// kilometer, or a mile), in a box under the time's. Nothing is picked in advance: the box says
// "Pick a pace" until the runner opens it, and opening it chooses the pace it stands on, the
// runner's usual pace once the journal has a run (Uri, Dec 14, 2026). There are no named paces:
// Uri found them irrelevant (Dec 15, 2026).
const paceKept = (shown) => shown / (U.mi ? MILE / 1000 : 1); // seconds for the unit on screen as s/km, exact
// The wheel's ends, in seconds for the unit on screen: 3:00 to 10:00 a kilometer, 5:00 to 16:00 a mile.
const paceLimits = () => (U.mi ? { min: 300, max: 960 } : { min: 180, max: 600 });
const paceShown = (sPerKm) => Math.round(sPerKm * (U.mi ? MILE / 1000 : 1)); // s/km as seconds for the unit on screen
const paceSaid = (v) => `${paceShort(v)} ${tr(U.paceLabel())}`;
const paceOnWheel = new Wheel($('paceWheel'), { onChange: () => readPace(), onTick: wheelTick });
// The wheel set to the chosen pace; with none chosen yet, to where it will open: the runner's
// usual pace when the journal has one, else 6:00 a kilometer.
function showPaceWheel() {
  const { min, max } = paceLimits();
  const p = state.paceRange ? state.paceRange[0] : state.pace || paceKept(U.mi ? 600 : 360); // 6:00 a kilometer, 10:00 a mile
  paceOnWheel.show(paceWheel(min, max), Math.max(min, Math.min(max, paceShown(p))), paceSaid);
  $('paceUnit').textContent = U.paceLabel();
  writePaceRow();
}
// The box over the pace's wheel: the pace, or the words that ask for one.
function writePaceRow() {
  $('paceNow').innerHTML = state.paceRange ? `<b data-no-i18n>${paceShort(paceShown(state.paceRange[0]))}</b><span>${U.paceLabel()}</span>` : '<span class="wheel-ask">Pick a pace</span>';
}
function setPace(sPerKm) {
  state.paceRange = [sPerKm, sPerKm];
  writePaceRow();
  readDistance();
}
// The runner turned the pace's wheel. (The pace is taken from the wheel only when it was turned:
// the usual pace from the journal stays exactly what it was, in miles too.)
function readPace() {
  const v = paceOnWheel.value;
  if (state.paceRange && v === paceShown(state.paceRange[0])) return;
  setPace(paceKept(v)); // exact: rounded to whole seconds a kilometer, 5:00 a mile came back as 4:59
}
// The pace's wheel opens under its box, like the time's. Opening it is choosing: the pace the
// wheel stands on becomes the run's pace, shown in the box, and the runner turns it from there.
function openPaceWheel(open) {
  $('paceWheel').hidden = !open;
  $('paceRow').setAttribute('aria-expanded', String(open));
  if (!open) return;
  openWheel(false); // one wheel at a time: two would fill the sheet
  if (!state.paceRange) setPace(paceKept(paceOnWheel.value));
  paceOnWheel.place();
  if (sheetPos() !== 'full') setSheet('full');
  setTimeout(() => revealWheel($('paceBox')), 280);
}
$('paceRow').addEventListener('click', () => openPaceWheel($('paceWheel').hidden));
// The runner's usual pace, where the pace's wheel opens for a run by time: from the journal,
// again after every saved run; none before the first run is logged.
function refreshPace() {
  journal.list().then((runs) => {
    state.pace = runs.some((r) => r.pace > 0 && r.distance >= 1000) ? usualPace(runs) : null;
    if (!state.paceRange) showPaceWheel(); // not chosen yet: the wheel will open on the usual pace
    if (state.planBy === 'min') readDistance();
  }).catch(() => {});
}
showPaceWheel();
refreshPace();
// The wheel as the planner opens: closed, on the same distance every time (nothing is remembered).
showOnWheel();
writeWheelRow();
// Pressing the button puts the wheel away: the choice is made.
$('goBtn').addEventListener('click', () => { openWheel(false); openPaceWheel(false); });

$('landscape').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.pref === 'sights') return; // sightseeing is a mode (the Sightseeing tour), not a toggle
  const on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on));
  state.prefs[b.dataset.pref] = on;
});
$('terrain').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  state.terrain = b.dataset.terrain;
  for (const x of $('terrain').children) {
    x.classList.toggle('on', x === b);
    x.setAttribute('aria-checked', String(x === b));
  }
});

// ---------- Planning ----------
$('goBtn').addEventListener('click', async () => {
  readDistance();
  const oneWay = state.runStyle === 'oneway';
  if (!state.start || busy || (!oneWay && !state.distanceValid)) return;
  if (oneWay && !state.dest) return toast('Pick where the run should end: search a place or tap the map.', 'error');
  busy = true;
  $('planFail').hidden = true;
  planStatus('Getting ready…');
  try {
    const ask = {
      lat: state.start.lat,
      lon: state.start.lon,
      street: state.start.street || null,
      distanceKm: state.distanceKm,
      prefs: planPrefs(),
      terrain: state.terrain,
      onStatus: planStatus,
    };
    // One way: the way from the start to the finish, as long as it is (no distance is asked
    // for, so no longer way round is planned); otherwise loops from the start.
    const routes = oneWay
      ? await engine.planOneWay({ ...ask, distanceKm: 0, toLat: state.dest.lat, toLon: state.dest.lon, destName: state.dest.label })
      : await engine.plan(ask);
    state.routes = routes;
    showRoutes(routes);
    noteTown();
    if (routes.partialMap) toast('A few edge pieces of the map didn\u2019t load, so routes stay within the part that did.', 'error');
    if (routes.country) toast('Country run: there is no paved network here, so unpaved lanes and tracks are included. Watch your footing.');
  } catch (err) {
    console.error(err);
    // No connection and no saved area: say that, not "the servers are overloaded".
    if (navigator.onLine === false && !offlinePackAt(state.start.lat, state.start.lon)) toast('You are offline, and this area is not saved on the phone. Download it while you have a connection.', 'error');
    else if (!offerFailNote(err)) toast(err.message || 'Something went wrong. Please try again.', 'error');
  } finally {
    busy = false;
    planStatus(null);
  }
});
// "No route here": when planning comes up empty the app offers to say so to RunTheTown. Only
// a tap sends it, and what goes is said under the button's own words: the place to about a
// hundred metres, what was asked for, what the planner said. No name, no account, nothing typed
// (server/failures.js). Without it nobody learns where the planner fails.
let failNote = null;
function offerFailNote(err) {
  if (!PROXY || !state.start) return false;
  failNote = {
    lat: state.start.lat, lon: state.start.lon, km: state.distanceKm, mode: state.mode, shape: state.runStyle || 'loop',
    prefs: Object.keys(state.prefs).filter((k) => state.prefs[k]).join(','), reason: String(err?.message || 'failed').slice(0, 80),
    build: $('buildTag')?.dataset.build || 'dev', lang: currentLanguage(),
  };
  // Said once, here at the button, in the planner's own words: no red box over the map as well.
  $('planFailText').textContent = err?.message || 'No route came out for this start.';
  $('planFailSend').hidden = false;
  $('planFail').hidden = false;
  return true;
}
$('planFailSend').addEventListener('click', async () => {
  if (!failNote) return;
  $('planFailSend').hidden = true;
  try {
    const res = await fetch(`${PROXY}/failure`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(failNote) });
    $('planFailText').textContent = res.ok ? 'Thank you. Sent without your name: the place, what you asked for, and what the planner said.' : 'The note could not be sent just now.';
  } catch {
    $('planFailText').textContent = 'The note could not be sent just now.';
  }
  failNote = null;
});
// While routes are sought the button itself says so, and a line above it says what is being
// done: no box in the middle of the map. A screen reader hears the same words.
function planStatus(text) {
  $('goStatus').textContent = text || '';
  $('goBtn').classList.toggle('working', !!text);
  updateGoButton();
  if (text) sayAloud(text);
}

let lastTapped = -1; // the route whose line on the map the runner tapped last: a second tap on it opens the pop-up
function showRoutes(routes, { keep = false } = {}) {
  const keepIdx = keep ? state.selected : 0;
  if (!keep) lastTapped = -1;
  $('prefsView').hidden = true;
  $('resultsView').hidden = false;
  const oneWay = routes[0]?.type === 'oneway';
  const bits = [oneWay ? 'One way' : `${U.num(state.distanceKm * 1000)} ${U.unit}`];
  const p = state.prefs;
  if (p.green) bits.push('parks');
  if (p.water) bits.push('waterfront');
  if (p.quiet) bits.push('quiet');
  if (p.sights) bits.push('sightseeing');
  if (state.terrain !== 'any') bits.push(state.terrain);
  $('resultsSub').textContent = `${bits.join(' · ')} · from ${state.start.label}${oneWay && state.dest ? ` to ${state.dest.label}` : ''}`;
  // Fewer than three: only the landscape runs are offered (park paths, boardwalks, promenades).
  const note = $('resultsNote');
  if (note) note.textContent = (routes.length < 3 && !oneWay && !routes[0]?.savedId && routes.every((r) => (r.stats?.landFrac ?? r.stats?.promFrac) >= 0.6) ? 'Only the landscape runs are shown: park paths, boardwalks and promenades for most of the way. ' : '') + (routeTapped ? '' : 'Tap a route to see it on the map, then choose it.');

  const cards = $('cards');
  cards.innerHTML = '';
  routes.forEach((r, i) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.style.setProperty('--c', `var(--route-${i + 1})`);
    // The card: name, distance with the kind of route at the far end of its line, then the facts (climb & descent, traffic lights & road crossings,
    // landmarks on a tour) and the elevation profile.
    card.innerHTML = `
      <div class="card-name"><span class="swatch"></span>${escapeHtml(nameOf(r))}</div>
      <div class="card-dist">${U.num(r.distance, 2)}<small>${U.unit}</small>${r.type === 'outback' ? '<span class="badge">Out &amp; back</span>' : r.type === 'laps' ? '<span class="badge laps">Laps</span>' : r.type === 'oneway' ? '<span class="badge oneway">One way</span>' : ''}</div>
      <ul>${r.highlights.map((h) => `<li>${escapeHtml(inUnits(h))}</li>`).join('')}</ul>
      ${r.hasElevation ? profileSvg(r.profile) : ''}
      <span class="card-go">Choose this route</span>`;
    // A tap on the picked route, the one that shows "Choose this route", opens the pop-up: the
    // first route is picked when the routes arrive, so one tap is enough for it. A tap on
    // another route picks it (map and card light up).
    card.addEventListener('click', () => { const again = state.selected === i; lastTapped = i; selectRoute(i, { fit: true }); if (again) openRouteAsk(i); learnedToTap(); });
    cards.appendChild(card);
  });
  drawRoutes();
  drawPlaces(routes.places || []);
  renderRouteStrip();
  if (!keep) setSheet('half');
  selectRoute(keepIdx, { fit: !keep });
}

// ---------- Running spots: athletics tracks and big parks ----------
const fmtKmShort = (m) => U.lenShort(m);
// Card lines are written in km by the planner; in miles they are read out in miles and feet.
const inUnits = (text) => (U.mi ? String(text).replace(/(\d+(?:\.\d+)?) km\b/g, (_, v) => `${(Number(v) / (MILE / 1000)).toFixed(1)} mi`).replace(/(\d+) m\b/g, (_, v) => `${Math.round(Number(v) / 0.3048 / 10) * 10} ft`) : text);
const PLACE_ICON = {
  track: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="6"/><rect x="7.5" y="9.5" width="9" height="5" rx="2.5"/></svg>',
  stadium: '<svg viewBox="0 0 24 24"><path d="M3 9c0-2 4-3.5 9-3.5s9 1.5 9 3.5v6c0 2-4 3.5-9 3.5S3 17 3 15z"/><path d="M3 9c0 2 4 3.5 9 3.5s9-1.5 9-3.5"/></svg>',
  park: '<svg viewBox="0 0 24 24"><path d="M12 3 6 11h3l-3 5h5v4h2v-4h5l-3-5h3z"/></svg>',
};
const placesLayer = glLayerGroup().addTo(map); // pins stay while routes come and go
let drawnPlaces = []; // what the pins and the list currently show
function placeText(p) {
  if (p.kind === 'track') return `${fmtKmShort(p.lapM)} athletics track`;
  if (p.kind === 'stadium') return `${p.sport && p.sport !== 'multi' ? p.sport + ' ' : ''}stadium`;
  return `park loop of ${fmtKmShort(p.lapM)}`;
}
function drawPlaces(places, list = $('places')) {
  placesLayer.clearLayers();
  drawnPlaces = places;
  for (const el of [$('places'), $('spotsPrefs')]) { el.innerHTML = ''; el.hidden = true; }
  list.innerHTML = '';
  list.hidden = !places.length;
  // The list's heading is text on the page (not a style), so it is translated like the rest.
  if (places.length) list.insertAdjacentHTML('beforeend', '<div class="places-title">Running spots nearby</div>');
  places.forEach((p, i) => {
    const marker = glMarker(p.entry, {
      icon: glDivIcon({ className: '', html: `<div class="place-pin ${p.kind}">${PLACE_ICON[p.kind]}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
      zIndexOffset: 600,
    })
      .bindPopup(placePopup(p, i, null), { maxWidth: 280 })
      .addTo(placesLayer);
    p._marker = marker;
    // Website and details are looked up the first time the pin is opened.
    marker.on('popupopen', () => {
      if (p._details) return;
      engine.placeDetails(p).then((d) => {
        if (!d?.failed) p._details = d || {}; // a failed lookup is tried again on the next open
        marker.setPopupContent(placePopup(p, i, d || {}));
      }).catch(() => {
        marker.setPopupContent(placePopup(p, i, {}));
      });
    });
    if (i >= 6) return; // the nearest few in the list, all on the map
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `place ${p.kind}`;
    row.innerHTML = `<i>${PLACE_ICON[p.kind]}</i><span><b>${escapeHtml(p.name)}</b><small>${placeText(p)} · ${fmtKmShort(p.fromStart)} away</small></span>`;
    row.addEventListener('click', () => {
      map.setView(p.entry, Math.max(map.getZoom(), 15));
      if (list === $('spotsPrefs') && state.runStyle === 'laps' && p.ring) runAtPlace(i);
      else marker.openPopup();
    });
    list.appendChild(row);
  });
}
// Popup for a running spot: name, what it is, links (website, Wikipedia, map), hours, entry.
function placePopup(p, i, d) {
  const links = fallbackLinks(p);
  const ext = (href, label, cls = '') => `<a class="place-link ${cls}" href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}</a>`;
  let info;
  if (!d) info = '<div class="place-info muted">Looking up its website…</div>';
  else {
    const bits = [];
    if (d.website) bits.push(ext(d.website, `Website · ${escapeHtml(d.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, ''))}`, 'site'));
    if (d.wikipedia) bits.push(ext(d.wikipedia.url, 'Wikipedia'));
    if (!d.website && !d.wikipedia) bits.push(ext(links.search, 'Search the web'));
    bits.push(ext(links.maps, 'Google Maps'));
    const facts = [];
    if (d.hours) facts.push(`Hours: ${escapeHtml(d.hours)}`);
    if (d.fee === 'free') facts.push('Free entry');
    else if (d.fee === 'paid') facts.push('Entry fee');
    if (d.access === 'private') facts.push('Members only');
    if (d.phone) facts.push(`<a href="tel:${escapeHtml(d.phone.replace(/[^+\d]/g, ''))}">${escapeHtml(d.phone)}</a>`);
    info = `<div class="place-info"><div class="place-links">${bits.join('')}</div>${facts.length ? `<div class="place-facts">${facts.join(' · ')}</div>` : ''}</div>`;
  }
  return `<div class="place-pop"><b>${escapeHtml(p.name)}</b>${p.local && p.local !== p.name ? ` <span dir="auto">${escapeHtml(p.local)}</span>` : ''}
    <small>${placeText(p)} · ${fmtKmShort(p.fromStart)} from your start</small>${info}
    ${p.ring ? `<button type="button" class="place-run" data-i="${i}">${p.kind === 'park' ? 'Run loops here' : 'Run laps here'}</button>` : '<div class="place-note">No running track outline on the map for this stadium</div>'}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.place-run');
  if (!b) return;
  runAtPlace(+b.dataset.i);
});
// "Run laps here": first ask how far, then build the lap route (there, laps, back) and show it as a card.
let askedPlace = null;
function runAtPlace(i) {
  const place = drawnPlaces[i];
  if (!place || !state.start || nav.active || busy) return; // not during a run or a search
  map.closePopup?.();
  askedPlace = place;
  $('lapsAskTitle').textContent = place.kind === 'park' ? `Loops in ${place.name}` : `Laps at ${place.name}`;
  // The wheel opens on the planner's distance: a wheel has no empty state, and this is the
  // distance the runner last said they want.
  const { min, max } = limits();
  lapsWheel.show(distanceWheel(min, max), shownDistance(), wheelSaid(false));
  wheelWords($('lapsWheel'), false);
  $('lapsMsg').classList.remove('error');
  $('lapsAsk').hidden = false;
  lapsWheel.place();
  readLapsKm();
  setTimeout(() => $('lapsKm').focus(), 50);
}
const lapsWheel = new Wheel($('lapsWheel'), { onChange: () => readLapsKm(), onTick: wheelTick });
function readLapsKm() {
  const v = lapsWheel.value; // the wheel is always on a distance the planner takes
  $('lapsGo').disabled = false;
  const msg = $('lapsMsg');
  msg.textContent = askedPlace?.lapM ? `One ${askedPlace.kind === 'park' ? 'loop' : 'lap'} is ${U.len(askedPlace.lapM)}` : '';
  if (askedPlace?.ring && state.start) {
    // What that distance means here: the real plan (laps, plus the way there and back).
    const r = engine.routeAtPlace(askedPlace, { lat: state.start.lat, lon: state.start.lon, distanceKm: U.toKm(v), prefs: planPrefs() });
    // Before the map reaches the spot, the way there is not known yet: say so instead of a lap count that will change.
    msg.textContent = r ? (r.highlights[1]?.includes('there and back') ? `${inUnits(r.highlights[0])} · ${inUnits(r.highlights[1])} · ${U.len(r.distance)} in total` : `Laps plus the way there and back from your start`) : '';
  }
  return Math.round(U.toKm(v) * 10) / 10;
}
function closeLapsAsk() {
  $('lapsAsk').hidden = true;
  askedPlace = null;
}
async function planLaps() {
  const km = readLapsKm();
  const place = askedPlace;
  if (km == null || !place || !state.start) return;
  if (busy) return toast('Still working on the last search — one moment.');
  closeLapsAsk();
  // The chosen distance becomes the app's distance too, so the next search matches.
  setDistanceKm(km);
  // The map must reach from the start to the spot (the spot list looks 8 km out, the
  // preview map only a few), or there is no way there and back to plan.
  const toPlace = haversine(state.start.lat, state.start.lon, place.lat, place.lon);
  busy = true;
  status('Loading the map to the track…');
  try {
    await engine.loadArea(state.start.lat, state.start.lon, Math.max(toPlace + 600, 1500), status);
  } catch (err) {
    console.error(err);
    toast(err.message || 'The map could not be loaded. Please try again.', 'error');
    busy = false;
    status(null);
    return;
  }
  busy = false;
  status(null);
  const route = engine.routeAtPlace(place, { lat: state.start.lat, lon: state.start.lon, distanceKm: km, prefs: planPrefs() });
  if (!route) return toast('The map around this spot isn\u2019t loaded yet. Set your start closer to it and try again.', 'error');
  route.place.wantedKm = km;
  // The lap run is the one route on offer; the spots stay on the map.
  const routes = Object.assign([route], { places: drawnPlaces });
  state.routes = routes;
  showRoutes(routes);
  selectRoute(0, { fit: true });
}
$('lapsBox').addEventListener('keydown', (e) => { if (e.key === 'Enter') planLaps(); });
$('lapsQuick').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { min, max } = limits();
  lapsWheel.show(distanceWheel(min, max), Number(U.mi ? b.dataset.mi : b.dataset.km), wheelSaid(false));
  readLapsKm();
});
$('lapsGo').addEventListener('click', planLaps);
$('lapsCancel').addEventListener('click', closeLapsAsk);
$('lapsAsk').addEventListener('click', (e) => { if (e.target === $('lapsAsk')) closeLapsAsk(); });

// "Tap a route to see it on the map, then choose it." is said until a route has been tapped once;
// after that the runner knows, and the line is put away (for this visit: nothing is remembered).
let routeTapped = false;
function learnedToTap() {
  if (routeTapped) return;
  routeTapped = true;
  const note = $('resultsNote');
  if (note) note.textContent = note.textContent.replace('Tap a route to see it on the map, then choose it.', '').trim();
}
function drawRoutes() {
  routeLayer.clearLayers();
  state.routes.forEach((r, i) => {
    const casing = glPolyline(r.latlngs, { color: offeredCasing(), weight: 9, opacity: 0.9, lineJoin: 'round' });
    const line = glPolyline(r.latlngs, { color: routeColor(i), weight: 5, opacity: 0.9, lineJoin: 'round' });
    for (const l of [casing, line]) l.on('click', () => { const again = lastTapped === i; lastTapped = i; selectRoute(i); if (again) openRouteAsk(i); });
    r._layers = { casing, line };
    casing.addTo(routeLayer);
    line.addTo(routeLayer);
  });
  kmLayer = glLayerGroup().addTo(routeLayer);
}

let kmLayer = null;
function selectRoute(i, { fit = false } = {}) {
  state.selected = i;
  state.routes.forEach((r, k) => {
    const on = k === i;
    r._layers.line.setStyle({ opacity: on ? 1 : 0.35, weight: on ? 6 : 4 });
    r._layers.casing.setStyle({ opacity: on ? 0.95 : 0 });
    if (on) {
      r._layers.casing.bringToFront();
      r._layers.line.bringToFront();
    }
  });
  [...$('cards').children].forEach((c, k) => c.classList.toggle('on', k === i));
  [...$('routeStrip').children].forEach((c, k) => c.classList.toggle('on', k === i));
  const card = $('cards').children[i];
  if (card && !isDesktop()) card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  drawKmMarkers(state.routes[i], routeColor(i));
  if (fit) map.fitBounds(glBounds(state.routes[i].latlngs), mapPadding());
}

function drawKmMarkers(route, color, layer = kmLayer) {
  layer.clearLayers();
  drawSights(route, layer);
  // A one-way run ends away from the start: its finish is labelled.
  if (route.type === 'oneway' && route.dest) {
    glMarker(route.dest, {
      interactive: false,
      icon: glDivIcon({
        className: '',
        html: `<div class="map-label" style="background:#fff;color:${MAP_INK};font:700 11px var(--text);padding:3px 7px;border-radius:8px;border:2px solid ${color};white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.25)">Finish</div>`,
        iconSize: [52, 22],
        iconAnchor: [26, 30],
      }),
    }).addTo(layer);
  }
  // Every place the run turns around: one for an out-and-back, each of them for several
  // out-and-backs on one promenade (a spot turned at twice is labelled once; a turn at the
  // start itself needs no label).
  const turnSpots = [];
  for (const spot of route.turns?.length ? route.turns.map((t) => [t.lat, t.lon]) : route.turnaround ? [route.turnaround] : []) {
    const far = (p) => haversine(spot[0], spot[1], p[0], p[1]) > 40;
    if (turnSpots.every(far) && (!route.turns || far(route.latlngs[0]))) turnSpots.push(spot);
  }
  for (const spot of turnSpots) {
    glMarker(spot, {
      interactive: false,
      icon: glDivIcon({
        className: '',
        html: `<div class="map-label" style="background:#fff;color:${MAP_INK};font:700 11px var(--text);padding:3px 7px;border-radius:8px;border:2px solid ${color};white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.25)">Turn around</div>`,
        iconSize: [84, 22],
        iconAnchor: [42, 30],
      }),
    }).addTo(layer);
  }
  let d = 0;
  let nextKm = 1;
  const pts = route.latlngs;
  for (let k = 1; k < pts.length; k++) {
    const seg = haversine(pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1]);
    while (d + seg >= nextKm * 1000 && nextKm * 1000 < route.distance - 150) {
      const t = (nextKm * 1000 - d) / seg;
      const lat = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t;
      const lon = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t;
      glMarker([lat, lon], {
        interactive: false,
        icon: glDivIcon({
          className: '',
          html: `<div class="map-label" style="background:${color};color:${inkOn(color)};font:700 10px var(--text);width:18px;height:18px;border-radius:50%;display:grid;place-items:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)">${nextKm}</div>`,
          iconSize: [18, 18],
          iconAnchor: [9, 9],
        }),
      }).addTo(layer);
      nextKm++;
    }
    d += seg;
  }
}

// Landmarks along the route: a star pin with the name (names hidden when crowded).
function drawSights(route, layer) {
  const list = route.sights || [];
  const labels = list.length <= 12;
  for (const sg of list) {
    const html = `<div class="sight-pin"><i>★</i>${labels ? `<span>${escapeHtml(sg.name)}</span>` : ''}</div>`;
    glMarker([sg.lat, sg.lon], { icon: glDivIcon({ className: '', html, iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: 500 })
      .bindPopup(`<b>${escapeHtml(sg.name)}</b>${sg.local && sg.local !== sg.name ? `<br><span dir="auto">${escapeHtml(sg.local)}</span>` : ''}<br><small>${escapeHtml(sg.kind || '')} · ${U.len(sg.at)} into the run</small>`)
      .addTo(layer);
  }
}

function showPrefs() {
  $('prefsView').hidden = false;
  $('resultsView').hidden = true;
  state.routes = [];
  $('routeStrip').hidden = true;
  setSheet('half');
  routeLayer.clearLayers();
  drawPlaces(state.spots || [], $('spotsPrefs'));
}
$('backBtn').addEventListener('click', showPrefs);

// ---------- Small helpers ----------
function profileSvg(profile) {
  if (!profile || profile.length < 2) return '';
  const W = 300;
  const H = 44;
  const maxD = profile[profile.length - 1][0] || 1;
  const zs = profile.map((p) => p[1]);
  const lo = Math.min(...zs);
  const hi = Math.max(...zs);
  const span = Math.max(hi - lo, 20); // keep flat routes looking flat
  const pts = profile.map(([d, z]) => [(d / maxD) * W, H - 4 - ((z - lo) / span) * (H - 10)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  return `<svg class="profile" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Elevation profile, ${Math.round(lo)}–${Math.round(hi)} m">
    <path class="area" d="${line}L${W},${H}L0,${H}Z"/><path class="line" d="${line}" vector-effect="non-scaling-stroke"/></svg>`;
}

function status(text) {
  $('status').hidden = !text;
  if (text) { $('statusText').textContent = text; sayAloud(text); }
}
// What the status box and the messages say, for a screen reader: written to a line that is
// always on the page (a box that was hidden a moment ago is not reliably read out). Emptied
// first, so the same message twice is read twice.
function sayAloud(text) {
  const line = $('liveSay');
  line.textContent = '';
  setTimeout(() => { line.textContent = text; }, 60);
}

let toastTimer;
// A message at the top of the screen. kind 'error' for one that reports a problem (the red
// box); anything else, good news included, is the plain dark box.
function toast(msg, kind) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('error', kind === 'error');
  t.hidden = false;
  sayAloud(msg);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 6000);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// ---------- Live navigation ----------
// Inside the native app (Capacitor) the phone's own speech engine, background GPS and
// keep-awake take over from the browser pieces.
const voice = isNative() ? new NativeVoice() : new Voice();
// Directions are spoken in the interface language when the device has a voice for it.
// Without one they stay in English, which beats silence.
const speechLang = () => { const l = currentLanguage(); return l !== 'en' && voice.voices?.[l] ? l : ''; };
const hebrewSpeech = () => speechLang() === 'he';
function say(parts, opts) {
  const l = speechLang();
  // Hebrew: what the table does not turn into Hebrew (a street's name in Latin letters) is
  // left to the English voice. The other languages share those letters, so their own voice
  // reads the whole sentence, names included.
  if (l === 'he') parts = parts.map((p) => { const he = tr(p.text); return he === p.text ? p : { text: he, lang: 'he' }; });
  else if (l) parts = parts.map((p) => (p.lang === 'he' ? p : { text: tr(p.text), lang: l }));
  return voice.say(parts, opts);
}

// Short sounds (Web Audio, made on the spot, no files). The context is created inside the
// Start tap, which browsers require before a page may make a sound.
let audioCtx = null;
function primeAudio() {
  try {
    audioCtx = audioCtx || new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch {
    audioCtx = null;
  }
}
function chime(name) {
  if (!audioCtx) return;
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const notes = name === 'offroute' ? [[740, 0], [988, 0.14]] : [[880, 0]]; // two rising notes: "recalculating"
    const t0 = audioCtx.currentTime + 0.02;
    for (const [hz, dt] of notes) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = hz;
      gain.gain.setValueAtTime(0.0001, t0 + dt);
      gain.gain.exponentialRampToValueAtTime(0.5, t0 + dt + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.22);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + dt);
      osc.stop(t0 + dt + 0.25);
    }
  } catch {
    /* no sound then */
  }
}
const screenLock = isNative() ? new NativeScreenLock() : new ScreenLock();
document.body.classList.toggle('native', isNative());
// Which app: the rows that are Apple's alone (Health, the Lock Screen card, the Watch) show in the iPhone app only.
document.body.classList.toggle('native-ios', nativePlatform() === 'ios');
document.body.classList.toggle('native-android', nativePlatform() === 'android');
// Android's health store, Health Connect, is part of Android 14 and later: its switch in Settings shows only where it is.
if (nativePlatform() === 'android') nativeHealthAvailable().then((there) => document.body.classList.toggle('health-connect', there));
const navLayer = glLayerGroup();
const nav = { active: null }; // { navigator, source, route, color, demo, ... }
const DEMO_RATES = [1, 6, 15];

// The route pop-up: name, distance, the facts, and the Start button.
// A line or two about each landmark on a tour, from Wikipedia, fetched one after the other
// once the route is chosen (the popup) and again at Start; each sight gets its `story` as it
// arrives, and the navigator reads it after calling the sight out.
async function loadStories(route) {
  if (!route?.sights?.length || route._storiesLoading) return;
  route._storiesLoading = true;
  try {
    for (const s of route.sights) {
      if (s.story !== undefined) continue;
      s.story = null;
      const found = await findStory(s, { lang: hebrewSpeech() ? 'he' : 'en' }).catch(() => null);
      if (found) { s.story = found.story; s.wiki = found.url; }
    }
  } finally {
    route._storiesLoading = false;
  }
}
function openRouteAsk(i) {
  const r = state.routes[i];
  if (!r) return;
  loadStories(r);
  $('routeAskName').textContent = nameOf(r);
  $('voiceBtn').textContent = voiceLabelText();
  // Run it now, or download it for later; a route already on the phone says until when.
  const kept = r.savedId ? savedRoutes().find((x) => x.id === r.savedId) : null;
  $('saveRouteBtn').hidden = !!kept;
  $('saveRouteNote').hidden = !kept;
  if (kept) $('saveRouteNote').textContent = `Downloaded: on this phone until ${untilDay(kept.until)}`;
  $('routeAsk').hidden = false;
}
function closeRouteAsk() {
  $('routeAsk').hidden = true;
}
$('routeAskClose').addEventListener('click', closeRouteAsk);
$('routeAsk').addEventListener('click', (e) => { if (e.target === $('routeAsk')) closeRouteAsk(); });
// A real run starts on a count of three: a moment to pocket the phone, and the run begins on a
// beat rather than on a tap. A tap on the count starts at once. The voice is unlocked inside
// the tap that asked for the run, since the count's end is not a tap. (A demo starts at once.)
let countTimer = null;
function countdown(then) {
  const box = $('countdown'), num = $('countNum');
  let k = 3;
  const go = () => { clearTimeout(countTimer); box.onclick = null; box.hidden = true; then(); };
  const tick = () => {
    num.textContent = String(k);
    num.classList.remove('beat');
    void num.offsetWidth; // so the beat plays again on the next number
    num.classList.add('beat');
    countTimer = setTimeout(() => { if (--k === 0) go(); else tick(); }, 1000);
  };
  box.hidden = false;
  box.onclick = go;
  tick();
}
// Android. Two things belong to the tap that asks for the run, before the count of three:
// - The position service is started here, at once. Android lets an app start it only while the
//   app itself is in front: with the screen switched off, or with Android's own question lying
//   over the app, the start is refused and the run gets no positions (seen in the emulator on
//   Dec 13, 2026: "Background started FGS: Disallowed"). So a watcher is held from the tap
//   until the run's own watcher has joined the service, which may then happen in the pocket.
// - Android 13 and later: the notice that a run is in progress needs the runner's leave. It is
//   asked once, here, so that Android's question never comes up over a run already under way.
// The run does not depend on either answer and waits for each a few seconds at most: a runner
// who pockets the phone with a question unanswered still gets the count, the run and its
// directions.
const NOTICE_WAIT_MS = 8000;
const HOLD_AFTER_START_MS = 15000;
const runNotice = () => ({ title: tr('Run in progress'), message: tr('Directions keep coming with the screen locked. Tap to open your run.') });
let startingRun = false;
$('startRunBtn').addEventListener('click', async () => {
  if (!state.routes[state.selected] || nav.active || startingRun) return;
  closeRouteAsk();
  voice.unlock();
  primeAudio();
  let held = null;
  if (nativePlatform() === 'android') {
    startingRun = true;
    try {
      held = new NativeGps(runNotice());
      await Promise.race([held.start(() => {}, () => {}), pause(NOTICE_WAIT_MS)]); // the phone's question about location, the first time, is answered here
      let answered = false;
      const asked = nativeAskNotifications().finally(() => { answered = true; });
      await Promise.race([asked, pause(NOTICE_WAIT_MS)]);
      // Allowed only after the run began: the notice is put up then (Android shows none that
      // was posted before it was allowed).
      if (!answered) asked.then((granted) => { if (granted) nav.active?.source?.notice?.(); });
    } finally { startingRun = false; }
    if (!state.routes[state.selected] || nav.active) { held.stop(); return; }
  }
  countdown(() => {
    startRun({ demo: false });
    if (held) setTimeout(() => held.stop(), HOLD_AFTER_START_MS); // by now the run's own watcher keeps the service
  });
});
$('demoRunBtn').addEventListener('click', () => { closeRouteAsk(); startRun({ demo: true }); });
$('reportRouteBtn').addEventListener('click', () => { closeRouteAsk(); openReport(state.routes[state.selected], null); });

// ---------- Routes downloaded to run later ----------
// On the route sheet the runner chooses: run it now, or download it for later. A downloaded
// route is the whole route card with its start and the map around it, kept for 14 days
// (offline.js); it is listed in the planner, where a tap opens it ready to start with no
// connection, and in Settings, where each can be deleted.
const untilDay = (ms) => new Date(ms).toLocaleDateString(isHebrew() ? 'he-IL' : undefined, { day: 'numeric', month: 'short' });
const DOWN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"/></svg>';
function renderSavedRoutes() {
  const list = savedRoutes();
  const line = (r) => `${U.num(r.distance)} ${U.unit} \u00b7 on this phone until ${untilDay(r.until)}`;
  $('savedRoutes').hidden = !list.length;
  $('savedList').innerHTML = list.map((r) => `<button type="button" class="saved-row" data-id="${escapeHtml(r.id)}"><span class="ico">${DOWN_ICON}</span><span class="txt"><b>${escapeHtml(nameOf(r))}</b><small>${escapeHtml(line(r))}</small></span></button>`).join('');
  $('setRoutesNone').hidden = !!list.length;
  $('setRoutes').innerHTML = list.map((r) => `<div class="set-row"><span><b>${escapeHtml(nameOf(r))}</b><small>${escapeHtml(line(r))}</small></span><button type="button" class="delete" data-del="${escapeHtml(r.id)}">Delete</button></div>`).join('');
}
// The chosen route onto a watch: a GPX file handed to the phone's share sheet, where Garmin
// Connect (or another watch's app) opens it as a course. In a browser with no share sheet
// for files, the file is downloaded. (Sending straight into a Garmin account needs Garmin's
// developer programme: not applied for yet.)
$('watchRouteBtn').addEventListener('click', async () => {
  const route = state.routes[state.selected];
  if (!route) return;
  const name = nameOf(route);
  const bytes = new TextEncoder().encode(routeGpx({ name, latlngs: route.latlngs }));
  const fileName = `runthetown-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'route'}.gpx`;
  const said = (text) => { $('saveRouteNote').textContent = text; $('saveRouteNote').hidden = false; };
  try {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    if (isNative() && (await nativeShare({ dataUrl: `data:application/gpx+xml;base64,${btoa(bin)}`, fileName, text: name }).catch(() => false))) return said('In the share sheet choose Garmin Connect, or your watch\u2019s own app: the route opens there as a course.');
    const file = new File([bytes], fileName, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return said('In the share sheet choose Garmin Connect, or your watch\u2019s own app: the route opens there as a course.'); }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/gpx+xml' }));
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    said('The route is in your downloads as a GPX file. Open it with Garmin Connect, or your watch\u2019s own app, to send it to the watch.');
  } catch (err) {
    if (err?.name !== 'AbortError') toast('The route could not be made into a file.', 'error');
  }
});
$('saveRouteBtn').addEventListener('click', async () => {
  const route = state.routes[state.selected];
  if (!route || busy || nav.active) return;
  if (navigator.onLine === false) return toast('You are offline. Download the route while you have a connection.', 'error');
  busy = true;
  updateGoButton();
  status('Getting ready\u2026');
  try {
    const saved = await saveRouteForLater({ route, start: state.start, dest: route.type === 'oneway' ? state.dest : null, mode: state.mode, engine, onStatus: status });
    route.savedId = saved.id;
    toast(`Downloaded with its map, for 14 days. When you are ready to run, open it from Downloaded routes.${saved.missing ? ' A few map pieces did not load; the rest is saved.' : ''}`);
  } catch (err) {
    console.error(err);
    toast(err.message || 'The download did not finish. Try again on a better connection.', 'error');
  } finally {
    busy = false;
    status(null);
    updateGoButton();
    renderSavedRoutes();
    if (!$('routeAsk').hidden) openRouteAsk(state.selected);
  }
});
// Opening one: its start, the route as it was planned, and its card with Start run. The
// map around it is read back from the phone, so the runner can be led back onto the route.
async function openSavedRoute(id) {
  if (busy || nav.active) return;
  const rec = await loadSavedRoute(id);
  if (!rec?.route?.latlngs?.length) { renderSavedRoutes(); return toast('This route is no longer on the phone.', 'error'); }
  setMode(rec.mode === 'tour' ? 'tour' : 'run');
  setView('app');
  setStart(rec.start.lat, rec.start.lon, rec.start.label || 'Saved start');
  if (rec.route.type === 'oneway' && rec.dest) { setRunStyle('oneway'); setDest(rec.dest.lat, rec.dest.lon, rec.dest.label || 'Saved finish'); }
  setDistanceKm(Math.max(MIN_KM, Math.min(MAX_DISTANCE_KM, rec.route.distance / 1000)));
  rec.route.savedId = rec.id;
  state.routes = [rec.route];
  showRoutes(state.routes);
  engine.loadArea(rec.lat, rec.lon, rec.radius, () => {}).catch((err) => console.warn('The map of the downloaded route did not load:', err));
}
$('savedList').addEventListener('click', (e) => {
  const row = e.target.closest('.saved-row');
  if (row) openSavedRoute(row.dataset.id);
});
$('setRoutes').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]');
  if (!b) return;
  b.disabled = true;
  // The route on screen may be the one going: it stays usable, but is no longer "downloaded".
  for (const r of state.routes) if (r.savedId === b.dataset.del) delete r.savedId;
  await deleteSavedRoute(b.dataset.del);
  renderSavedRoutes();
  toast('Deleted from this phone.');
});

// ---------- Settings page ----------
// Voice (Zoe and Tom, the house voices, plus the phone's others), units, announcements,
// language, the map during the run, about. Every change is saved at once and applies to
// the next run; units apply to the screen right away.
voice.setVoice(settings.voice);
voice.ready?.then(() => { voice.setVoice(settings.voice); if (!$('settings').hidden) renderVoices(); }); // native: the voice list arrives a moment later

function applyUnits() {
  const { min, max } = limits();
  $('distanceUnit').textContent = U.unit;
  $('lapsUnit').textContent = U.unit;
  $('distanceHint').textContent = `${min}–${max} ${U.unit}`;
  for (const b of $('lapsQuick').querySelectorAll('button')) b.textContent = `${U.mi ? b.dataset.mi : b.dataset.km} ${U.unit}`;
  $('statDistLabel').textContent = `${U.unit} run`;
  $('statPaceLabel').textContent = U.paceLabel();
  $('statLeftLabel').textContent = `${U.unit} to go`;
  showPaceWheel();
  // The distance keeps its meaning: the wheel shows it in the new unit (minutes stay minutes).
  setPlanBy(state.planBy);
  if (state.routes.length) showRoutes(state.routes, { keep: true });
  if (!$('routeAsk').hidden && state.routes[state.selected]) openRouteAsk(state.selected);
  if (state.spots.length && !state.routes.length) drawPlaces(state.spots, $('spotsPrefs'));
  renderSavedRoutes(); // their distances are written in the runner's units
}

const voiceLabelText = () => `Voice: ${voice.voices.en?.name?.replace(/\s*\((enhanced|premium|compact)\)/i, '') || 'default'}`;
let voiceShowAll = false;
function voiceRows() {
  const all = voice.synth?.getVoices?.() || [];
  const house = houseVoices(all);
  const rows = house.map((h) => ({ uri: h.voice?.voiceURI || null, name: h.name, sub: h.voice ? `${h.gender === 'female' ? 'Female' : 'Male'} · ${h.quality}` : `${h.gender === 'female' ? 'Female' : 'Male'} · not offered by this browser`, missing: !h.voice }));
  const houseUris = new Set(rows.map((r) => r.uri).filter(Boolean));
  const others = voice.options(8).filter((o) => !houseUris.has(o.uri) && !/^(zoe|tom)\b/i.test(o.name)).map((o) => ({ uri: o.uri, name: o.name, sub: `${o.accent} English`, missing: false }));
  return { rows, others, houseMissing: house.filter((h) => !h.voice) };
}
function currentVoiceUri() {
  return voice.voices.en?.voiceURI || null;
}
function renderVoices() {
  const { rows, others, houseMissing } = voiceRows();
  const cur = currentVoiceUri();
  const list = $('voiceList');
  list.innerHTML = '';
  // Only voices that can be used are listed: the house voices this phone has, else the first
  // three of its own, and always the chosen one. The rest, and a house voice the phone lacks
  // (the hint under the list says how to get it), wait behind "More voices".
  const usable = [...rows.filter((r) => !r.missing), ...others];
  const missing = rows.filter((r) => r.missing);
  let shown = rows.some((r) => !r.missing) ? rows.filter((r) => !r.missing) : usable.slice(0, 3);
  const chosen = usable.find((o) => o.uri === cur);
  if (chosen && !shown.includes(chosen)) shown = [chosen, ...shown];
  if (voiceShowAll) shown = [...usable, ...missing];
  for (const o of shown) {
    const row = document.createElement('div');
    const on = !!o.uri && o.uri === cur;
    row.className = 'voice-row' + (on ? ' on' : '') + (o.missing ? ' missing' : '');
    row.innerHTML = `<span class="tick">${on ? '✓' : ''}</span><span class="who"><b>${escapeHtml(o.name)}</b><small>${escapeHtml(o.sub)}</small></span>` +
      (o.uri ? `<button type="button" class="play" aria-label="Play ${escapeHtml(o.name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg></button>` : '');
    row.addEventListener('click', (e) => {
      if (!o.uri) return;
      voice.unlock();
      settings.voice = o.uri;
      voice.setVoice(o.uri);
      saveSettings(settings);
      renderVoices();
      if (e.target.closest('.play')) voice.preview(o.uri);
    });
    list.appendChild(row);
  }
  const hint = $('voiceHint');
  if (houseMissing.length) {
    hint.hidden = false;
    const ios = /iPhone|iPad/.test(navigator.userAgent) && !isNative();
    hint.textContent = ios
      ? `${houseMissing.map((h) => h.name).join(' and ')} ${houseMissing.length > 1 ? 'are' : 'is'} not available here: on iPhone, Safari and home-screen apps only get the built-in voices, not the ones you download (Apple's rule). They will read your directions in the App Store version. Until then pick one of the voices below.`
      : `${houseMissing.map((h) => h.name).join(' and ')} ${houseMissing.length > 1 ? 'are' : 'is'} not on this device. On iPhone: Settings → Accessibility → Spoken Content → Voices → English → ${houseMissing.map((h) => `${h.name} (${h.id === 'zoe' ? 'Premium' : 'Enhanced'})`).join(', ')}.`;
  } else hint.hidden = true;
  $('voiceMore').hidden = !voiceShowAll && shown.length >= usable.length + missing.length;
  $('voiceMore').textContent = voiceShowAll ? 'Fewer voices' : 'More voices on this phone';
  $('voiceBtn').textContent = voiceLabelText();
}
$('voiceMore').addEventListener('click', () => { voiceShowAll = !voiceShowAll; renderVoices(); });
// Everything the browser reports, for checking why a downloaded voice is not offered.
$('voiceDiag').addEventListener('click', () => {
  const box = $('voiceDiagList');
  if (!box.hidden) { box.hidden = true; return; }
  const all = voice.synth?.getVoices?.() || [];
  box.textContent = all.length
    ? `${all.length} voices · ${navigator.userAgent.match(/(?:iPhone|CPU) OS (\d+_\d+)/)?.[1]?.replace('_', '.') || navigator.platform}\n` + all.map((v) => `${v.name} · ${v.lang}${v.localService ? '' : ' · online'} · ${v.voiceURI}`).join('\n')
    : 'The browser reports no voices at all.';
  box.hidden = false;
});
voice.synth?.addEventListener?.('voiceschanged', () => { if (!$('settings').hidden) renderVoices(); });

function setSegment(id, value) {
  for (const b of $(id).querySelectorAll('button')) { const on = b.dataset.v === String(value); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
}
function renderSettings() {
  renderVoices();
  renderSavedRoutes();
  setSegment('setUnits', settings.units);
  setSegment('setWarn', settings.warnM);
  for (const b of $('setWarn').querySelectorAll('button')) b.textContent = U.mi ? `${Math.round(Number(b.dataset.v) / 0.3048 / 10) * 10} ft` : `${b.dataset.v} m`;
  setSegment('setLang', settings.language);
  setSegment('setTheme', settings.theme);
  // Who reads the directions in the chosen language, or why they stay in English.
  $('langHint').hidden = !(currentLanguage() !== 'en' && voice.available);
  if (currentLanguage() !== 'en' && !isHebrew()) {
    const v = voice.voices?.[currentLanguage()];
    $('langHint').textContent = v
      ? `Directions are read by ${String(v.name || 'the voice of this language').replace(/\s*\((enhanced|premium|compact)\)/i, '')}.`
      : 'No voice for this language was found on this device, so directions are spoken in English. On iPhone: Settings → Accessibility → Spoken Content → Voices.';
  }
  if (isHebrew()) $('langHint').textContent = voice.voices?.he
    ? `Directions are read in Hebrew by ${String(voice.voices.he.name || 'the Hebrew voice').replace(/\s*\((enhanced|premium|compact)\)/i, '')}. The voice chosen above reads names that are written in English.`
    : 'No Hebrew voice was found on this device, so directions are spoken in English. On iPhone: Settings → Accessibility → Spoken Content → Voices → Hebrew.';
  $('setSplits').checked = settings.splits;
  $('setLandmarks').checked = settings.landmarks;
  $('setLocals').checked = settings.locals && account.signedIn;
  $('setLocals').disabled = !account.signedIn;
  $('setLocalsLine').textContent = account.signedIn ? 'No name, and never a run\u2019s first and last 300 m.' : 'Log in to turn this on.';
  $('setQuiet').checked = settings.quiet;
  $('setSplits').disabled = $('setLandmarks').disabled = settings.quiet;
  $('setFollow').checked = settings.follow;
  $('setHeading').checked = settings.headingUp;
  $('setDark').checked = settings.darkMap;
  $('setHealth').checked = settings.health;
  $('setHealthConnect').checked = settings.healthConnect;
  healthConnectLine();
  $('setLockScreen').checked = settings.lockScreen;
  $('setWatch').checked = settings.watch;
  $('settingsBuild').textContent = $('buildTag')?.dataset.build || 'dev';
}
$('setUnits').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b || b.dataset.v === settings.units) return;
  settings.units = b.dataset.v;
  saveSettings(settings);
  setSegment('setUnits', settings.units);
  applyUnits();
  renderSettings();
});
// The look: bright or dark, at once, the map with it.
$('setTheme').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b || b.dataset.v === settings.theme) return;
  settings.theme = b.dataset.v;
  saveSettings(settings);
  applyTheme();
  applyMapTheme();
  renderSettings();
});
// The language: the whole page switches at once (and its direction: Hebrew reads right to left).
// The choices are drawn from the languages that have a table (i18n.js), each under its own name.
$('setLang').innerHTML = LANGUAGES.map((l) => `<button type="button" data-v="${l}" role="radio" aria-checked="false" data-no-i18n>${LANGUAGE_NAMES[l] || l}</button>`).join('');
$('setLang').classList.toggle('two', LANGUAGES.length === 2);
$('setLang').classList.toggle('many', LANGUAGES.length > 3);
$('setLang').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b || b.dataset.v === settings.language) return;
  settings.language = b.dataset.v;
  saveSettings(settings);
  setLanguage(settings.language);
  applyLanguage();
  renderSettings();
  map.invalidateSize?.();
});
$('setWarn').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b) return;
  settings.warnM = Number(b.dataset.v);
  saveSettings(settings);
  setSegment('setWarn', settings.warnM);
});
// Android: saving runs to Health Connect. Switching it on is when Health Connect asks its own
// question (which data, and that it is only written, never read); refused, the switch goes
// back and nothing is saved there. A runner who refused before is asked no more by Android (the
// request comes back at once, with no screen shown): the app then opens Health Connect itself,
// the one place left to allow it, and reads the answer when the runner is back.
// What happened is said in the row's own small line, under the thing it explains (a message
// over the page would lie behind it, and be gone in six seconds): why the switch is off, and
// after a visit to Health Connect that allowed nothing, where to tap there.
const HEALTH_CONNECT_LINE = 'Every run you keep becomes an exercise in Health Connect: distance, time and the route';
async function healthConnectLine(text, { say = false } = {}) {
  if (nativePlatform() !== 'android') return;
  const line = $('setHealthConnectLine');
  if (text) { line.textContent = text; sayAloud(text); return; }
  const off = !$('setHealthConnect').checked;
  const refused = off && !(await nativeHealthGranted());
  if (off !== !$('setHealthConnect').checked) return; // switched meanwhile: the later call writes the line
  line.textContent = refused ? 'Not allowed yet. Turn this on to allow it in Health Connect.' : HEALTH_CONNECT_LINE;
  if (refused && say) sayAloud('Not allowed yet. Turn this on to allow it in Health Connect.');
}
$('setHealthConnect').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const began = Date.now();
  let allowed = !on || (await nativeHealthAsk());
  const unasked = !allowed && Date.now() - began < 800;
  if (unasked) allowed = await nativeHealthSettings();
  if (!allowed) {
    e.target.checked = false;
    settings.healthConnect = false;
    saveSettings(settings);
    healthConnectLine(unasked ? 'To save runs there, allow RunTheTown in Health Connect, under App permissions.' : '', { say: true });
    return;
  }
  settings.healthConnect = on;
  saveSettings(settings);
  healthConnectLine();
});
for (const [id, key] of [['setSplits', 'splits'], ['setLandmarks', 'landmarks'], ['setLocals', 'locals'], ['setQuiet', 'quiet'], ['setFollow', 'follow'], ['setHeading', 'headingUp'], ['setDark', 'darkMap'], ['setHealth', 'health'], ['setLockScreen', 'lockScreen'], ['setWatch', 'watch']]) {
  $(id).addEventListener('change', (e) => {
    settings[key] = e.target.checked;
    saveSettings(settings);
    if (key === 'quiet') { $('setSplits').disabled = $('setLandmarks').disabled = settings.quiet; }
    if (key === 'follow' && nav.active) { nav.active.follow = settings.follow; $('recenterBtn').hidden = settings.follow; }
    if (key === 'headingUp' && nav.active && !settings.headingUp) setMapRotation(null);
    if (key === 'darkMap') applyMapTheme();
  });
}
$('setUpdate').addEventListener('click', async () => {
  toast('Checking for a new version…');
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    const res = await fetch(`index.html?x=${Date.now()}`, { cache: 'no-store' });
    const html = await res.text();
    const live = html.match(/data-build="([^"]+)"/)?.[1];
    const here = $('buildTag')?.dataset.build;
    if (live && live !== here) toast(`Version ${live} is out. It loads the next time you open the app (or reload now).`);
    else toast(`You have the latest version (${here}).`);
  } catch {
    toast('Could not check right now.', 'error');
  }
});
function openSettings() {
  openDrawer(false);
  $('terms').hidden = true;
  $('install').hidden = true;
  voice.unlock();
  renderSettings();
  $('settings').hidden = false;
  $('settings').scrollTop = 0;
  highlightNav('settings');
}
$('settingsBack').addEventListener('click', () => { $('settings').hidden = true; highlightNav(document.body.dataset.view === 'app' ? state.mode : null); });

// ---------- Report a problem ----------
// A runner who meets a locked gate, a road without a sidewalk or a wrong turn can say so
// in two taps. The report is kept on the phone (the last 50) and goes out as an e-mail
// the runner sends themself: no server, nothing leaves the phone without their say-so.
const REPORT_REASONS = {
  closed: 'Closed or private', sidewalk: 'Road with no sidewalk', unsafe: 'Felt unsafe',
  directions: 'Wrong directions', landscape: 'Not the scenery promised', other: 'Something else',
};
const report = { route: null, at: null, reason: null };
function openReport(route, at) {
  if (!route) return;
  report.route = route;
  report.at = at; // the runner's position during a run, null from the route pop-up
  report.reason = null;
  $('reportSub').textContent = at ? 'What is wrong here? Your position is included.' : `What went wrong with “${nameOf(route)}”?`;
  for (const b of $('reportReasons').querySelectorAll('button')) b.classList.remove('on');
  $('reportNote').value = '';
  $('reportSend').disabled = true;
  $('reportAsk').hidden = false;
}
function closeReport() {
  $('reportAsk').hidden = true;
}
$('reportReasons').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-reason]');
  if (!b) return;
  report.reason = b.dataset.reason;
  for (const x of $('reportReasons').querySelectorAll('button')) x.classList.toggle('on', x === b);
  $('reportSend').disabled = false;
});
$('reportCancel').addEventListener('click', closeReport);
$('reportAsk').addEventListener('click', (e) => { if (e.target === $('reportAsk')) closeReport(); });
$('reportSend').addEventListener('click', () => {
  const r = report.route;
  if (!r || !report.reason) return;
  const fmt = (p) => (p ? `${p.lat.toFixed(5)},${p.lon.toFixed(5)}` : '-');
  const entry = {
    time: new Date().toISOString(),
    build: $('buildTag')?.dataset.build || 'dev',
    reason: report.reason,
    note: $('reportNote').value.trim(),
    route: r.name,
    distance: Math.round(r.distance),
    start: state.start ? { lat: state.start.lat, lon: state.start.lon } : null,
    at: report.at ? { lat: report.at.lat, lon: report.at.lon } : null,
    type: r.type || 'loop',
  };
  try {
    const all = JSON.parse(localStorage.getItem('rtt-reports') || '[]');
    all.push(entry);
    localStorage.setItem('rtt-reports', JSON.stringify(all.slice(-50)));
  } catch {}
  const lines = [
    `Problem: ${REPORT_REASONS[entry.reason]}`,
    entry.note ? `Note: ${entry.note}` : null,
    '',
    `Route: ${entry.route} (${(entry.distance / 1000).toFixed(2)} km, ${entry.type})`,
    `Where: ${fmt(entry.at)}${entry.at ? ` https://www.openstreetmap.org/?mlat=${entry.at.lat.toFixed(5)}&mlon=${entry.at.lon.toFixed(5)}#map=17/${entry.at.lat.toFixed(5)}/${entry.at.lon.toFixed(5)}` : ''}`,
    `Start: ${fmt(entry.start)}`,
    `Build: ${entry.build} · ${entry.time}`,
  ].filter((l) => l != null);
  const subject = `RunTheTown report: ${REPORT_REASONS[entry.reason]}`;
  closeReport();
  toast('Thanks. Your e-mail app opens with the report; just send it.');
  window.location.href = `mailto:${REPORT_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
});

// Running mode: run the streets (loops from here), run in laps (a spot nearby) or run one way (to a place).
function setRunStyle(style) {
  state.runStyle = style;
  $('prefsView').dataset.style = style;
  for (const b of $('runStyle').querySelectorAll('button')) {
    const on = b.dataset.style === style;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
  }
  showDestMarker(style === 'oneway');
  updateGoButton();
  if (style === 'laps' && state.start && !state.spots.length && !$('spotsEmpty').hidden) toast('No running spots were found near this start.', 'error');
}
$('runStyle').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-style]');
  if (b) setRunStyle(b.dataset.style);
});
setRunStyle('streets');

function arrowSvg(type, dir) {
  const flip = dir === 'left' ? ' transform="translate(24 0) scale(-1 1)"' : '';
  const P = {
    straight: '<path d="M12 21V4"/><path d="m6 10 6-6 6 6"/>',
    turn: '<path d="M7 21v-8a4 4 0 0 1 4-4h9"/><path d="m15 4 5 5-5 5"/>',
    slight: '<path d="M8 21v-8l9-9"/><path d="M10 4h7v7"/>',
    sharp: '<path d="M6 21V9a4 4 0 0 1 7-2.6L19 15"/><path d="M19 9v6h-6"/>',
    uturn: '<path d="M6 21V9a5 5 0 0 1 10 0v9"/><path d="m11 14 5 5 5-5"/>',
    arrive: '<path d="M6 21V4h11l-2.5 4.5L17 13H6"/>',
  };
  const key = type === 'depart' || type === 'lap' ? 'straight' : P[type] ? type : 'turn';
  return `<svg viewBox="0 0 24 24"><g${type === 'uturn' || type === 'arrive' || type === 'depart' ? '' : flip}>${P[key]}</g></svg>`;
}

const fmtTime = (ms) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const fmtDist = (m) => (U.mi ? U.len(m) : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50} m`);

async function startRun({ demo }) {
  const route = state.routes[state.selected];
  if (!route || nav.active) return;
  voice.unlock(); // must happen inside the tap
  primeAudio();
  const clock = { t: Date.now(), advance(ms) { this.t += ms; } };
  const navigator_ = new Navigator(route, {
    speak: (parts, opts) => say(parts, opts),
    localNames: hebrewSpeech(), // street names as written locally when the directions are in Hebrew
    // On the phone the chime goes through the app's own audio session (it plays with the
    // screen locked); in a browser through the page's.
    sound: (name) => { if (!voice.muted && !(isNative() && nativeChime(name))) chime(name); },
    now: demo ? () => clock.t : () => Date.now(),
    units: settings.units, splits: settings.splits, landmarks: settings.landmarks, quiet: settings.quiet, warnM: settings.warnM,
    onTurnaround: (where) => turnedAroundOnLoop(where),
  });
  const n = (nav.active = { navigator: navigator_, route, origin: { lat: route.latlngs[0][0], lon: route.latlngs[0][1] }, color: SIGNAL, demo, clock, follow: settings.follow, rate: 6, track: [], startedAt: new Date().toISOString(), saved: false });
  loadStories(route);
  $('recenterBtn').hidden = settings.follow;

  document.body.classList.add('navigating');
  map.setRotatable(false); // the map turns with the runner now
  $('northBtn').hidden = true;
  startMarker?.dragging?.disable(); // the start stays put during the run
  map.closePopup?.();
  $('navView').hidden = false;
  $('navFinish').hidden = true;
  $('navDemo').hidden = !demo;
  $('navDemo').textContent = `DEMO ×${n.rate}`;
  $('navCaption').textContent = '';
  setPaused(false);
  $('shareLiveBtn').hidden = demo || !account.signedIn; // only a signed-in runner can share: a guest is not shown a button that cannot work mid-run // a demo run goes nowhere: there is nothing to follow
  showSharing();
  map.removeLayer(routeLayer);
  navLayer.clearLayers().addTo(map);
  n.lines = [
    glPolyline(route.latlngs, { color: runCasing(), weight: 11, opacity: 0.95, lineJoin: 'round' }).addTo(navLayer),
    glPolyline(route.latlngs, { color: n.color, weight: 7, opacity: 1, lineJoin: 'round' }).addTo(navLayer),
  ];
  n.doneLine = glPolyline([], { color: DONE_GREY, weight: 7, opacity: 1, lineJoin: 'round' }).addTo(navLayer);
  const extras = glLayerGroup().addTo(navLayer);
  drawKmMarkers(route, n.color, extras);
  n.userMarker = glMarker(route.latlngs[0], { icon: glDivIcon({ className: '', html: '<div class="user-dot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: 1000, interactive: false }).addTo(navLayer);
  map.setView(route.latlngs[0], 17);

  voice.onSay = (text) => ($('navCaption').textContent = text);
  // The screen stays on for the whole run (there is no setting for it: Uri removed it).
  const locked = await screenLock.acquire();
  if (nav.active !== n) { screenLock.release(); return; } // ended (or restarted) while the lock was being acquired
  $('navNote').textContent = isNative()
    ? 'Directions keep coming with the screen locked or the phone in your pocket.'
    : locked
      ? 'Screen stays on during the run. Keep this page open; directions stop if you lock the phone or switch apps.'
      : 'Keep the screen on and this page open, or directions stop. Turn off auto-lock for the run if you can.';
  if (!voice.available) $('navNote').textContent = 'This browser can\u2019t speak, so directions are shown on screen only.';
  // The note is read as the run starts and then makes room for the map. (That the browser cannot
  // speak changes how the whole run is followed: that one stays.)
  $('navNote').hidden = false;
  clearTimeout(noteTimer);
  if (voice.available) noteTimer = setTimeout(() => { if (nav.active === n) $('navNote').hidden = true; }, NOTE_MS);

  render(navigator_.start());
  // The run on the Lock Screen (iPhone, iOS 16.1+) and on a paired Apple Watch (with a tap on the
  // wrist at each turn): started here, updated by render(), ended with the run; started again
  // when a run that was ended goes on with the way back to the start.
  n.showOnDevices = () => {
    if (isNative() && settings.lockScreen && !demo) {
      n.live = new NativeLiveActivity();
      n.live.start(n.route.name, liveState(navigator_.view()));
    }
    if (isNative() && settings.watch && !demo) {
      n.watch = new NativeWatch();
      n.wrist = {};
      n.watch.start(n.route.name, liveState(navigator_.view()));
    }
  };
  n.showOnDevices();
  const onFix = (fix) => {
    if (nav.active !== n || n.navigator.paused) return;
    n.lastFix = fix;
    if (!demo && (fix.accuracy == null || fix.accuracy <= 60)) n.track.push([fix.lat, fix.lon, Math.round((Date.now() - Date.parse(n.startedAt)) / 1000)]);
    const v = n.navigator.update(fix);
    render(v);
    n.share?.note({ lat: fix.lat, lon: fix.lon, km: v.odometer / 1000, secs: v.elapsed / 1000, state: 'running' });
    if (v.offRoute && !demo) maybeReroute(n, fix);
  };
  if (demo) {
    n.source = new SimulatedRun(route, { rate: n.rate, clock });
    n.source.isPaused = () => n.navigator.paused;
    n.source.start(onFix);
  } else {
    // Listening to the phone's position; called again when an ended run goes on (the finish
    // card had stopped the listening).
    n.listen = () => {
      // (Android shows a notice for as long as the run goes on: worded here, in the runner's language.)
      n.source = isNative() ? new NativeGps(runNotice()) : new GpsSource();
      n.source.start(onFix, (err) => {
        if (nav.active !== n) return;
        if (err.code === 1) {
          closeRun();
          toast('Location access is needed for live directions. Allow it in your browser settings, or try the demo run.', 'error');
        } else {
          showAlert('Waiting for GPS\u2026 Go outside with a clear view of the sky.');
        }
      });
    };
    // Listening starts at once, on every phone: nothing may stand between the start of a run
    // and its positions (Android's questions are asked at the tap on Start, where its position
    // service is started too).
    n.listen();
  }
  n.timer = setInterval(() => {
    if (nav.active !== n) return;
    n.navigator.tick();
    $('statTime').textContent = fmtTime(n.navigator.elapsed);
    if (n.live || n.watch) { const ls = liveState(n.navigator.view()); n.live?.update(ls); n.watch?.update(ls); } // the clock runs even between GPS fixes
    // A run shared live: the link is told of a pause, and that the run goes on, within a second.
    if (n.share?.active && !n.navigator.finished) { const v = n.navigator.view(); n.share.note({ km: v.odometer / 1000, secs: v.elapsed / 1000, state: n.navigator.paused ? 'paused' : 'running' }); }
  }, 1000);
}

// Off the line for a while: plan the way from here back onto the route further on,
// like a car navigator, instead of only asking the runner to go back. At most once
// every 45 s, only with a decent GPS fix, and only when the map covers the runner.
const REROUTE_AFTER_MS = 12000;
function maybeReroute(n, fix) {
  const nv = n.navigator;
  const now = Date.now();
  if (!nv.offSince || now - nv.offSince < REROUTE_AFTER_MS) return;
  if (now - (n.lastReroute || 0) < 45000) return;
  if (fix.accuracy != null && fix.accuracy > 40) return;
  const area = engine.area;
  if (!area) return;
  n.lastReroute = now;
  // Join the old line ~250 m ahead of where the runner left it (the next vertex past that).
  const target = nv.progress + 250;
  let joinIdx = nv.along.findIndex((a) => a >= target);
  if (joinIdx < 0) joinIdx = nv.along.length - 1;
  // On the way out of an out-and-back the runner knows something the map does not (a closed
  // road, a nicer way): the way home is changed to follow what they actually ran.
  const fresh = outbackReroute(area.graph, area.proj, { lat: fix.lat, lon: fix.lon }, nv.route, joinIdx, n.track) || rejoinRoute(area.graph, area.proj, { lat: fix.lat, lon: fix.lon }, nv.route, joinIdx);
  if (!fresh) return;
  n.route = fresh;
  render(nv.reroute(fresh));
  followNewLine(n, fresh);
  toast(fresh.backMatched ? 'New route from here. The way back now follows the way you ran out.' : 'New route from here: it joins your run a little further on.');
}

// A new line to follow during the run (the part already run stays grey).
function followNewLine(n, fresh) {
  n.lines?.forEach((l) => l.remove());
  n.lines = [
    glPolyline(fresh.latlngs, { color: runCasing(), weight: 11, opacity: 0.95, lineJoin: 'round' }).addTo(navLayer),
    glPolyline(fresh.latlngs, { color: n.color, weight: 7, opacity: 1, lineJoin: 'round' }).addTo(navLayer),
  ];
  n.doneLine?.bringToFront?.();
}

// "Take me back to the start": two taps (a mis-tap must not throw the route away), then the
// shortest safe way home from here replaces the rest of the route. The run itself goes on.
let homeArmed = null;
$('homeBtn').addEventListener('click', () => {
  const n = nav.active;
  if (!n || n.navigator.finished) return;
  const btn = $('homeBtn');
  if (!homeArmed) {
    homeArmed = setTimeout(() => { homeArmed = null; btn.textContent = 'Take me back to the start'; }, 4000);
    btn.textContent = 'Tap again to head back now';
    return;
  }
  clearTimeout(homeArmed);
  homeArmed = null;
  btn.textContent = 'Take me back to the start';
  if (!n.lastFix || !engine.area) { toast('Waiting for your position…'); return; }
  const fresh = wayHome(n);
  if (!fresh) { toast('No way back was found from here. Keep following the route, or end the run.', 'error'); return; }
  takeWayHome(n, fresh);
});
// The shortest safe way from where the runner is back to where the run began, or null.
function wayHome(n) {
  const area = engine.area;
  if (!n.lastFix || !area) return null;
  try {
    return homeRoute(area.graph, area.proj, { lat: n.lastFix.lat, lon: n.lastFix.lon }, n.route, { start: n.origin });
  } catch (err) {
    console.warn('Take me back failed:', err);
    return null;
  }
}
// The rest of the run follows the way home: the line, the directions and what is said.
function takeWayHome(n, fresh) {
  n.route = fresh;
  render(n.navigator.reroute(fresh, { say: false }));
  followNewLine(n, fresh);
  n.doneLine?.setLatLngs([]);
  const d = fresh.cues?.[0];
  say([{ text: `Taking you back to the start: ${spokenLength(fresh.distance, settings.units)} to go.${d?.compass ? ` Head ${d.compass}${d.street ? ' on ' + d.street : ''}.` : ''}` }], { priority: 3 });
  toast('The route now leads back to the start by the shortest safe way.');
}
// "Take me back to the start" on the finish card. A runner who ended the run away from the
// start (a tired traveller, a one-way run) is offered the way back, and it is part of the same
// run (Uri's decision, Nov 27, 2026): the card closes and the run goes on from where it
// stopped, with its clock, its track, the Lock Screen and the Watch, now leading home. It is
// ended and saved like any run. Offered only when a way home was found (showFinish), never
// for a demo, and not once the run is saved.
const FAR_FROM_START_M = 150;
$('finishHome').addEventListener('click', () => {
  const n = nav.active;
  if (!n || !n.navigator.finished || n.saved || n.demo || !n.homeFresh) return;
  const fresh = n.homeFresh;
  n.homeFresh = null;
  $('navFinish').hidden = true;
  n.navigator.carryOn();
  n.listen();
  n.showOnDevices();
  takeWayHome(n, fresh);
});

// The runner turned around on a loop (no return leg to switch to): the rest of the run is
// the way back to the start along what they have already run.
function turnedAroundOnLoop({ seg }) {
  const n = nav.active;
  const area = engine.area;
  if (!n || !area || !n.lastFix) return false;
  const fresh = backRoute(area.graph, area.proj, { lat: n.lastFix.lat, lon: n.lastFix.lon }, n.route, seg);
  if (!fresh) return false;
  n.route = fresh;
  render(n.navigator.reroute(fresh, { say: false }));
  followNewLine(n, fresh);
  n.doneLine?.setLatLngs([]);
  say([{ text: `Turned around? Heading back the way you came. ${spokenLength(fresh.distance, settings.units)} to the start.` }], { priority: 3 });
  toast('Turned around: the route now leads back to the start the way you came.');
  return true;
}

function showAlert(text) {
  $('navAlert').hidden = !text;
  if (text) $('navAlert').textContent = text;
}

// What the Lock Screen card shows: the same words as the banner, as plain strings.
function liveState(v) {
  let instruction = 'Starting…', street = '', toTurn = '', symbol = 'figure.run';
  if (v.routeDone || v.finished) { instruction = v.finished ? 'Run ended' : 'Route complete'; street = v.finished ? '' : 'Keep going, or end the run'; symbol = 'flag.checkered'; }
  else if (v.joining && v.toLine != null) { instruction = 'To the route'; toTurn = fmtDist(v.toLine); symbol = 'arrow.up'; }
  else if (v.offRoute) { instruction = 'Off route'; street = 'Head back to the colored line'; toTurn = v.offBy != null ? fmtDist(v.offBy) : ''; symbol = 'arrow.uturn.left'; }
  else if (v.next) {
    instruction = v.next.action; street = v.next.street || ''; toTurn = fmtDist(v.next.in);
    // The arrow the Lock Screen shows, from the turn's kind and side (SF Symbols names).
    const t = v.next.type, side = v.next.dir === 'left' ? 'left' : 'right';
    symbol = t === 'uturn' ? `arrow.uturn.${side}` : t === 'arrive' ? 'flag.checkered' : t === 'depart' || t === 'straight' || t === 'lap' ? 'arrow.up' : t === 'slight' ? `arrow.up.${side}` : `arrow.turn.up.${side}`;
  }
  instruction = tr(instruction); street = tr(street); toTurn = tr(toTurn);
  return { instruction, street, toTurn, symbol, distance: `${U.num(v.odometer, 2)} ${U.unit}`, pace: `${U.pace(v.pace)} ${U.paceLabel()}`, elapsed: fmtTime(v.elapsed), offRoute: !!v.offRoute };
}

function render(v) {
  const n = nav.active;
  if (!n) return;
  if (n.live || n.watch) {
    const ls = liveState(v);
    n.live?.update(ls);
    n.watch?.update(ls, wristCue(n.wrist, v, settings.warnM));
  }
  const banner = $('navBanner');
  banner.classList.toggle('off', v.offRoute);
  if (v.routeDone || v.finished) {
    $('navArrow').innerHTML = arrowSvg('arrive');
    $('navDist').textContent = '';
    $('navText').textContent = 'Route complete';
    $('navStreet').textContent = v.finished ? '' : 'Keep going if you like. End run when you\u2019re done.';
  } else if (v.joining && v.toLine != null) {
    $('navArrow').innerHTML = arrowSvg('depart');
    $('navDist').textContent = fmtDist(v.toLine);
    $('navText').textContent = 'To the route';
    $('navStreet').textContent = 'Your run starts where you meet the line';
  } else if (v.offRoute) {
    $('navArrow').innerHTML = arrowSvg('uturn');
    $('navDist').textContent = v.offBy != null ? `${fmtDist(v.offBy)} away` : '';
    $('navText').textContent = 'Off route';
    $('navStreet').textContent = 'Head back to the colored line';
  } else if (v.next) {
    $('navArrow').innerHTML = arrowSvg(v.next.type, v.next.dir);
    $('navDist').textContent = fmtDist(v.next.in);
    $('navText').textContent = v.next.action;
    $('navStreet').textContent = v.next.street || '';
  }
  showAlert(null);
  $('statTime').textContent = fmtTime(v.elapsed);
  $('statDist').textContent = U.num(v.odometer, 2);
  $('statPace').textContent = U.pace(v.pace);
  $('statLeft').textContent = U.num(v.remaining, 1);
  $('navProgress').style.width = `${Math.min(100, (v.progress / n.navigator.total) * 100)}%`;

  // Done part of the route in grey, the runner's dot, and the map following.
  const nv = n.navigator;
  if (v.onRoute && !v.routeDone) n.doneLine.setLatLngs([...n.route.latlngs.slice(0, nv.seg + 1), v.onRoute]);
  else if (v.routeDone && !n.doneAll) { n.doneAll = true; n.doneLine.setLatLngs(n.route.latlngs); }
  const pos = v.fix ? [v.fix.lat, v.fix.lon] : null;
  if (pos) {
    n.userMarker.setLatLng(pos);
    // Heading: the phone's course when it has one and the runner moves, else the direction of
    // travel the navigator sees; smoothed so the map turns, not twitches.
    const gpsCourse = Number.isFinite(v.fix.heading) && v.fix.heading >= 0 && (v.fix.speed == null || v.fix.speed > 0.7) ? v.fix.heading : null;
    const course = gpsCourse ?? nv.moving;
    if (course != null && Number.isFinite(course)) n.heading = n.heading == null ? course : n.heading + angleDiff(n.heading, course) * 0.35;
    if (n.follow) {
      const turn = settings.headingUp && n.heading != null;
      setMapRotation(turn ? n.heading : null, { move: false });
      // The runner is kept in the part of the map that can be seen: what the turn banner and the
      // panel leave free (runMapPadding). With the way ahead up, they sit in the lower part of it.
      const { free, ...pad } = runMapPadding();
      const centre = turn ? aheadOf(pos, n.heading, 0.2 * free * metresPerPixel(pos[0], map.getZoom())) : pos;
      // One glide per fix: centre and bearing together, at the zoom the runner chose.
      map.follow(centre, { bearing: turn ? n.heading : 0, animate: !n.demo || n.rate <= 6, padding: pad });
    }
  }
  if (v.routeDone && n.demo && !n.done) { n.done = true; setTimeout(endRun, 1200); } // a demo ends itself
}

// A track as a small drawing: the line, a ring where it began and a dot where it ended.
function trackSvg(pts, color) {
  const k = Math.cos((pts[0][0] * Math.PI) / 180);
  const xy = pts.map((p) => [p[1] * k, -p[0]]);
  const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1e-6, h = Math.max(...ys) - y0 || 1e-6;
  const W = 300, H = 120, pad = 14, s = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h);
  const ox = (W - w * s) / 2, oy = (H - h * s) / 2;
  const q = xy.map((p) => [(ox + (p[0] - x0) * s).toFixed(1), (oy + (p[1] - y0) * s).toFixed(1)]);
  const a = q[0], b = q[q.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet"><polyline points="${q.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" /><circle cx="${a[0]}" cy="${a[1]}" r="5.5" fill="var(--bg)" stroke="${color}" stroke-width="3" /><circle cx="${b[0]}" cy="${b[1]}" r="5" fill="${color}" /></svg>`;
}
// The runner pressed End run: the clock stops, the summary is said, and the card asks
// whether to keep the run in the journal or drop it.
function showFinish() {
  const n = nav.active;
  if (!n) return;
  n.source?.stop();
  resetEnd();
  const v = n.navigator.view();
  // Where the run went comes first: the line that was run (for a demo, the planned line as far
  // as it was followed), then the distance, large, then time and pace.
  const ran = n.track?.length > 1 ? n.track : n.route.latlngs.slice(0, Math.max(2, Math.round(n.route.latlngs.length * Math.min(1, v.odometer / Math.max(1, n.route.distance)))));
  $('finishTrack').innerHTML = trackSvg(ran, n.color);
  $('finishHero').innerHTML = `<b>${U.num(v.odometer, 2)}</b><span>${U.unit}</span>`;
  $('finishStats').innerHTML = `
    <div><b>${fmtTime(v.elapsed)}</b><span>time</span></div>
    <div><b>${U.pace(v.pace)}</b><span>${U.paceLabel()}</span></div>`;
  $('finishTitle').textContent = n.navigator.routeDone ? 'Run complete' : 'Run ended';
  // Which run this was: the route's name, and under it the town of its start as the journal
  // will keep it (a town the map has not named yet is left out, and so is an unnamed route).
  const town = (isHebrew() && state.start?.town?.local) || state.start?.town?.name || '';
  $('finishName').textContent = nameOf(n.route);
  $('finishTown').textContent = town;
  $('finishTown').hidden = !town;
  $('finishWhere').hidden = !nameOf(n.route) && !town;
  resetDelete();
  $('finishSub').textContent = n.demo ? 'Demo runs are not kept.' : '';
  $('finishSub').hidden = !n.demo; // Save run and Delete run ask the question themselves
  $('finishSave').hidden = n.demo;
  $('finishDelete').hidden = n.demo;
  // Away from the start, with a way back to it: the card offers it (see #finishHome).
  n.homeFresh = !n.demo && n.lastFix && haversine(n.lastFix.lat, n.lastFix.lon, n.origin.lat, n.origin.lon) > FAR_FROM_START_M ? wayHome(n) : null;
  $('finishHome').hidden = !n.homeFresh;
  $('finishShare').hidden = true;
  $('finishDone').hidden = !n.demo;
  $('navFinish').hidden = false;
}
// The finish card's one line about where the run was kept. On Android a run that also went to
// Health Connect is said here, in the same line, not in a second message on top of the map
// (Health Connect may answer after the card has said "Saved to My runs.": the line is then
// written again).
function finishSavedLine(n) {
  if (!n.savedLine || nav.active !== n) return;
  const line = !n.savedRun ? 'The run could not be saved.' : n.inHealthConnect ? 'Saved to My runs and to Health Connect.' : 'Saved to My runs.';
  $('finishSub').textContent = line;
  $('finishSub').hidden = false;
  if (nativePlatform() === 'android') sayAloud(line); // here the card's line stands in for the message a screen reader used to hear
}
$('finishSave').addEventListener('click', async () => {
  const n = nav.active;
  if (!n) return;
  $('finishSave').disabled = true;
  await saveRun(n, { finished: n.navigator.routeDone, onCard: true });
  // "Where locals run": handed in only by a logged-in runner who switched it on in Settings.
  if (n.savedRun && settings.locals && account.signedIn) addRunToLocals(account, n.track);
  $('finishSave').disabled = false;
  $('finishSave').hidden = true;
  $('finishHome').hidden = true;
  $('finishDelete').hidden = true;
  n.savedLine = true;
  finishSavedLine(n);
  $('finishShare').hidden = !n.savedRun;
  $('finishDone').hidden = false;
});
// Deleting takes two taps, like ending: a run that is dropped here cannot be brought back.
// The second tap must come within three seconds, or the button is "Delete run" again.
let deleteTimer = null;
function resetDelete() {
  clearTimeout(deleteTimer);
  deleteTimer = null;
  $('finishDelete').classList.remove('confirm');
  $('finishDelete').textContent = 'Delete run';
}
$('finishDelete').addEventListener('click', () => {
  if (deleteTimer) { resetDelete(); closeRun(); toast('Run discarded.'); return; }
  $('finishDelete').classList.add('confirm');
  $('finishDelete').textContent = 'Tap again to delete';
  sayAloud('Tap again to delete');
  deleteTimer = setTimeout(resetDelete, 3000);
});
$('finishShare').addEventListener('click', async () => {
  const n = nav.active;
  if (!n?.savedRun) return;
  shareRun(n.savedRun);
});
// A picture of the run to send on: the Share sheet where the phone has one, else a download.
async function shareRun(run) {
  try {
    const stats = [[U.num(run.distance, 2), U.unit], [fmtTime(run.elapsed), 'time'], [run.pace ? U.pace(run.pace) : '–:––', U.paceLabel()]];
    const dataUrl = await drawShareCard(run, { stats, who: profile?.name || '' });
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], `runthetown-${run.time.slice(0, 10)}.jpg`, { type: 'image/jpeg' });
    const text = `${run.name}: ${U.num(run.distance, 2)} ${U.unit} in ${fmtTime(run.elapsed)} with RunTheTown`;
    if (isNative() && (await nativeShare({ dataUrl, fileName: file.name, text }).catch(() => false))) return;
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 500);
  } catch (err) {
    if (err?.name !== 'AbortError') toast('Could not share this run.', 'error');
  }
}

// The run as a GPX file (the track actually run, with timestamps), handed to the share
// sheet on the phone so it can go to Strava, Garmin Connect or Files, downloaded in a browser.
async function exportGpx(run) {
  try {
    const gpx = runGpx(run);
    const fileName = `runthetown-${run.time.slice(0, 10)}.gpx`;
    const bytes = new TextEncoder().encode(gpx);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const dataUrl = `data:application/gpx+xml;base64,${btoa(bin)}`;
    if (isNative() && (await nativeShare({ dataUrl, fileName, text: run.name }).catch(() => false))) return;
    const file = new File([bytes], fileName, { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: run.name }); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/gpx+xml' }));
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch (err) {
    if (err?.name !== 'AbortError') toast('Could not export this run.', 'error');
  }
}

// ---------- The run journal ----------
// Every finished run, and every run stopped after 500 m, is kept on the phone with a
// picture of the route over the map. Demo runs are not logged.
async function saveRun(n, { finished, onCard = false }) {
  if (!n || n.saved || n.demo) return;
  const nv = n.navigator;
  n.saved = true;
  // The town is usually known since the routes were found; else one short try now.
  if (state.start && !state.start.town) state.start.town = await Promise.race([engine.town(state.start.lat, state.start.lon), pause(2000).then(() => null)]);
  const run = makeRun({
    route: n.route, track: n.track, odometer: nv.odometer, elapsed: nv.elapsed, startedAt: n.startedAt, start: state.start, settings,
    country: !!state.routes.country, rerouted: !!(nv.rerouted || nv.turnarounds), finished,
  });
  try {
    run.picture = await drawRunPicture(run, { snapshot: glSnapshot });
  } catch {
    run.picture = null;
  }
  try {
    await journal.save(run);
    n.savedRun = run;
    account.runSaved(); // signed in: the run goes to the account too (now, or when next online)
    refreshRailUser();
    refreshPace();
    // Android, saved from the finish card: the card's own line says where the run was kept
    // ("Saved to My runs…"), so no second message is laid over the map.
    if (!(onCard && nativePlatform() === 'android' && run.picture)) toast(`Run saved to your journal${run.picture ? '' : ' (no map picture this time)'}.`);
  } catch {
    toast('Could not save this run on the phone.', 'error');
  }
  // The run also goes to the phone's own health store as a workout: Apple Health on the
  // iPhone (the first time, iOS asks the runner), Health Connect on Android (the first time,
  // Health Connect asks; a runner who refuses finds the switch in Settings off, and turning
  // it on there is the way to allow it later).
  const store = nativePlatform() === 'ios' ? settings.health && 'apple' : nativePlatform() === 'android' ? settings.healthConnect && 'connect' : '';
  if (store && run.distance >= 100) {
    const refused = () => {
      settings.healthConnect = false;
      saveSettings(settings);
      $('setHealthConnect').checked = false;
    };
    nativeHealthSave(run, store === 'connect' ? { refused } : {}).then((saved) => {
      if (!saved) return;
      if (store === 'apple') { toast('Saved to Apple Health too.'); return; }
      n.inHealthConnect = true;
      finishSavedLine(n);
    }).catch(() => {});
  }
}

// End run (confirmed): stop, sum up, ask about the journal.
function endRun() {
  const n = nav.active;
  if (!n || n.navigator.finished) return;
  n.navigator.finish();
  n.live?.end(liveState(n.navigator.view()));
  n.watch?.end(liveState(n.navigator.view()));
  endSharing(n);
  showFinish();
}

// ---------- For hotels: a card whose code opens routes from the hotel's door ----------
// Uri's decisions (Dec 6, 2026): any hotel asks for its card on this page, reached by its
// address alone (runthetown.app/hotels; nothing in the app links to it); a hotel must prove
// it is the hotel before it gets one ("not just any weirdo with a name"), which server/hotels.js
// does: a code to an e-mail address, approved at once when the address is at the hotel's own
// website, else by Uri; a guest who scans the code gets routes at once, with no sign-up page.
// The code on the card holds only the hotel's number (?hotel=<id>), which the server answers
// for approved hotels alone, and is drawn here, on the device (qr.js).
const hotel = { name: '', door: null, address: '', km: 5, mode: 'run', email: '', id: '', key: '' };
const hotelLink = () => `${SHARE_SITE}?hotel=${hotel.id}`;
async function hotelApi(method, path, body) {
  let res;
  try {
    res = await fetch(`${PROXY}${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new AccountError(0, 'offline');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AccountError(res.status, data.error || 'failed', data);
  return data;
}
// What is wrong is said where the hotel is looking: under the field named by `at`, or (a
// refusal from the server) under the step's button, where the message lives.
const hotelSay = (msg, at) => { (at || $('hotelMsgHome')).after($('hotelMsg')); $('hotelMsg').textContent = msg || ''; $('hotelMsg').hidden = !msg; };
const hotelState = (msg) => { $('hotelState').textContent = msg || ''; $('hotelState').hidden = !msg; };
// The card, for an approved hotel: its name, and the code that opens its routes.
function showHotelCard(note) {
  $('hotelForm').hidden = true;
  $('hotelPitch').hidden = true;
  $('hotelCardBox').hidden = false;
  hotelState(note);
  $('hotelQr').innerHTML = qrSvg(hotelLink());
  $('hotelCardName').textContent = hotel.name;
  $('hotelTry').href = hotelLink();
  $('hotels').scrollTop = 0;
}
// The page: empty for a new request, or (from the link in the hotel's e-mail, ?hotels=<id>~<key>)
// that hotel's own card.
async function openHotels(own = '') {
  $('hotels').hidden = false;
  const [id, key] = own.split('~');
  if (!id || !key) return;
  $('hotelForm').hidden = true;
  $('hotelPitch').hidden = true;
  hotelState('Opening your card…');
  try {
    const card = await hotelApi('GET', `/hotels/card?id=${encodeURIComponent(id)}&key=${encodeURIComponent(key)}`);
    Object.assign(hotel, { id: card.id, key, name: card.name, km: card.km, mode: card.mode });
    if (card.status === 'approved') return showHotelCard('');
    hotelState(card.status === 'pending' ? 'This request is still being checked. Your card will come by e-mail.' : 'This request was not approved, so there is no card.');
  } catch (err) {
    $('hotelForm').hidden = false;
    $('hotelPitch').hidden = false;
    hotelState(err.status === 404 ? 'This card link is not valid. You can ask for a new card below.' : accountMessage(err));
  }
}
$('hotelsBack').addEventListener('click', () => { location.href = location.pathname; }); // to the app itself
$('hotelName').addEventListener('input', () => { hotel.name = $('hotelName').value.trim(); $('hotelName').removeAttribute('aria-invalid'); });
attachSearch({
  input: $('hotelDoorInput'), list: $('hotelDoorResults'), clearBtn: $('hotelDoorClear'),
  onPick: (it) => {
    hotel.door = { lat: it.lat, lon: it.lon };
    $('hotelDoorSearch').classList.remove('missing');
    hotel.address = [it.main, it.secondary].filter(Boolean).join(', ');
    $('hotelDoorLine').textContent = it.secondary ? `Routes will start at ${it.main}, ${it.secondary}.` : `Routes will start at ${it.main}.`;
  },
  onClear: () => { hotel.door = null; hotel.address = ''; $('hotelDoorLine').textContent = 'Routes will start at the address you choose.'; },
});
$('hotelKm').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-km]');
  if (!b) return;
  hotel.km = Number(b.dataset.km);
  for (const x of $('hotelKm').querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
});
$('hotelMode').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-v]');
  if (!b) return;
  hotel.mode = b.dataset.v;
  for (const x of $('hotelMode').querySelectorAll('button')) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }
});
// The proof: a code to the address, typed back. The server then says whether the address is
// the hotel's own (the card at once) or a person must look (the card comes by e-mail). The
// step looks and behaves as the app's own sign-up step does: the code box takes the place of
// the address, the sixth digit sends it, and two quiet links lead back.
async function sendHotelCode() {
  hotelSay('');
  hotel.email = $('hotelEmail').value.trim();
  const noName = hotel.name.length < 2;
  $('hotelName').setAttribute('aria-invalid', String(noName));
  $('hotelDoorSearch').classList.toggle('missing', !hotel.door);
  if (noName || !hotel.door) {
    const first = noName ? $('hotelName') : $('hotelDoorInput');
    first.focus();
    hotelSay('Fill in the hotel name and choose its address first.', noName ? $('hotelName').closest('label') : $('hotelDoorLine'));
    first.scrollIntoView({ block: 'center' }); // clear of the page's bar, which stays at the top
    return;
  }
  $('hotelSend').disabled = true;
  try {
    await hotelApi('POST', '/hotels/start', { name: hotel.name, lat: hotel.door.lat, lon: hotel.door.lon, address: hotel.address, km: hotel.km, mode: hotel.mode, email: hotel.email, lang: isHebrew() ? 'he' : 'en' });
    $('hotelMailBox').hidden = true;
    $('hotelCodeBox').hidden = false;
    $('hotelCodeNote').textContent = `We sent a code to ${hotel.email}. Type it here.`;
    $('hotelCode').value = '';
    $('hotelCode').focus();
  } catch (err) {
    hotelSay(accountMessage(err));
  }
  $('hotelSend').disabled = false;
}
$('hotelSend').addEventListener('click', sendHotelCode);
$('hotelAgain').addEventListener('click', sendHotelCode);
$('hotelOther').addEventListener('click', () => { hotelSay(''); $('hotelCodeBox').hidden = true; $('hotelMailBox').hidden = false; $('hotelEmail').focus(); });
async function confirmHotelCode() {
  if ($('hotelConfirm').disabled) return;
  hotelSay('');
  $('hotelConfirm').disabled = true;
  try {
    const answer = await hotelApi('POST', '/hotels/verify', { email: hotel.email, code: $('hotelCode').value });
    if (answer.status === 'approved') {
      Object.assign(hotel, { id: answer.id, key: answer.key });
      showHotelCard('Verified: your address is at the hotel’s own website. Here is your card.');
    } else {
      $('hotelForm').hidden = true;
      $('hotelPitch').hidden = true;
      hotelState(`Thank you. Your address is not at the hotel’s own website, so a person will check the request. Your card will come to ${hotel.email}, usually within a day.`);
      $('hotels').scrollTop = 0;
      $('hotelState').focus();
    }
  } catch (err) {
    hotelSay(accountMessage(err));
  }
  $('hotelConfirm').disabled = false;
}
$('hotelConfirm').addEventListener('click', confirmHotelCode);
$('hotelCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') confirmHotelCode(); });
$('hotelCode').addEventListener('input', () => { if ($('hotelCode').value.replace(/\D/g, '').length === 6) confirmHotelCode(); });
$('hotelPrint').addEventListener('click', () => {
  document.body.classList.add('print-card');
  const done = () => { document.body.classList.remove('print-card'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
});
// The code alone, as a picture a hotel can place on its own leaflet: drawn large, on white.
$('hotelDownload').addEventListener('click', () => {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = c.height = 1200;
    c.getContext('2d').drawImage(img, 0, 0, 1200, 1200);
    c.toBlob((blob) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'runthetown-code.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/png');
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(hotelLink()))}`;
});
$('hotelCopy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(hotelLink()); toast('Link copied. Paste it in a message.'); } catch { toast(hotelLink()); }
});
// A guest who scanned a hotel's code (?hotel=<id>): the server says which hotel, and the app
// opens at its door and plans at once, with no button to find first. A code that is not
// (or no longer) an approved hotel's leaves the guest on the cover, told so.
async function openHotelGuest(id) {
  let place;
  try { place = await hotelApi('GET', `/hotels/place/${encodeURIComponent(id)}`); } catch (err) {
    toast(err.status === 404 ? 'This hotel code is not active.' : accountMessage(err), 'error');
    return;
  }
  state.linkStart = true; // the start comes from the hotel, not from the phone's GPS
  navigate(place.mode === 'tour' ? 'tour' : 'run');
  if (Number.isFinite(place.km) && place.km >= MIN_KM && place.km <= MAX_DISTANCE_KM) setDistanceKm(place.km);
  setStart(place.lat, place.lon, place.name);
  let tries = 0;
  const go = () => { if (state.routes.length || document.body.classList.contains('navigating')) return; if (!$('goBtn').disabled) $('goBtn').click(); else if (++tries < 40) setTimeout(go, 250); };
  setTimeout(go, 400);
}

// ---------- A run shared live (liveshare.js; the server's side, and Uri's decisions, in server/live.js) ----------
// The runner's side: one quiet button on the run screen. It opens a card that says what the
// link shows and for how long, before anything leaves the phone; while the run is shared the
// same button says so, and its card sends the link again or stops the sharing.
const sharing = () => !!nav.active?.share?.active;
function showSharing() {
  const on = sharing();
  const quiet = on && nav.active.share.quiet;
  $('shareLiveBtn').classList.toggle('sharing', on);
  $('shareLiveBtn').classList.toggle('quiet', quiet);
  $('shareLiveBtn').querySelector('span').textContent = quiet ? 'Sharing: no signal' : on ? 'Sharing live' : 'Share live';
}
// The run is over (ended, or left): the link is told, and shows "finished" from then on.
function endSharing(n) {
  if (!n.share?.active) return;
  const v = n.navigator.view();
  // The button says so once the link has been told (a run that goes on after its end, on the
  // way back to the start, is not shared any more: it can be shared again, with a new link).
  n.share.finish({ lat: n.lastFix?.lat, lon: n.lastFix?.lon, km: v.odometer / 1000, secs: v.elapsed / 1000 }).finally(showSharing);
}
function openShareAsk() {
  const n = nav.active;
  if (!n || n.demo) return;
  const on = sharing();
  const guest = !account.signedIn;
  const first = (profile?.name || '').trim().split(/\s+/)[0] || '';
  $('shareAskTitle').textContent = on ? 'This run is shared live' : 'Share this run live';
  $('shareAskSub').textContent = guest
    ? 'Sharing a run live needs an account, so that only you can show where you are. Sign up or log in from your profile before the run.'
    : on
      ? 'Whoever has the link sees where you are until you end the run.'
      : 'Send a link to someone you trust. Whoever has the link sees where you are on the map until you end the run, and for two hours after that sees that you finished. Then it is erased.';
  $('shareAskNote').textContent = guest || on ? '' : first ? `You are shown as ${first}.` : 'No name is shown: your profile has none.';
  $('shareAskCancel').textContent = guest ? 'Got it' : on ? 'Stop sharing' : 'Cancel';
  $('shareAskCancel').classList.toggle('danger', on && !guest);
  $('shareAskGo').hidden = guest;
  $('shareAskGo').textContent = on ? 'Send the link again' : 'Send the link';
  $('shareAskGo').disabled = false;
  $('shareAskActions').classList.toggle('one', guest);
  $('shareAsk').hidden = false;
}
// The link, handed to the phone's own share sheet (the runner picks the app and the person);
// in a browser that has none, it is copied for pasting.
async function sendShareLink(link) {
  const text = tr('Follow my run live on RunTheTown');
  try {
    if (isNative()) { if (await nativeShareLink({ text, url: link })) return; }
    else if (navigator.share) { await navigator.share({ text, url: link }); return; }
  } catch (err) {
    if (err?.name === 'AbortError' || /cancel/i.test(err?.message || '')) return; // the sheet was closed: the run stays shared, the card sends the link again
  }
  try { await navigator.clipboard.writeText(link); toast('Link copied. Paste it in a message.'); } catch { toast(link); }
}
$('shareLiveBtn').addEventListener('click', openShareAsk);
$('shareAsk').addEventListener('click', (e) => { if (e.target === $('shareAsk')) $('shareAsk').hidden = true; });
$('shareAskCancel').addEventListener('click', async () => {
  const n = nav.active;
  $('shareAsk').hidden = true;
  if (!n?.share?.active) return;
  await n.share.stop(); // erased from the server at once
  showSharing();
  toast('Sharing has stopped.');
});
$('shareAskGo').addEventListener('click', async () => {
  const n = nav.active;
  if (!n) return;
  if (!n.share?.active) {
    $('shareAskGo').disabled = true;
    const share = new LiveShare({ account, onQuiet: () => { if (nav.active === n) showSharing(); }, onOver: () => { if (nav.active === n) { showSharing(); toast('Sharing has stopped.'); } } });
    try {
      await share.start({ name: profile?.name || '', route: n.route.latlngs, plannedKm: (n.route.distance || 0) / 1000 });
    } catch {
      $('shareAskGo').disabled = false;
      toast('Sharing could not start. Check your connection and try again.', 'error');
      return;
    }
    if (nav.active !== n) { share.stop(); return; } // the run was left meanwhile
    n.share = share;
    if (n.lastFix) { const v = n.navigator.view(); share.note({ lat: n.lastFix.lat, lon: n.lastFix.lon, km: v.odometer / 1000, secs: v.elapsed / 1000, state: n.navigator.paused ? 'paused' : 'running' }); }
    showSharing();
  }
  $('shareAsk').hidden = true;
  sendShareLink(n.share.link);
});

// The contact's side: the link opens the map on the run. The planned route in the run's
// orange, the way run so far over it, the runner's dot; what is happening in the banner,
// the distance and the time below, as on the run screen itself. Asked of the server every
// few seconds while the run goes on.
let watching = null;
const WATCH_EVERY_MS = 10000;
const WATCH_SLOW_MS = 60000; // a finished run changes no more: looked at now and then, until it is erased
function watchSharedRun(id) {
  const w = (watching = { id, follow: true, layer: glLayerGroup(), timer: null, drawn: false, failed: 0 });
  document.body.classList.add('watching');
  setView('app');
  map.removeLayer(routeLayer);
  w.layer.addTo(map);
  $('liveView').hidden = false;
  $('liveTitle').textContent = 'Opening the run…';
  const look = async () => {
    if (watching !== w) return;
    let wait = WATCH_EVERY_MS;
    try {
      const run = await sharedRun(id);
      if (watching !== w) return;
      w.failed = 0;
      drawSharedRun(w, run);
      if (run.state === 'finished') wait = WATCH_SLOW_MS;
    } catch (err) {
      if (watching !== w) return;
      if (err.status === 404) { $('liveView').classList.add('gone'); $('liveGone').hidden = false; return; } // over, or never was: nothing more to ask
      if (++w.failed >= 2) $('liveSub').textContent = 'No connection. Trying again…';
    }
    w.timer = setTimeout(look, wait);
  };
  look();
  // Back from another app or a locked screen: looked at at once, not at the next turn.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && watching === w && $('liveGone').hidden) { clearTimeout(w.timer); look(); } });
}
function drawSharedRun(w, run) {
  const { state: how, agoSecs } = sharedRunStatus(run);
  const name = run.name;
  const mins = Math.max(2, Math.round(agoSecs / 60));
  $('liveTitle').textContent = {
    waiting: name ? `${name} is about to start` : 'The run is about to start',
    running: name ? `${name} is running` : 'A runner is on a run',
    paused: name ? `${name} has paused` : 'The runner has paused',
    finished: name ? `${name} finished the run` : 'The run is finished',
    silent: name ? `No word from ${name} for ${mins} minutes` : `No word from the runner for ${mins} minutes`,
  }[how];
  const ended = new Date(Date.now() - agoSecs * 1000).toLocaleTimeString(isHebrew() ? 'he-IL' : [], { hour: '2-digit', minute: '2-digit' });
  $('liveSub').textContent = {
    waiting: 'The map moves when the run begins.',
    running: agoSecs < 10 ? 'Updated just now' : `Updated ${Math.round(agoSecs / 5) * 5} seconds ago`,
    paused: agoSecs < 10 ? 'Updated just now' : `Updated ${Math.round(agoSecs / 5) * 5} seconds ago`,
    finished: `Finished at ${ended}. This page closes two hours after the run.`,
    silent: 'The phone may have no signal. The line shows the way run so far.',
  }[how];
  $('liveDot').className = `live-dot ${how}`;
  $('liveDist').textContent = U.num(run.km * 1000, 2);
  $('liveDistLabel').textContent = how === 'finished' ? `${U.unit} in all` : `${U.unit} so far`;
  $('liveTime').textContent = fmtTime(run.secs * 1000);
  $('livePlanned').textContent = run.plannedKm ? U.num(run.plannedKm * 1000, 1) : '–';
  $('livePlannedLabel').textContent = `${U.unit} planned`;
  $('liveProgress').style.width = `${run.plannedKm ? Math.min(100, (100 * run.km) / run.plannedKm) : 0}%`;
  // The map: drawn again at each look (three lines and a dot).
  w.layer.clearLayers();
  if (run.route.length > 1) {
    glPolyline(run.route, { color: runCasing(), weight: 11, opacity: 0.95, lineJoin: 'round' }).addTo(w.layer);
    glPolyline(run.route, { color: SIGNAL, weight: 7, opacity: 1, lineJoin: 'round' }).addTo(w.layer);
  }
  if (run.trail.length > 1) glPolyline(run.trail, { color: DONE_GREY, weight: 7, opacity: 1, lineJoin: 'round' }).addTo(w.layer);
  if (run.at) glMarker(run.at, { icon: glDivIcon({ className: '', html: '<div class="user-dot"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: 1000, interactive: false }).addTo(w.layer);
  const pad = { paddingTopLeft: [24, 130], paddingBottomRight: [24, $('liveView').querySelector('.nav-bottom').offsetHeight + 24] };
  if (!w.drawn) {
    // The first look: the whole route in view, or the runner when there is no route.
    w.drawn = true;
    const all = [...run.route, ...run.trail, ...(run.at ? [run.at] : [])];
    if (all.length > 1) map.fitBounds(glBounds(all), pad);
    else if (run.at) map.setView(run.at, 16);
  } else if (w.follow && run.at && !map.inView(run.at, { top: pad.paddingTopLeft[1] + 20, bottom: pad.paddingBottomRight[1] + 20, side: 40 })) {
    // The runner has neared the edge of what is shown: brought back to the middle of the part the panels leave free.
    map.setView(run.at, map.getZoom(), { offset: [0, (pad.paddingTopLeft[1] - pad.paddingBottomRight[1]) / 2] });
  }
}
$('liveRecenter').addEventListener('click', () => {
  if (!watching) return;
  watching.follow = true;
  watching.drawn = false; // the next look frames the run again
  $('liveRecenter').hidden = true;
  clearTimeout(watching.timer);
  sharedRun(watching.id).then((run) => drawSharedRun(watching, run), () => {});
});
// A run of one's own: the app itself, without the link.
for (const id of ['liveOwn', 'liveGoneOpen']) $(id).addEventListener('click', () => { location.href = location.pathname; });

// Leave the run screen (after the finish card, or when GPS is refused).
function closeRun() {
  const n = nav.active;
  if (!n) return;
  n.source?.stop();
  n.live?.end(liveState(n.navigator.view()));
  n.watch?.end(liveState(n.navigator.view()));
  endSharing(n);
  setMapRotation(null);
  map.setPadding(null); // the whole map again: planning places things by its own measures
  clearInterval(n.timer);
  voice.stop();
  voice.onSay = null;
  screenLock.release();
  nav.active = null;
  navLayer.clearLayers();
  map.removeLayer(navLayer);
  routeLayer.addTo(map);
  document.body.classList.remove('navigating');
  map.setRotatable(true);
  startMarker?.dragging?.enable();
  window.dispatchEvent(new Event('rtt:runended')); // a build update that waited for the run can reload now
  $('navView').hidden = true;
  $('recenterBtn').hidden = true;
  resetEnd();
  if (state.routes[state.selected]) map.fitBounds(glBounds(state.routes[state.selected].latlngs), mapPadding());
}

const NOTE_MS = 10000; // how long the note of a run is shown at its start
let noteTimer = null;
function setPaused(p) {
  $('reportRunBtn').hidden = !p; // "Something wrong here? Report it" is offered while the runner stands still
  $('pauseBtn').classList.toggle('paused', p);
  $('pauseBtn').querySelector('span').textContent = p ? 'Resume' : 'Pause';
}
$('pauseBtn').addEventListener('click', () => {
  const n = nav.active;
  if (!n || n.navigator.finished) return;
  if (n.navigator.paused) n.navigator.resume();
  else n.navigator.pause();
  setPaused(n.navigator.paused);
});
$('muteBtn').addEventListener('click', () => {
  const m = !voice.muted;
  voice.setMuted(m);
  $('muteBtn').setAttribute('aria-pressed', String(m));
  $('muteBtn').querySelector('span').textContent = m ? 'Unmute' : 'Mute';
});
// Ending takes two taps, so a bump in a pocket doesn't stop the run.
let endTimer = null;
function resetEnd() {
  clearTimeout(endTimer);
  endTimer = null;
  $('endBtn').classList.remove('confirm');
  $('endBtn').querySelector('span').textContent = 'End run';
}
$('endBtn').addEventListener('click', () => {
  if (!nav.active) return;
  if (nav.active.navigator.finished) return;
  if (endTimer) return endRun();
  $('endBtn').classList.add('confirm');
  $('endBtn').querySelector('span').textContent = 'Tap again to end';
  endTimer = setTimeout(resetEnd, 3000);
});
$('finishDone').addEventListener('click', closeRun);
$('reportRunBtn').addEventListener('click', () => {
  const n = nav.active;
  if (!n) return;
  openReport(n.route, n.lastFix ? { lat: n.lastFix.lat, lon: n.lastFix.lon } : null);
});
$('navDemo').addEventListener('click', () => {
  const n = nav.active;
  if (!n?.demo) return;
  n.rate = DEMO_RATES[(DEMO_RATES.indexOf(n.rate) + 1) % DEMO_RATES.length];
  n.source.rate = n.rate;
  $('navDemo').textContent = `DEMO \u00d7${n.rate}`;
});
map.on('dragstart', () => {
  if (watching) { watching.follow = false; $('liveRecenter').hidden = false; return; } // looking around a shared run
  if (!nav.active) return;
  nav.active.follow = false;
  setMapRotation(null); // looking around is done north-up (a turned map would drag the wrong way)
  $('recenterBtn').hidden = false;
});

// ---- Heading-up map: the map's bearing follows the runner's course; street names stay upright ----
let mapRot = null; // degrees the map is turned (the course that points up), or null when north is up
// `move: false` only records the state: the follow() call that comes next turns the map.
// What lies over the map during a run, in pixels from each edge: the turn banner (with its
// caption) at the top and the panel at the bottom on a phone held upright; on a wide screen, and
// on a phone held sideways, the panel is a column at one side. It is measured from the pieces
// themselves at every fix, so it is right when the banner grows to two lines, on a taller panel
// in the iPhone app, and when the phone is turned. At least a strip of the map is always left.
function runMapPadding() {
  const size = map.getSize(), W = size.x || window.innerWidth, H = size.y || window.innerHeight; // the map fills the window
  const pad = { top: 0, bottom: 0, left: 0, right: 0 };
  const box = (q) => { const el = document.querySelector(q); return el && el.getClientRects().length ? el.getBoundingClientRect() : null; };
  const panel = box('.nav-bottom'), banner = box('.nav-top');
  if (panel) {
    if (panel.width >= W * 0.7) pad.bottom = Math.max(0, H - panel.top); // a band across the foot
    else if (panel.left + panel.width / 2 < W / 2) pad.left = Math.max(0, panel.right); // a column at the left
    else pad.right = Math.max(0, W - panel.left); // a column at the right
  }
  // The banner counts where it lies over the part still free (in a column it is above the panel, and the side has it covered).
  if (banner) {
    const from = Math.max(banner.left, pad.left), to = Math.min(banner.right, W - pad.right), span = W - pad.left - pad.right;
    if (span > 0 && (to - from) / span > 0.5) pad.top = Math.max(0, banner.bottom);
  }
  const least = 96; // never pad the whole map away
  if (H - pad.top - pad.bottom < least) { pad.top = Math.max(0, Math.min(pad.top, H - pad.bottom - least)); pad.bottom = Math.max(0, Math.min(pad.bottom, H - pad.top - least)); }
  if (W - pad.left - pad.right < least) { pad.left = Math.max(0, Math.min(pad.left, W - pad.right - least)); pad.right = Math.max(0, Math.min(pad.right, W - pad.left - least)); }
  pad.free = H - pad.top - pad.bottom; // the height of what can be seen
  return pad;
}
function setMapRotation(heading, { move = true } = {}) {
  const body = document.body;
  if (heading == null) {
    if (mapRot == null) return;
    mapRot = null;
    body.classList.remove('heading-up');
    if (move) map.setBearing(null);
    return;
  }
  if (mapRot == null) body.classList.add('heading-up');
  mapRot = heading;
  if (move) map.setBearing(heading);
}
const angleDiff = (from, to) => ((((to - from) % 360) + 540) % 360) - 180; // shortest signed turn, -180..180
const metresPerPixel = (lat, zoom) => (156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
function aheadOf([lat, lon], bearingDeg, metres) {
  const b = (bearingDeg * Math.PI) / 180;
  const dLat = (metres * Math.cos(b)) / 111320;
  const dLon = (metres * Math.sin(b)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lat + dLat, lon + dLon];
}
$('recenterBtn').addEventListener('click', () => {
  const n = nav.active;
  if (!n) return;
  n.follow = true;
  $('recenterBtn').hidden = true;
  map.setView(n.userMarker.getLatLng(), 17);
});

// ---------- Views: cover page, modes, side toolbar, terms ----------
const rail = $('rail');
function openDrawer(open) {
  rail.classList.toggle('open', open);
  $('drawerBackdrop').hidden = !open;
  for (const id of ['appMenu', 'homeMenu']) $(id).setAttribute('aria-expanded', String(!!open));
  syncLayers();
}
function setView(v) {
  document.body.dataset.view = v;
  if (v === 'app') setTimeout(() => { map.invalidateSize?.(); if (startToShow && state.start && !state.routes.length) showStart({ animate: false }); }, 60);
}
// Running mode offers the landscape options (parks, waterfront, quiet streets) and never sightseeing;
// the Sightseeing tour is a mode of its own: sightseeing is on, the landscape options are put away.
function setMode(mode) {
  state.mode = mode;
  const tour = mode === 'tour';
  document.body.dataset.mode = mode;
  state.prefs.sights = tour;
  if (tour) for (const k of ['green', 'water', 'quiet']) state.prefs[k] = false;
  for (const b of $('landscape').querySelectorAll('[data-pref]')) b.setAttribute('aria-pressed', String(!!state.prefs[b.dataset.pref]));
  // The tour is the mode already (the badge at the top says so): the sheet only says what it does.
  $('landscapeLabel').textContent = tour ? 'Landmarks on the way' : 'Landscape';
  $('tourNote').hidden = !tour;
  $('modeBadge').textContent = tour ? 'Explorer tour' : 'Free-flow run';
  updateGoButton();
  highlightNav(mode);
}
// The menu marks whatever is on screen: a mode, a page, or nothing on the cover.
function highlightNav(target) {
  for (const b of rail.querySelectorAll('.rail-item')) {
    b.classList.toggle('on', b.dataset.nav === target);
    if (b.dataset.nav === target) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}

// ---------- One layer at a time, for a keyboard and a screen reader ----------
// The app is layers on top of each other: the map with its sheet, the cover, the run screen,
// a page (Settings, My runs...), a pop-up. Sighted, only the top one can be touched. A screen
// reader and the Tab key walk everything that is on the page, so they must be told: whatever
// is under the top layer is made inert (not reachable, not read) until that layer closes.
// One function decides it from what is showing; it runs whenever a layer opens or closes
// (an observer on their `hidden`), so no opening or closing code has to remember to call it.
const LAYERS_OVER_ALL = ['countdown', 'photoViewer', 'cropAsk', 'photoAsk']; // above the pages
const LAYERS_PAGES = [...document.querySelectorAll('.page')].map((p) => p.id).reverse(); // two pages can be open at once (a run's map over the run); the later one in the page is drawn on top
const LAYERS_ASKS = ['shareAsk', 'liveGone', 'reportAsk', 'lapsAsk', 'routeAsk', 'navFinish']; // under a page, over everything else
let topLayer = null;
const layerBack = new Map(); // layer -> what had the focus before it opened
function syncLayers() {
  const wide = window.matchMedia('(min-width: 900px)').matches;
  const showing = (id) => !$(id).hidden && (id !== 'navFinish' || !$('navView').hidden);
  const drawer = !wide && rail.classList.contains('open');
  const id = LAYERS_OVER_ALL.find(showing) || LAYERS_PAGES.find(showing) || LAYERS_ASKS.find(showing) || (drawer ? 'rail' : null);
  const top = id ? $(id) : null;
  const home = document.body.dataset.view === 'home';
  for (const el of document.body.children) {
    if (el.tagName === 'SCRIPT' || el.id === 'toast' || el.id === 'status' || el.id === 'liveSay') continue;
    let off = !!top && el !== top && !el.contains(top);
    if (el === rail) {
      // A permanent rail on a wide screen stays in use beside a page; a closed drawer on a phone is off the screen.
      if (wide) off = id === 'photoViewer';
      else off = !drawer;
    } else if (el.id === 'drawerBackdrop') off = !!top && id !== 'rail';
    else if (!top && home && el.id !== 'home') off = true; // the cover hides the map screen behind it
    el.inert = off;
  }
  // The finish card is part of the run screen: with it up, the rest of that screen is under it.
  for (const el of $('navView').children) el.inert = id === 'navFinish' && el !== top;
  if (top === topLayer) return;
  const was = topLayer;
  topLayer = top;
  // Where the focus was before the layer that just closed opened (kept while another layer sits on top of it).
  const back = was ? layerBack.get(was) : null;
  if (was && (was === rail ? !drawer : was.hidden)) layerBack.delete(was);
  if (top) {
    if (!layerBack.has(top)) layerBack.set(top, document.activeElement);
    // A screen reader starts at the new layer's name. A text box that asks for the focus itself, a moment later, still gets it.
    if (!top.contains(document.activeElement)) (top.querySelector('.page-title') || (top.hasAttribute('tabindex') ? top : top.querySelector('button')))?.focus({ preventScroll: true });
  } else if (back && back !== document.body && back.isConnected && !back.closest('[inert]') && !/^(INPUT|TEXTAREA)$/.test(back.tagName)) back.focus({ preventScroll: true }); // not back into a text box: on a phone that would bring the keyboard up
}
{
  const watch = new MutationObserver(() => syncLayers());
  for (const id of [...LAYERS_OVER_ALL, ...LAYERS_PAGES, ...LAYERS_ASKS, 'navView']) watch.observe($(id), { attributes: true, attributeFilter: ['hidden'] });
  watch.observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  window.matchMedia('(min-width: 900px)').addEventListener('change', syncLayers);
}
// Installed-app support (PWA): the service worker keeps the app shell on the phone;
// the "Install on your phone" page shows the steps for this device, or the real
// install button where the browser offers one (Chrome on Android and desktop).
function installSetup() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (standalone) {
    $('installInstalled').hidden = false;
    $('installIos').hidden = true;
    $('installAndroid').hidden = true;
    $('railInstall').hidden = true;
  } else if (ios) $('installAndroid').hidden = true;
  else $('installIos').hidden = true;
  let deferred = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', async () => {
    if (!deferred) return;
    const d = deferred;
    deferred = null; // the browser allows one prompt per saved event; the button hides until the next one
    $('installBtn').hidden = true;
    try {
      d.prompt();
      await d.userChoice;
    } catch {}
  });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; $('railInstall').hidden = true; });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // A new build shows on the first open: once the new service worker has taken over
    // (it skips waiting and claims the page), reload so the page runs the new files.
    // Never while a run is on: the reload waits for the run to end.
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) { hadController = true; return; } // first install, nothing to swap
      // At most one reload every few minutes: GitHub's edge caches can hand out an old
      // and a new sw.js in turn for a while, which would otherwise reload in a loop.
      let last = 0;
      try { last = Number(sessionStorage.getItem('rtt-reload-at') || 0); } catch {}
      if (Date.now() - last < 3 * 60 * 1000) return;
      const reload = () => {
        try { sessionStorage.setItem('rtt-reload-at', String(Date.now())); } catch {}
        location.reload();
      };
      // Never mid-run, and not while a search or the laps dialog is in progress.
      const waiting = () => document.body.classList.contains('navigating') || busy || !$('lapsAsk').hidden;
      if (!waiting()) return reload();
      const tryLater = () => { if (!waiting()) { reload(); } else setTimeout(tryLater, 2000); };
      window.addEventListener('rtt:runended', tryLater, { once: true });
      setTimeout(tryLater, 2000);
    });
    navigator.serviceWorker.register('sw.js').then((reg) => reg.update().catch(() => {})).catch((err) => console.warn('Service worker not registered:', err));
  }
}

function navigate(target) {
  openDrawer(false);
  if (target === 'home') {
    $('terms').hidden = true;
    $('install').hidden = true;
    $('settings').hidden = true;
    for (const id of ['profile', 'welcome', 'runs', 'runPage']) $(id).hidden = true;
    setView('home');
    highlightNav(null);
    return;
  }
  if (target === 'settings') return openSettings();
  if (target === 'profile') return openProfile();
  if (target === 'runs') return openRuns();
  $('settings').hidden = true;
  for (const id of ['profile', 'runs', 'runPage']) $(id).hidden = true;
  if (target === 'terms' || target === 'install') {
    for (const id of ['terms', 'install']) $(id).hidden = id !== target;
    $(target).scrollTop = 0;
    highlightNav(target);
    return;
  }
  $('terms').hidden = true;
  $('install').hidden = true;
  if (state.mode !== target && state.routes.length) showPrefs(); // a new mode starts from the preferences
  setMode(target);
  setView('app');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-nav]');
  if (b) navigate(b.dataset.nav);
});
// A link that carries a start point, e.g. the QR code at a hotel's front desk:
// index.html?start=32.0795,34.8345&name=Hotel%20Name&km=5&mode=run — straight to the
// planner with that start (and distance), in Free-flow run or Explorer tour (mode=tour).
function openFromLink() {
  let q;
  try { q = new URLSearchParams(location.search); } catch { return false; }
  const at = (q.get('start') || '').split(',');
  const lat = Number(at[0]), lon = Number(at[1]);
  if (at.length !== 2 || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  const km = Number(q.get('km'));
  const name = (q.get('name') || '').trim().slice(0, 80) || 'Start';
  state.linkStart = true; // the start comes from the link, not from the phone's GPS
  navigate(q.get('mode') === 'tour' ? 'tour' : 'run');
  if (Number.isFinite(km) && km >= MIN_KM && km <= MAX_DISTANCE_KM) setDistanceKm(km);
  setStart(lat, lon, name);
  return true;
}
$('homeMenu').addEventListener('click', () => openDrawer(true));
$('appMenu').addEventListener('click', () => openDrawer(true));
$('drawerBackdrop').addEventListener('click', () => openDrawer(false));
$('termsBack').addEventListener('click', () => { $('terms').hidden = true; highlightNav(document.body.dataset.view === 'app' ? state.mode : null); });
$('installBack').addEventListener('click', () => { $('install').hidden = true; highlightNav(document.body.dataset.view === 'app' ? state.mode : null); });
installSetup();
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { for (const [wheel, row, close] of [['distanceWheel', 'distanceRow', openWheel], ['paceWheel', 'paceRow', openPaceWheel]]) if (!$(wheel).hidden) { const inside = $(wheel).contains(document.activeElement); close(false); if (inside) $(row).focus(); } openDrawer(false); closeRouteAsk(); if (!$('lapsAsk').hidden) closeLapsAsk(); $('shareAsk').hidden = true; } });

// ---------- Android: the Back button, and the room the system bars take ----------
// Back (the button, or the swipe from the edge) closes what is on top, one thing a press:
// a sheet, the menu, a page (by that page's own back arrow, so each page leaves as it
// always does), then the routes, then the planner; on the cover it puts the app aside, as
// Android apps do. During a run, and on the page that follows someone's shared run, Back
// closes a sheet and nothing more: a run is never ended or left by it (End run does that,
// with two taps). Returns what it did, for the tests.
function goBack() {
  if (!$('countdown').hidden) return 'count'; // the count of three: a tap starts the run, Back is not a tap
  if (!$('photoViewer').hidden) { $('photoViewer').hidden = true; return 'viewer'; }
  if (!$('cropAsk').hidden) { $('cropCancel').click(); return 'crop'; }
  if (!$('photoAsk').hidden) { $('photoMenuCancel').click(); return 'photo'; }
  if (!$('reportAsk').hidden) { closeReport(); return 'report'; }
  if (!$('shareAsk').hidden) { $('shareAsk').hidden = true; return 'share'; }
  if (!$('lapsAsk').hidden) { closeLapsAsk(); return 'laps'; }
  if (!$('routeAsk').hidden) { closeRouteAsk(); return 'route'; }
  if (rail.classList.contains('open')) { openDrawer(false); return 'menu'; }
  const page = [...document.querySelectorAll('.page')].filter((p) => !p.hidden).pop();
  const arrow = page?.querySelector('.page-bar .back, .back');
  if (page && arrow && !arrow.hidden) { arrow.click(); return `page:${page.id}`; }
  if (page) { nativeMinimize(); return 'aside'; } // a page with no way back of its own (the first welcome) is the app's first screen: Back puts the app aside
  if (document.body.classList.contains('navigating') || watching) return 'run';
  if (document.body.dataset.view === 'app') {
    if (state.routes.length && $('backBtn').offsetParent) { $('backBtn').click(); return 'routes'; }
    navigate('home');
    return 'planner';
  }
  nativeMinimize();
  return 'aside';
}
onNativeBack(goBack);
// Health Connect's own screen links to why the app asks for health data: that opens the app, on its Terms & policy page.
onNativeRationale(() => { navigate('terms'); requestAnimationFrame(() => $('termsHealthConnect').scrollIntoView({ block: 'center' })); });

// Android 16 draws the app under its status bar and its gesture bar. The top is known to the
// page already (env(safe-area-inset-top)); the foot is not, so the shell tells it and
// `--safe-b`, which every screen's foot is padded by, takes the value.
// When the keyboard comes up the shell ends the page above it; the box being typed in is then
// brought to the middle of what is left, clear of a sheet's own bar at its foot.
watchNativeInsets(({ bottom, keyboard }) => {
  if (Number.isFinite(bottom)) document.documentElement.style.setProperty('--safe-b', `${Math.max(0, bottom)}px`);
  if (keyboard) setTimeout(() => { const box = document.activeElement; if (box && /^(INPUT|TEXTAREA)$/.test(box.tagName)) box.scrollIntoView({ block: 'center' }); }, 150);
});
// The status bar's icons are dark over a bright screen and white over a dark one. Dark:
// the cover's photograph, the first welcome, the dark theme, the map at night. Bright: a
// page in the bright theme, and the bright map (the run's banner starts under the bar).
function barIconsDark() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const page = [...document.querySelectorAll('.page')].some((p) => !p.hidden && !p.classList.contains('first'));
  if (page) return !dark; // a page is the theme's own canvas
  if (document.body.dataset.view !== 'app') return false; // the cover: a photograph, dark at the top
  return !dark && !document.body.classList.contains('map-dark');
}
if (nativePlatform() === 'android') {
  let shown = null;
  // Where the map lies under the status bar (the planner, the run), the clock and the icons get
  // a band of the page's own ground behind them (css: body.bar-on-map): DESIGN.md, the Map
  // Legibility Rule. A page has its own bar, and the cover its darkened photograph.
  const onMap = () => document.body.dataset.view === 'app' && ![...document.querySelectorAll('.page')].some((p) => !p.hidden && !p.classList.contains('first'));
  // The ground the system bars stand on, for an Android older than 15 (there the bars are strips
  // beside the page): the page's canvas where the icons are dark or the theme is dark, the dark
  // panel over the cover's photograph and the night map.
  const ground = (d) => getComputedStyle(document.documentElement).getPropertyValue(d || document.documentElement.dataset.theme === 'dark' ? '--canvas' : '--panel').trim();
  // The foot of the screen: over the cover's photograph it is dark; everywhere else it is a
  // sheet or a page of the theme's own ground, whatever the map above it looks like.
  const foot = () => {
    const page = [...document.querySelectorAll('.page')].some((p) => !p.hidden && !p.classList.contains('first'));
    const cover = !page && document.body.dataset.view !== 'app';
    const cs = getComputedStyle(document.documentElement);
    return cover ? { dark: false, color: cs.getPropertyValue('--panel').trim() } : { dark: document.documentElement.dataset.theme !== 'dark', color: cs.getPropertyValue('--canvas').trim() };
  };
  const sync = () => {
    document.body.classList.toggle('bar-on-map', onMap());
    const d = barIconsDark(), f = foot();
    const key = `${d} ${ground(d)} ${f.dark} ${f.color}`;
    if (key !== shown) { shown = key; nativeBarIcons(d, ground(d), f); }
  };
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ['hidden', 'class', 'data-view', 'data-theme'] });
  sync();
}
setMode('run');
highlightNav(null); // the cover page is open: no menu item is "current" yet

// ---------- Profile (first run of the app) and the journal pages ----------
let profile = loadProfile();
const initials = (name) => (name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';
function avatarInto(el, p) {
  if (p?.photo) { el.style.backgroundImage = `url(${p.photo})`; el.textContent = ''; }
  else { el.style.backgroundImage = ''; el.textContent = initials(p?.name); }
}
async function refreshRailUser() {
  avatarInto($('railAvatar'), profile);
  if (profile?.name) {
    $('railName').textContent = profile.name;
    try { const t = await journal.totals(); $('railRuns').textContent = t.runs ? `${t.runs} run${t.runs > 1 ? 's' : ''} · ${U.len(t.distance)}` : 'No runs yet'; } catch { $('railRuns').textContent = ''; }
  } else {
    $('railName').textContent = 'Set up your profile';
    $('railRuns').textContent = 'name, photo';
  }
}
let photoDraft = null; // { photo, photoFull } or null
// The profile page's big avatar: the label (background) and the initials span inside it.
function previewPhoto(draft, name) {
  const label = $('photoPick');
  const span = $('photoPreview');
  label.style.backgroundImage = draft?.photo ? `url(${draft.photo})` : '';
  span.textContent = draft?.photo ? '' : initials(name);
}
function openProfile({ first = false, name = '' } = {}) {
  openDrawer(false);
  for (const id of ['terms', 'install', 'settings', 'runs', 'runPage', 'welcome']) $(id).hidden = true;
  $('profileTitle').textContent = first ? 'Welcome to RunTheTown' : 'Your profile';
  $('profileIntro').hidden = !first && !!profile?.name;
  // What the introduction promises depends on whether there is an account.
  $('profileIntro').textContent = account.signedIn ? 'Tell RunTheTown who you are. Your name, your photo and your runs are saved to your account.' : 'Tell RunTheTown who you are. Everything stays on this phone: your runs are logged in your own journal, nothing is sent anywhere.';
  $('profileName').value = profile?.name || name || '';
  refreshAccountBox({ first });
  photoDraft = profile?.photo ? { photo: profile.photo, photoFull: profile.photoFull || profile.photo } : null;
  previewPhoto(photoDraft, profile?.name);
  $('profileMsg').textContent = '';
  $('profileSkip').hidden = !first;
  $('profileBack').hidden = first;
  $('profileSave').textContent = first ? 'Start running' : 'Save';
  const totals = $('profileTotals');
  totals.hidden = true;
  if (profile?.name) journal.totals().then((t) => {
    totals.hidden = false;
    totals.innerHTML = `<div><b>${t.runs}</b><span>runs</span></div><div><b>${U.num(t.distance, 1)}</b><span>${U.unit}</span></div><div><b>${fmtTime(t.elapsed)}</b><span>time</span></div>`;
  }).catch(() => {});
  $('profile').hidden = false;
  $('profile').scrollTop = 0;
  highlightNav('profile');
}
// iOS fires 'change' (and sometimes 'input') once the photo is handed over, which for a
// HEIC can take a moment after the picker closes. Either event is accepted once per file.
let photoBusy = false;
async function onPhotoPicked(e) {
  const f = e.target.files?.[0];
  const note = (t) => { $('profileMsg').textContent = t; };
  if (!f) { note('No photo came through. Please try again.'); return; }
  if (photoBusy) return;
  photoBusy = true;
  note(`Opening ${f.type || 'photo'} (${Math.round(f.size / 1024)} KB)…`);
  try {
    const photo = await cropPhoto(f); // move and zoom inside the circle: a 320 px avatar and an 800 px copy
    if (photo) { photoDraft = photo; previewPhoto(photoDraft, $('profileName').value); }
    note('');
  } catch (err) {
    note(`Could not open that photo (${err?.message || 'unknown error'}). Try a JPEG from your camera roll.`);
  } finally {
    photoBusy = false;
    try { e.target.value = ''; } catch {}
  }
}
$('photoInput').addEventListener('change', onPhotoPicked);
$('photoInput').addEventListener('input', onPhotoPicked);
// Tapping the avatar: with a photo, a small menu (view / change / remove); without, the picker.
$('photoPick').addEventListener('click', () => {
  if (!photoDraft?.photo) { $('photoInput').click(); return; }
  $('photoAsk').hidden = false;
});
$('photoMenuCancel').addEventListener('click', () => { $('photoAsk').hidden = true; });
$('photoAsk').addEventListener('click', (e) => { if (e.target === $('photoAsk')) $('photoAsk').hidden = true; });
$('photoChange').addEventListener('click', () => { $('photoAsk').hidden = true; $('photoInput').click(); });
$('photoRemove').addEventListener('click', () => { $('photoAsk').hidden = true; photoDraft = null; previewPhoto(null, $('profileName').value); });
$('photoView').addEventListener('click', () => { $('photoAsk').hidden = true; $('photoViewerImg').src = photoDraft?.photoFull || photoDraft?.photo || ''; $('photoViewer').hidden = false; });
$('photoViewer').addEventListener('click', () => { $('photoViewer').hidden = true; });
$('profileName').addEventListener('input', () => { if (!photoDraft) previewPhoto(null, $('profileName').value); });

// Circle crop: the photo in a 280 px stage, dragged and zoomed; the 240 px circle in the
// middle becomes the avatar.
function cropPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    // The dialog opens at once (a big phone photo takes a moment to decode).
    $('cropAsk').hidden = false;
    $('cropCancel').onclick = () => { $('cropAsk').hidden = true; URL.revokeObjectURL(url); resolve(null); };
    $('cropDone').onclick = null;
    img.onload = () => {
      const stage = $('cropStage');
      const canvas = $('cropCanvas');
      const ctx = canvas.getContext('2d');
      const SZ = 280, CIRCLE = 240;
      // Draw at the screen's real pixel density, so the preview is as sharp as the phone.
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = canvas.height = Math.round(SZ * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingQuality = 'high';
      const base = Math.max(CIRCLE / img.width, CIRCLE / img.height); // the photo covers the circle at zoom 1
      let zoom = 1, ox = 0, oy = 0; // offsets of the photo centre from the stage centre (stage px)
      const scale = () => base * zoom;
      const clamp = () => {
        const w = img.width * scale(), h = img.height * scale();
        const mx = Math.max(0, (w - CIRCLE) / 2), my = Math.max(0, (h - CIRCLE) / 2);
        ox = Math.max(-mx, Math.min(mx, ox));
        oy = Math.max(-my, Math.min(my, oy));
      };
      const draw = () => {
        clamp();
        const w = img.width * scale(), h = img.height * scale();
        ctx.clearRect(0, 0, SZ, SZ);
        ctx.drawImage(img, SZ / 2 + ox - w / 2, SZ / 2 + oy - h / 2, w, h);
      };
      const zoomEl = $('cropZoom');
      zoomEl.value = '1';
      zoomEl.oninput = () => { zoom = Number(zoomEl.value); draw(); };
      let drag = null;
      stage.onpointerdown = (ev) => { drag = { x: ev.clientX, y: ev.clientY, ox, oy }; stage.setPointerCapture(ev.pointerId); };
      stage.onpointermove = (ev) => { if (!drag) return; ox = drag.ox + (ev.clientX - drag.x); oy = drag.oy + (ev.clientY - drag.y); draw(); };
      stage.onpointerup = stage.onpointercancel = () => { drag = null; };
      const close = (result) => { $('cropAsk').hidden = true; URL.revokeObjectURL(url); stage.onpointerdown = stage.onpointermove = stage.onpointerup = null; resolve(result); };
      $('cropCancel').onclick = () => close(null);
      $('cropDone').onclick = () => {
        // The circle at two sizes: 320 px for the avatar, 800 px for viewing. Drawn straight
        // from the original photo (never from the preview), so nothing is lost on the way.
        const render = (size, quality) => {
          const out = document.createElement('canvas');
          out.width = out.height = size;
          const o = out.getContext('2d');
          o.imageSmoothingQuality = 'high';
          const k = size / CIRCLE;
          const w = img.width * scale() * k, h = img.height * scale() * k;
          o.fillStyle = '#fff'; o.fillRect(0, 0, size, size); // the corners outside the circle are hidden by the round avatar
          o.beginPath(); o.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); o.clip();
          o.drawImage(img, size / 2 + ox * k - w / 2, size / 2 + oy * k - h / 2, w, h);
          return out.toDataURL('image/jpeg', quality);
        };
        close({ photo: render(320, 0.86), photoFull: render(800, 0.84) });
      };
      draw();
      $('cropAsk').hidden = false;
    };
    img.onerror = () => { $('cropAsk').hidden = true; URL.revokeObjectURL(url); reject(new Error('not an image')); };
    img.src = url;
  });
}
$('profileSave').addEventListener('click', () => {
  const name = $('profileName').value.trim();
  if (!name) { $('profileMsg').textContent = 'Please type your name.'; return; }
  profile = saveProfile({ ...(profile || {}), name, photo: photoDraft?.photo || null, photoFull: photoDraft?.photoFull || null, skipped: false });
  account.profileChanged(); // signed in: the account gets the new name and photo
  refreshRailUser();
  $('profile').hidden = true;
  highlightNav(document.body.dataset.view === 'app' ? state.mode : null);
  toast(`Welcome, ${name.split(' ')[0]}. Your runs will be saved to your journal.`);
});
$('profileSkip').addEventListener('click', () => {
  profile = saveProfile({ name: '', photo: null, skipped: true });
  $('profile').hidden = true;
  highlightNav(null);
});
$('profileBack').addEventListener('click', () => { $('profile').hidden = true; highlightNav(document.body.dataset.view === 'app' ? state.mode : null); });

// ---------- The account: an optional sign-in (js/account.js, server/accounts.js) ----------
// A guest uses the whole app and nothing leaves the phone. Signing in (Apple, Google, or a
// code sent by e-mail: never a password) keeps the profile and the run journal in an
// account as well. Only the ways the server has switched on are offered; with none, there
// is no sign-in anywhere in the app.
// In the Android app the account's requests go through the phone's own network layer, so a
// run shared live keeps reporting with the screen locked (native.js, nativeFetch, says why).
const account = new Account({ device: nativePlatform() === 'android' ? 'Android app' : isNative() ? 'iPhone app' : 'website', ...(nativeFetch() ? { fetch: nativeFetch() } : {}) });
let signWays = { email: false, google: null, apple: null }; // what the server has switched on
// In the iPhone app Sign in with Apple is offered wherever Google is (Apple's rule for
// apps with another company's sign-in), so Google waits for Apple there. On the website
// Apple's sign-in is not built yet.
// The Android app has Google's sheet and no Apple: Apple's rule binds the iPhone app alone
// (native.js, googleClientId, says which client id each of the three uses).
const appleWay = () => nativePlatform() === 'ios' && !!signWays.apple?.app;
const googleWay = () => googleClientId(signWays, { apple: appleWay() });
const anyWay = () => !!(signWays.email || appleWay() || googleWay());
let signEmailAddress = ''; // where the code was sent
let welcomeFirst = false; // the first open of the app (a guest may go on) or from the profile page
// "Sign up" or "Log in": what the runner said they came to do. Both are the same step for the
// server (there is no password to tell them apart), so this decides the words on the page,
// and what is said afterwards when it turns out the other way: an address with no account
// yet, or one that already has an account.
let signMode = 'signup';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function openWelcome({ first = false, mode = 'signup' } = {}) {
  welcomeFirst = first;
  openDrawer(false);
  for (const id of ['terms', 'install', 'settings', 'runs', 'runPage', 'profile']) $(id).hidden = true;
  $('welcome').classList.toggle('first', first); // on a phone the first open wears the cover's picture (the stylesheet)
  $('welcomeBack').hidden = first;
  $('signGuest').hidden = !first;
  $('welcomeSmall').hidden = !first;
  setSignMode(mode);
  $('welcome').hidden = false;
  $('welcome').scrollTop = 0;
  highlightNav('profile');
}
// The words of the page for signing up or for logging in, and back to the first step.
function setSignMode(mode) {
  signMode = mode === 'login' ? 'login' : 'signup';
  const login = signMode === 'login';
  setSegment('signMode', signMode);
  $('welcomeTitle').textContent = welcomeFirst ? 'Welcome to RunTheTown' : login ? 'Log in' : 'Sign up';
  $('welcomeLead').textContent = login ? 'Welcome back. Log in the same way you signed up, and your runs appear on this device.' : 'Create an account to keep your runs safe: they are backed up and follow you to a new phone and to the website.';
  $('signApple').querySelector('span').textContent = login ? 'Sign in with Apple' : 'Sign up with Apple';
  // Google's button says the same on both tabs (Uri, Dec 13, 2026): signing up and logging in
  // are one step with Google, and the old words of the Log in tab were the one place the
  // interface said "sign in". On the website Google draws the button itself, worded the same
  // way (below).
  $('signGoogle').querySelector('span').textContent = 'Continue with Google';
  $('signEmail').querySelector('span').textContent = login ? 'Log in with e-mail' : 'Sign up with e-mail';
  $('signCodeOk').textContent = login ? 'Log in' : 'Sign up';
  showSignStep('ways');
}
$('signMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !$('welcome').classList.contains('busy')) setSignMode(b.dataset.v); });
// One step at a time: the ways in, the e-mail address, the code.
function showSignStep(step) {
  $('signWays').hidden = step !== 'ways';
  $('signEmailForm').hidden = step !== 'email';
  $('signCodeForm').hidden = step !== 'code';
  $('signMsg').textContent = '';
  if (step === 'ways') {
    $('signApple').hidden = !appleWay();
    $('signGoogle').hidden = !(isNative() && googleWay());
    $('signEmail').hidden = !signWays.email;
    showGoogleOnWeb();
  }
  if (step === 'email') setTimeout(() => $('signEmailInput').focus(), 50);
  if (step === 'code') { $('signCodeInput').value = ''; setTimeout(() => $('signCodeInput').focus(), 50); }
}
const signBusy = (on) => { $('welcome').classList.toggle('busy', on); };

// On the website Google draws its own button (its rule for this kind of sign-in), from a
// script that can only come from Google. It is fetched when the sign-in page opens and not
// before; with no connection there is simply no Google button.
let gsiScript = null;
function loadGsi() {
  if (globalThis.google?.accounts?.id) return Promise.resolve(true);
  if (!gsiScript) {
    gsiScript = new Promise((resolve) => {
      const tag = document.createElement('script');
      // Google words its button by this `hl`: the `locale` given to renderButton alone is not
      // honoured (a Hebrew browser drew Hebrew words on the English page).
      tag.src = `https://accounts.google.com/gsi/client?hl=${isHebrew() ? 'he' : 'en'}`;
      tag.async = true;
      tag.onload = () => resolve(!!globalThis.google?.accounts?.id);
      tag.onerror = () => { gsiScript = null; resolve(false); };
      document.head.appendChild(tag);
    });
  }
  return gsiScript;
}
async function showGoogleOnWeb() {
  const slot = $('signGoogleWeb');
  slot.hidden = true;
  const clientId = isNative() ? null : googleWay();
  if (!clientId || !(await loadGsi())) return;
  const g = globalThis.google.accounts.id;
  g.initialize({ client_id: clientId, ux_mode: 'popup', auto_select: false, callback: (answer) => finishSignIn(() => account.withGoogle(answer.credential), 'Google') });
  slot.textContent = '';
  slot.hidden = $('signWays').hidden;
  g.renderButton(slot, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', logo_alignment: 'center', width: Math.max(200, Math.min(400, Math.round($('signWays').getBoundingClientRect().width) || 320)), locale: isHebrew() ? 'he' : 'en' });
}

/**
 * The end of every way in. `attempt()` signs in (and resolves nothing when the runner
 * closed Apple's or Google's sheet). Then the account's profile and runs are fetched; a
 * runner whose account has no name yet is asked for one on the profile page.
 */
async function finishSignIn(attempt, service = '') {
  if ($('welcome').classList.contains('busy')) return;
  $('signMsg').textContent = '';
  signBusy(true);
  try {
    const who = await attempt();
    if (!who) return;
    $('signMsg').textContent = 'Logging you in…';
    await Promise.race([account.sync(), pause(10000)]);
    profile = loadProfile();
    refreshRailUser();
    $('welcome').hidden = true;
    if (!profile?.name) openProfile({ first: true, name: who.givenName });
    else highlightNav(document.body.dataset.view === 'app' ? state.mode : null);
    // What happened, in the runner's terms. Said plainly when it is not what they asked
    // for: they came to log in and had no account, or came to sign up and had one.
    const said = who.isNew ? (signMode === 'login' ? 'There was no account for this address yet, so a new one was created.' : 'Account created. Your runs are backed up to your account.')
      : signMode === 'login' ? 'Logged in. Your runs are backed up to your account.' : 'You already have an account, so you are logged in to it.';
    if (profile?.name || (who.isNew && signMode === 'login') || (!who.isNew && signMode === 'signup')) toast(said);
  } catch (err) {
    $('signMsg').textContent = err?.reason !== undefined ? accountMessage(err) : `Could not log in with ${service}. Please try again.`;
  } finally {
    signBusy(false);
  }
}
$('signApple').addEventListener('click', () => finishSignIn(async () => { const a = await nativeAppleSignIn(); return a ? account.withApple(a.identityToken, a.name) : null; }, 'Apple'));
$('signGoogle').addEventListener('click', () => finishSignIn(async () => { const g = await nativeGoogleSignIn(googleWay()); return g ? account.withGoogle(g.idToken) : null; }, 'Google'));
$('signEmail').addEventListener('click', () => showSignStep('email'));
$('signEmailBack').addEventListener('click', () => showSignStep('ways'));
$('signCodeBack').addEventListener('click', () => showSignStep('email'));
// The address: a code is sent to it, and the page moves on to the code.
async function sendSignCode(email, { again = false } = {}) {
  if ($('welcome').classList.contains('busy')) return;
  $('signMsg').textContent = '';
  signBusy(true);
  try {
    await account.emailStart(email, isHebrew() ? 'he' : 'en');
    signEmailAddress = email;
    showSignStep('code');
    $('signCodeNote').textContent = `We sent a 6-digit code to ${email}. Type it here; it works for 10 minutes.`;
    if (again) toast('A new code is on its way.');
  } catch (err) {
    $('signMsg').textContent = accountMessage(err);
  } finally {
    signBusy(false);
  }
}
$('signEmailForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = $('signEmailInput').value.trim();
  if (!email) { $('signMsg').textContent = 'Please type your e-mail address.'; return; }
  sendSignCode(email);
});
$('signCodeAgain').addEventListener('click', () => sendSignCode(signEmailAddress, { again: true }));
const typedCode = () => $('signCodeInput').value.replace(/\D/g, '');
function submitSignCode() {
  if (typedCode().length !== 6) { $('signMsg').textContent = 'Please type the 6 digits of the code.'; return; }
  finishSignIn(() => account.emailVerify(signEmailAddress, typedCode()));
}
$('signCodeForm').addEventListener('submit', (e) => { e.preventDefault(); submitSignCode(); });
// The sixth digit is the last thing to type: no need to press the button as well.
$('signCodeInput').addEventListener('input', () => { if (typedCode().length === 6) submitSignCode(); });
// A guest goes straight on to the app. The name and the photo are not asked before the runner
// has seen a route: the menu offers them ("Set up your profile"), and the choice is remembered
// like a tap on Skip, so the first-open page does not come back. Not remembered when the
// runner was never asked (the server had not said which ways of signing in are on): the page
// is then offered at the next open.
function goOnAsGuest({ remember = true } = {}) {
  const guest = { name: '', photo: null, skipped: true };
  profile = remember ? saveProfile(guest) : guest;
  refreshRailUser();
}
$('signGuest').addEventListener('click', () => { $('welcome').hidden = true; goOnAsGuest(); highlightNav(null); });
$('welcomeBack').addEventListener('click', () => { $('welcome').hidden = true; openProfile(); });

// The account on the profile page: who is logged in, or the offer to sign up or log in;
// logging out; deleting the account (asked twice, like deleting a run).
function refreshAccountBox({ first = false } = {}) {
  const who = account.who;
  $('accountBox').hidden = first || (!who && !anyWay());
  $('accountState').textContent = who ? (who.email ? `Logged in as ${who.email}` : 'Logged in') : 'Not logged in';
  $('accountNote').textContent = who ? 'Your profile and your runs are saved to your account, and stay on this phone too.' : 'Your runs are only on this phone. Sign up to back them up, see them on your other devices and share a run live, or log in if you already have an account.';
  $('accountWays').hidden = !!who;
  $('accountSignedRow').hidden = !who;
  delete $('accountDelete').dataset.armed;
  $('accountDelete').textContent = 'Delete my account';
}
$('accountSignUp').addEventListener('click', () => { $('profile').hidden = true; openWelcome({ mode: 'signup' }); });
$('accountSignIn').addEventListener('click', () => { $('profile').hidden = true; openWelcome({ mode: 'login' }); });
$('accountSignOut').addEventListener('click', async () => {
  await account.signOut();
  toast('Logged out. Your runs stay on this phone.');
});
$('accountSignOutAll').addEventListener('click', async () => {
  try {
    await account.signOutEverywhere();
    toast('Logged out on every device. Your runs stay on this phone.');
  } catch (err) {
    toast(accountMessage(err), 'error');
  }
});
$('accountDelete').addEventListener('click', async () => {
  const btn = $('accountDelete');
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1';
    btn.textContent = 'Tap again to delete your account';
    $('accountNote').textContent = 'This deletes your account and the runs saved in it from our server. The runs on this phone stay.';
    setTimeout(() => { if (btn.dataset.armed) refreshAccountBox(); }, 8000);
    return;
  }
  try {
    await account.deleteAccount();
    toast('Your account was deleted. The runs on this phone are still here.');
  } catch (err) {
    refreshAccountBox();
    toast(accountMessage(err), 'error');
  }
});
// Signed in or out, or a sync brought a run or a new name from the runner's other phone:
// whatever is on screen is drawn again.
account.onChange = () => {
  profile = loadProfile();
  refreshRailUser();
  refreshAccountBox({ first: !$('profileSkip').hidden });
  if (!$('profile').hidden && !$('profileName').matches(':focus')) { $('profileName').value = profile?.name || $('profileName').value; }
  if (!$('runs').hidden) openRuns();
};

const fmtWhen = (iso) => { const d = new Date(iso); return d.toLocaleDateString(isHebrew() ? 'he-IL' : undefined, { weekday: 'short', day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) + ' · ' + d.toLocaleTimeString(isHebrew() ? 'he-IL' : undefined, { hour: '2-digit', minute: '2-digit' }); };
async function openRuns() {
  openDrawer(false);
  for (const id of ['terms', 'install', 'settings', 'profile', 'runPage']) $(id).hidden = true;
  const list = $('runsList');
  list.innerHTML = '';
  let runs = [];
  try { runs = await journal.list(); } catch { runs = []; }
  $('runsEmpty').hidden = runs.length > 0;
  // How far in all, large; then in how many runs and how long.
  $('runsSummary').innerHTML = runs.length ? `<b>${U.len(runs.reduce((a, r) => a + r.distance, 0))}</b><span>in ${runs.length} run${runs.length > 1 ? 's' : ''} · ${fmtTime(runs.reduce((a, r) => a + r.elapsed, 0))}</span>` : '';
  // The towns run, most runs first: what a travelling runner collects. A run saved before
  // towns were kept, or where the map named none, has none.
  const towns = new Map();
  for (const r of runs) { const t = (isHebrew() && r.cityLocal) || r.city; if (t) towns.set(t, (towns.get(t) || 0) + 1); }
  $('runsTowns').hidden = towns.size === 0;
  $('runsTowns').innerHTML = towns.size ? `<span>${towns.size === 1 ? 'Town run' : `${towns.size} towns run`}</span>` + [...towns].sort((a, b) => b[1] - a[1]).map(([t, k]) => `<b data-no-i18n>${escapeHtml(t)}${k > 1 ? `<i>${k}</i>` : ''}</b>`).join('') : '';
  for (const r of runs) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'run-card';
    card.innerHTML = `<div class="thumb" data-id="${r.id}"></div><div><b>${escapeHtml(nameOf(r))}</b><small>${U.num(r.distance, 2)} ${U.unit} · ${fmtTime(r.elapsed)} · ${r.pace ? U.pace(r.pace) + ' ' + U.paceLabel() : ''}${r.finished ? '' : ' · stopped early'}</small><small class="when">${fmtWhen(r.time)}${r.start?.label ? ' · ' + escapeHtml(r.start.label) : ''}</small></div>`;
    card.addEventListener('click', () => openRun(r.id));
    list.appendChild(card);
    if (r.hasPicture) journal.get(r.id).then((full) => { if (full?.picture) card.querySelector('.thumb').style.backgroundImage = `url(${full.picture})`; }).catch(() => {});
  }
  $('runs').hidden = false;
  $('runs').scrollTop = 0;
  highlightNav('runs');
}
$('runsPlan').addEventListener('click', () => navigate('run'));
let openRunId = null;
async function openRun(id) {
  const r = await journal.get(id).catch(() => null);
  if (!r) return;
  openRunId = id;
  $('runTitle').textContent = nameOf(r);
  const pic = $('runPic');
  $('runPicBtn').hidden = !r.picture;
  if (r.picture) pic.src = r.picture;
  // A run that arrived from the account has no map picture (each phone draws its own), and
  // a run saved with no connection may have none either: it is drawn now, once, and kept.
  if (!r.picture && ((r.track?.length || 0) > 1 || (r.latlngs?.length || 0) > 1)) {
    drawRunPicture(r, { snapshot: glSnapshot }).then(async (picture) => {
      if (!picture) return;
      await journal.save({ ...r, picture });
      if (openRunId === id && !$('runPage').hidden) { pic.src = picture; $('runPicBtn').hidden = false; }
    }).catch(() => {});
  }
  $('runStats').innerHTML = `<div><b>${U.num(r.distance, 2)}</b><span>${U.unit}</span></div><div><b>${fmtTime(r.elapsed)}</b><span>time</span></div><div><b>${r.pace ? U.pace(r.pace) : '–:––'}</b><span>${U.paceLabel()}</span></div>`;
  const facts = [fmtWhen(r.time), r.start?.label ? `From ${r.start.label}` : null, r.dest ? `One way to ${r.dest.label || 'the finish'}` : null, r.planned ? `Planned ${U.len(r.planned)}${r.finished ? ', completed' : ', stopped early'}` : null,
    r.onPlan != null && r.onPlan < 0.9 ? `${Math.round(r.onPlan * 100)}% of the run on the planned line; the picture shows where you actually went` : null, r.place ? `${r.place.kind === 'track' ? 'Laps at' : 'Loop in'} ${r.place.name}` : null, r.rerouted ? 'Rerouted or turned around on the way' : null, r.country ? 'Country run (unpaved lanes and tracks)' : null].filter(Boolean);
  $('runFacts').innerHTML = facts.map((f) => `<li>${escapeHtml(f)}</li>`).join('');
  $('runs').hidden = true;
  $('runPage').hidden = false;
  $('runPage').scrollTop = 0;
}
$('runBack').addEventListener('click', () => { $('runPage').hidden = true; openRuns(); });
// The same route again: the saved start and distance go into the planner (the routes are
// planned afresh, so the map is current; the first option is the closest to the saved one).
$('runAgain').addEventListener('click', async () => {
  const r = await journal.get(openRunId).catch(() => null);
  if (!r?.start) { toast('This run has no start point saved.', 'error'); return; }
  for (const id of ['runPage', 'runs']) $(id).hidden = true;
  setView('app');
  setMode(r.type === 'sightseeing' ? 'tour' : 'run');
  if (state.routes.length) showPrefs();
  setStart(r.start.lat, r.start.lon, r.start.label || 'Saved start');
  const km = Math.max(MIN_KM, Math.min(MAX_DISTANCE_KM, (r.planned || r.distance) / 1000));
  setDistanceKm(km);
  highlightNav(state.mode);
  if (r.type === 'laps' && r.place) { setRunStyle('laps'); toast(`Pick ${r.place.name} in the list to plan the laps again.`); return; }
  // A one-way run: its finish comes back too, and the way there is planned afresh.
  if (r.type === 'oneway' && r.dest) {
    setRunStyle('oneway');
    setDest(r.dest.lat, r.dest.lon, r.dest.label || 'Saved finish');
    $('goBtn').click();
    return;
  }
  setRunStyle('streets');
  $('goBtn').click();
});
$('runShare').addEventListener('click', async () => { const r = await journal.get(openRunId).catch(() => null); if (r) shareRun(r); });
$('runGpx').addEventListener('click', async () => { const r = await journal.get(openRunId).catch(() => null); if (r) exportGpx(r); });
$('runsBack').addEventListener('click', () => { $('runs').hidden = true; highlightNav(document.body.dataset.view === 'app' ? state.mode : null); });
$('runDelete').addEventListener('click', async () => {
  if (!openRunId) return;
  if (!$('runDelete').dataset.armed) { $('runDelete').dataset.armed = '1'; $('runDelete').textContent = 'Tap again to delete'; setTimeout(() => { delete $('runDelete').dataset.armed; $('runDelete').textContent = 'Delete this run'; }, 3000); return; }
  await journal.remove(openRunId).catch(() => {});
  account.runDeleted(openRunId); // signed in: the account forgets it too, and so does the runner's other phone
  delete $('runDelete').dataset.armed; $('runDelete').textContent = 'Delete this run';
  refreshRailUser();
  $('runPage').hidden = true;
  openRuns();
});
// Tapping the picture opens the route on a map of its own: look, zoom, pan; nothing is planned
// or started from here, and the main map is left alone.
let runMap = null, runMapLayer = null;
$('runPicBtn').addEventListener('click', async () => {
  const r = await journal.get(openRunId).catch(() => null);
  const pts = r && (r.track?.length > 1 ? r.track : r.latlngs);
  if (!pts || pts.length < 2) return;
  $('runMapTitle').textContent = nameOf(r);
  $('runMapFoot').textContent = `${U.num(r.distance, 2)} ${U.unit} · ${fmtTime(r.elapsed)} · ${fmtWhen(r.time)}${r.track?.length > 1 ? ' · orange: where you ran' : ' · grey: the planned route (no GPS track)'}`;
  $('runMapPage').hidden = false;
  if (!runMap) {
    runMap = glCreateMap('runMap', { zoomControl: true, attributionControl: true });
    runMapLayer = glLayerGroup().addTo(runMap);
  }
  runMapLayer.clearLayers();
  if (r.track?.length > 1) glPolyline(r.track, { color: RUN_CASING, weight: 9, opacity: 0.9 }).addTo(runMapLayer);
  glPolyline(pts, { color: r.track?.length > 1 ? SIGNAL : DONE_GREY, weight: 5 }).addTo(runMapLayer);
  glCircleMarker(pts[0], { radius: 7, color: '#fff', weight: 3, fillColor: SIGNAL, fillOpacity: 1 }).addTo(runMapLayer);
  glCircleMarker(pts[pts.length - 1], { radius: 7, color: '#fff', weight: 3, fillColor: MAP_INK, fillOpacity: 1 }).addTo(runMapLayer);
  runMap.invalidateSize();
  runMap.fitBounds(glBounds(pts), { padding: [30, 30] });
  setTimeout(() => { runMap.invalidateSize(); runMap.fitBounds(glBounds(pts), { padding: [30, 30] }); }, 150);
});
$('runMapBack').addEventListener('click', () => { $('runMapPage').hidden = true; });
$('runsExport').addEventListener('click', async () => {
  try {
    const json = await journal.exportJson();
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `runthetown-journal-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  } catch {
    toast('Could not export the journal.', 'error');
  }
});
refreshRailUser();
// First open of the app, once: the sign-in page when the server offers a way to sign in
// (with "Continue as a guest"); with no way on offer, or no answer yet, the runner is a guest
// for this visit and goes straight on (the next open asks again). The server is given a moment
// to say; a slow or absent answer never holds the runner up.
// A link to a run shared live opens that run and nothing else: whoever follows a runner is
// not asked to sign up first.
const sharedId = shareIdIn(location.search);
const linkQuery = new URLSearchParams(location.search);
const forHotels = !sharedId && linkQuery.has('hotels'); // the page a hotel asks for its card on
const hotelGuest = !sharedId && !forHotels && /^[A-Za-z0-9]{6,20}$/.test(linkQuery.get('hotel') || '') ? linkQuery.get('hotel') : ''; // a guest who scanned a hotel's code
if (sharedId) watchSharedRun(sharedId); else if (forHotels) openHotels(linkQuery.get('hotels') || ''); else if (hotelGuest) openHotelGuest(hotelGuest); else openFromLink();
const waysAsked = account.ways().then((ways) => { signWays = ways; });
Promise.all([Promise.race([waysAsked, pause(1500)]), pause(400)]).then(() => {
  if (!profile && !account.signedIn && !watching && !forHotels && !hotelGuest) { if (anyWay()) openWelcome({ first: true }); else goOnAsGuest({ remember: false }); }
});
// A late answer still counts for the profile page's offer to sign in.
waysAsked.then(() => refreshAccountBox({ first: !$('profile').hidden && !$('profileSkip').hidden }));
// Signed in: the phone and the account are brought level when the app opens, when it comes
// back to the front after a while, and when the connection returns.
if (account.signedIn) setTimeout(() => account.sync(), 3000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && account.signedIn && Date.now() - account.state().last > 10 * 60000) account.sync(); });
window.addEventListener('online', () => account.sync());

// Expose for testing/debugging.
applyUnits();
// The page in the chosen language, and every text written from now on.
applyLanguage();
watchLanguage();
syncLayers(); // whatever opened first (the welcome page, the profile, the cover) is the only layer in reach
window.__rtt = { setDistanceKm, goBack, barIconsDark, tr, setLanguage, applyLanguage, state, engine, map, setStart, setDest, nav, voice, navigate, settings, journal, account, snapshot: glSnapshot, drawRunPicture, homeRoute, runMapPadding, cityCount };

// Arriving somewhere new: try to find the runner right away.
if (!state.linkStart && !watching && !forHotels && !hotelGuest) locate({ quiet: true }); // whoever follows a shared run is not asked where they are
