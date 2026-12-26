# RunTheTown — Google Play listing and the Play Console forms

What Play Console asks for, written so that nothing has to be worked out on the day. It is the
Android twin of `APPSTORE.md` and must say the same about data as `privacy.html`, `support.html`
and the Terms & policy page of the app.

**Everything here is proposed, not filed.** Uri decides and files it; where an answer is a
judgment, both readings are given and the decision is marked **Uri's**. Nothing is in a store:
there is no Play account yet (`docs/android-plan.md`, Stage 6).

Package `com.urikedem.runthetown` · version 1.0 (version code 1) · Android 6 and later
(minSdk 23), built for Android 16 (target 36) · phone. (The Android app is not locked to
portrait, unlike the iPhone app; held sideways it shows the website's sideways layout, which
was never looked at on Android.)

**Where the rules below come from.** Google's own pages, read on Dec 13, 2026 (not from memory):
Data safety (answer/10787469), Health apps declaration (14738291) and categories (13996367),
account deletion (13327111), foreground services (13392821), background location (9799150),
store listing (9859152), preview assets (9866151), testing for new personal accounts
(14151465), Health Connect "request access" and "get started" (developer.android.com).
**Not read, so not filled in here:** the content-rating questionnaire itself, the second page
of the Health apps form, and the other App content forms (ads, target audience, news,
government, financial features): see "Forms not researched" at the end.

## Store listing

**App name** (30 max): `RunTheTown`

