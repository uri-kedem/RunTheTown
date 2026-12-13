# RunTheTown proxy (Cloudflare Worker)

One small server in front of the public services the app searches and reads streets from
(Photon, Nominatim, Overpass). It identifies itself properly, caches every answer at
Cloudflare's edge, and lets us change a provider without an app update. Nothing personal
passes through it: only the search text, a position and the map query.

Cost: Cloudflare's free plan allows 100,000 requests a day, far more than the app needs.

## Where it runs

Deployed on Nov 15, 2026 at `https://runthetown-proxy.runthetown.workers.dev` (Cloudflare
account of Uri, workers.dev subdomain `runthetown`). The app uses it: `PROXY` in
`js/services.js` holds this address.

## Deploy again after a change (from this folder)

```
cd ~/RunTheTown/server
npx wrangler deploy
```

`npx wrangler login` first if Wrangler says it is not logged in. `package.json` here exists
for its `name`: when an assistant runs Wrangler it does not ask questions and names a new
workers.dev subdomain after the project.

`CONTACT_EMAIL` in `wrangler.toml` is the contact address Nominatim's usage policy asks for.
It is sent with Nominatim requests only; Photon and the Overpass servers get the proxy's
name alone.

## Check it works

```
curl "https://runthetown-proxy.runthetown.workers.dev/search?q=tel%20aviv&limit=3"
```

The answer is Photon's JSON; a second call answers from the cache (header `X-Cache: HIT`).
A street-data answer names the server it came from (`X-Upstream`); when no server answered,
the error lists what each one said.

## What the app does when the proxy is down, or turned away

The public search service refuses part of what comes from Cloudflare's addresses (measured
Dec 5, 2026: 3 of 40 through the proxy, 0 of 40 asked directly; on Dec 4 nearly everything for
an evening). So the app asks two ways: the proxy first, and the service itself the moment the
proxy fails or has not answered in under a second (`firstAnswer` in `js/services.js`). Street
data falls back to the public Overpass servers the same way.

## How the services fared (the tally)

The worker counts, per hour (UTC), service and outcome, how many requests ended that way: no
question, no position, no caller. Table `health` in the accounts database, kept sixty days.

```
cd ~/RunTheTown/server
npx wrangler d1 execute runthetown --remote --command "SELECT * FROM health ORDER BY hour DESC LIMIT 60"
```

`hit` and `miss` are answers (from the cache, or fetched), `stale` an older answer served
because the service failed, `failed: …` says why, `refused: origin` is a caller that is not
the app.

## The search watch (one message a week)

Every ten minutes (the Cron Trigger in `wrangler.toml`) the worker asks the search service a
test question of its own, a well-known street, three tries a few seconds apart (`watch.js`),
and counts the outcome in the tally as the route `watch`. On Sunday morning, Israel time, it
writes one message to `CONTACT_EMAIL` (or `ALERT_EMAIL`, when one is set in `wrangler.toml`)
through the mail service of the accounts: how many tests were made that week, how many
failed in total, and the average a day. Nothing is written at the time of a failure (its
first day it did, and that was three messages in an hour). The row `report` of the table
`watch` holds when the last message went out.

```
cd ~/RunTheTown/server
npx wrangler d1 execute runthetown --remote --command "SELECT * FROM health WHERE route = 'watch' ORDER BY hour DESC LIMIT 48"
npx wrangler d1 execute runthetown --remote --command "SELECT * FROM watch"
```

A failed test means Photon gave the proxy no answer in three tries. Phones ask Photon
directly when the proxy fails, and find cities and towns from the lists the app carries
(`js/cities.js`), so runners may still be served. To stop the tests and the message, remove
the `[triggers]` lines from `wrangler.toml` and deploy.

## The stand-by search (Geoapify)

When Photon turns the proxy away and no older answer is kept, the proxy asks Geoapify the
same question and answers in Photon's shape, marked `provider: "geoapify"` so the app can
credit it ("Powered by Geoapify", which its free plan requires). Its answers are not kept at
the edge. In the tally such a search is `search | standby`. It is on once the key exists:

