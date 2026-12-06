// The world's cities and towns, on the phone: the names and positions of some 130,000
// places, so that the search box finds "Haifa", "Lisbon" or "Zermatt" with no search service
// and no connection at all. On Dec 4, 2026 the search service failed for an evening and not
// even a city could be found; a city is now never out of reach. Streets still need the
// service, or the map already loaded.
//
// How deep it goes is Uri's choice (Dec 6, 2026): every town of 1,000 people or more in
// Europe and the Americas, every town, village and named quarter of Israel, and the cities
// of 15,000 or more in the rest of the world. The lists are made from GeoNames
// (geonames.org, CC BY 4.0) by data/make-cities.mjs, which says what each line holds. They
// are two files, read in turn the first time a search box is used: the cities of 15,000
// people or more first (a third of a megabyte on the wire, so the well-known names are
// there within a moment), then the smaller towns.
//
// 130,000 places are kept as two flat lists of strings (the lines as written, and each
// line's names as they are compared), not as 130,000 objects: a tenth of the memory, and a
// letter typed is two substring tests a place.

import { haversine } from './geo.js';

const CITY_FILES = ['data/cities.txt', 'data/towns.txt'];
// A city this near the runner comes before a far bigger one far away: typed in Tel Aviv,
// "ra" is Ramat Gan before Rawalpindi.
const CITY_NEAR_M = 150000;
const CITY_NEAR_WEIGHT = 0.002;
// How many lines are made ready in one go before the page gets a turn: the smaller towns
// come in while the runner may already be typing.
const CITY_SLICE = 20000;

let cityLines = []; // 'name<tab>lat<tab>lon<tab>Hebrew name<tab>other;names', the biggest place first
let cityKeys = []; // per line: a tab, then every name it is found by, tabs between them, as cityPlainText writes them
let cityLoading = null; // { first, all }: the reading under way
let cityFilesIn = 0; // how many of the files are in

// Letters that are their own letter, not a letter with a mark, so stripping marks leaves them.
const CITY_LETTERS = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', ı: 'i', þ: 'th' };
// A text as its names are compared: small letters, without accents, Hebrew vowel points,
// apostrophes or full stops, a hyphen as a space. Tabs and line ends are left as they are.
const cityPlainText = (s) => s
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f\u0591-\u05c7]/g, '')
  .replace(/[łøđðßæœıþ]/g, (c) => CITY_LETTERS[c])
  .replace(/['’‘`ʻʿʾ׳.]/g, '')
  .replace(/[ \u00a0\u05be–-]+/g, ' ');
/**
 * One name as it is compared: "Kraków", "Giv'at Shmuel" and "Tel Aviv-Yafo" are found by
 * "krakow", "givat shmuel" and "tel aviv yafo".
 */
export const cityPlain = (s) => cityPlainText(String(s || '')).replace(/\s+/g, ' ').trim();

// Takes in lines of a list file (see data/make-cities.mjs), after those already held.
function addCityLines(lines) {
  const plain = cityPlainText(lines.join('\n')).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const [name, , , local, also] = plain[i].split('\t');
    cityLines.push(lines[i]);
    cityKeys.push(`\t${name.trim()}${local ? `\t${local.trim()}` : ''}${also ? `\t${also.split(';').map((n) => n.trim()).join('\t')}` : ''}`);
  }
}
// The lines of a list file worth keeping: a name and a position.
const cityFileLines = (text) => String(text || '').split('\n').filter((l) => l && l[0] !== '#' && /^[^\t]+\t-?[\d.]+\t-?[\d.]+(\t|$)/.test(l));

/** Are there cities in memory (the first file at least)? */
export const citiesReady = () => cityLines.length > 0;
/** How many places are in memory. */
export const cityCount = () => cityLines.length;

/**
 * Reads the lists (each file once). Resolves true when the first, the bigger cities, is in
 * (with `all`: when every file is); the smaller towns follow by themselves. Resolves false
 * when it could not be had (the page opened as a file, a first visit with no connection):
 * the search box then simply has no rows from it, and the next call reads what is missing.
 */
export function loadCities({ fetchImpl = fetch, files = CITY_FILES, all = false } = {}) {
  if (cityFilesIn >= files.length) return Promise.resolve(true);
  if (!cityLoading) {
    const read = async (url) => {
      const res = await fetchImpl(url);
      if (!res.ok) throw new Error(res.status);
      const lines = cityFileLines(await res.text());
      if (!lines.length) throw new Error('empty');
      for (let from = 0; from < lines.length; from += CITY_SLICE) {
        addCityLines(lines.slice(from, from + CITY_SLICE));
        await new Promise((r) => setTimeout(r, 0));
      }
      cityFilesIn++;
    };
    // The files in their order, which is the ranking: the next is read only after the one before it.
    const first = cityFilesIn ? Promise.resolve() : read(files[0]);
    const rest = first.then(async () => { while (cityFilesIn < files.length) await read(files[cityFilesIn]); });
    cityLoading = { first: first.then(() => true, () => false), all: rest.then(() => true, () => false) };
    cityLoading.all.then(() => { cityLoading = null; });
  }
  return all ? cityLoading.all : cityLoading.first;
}

/** For the tests: the lists replaced by the lines of this text (or emptied). */
export function setCities(text) {
  cityLines = [];
  cityKeys = [];
  cityLoading = null;
  cityFilesIn = text ? CITY_FILES.length : 0;
  if (text) addCityLines(cityFileLines(text));
}

/**
 * The places whose name begins with what was typed (or has a word that does), in any of
 * the names they are known by. A name that begins with it comes before one that only has
 * such a word; then the places near `near` ([lat, lon]), then the bigger before the
 * smaller. Two places of one name are offered once, the first of them. Returns
 * [{ name, local, lat, lon }] (`local`: the name in Hebrew, for a place of Israel), at
 * most `limit`.
 */
export function citiesNamed(text, { near = null, limit = 3 } = {}) {
  const q = cityPlain(text);
  if (q.length < 2 || !cityKeys.length) return [];
  const begins = '\t' + q;
  const word = ' ' + q;
  const hits = [];
  for (let i = 0; i < cityKeys.length; i++) {
    const k = cityKeys[i];
    const match = k.includes(begins) ? 2 : k.includes(word) ? 1 : 0;
    if (!match) continue;
    const [name, lat, lon, local = ''] = cityLines[i].split('\t');
    const close = near && haversine(near[0], near[1], +lat, +lon) < CITY_NEAR_M;
    hits.push({ name, local, lat: +lat, lon: +lon, match, order: close ? i * CITY_NEAR_WEIGHT : i });
  }
  hits.sort((a, b) => b.match - a.match || a.order - b.order);
  const out = [];
  for (const h of hits) {
    if (out.some((o) => o.name === h.name)) continue;
    out.push({ name: h.name, local: h.local, lat: h.lat, lon: h.lon });
    if (out.length >= limit) break;
  }
  return out;
}
