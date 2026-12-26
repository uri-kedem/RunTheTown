// The native shell (Capacitor: the iPhone app, and since Dec 2026 the Android app). The same web app runs inside the app; these
// adapters replace the browser pieces that a web page cannot do well on a phone:
//   - NativeVoice: the system speech engine with every installed voice (Zoe, Tom, Siri),
//     speaking on while the screen is locked (UIBackgroundModes audio);
//   - NativeGps: a background location watcher, so fixes keep coming with the screen off
//     or the app behind another (UIBackgroundModes location);
//   - NativeScreenLock: keep-awake while the run screen is on;
//   - nativeLocateOnce: where the runner is, asked of the phone itself and not of the web view.
// Plugins are reached through the bridge (Capacitor.registerPlugin), so the bundle needs
// no npm imports; the native side is added by `npx cap sync ios`.

import { SPEECH_LOCALE, SPEECH_OTHERS } from './navigation.js';

// window.Capacitor is the native bridge; registerPlugin comes from @capacitor/core, which
// index.html loads as js/vendor/capacitor.js (it sets window.capacitorExports).
const cap = () => globalThis.Capacitor;
export const isNative = () => !!cap()?.isNativePlatform?.();
/** Which app this is: 'ios', 'android', or '' on the website. */
export const nativePlatform = () => (isNative() ? String(cap()?.getPlatform?.() || '') : '');
const registerPlugin = (name) => (globalThis.capacitorExports?.registerPlugin || cap()?.registerPlugin)?.(name) || null;
// A plugin, or null when this app has none of that name. registerPlugin hands back an object
// for ANY name, and a call on a plugin that is not there only fails later, quietly. In the
// Android app that made the chime vanish (it was "played" by the iPhone's Chime plugin, which
// Android has not got, so the web chime was skipped). So on Android the shell is asked first
// whether the plugin exists. The iPhone app is left exactly as it was: its own plugins are
// registered by hand (RTTViewController) and are not all in the list that question reads.
const plugin = (name) => {
  if (!isNative()) return null;
  if (nativePlatform() === 'android' && cap()?.isPluginAvailable && !cap().isPluginAvailable(name)) return null;
  try { return registerPlugin(name); } catch { return null; }
};

const NATIVE_HEBREW = /[֐-׿]/;

// The English name of one of Apple's voices, from its id ("com.apple.voice.compact.en-US.Samantha").
// iOS names its voices in the language it runs the app in, Hebrew on an iPhone in Hebrew, while the
// app knows and ranks them by their English names. A few of the playful ones are called otherwise
// than their id says. A runner's own recorded voice has no name in its id: there is nothing to find.
const RENAMED_VOICES = { Deranged: 'Wobble', Hysterical: 'Jester', Princess: 'Superstar' };
function appleVoiceName(id) {
  const name = /^com\.apple\.(?:voice|eloquence|ttsbundle|speech\.synthesis\.voice)\.(?:.*\.)?(?:siri_)?([A-Za-z]+)/.exec(id || '')?.[1];
  return name ? RENAMED_VOICES[name] || name.replace(/([a-z])([A-Z])/g, '$1 $2') : '';
}

