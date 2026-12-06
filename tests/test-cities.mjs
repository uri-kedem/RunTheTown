// The lists of cities and towns the app carries (data/cities.txt, data/towns.txt, js/cities.js):
// what the search box answers from with no search service. The real files are read, so a
// list made again by data/make-cities.mjs is checked as it will ship.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cityPlain, citiesNamed, setCities, loadCities, citiesReady, cityCount } from '../js/cities.js';

let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const cities = read('data/cities.txt');
const towns = read('data/towns.txt');
const TEL_AVIV = [32.08, 34.78];
const BERLIN = [52.52, 13.4];
const names = (q, near = null, limit = 3) => citiesNamed(q, { near, limit }).map((c) => c.name);

// The files themselves.
{
  const lines = (t) => t.split('\n').filter((l) => l && l[0] !== '#');
  const [big, small] = [lines(cities), lines(towns)];
  check(big.length > 30000 && small.length > 90000, `the lists hold the cities and the smaller towns (${big.length} and ${small.length} places)`);
  check(cities.length < 1.2e6 && towns.length < 3.5e6, `and stay small enough to carry (${Math.round(cities.length / 1024)} KB and ${Math.round(towns.length / 1024)} KB)`);
  const bad = [...big, ...small].filter((l) => { const [name, lat, lon] = l.split('\t'); return !name || !lat || !lon || !(Math.abs(+lat) <= 90) || !(Math.abs(+lon) <= 180); });
  check(bad.length === 0, `every line is a name and a position on the globe (${bad.length} are not)`);
  const credit = /GeoNames \(geonames\.org\), CC BY 4\.0/;
  check(credit.test(cities.split('\n')[0]) && credit.test(towns.split('\n')[0]), 'each file says where it comes from and under which licence');
  check(big[0].startsWith('Shanghai\t') && big.findIndex((l) => l.startsWith('London\t')) < 100, 'the biggest come first: the order of the lines is the ranking');
}

// Names as they are compared.
{
  check(cityPlain('Kraków') === 'krakow' && cityPlain('Łódź') === 'lodz' && cityPlain('São Paulo') === 'sao paulo', 'accents and marked letters do not matter');
  check(cityPlain("Giv'at Shmuel") === 'givat shmuel' && cityPlain('Tel Aviv-Yafo') === 'tel aviv yafo' && cityPlain('St. Petersburg') === 'st petersburg', 'nor do apostrophes, hyphens and full stops');
  check(cityPlain('יְרוּשָׁלַיִם') === 'ירושלים', 'Hebrew is compared without its vowel points');
}

setCities(cities + towns);
check(citiesReady() && cityCount() > 120000, `the lists are read (${cityCount()} places)`);

// The cities everyone knows.
{
  check(names('lond')[0] === 'London' && names('par')[0] === 'Paris' && names('rome')[0] === 'Rome' && names('berl')[0] === 'Berlin' && names('lisb')[0] === 'Lisbon', 'a well-known city is found from its first letters, the big one before its namesakes');
  check(names('new y')[0] === 'New York City' && names('sao p')[0] === 'São Paulo' && names('lodz')[0] === 'Łódź' && names('st pet')[0] === 'Saint Petersburg', 'typed plainly, a name with marks or an abbreviation is found');
  check(names('cologne')[0] === 'Cologne' && names('koln')[0] === 'Cologne' && names('sevil')[0] === 'Seville' && names('brug')[0] === 'Bruges', 'a city GeoNames lists under its local name is shown by its English one, and found by both');
  check(names('kiev')[0] === 'Kyiv' && names('bombay')[0] === 'Mumbai' && names('cracow')[0] === 'Kraków', 'an older name finds the city under today\'s name');
  check(names('york')[0] === 'York', 'a name that begins with what was typed comes before one that only has the word');
  check(names('cambridge').filter((n) => n === 'Cambridge').length === 1, 'two cities of one name are offered once');
  check(names('zz').length === 0 && names('x').length === 0 && names('').length === 0, 'nothing fits, or one letter: no rows');
  const lisbon = citiesNamed('lisbon')[0];
  check(Math.abs(lisbon.lat - 38.72) < 0.05 && Math.abs(lisbon.lon + 9.14) < 0.05, 'a row carries the place of the city');
}

// Europe and the Americas: down to a small town.
{
  check(names('zerm')[0] === 'Zermatt' && names('chamon')[0] === 'Chamonix-Mont-Blanc' && names('positano')[0] === 'Positano' && names('interlak')[0] === 'Interlaken', 'a small town of Europe is found (Zermatt, Chamonix, Positano, Interlaken)');
  check(names('banff')[0] === 'Banff' && names('aspen').includes('Aspen') && names('ushu')[0] === 'Ushuaia' && names('paraty').includes('Paraty'), 'and of the Americas (Banff, Aspen, Ushuaia, Paraty)');
}

