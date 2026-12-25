# RunTheTown — App Store listing and review notes

Everything App Store Connect asks for, ready to paste. Keep this file in sync with the app:
the privacy answers below describe what the app actually does (nothing leaves the phone except
map, route and search requests, some of them through our own relay on Cloudflare, and, only
for a runner who chooses to sign in, the account's data; no analytics, no ads).

Bundle ID: `com.urikedem.runthetown` · Version 1.0 (build 1) · iOS 15.0 or later · iPhone only, portrait.

## App information

**Name** (30 max): `RunTheTown`

**Subtitle** (30 max): `Scenic routes, voice guided`

**Primary category:** Health & Fitness · **Secondary:** Navigation

**Age rating:** 4+ (no objectionable content). Answer "No" to every content question;
"Unrestricted web access": No.

**Support URL:** https://uri-kedem.github.io/RunTheTown/support.html
**Privacy policy URL:** https://uri-kedem.github.io/RunTheTown/privacy.html
**Marketing URL (optional):** https://uri-kedem.github.io/RunTheTown/

**Copyright:** `2026 Uri Kedem`

## Promotional text (170 max, editable without a new build)

Pick a distance, and RunTheTown finds the run you would have chosen yourself: along the sea,
through the park, on the quiet streets. Then it talks you round, turn by turn.

## Description (4000 max)

RunTheTown plans the run and then runs it with you.

Tell it where you start and how far you want to go. It looks at the real streets and paths
around you and builds a loop that stays where running is good: the promenade and the beach,
park paths and river trails, quiet neighbourhood streets instead of main roads. From an inland
start it heads for the water when the water is in reach. In a small town it keeps you off the
through road and on the lanes nobody drives.

You get a few routes to choose from, each with a one-line reason: "Beach promenade and the
park", "Quiet streets, then the river path". Pick one and press start.

While you run, a voice guides you: "In 200 meters, turn left onto Rothschild Boulevard." It
calls the turns, counts the kilometres (or miles) with your pace, and points out what you are
passing when you want it to. Miss a turn and it quietly reroutes. Turn around early and it
guides you home along the way you came. Start running before you reach the start, and it
joins you to the route instead of nagging you back.

The guide keeps working with the screen locked and in your pocket, speaking over your music,
using the voices already on your phone.

Every run goes into your journal: distance, time, pace, splits and a picture of the route on
the map. Share a run card with friends or run the same route again.

On iPhone it goes further: each run you keep can be saved to Apple Health as a workout with
its route, the next turn shows on the Lock Screen, and an Apple Watch taps your wrist at every
turn. Download an area on Wi-Fi and plan and run with no connection. In English and Hebrew.

No account needed: use it as a guest and your runs stay on your phone. Sign in if you want,
with a code sent to your e-mail and no password, to back up your runs and take them to a new
phone; you can delete the account from the app at any time. RunTheTown does not track you and
shows no ads. Map and route data come from public map services.

Works anywhere OpenStreetMap has streets, which is most of the world. Best on paths and
promenades, by design.

## Keywords (100 max, comma separated, no spaces)

```
running,run,route,planner,jogging,gps,voice,coach,navigation,scenic,trail,loop,pace,jog
```

## What's New in This Version

First release. Route planning that prefers promenades, parks and quiet streets, by distance or
by time; turn-by-turn voice guidance that works with the screen locked; quiet rerouting; a run
journal with route pictures and share cards; runs saved to Apple Health; the next turn on the
Lock Screen and on Apple Watch; offline areas; English and Hebrew; kilometres or miles.

## Screenshots

Taken in the iOS Simulator on the largest iPhone (iPhone 18 Pro Max; File → Save Screen writes
the full-size PNG to the Desktop). App Store Connect needs at least one and takes up to ten per
size, PNG or JPEG with no transparency, and scales the largest size down for smaller phones;
it names the exact sizes it accepts when you drop the files in. Five shots, in this order:

1. The route choices over the map, three routes drawn
2. The run screen mid-run with the next-turn card
3. A route's detail card (where it goes, climb, crossings)
4. My runs, with a run picture
5. The cover page

Use a real area with water and parks (Tel Aviv: start at Habima Square, 8 km). The demo run
("Demo run (no GPS)" on a route's card) fills the run screen without a moving location.

## App Privacy (the questionnaire)

Decided by Uri on Dec 11, 2026: the cautious answer. The relay is our own server and keeps
search answers for up to 30 days, so it is declared even though nothing it keeps is tied to a
person. Since Nov 24, 2026 the app also has optional sign-in, and what an account keeps is
declared as linked (the list from `APPSTORE-accounts.md`). Both lists are in the app's privacy
manifest, `ios/App/App/PrivacyInfo.xcprivacy`.

**Do you or your third-party partners collect data from this app?** → **Yes.**

Every type below: purpose **App Functionality** only; **not used for tracking**.

Not linked to the user (the relay; every runner, guest or signed in):

| Apple's type | What it is here |
| --- | --- |
| Location → Coarse Location | The position, rounded to about a kilometre, sent with a search |
| Search History | The text typed into search and place lookups |

Linked to the user (only for a runner who signs in):

| Apple's type | What it is here |
| --- | --- |
| Contact Info → Email Address | The address of the account |
| Contact Info → Name | The profile name |
| User Content → Photos or Videos | The profile photo |
| Location → Precise Location | The GPS track of each saved run, and a live-shared run while it is shared |
| Health & Fitness → Fitness | Each saved run: distance, time, pace |
| Identifiers → User ID | The account's id, and Apple's or Google's id for the person |

Not declared, because it never leaves the phone or is not kept by us: a guest's runs, profile
and settings, the location during a run that is not shared live, and Health data (the app only
writes to Apple Health). No analytics SDK, no advertising SDK, no crash reporter.

Reasoning, if Apple asks: search text, with a position rounded to about a kilometre, place
lookups and the traffic-light requests pass through the developer's own relay, a Cloudflare
Worker (`server/worker.js`). It forwards them to Photon (and to Geoapify when Photon refuses a
search), Nominatim and Overpass, and caches the answers by the question for up to 30 days. It
keeps no log of requests (only an hourly count of answered and failed requests, with no content
and no identifiers), and the developer cannot tell who asked what. Map tiles and street data
for the planned area come from public map services (OpenFreeMap, Overpass API, Microsoft
Planetary Computer / AWS Terrain tiles) and are not kept by the developer. Signing in is
optional; an account keeps the items in the linked list above so runs are backed up and appear
on the runner's other devices, and "Delete my account" in the app removes it at once.

**Privacy "nutrition label" summary:** Data Linked to You (Contact Info, User Content, Location,
Health & Fitness, Identifiers) and Data Not Linked to You (Location, Search History).

## App Review Information

**Sign-in required:** No. Signing in is optional; "Continue as a guest" on the first screen
uses the whole app.

**Contact:** Uri Kedem · uri.kedem1@gmail.com · phone: (fill in)

**Notes for the reviewer** (paste into the Notes field):

> RunTheTown is a running route planner with turn-by-turn voice guidance. It is an iPhone app
> (portrait), with a companion Apple Watch app and a Lock Screen Live Activity.
>
> Signing in is optional. On the first screen "Continue as a guest" opens the full app with
> everything kept on the device. A runner may sign in with a six-digit code sent by e-mail
> (there is no password) to back up the profile and the run journal to the developer's server
> and see them on another device. No demo account is needed: use "Continue as a guest", or
> sign in with any e-mail address you can read. Account deletion: Menu → the profile row →
> "Delete my account" (tap twice). It removes the account and everything in it from the
> server at once.
>
> To test the planner: on the cover page tap "Plan my run". Type a start address (for example
> "Habima Square, Tel Aviv") and pick it from the list, or allow location. Enter a distance
> such as 5 km and tap "Find my routes". Three routes appear; tap one to open its card.
>
> To test the guidance without going outside: on the route's card tap "Demo run (no GPS)". The
> app plays the run along the route at speed: the voice announces the turns and the distance
> markers, and the screen shows the next turn. Tap "End run" twice to finish. For a real run
> tap "Start run": the app then asks for location, and the run is offered for saving under
> "My runs" when it ends.
>
> Background location (UIBackgroundModes: location) is needed because the app is a running
> guide: the runner locks the phone and puts it in a pocket, and the app must keep receiving
> location fixes to announce turns and distances until the runner ends the run. Location is
> used only between Start run and End run. Background audio is needed so the spoken guidance
> is heard with the screen locked and over the runner's music.
>
> Apple Health: the app only writes. A run the user chooses to keep is saved as a running
> workout with its distance, energy and route, if "Save runs to Apple Health" is on in
> Settings. Nothing is read from Health.
>
> Camera and photos: used only for an optional profile photo (kept on the phone, and in the
> account when signed in) and for
> "Save Image" when the user shares the picture of a run.
>
> Data: for a guest, runs, the profile and settings stay on the phone; a signed-in runner's
> profile and runs are also kept in their account. To plan a route the app requests
> map and street data for the area from map services. Search text and place lookups pass
> through our own relay (a Cloudflare Worker) that forwards them to OpenStreetMap-based
> search services (Photon, with Geoapify as its stand-by, and Nominatim) and caches the
> answers; it keeps no log of requests and no identifiers.
> There is no analytics, no advertising and no tracking.

**Attachment (optional):** a 30-second screen recording of a planned route and the first two
voice prompts helps the reviewer a lot; record it in the Simulator with the simulated location
moving (Cmd-R in the Simulator records).

## Export compliance

`ITSAppUsesNonExemptEncryption` is `false` in the Info.plist (the app uses only HTTPS, which is
exempt), so App Store Connect does not ask the encryption questions on each upload.

## Pricing and availability

Free. All countries. No in-app purchases.

## Checklist before each upload

1. `npm test` passes.
2. `node build.mjs` → note the build number shown in Settings → About.
3. `npx cap sync ios`.
4. In Xcode: App target → General → bump **Build** (1, 2, 3 …) every upload; bump **Version**
   (1.0, 1.1 …) when the listing's "What's New" changes.
5. Product → Destination → Any iOS Device (arm64) → Product → Archive → Distribute App →
   App Store Connect → Upload.
6. In App Store Connect: TestFlight tab → the build appears after processing (5–30 min) →
   add internal testers (you and Max) → install through the TestFlight app.
7. When ready: App Store tab → version 1.0 → select the build → Submit for Review.