/** Same surface as navigation.js Voice, on the phone's own speech engine. */
export class NativeVoice {
  constructor() {
    this.tts = plugin('TextToSpeech');
    this.muted = false;
    this.queue = [];
    this.speaking = false;
    this.voices = { en: null, he: null };
    this.list = []; // { voiceURI, name, lang, localService }
    this.log = [];
    this.onSay = null;
    this.preferred = null;
    this.gen = 0;
    // The settings page reads voices through this shim (the web Voice exposes speechSynthesis).
    this.synth = { getVoices: () => this.list, addEventListener: () => {}, cancel: () => this.cancelSpeech() };
    this.ready = this.loadVoices();
  }
  get available() { return !!this.tts; }
  async loadVoices() {
    try {
      const { voices } = await this.tts.getSupportedVoices();
      this.list = (voices || []).map((v, i) => ({ voiceURI: v.voiceURI || `native-${i}`, name: (NATIVE_HEBREW.test(v.name) && appleVoiceName(v.voiceURI)) || v.name || v.voiceURI || `Voice ${i}`, lang: v.lang || '', localService: v.localService !== false, index: i }));
    } catch {
      this.list = [];
    }
    this.pick();
  }
  pick() {
    const vs = this.list;
    const chosen = this.preferred && vs.find((v) => v.voiceURI === this.preferred);
    const ranked = chosen ? null : this.options(1)[0];
    const by = (re) => vs.find((v) => re.test(v.lang));
    this.voices.en = chosen || (ranked && vs.find((v) => v.voiceURI === ranked.uri)) || by(/^en[-_](US|GB)/i) || by(/^en/i) || null;
    this.voices.he = by(/^(he|iw)/i) || null;
    for (const l of SPEECH_OTHERS) this.voices[l] = by(new RegExp(`^${l}([-_]|$)`, 'i')) || null;
  }
  setVoice(uri) { this.preferred = uri || null; this.pick(); }
  options(max = 5) {
    const ACCENT = { US: 'American', GB: 'British', AU: 'Australian', IE: 'Irish', ZA: 'South African', IN: 'Indian', CA: 'Canadian', NZ: 'New Zealand' };
    const FAVOURITES = ['zoe', 'tom', 'siri', 'samantha', 'daniel', 'karen', 'aaron', 'moira', 'arthur', 'tessa', 'rishi', 'nicky', 'ava', 'evan', 'allison', 'susan', 'joelle'];
    const en = this.list.filter((v) => /^en[-_]/i.test(v.lang));
    // Android's voices have no names of their own: each is "English" and a country, several
    // to a country (the engine's own choice for it, "en-US-language"; others on the phone,
    // "-local"; others that need the network, "-network"). So there the list is one voice a
    // country, the engine's own choice first, and the countries in an order a traveller
    // expects: the phone's own English first, then American, British and the rest.
    if (nativePlatform() === 'android') {
      const region = (v) => (v.lang.split(/[-_]/)[1] || '').toUpperCase();
      const worth = (v) => (/-language$/i.test(v.voiceURI) ? 3 : v.localService ? 2 : 1);
      const best = new Map();
      for (const v of en) if (!best.has(region(v)) || worth(v) > worth(best.get(region(v)))) best.set(region(v), v);
      const mine = /^en[-_]/i.test(globalThis.navigator?.language || '') ? (globalThis.navigator.language.split(/[-_]/)[1] || '').toUpperCase() : '';
      const ORDER = [mine, 'US', 'GB', 'AU', 'CA', 'IE', 'NZ', 'ZA', 'IN'].filter(Boolean);
      const place = (v) => { const i = ORDER.indexOf(region(v)); return i < 0 ? 100 : i; };
      const chosen = this.voices.en?.voiceURI;
      return [...best.values()].sort((a, b) => place(a) - place(b)).slice(0, max).map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, accent: ACCENT[region(v)] || v.lang, current: v.voiceURI === chosen }));
    }
    const grade = (v) => (/premium/i.test(v.voiceURI + v.name) ? 3 : /enhanced/i.test(v.voiceURI + v.name) ? 2 : 1);
    const byName = new Map();
    for (const v of en) {
      const key = v.name.replace(/\s*\((enhanced|premium|compact)\)/i, '').trim().toLowerCase();
      if (!byName.has(key) || grade(v) > grade(byName.get(key))) byName.set(key, v);
    }
    const rank = (v) => { const key = v.name.replace(/\s*\((enhanced|premium|compact)\)/i, '').trim().toLowerCase(); const i = FAVOURITES.findIndex((f) => key.startsWith(f)); return i < 0 ? 100 : i; };
    const current = this.voices.en?.voiceURI;
    return [...byName.values()].sort((a, b) => rank(a) - rank(b)).slice(0, max).map((v) => ({
      uri: v.voiceURI,
      name: v.name.replace(/\s*\((enhanced|premium|compact)\)/i, ''),
      lang: v.lang,
      accent: ACCENT[(v.lang.split(/[-_]/)[1] || '').toUpperCase()] || v.lang,
      current: v.voiceURI === current,
    }));
  }
  unlock() {}
  say(parts, { priority = 1 } = {}) {
    const text = parts.map((p) => p.text).join('');
    this.log.push(text);
    this.onSay?.(text);
    if (this.muted || !this.tts) return;
    if (priority >= 2) {
      this.queue = this.queue.filter((q) => q.priority >= 2);
      if (priority >= 3) this.cancelSpeech();
    }
    this.queue.push({ parts, priority });
    if (this.queue.length > 4) this.queue.splice(0, this.queue.length - 4);
    if (!this.speaking) this.next();
  }
  cancelSpeech() {
    this.gen++;
    this.queue = [];
    this.speaking = false;
    this.tts?.stop().catch(() => {});
  }
  async next() {
    const item = this.queue.shift();
    if (!item) { this.speaking = false; return; }
    this.speaking = true;
    const gen = ++this.gen;
    const runs = [];
    for (const p of item.parts) {
      const other = p.lang && p.lang !== 'en' ? p.lang : NATIVE_HEBREW.test(p.text) ? 'he' : '';
      if (other && !this.voices[other]) continue; // no voice for it on this phone
      const lang = other || 'en';
      const last = runs[runs.length - 1];
      if (last && last.lang === lang) last.text += p.text;
      else runs.push({ lang, text: p.text });
    }
    for (const r of runs) {
      if (gen !== this.gen) return;
      const v = this.voices[r.lang];
      try {
        await this.tts.speak({ text: r.text, lang: v?.lang || SPEECH_LOCALE[r.lang] || 'en-US', rate: 1.0, pitch: 1.0, volume: 1.0, voice: v?.index, category: 'playback' });
      } catch {
        /* a voice that cannot speak this text: skip it */
      }
    }
    if (gen === this.gen) this.next();
  }
  preview(uri, text = 'In 200 meters, turn left onto Rothschild Boulevard. Then keep going along the promenade.') {
    const v = this.list.find((x) => x.voiceURI === uri);
    this.cancelSpeech();
    this.tts?.speak({ text, lang: v?.lang || 'en-US', rate: 1.0, pitch: 1.0, volume: 1.0, voice: v?.index, category: 'playback' }).catch(() => {});
  }
  setMuted(m) { this.muted = m; if (m) this.cancelSpeech(); }
  stop() { this.setMuted(true); this.muted = false; }
}

