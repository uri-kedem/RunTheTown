// The Hebrew interface: the table, the templates, and that the page has no text left behind.
// Run: node tests/test-i18n.mjs
import { readFileSync } from 'node:fs';
import { tr, setLanguage, currentLanguage, fillText, HE_TEXT, LANGUAGES, teachLocalForm } from '../js/i18n.js';
import { cueAction, distText, paceText } from '../js/navigation.js';

let failures = 0;
const check = (cond, msg) => { console.log(`  ${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) failures++; };
const HEBREW = /[֐-׿]/;

// English is the code's own language: nothing changes while it is on.
check(currentLanguage() === 'en' && tr('No runs yet') === 'No runs yet' && tr('In 300 meters, turn left') === 'In 300 meters, turn left', 'English: texts pass through untouched');
setLanguage('xx');
check(currentLanguage() === 'en', 'an unknown language falls back to English');

setLanguage('he');
check(tr('No runs yet') === 'עדיין אין ריצות', 'a fixed text is looked up');
check(tr('Something nobody translated') === 'Something nobody translated', 'a missing text stays English, no error');
check(tr('  My runs\n  ') === '  הריצות שלי\n  ', 'the spaces around a text are kept');
check(tr(null) === null && tr('') === '' && tr('12:30') === '12:30', 'nothing to translate in empty text or bare numbers');

// Templates: the pieces are translated on their own.
check(tr('In 300 meters, turn left') === 'בעוד 300 מטר, פנה שמאלה', 'a spoken turn with its distance');
check(tr('bear right') === tr('Bear right') && tr('bear right') !== 'bear right' && tr('turn left') === 'פנה שמאלה', 'a direction chained after another ("…, then bear right") is Hebrew too, though it begins with a small letter');
check(tr('something nobody translated') === 'something nobody translated', 'and a text nobody translated still stays as it is');
check(tr('2 traffic lights · 1 road crossing') === '2 רמזורים · חציית כביש אחת', 'a number template does not swallow the text before it');
check(tr('Out & back through the green to the southwest') === 'הלוך ושוב דרך הירוק לכיוון דרום-מערב', 'a route name with its direction');
check(tr('Hilly city loop to the north-northeast') === 'סיבוב עירוני הררי לכיוון צפון-צפון-מזרח', 'a hilly loop (lower-case theme) with a fine direction');
check(tr('Laps at Central Stadium') === 'הקפות: Central Stadium', 'a place name in Latin letters is not glued to a Hebrew prefix');
// Routes named for a place on the map: the place stays as the map writes it, and no Hebrew
// prefix is glued to it ("to" is "עד", "past" is "על פני").
check(tr('Along the sea to Tel-Aviv Marina and back') === 'לאורך הים עד Tel-Aviv Marina וחזרה', 'an out-and-back along the sea to a place');
check(tr('Along the sea past Tel-Aviv Marina and back') === 'לאורך הים על פני Tel-Aviv Marina וחזרה', '... and past a place');
check(tr('Along the Spree to Kleiner Tiergarten and back') === 'לאורך Spree עד Kleiner Tiergarten וחזרה' && tr('Along Lake Bled to Velika Zaka and back') === 'לאורך Lake Bled עד Velika Zaka וחזרה', 'along a river (the English article is dropped) and along a lake, to a place');
check(tr('Along the Landwehrkanal and back') === 'לאורך Landwehrkanal וחזרה' && tr('Along La Seine and back') === 'לאורך La Seine וחזרה' && tr('Through Hyde Park and back') === 'דרך Hyde Park וחזרה', 'along a water or through a park, and back');
check(tr('Through Yehushua Gardens to Hill Garden and back') === 'דרך Yehushua Gardens עד Hill Garden וחזרה' && tr('Through the green past Parque Florestal de Monsanto and back') === 'דרך הירוק על פני Parque Florestal de Monsanto וחזרה', 'through a park, or through the green, to and past a place');
check(tr('Out & back to Old Mill') === 'הלוך ושוב עד Old Mill' && tr('Sightseeing out & back past City Museum') === 'הלוך ושוב עם סיור על פני City Museum', 'a plain out-and-back and a tour');
// Several out-and-backs on one promenade: both far ends, "both ways", "twice", and the card line.
check(tr('Along the sea to Jaffa Port and to Tel-Aviv Port and back') === 'לאורך הים עד Jaffa Port ועד Tel-Aviv Port וחזרה' && tr('Along the sea past Jaffa Port and to Tel-Aviv Port and back') === 'לאורך הים על פני Jaffa Port ועד Tel-Aviv Port וחזרה', 'two out-and-backs: both far ends');
check(tr('Along the Nahal Yarkon to Charles Clore Park and past Yehushua Gardens and back') === 'לאורך Nahal Yarkon עד Charles Clore Park ועל פני Yehushua Gardens וחזרה' && tr('Through Hyde Park to Speakers Corner and to Round Pond and back') === 'דרך Hyde Park עד Speakers Corner ועד Round Pond וחזרה' && tr('Out & back to Old Mill and to New Mill') === 'הלוך ושוב עד Old Mill ועד New Mill', '... along a named water, through a named park, and plain');
check(tr('Out & back along the sea, both ways') === 'הלוך ושוב לאורך הים, לשני הכיוונים' && tr('Along the Spree and back, both ways') === 'לאורך Spree וחזרה, לשני הכיוונים', 'two out-and-backs the map names no place for: both ways');
check(tr('Along the sea to Tel-Aviv Marina and back, twice') === 'לאורך הים עד Tel-Aviv Marina וחזרה, פעמיים' && tr('Out & back to Old Mill, 3 times') === 'הלוך ושוב עד Old Mill, 3 פעמים' && tr('Out & back along the sea to the north, twice') === 'הלוך ושוב לאורך הים לכיוון צפון, פעמיים', 'one out-and-back run again: twice, 3 times');
check(tr('Turns around at 8.5 km and 18.5 km') === 'סיבובי פרסה אחרי 8.5 ק"מ ואחרי 18.5 ק"מ' && tr('Turns around 4 times: first at 5.5 km, then every 7.0 km') === '4 סיבובי פרסה: הראשון אחרי 5.5 ק"מ, ואז כל 7.0 ק"מ', 'the card line of the turnarounds');
check(tr('Loop through Hyde Park') === 'סיבוב דרך Hyde Park' && tr('Hilly loop along the Spree') === 'סיבוב הררי לאורך Spree' && tr('Loop around Lake Bled') === 'סיבוב סביב Lake Bled', 'a loop through a park, along a river, around a lake');
check(tr('Seaside loop to Tel-Aviv Marina') === 'סיבוב לחוף הים עד Tel-Aviv Marina' && tr('Quiet streets loop past City Museum') === 'סיבוב ברחובות שקטים על פני City Museum' && tr('Hilly park loop along La Seine') === 'סיבוב הררי בפארק לאורך La Seine' && tr('Sightseeing loop to Old Bridge Monument') === 'סיבוב סיור עד Old Bridge Monument', 'a loop that keeps its theme and adds the place');
check(tr('Loop along the Spree (north)') === 'סיבוב לאורך Spree (צפון)' && tr('Loop along the Spree (south-southwest)') === 'סיבוב לאורך Spree (דרום-דרום-מערב)' && tr('Park loop to the north (alt)') === 'סיבוב בפארק לכיוון צפון (חלופה)', 'a second route of the same name says where it heads, or that it is another way');
check(tr('Seaside loop to the southwest') === 'סיבוב לחוף הים לכיוון דרום-מערב' && tr('Out & back along the sea to the north') === 'הלוך ושוב לאורך הים לכיוון צפון' && tr('Quiet streets loop to the north') === 'סיבוב ברחובות שקטים לכיוון צפון' && tr('Out & back to the west') === 'הלוך ושוב לכיוון מערב' && tr('Hilly quiet streets loop to the east-southeast') === 'סיבוב הררי ברחובות שקטים לכיוון מזרח-דרום-מזרח', 'the compass names read as before: "the north" is never taken for a place');
// The place as it is written locally: the app tells the translator the second form of the name.
check(tr('Along the sea to Charles Clore Park and back') === 'לאורך הים עד Charles Clore Park וחזרה', 'before it is told, the English place stands');
teachLocalForm('Along the sea to Charles Clore Park and back', "Along the sea to פארק צ'ארלס קלור and back");
teachLocalForm('Loop along the Nahal Yarkon (north)', 'Loop along the נחל ירקון (north)');
check(tr('Along the sea to Charles Clore Park and back') === "לאורך הים עד פארק צ'ארלס קלור וחזרה" && tr('Loop along the Nahal Yarkon (north)') === 'סיבוב לאורך נחל ירקון (צפון)', 'once told, the Hebrew name carries the place as written locally');
check(tr('What went wrong with “Along the sea to Charles Clore Park and back”?').includes("פארק צ'ארלס קלור"), 'also inside another sentence of the page');
setLanguage('en');
check(tr('Along the sea to Charles Clore Park and back') === 'Along the sea to Charles Clore Park and back', 'and in English the name is the English one');
setLanguage('he');
check(tr('4 laps of the 400 m track · 2.2 km to get there and back the same way · 6.2 km in total').startsWith('4 הקפות של מסלול 400 מ׳ · 2.2 ק"מ'), 'a long card line, piece by piece');
check(tr('1–42.2 km') === '⁦1–42.2⁩ ק"מ', 'a range of numbers is kept left to right inside the Hebrew');
check(tr('Run finished. 5.0 kilometers in 25 minutes. Average pace 5 minutes per kilometer.') === 'הריצה הסתיימה. 5.0 קילומטר ב-25 דקות. קצב ממוצע 5 דקות לקילומטר.', 'the end-of-run summary');
check(tr('Starting your 5.0 kilometer run. ') === 'מתחילים ריצה של 5.0 קילומטר. ', 'a spoken part keeps its trailing space');
check(tr(' onto ') === ' לרחוב ' && tr('On your left: ') === 'משמאלך: ', 'the small joining parts of a sentence');
check(fillText('{a} of {b}', { a: 1, b: 2 }) === '1 of 2', 'fillText puts values into placeholders');

// Everything the navigator can say or show comes out in Hebrew.
{
  const cues = [
    { type: 'turn', dir: 'left' }, { type: 'turn', dir: 'right' }, { type: 'slight', dir: 'left' }, { type: 'slight', dir: 'right' },
    { type: 'sharp', dir: 'left' }, { type: 'sharp', dir: 'right' }, { type: 'uturn' }, { type: 'arrive' }, { type: 'lap', lap: 2, laps: 5 },
    ...['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'].map((compass) => ({ type: 'depart', compass })),
  ];
  const left = cues.map(cueAction).filter((a) => !HEBREW.test(tr(a)));
  check(left.length === 0, `every banner instruction has Hebrew (${left.join(', ') || 'all'})`);
  const dists = [40, 150, 300, 950, 1200, 5400].flatMap((m) => [distText(m, 'km'), distText(m, 'mi')]);
  const leftD = dists.filter((d) => !HEBREW.test(tr(d)));
  check(leftD.length === 0, `every spoken distance has Hebrew (${leftD.join(', ') || 'all'})`);
  const paces = [300, 332, 420].flatMap((s) => [paceText(s, 'km'), paceText(s, 'mi')]);
  check(paces.every((p) => HEBREW.test(tr(p))), 'every spoken pace has Hebrew');
}

// The page: every text and label in index.html has Hebrew (names of services and the like excepted).
{
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const body = html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, '<i></i>').replace(/<!--[\s\S]*?-->/g, '');
  const decode = (s) => s.replace(/&amp;/g, '&').replace(/&copy;/g, '©').replace(/&rsquo;/g, '’').replace(/&mdash;/g, '—').replace(/&times;/g, '×').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const texts = new Set();
  for (const m of body.matchAll(/>([^<>]+)</g)) { const t = decode(m[1]).replace(/\s+/g, ' ').trim(); if (/[A-Za-z]{2,}/.test(t)) texts.add(t); }
  for (const m of body.matchAll(/(?:placeholder|aria-label|title)="([^"]+)"/g)) { const t = decode(m[1]).trim(); if (/[A-Za-z]{2,}/.test(t)) texts.add(t); }
  // Proper names, version stamps and the units inside number fields stay as they are.
  const AS_IS = /^(RunTheTown|OpenStreetMap|OpenFreeMap|Cloudflare|Photon \(komoot\)|Nominatim|GeoNames|Geoapify|name@yourhotel\.com|Overpass API|Wikidata|Open-Meteo|AWS Terrain Tiles|Microsoft Planetary Computer|Safari|English|Android \(Chrome\)|DEMO ×\d+|[0-9a-f]{8}|עברית|Apple Watch)$/;
  const missing = [...texts].filter((t) => !AS_IS.test(t) && !HEBREW.test(tr(t)));
  for (const t of missing) console.log(`    no Hebrew for: ${JSON.stringify(t.slice(0, 100))}`);
  check(texts.size > 150 && missing.length === 0, `all ${texts.size} texts of the page have Hebrew (${missing.length} missing)`);
}

// The cover's button and its second line are Uri's words (Dec 24, 2026): the button opens the
// planner and starts no run, and the line must not promise every city. A text is looked up by
// its English, so one changed on the page alone would quietly show English in five languages.
{
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const button = html.match(/<span class="mode-cta">([^<]+)<\/span>/)?.[1];
  const perks = [...(html.match(/<ul class="perks">([\s\S]*?)<\/ul>/)?.[1] || '').matchAll(/<\/svg>([^<]+)<\/li>/g)].map((m) => m[1]);
  check(button === 'Plan my run' && perks[1] === 'Cities worldwide', `the cover's button and second line, in English (${button} / ${perks[1]})`);
  // What a phone or a computer shows for the installed website: the same promise (Uri, Dec 25, 2026).
  const { description } = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  check(description.startsWith('Running routes in cities worldwide: ') && !/(any|every) city/i.test(description), `the installed website's description promises the same ("${description.slice(0, 34)}…")`);
  // The Hebrew button is a noun and addresses nobody (Uri, Dec 26, 2026).
  check(tr('Plan my run') === 'תכנון ריצה' && tr('Cities worldwide') === 'בערים בכל העולם', 'and in Hebrew');
  const english = [], old = [];
  for (const l of LANGUAGES.filter((x) => x !== 'en')) {
    setLanguage(l);
    for (const t of ['Plan my run', 'Cities worldwide']) if (tr(t) === t) english.push(`${l}: ${t}`);
    for (const t of ['Start Run', 'Any city worldwide']) if (tr(t) !== t) old.push(`${l}: ${t}`);
  }
  setLanguage('he');
  check(english.length === 0, `both have words of their own in every language (${english.join(', ') || 'all'})`);
  check(old.length === 0, `and the two texts they replaced are in no table (${old.join(', ') || 'none'})`);
}

// The table itself: Hebrew on the right-hand side, placeholders carried over.
{
  const bad = Object.entries(HE_TEXT).filter(([en, he]) => {
    const want = [...en.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]);
    const got = new Set([...he.matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]));
    const extra = [...got].filter((k) => !want.includes(k));
    return extra.length > 0 || (!HEBREW.test(he) && he !== en && !/^[\s\S]*\{/.test(he));
  });
  for (const [en] of bad.slice(0, 10)) console.log(`    suspicious entry: ${JSON.stringify(en.slice(0, 80))}`);
  check(bad.length === 0, `the ${Object.keys(HE_TEXT).length} entries are well formed (${bad.length} suspicious)`);
}

console.log(failures ? `\n${failures} FAILED` : '\nAll i18n tests passed');
process.exit(failures ? 1 : 0);
