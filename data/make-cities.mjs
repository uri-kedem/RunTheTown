#!/usr/bin/env node
// Makes data/cities.txt and data/towns.txt, the lists of cities and towns the search box
// answers from with no search service (js/cities.js), out of four files of GeoNames
// (geonames.org, CC BY 4.0):
//
//   https://download.geonames.org/export/dump/cities1000.zip         every place of 1,000 people or more, and every seat of a district
//   https://download.geonames.org/export/dump/countryInfo.txt        which continent a country is on
//   https://download.geonames.org/export/dump/IL.zip                 every place of Israel, down to the smallest
//   https://download.geonames.org/export/dump/alternatenames/IL.zip  the names of Israel's places, each with its language
//
// Run (after unzipping; the two IL.txt are different files):
//   node data/make-cities.mjs <cities1000.txt> <countryInfo.txt> <IL.txt of the dump> <IL.txt of alternatenames>
// It is not part of node build.mjs: the list changes slowly, and is made again by hand.
//
// How deep the list goes (Uri, Dec 6, 2026: "concentrate on Europe, North & South America
// and Israel"): in Europe and the Americas every town of 1,000 people or more; in Israel
// every town, village, kibbutz and named quarter the map has a Hebrew name for; in the rest
// of the world the cities of 15,000 people or more, the capitals and the regional capitals.
//
// cities.txt holds the places of 15,000 people or more and towns.txt the smaller ones, so
// the app has the well-known names after the first, smaller file. One line per place, the
// biggest first (the order is the ranking: no population is kept), tab-separated:
//   name   latitude   longitude   the name in Hebrew (places of Israel only)   other names it is found by, ';' between them
// The other names are never shown, only matched: the English name where GeoNames keeps the
// local one ("Cologne" for Köln, from the short list below), other spellings of an Israeli
// town ("Be'er Sheva", "Petach Tikva"), and a city's names in Hebrew letters, so that a
// runner typing in Hebrew finds Paris and Berlin as well.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cityPlain } from '../js/cities.js';

const [placesFile, countriesFile, israelFile, israelNamesFile] = process.argv.slice(2);
if (!israelNamesFile) { console.error('usage: node data/make-cities.mjs <cities1000.txt> <countryInfo.txt> <IL.txt of the dump> <IL.txt of alternatenames>'); process.exit(1); }

// The continents where the list goes down to towns of 1,000 people (GeoNames' codes: North
// America there includes Central America and the Caribbean).
const DEEP = new Set(['EU', 'NA', 'SA']);
const WORLD_FLOOR = 15000;
// A quarter of a city is listed from this size up (the city itself is always listed): in
// the deep continents, and everywhere else.
const QUARTER_FLOOR = { deep: 15000, world: 100000 };

// English names of well-known cities that GeoNames lists under their local name (and the
// odd Hebrew one it lacks). Each is given with the GeoNames name and country it belongs
// to, and the run fails when that city is not in the file, so a name can never be attached
// to the wrong place. Marked 'shown': the English name is today's name of the city in
// English and is what the row says ("Cologne", found by "Köln" as well); the others are
// older or rarer names, matched and never shown.
const ENGLISH = [
  ['Cologne', 'Köln', 'DE', 'shown'], ['Hanover', 'Hannover', 'DE', 'shown'], ['Brunswick', 'Braunschweig', 'DE'], ['Seville', 'Sevilla', 'ES', 'shown'],
  ['Saragossa', 'Zaragoza', 'ES'], ['Oporto', 'Porto', 'PT'], ['Ghent', 'Gent', 'BE', 'shown'], ['Bruges', 'Brugge', 'BE', 'shown'],
  ['Cracow', 'Kraków', 'PL'], ['Salonica', 'Thessaloníki', 'GR'], ['Lucerne', 'Luzern', 'CH', 'shown'], ['Berne', 'Bern', 'CH'],
  ['Marseilles', 'Marseille', 'FR'], ['Lyons', 'Lyon', 'FR'], ['Mecca', 'Makkah', 'SA', 'shown'], ['Bombay', 'Mumbai', 'IN'],
  ['Calcutta', 'Kolkata', 'IN'], ['Madras', 'Chennai', 'IN'], ['Bangalore', 'Bengaluru', 'IN'], ['Peking', 'Beijing', 'CN'],
  ['Saigon', 'Ho Chi Minh City', 'VN'], ['Rangoon', 'Yangon', 'MM'], ['Kiev', 'Kyiv', 'UA'], ['Odessa', 'Odesa', 'UA'],
  ['St Petersburg', 'Saint Petersburg', 'RU'], ['Marrakech', 'Marrakesh', 'MA'], ['Fez', 'Fes', 'MA'], ['Ulaanbaatar', 'Ulan Bator', 'MN'],
  ['Akko', 'Acre', 'IL'], ['Acco', 'Acre', 'IL'], ['Tzfat', 'Safed', 'IL'], ['Zefat', 'Safed', 'IL'], ['Tsfat', 'Safed', 'IL'],
  ['Yafo', 'Jaffa', 'IL'], ['Yaffo', 'Jaffa', 'IL'],
  // A Hebrew name GeoNames lacks for a city a runner from Israel is likely to look for.
  ['איסטנבול', 'Istanbul', 'TR'],
];
// Israeli cities whose preferred English name in GeoNames is not the one on road signs and maps.
const SHOWN = { 'Rishon LeZiyyon': 'Rishon LeZion', 'Bet Shemesh': 'Beit Shemesh' };