/** GPS that keeps running with the screen locked (background location). */
export class NativeGps {
  // `title` and `message`: the notice Android shows for as long as the run goes on (the
  // iPhone shows none). They come from the caller, in the runner's language.
  constructor({ title = 'Run in progress', message = 'Directions keep coming with the screen locked. Tap to open your run.' } = {}) {
    this.geo = plugin('BackgroundGeolocation'); this.id = null; this.title = title; this.message = message;
  }
  async start(onFix, onError) {
    if (!this.geo) { onError?.(new Error('No location plugin')); return; }
    try {
      this.id = await this.geo.addWatcher(
        { backgroundMessage: this.message, backgroundTitle: this.title, requestPermissions: true, stale: false, distanceFilter: 3 },
        (loc, err) => {
          if (err) { onError?.(err.code === 'NOT_AUTHORIZED' ? { code: 1, message: err.message } : err); return; }
          if (loc) onFix({ lat: loc.latitude, lon: loc.longitude, accuracy: loc.accuracy, heading: loc.bearing ?? null, speed: loc.speed ?? null });
        }
      );
    } catch (e) {
      onError?.(e);
    }
  }
  /**
   * Android: puts the run notice up again. For a runner who allowed notices only after the run
   * had begun: Android never shows a notice that was posted before it was allowed, and a second
   * watcher, added and taken away at once, makes the plugin post it afresh. The run's own
   * watcher is not touched.
   */
  async notice() {
    if (!this.geo || this.id == null) return;
    try {
      const again = await this.geo.addWatcher({ backgroundMessage: this.message, backgroundTitle: this.title, requestPermissions: false, stale: false, distanceFilter: 3 }, () => {});
      await this.geo.removeWatcher({ id: again });
    } catch { /* the run goes on without its notice */ }
  }
  stop() {
    if (this.id != null) this.geo?.removeWatcher({ id: this.id }).catch(() => {});
    this.id = null;
  }
}

/**
 * The runner's position, once, through the phone's own location service. Asked the web
 * way (navigator.geolocation), the question iOS puts to the runner comes from the web view
 * and names the page's address: "localhost would like to use your current location". Asked
 * here it is the app's own: "Allow RunTheTown to use your location?", with our reason, and
 * it is the one question the run itself needs later. Resolves to { lat, lon, accuracy };
 * rejects when location is refused or switched off, or no position comes in `timeoutMs`
 * (generous: the first time, the runner is reading that question while the clock runs).
 */
