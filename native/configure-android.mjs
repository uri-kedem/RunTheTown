#!/usr/bin/env node
// Configures the Android project for RunTheTown's own pieces. Run after `npx cap add android`
// or whenever the project is recreated; part of `npm run android`; safe to rerun.
//   - the app's own plugins (native/android/*.java: the chime; the shell's Back, bars and
//     notification leave; Continue with Google) and the activity that registers them, with
//     the libraries Google's sign-in needs;
//   - Android 16 as the target, which Google Play asks of a new app (Capacitor 7's own is 15);
//   - the notice a run shows ("Run in progress"): its channel's name and its small icon;
//   - the launcher icon's ground and the launch screen's colour (the pictures themselves are
//     made by native/android-art.py, by hand, and are committed).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const android = join(root, 'android');
if (!existsSync(android)) { console.error('No android/ project: run `npx cap add android` first.'); process.exit(1); }
const say = (what) => console.log(`android: ${what}`);
// Writes a file only when its text changes, and says so.
const put = (file, text, what) => {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  say(what);
};

// The plugins and the activity.
const java = join(android, 'app/src/main/java/com/urikedem/runthetown');
mkdirSync(java, { recursive: true });
for (const name of ['ChimePlugin.java', 'ShellPlugin.java', 'SignInPlugin.java', 'MainActivity.java']) {
  const from = join(root, 'native/android', name), to = join(java, name);
  if (!existsSync(to) || readFileSync(to, 'utf8') !== readFileSync(from, 'utf8')) { copyFileSync(from, to); say(`${name} copied`); }
}

// Google's own libraries for "Continue with Google" (SignInPlugin.java): the phone's account
// sheet (Credential Manager), its link to Google Play services, and the Google ID token.
const gradle = join(android, 'app/build.gradle');
const SIGN_IN = `    // RunTheTown: Continue with Google (native/android/SignInPlugin.java)
    implementation "androidx.credentials:credentials:1.6.0"
    implementation "androidx.credentials:credentials-play-services-auth:1.6.0"
    implementation "com.google.android.libraries.identity.googleid:googleid:1.2.0"
`;
let build = readFileSync(gradle, 'utf8');
if (!build.includes('androidx.credentials:credentials:')) build = build.replace(/(\ndependencies \{\n)/, `$1${SIGN_IN}`);
put(gradle, build, "Google's sign-in libraries added to the app's build");

// The target.
const variables = join(android, 'variables.gradle');
const TARGET = 36;
put(variables, readFileSync(variables, 'utf8').replace(/compileSdkVersion = \d+/, `compileSdkVersion = ${TARGET}`).replace(/targetSdkVersion = \d+/, `targetSdkVersion = ${TARGET}`), `compile and target SDK set to ${TARGET}`);

const res = join(android, 'app/src/main/res');
// The notice of a run: what its channel is called in the phone's settings, and its small
// icon (white on nothing, as Android wants one: the arrow of the app's own Re-center button).
const strings = join(res, 'values/strings.xml');
const NOTICE = `    <string name="capacitor_background_geolocation_notification_channel_name">Run in progress</string>
    <string name="capacitor_background_geolocation_notification_icon">drawable/ic_run_notice</string>
`;
let text = readFileSync(strings, 'utf8');
if (!text.includes('capacitor_background_geolocation_notification_icon')) text = text.replace('</resources>', `${NOTICE}</resources>`);
put(strings, text, 'the run notice named and given its icon');
put(join(res, 'drawable/ic_run_notice.xml'), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:fillColor="#FFFFFFFF" android:pathData="M12,3 L4,21 L12,17 L20,21 Z" />
</vector>
`, 'the run notice icon written');

// The icon's ground, and the launch screen: the icon on that ground (Android 12 and later
// draw the launch screen themselves, from these two values).
const ground = JSON.parse(readFileSync(join(root, 'native/android/art.json'), 'utf8')).ground;
put(join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${ground}</color>
</resources>
`, `the icon ground set to ${ground}`);
const styles = join(res, 'values/styles.xml');
let style = readFileSync(styles, 'utf8');
if (!style.includes('windowSplashScreenBackground')) {
  style = style.replace('<item name="android:background">@drawable/splash</item>', `<item name="android:background">@drawable/splash</item>
        <item name="windowSplashScreenBackground">@color/ic_launcher_background</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>`);
}
put(styles, style, 'the launch screen given the icon ground');
console.log('android: configured');