const HEBREW = /[\u05d0-\u05ea]/;
const POINTS = /[\u0591-\u05c7]/g; // Hebrew vowel points: a name is kept without them
const lines = (file) => readFileSync(file, 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('\t'));

const continent = new Map(lines(countriesFile).map((f) => [f[0], f[8]]));

// Israel's names by place: { en: [...], he: [...] }, the preferred name of each language first,
// without the historic ones (a few preferred names carry every mark at once, historic
// included: a preferred name is always kept).
const israel = new Map();
for (const f of lines(israelNamesFile)) {
  const [, id, lang, written, preferred, , , historic] = f;
  if ((lang !== 'en' && lang !== 'he') || (historic === '1' && preferred !== '1')) continue;
  if ((lang === 'he') !== HEBREW.test(written)) continue; // a transliteration filed under Hebrew, or the reverse
  const name = written.replace(POINTS, '');
  const of = israel.get(id) || israel.set(id, { en: [], he: [] }).get(id);
  if (preferred === '1') of[lang].unshift(name); else of[lang].push(name);
  if (preferred === '1') of[`${lang}Preferred`] = true;
}

// Kinds of place left out everywhere: those that are no longer lived in.
const GONE = new Set(['PPLH', 'PPLW', 'PPLQ', 'PPLCH']);
const CAPITALS = new Set(['PPLC', 'PPLA', 'PPLG']);
const place = (f) => ({ id: f[0], name: f[1], ascii: f[2], alternates: f[3] ? f[3].split(',') : [], lat: +f[4], lon: +f[5], code: f[7], country: f[8], population: +f[14] || 0, also: [], local: '' });
const cities = [];
const listed = new Set();
for (const f of lines(placesFile)) {
  const c = place(f);
  if (GONE.has(c.code)) continue;
  const deep = DEEP.has(continent.get(c.country));
  if (c.country === 'IL') { /* every one of them, and more from Israel's own file below */ }
  else if (c.code === 'PPLX') { if (c.population < (deep ? QUARTER_FLOOR.deep : QUARTER_FLOOR.world)) continue; }
  else if (!deep && c.population < WORLD_FLOOR && !CAPITALS.has(c.code)) continue;
  cities.push(c);
  listed.add(c.id);
}
// Israel's smaller places: a village, a kibbutz or a quarter of a town, when the map has a
// name for it in Hebrew (that is what tells a place people live in from a dot on an old map).
for (const f of lines(israelFile)) {
  const c = place(f);
  if (f[6] !== 'P' || GONE.has(c.code) || listed.has(c.id) || c.country !== 'IL') continue;
  if (!israel.get(c.id)?.he.length) continue;
  cities.push(c);
  listed.add(c.id);
}
cities.sort((a, b) => b.population - a.population || a.name.localeCompare(b.name));

