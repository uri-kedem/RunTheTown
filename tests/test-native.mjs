// The native adapters (js/native.js), driven in Node with a stand-in for Capacitor's bridge:
// what the website, the iPhone app and the Android app each get. The Android cases are the
// faults found in the emulator on Dec 12, 2026 (no chime, Apple's rows, Australia's voice).
let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };

// A bridge like Capacitor's: registerPlugin hands back an object for ANY name (a call on a
// plugin that is not there fails only when made), isPluginAvailable tells the truth.
function bridge(platform, plugins) {
  const calls = [];
  const proxy = (name) => new Proxy({}, {
    get: (_, method) => (...args) => {
      calls.push(`${name}.${String(method)}`);
      const real = plugins[name]?.[method];
      return real ? Promise.resolve(real(...args)) : Promise.reject(new Error(`"${name}" plugin is not implemented on ${platform}`));
    },
  });
  globalThis.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform, isPluginAvailable: (name) => name in plugins, registerPlugin: proxy };
  globalThis.capacitorExports = undefined;
  return calls;
}
const native = await import('../js/native.js');
const { isNative, nativePlatform, nativeChime, NativeVoice, NativeGps, nativeFetch, onNativeBack, watchNativeInsets, nativeAskNotifications, nativeHealthSave, NativeLiveActivity, NativeWatch, nativeGoogleSignIn, nativeSignInReady, googleClientId, nativeHealthAvailable, nativeHealthAsk, nativeHealthSettings, nativeHealthGranted, onNativeRationale } = native;
// What the server has switched on, as /account/ways answers.
const WAYS = { email: true, google: { web: 'web-id.apps.googleusercontent.com', ios: 'ios-id.apps.googleusercontent.com' }, apple: { app: true, web: null } };
const settle = () => new Promise((r) => setTimeout(r, 5));

// The website.
{
  globalThis.Capacitor = undefined;
  check(!isNative() && nativePlatform() === '' && nativeChime('offroute') === false, 'the website is no app: the page plays its own chime');
  check(nativeFetch() === null && onNativeBack(() => {}) === false && watchNativeInsets(() => {}) === false && (await nativeAskNotifications()) === true, 'and it has no Back button, no system bars to make room for, nothing to ask about notices');
  check(googleClientId(WAYS) === WAYS.google.web && googleClientId({ ...WAYS, google: null }) === null && googleClientId(null) === null, 'the website signs in to Google with its own client id, when the server has Google switched on');
  check((await nativeHealthAvailable()) === false && (await nativeHealthAsk()) === false && (await nativeHealthSave({ time: 1, distance: 1000, elapsed: 300 })) === false && (await nativeHealthSettings()) === false && (await nativeHealthGranted()) === false && onNativeRationale(() => {}) === false, 'the website has no health store to write a run to');
}

// The iPhone app: as it was.
{
  const calls = bridge('ios', { TextToSpeech: { getSupportedVoices: () => ({ voices: [] }) } }); // its own plugins are registered by hand and are not in the list
  check(nativePlatform() === 'ios' && nativeChime('offroute') === true && calls.includes('Chime.play'), 'the iPhone app plays the chime through its own plugin, asked for or not in the list');
  check(new NativeLiveActivity().available && new NativeWatch().available, 'and keeps its Lock Screen card and its Watch link');
  check(nativeFetch() === null && onNativeBack(() => {}) === false && (await nativeAskNotifications()) === true, 'it sends requests the web way and has no Back button');
  check(googleClientId(WAYS, { apple: true }) === WAYS.google.ios && googleClientId(WAYS, { apple: false }) === null && googleClientId({ ...WAYS, google: { web: 'w', ios: null } }, { apple: true }) === null, 'the iPhone app offers Google with its iOS client id, and only beside Apple\'s sign-in (Apple\'s rule)');
}

