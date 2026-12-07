-- The accounts database (Cloudflare D1, which is SQLite). Every statement can be run again
-- on a database that already has the tables: `npx wrangler d1 execute runthetown --remote --file=schema.sql`.

-- One row per runner with an account. The e-mail address is the one the runner proved
-- (by the code we sent, or by Google or Apple vouching for it), in lower case; google_sub
-- and apple_sub are those services' own ids for the person, so a later change of address
-- there still finds the same account. The profile is the app's own JSON (name, photos).
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  google_sub TEXT UNIQUE,
  apple_sub TEXT UNIQUE,
  created INTEGER NOT NULL,
  profile TEXT,
  profile_updated INTEGER NOT NULL DEFAULT 0
);

-- A phone or a browser that is signed in. Only a hash of its key is kept: whoever reads
-- this table cannot sign in with what is in it.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created INTEGER NOT NULL,
  last_used INTEGER NOT NULL,
  device TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

-- The code last sent to an address, hashed, with when it stops working and how many wrong
-- guesses it has had. One row per address: a new code replaces the old one.
CREATE TABLE IF NOT EXISTS codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent INTEGER NOT NULL
);

-- The run journal: the app's own JSON for a run (without its map picture, which each
-- phone draws for itself). A deleted run stays as a row with `deleted` set and no body, so
-- the runner's other phone learns it was deleted instead of sending it back.
CREATE TABLE IF NOT EXISTS runs (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL,
  time TEXT,
  updated INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  body TEXT,
  PRIMARY KEY (user_id, id)
);

-- Counters behind the limits on how often a code may be asked for or guessed.
CREATE TABLE IF NOT EXISTS limits (
  key TEXT PRIMARY KEY,
  start INTEGER NOT NULL,
  n INTEGER NOT NULL
);

-- How the relay's services fared, hour by hour (worker.js, `tally`): one row per hour (UTC),
-- service and outcome, with how many requests ended that way. Counts only: no question, no
-- address, nothing of who asked. Kept sixty days.
CREATE TABLE IF NOT EXISTS health (
  hour TEXT NOT NULL,
  route TEXT NOT NULL,
  outcome TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, route, outcome)
);

-- The search watch (watch.js): the row "report" holds, in `checked`, when the weekly message
-- about the proxy's own test searches last went out. (The other columns, and a row "search",
-- are left from its first day, when it was an alarm.) Nothing of any runner.
CREATE TABLE IF NOT EXISTS watch (
  service TEXT PRIMARY KEY,
  fails INTEGER NOT NULL DEFAULT 0,
  since INTEGER NOT NULL DEFAULT 0,
  alarmed INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0
);

-- A run shared live (live.js): one row while a signed-in runner shares a run by a link. The
-- first name, the planned route, where the runner is, the line run so far. Erased two hours
-- after the run ends, at once when the runner stops sharing, and after six hours of silence.
CREATE TABLE IF NOT EXISTS live (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT,
  started INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  ended INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL,
  lat REAL,
  lon REAL,
  km REAL NOT NULL DEFAULT 0,
  secs INTEGER NOT NULL DEFAULT 0,
  planned_km REAL NOT NULL DEFAULT 0,
  route TEXT,
  trail TEXT
);
CREATE INDEX IF NOT EXISTS live_user ON live (user_id);

-- Hotel cards (hotels.js): a hotel that asked for a card. Its name, the place of its door,
-- the distance and kind of run it chose, the e-mail address that asked, and whether it is
-- approved (by its own web domain, or by the owner). The card's code holds only `id`, which
-- is answered for approved hotels alone. Nothing about any guest.
CREATE TABLE IF NOT EXISTS hotels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  km REAL NOT NULL,
  mode TEXT NOT NULL,
  address TEXT,
  email TEXT NOT NULL,
  lang TEXT,
  status TEXT NOT NULL,
  how TEXT,
  code_hash TEXT,
  code_expires INTEGER NOT NULL DEFAULT 0,
  code_tries INTEGER NOT NULL DEFAULT 0,
  key_hash TEXT NOT NULL DEFAULT '',
  admin_hash TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  decided INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS hotels_email ON hotels (email);

-- "No route here" (failures.js): a place where planning failed, sent only when a runner taps
-- to send it. The place to about a hundred metres, what was asked for, what the planner said,
-- the app's build. No account, no name, nothing typed. Kept ninety days.
CREATE TABLE IF NOT EXISTS failures (
  at INTEGER NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  km REAL NOT NULL DEFAULT 0,
  mode TEXT,
  shape TEXT,
  prefs TEXT,
  reason TEXT,
  build TEXT,
  lang TEXT
);
CREATE INDEX IF NOT EXISTS failures_at ON failures (at);

-- "Where locals run" (locals.js): a count per square of ground (about twenty metres a side)
-- of how many added runs crossed it. No run, no runner, no time of day: counts only.
CREATE TABLE IF NOT EXISTS heat (
  cell TEXT PRIMARY KEY,
  lat5 INTEGER NOT NULL,
  lon5 INTEGER NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS heat_place ON heat (lat5, lon5);
