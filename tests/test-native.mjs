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
const { isNative, nativePlatform, nativeChime, NativeVoice, NativeGps, nativeFetch, onNativeBack, watchNativeInsets, nativeAskNotifications, nativeHealthSave, NativeLiveActivity, NativeWatch } = native;
const settle = () => new Promise((r) => setTimeout(r, 5));

// The website.
{
  globalThis.Capacitor = undefined;
  check(!isNative() && nativePlatform() === '' && nativeChime('offroute') === false, 'the website is no app: the page plays its own chime');
  check(nativeFetch() === null && onNativeBack(() => {}) === false && watchNativeInsets(() => {}) === false && (await nativeAskNotifications()) === true, 'and it has no Back button, no system bars to make room for, nothing to ask about notices');
}

// The iPhone app: as it was.
{
  const calls = bridge('ios', { TextToSpeech: { getSupportedVoices: () => ({ voices: [] }) } }); // its own plugins are registered by hand and are not in the list
  check(nativePlatform() === 'ios' && nativeChime('offroute') === true && calls.includes('Chime.play'), 'the iPhone app plays the chime through its own plugin, asked for or not in the list');
  check(new NativeLiveActivity().available && new NativeWatch().available, 'and keeps its Lock Screen card and its Watch link');
  check(nativeFetch() === null && onNativeBack(() => {}) === false && (await nativeAskNotifications()) === true, 'it sends requests the web way and has no Back button');
}

// The Android app without a chime plugin: the fault of Dec 12.
{
  const calls = bridge('android', { TextToSpeech: { getSupportedVoices: () => ({ voices: [] }) } });
  check(nativePlatform() === 'android' && nativeChime('offroute') === false && !calls.includes('Chime.play'), 'Android with no chime plugin: the page plays its own chime (it used to be skipped, and nothing sounded)');
  check(!new NativeLiveActivity().available && !new NativeWatch().available && (await nativeHealthSave({ time: 1, distance: 1000, elapsed: 300 })) === false, 'Apple\'s Lock Screen card, Watch and Health are not there on Android, and nothing is sent to them');
}

// The Android app as built: its own plugins.
{
  const heard = [];
  const listeners = {};
  const sent = [];
  const calls = bridge('android', {
    Chime: { play: (o) => { heard.push(o.name); } },
    App: { addListener: (name, fn) => { listeners[name] = fn; }, minimizeApp: () => {} },
    Shell: {
      insets: () => ({ top: 50, bottom: 24, left: 0, right: 0 }),
      addListener: (name, fn) => { listeners[name] = fn; },
      bars: () => {},
      askNotifications: () => ({ granted: false }),
    },
    CapacitorHttp: { request: (o) => { sent.push(o); return { status: o.url.endsWith('/gone') ? 404 : 200, data: JSON.stringify({ ok: true, echo: o.data ?? null }) }; } },
    BackgroundGeolocation: { addWatcher: (o) => { sent.push(o); return 'w1'; }, removeWatcher: () => {} },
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

  const gps = new NativeGps({ title: 'Lauf läuft', message: 'RunTheTown führt dich durch deinen Lauf.' });
  await gps.start(() => {}, () => {});
  const watcher = sent.find((o) => 'backgroundTitle' in o);
  check(watcher.backgroundTitle === 'Lauf läuft' && watcher.backgroundMessage === 'RunTheTown führt dich durch deinen Lauf.', 'the notice of a run is worded by the app, in the runner\'s language');

  const f = nativeFetch();
  const res = await f('https://proxy.test/account/live/abc', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' }, body: JSON.stringify({ lat: 1, lon: 2 }) });
  const req = sent.find((o) => o.url === 'https://proxy.test/account/live/abc');
  check(typeof f === 'function' && res.ok && res.status === 200 && (await res.json()).echo.lat === 1 && req.method === 'PUT' && req.headers.Authorization === 'Bearer t' && req.data.lon === 2, 'a request through the phone\'s own network layer: sent as asked, answered in fetch\'s shape');
  const gone = await f('https://proxy.test/gone');
  check(!gone.ok && gone.status === 404 && (await gone.text()).includes('ok'), 'and a refusal is a refusal');
}

console.log(failures ? `\n${failures} native test(s) FAILED` : '\nAll native tests passed');
process.exit(failures ? 1 : 0);