// Other spellings of one name are kept when they begin like it: "Be'er Sheva" for Beersheba,
// not "Zion" for Jerusalem or the name of a quarter for its town.
const beginsLike = (a, b) => cityPlain(a).slice(0, 2) === cityPlain(b).slice(0, 2);
for (const c of cities) {
  if (c.country === 'IL') {
    const names = israel.get(c.id) || { en: [], he: [] };
    // GeoNames writes Israel's names in a scholar's transliteration (Petaẖ Tiqva, Reẖovot):
    // the English name it marks as preferred is shown instead, else the plain-letter one
    // (whose words GeoNames sometimes runs together: "KfarMasaryk").
    const preferred = names.enPreferred ? names.en[0] : (/[a-z][A-Z]/.test(c.ascii) ? '' : c.ascii) || c.name;
    const shown = (SHOWN[preferred] || preferred).replace(/[‘’`]/g, "'");
    if (shown !== preferred) c.also.push(preferred);
    // Hebrew is written in Latin letters more than one way, and a runner types the everyday
    // one: "Zichron Yaakov" and "Kiryat" for the map's "Zikhron Ya'aqov" and "Qiryat".
    const everyday = (n) => n.replace(/kh/gi, (m) => (m[0] === 'K' ? 'Ch' : 'ch')).replace(/q/g, 'k').replace(/Q/g, 'K').replace(/ts/gi, (m) => (m[0] === 'T' ? 'Tz' : 'tz'));
    c.also.push(everyday(shown), everyday(c.ascii));
    c.also.push(c.name, c.ascii, ...names.en.filter((n) => beginsLike(n, shown)));
    c.name = shown;
    // In Hebrew: the name marked as preferred, else the shortest (the others are longer
    // forms of it: "the new Ramat Aviv").
    if (names.he.length) c.local = names.hePreferred ? names.he[0] : names.he.slice().sort((a, b) => a.length - b.length)[0];
    c.also.push(...names.he.filter((n) => !c.local || beginsLike(n, c.local)));
  } else {
    if (cityPlain(c.ascii) !== cityPlain(c.name)) c.also.push(c.ascii);
    c.also.push(...c.alternates.filter((n) => HEBREW.test(n)).map((n) => n.replace(POINTS, '')));
  }
}
for (const [english, name, country, shown] of ENGLISH) {
  const city = cities.find((c) => c.country === country && (c.name === name || c.also.includes(name)));
  if (!city) { console.error(`make-cities: no city "${name}" (${country}) for the English name "${english}"`); process.exit(1); }
  if (shown) { city.also.unshift(city.name); city.name = english; } else city.also.push(english);
}

const out = cities.map((c) => {
  const seen = new Set([cityPlain(c.name), cityPlain(c.local)]);
  // Each other name once, however it is spelled; at most eight in Latin letters and four in Hebrew.
  const kept = { latin: 0, hebrew: 0 };
  const also = c.also.filter((n) => {
    const p = cityPlain(n);
    const script = HEBREW.test(n) ? 'hebrew' : 'latin';
    if (!p || seen.has(p) || /[;\t\n]/.test(n) || kept[script] >= (script === 'hebrew' ? 4 : 8)) return false;
    seen.add(p);
    kept[script]++;
    return true;
  });
  return [c.name, c.lat.toFixed(3), c.lon.toFixed(3), c.local, also.join(';')].join('\t').replace(/\t+$/, '');
});
const made = new Date().toISOString().slice(0, 10);
const here = dirname(fileURLToPath(import.meta.url));
const write = (file, title, rows) => {
  const text = `# ${title}, the biggest first. From GeoNames (geonames.org), CC BY 4.0. Made by data/make-cities.mjs on ${made}.\n${rows.join('\n')}\n`;
  writeFileSync(join(here, file), text);
  console.log(`wrote data/${file}: ${rows.length} places, ${Buffer.byteLength(text)} bytes`);
};
// Two files, read by the app one after the other: the cities first, then the smaller towns.
const split = cities.findIndex((c) => c.population < WORLD_FLOOR);
write('cities.txt', 'Cities of the world of 15,000 people or more', out.slice(0, split));
write('towns.txt', 'Smaller towns (Europe, the Americas, Israel) and the smaller capitals', out.slice(split));
const count = (test) => cities.filter(test).length;
console.log(`Israel ${count((c) => c.country === 'IL')}, Europe and the Americas ${count((c) => DEEP.has(continent.get(c.country)))}, elsewhere ${count((c) => c.country !== 'IL' && !DEEP.has(continent.get(c.country)))}`);