export function nativeLocateOnce({ timeoutMs = 45000 } = {}) {
  const geo = plugin('BackgroundGeolocation');
  if (!geo) return Promise.reject(new Error('No location plugin'));
  return new Promise((resolve, reject) => {
    let id = null;
    let done = false;
    const finish = (settle, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (id != null) geo.removeWatcher({ id }).catch(() => {});
      settle(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('No position in time')), timeoutMs);
    // No background message: a watcher for while the app is open, which asks for location
    // "while using the app". A recent position the phone already has will do for a start point.
    Promise.resolve(geo.addWatcher({ requestPermissions: true, stale: true }, (loc, err) => {
      if (err) return finish(reject, err);
      if (loc) finish(resolve, { lat: loc.latitude, lon: loc.longitude, accuracy: loc.accuracy });
    })).then((watcher) => {
      id = watcher;
      if (done) geo.removeWatcher({ id }).catch(() => {}); // the answer came before the watcher's own id
    }, (err) => finish(reject, err));
  });
}

/** Keeps the screen on while the run screen is up (the guide itself goes on with the screen off). */
export class NativeScreenLock {
  constructor() { this.ka = plugin('KeepAwake'); this.wanted = false; }
  get supported() { return !!this.ka; }
  async acquire() {
    this.wanted = true;
    try { await this.ka?.keepAwake(); return true; } catch { return false; }
  }
  release() {
    this.wanted = false;
    this.ka?.allowSleep().catch(() => {});
  }
}

/** Share a JPEG data URL through the phone's share sheet (web share needs no file on disk; native does). */
export async function nativeShare({ dataUrl, fileName, text }) {
  const fs = plugin('Filesystem');
  const share = plugin('Share');
  if (!fs || !share) return false;
  const base64 = dataUrl.split(',')[1];
  const { uri } = await fs.writeFile({ path: fileName, data: base64, directory: 'CACHE' });
  await share.share({ text, files: [uri] });
  return true;
}

/** The phone's share sheet with a line of text and a link (a run shared live). False when it could not open. */
export async function nativeShareLink({ text, url }) {
  const share = plugin('Share');
  if (!share) return false;
  await share.share({ text, url });
  return true;
}

// ---- RunTheTown's own iOS plugins (ios/App/App/Plugins, registered in RTTViewController) ----

/** Is the phone's own health store there? (Apple Health; on Android, Health Connect, which is part of Android 14 and later.) */
export async function nativeHealthAvailable() {
  const health = plugin('Health');
  if (!health) return false;
  try { return !!(await health.available())?.available; } catch { return false; }
}
/** Android: has the runner allowed Health Connect (an exercise and its distance)? Asks nothing. */
export async function nativeHealthGranted() {
  const health = nativePlatform() === 'android' ? plugin('Health') : null;
  if (!health) return false;
  try { return !!(await health.status())?.granted; } catch { return false; }
}
/** Asks the runner's leave to write runs to the health store. Resolves true when it is given. */
export async function nativeHealthAsk() {
  const health = plugin('Health');
  if (!health) return false;
  try { return !!(await health.requestAuthorization())?.granted; } catch { return false; }
}
/**
 * Android: opens Health Connect and resolves, when the runner is back in the app, with whether
 * RunTheTown was allowed there. For a runner who refused before: Android then shows Health
 * Connect's question no more, and Health Connect itself is the only place left to allow it.
 */
export async function nativeHealthSettings() {
  const health = nativePlatform() === 'android' ? plugin('Health') : null;
  if (!health) return false;
  try { return !!(await health.openSettings())?.granted; } catch { return false; }
}
/** Apple Health, or Health Connect on Android: a saved run becomes a running workout there. Resolves false when not possible; `refused()` is called when the runner did not allow it (Android). */
export async function nativeHealthSave(run, { refused } = {}) {
  const health = plugin('Health');
  if (!health) return false;
  try {
    const route = (run.track?.length > 1 ? run.track : []).map((p) => [p[0], p[1], p[2] ?? 0]);
    const r = await health.saveRun({ start: run.time, end: run.endedAt || null, distance: run.distance, elapsed: run.elapsed, route, name: run.name });
    // Android: the runner did not allow it (at the question the first kept run brings up, or
    // earlier). The caller is told, so that the switch in Settings can say what is true.
    if (r?.refused && refused) refused();
    return !!r?.saved;
  } catch {
    return false;
  }
}

