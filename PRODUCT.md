# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

One web app in two shells: the iPhone app (Capacitor, the same pages) and the website / PWA at
https://runthetown.app. The iPhone app comes first when a screen must be designed for one of
them (Uri, Nov 27, 2026); the website is a way in and the wide-screen layout is secondary.
Android is not planned yet.

## Users

The runner first in line is a traveller in a city they do not know: in a hotel or on a trip,
wanting a safe, scenic run from the door without studying a map. When a choice helps this
runner and hurts the local one, the traveller wins (Uri, Nov 27, 2026).

A local runner who wants new scenic routes and voice guidance in their own town is the second
audience. Hebrew speakers are a confirmed audience: the whole interface and the spoken
directions exist in Hebrew.

The situation of use: outdoors, often alone, phone in hand or in an armband, before dawn or
after dark as often as by day, with music playing, on roaming data or none.

## Product Purpose

The runner gives a start, a distance (or a time) and a landscape; the app plans routes on
promenades, parks and quiet streets and guides the run by voice, turn by turn, rerouting
quietly when the runner strays. It exists so that a runner in a strange city can run well,
safely and scenically, without planning.

Success in the coming year is many runners and good reviews with the app free (Uri, Nov 27,
2026). Money is not the goal yet; no paid tier is decided.

## Positioning

- Landscape first: if a park path, boardwalk or promenade can carry more than 60% of the run,
  only such routes are offered; from an inland start the planner heads for the sea when it is
  in reach. Competitors generate routes; none plans from distance plus landscape with these
  rules.
- Free voice guidance with quiet rerouting (competitors charge for guidance, and their reviews
  complain of slow off-route detection and repeated alerts with no recalculation).
- No account needed: a guest uses the whole app and nothing leaves the phone. Signing in is
  optional and has no password anywhere.
- Built for the travelling runner: hotel search as the start, landmark tours, "Take me back to
  the start", routes downloaded on hotel Wi-Fi to run offline.

## Operating Context

- Two modes: **Free-flow run** (loops from the start, laps at a track or park loop with the
  way there and back, or one way to a place) and **Explorer tour** (routes past the city's
  landmarks, called out with a line or two from Wikipedia). The code calls them `run` and
  `tour`; the interface never shows those words.
- The run itself: a heading-up map, a turn banner, four numbers (time, distance run, pace,
  distance to go), Mute / Pause / End run (two taps), "Take me back to the start", "Report a
  problem". Splits are spoken every kilometre or mile as distance and pace only. Off route is
  a two-note chime and a quiet reroute, never "you're off route". The route ending does not
  end the run.
- Around the run: Apple Health workouts, a Lock Screen Live Activity, an Apple Watch app that
  taps the wrist at turns, GPX export and sharing, a journal of runs with the track actually
  run, a profile (name, photo), settings (voice, units, announcements, appearance, language,
  map behaviour, downloaded routes).
- Map data is OpenStreetMap through OpenFreeMap vector tiles, with Overpass through our own
  relay; search is Nominatim through the same relay. The app must work with no CDN and, with
  a downloaded area, with no network.
- Private notes that are not in git: `docs/mvp-status.md` (state and history) and
  `docs/roadmap.md` (the Nov 14, 2026 review). Read them before product work.

## Capabilities and Constraints

- Plain JavaScript, no framework; one stylesheet `css/style.css`; the modules in `js/` are
  bundled by `build.mjs`. MapLibre GL is vendored. Everything on the page is written in
  English in code and translated by the table in `js/i18n.js`; a new text needs an entry there
  and the page runs right to left in Hebrew.
- Product rules that stand until Uri changes them (full list in `CLAUDE.md`): never a road
  without a sidewalk except a short crossing; lit streets first after dark; quality over speed
  of planning; no data-clearance setting and no remembered running defaults; a chosen route
  offers exactly two things, run it now or download it for later; signing in stays optional
  and password-free; "Sign up" and "Log in" are two visible choices.
- What the app says about data must match in four places at once: `privacy.html`,
  `support.html`, the Terms & policy page in `index.html` and the store answers in `native/`.
- Accessibility pass of Nov 25, 2026 is in force: WCAG AA contrast in both themes, controls
  44 points high (text links with a taller invisible strip), focus rings, headings, dialog
  roles, `inert` layering, reduced motion honoured. Later work must not regress it.
- Undecided: a paid tier (none planned); Android; the hotels channel of the roadmap; what
  iPhone Larger Text should do to the layout (offered to Uri, not decided).

## Brand Commitments

- Name: RunTheTown; short form RTT in the logo. The RTT head logo is never touched.
- Menu icons are hand-drawn white line art with the complete outlined runner (from
  `img/install-outline.png`); any icon change is asked first.
- The cover page's words are Uri's design, word for word, and are not rewritten unasked.
  The cover's background is a still picture: `img/cover-runners.jpg` on a wide screen (his own
  picture, shown at its own proportions with the sky behind the headline), `img/cover-phone.jpg`
  on a phone ("Person running on dock", Josiah Weiss, Unsplash License). Replacing either is
  asked first and the result shown before it is published.
- Voice: plain, warm, concrete English that tells the runner what will happen ("Keep going if
  you like. End run when you're done."). No marketing superlatives inside the app. The
  interface says "log in", "log out" and "sign up", never "sign in".
- Standing instruction (Nov 25, 2026): before anything about the look changes, Uri sees the
  current state beside the proposed one and approves.

## Evidence on Hand

- Real routes and the planner itself are the demonstration: a demo run (no GPS) works on any
  machine; App Store screenshots (not yet approved) are in `Claude outputs/app-store-screenshots/`.
- Reference material Uri supplied on Nov 27, 2026, in his words "photos that represent good UI
  from asics / nike running apps": twenty screenshots of Nike Run Club and Runkeeper (their
  first-run flows, run screens, music controls, profile and empty states), kept in
  `docs/ui-references/nike-run-club-and-runkeeper-2026-11-27/` (private, not in git).
- Absent, and not to be invented: testimonials, user counts, press, ratings, partner hotels,
  "audio-guide stories" beyond the Wikipedia lines a tour already speaks.

## Product Principles

1. The traveller at the hotel door decides. Every screen is judged by a runner who does not
   know the city, holds the phone in one hand, and wants to be running within a minute.
2. Guide, do not nag. The app speaks when a turn comes and otherwise stays out of the way; a
   mistake is corrected quietly, never announced.
3. Nothing is asked that the run does not need. No compulsory account, no password, no
   questionnaire; the whole app works for a guest and nothing leaves the phone unasked.
4. Say what will happen, in plain words, in English and in Hebrew alike.
5. Trust is kept in writing: the app, the policy pages and the store say the same thing about
   data, and no claim appears that is not true today.

## Accessibility & Inclusion

Keep the Nov 25, 2026 floor: WCAG AA contrast in the bright and dark themes, 44-point targets,
visible focus, screen-reader structure, reduced motion. Hebrew is a first-class interface,
right to left, with its own voice. Runs happen after dark and in bright sun, so legibility on
the run screen outranks decoration. Open: VoiceOver has not been listened to on a real phone,
and iPhone Larger Text has not been tried.