```
cd ~/RunTheTown/server
npx wrangler secret put GEOAPIFY_KEY
```

(Wrangler asks for the key and stores it; it is written in no file.) The key is that of a
free Geoapify account, 3,000 requests a day. To switch the stand-by off:
`npx wrangler secret delete GEOAPIFY_KEY`.

## Hotel cards

A hotel asks for a card on `runthetown.app/hotels` and must prove it is the hotel
(`hotels.js`, table `hotels`). It types a work e-mail address and the code sent to it. When
the address is at the web domain of a hotel the map shows within 150 m of the door, the card
is approved at once. Otherwise a message goes to `CONTACT_EMAIL` with a link to a page with
Approve and Decline; the hotel gets its card by e-mail only after Approve. The card's code
holds `runthetown.app/?hotel=<id>`, which the proxy answers for approved hotels alone.

```
cd ~/RunTheTown/server
npx wrangler d1 execute runthetown --remote --command "SELECT id, name, email, status, how, datetime(created/1000, 'unixepoch') AS asked FROM hotels ORDER BY created DESC LIMIT 30"
```

To take a card back: `UPDATE hotels SET status = 'declined' WHERE id = '<id>'` (its code then
opens the app's cover and says the code is not active).

## "No route here" and "Where locals run"

`POST /failure` takes the anonymous note a runner may send when planning fails
(`failures.js`, table `failures`, ninety days):

```
npx wrangler d1 execute runthetown --remote --command "SELECT datetime(at/1000, 'unixepoch') AS at, lat, lon, km, mode, shape, prefs, reason, build FROM failures ORDER BY at DESC LIMIT 50"
```

`POST /account/locals` adds a logged-in runner's run to a count per square of ground
(`locals.js`, table `heat`); `GET /locals` gives the app the squares five or more runs
crossed. Each added run writes up to a few hundred rows: on the free plan (100,000 rows
written a day) that is some two hundred runs a day.

## Limits worth setting in the dashboard (optional)

Security → WAF → Rate limiting rules: 60 requests per minute per IP on this worker keeps a
runaway client from using up the free quota.

## Accounts (the optional sign-in)

`accounts.js` adds the `/account` routes to the same Worker: sign-in with a code sent by
e-mail, with Google and with Apple (never a password), and a copy of the runner's profile and
run journal. The data lives in a Cloudflare D1 database (`schema.sql`). The whole thing is
exercised without a network by `node tests/test-accounts.mjs`.

**A way of signing in is on only when it is set up here.** The app asks `/account/ways` which
ways of signing in are available and offers only those; with none, the app has no sign-in at
all. So a way is switched on (or off) on the server, with no new version of the app.

**Live since Nov 24, 2026:** the e-mail code (everywhere) and Google (on the website). Not yet:
Apple (waits for the Apple Developer enrolment), and with it Google in the iPhone app.

- Database: D1 `runthetown`, id `20d690ad-7c0f-4a86-a9f6-5215631c8ae3`, region WEUR.
- Domain: `runthetown.app`, registered at Cloudflare Registrar on Nov 24, 2026 (renews yearly),
  DNS at Cloudflare. It carries the mail records and, since the same day, the website: four A
  and four AAAA records to GitHub Pages and `www` as a CNAME to `uri-kedem.github.io`, all
  "DNS only" (GitHub issues the HTTPS certificate itself; a proxied record would stop that).
- Mail: Resend (Uri's account), domain `runthetown.app` verified, region eu-west-1, sender
  `RunTheTown <signin@runthetown.app>`. DNS: TXT `resend._domainkey`, CNAME `rsend` and `send`
  (DNS only), TXT `_dmarc`. The key is the Worker secret `RESEND_API_KEY` (sending access
  only); Uri put it in himself through the Cloudflare dashboard. Free plan: 3,000 e-mails a
  month, 100 a day.
- Google: Cloud project `runthetown` in Uri's Google account, sign-in screen "In production"
  (no logo, basic scopes). Its branding is verified and published since Nov 24, 2026, so
  Google's window names the app "RunTheTown": home page `https://runthetown.app/`, privacy
  link `https://runthetown.app/privacy.html`, and the domain proved to Google in Search
  Console by the TXT record `google-site-verification=...` on `runthetown.app` (keep that
  record: Google re-checks it; changing the app's name or those links means verifying again). Clients "RunTheTown website" (origins
  `https://runthetown.app`, `https://uri-kedem.github.io`, `http://localhost:8080`) and "RunTheTown iPhone app" (bundle
  id). If the website moves to another address, add it to the website client's origins and to
  `ALLOWED_ORIGINS`.
- To switch a way off: remove its setting from `wrangler.toml` (or the secret, for e-mail) and
  deploy. Phones ask again within a day.

### 1. The database (once)

```
cd ~/RunTheTown/server
npx wrangler d1 create runthetown
```

Wrangler prints a `database_id`. Put it in `wrangler.toml` (the block is there, commented
out), then create the tables and deploy:

```
npx wrangler d1 execute runthetown --remote --file=schema.sql
npx wrangler deploy
```

`schema.sql` can be run again at any time; it only creates what is missing.

### 2. A way to sign in

| Way | What it needs | Settings |
| --- | --- | --- |
| E-mail code | A domain name of our own and a free account at Resend (resend.com) with that domain verified; no mail service delivers codes to strangers from an address on a domain we do not own | `MAIL_FROM` in `wrangler.toml`, for example `RunTheTown <signin@the-domain>`; the key with `npx wrangler secret put RESEND_API_KEY` |
| Google, website | A Google Cloud project with an OAuth client of type "Web application"; Authorized JavaScript origins `https://uri-kedem.github.io` and `http://localhost:8080`; the consent screen published ("In production"), or only listed test users can sign in | `GOOGLE_WEB_CLIENT_ID` |
| Google, iPhone | In the same project, an OAuth client of type "iOS" with the bundle id `com.urikedem.runthetown` | `GOOGLE_IOS_CLIENT_ID` |
| Google, Android | In the same project, an OAuth client of type "Android": package name `com.urikedem.runthetown` and the SHA-1 fingerprint of the key the app is signed with. One client for each key: the test build's (this Mac's debug key, `4B:75:F9:81:B3:46:D1:B0:36:04:E3:D5:92:3F:88:31:E5:51:D9:A1`), and, once the app is in Google Play, the "App signing key certificate" Play Console shows (Play signs the published app with its own key) | nothing: the Android app asks Google for a note written for the website's client id (`GOOGLE_WEB_CLIENT_ID`), which the server already takes. A build signed with a key Google has not been told of gets no sheet, and Google may word the refusal as a cancel |
| Apple, iPhone | The paid Apple Developer Program; the Sign in with Apple capability on the App ID and in the Xcode project (`native/configure-ios.rb` does not add it yet: a free personal team cannot sign an app that has it) | `APPLE_APP_ID = "com.urikedem.runthetown"` |
| Apple, website | A Services ID with the site's domain and return address; the page's side is not built yet | `APPLE_SERVICES_ID` |

In the iPhone app Google is offered only when Apple is too (App Review guideline 4.8).

### What is kept, and for how long

- `users`: the e-mail address (when proved), Google's and Apple's id for the person, the
  profile (name, two small photos). Until the runner deletes the account.
- `sessions`: a SHA-256 hash of each signed-in phone's key. A phone not seen for 400 days is
  signed out.
- `codes`: a hash of the last code sent to an address; it works for 10 minutes and 5 guesses.
- `runs`: the run journal without the map pictures; a deleted run stays as an empty row so
  the runner's other phone learns of it.
- `limits`: counters (codes per address and per network, guesses per network).

"Delete my account" removes the user, every session and every run in one go. Still to do
when Apple sign-in is set up: Apple asks that an account deletion also revokes the Sign in
with Apple grant (`/auth/revoke`, which needs the app's private key); check Apple's current
wording then.

### Limits of the free plan (checked Nov 23, 2026)

Workers: 100,000 requests a day. D1: 5 million rows read and 100,000 written a day, 500 MB
per database. A run without its picture is 10 to 60 KB, so 500 MB is some ten thousand runs.