// Israel: every town, in English as people write it and in Hebrew.
{
  const first = (q) => citiesNamed(q, { near: TEL_AVIV })[0] || {};
  check(first('hai').name === 'Haifa' && first('hai').local === 'חיפה' && first('je').name === 'Jerusalem' && first('tel a').name === 'Tel Aviv', 'an Israeli city comes with its Hebrew name');
  check(first('petach').name === 'Petah Tikva' && first("be'er sh").name === 'Beersheba' && first('rishon lez').name === 'Rishon LeZion' && first('zichron').name === "Zikhron Ya'aqov" && first('akko').name === 'Acre', "and answers to the everyday spellings (Petach, Be'er Sheva, Zichron, Akko)");
  check(first('חיפ').name === 'Haifa' && first('תל א').name === 'Tel Aviv' && first('ירוש').name === 'Jerusalem' && first('באר ש').name === 'Beersheba', 'typed in Hebrew it is found too');
  check(first('kfar mas').name === 'Kfar Masaryk' && first('יטבתה').name === 'Yotvata' && first('mitzpe r').name === 'Mitzpe Ramon' && first('קיסר').name === 'Caesarea', 'so are a kibbutz and a small town');
  check(first('florentin').name === 'Florentin' && first('רמת אביב').local === 'רמת אביב', 'and a named quarter of a city');
  check(first('פריז').name === 'Paris' && first('לונדון').name === 'London' && first('ברלין').name === 'Berlin' && first('איסטנבול').name === 'Istanbul', 'a city abroad is found by its Hebrew name as well');
}

// Near the runner first.
{
  check(names('ra', TEL_AVIV)[0] === 'Ramat Gan' && names('ra', null)[0] !== 'Ramat Gan', 'a town near the runner comes before a bigger one far away');
  check(names('pots', BERLIN)[0] === 'Potsdam' && names('lon', TEL_AVIV)[0] === 'London', 'and a far city is still found when nothing near fits better');
}

// Reading the files: the cities first, the towns after them; a file that fails is read on the next call.
{
  setCities('');
  check(!citiesReady() && names('lond').length === 0, 'before the lists are read there are simply no rows');
  let down = new Set(['data/towns.txt']);
  const got = [];
  const reader = async (url) => { got.push(url); return down.has(url) ? new Response('gone', { status: 503 }) : new Response(url === 'data/cities.txt' ? cities : towns); };
  const files = ['data/cities.txt', 'data/towns.txt'];
  const firstIn = await loadCities({ fetchImpl: reader, files });
  check(firstIn === true && names('lond')[0] === 'London', 'the cities are there as soon as the first file is in');
  const allIn = await loadCities({ fetchImpl: reader, files, all: true });
  const held = cityCount();
  check(allIn === false && held > 30000 && held < 40000 && names('zerm').length === 0, 'the towns could not be had: the cities stay, the towns are missing');
  down = new Set();
  const again = await loadCities({ fetchImpl: reader, files, all: true });
  check(again === true && cityCount() > 120000 && names('zerm')[0] === 'Zermatt', 'the next call reads what is missing');
  check(got.filter((u) => u === 'data/cities.txt').length === 1, 'and does not read the cities a second time');
  const before = got.length;
  await loadCities({ fetchImpl: reader, files, all: true });
  check(got.length === before, 'once both are in nothing is read again');
  setCities('');
  down = new Set(files);
  check((await loadCities({ fetchImpl: reader, files })) === false && !citiesReady(), 'no connection on a first visit: no list, and no error');
  setCities('');
}

// The page keeps a list across builds (sw.js), run here with stand-ins for the browser:
// caches by name, and a network that counts.
{
  const stores = new Map();
  const open = async (name) => {
    const kept = stores.get(name) || stores.set(name, new Map()).get(name);
    const path = (u) => new URL(u).pathname;
    return {
      match: async (req, { ignoreSearch = false } = {}) => { for (const [u, res] of kept) if (u === req.url || (ignoreSearch && path(u) === path(req.url))) return res.clone(); },
      put: async (req, res) => { kept.set(req.url, res); },
      keys: async () => [...kept.keys()].map((u) => new Request(u)),
      delete: async (req) => kept.delete(req.url),
      add: async () => {},
    };
  };
  const handlers = {};
  let online = true;
  const network = [];
  const context = vm.createContext({
    self: { addEventListener: (type, fn) => { handlers[type] = fn; }, location: { origin: 'https://runthetown.app' }, skipWaiting: () => {}, clients: { claim: async () => {} } },
    caches: { open, keys: async () => [...stores.keys()], delete: async (name) => stores.delete(name), match: async () => undefined },
    fetch: async (req) => { if (!online) throw new TypeError('offline'); network.push(req.url); return new Response(`list ${req.url}`); },
    URL, Request, Response, console, Promise,
  });
  vm.runInContext(read('sw.js'), context);
  const ask = async (url) => { let answer; handlers.fetch({ request: new Request(url), respondWith: (p) => { answer = p; } }); return answer ? (await answer).text() : null; };
  const v1 = 'https://runthetown.app/data/cities.txt?v=11111111';
  const v2 = 'https://runthetown.app/data/cities.txt?v=22222222';
  await ask(v1);
  await ask(v1);
  check(network.length === 1, 'a list is fetched once and then answered from the phone');
  // A new build: the caches of older builds go, the lists stay.
  stores.set('rtt-shell-oldbuild', new Map());
  let done;
  handlers.activate({ waitUntil: (p) => { done = p; } });
  await done;
  check(!stores.has('rtt-shell-oldbuild') && stores.get('rtt-data')?.has(v1), "a new build clears the old build's files and keeps the lists");
  await ask(v1);
  check(network.length === 1, 'so the same list is not fetched again after an update');
  online = false;
  check((await ask(v2)) === `list ${v1}`, 'a new list asked for with no connection: the older one answers');
  online = true;
  check((await ask(v2)) === `list ${v2}` && network.length === 2, 'a new list is fetched once');
  await new Promise((r) => setTimeout(r, 0));
  check(stores.get('rtt-data').has(v2) && !stores.get('rtt-data').has(v1), 'and the older copy is dropped');
}

console.log(failures ? `\n${failures} FAILED` : '\nAll city-list tests passed');
process.exit(failures ? 1 : 0);
