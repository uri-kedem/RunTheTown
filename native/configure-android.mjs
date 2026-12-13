#!/usr/bin/env node
// Configures the Android project for RunTheTown's own pieces. Run after `npx cap add android`
// or whenever the project is recreated; part of `npm run android`; safe to rerun.
//   - the app's own plugins (native/android/*.java: the chime; the shell's Back, bars and
//     notification leave; Continue with Google; Health Connect) and the activity that
//     registers them, with the libraries Google's sign-in needs and the manifest entries
//     Health Connect needs;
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
for (const name of ['ChimePlugin.java', 'ShellPlugin.java', 'SignInPlugin.java', 'HealthPlugin.java', 'MainActivity.java']) {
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

// Health Connect (HealthPlugin.java): leave to WRITE an exercise, its distance and its route
// (nothing is read), and the entry Android requires of an app that asks for health data: an
// address that shows why it asks, reached from Health Connect's own screen ("privacy
// policy"). It opens the app, which then shows its Terms & policy page (ShellPlugin tells
// the page why it was opened). Android's guide requires the entry of every app that asks.
const manifest = join(android, 'app/src/main/AndroidManifest.xml');
let xml = readFileSync(manifest, 'utf8');
const HEALTH_PERMISSIONS = ['WRITE_EXERCISE', 'WRITE_DISTANCE', 'WRITE_EXERCISE_ROUTE'].map((p) => `    <uses-permission android:name="android.permission.health.${p}" />\n`).join('');
if (!xml.includes('android.permission.health.WRITE_EXERCISE"')) xml = xml.replace('</manifest>', `${HEALTH_PERMISSIONS}</manifest>`);
const RATIONALE = `        <!-- RunTheTown: why the app asks for Health Connect (opened from Health Connect's own screen) -->
        <activity-alias
            android:name="ViewPermissionUsageActivity"
            android:exported="true"
            android:targetActivity=".MainActivity"
            android:permission="android.permission.START_VIEW_PERMISSION_USAGE">
            <intent-filter>
                <action android:name="android.intent.action.VIEW_PERMISSION_USAGE" />
                <category android:name="android.intent.category.HEALTH_PERMISSIONS" />
            </intent-filter>
        </activity-alias>
`;
if (!xml.includes('android.intent.category.HEALTH_PERMISSIONS')) xml = xml.replace(/(\n\s*<provider\b)/, `\n${RATIONALE.replace(/\n$/, '')}$1`);
put(manifest, xml, 'Health Connect: the three write permissions and the "why we ask" entry added to the manifest');

// Two permissions the app never uses come in with a library: USE_BIOMETRIC and USE_FINGERPRINT,
// declared by androidx.biometric, which androidx.credentials (the library behind "Continue with
// Google") brings with it. The app has no fingerprint or face feature, and a store page that
// lists them would say otherwise, so the manifest takes them out again when the app is built.
{
  let m = readFileSync(manifest, 'utf8');
  if (!m.includes('xmlns:tools=')) m = m.replace('<manifest xmlns:android="http://schemas.android.com/apk/res/android"', '<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools"');
  const UNUSED = ['USE_BIOMETRIC', 'USE_FINGERPRINT'].filter((p) => !m.includes(`android.permission.${p}" tools:node="remove"`)).map((p) => `    <uses-permission android:name="android.permission.${p}" tools:node="remove" />\n`).join('');
  if (UNUSED) m = m.replace('</manifest>', `${UNUSED}</manifest>`);
  put(manifest, m, 'the two fingerprint permissions a library brings, which the app does not use, are taken out');
}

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