/** The chime through the phone's own audio (plays with the screen locked). False when not native. */
// The tick under the finger as a row of the wheel passes its band (the planner's distance and
// time): the phone's own "selection" tick, through Capacitor's Haptics piece. Felt, never
// heard; the website has none. A turn is opened at its first tick and closed a moment after
// its last, which is how the iPhone wants a run of ticks told.
let tickClose = null;
export function nativeTick() {
  const haptics = plugin('Haptics');
  if (!haptics) return false;
  if (!tickClose) haptics.selectionStart().catch(() => {});
  haptics.selectionChanged().catch(() => {});
  clearTimeout(tickClose);
  tickClose = setTimeout(() => { tickClose = null; haptics.selectionEnd().catch(() => {}); }, 600);
  return true;
}

export function nativeChime(name) {
  const c = plugin('Chime');
  if (!c) return false;
  c.play({ name }).catch(() => {});
  return true;
}

/** The run on the Lock Screen: start at Start, update about once a second, end at End run. */
export class NativeLiveActivity {
  constructor() { this.la = plugin('LiveActivity'); this.on = false; this.lastAt = 0; }
  get available() { return !!this.la; }
  async start(routeName, state) {
    if (!this.la) return false;
    try { const r = await this.la.start({ routeName, ...state }); this.on = !!r?.supported; } catch { this.on = false; }
    return this.on;
  }
  update(state, { minIntervalMs = 1000 } = {}) {
    if (!this.on) return;
    const now = Date.now();
    if (now - this.lastAt < minIntervalMs) return;
    this.lastAt = now;
    this.la.update(state).catch(() => {});
  }
  end(state) {
    if (!this.on) return;
    this.on = false;
    this.la.end(state).catch(() => {});
  }
}

/**
 * The run on a paired Apple Watch: the same figures as the Lock Screen card, plus the name
 * of a tap ('pre', 'left', 'right', 'turn', 'offroute', 'done') when there is one to feel.
 * Plain updates go out every two seconds at most; an update with a tap goes at once.
 */
export class NativeWatch {
  constructor() { this.w = plugin('Watch'); this.on = false; this.lastAt = 0; }
  get available() { return !!this.w; }
  async start(routeName, state) {
    if (!this.w) return false;
    try { const r = await this.w.start({ routeName, ...state }); this.on = !!r?.started; } catch { this.on = false; }
    return this.on;
  }
  update(state, haptic = null, { minIntervalMs = 2000 } = {}) {
    if (!this.on) return;
    const now = Date.now();
    if (!haptic && now - this.lastAt < minIntervalMs) return;
    this.lastAt = now;
    this.w.update(haptic ? { ...state, haptic } : state).catch(() => {});
  }
  end(state) {
    if (!this.on) return;
    this.on = false;
    this.w.end(state).catch(() => {});
  }
}

/**
 * Signing in with Apple or Google in the apps, through each app's own plugin (SignIn): the
 * phone shows the system's sheet and hands back the signed note our server checks.
 * `nativeAppleSignIn()` (the iPhone) resolves {identityToken, name};
 * `nativeGoogleSignIn(clientId)` resolves {idToken}. Both resolve null when the runner
 * closes the sheet, and throw when the sign-in fails.
 */
async function nativeSignIn(method, options) {
  const p = plugin('SignIn');
  if (!p) throw new Error('not available');
  try {
    return await p[method](options || {});
  } catch (err) {
    if (err?.code === 'cancelled' || err?.message === 'cancelled') return null;
    throw err;
  }
}
export const nativeAppleSignIn = () => nativeSignIn('apple');
export const nativeGoogleSignIn = (clientId) => nativeSignIn('google', { clientId });

// ---- The Android app's own plugin (native/android/ShellPlugin.java, registered in MainActivity) ----
// What only Android needs: its Back button, the room its system bars take (Android 16 draws
// the app under them and the web view does not report the bar at the foot), the colour of
// the status bar's icons, and the permission to show the "Run in progress" notice.

/**
 * Android's Back (the button, or the swipe from the edge): `handler()` is called for each.
 * Once something listens, the shell does nothing by itself, so a run is never left by it.
 * Returns false where there is no such button (the iPhone, the website).
 */
export function onNativeBack(handler) {
  if (nativePlatform() !== 'android') return false;
  const app = plugin('App');
  if (!app) return false;
  app.addListener('backButton', () => { try { handler(); } catch { /* a failed Back does nothing */ } });
  return true;
}
/** Android: the app steps aside to the home screen, as Back does at an app's first screen. */
export function nativeMinimize() { plugin('App')?.minimizeApp?.().catch(() => {}); }