// The Android app without a chime plugin: the fault of Dec 12.
{
  const calls = bridge('android', { TextToSpeech: { getSupportedVoices: () => ({ voices: [] }) } });
  check(nativePlatform() === 'android' && nativeChime('offroute') === false && !calls.includes('Chime.play'), 'Android with no chime plugin: the page plays its own chime (it used to be skipped, and nothing sounded)');
  check(!new NativeLiveActivity().available && !new NativeWatch().available && (await nativeHealthSave({ time: 1, distance: 1000, elapsed: 300 })) === false, 'Apple\'s Lock Screen card, Watch and Health are not there on Android, and nothing is sent to them');
  const refused = await nativeGoogleSignIn('web-id.apps.googleusercontent.com').then(() => 'signed in', (e) => e.message);
  check(!nativeSignInReady() && googleClientId(WAYS) === null && refused === 'not available' && !calls.includes('SignIn.google'), 'an Android app built without the sign-in plugin offers no Google button, and asks Google nothing');
  check((await nativeHealthAvailable()) === false && (await nativeHealthAsk()) === false && !calls.some((c) => c.startsWith('Health.')), 'and without the health plugin it offers no Health Connect, and asks it nothing');
}

// The Android app as built: its own plugins.
{
  const heard = [];
  const listeners = {};
  const sent = [];
  const removed = []; // the watchers taken away again
  const barsSent = []; // what the shell was told about the system bars
  const asked = [];
  const google = { next: null }; // an error for the next call, when a test wants one
  const health = { there: true, allows: true, allowsThere: true, opened: 0, runs: [] }; // Health Connect: on this phone, and what the runner allows
  const calls = bridge('android', {
    SignIn: { google: (o) => { if (google.next) { const e = google.next; google.next = null; throw e; } asked.push(o.clientId); return { idToken: `note-for:${o.clientId}` }; } },
    Health: {
      available: () => ({ available: health.there }),
      requestAuthorization: () => ({ granted: health.allows, route: health.allows }),
      saveRun: (o) => { health.runs.push(o); return health.allows ? { saved: true } : { saved: false, refused: true }; },
      openSettings: () => { health.opened++; return { granted: health.allowsThere }; },
      status: () => ({ granted: health.allows, route: health.allows }),
    },
    Chime: { play: (o) => { heard.push(o.name); } },
    App: { addListener: (name, fn) => { listeners[name] = fn; }, minimizeApp: () => {} },
    Shell: {
      insets: () => ({ top: 50, bottom: 24, left: 0, right: 0 }),
      addListener: (name, fn) => { listeners[name] = fn; },
      bars: (o) => { barsSent.push(o); },
      askNotifications: () => ({ granted: false }),
    },
    CapacitorHttp: { request: (o) => { sent.push(o); return { status: o.url.endsWith('/gone') ? 404 : 200, data: JSON.stringify({ ok: true, echo: o.data ?? null }) }; } },
    BackgroundGeolocation: { addWatcher: (o) => { sent.push(o); return `w${sent.filter((x) => 'backgroundTitle' in x).length}`; }, removeWatcher: (o) => { removed.push(o.id); } },
    TextToSpeech: {
      getSupportedVoices: () => ({ voices: [
        { voiceURI: 'en-AU-language', name: 'English Australia', lang: 'en-AU', localService: true },
        { voiceURI: 'en-GB-language', name: 'English United Kingdom', lang: 'en-GB', localService: true },
        { voiceURI: 'en-NG-language', name: 'English Nigeria', lang: 'en-NG', localService: true },
        { voiceURI: 'en-us-x-sfg-network', name: 'English United States', lang: 'en-US', localService: false },
        { voiceURI: 'en-US-language', name: 'English United States', lang: 'en-US', localService: true },
        { voiceURI: 'en-us-x-sfg-local', name: 'English United States', lang: 'en-US', localService: true },
        { voiceURI: 'he-IL-language', name: 'Hebrew Israel', lang: 'he-IL', localService: true },
        { voiceURI: 'de-DE-language', name: 'German Germany', lang: 'de-DE', localService: true },
      ] }),
    },
  });
  check(nativeChime('offroute') === true && heard.join() === 'offroute', 'Android with its chime plugin: the chime goes through the phone\'s own audio');

  // Continue with Google: the website's client id, no Apple needed; the sheet's three ends.
  check(nativeSignInReady() && googleClientId(WAYS) === WAYS.google.web && googleClientId(WAYS, { apple: false }) === WAYS.google.web && googleClientId({ ...WAYS, google: null }) === null, 'the Android app offers Google with the website\'s client id (the server takes a note written for it), with or without Apple');
  const signed = await nativeGoogleSignIn(WAYS.google.web);
  check(signed?.idToken === 'note-for:web-id.apps.googleusercontent.com' && asked.join() === WAYS.google.web, 'the sheet\'s answer comes back as the signed note, asked for with that id');
  google.next = Object.assign(new Error('cancelled'), { code: 'cancelled' });
  check((await nativeGoogleSignIn(WAYS.google.web)) === null, 'a runner who closes Google\'s sheet is simply not signed in');
  // Google's refusal of an app it has not been told of is NOT a cancel: the plugin hands it
  // on as a failure (seen Dec 12, 2026: worded as a cancel, the button did nothing at all).
  google.next = Object.assign(new Error('Google did not finish the sign-in'), { code: 'failed' });
  const refusal = await nativeGoogleSignIn(WAYS.google.web).then(() => null, (e) => e.code);
  check(refusal === 'failed', 'a refusal by Google is a failure the runner is told of, not a silent cancel');

  let backs = 0;
  check(onNativeBack(() => { backs++; }) === true && typeof listeners.backButton === 'function', 'Android\'s Back button is listened to');
  listeners.backButton(); listeners.backButton();
  check(backs === 2, 'and each press reaches the app');
  onNativeBack(() => { throw new Error('boom'); });
  let threw = false; try { listeners.backButton(); } catch { threw = true; }
  check(!threw, 'a Back that fails does nothing, and breaks nothing');

  const rooms = [];
  check(watchNativeInsets((i) => rooms.push(i.bottom)) === true, 'the room the system bars take is asked for');
  await settle();
  listeners.insets({ top: 50, bottom: 48 });
  check(rooms.join() === '24,48', 'told at once, and again when it changes');
  check((await nativeAskNotifications()) === false && calls.includes('Shell.askNotifications'), 'the runner is asked about the notice, and may say no');

  const voice = new NativeVoice();
  await voice.ready;
  const offered = voice.options(5);
  check(voice.voices.en.voiceURI === 'en-US-language', `English is read by the engine's own American voice, not the first on the list (${voice.voices.en.voiceURI})`);
  check(offered.map((o) => o.lang).join() === 'en-US,en-GB,en-AU,en-NG' && offered[0].accent === 'American' && offered.every((o) => /-language$/.test(o.uri)), 'the voices offered: one a country, American and British first, the engine\'s own choice of each');
  check(voice.voices.he?.lang === 'he-IL' && voice.voices.de?.lang === 'de-DE', 'the other languages keep their voices');

  // Health Connect: there from Android 14; the runner is asked; a run is handed over as the iPhone's is.
  check((await nativeHealthAvailable()) === true && (await nativeHealthAsk()) === true, 'Health Connect is there and the runner allows it');
  check((await nativeHealthGranted()) === true, 'what the runner allowed can be read with nothing asked (the row in Settings says why it is off)');
  const run = { time: '2026-12-13T06:00:00.000Z', endedAt: '2026-12-13T06:31:00.000Z', distance: 5012, elapsed: 1800000, name: 'Loop through the park', track: [[32.08, 34.77, 0], [32.081, 34.771, 60], [32.082, 34.772]] };
  const kept = await nativeHealthSave(run);
  const handed = health.runs.at(-1);
  check(kept === true && handed.start === run.time && handed.end === run.endedAt && handed.distance === 5012 && handed.elapsed === 1800000 && handed.name === run.name && JSON.stringify(handed.route) === '[[32.08,34.77,0],[32.081,34.771,60],[32.082,34.772,0]]', 'a saved run is handed to Health Connect with its start and end, distance, name and timed route');
  let told = 0;
  check((await nativeHealthSave(run, { refused: () => { told++; } })) === true && told === 0, 'a run that was saved is not reported as refused');
  health.allows = false;
  check((await nativeHealthGranted()) === false, 'and it reads "not allowed" after a refusal');
  check((await nativeHealthAsk()) === false && (await nativeHealthSave(run, { refused: () => { told++; } })) === false && told === 1 && (await nativeHealthSave(run)) === false, 'a runner who does not allow it: nothing is saved there, and the app is told so (its switch goes off)');
  check((await nativeHealthSettings()) === true && health.opened === 1, 'refused before, Android asks no more: the app opens Health Connect, and takes the answer given there');
  health.allowsThere = false;
  check((await nativeHealthSettings()) === false, 'and a runner who leaves that page without allowing stays refused');
  health.there = false;
  check((await nativeHealthAvailable()) === false, 'an Android older than 14 has no Health Connect of its own: the app shows no switch');
  let opened = 0;
  check(onNativeRationale(() => { opened++; }) === true && typeof listeners.rationale === 'function', 'Health Connect\'s link to why the app asks is listened for');
  listeners.rationale();
  check(opened === 1, 'and opens the app\'s Terms & policy');

  const gps = new NativeGps({ title: 'Lauf läuft', message: 'RunTheTown führt dich durch deinen Lauf.' });
  await gps.start(() => {}, () => {});
  const watcher = sent.find((o) => 'backgroundTitle' in o);
  check(watcher.backgroundTitle === 'Lauf läuft' && watcher.backgroundMessage === 'RunTheTown führt dich durch deinen Lauf.', 'the notice of a run is worded by the app, in the runner\'s language');
  // Notices allowed only after the run began: the notice is posted afresh by a second watcher, added and taken away at once.
  await gps.notice();
  const watchers = sent.filter((o) => 'backgroundTitle' in o);
  check(watchers.length === 2 && watchers[1].backgroundTitle === 'Lauf läuft' && watchers[1].requestPermissions === false && removed.join() === 'w2' && gps.id === 'w1', 'a leave given after the run began puts the notice up again, and the run\'s own watcher stays');
  check(new NativeGps().message === 'Directions keep coming with the screen locked. Tap to open your run.', 'the notice says what the runner gains and what a tap does');

  // The system bars: which icons, and (for an Android older than 15, whose bars are strips of
  // their own) the page's ground colour for them.
  native.nativeBarIcons(true, '#faf9f6');
  native.nativeBarIcons(false);
  native.nativeBarIcons(false, '#111315', { dark: true, color: '#faf9f6' });
  await new Promise((r) => setTimeout(r, 0));
  check(JSON.stringify(barsSent.slice(-3)) === '[{"dark":true,"color":"#faf9f6"},{"dark":false},{"dark":false,"color":"#111315","footDark":true,"footColor":"#faf9f6"}]', 'the shell is told the icons to show and the colour of the page\'s ground for the bars, the foot apart from the top when they differ');

  const f = nativeFetch();
  const res = await f('https://proxy.test/account/live/abc', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' }, body: JSON.stringify({ lat: 1, lon: 2 }) });
  const req = sent.find((o) => o.url === 'https://proxy.test/account/live/abc');
  check(typeof f === 'function' && res.ok && res.status === 200 && (await res.json()).echo.lat === 1 && req.method === 'PUT' && req.headers.Authorization === 'Bearer t' && req.data.lon === 2, 'a request through the phone\'s own network layer: sent as asked, answered in fetch\'s shape');
  const gone = await f('https://proxy.test/gone');
  check(!gone.ok && gone.status === 404 && (await gone.text()).includes('ok'), 'and a refusal is a refusal');
}

// The start of a run in the page's own code (js/app.js cannot be loaded here: it is the page).
// Found by the design review of Dec 13, 2026: listening for positions waited for the answer to
// Android's question about the run notice, so a runner who pocketed the phone on the count got
// a running clock and no directions. The question now belongs to the tap on Start, with a limit
// to the wait, and nothing stands before the listening.
{
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const tap = app.slice(app.indexOf("$('startRunBtn').addEventListener('click'"));
  const handler = tap.slice(0, tap.indexOf('\n});') + 4);
  const startRun = app.slice(app.indexOf('async function startRun('));
  const body = startRun.slice(0, startRun.indexOf('\nasync function ', 10) > 0 ? startRun.indexOf('\nasync function ', 10) : 9000);
  check(handler.indexOf('new NativeGps(runNotice())') > 0 && handler.indexOf('held.start(') < handler.indexOf('nativeAskNotifications') && /Promise\.race\(\[held\.start\([^\]]*pause\(NOTICE_WAIT_MS\)\]\)/.test(handler) && /held\.stop\(\), HOLD_AFTER_START_MS/.test(handler), 'the position service is started inside the tap on Start (Android refuses it once the screen is off or its question lies over the app) and held until the run has its own watcher');
  check(/const asked = nativeAskNotifications\(\)/.test(handler) && /Promise\.race\(\[asked, pause\(NOTICE_WAIT_MS\)\]\)/.test(handler) && handler.indexOf('nativeAskNotifications') < handler.indexOf('countdown(') && /source\?\.notice\?\.\(\)/.test(handler), 'Android\'s question about the run notice is asked at the tap on Start, before the count, and waited for a few seconds at most');
  check(!body.includes('nativeAskNotifications') && /\n    n\.listen\(\);/.test(body), 'and listening for positions starts at once, behind no question');
}

// The Android manifest as it is committed: the fingerprint permissions that androidx.biometric
// declares (it comes in with the library behind "Continue with Google") are taken out again,
// since the app has no such feature and a store page lists what a manifest declares; and the
// set-up script is what does it, so a project made afresh gets the same.
{
  const { readFileSync } = await import('node:fs');
  const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  const script = readFileSync(new URL('../native/configure-android.mjs', import.meta.url), 'utf8');
  const removed = (p) => manifest.includes(`<uses-permission android:name="android.permission.${p}" tools:node="remove" />`);
  check(manifest.includes('xmlns:tools="http://schemas.android.com/tools"') && removed('USE_BIOMETRIC') && removed('USE_FINGERPRINT') && script.includes("['USE_BIOMETRIC', 'USE_FINGERPRINT']"), 'the Android app does not declare the two fingerprint permissions a library brings with it');
  check(!/android\.permission\.ACCESS_BACKGROUND_LOCATION/.test(manifest), 'and it asks for no location "in the background": a run is followed by a service with its notice');
}

// The small icon of the run notice (Uri's choice, Dec 14, 2026): the app's own mark, the R with
// the runner, as a picture for each of Android's five screen densities. One name must mean one
// picture: the arrow the set-up script used to write is gone, and the script takes it away
// from an older project instead of writing it again.
{
  const { readFileSync, existsSync } = await import('node:fs');
  const res = (p) => new URL(`../android/app/src/main/res/${p}`, import.meta.url);
  const script = readFileSync(new URL('../native/configure-android.mjs', import.meta.url), 'utf8');
  const art = readFileSync(new URL('../native/android-art.py', import.meta.url), 'utf8');
  // A PNG says its width and height in bytes 16 to 23.
  const size = (p) => { const b = readFileSync(res(p)); return [b.readUInt32BE(16), b.readUInt32BE(20)].join('x'); };
  const sizes = { mdpi: 24, hdpi: 36, xhdpi: 48, xxhdpi: 72, xxxhdpi: 96 };
  check(Object.entries(sizes).every(([d, n]) => existsSync(res(`drawable-${d}/ic_run_notice.png`)) && size(`drawable-${d}/ic_run_notice.png`) === `${n}x${n}`), 'the run notice has its icon as a picture at each of the five densities, 24 points square');
  check(readFileSync(res('values/strings.xml'), 'utf8').includes('<string name="capacitor_background_geolocation_notification_icon">drawable/ic_run_notice</string>'), 'and the notice is told to use it');
  check(!existsSync(res('drawable/ic_run_notice.xml')) && !script.includes('<vector') && /rmSync\(arrow\)/.test(script), 'the arrow it had before is gone, and the set-up script removes it instead of writing it');
  check(art.includes("data('img/mark-white.png')") && art.includes("ic_run_notice.png"), 'the picture is made from the app\'s own mark, img/mark-white.png, only scaled');
}

// The launcher icon's one-colour layer (Uri's yes, Dec 14, 2026): the RTT logo's shape alone,
// which a phone with "Themed icons" switched on paints in the wallpaper's tones. Both icon
// files name it, the layer exists at the five densities at the size of the coloured layer
// beside it, and the set-up script writes the entry, so a project made afresh gets it.
{
  const { readFileSync, existsSync } = await import('node:fs');
  const res = (p) => new URL(`../android/app/src/main/res/${p}`, import.meta.url);
  const script = readFileSync(new URL('../native/configure-android.mjs', import.meta.url), 'utf8');
  const art = readFileSync(new URL('../native/android-art.py', import.meta.url), 'utf8');
  const size = (p) => { const b = readFileSync(res(p)); return [b.readUInt32BE(16), b.readUInt32BE(20)].join('x'); };
  const LAYER = '<monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>';
  check(['ic_launcher.xml', 'ic_launcher_round.xml'].every((f) => readFileSync(res(`mipmap-anydpi-v26/${f}`), 'utf8').split(LAYER).length === 2) && script.includes(LAYER), 'the launcher icon, round and not, names a one-colour layer once, and the set-up script writes it');
  check(['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].every((d) => existsSync(res(`mipmap-${d}/ic_launcher_monochrome.png`)) && size(`mipmap-${d}/ic_launcher_monochrome.png`) === size(`mipmap-${d}/ic_launcher_foreground.png`)), 'the layer is there at each of the five densities, the size of the coloured layer');
  check(/kind === 'monochrome'/.test(art) && /x\.drawImage\(L, inLogo/.test(art), 'and it is the white logo itself, img/logo-white.png, placed where the icon has the logo');
}

// The tick of the wheel (the planner's distance and time): felt on the two phones, nothing on the website.
{
  globalThis.Capacitor = undefined;
  check(native.nativeTick() === false, 'the website has no tick: turning the wheel there calls nothing');
  for (const platform of ['ios', 'android']) {
    const calls = bridge(platform, { Haptics: { selectionStart: () => {}, selectionChanged: () => {}, selectionEnd: () => {} } });
    native.nativeTick(); native.nativeTick(); native.nativeTick();
    await settle();
    check(calls.join() === 'Haptics.selectionStart,Haptics.selectionChanged,Haptics.selectionChanged,Haptics.selectionChanged', `${platform}: three rows passing are three ticks, the turn opened once before the first`);
    await new Promise((r) => setTimeout(r, 700));
    check(calls.at(-1) === 'Haptics.selectionEnd' && calls.filter((c) => c === 'Haptics.selectionEnd').length === 1, `${platform}: the turn is closed once, a moment after its last tick`);
    native.nativeTick();
    await settle();
    check(calls.slice(-2).join() === 'Haptics.selectionStart,Haptics.selectionChanged', `${platform}: the next turn is opened afresh`);
    await new Promise((r) => setTimeout(r, 700));
  }
  const none = bridge('android', {});
  check(native.nativeTick() === false && none.length === 0, 'an Android app built without the tick\'s piece is asked for nothing');
}

// Now that the app says it speaks Hebrew, an iPhone in Hebrew hands over the names of its voices in
// Hebrew too (seen in the Simulator on Dec 24, 2026, iOS 27.0; the first six voices below
// are from its list). The app ranks the English voices by name, so without care the runner's directions
// would change from Samantha to Daniel by themselves.
{
  bridge('ios', { TextToSpeech: { getSupportedVoices: () => ({ voices: [
    { voiceURI: 'com.apple.voice.super-compact.he-IL.Carmit', name: 'כרמית', lang: 'he-IL' },
    { voiceURI: 'com.apple.voice.super-compact.en-GB.Daniel', name: 'דניאל', lang: 'en-GB' },
    { voiceURI: 'com.apple.voice.super-compact.en-AU.Karen', name: 'קארן', lang: 'en-AU' },
    { voiceURI: 'com.apple.voice.super-compact.en-US.Samantha', name: 'סמנתה', lang: 'en-US' },
    { voiceURI: 'com.apple.speech.synthesis.voice.BadNews', name: 'חדשות רעות', lang: 'en-US' },
    { voiceURI: 'com.apple.speech.synthesis.voice.Princess', name: 'סופרסטאר', lang: 'en-US' },
    { voiceURI: 'com.apple.eloquence.en-US.Eddy', name: 'אדי', lang: 'en-US' },
    { voiceURI: 'com.apple.ttsbundle.siri_Nicky_en-US_compact', name: 'ניקי', lang: 'en-US' },
    { voiceURI: 'com.apple.speech.personalvoice.4F2A', name: 'הקול שלי', lang: 'en-US' },
    { voiceURI: 'com.apple.voice.super-compact.hu-HU.Mariska', name: 'Tünde', lang: 'hu-HU' },
  ] }) } });
  const voice = new NativeVoice();
  await voice.ready;
  check(voice.voices.en.name === 'Samantha' && voice.options(3).map((o) => o.name).join() === 'Samantha,Daniel,Karen', `an iPhone in Hebrew keeps the English voice it had, and the order of the voices offered (${voice.options(3).map((o) => o.name).join()})`);
  check(voice.voices.he.name === 'Carmit' && voice.list.map((v) => v.name).slice(4).join() === 'Bad News,Superstar,Eddy,Nicky,הקול שלי,Tünde', 'a voice named in Hebrew gets the English name its id holds, and a renamed one the name iOS gives it in English; one whose id holds no name, or whose name is not in Hebrew, keeps what iOS calls it');
}

// The sentences iOS shows when it asks for a permission (Uri's yes, Dec 24, 2026), in English
// and in Hebrew. They have one home, native/ios-permission-texts.json, and everything the
// iPhone reads is written from it by native/configure-ios.mjs: a text changed in one place only,
// or a permission added in Xcode without its Hebrew, is caught here. Files only; what iOS then
// shows on a phone is not something this suite can see.
{
  const { readFileSync, existsSync } = await import('node:fs');
  const at = (p) => new URL(`../${p}`, import.meta.url);
  const read = (p) => (existsSync(at(p)) ? readFileSync(at(p), 'utf8') : '');
  const texts = JSON.parse(read('native/ios-permission-texts.json') || '{"app":{},"watch":{}}');
  const plist = read('ios/App/App/Info.plist');
  const project = read('ios/App/App.xcodeproj/project.pbxproj');
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const column = (part, language) => Object.fromEntries(Object.entries(texts[part]).map(([key, text]) => [key, text[language]]));
  const xml = (t) => t.replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[n]);
  // The two kinds of quoted text Apple's files use differ only in the invisible mark, written \U200F.
  const plain = (t) => t.replace(/\\U([0-9A-Fa-f]{4})|\\(.)/g, (_, code, c) => (code ? String.fromCharCode(parseInt(code, 16)) : c));

  const inPlist = Object.fromEntries([...plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>\s*<string>([^<]*)<\/string>/g)].map((m) => [m[1], xml(m[2])]));
  check(Object.keys(texts.app).length === 8 && Object.keys(texts.watch).length === 2, 'the table holds the eight permission texts of the iPhone app and the two of the Watch app');
  check([...Object.values(texts.app), ...Object.values(texts.watch)].every((t) => Object.keys(t).join() === 'en,he' && t.en.trim() && t.he.trim()), 'each of them in English and in Hebrew');
  check(same(inPlist, column('app', 'en')), 'Info.plist asks for the same permissions as the table, in the table\'s English, and for no other');
  check(!/NSMotionUsageDescription/.test(plist + JSON.stringify(texts) + read('native/Info.plist.additions.xml')), 'nothing asks about motion, which the app does not use');

  for (const language of ['en', 'he']) {
    const file = read(`ios/App/App/${language}.lproj/InfoPlist.strings`);
    const lines = Object.fromEntries([...file.matchAll(/^"(\w+)" = "((?:[^"\\]|\\.)*)";$/gm)].map((m) => [m[1], plain(m[2])]));
    check(file && same(lines, column('app', language)), `the iPhone's own ${language} file says what the table says`);
  }
  // iOS lays a sentence that opens with "RunTheTown" out left to right, its full stop on the wrong
  // side, unless an invisible mark goes first. A sentence that opens with a Hebrew letter needs none.
  const hebrew = [...Object.values(texts.app), ...Object.values(texts.watch)].map((t) => t.he);
  check(hebrew.length === 10 && hebrew.every((t) => (/^\u200F[A-Za-z]/.test(t) || /^[\u05D0-\u05EA]/.test(t)) && !/[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/.test(t.slice(1))), 'a Hebrew text that opens with a Latin word has the right-to-left mark in front, and no text holds any other');

  const section = (id) => project.match(new RegExp(`\\t\\t${id} [^\\n]*= \\{\\n[\\s\\S]*?\\n\\t\\t\\};`))?.[0] || '';
  const group = project.match(/\t\t(\w{24}) \/\* InfoPlist\.strings \*\/ = \{\n\t\t\tisa = PBXVariantGroup;/)?.[1];
  const file = group && project.match(new RegExp(`(\\w{24}) /\\* InfoPlist\\.strings in Resources \\*/ = \\{isa = PBXBuildFile; fileRef = ${group} `))?.[1];
  const app = project.match(/\t\t\w{24} \/\* App \*\/ = \{\n\t\t\tisa = PBXNativeTarget;[\s\S]*?\n\t\t\};/)?.[0] || '';
  const resources = section(app.match(/(\w{24}) \/\* Resources \*\//)?.[1]);
  check(group && ['en', 'he'].every((l) => section(group).includes(`/* ${l} */`) && project.includes(`path = ${l}.lproj/InfoPlist.strings;`)) && file && resources.includes(file), 'Xcode puts both files into the iPhone app');
  check(/knownRegions = \(([^)]*)\)/.exec(project)?.[1].split(',').map((r) => r.trim()).includes('he'), 'Hebrew is among the languages of the Xcode project');

  // The Watch app: its Hebrew waits in the table until its screen's own words are translated too
  // (Uri's decision, Dec 24, 2026), so today it gets the English, in Debug and in Release, and no language file.
  const onWatch = Object.keys(texts.watch).map((key) => [...project.matchAll(new RegExp(`INFOPLIST_KEY_${key} = "((?:[^"\\\\]|\\\\.)*)";`, 'g'))].map((m) => plain(m[1])));
  check(onWatch.length === 2 && Object.values(texts.watch).every((t, i) => onWatch[i].length === 2 && onWatch[i].every((said) => said === t.en)) && (project.match(/INFOPLIST_KEY_NS\w+UsageDescription/g) || []).length === 4, 'the Watch app has the table\'s English, in both builds, and asks for nothing else');
  check(!existsSync(at('ios/App/RunTheTownWatch/he.lproj')) && !existsSync(at('ios/App/RunTheTownWatch/en.lproj')), 'and it does not say yet that it speaks Hebrew');

  // The scripts hold no text of their own, or the two would drift apart again.
  const scripts = read('native/configure-ios.mjs') + read('native/configure-ios.rb');
  check(scripts.includes('ios-permission-texts.json') && ![...Object.values(texts.app), ...Object.values(texts.watch)].some((t) => scripts.includes(t.en)) && !/UsageDescription<\/key>/.test(read('native/Info.plist.additions.xml')), 'the set-up scripts take the texts from the table and hold none themselves');
}

console.log(failures ? `\n${failures} native test(s) FAILED` : '\nAll native tests passed');
process.exit(failures ? 1 : 0);