**Short description** (80 max; Google: no emoji, no "free", "best", "new", "#1", no "download
now"): `Scenic running routes from your door, with turn-by-turn voice guidance.`

**Category:** Health & Fitness.

**Website:** https://runthetown.app · **Privacy policy:** https://runthetown.app/privacy.html

**Contact e-mail** (Play shows it on the store page): the address `support.html` already
publishes. No other address is given anywhere. **Uri's:** whether that is the address he wants
shown in the store.

**Full description** (4000 max). Adapted from the App Store text; what only the iPhone has is
gone, and so is anything the Android app has not been seen or heard doing (see "Left out").

```
RunTheTown plans the run and then runs it with you.

Tell it where you start and how far you want to go. It looks at the real streets and paths
around you and builds a loop that stays where running is good: the promenade and the beach,
park paths and river trails, quiet neighbourhood streets instead of main roads. From an inland
start it heads for the water when the water is in reach. In a small town it keeps you off the
through road and on the lanes nobody drives.

You get a few routes to choose from, each named for where it goes: "Along the sea to Tel-Aviv
Marina and back", "Loop through Hyde Park". Pick one and press start.

While you run, a voice guides you: "In 200 meters, turn left onto Rothschild Boulevard." It
calls the turns, counts the kilometres (or miles) with your pace, and points out what you are
passing on a tour of the city's sights. Miss a turn and it quietly reroutes. Turn around early
and it guides you home along the way you came.

The guide keeps working with the screen locked and the phone in your pocket, using the voices
already on your phone.

Every run goes into your journal: distance, time, pace and a picture of the route on the map.
Share a run card with friends or run the same route again. On Android 14 and later, each run
you keep can also be written to Health Connect with its distance and its route, if you allow it.

No account needed: use it as a guest and your runs stay on your phone. Sign in if you want,
with Google or with a code sent to your e-mail and no password, to back up your runs and take
them to a new phone; you can delete the account from the app at any time. RunTheTown does not
track you and shows no ads. Map and route data come from public map services.

In English, Hebrew, Spanish, French, German and Portuguese.

Works anywhere OpenStreetMap has streets, which is most of the world. Best on paths and
promenades, by design.
```

**Left out until tried on Android:** what depends on the phone itself and was not seen or
heard in the emulator (no real Android phone has run the app): the voice speaking over music;
planning and running with no connection (a route downloaded for later); sharing a run live.
Add a line for each once it has been tried. **Kept though not tried on Android,** because they
are the planner and the navigator that every version shares: the tour of a city's sights and
the way home along the way you came. The two route names quoted are ones Uri approved on
Nov 29, 2026.

**Differs from `APPSTORE.md`, which is out of date on these:** the six languages (it says
English and Hebrew), route names by place (it quotes the older one-line reasons), and the
website's address (it still gives uri-kedem.github.io). Not changed here: that file is Apple's.

## Graphics (made on Dec 14, 2026; nothing uploaded)

The files are on Uri's Mac, in `Claude outputs/play-store-pictures/` (not in git); `overview.png`
there shows them all.

| What | Google's rule | What there is |
| --- | --- | --- |
| App icon | 512 x 512, 32-bit PNG with alpha, 1024 KB at most | `icon-512.png`: the app's own icon, `img/icon-512.png`, copied unchanged (69 KB, opaque to the corners) |
| Feature graphic | 1024 x 500, JPEG or 24-bit PNG, no alpha | `feature-graphic-chosen.jpg`. **Chosen by Uri on Dec 14, 2026:** the runner at sunset (the phone cover's picture, cropped, the runner at the right), the white logo and the cover's headline word for word. The two he did not choose are in `feature-graphic/` |
| Phone screenshots | 2 to 8, PNG or JPEG, each side 320 to 3840 px, longer side at most 2.3 times the shorter; "must demonstrate the actual in-app … experience"; no fingers on a device. Four or more at 1080 px recommended | `screenshots/`, six at 1080 x 2400 (2.22 to 1), PNG with no alpha, in the order Uri set on Dec 14, 2026 ("the cover first and then all the rest"): the cover, the routes, the run screen, a route chosen, the run on the map, Run complete. The real app in the Android 16 emulator, a real run, nothing drawn on. Not seen: whether Play Console takes this size at upload |
| Video | Optional | None |

## Data safety (the form)

Google's words: "'Collect' means transmitting data from your app off a user's device";
"'Sharing' refers to transferring user data collected from your app to a third party". Data
"only processed locally on the user's device and not sent off device" is not collected. A
service provider that processes data "on behalf of the developer" is not sharing (our server
and relay run at Cloudflare). Optional data still counts.

**Does your app collect or share any of the required user data types?** → **Yes.**
**Is all of the user data collected by your app encrypted in transit?** → **Yes** (every
request is HTTPS).
**Do you provide a way for users to request that their data is deleted?** → **Yes** (in the
app, and the link under "Account deletion" below).

**Collected.** For every type: not processed ephemerally; purpose **App functionality** (the
account's e-mail and ids also **Account management**); no analytics, no advertising.

| Google's type | What it is here | Required or optional |
| --- | --- | --- |
| Location → Precise location | With a search: the middle of the map, rounded to two decimals of a degree (a square of about one kilometre), through our relay, which keeps the answer (not who asked) up to 30 days. And the "No route here" note, the place to about a hundred metres, only if the runner taps it (kept 90 days, no name, no account). **Google's line, not Apple's:** "Approximate location" is "an area greater than or equal to 3 square kilometers", "Precise location" is "within an area less than 3 square kilometers"; a one-kilometre square is under it, so what `APPSTORE.md` calls coarse is precise here | Required (it goes with any search) |
| Location → Approximate location | The area being planned, a few kilometres around the start, asked of the relay for traffic lights and unlit ways (answers kept up to 30 days, not who asked) | Required |
| App activity → In-app search history | The text typed into search and place lookups, through the relay | Required |
| Location → Precise location (the same type, also) | Signed in only: the GPS track of each saved run. While a run is shared live (the runner's choice, per run): where the runner is and the line run, erased two hours after the run ends. With "Add my runs" switched on: the run's track without its first and last 300 m, of which only a count per stretch of path is kept | Optional |
| Health and fitness → Fitness info | Signed in only: each saved run (date, distance, time, pace, the planned route) | Optional |
| Personal info → Email address | The address of the account | Optional |
| Personal info → Name | The profile name; the first name on a run shared live | Optional |
| Personal info → User IDs | The account's id, and Google's id for the person when they sign in with Google | Optional |
| Photos and videos → Photos | The profile photo | Optional |

In the form, "Precise location" is one type: answer it once, as **collected, required**
(because of the search), and describe the signed-in uses in the same answer.

**Not collected:** a guest's runs, profile and settings; the position during a run that is not
shared live; routes downloaded for later. They stay on the phone. The map itself is fetched by
area (the pieces of map around the place being planned) from public map services; like Apple's
answer, this is not declared as the runner's location. The form by which a hotel asks for a
card (its name, door and an e-mail address) is a page of the website: the Android app has no
way to open it, so it is not part of the app's answers.

**Shared. Decided by Uri on Dec 13, 2026: the two cases are answered differently.**

| Google's type | Shared? | Why |
| --- | --- | --- |
| Location → Precise location | **Yes**, purpose App functionality | The search's one-kilometre square goes on to a public search service |
| App activity → In-app search history | **Yes**, purpose App functionality | The text typed goes on to a public search service |
| Health and fitness → Fitness info | **No** | Written to Health Connect on the phone, only with the runner's consent (below) |
| Everything else in the "Collected" table | **No** | Kept on our own server at Cloudflare, a service provider |

1. **Search: shared.** A search passes through our relay to public search services (Photon;
   Geoapify when Photon refuses; Nominatim), with nothing that identifies the runner; when the
   relay does not answer, the phone asks the search service directly. Google exempts
   "Anonymous data" and data sent on a "User-initiated action", but the direct request from
   the phone is the weak case for either, and it is what an automatic check of the app's
   traffic would see. So it is declared. The store page will say the app shares location and
   search data. (To say "no data shared" instead, every search would have to go through the
   relay, and searches would then fail whenever the search service turns the relay away: not
   chosen.)
2. **Health Connect: not shared.** Google's page: "On-device transfer to another app.
   Transferring user data from your app to another app directly on the device. In this case,
   you must disclose data sharing … even if your app does not transmit the data off the user's
   device." The same page exempts a transfer made on a "User-initiated action or prominent
   disclosure and user consent". A run is written to Health Connect only after the runner
   allows it on Health Connect's own screen, which names the three kinds of data, and nothing
   leaves the phone. **If a reviewer reads it the other way,** the answer to give is the
   cautious one: Fitness info and Precise location as shared, optional, App functionality.
   Only the names of Google's exemptions were read, not their full conditions: read them in
   the form before filing.

A run shared live is seen by whoever the runner sends the link to: the runner's own act, not a
transfer to a company, so it is not declared as shared.

## Health

**Health apps declaration** (App content → Health apps): **Health and fitness → Activity and
Fitness** ("Apps that monitor and record physical activities, exercise routines, and
workouts"). No medical, research or other category. Google says a second page may ask more;
its questions were not read.

**Health Connect permissions.** Google: "For each permission requested, provide a clear and
detailed justification" and "Request the minimum data types needed". The app asks for three,
all to write; it reads nothing.

| Permission | Justification to paste |
| --- | --- |
| Write Exercise | RunTheTown plans a running route and guides the run by voice. When the user allows it, each run the user chooses to keep is written to Health Connect as a running exercise session (start and end time, and the route's name as its title), so that the run appears in the user's Health Connect history and in the fitness apps the user has connected to it. The app does not read exercise data. |
| Write Distance | The distance of that same run, written with the exercise session so that the user's distance totals in Health Connect include runs made with RunTheTown. The app does not read distance data. |
| Write Exercise route | The GPS route of that same run, attached to the exercise session so that the user can see where they ran. It is asked separately; if the user refuses it, the run is written without its route. The app does not read routes. |

**The privacy policy for Health Connect:** https://runthetown.app/privacy.html (its
"Health Connect (Android)" entry, `#health-connect`). Google asks that the page behind Health
Connect's own "privacy policy" link "display the same privacy policy you provide for your app
in the Google Play Console". Ours opens the app's Terms & policy page on a paragraph that is
word for word that entry, with a link to the full policy. **Open:** whether a reviewer accepts
that; the alternative is to open the policy page itself.

## Location and the notice during a run

**Permissions the app declares** (from the built app's merged manifest): fine and coarse
location; foreground service, of type location; notifications (the run notice); the three
Health Connect write permissions; internet; vibrate (added Dec 14, 2026 with the wheel the
distance, time and pace are chosen on: a light tick as each row passes, from Capacitor's Haptics
plugin; an ordinary permission that Android grants without asking and Play asks no form for;
seen in the debug build's merged manifest of Dec 14). It does **not** declare
`ACCESS_BACKGROUND_LOCATION`, so Google's background-location form is not expected: Google's
page ties that form to this permission in the manifest. Google's caveat, not to be asserted away: "If an
app's use of device location via foreground service is equivalent to `ACCESS_BACKGROUND_LOCATION`
… the app will be subject to location in the background permissions requirements"; a foreground
service "must be initiated as a continuation of an in-app, user-initiated action" and "must be
terminated immediately after the application completes the intended use case". Ours starts at
the tap on "Start run with voice guidance" and stops when the run is ended.

**Two permissions a library brings were taken out (Dec 13, 2026):** `USE_BIOMETRIC` and
`USE_FINGERPRINT`, declared by `androidx.biometric`, which comes in with `androidx.credentials`
(the library behind "Continue with Google"). The app has no fingerprint or face feature, so
`native/configure-android.mjs` removes them from the manifest and the built app no longer
declares them. Seen in the emulator afterwards: "Sign up with Google" still opens Google's
sheet. Not tried afterwards: a sign-in carried through to the end.

**Foreground service declaration** (App content → Foreground service permissions), type
**Location**:

- **Use case:** `Background Location Updates: Navigation` (Google: the video should "Show the
  user initiating active navigation or ride tracking").
- **What the feature does:** RunTheTown guides a run by voice, turn by turn, along a route the
  user has chosen. When the user taps "Start run with voice guidance", the app starts a
  foreground service that keeps receiving the phone's position, so that it can speak the next
  turn, count the distance and pace, and plan a way back to the route if the user leaves it.
  It shows the notice "Run in progress" for as long as the run goes on, and stops when the
  user ends the run.
- **If the task were deferred or interrupted:** the user runs with the phone in a pocket or an
  armband and the screen off. Without the service the app would stop receiving positions the
  moment the screen locks: the user would miss turns in a place they may not know, and the
  run's distance and route would not be recorded.
- **Video** (Google asks only for "a link to a video"; Uri records it, on the emulator or a
  phone, about 40 seconds):
  1. Open RunTheTown, tap Plan my run, then Find my routes.
  2. Tap "Choose this route", then "Start run with voice guidance".
  3. Android asks to allow notifications: tap Allow. The count of three runs, and the run
     screen appears with the next turn.
  4. Pull the notification shade down: "Run in progress. Directions keep coming with the
     screen locked. Tap to open your run."
  5. Lock the screen for a few seconds while the position moves; unlock: the distance has
     grown.
  6. Tap End run twice. Pull the shade down again: the notice is gone.

## Account deletion

Google: an app that lets people create an account must offer deletion in the app and a web
link where "The user must be able to request deletion of their account"; the page accepts "a
customer service email or a form". The link must load without error, name the app,
and make the deletion path "prominently featured and easily discoverable".

- **In the app:** Menu → your name → "Delete my account", tapped twice. The account and
  everything in it leave our server at once.
- **The web link:** https://runthetown.app/support.html#delete-account, the question "How do
  I delete my RunTheTown account?" (anchor added Dec 13, 2026). It names the app, gives the
  path in the app, and offers deletion without the app by a link that opens an e-mail to the
  page's contact address, which Google accepts ("a customer service email").
- **What is deleted** (`server/accounts.js`): the account itself with its e-mail address and
  profile, every run, every device's key, any run being shared live, and unused sign-in codes.
- **What stays, and is not the account's:** the count of "where locals run" (a number per
  stretch of path that the runner's runs once added to, with no name and no link to an
  account) and "No route here" notes (sent with no account). To be said in the form's free
  text if it asks what is retained.
- **Open risk.** Google's page lists "Health Connect data" among the user data that goes with
  an account, without saying where that data lives. What RunTheTown wrote to Health Connect is
  on the phone, is not part of the account (a guest's runs are written too) and never reaches
  our server; deleting the account does not remove it, and `privacy.html` says so. If Google
  reads its rule as covering it, the app needs a way to remove from Health Connect the runs it
  wrote there. Not built.

## App access (for Google's reviewers)

All of the app works without signing in: "Continue as a guest" on the first screen. No test
account is needed. A real run needs a moving position; "Demo run (no GPS)" on a chosen route
shows the run screen and the voice without one.

## Before production: the closed test

For a personal developer account "created after November 13, 2023": "a closed test … with a
minimum of 12 testers who have been opted in continuously for at least 14 days", then
Dashboard → Apply for production, which asks about the test (how testers were found, how they
used the app, what they said), about the app (who it is for, what it gives them, how many
installs are expected in the first year) and about readiness (what changed because of the
test). Google: review "usually takes seven days or less".

## Signing, and Google sign-in in the published app

- Play signs the published app with its own key. The upload key and its password stay with
  Uri and out of git.
- "Continue with Google" works in the emulator because Google's console knows the test
  build's signing fingerprint. The published app is signed with Play's key: **a second Android
  OAuth client, with Play's app-signing fingerprint (Play Console → App integrity), must be
  made in Google Cloud** before Google sign-in can work in it (`server/README.md`, "Accounts").

## Forms not researched (to be read in Play Console itself)

- **Content rating:** obtained by filling Google's questionnaire ("To receive a content
  rating, you must fill out a rating questionnaire on the Play Console"). Its questions were
  not read. To answer truthfully there: the app has no violence, sexual content, gambling or
  purchases; it shows no content made by other users; a signed-in runner can share their own
  live position with people they send a link to.
- **Target audience, ads, news, government, financial features, advertising ID:** not read.
  Facts for them: no ads, no advertising ID (the app does not declare the permission), not
  made for children, no purchases.
- **The second page of the Health apps form.**

## Checklist before the first upload

1. Uri's decisions still open: the contact address and the pictures. (The "shared" answers
   were decided on Dec 13, 2026.)
2. The Play account, the upload key, the second OAuth client.
3. Done on Dec 13, 2026: the anchor on `support.html`, and the two unused permissions removed.
4. Try on a real Android phone: not done. An Android older than 14 was tried on Dec 13, 2026
   (Android 13, in an emulator): the app runs, and the Health Connect switch is simply absent.
5. The icon file, the feature graphic and the six screenshots are made and chosen (see "Graphics"); record the video.
6. Read this file against `privacy.html` once more: they must say the same.