/**
 * Android: keeps `onInsets({ top, bottom, keyboard })` told of the room the system bars take,
 * in CSS pixels, now and whenever it changes (a turned phone, another way of navigating, the
 * keyboard coming up: `keyboard` is then true and `bottom` 0, the page ending above it).
 */
export function watchNativeInsets(onInsets) {
  const shell = nativePlatform() === 'android' ? plugin('Shell') : null;
  if (!shell) return false;
  shell.insets().then(onInsets).catch(() => {});
  shell.addListener('insets', onInsets);
  return true;
}
/**
 * Android: `handler()` is called when the app is opened from Health Connect's own screen, by
 * its link to why the app asks for health data (the page then shows its Terms & policy).
 */
export function onNativeRationale(handler) {
  const shell = nativePlatform() === 'android' ? plugin('Shell') : null;
  if (!shell) return false;
  shell.addListener('rationale', () => { try { handler(); } catch { /* the app is open all the same */ } });
  return true;
}
/** Android: dark icons in the status bar (over a bright screen) or white ones (over a dark one). */
export function nativeBarIcons(dark, color, foot) {
  if (nativePlatform() !== 'android') return;
  // `color`: the page's own ground, for an Android older than 15, whose system bars are strips
  // of their own beside the page (from Android 15 the page lies under them and it is unused).
  // `foot` ({ dark, color }): the same for the gesture bar at the foot of the screen, where it
  // stands on another ground than the top (a white sheet under the night map).
  const say = color ? { dark: !!dark, color } : { dark: !!dark };
  if (foot) { say.footDark = !!foot.dark; if (foot.color) say.footColor = foot.color; }
  plugin('Shell')?.bars(say).catch(() => {});
}
/**
 * Android 13 and later: asks, once, to be allowed the notice that a run is in progress.
 * Without it the run still goes on in the pocket; the runner just sees no notice. Resolves
 * true when notices are allowed (or the phone needs no asking).
 */
export async function nativeAskNotifications() {
  const shell = nativePlatform() === 'android' ? plugin('Shell') : null;
  if (!shell) return true;
  try { return !!(await shell.askNotifications())?.granted; } catch { return false; }
}

/**
 * Android: one request through the phone's own network layer, with the shape of `fetch`'s
 * answer ({ ok, status, json(), text() }). Why: after about five minutes with the screen
 * locked, Android stops the web view's own requests and timers (seen Dec 12, 2026: a fetch
 * waited eight minutes and was answered at unlock, the same request sent this way took
 * 0.8 s). A run shared live reports all through a locked run, so its reports go this way.
 * Null where it is not needed or not there (the iPhone, the website): the caller then uses fetch.
 */
export function nativeFetch() {
  const http = nativePlatform() === 'android' ? plugin('CapacitorHttp') : null;
  if (!http) return null;
  return async (url, init = {}) => {
    const headers = { ...(init.headers || {}) };
    let data = init.body;
    if (typeof data === 'string' && /json/i.test(headers['Content-Type'] || headers['content-type'] || '')) { try { data = JSON.parse(data); } catch { /* sent as it is */ } }
    const r = await http.request({ url: String(url), method: init.method || 'GET', headers, data, responseType: 'text', connectTimeout: 20000, readTimeout: 25000 });
    const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '');
    return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => text, json: async () => JSON.parse(text) };
  };
}

/** Has this app a sign-in plugin of its own? (The iPhone's is registered by hand; Android is asked.) */
export const nativeSignInReady = () => !!plugin('SignIn');
/**
 * The Google client id a sign-in here is made with, or null where Google is not offered.
 * `ways` is what the server has switched on ({ google: { web, ios } | null, ... }).
 *   - the website: its own client id;
 *   - the iPhone app: its iOS client id, and only when Apple's sign-in is offered beside it
 *     (`apple`: Apple's rule for apps with another company's sign-in);
 *   - the Android app: the WEBSITE's id. Android asks Google for a note written for the
 *     server, and the server takes one written for the website's id; what lets the app ask
 *     is an Android client in Google's console, with no id of its own in the code.
 */
export function googleClientId(ways, { platform = nativePlatform(), native = isNative(), apple = false, ready = nativeSignInReady() } = {}) {
  const g = ways?.google;
  if (!g) return null;
  if (platform === 'ios') return (apple && g.ios) || null;
  if (platform === 'android') return (ready && g.web) || null;
  return native ? null : g.web || null;
}
