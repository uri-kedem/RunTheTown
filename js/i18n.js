// The interface in Hebrew. The code keeps writing English; `tr(text)` gives the Hebrew for
// it when Hebrew is on, from the table below. Fixed texts are looked up as they are; texts
// with numbers or names in them match a template ("{n} running spots nearby") and the
// pieces caught are put into the Hebrew template (translated again on their own, so
// "300 meters" inside "In 300 meters, turn left" becomes Hebrew too). Anything missing from
// the table stays English, so a gap is never a crash, only an untranslated line.
//
// The page is translated in place: `applyLanguage()` goes over the text on the page (and the
// placeholder, aria-label and title attributes), and `watchLanguage()` does the same for
// every text the app writes later, so the rest of the code needs no change to speak Hebrew.
// The English is kept on each node, so switching back is exact.

//
// Since Dec 6, 2026 the same machinery carries more languages: each has a table of its own
// with the same keys as the Hebrew one (i18n-es.js, i18n-fr.js, i18n-de.js, i18n-pt.js), and
// `I18N_TABLES` below says which table a language reads. Only Hebrew is written right to left.

import { ES_TEXT } from './i18n-es.js';
import { FR_TEXT } from './i18n-fr.js';
import { DE_TEXT } from './i18n-de.js';
import { PT_TEXT } from './i18n-pt.js';

let uiLang = 'en';
export const LANGUAGES = ['en', 'he', 'es', 'fr', 'de', 'pt'];
/** Each language under its own name, for the Settings page. */
export const LANGUAGE_NAMES = { en: 'English', he: 'עברית', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português' };

export function currentLanguage() { return uiLang; }
export function setLanguage(l) { uiLang = LANGUAGES.includes(l) ? l : 'en'; }
export const isHebrew = () => uiLang === 'he';
// The table of the language that is on (null in English, which is what the code writes).
const i18nTable = () => I18N_TABLES[uiLang] || null;

// ---- The table: English → Hebrew. Templates use {a}, {b}, {d}… as placeholders for any text,
// and {n}, {m}, {s} for numbers only. A template is matched without the spaces around it. ----
export const HE_TEXT = {
  // Menu and cover
  'Set up your profile': 'הגדר את הפרופיל שלך',
  'name, photo': 'שם, תמונה',
  'My runs': 'הריצות שלי',
  'Free-flow run': 'ריצה חופשית',
  'Explorer tour': 'סיור מגלה',
  'Install on your phone': 'התקנה בטלפון',
  'Settings': 'הגדרות',
  'Terms & policy': 'תנאים ומדיניות',
  'Map data © OpenStreetMap': 'נתוני מפה © OpenStreetMap',
  'Version': 'גרסה',
  'Explore every corner.': 'לגלות כל פינה.',
  'Run the town.': 'לרוץ את העיר.',
  'Set your distance, we’ll map the perfect run through parks, waterfronts, and hidden gems.': 'בחרו מרחק, ואנחנו נתכנן את הריצה המושלמת דרך פארקים, טיילות ופינות חמד נסתרות.',
  'Custom routes on pedestrian-friendly paths, parks, and natural urban routes with turn-by-turn voice guidance': 'מסלולים מותאמים בשבילים ידידותיים להולכי רגל, פארקים ונתיבים עירוניים טבעיים, עם הנחיה קולית פנייה אחר פנייה',
  'A scenic journey through iconic landmarks, historical spots, and viewpoint, each called out by voice as you pass': 'מסע נופי בין ציוני דרך, אתרים היסטוריים ותצפיות, כשכל אחד מהם מוכרז בקול כשעוברים לידו',
  'Start Run': 'התחל ריצה',
  'Plan Tour': 'תכנן סיור',
  'No sign-up required': 'ללא הרשמה',
  'Any city worldwide': 'בכל עיר בעולם',
  'Free voice guidance': 'הנחיה קולית חינם',
  '· Map data © OpenStreetMap contributors': '· נתוני מפה © תורמי OpenStreetMap',
  'Main menu': 'תפריט ראשי',
  'RunTheTown home': 'דף הבית של RunTheTown',
  'Menu': 'תפריט',
  'Back': 'חזרה',

  // Terms
  'What RunTheTown does with your data and what you agree to by using it. The full privacy policy and support page:': 'מה RunTheTown עושה עם המידע שלך ולמה אתה מסכים בשימוש באפליקציה. מדיניות הפרטיות המלאה ודף התמיכה:',
  'privacy policy': 'מדיניות הפרטיות',
  'support': 'תמיכה',
  'Run at your own risk': 'הריצה על אחריותך',
  'Routes are drawn automatically from OpenStreetMap data, which can be wrong or out of date. A path may be closed, unlit, unsafe or private, and a track or stadium may not be open to the public. Check the route makes sense before you set off, obey traffic rules and signals, and use your own judgement at all times. Voice guidance is a convenience, not a substitute for looking where you are going. You use RunTheTown entirely at your own risk; it comes with no warranty of any kind.': 'המסלולים נבנים אוטומטית מנתוני OpenStreetMap, שעלולים להיות שגויים או לא מעודכנים. שביל עשוי להיות סגור, לא מואר, לא בטוח או פרטי, ומסלול ריצה או אצטדיון עשויים להיות סגורים לקהל. בדוק שהמסלול הגיוני לפני היציאה, ציית לחוקי התנועה ולרמזורים והפעל שיקול דעת בכל עת. ההנחיה הקולית היא נוחות, לא תחליף להסתכלות לאן אתה רץ. השימוש ב-RunTheTown הוא על אחריותך בלבד, ללא כל אחריות מצדנו.',
  'Your location': 'המיקום שלך',
  "Your position is used on your device to set the start point, to follow you along the route and to find running spots around you. While you run it is not sent to us. As a guest, nothing about where you run is stored by us; if you have signed in, the runs you save, with their GPS tracks, are kept in your account (see below). To fetch map data and look up places, the app sends the area you are looking at, and what you type in the search box, to the services below. Search, place lookups and the request for traffic lights go through RunTheTown's own relay, a small server on Cloudflare that passes them on to the public services and keeps no record of who asked. When the relay does not answer, a search goes straight to the search service.": 'המיקום שלך משמש במכשיר כדי לקבוע את נקודת ההתחלה, לעקוב אחריך לאורך המסלול ולמצוא מקומות ריצה סביבך. בזמן הריצה הוא לא נשלח אלינו. כאורח, שום דבר על המקומות שבהם אתה רץ לא נשמר אצלנו; אם נכנסת לחשבון, הריצות ששמרת, עם מסלולי ה-GPS שלהן, נשמרות בחשבון שלך (ראה למטה). כדי להביא נתוני מפה ולחפש מקומות, האפליקציה שולחת את האזור שאתה מסתכל עליו, ואת מה שהקלדת בתיבת החיפוש, לשירותים שלמטה. החיפוש, איתור המקומות והבקשה לרמזורים עוברים דרך שרת התיווך של RunTheTown, שרת קטן ב-Cloudflare שמעביר אותם לשירותים הציבוריים ואינו שומר רישום של מי ששאל. כשהשרת הזה לא עונה, החיפוש נשלח ישירות לשירות החיפוש.',
  'Your profile and your runs': 'הפרופיל והריצות שלך',
  'If you sign in': 'אם נכנסת לחשבון',
  'You can sign in with Apple, with Google, or with a code sent to your e-mail address; there is no password. Your account then keeps, on RunTheTown\'s own server at Cloudflare: your e-mail address, the name and photo of your profile, and the runs in your journal (distance, time, the route and the GPS track, without the map picture). It is kept so that your runs are backed up and appear on your other devices, and for nothing else: it is not shared, not sold and not used for advertising. When you sign in with Apple or Google we receive from them your e-mail address, your name and their identifier for you, and never your password. Settings and routes downloaded for later stay on the device. "Delete my account" on the profile page removes the account and everything in it from the server at once. Signing out leaves the account as it is and leaves your runs on the device.': 'אפשר להיכנס עם Apple, עם Google, או עם קוד שנשלח לכתובת הדוא"ל שלך; אין סיסמה. החשבון שלך שומר אז, בשרת של RunTheTown עצמה אצל Cloudflare: את כתובת הדוא"ל שלך, את השם והתמונה שבפרופיל, ואת הריצות שביומן (מרחק, זמן, המסלול ומסלול ה-GPS, בלי תמונת המפה). הם נשמרים כדי שהריצות שלך יהיו מגובות ויופיעו במכשירים האחרים שלך, ולא לשום מטרה אחרת: הם לא משותפים, לא נמכרים ולא משמשים לפרסום. כשאתה נכנס עם Apple או Google אנחנו מקבלים מהן את כתובת הדוא"ל שלך, את שמך ואת המזהה שלהן עבורך, ולעולם לא את הסיסמה שלך. ההגדרות והמסלולים שהורדו לריצה מאוחרת נשארים במכשיר. "מחק את החשבון שלי" בדף הפרופיל מסיר מיד מהשרת את החשבון ואת כל מה שבו. יציאה מהחשבון משאירה את החשבון כפי שהוא ומשאירה את הריצות שלך במכשיר.',
  'Apple and Google confirm who you are when you sign in with them, and Resend delivers the sign-in code when you sign in by e-mail. They are used only if you sign in.': 'Apple ו-Google מאשרות מי אתה כשאתה נכנס דרכן, ו-Resend מעבירה את קוד הכניסה כשאתה נכנס בדוא"ל. הן בשימוש רק אם אתה נכנס לחשבון.',
  'Signing in is optional, and the app works fully without it. As a guest, your name and photo, and every run in your journal (distance, time, the route, the GPS track and a picture of it) are stored only on this device, and none of it is sent to us. In the iPhone app a run you keep is also saved to Apple Health when you allow it, and shown on your Apple Watch when you use one. Delete a run from its page, export them all as a file, or delete the app to remove everything. Downloaded map pieces, elevation data and place details are cached for up to 14 days so a city loads faster the next time.': 'הכניסה לחשבון היא רשות, והאפליקציה פועלת במלואה גם בלעדיה. כאורח, השם והתמונה שלך, וכל ריצה ביומן (מרחק, זמן, המסלול, מסלול ה-GPS ותמונה שלו) נשמרים במכשיר הזה בלבד, ודבר מהם לא נשלח אלינו. באפליקציית האייפון, ריצה ששמרת נשמרת גם ב-Apple Health אם אישרת זאת, ומוצגת ב-Apple Watch שלך אם אתה משתמש בו. מחק ריצה מהדף שלה, ייצא את כולן כקובץ, או מחק את האפליקציה כדי להסיר הכול. חלקי מפה, נתוני גובה ופרטי מקומות שהורדו נשמרים עד 14 יום כדי שעיר תיטען מהר יותר בפעם הבאה.',
  // Health Connect, on the Terms & policy page (the same words as privacy.html; Health Connect's own "privacy policy" link opens the app on this paragraph).
  'In the Android app (Android 14 and later) a run you keep is also written to Health Connect, the phone’s own health store, when you allow it: a running exercise with its start and end time and the route’s name, its distance and, if you allow that too, its route as GPS points. RunTheTown only writes: it reads nothing from Health Connect. The run is written on the phone, straight from the app to Health Connect, so that it shows there; writing it sends nothing to RunTheTown’s server, and it is not sold and not used for advertising. Other apps you allow in Health Connect can read it, and Health Connect keeps it under its own settings. It stays there until you delete it in Health Connect: deleting the run in RunTheTown, or deleting your account, does not remove it there. To stop, switch off “Save runs to Health Connect” in Settings, or take the permission away in Health Connect.': 'באפליקציית Android (Android 14 ומעלה) ריצה שתשמור נכתבת גם ל-Health Connect, מאגר הבריאות של הטלפון עצמו, כשתאשר זאת: אימון ריצה עם שעת ההתחלה והסיום ושם המסלול, המרחק שלו, ואם תאשר גם זאת, המסלול שלו כנקודות GPS. RunTheTown רק כותבת: היא לא קוראת דבר מ-Health Connect. הריצה נכתבת בטלפון, ישירות מהאפליקציה ל-Health Connect, כדי שתופיע שם; הכתיבה לא שולחת דבר לשרת של RunTheTown, והיא לא נמכרת ולא משמשת לפרסום. אפליקציות אחרות שתאשר ב-Health Connect יכולות לקרוא אותה, ו-Health Connect שומר אותה לפי ההגדרות שלו. היא נשארת שם עד שתמחק אותה ב-Health Connect: מחיקת הריצה ב-RunTheTown, או מחיקת החשבון שלך, לא מסירה אותה משם. כדי להפסיק, כבה את “שמור ריצות ב-Health Connect” בהגדרות, או בטל את ההרשאה ב-Health Connect.',
  'No tracking': 'ללא מעקב',
  'No analytics, no advertising and no tracking of any kind. "Report a problem" opens your own e-mail app with a message to us; it is only sent if you press send.': 'ללא אנליטיקה, ללא פרסום וללא מעקב מכל סוג. "דווח על בעיה" פותח את אפליקציית הדוא"ל שלך עם הודעה אלינו; היא נשלחת רק אם תלחץ שלח.',
  'Services used': 'שירותים בשימוש',
  'for the map and for the street and park data.': 'למפה ולנתוני הרחובות והפארקים.',
  'and': 'וגם',
  "runs RunTheTown's relay, which stands between the app and Photon, Nominatim and Overpass. It keeps their answers for up to 30 days so the same question is not asked twice, and not who asked. Like any web server it handles your internet address to send the answer back.": 'מפעילה את שרת התיווך של RunTheTown, שעומד בין האפליקציה לבין Photon, Nominatim ו-Overpass. הוא שומר את התשובות שלהם עד 30 יום כדי שאותה שאלה לא תישאל פעמיים, ולא את מי ששאל. כמו כל שרת אינטרנט, הוא מטפל בכתובת האינטרנט שלך כדי להחזיר את התשובה.',
  '(ESA WorldCover) for land cover,': '(ESA WorldCover) לכיסוי הקרקע,',
  'for elevation.': 'לגבהים.',
  'for traffic lights and crossings, and after dark for the ways without street lights (best effort).': 'לרמזורים ולמעברי חצייה, ואחרי רדת החשכה לדרכים ללא תאורת רחוב (כמיטב היכולת).',
  'for address search and for finding tracks, stadiums and parks.': 'לחיפוש כתובות ולמציאת מסלולי ריצה, אצטדיונים ופארקים.',
  'for address search when Photon does not answer. It receives what you typed and your position to the nearest kilometre, through the relay.': 'לחיפוש כתובות כאשר Photon אינו עונה. הוא מקבל את מה שהקלדת ואת מיקומך בדיוק של קילומטר, דרך שרת התיווך.',
  '(geonames.org, CC BY 4.0) for the list of cities and towns that search finds without a connection. The list is kept inside the app and nothing is sent to GeoNames.': '(geonames.org, CC BY 4.0) לרשימת הערים והיישובים שהחיפוש מוצא גם בלי חיבור. הרשימה שמורה בתוך האפליקציה, ושום דבר לא נשלח אל GeoNames.',
  "for a place's website and article, and for the stories on an Explorer tour.": 'לאתר ולערך של מקום, ולסיפורים בסיור מגלה.',
  'Each of these has its own terms and privacy policy. Map data ©': 'לכל אחד מהם תנאים ומדיניות פרטיות משלו. נתוני מפה ©',
  'OpenStreetMap contributors': 'תורמי OpenStreetMap',
  ', available under the Open Database License.': ', זמינים תחת רישיון Open Database.',
  'Fair use': 'שימוש הוגן',
  'Most of these are free public services with usage limits. Please use the app as a runner would, not for bulk downloads or automated queries.': 'רוב אלה שירותים ציבוריים חינמיים עם מגבלות שימוש. אנא השתמש באפליקציה כפי שרץ היה משתמש, לא להורדות המוניות או לשאילתות אוטומטיות.',
  'Changes': 'שינויים',
  'This page may change as the app grows. Continued use after a change means you accept the new version.': 'דף זה עשוי להשתנות ככל שהאפליקציה גדלה. המשך שימוש אחרי שינוי פירושו הסכמה לגרסה החדשה.',

  // Install page
  'You are running the installed app. Nothing more to do.': 'אתה משתמש באפליקציה המותקנת. אין מה לעשות עוד.',
  'RunTheTown installs straight from the browser, with no app store: it gets its own icon on your home screen, opens full screen, keeps the map pieces you downloaded, and voice guidance and GPS work as in any app.': 'RunTheTown מותקנת ישירות מהדפדפן, בלי חנות אפליקציות: היא מקבלת סמל משלה במסך הבית, נפתחת במסך מלא, שומרת את חלקי המפה שהורדת, וההנחיה הקולית וה-GPS עובדים כמו בכל אפליקציה.',
  'iPhone and iPad (Safari)': 'iPhone ו-iPad (Safari)',
  'Open this page in': 'פתח דף זה ב-',
  '(other browsers on iPhone cannot install apps).': '(דפדפנים אחרים ב-iPhone לא יכולים להתקין אפליקציות).',
  'Tap the': 'הקש על',
  'Share': 'שיתוף',
  'button': 'כפתור',
  'at the bottom of the screen.': 'בתחתית המסך.',
  'Scroll down and tap': 'גלול למטה והקש',
  'Add to Home Screen': 'הוסף למסך הבית',
  ', then': ', ואז',
  '), then': '), ואז',
  'Map': 'מפה',
  'Add': 'הוסף',
  'Keep the screen on while you run: an installed web app on iPhone stops receiving GPS when the phone is locked. The app asks the phone to keep the screen awake during a run.': 'השאר את המסך דולק בזמן הריצה: אפליקציית אינטרנט מותקנת ב-iPhone מפסיקה לקבל GPS כשהטלפון נעול. האפליקציה מבקשת מהטלפון להשאיר את המסך ער בזמן ריצה.',
  'Android (Chrome)': 'Android (Chrome)',
  'Install RunTheTown': 'התקן את RunTheTown',
  'menu at the top right of Chrome.': 'בתפריט בפינה הימנית העליונה של Chrome.',
  'Tap': 'הקש',
  'Add to Home screen': 'הוסף למסך הבית',
  '(or': '(או',
  'Install app': 'התקן אפליקציה',
  'Install': 'התקן',
  'On a computer': 'במחשב',
  'Chrome and Edge show an install icon at the right end of the address bar; the app then opens in its own window.': 'Chrome ו-Edge מציגים סמל התקנה בקצה שורת הכתובת; האפליקציה נפתחת אז בחלון משלה.',

  // Profile and journal
  'Your profile': 'הפרופיל שלך',
  'Welcome to RunTheTown': 'ברוכים הבאים ל-RunTheTown',
  'Tell RunTheTown who you are. Everything stays on this phone: your runs are logged in your own journal, nothing is sent anywhere.': 'ספר ל-RunTheTown מי אתה. הכול נשאר בטלפון הזה: הריצות שלך נרשמות ביומן שלך, שום דבר לא נשלח לשום מקום.',
  'Photo': 'תמונה',
  'Tap to pick one from your photos (optional)': 'הקש כדי לבחור מהתמונות שלך (לא חובה)',
  'Name': 'שם',
  'Your name': 'השם שלך',
  'Your photo': 'התמונה שלך',
  'Pick a photo': 'בחר תמונה',
  'Save': 'שמור',
  'Start running': 'צא לרוץ',
  'Skip for now': 'דלג בינתיים',
  // The account (optional sign-in)
  'Sign up': 'הרשמה',
  'Log in': 'כניסה',
  'Log out': 'יציאה',
  'Create an account to keep your runs safe: they are backed up and follow you to a new phone and to the website.': 'צור חשבון כדי לשמור על הריצות שלך: הן מגובות ועוברות איתך לטלפון חדש ולאתר.',
  'Welcome back. Log in the same way you signed up, and your runs appear on this device.': 'ברוך שובך. היכנס באותה דרך שבה נרשמת, והריצות שלך יופיעו במכשיר הזה.',
  'Sign up with Apple': 'הרשמה עם Apple',
  'Sign up with Google': 'הרשמה עם Google',
  'Sign up with e-mail': 'הרשמה עם דוא"ל',
  'Log in with e-mail': 'כניסה עם דוא"ל',
  'Choose another way': 'בחר דרך אחרת',
  'As a guest everything stays on this phone, and you can sign up or log in later from your profile. No password is ever asked for.': 'כאורח הכול נשאר בטלפון הזה, ואפשר להירשם או להיכנס מאוחר יותר מהפרופיל. אף פעם לא מבקשים סיסמה.',
  'Logging you in…': 'מתחברים…',
  'Account created. Your runs are backed up to your account.': 'החשבון נוצר. הריצות שלך מגובות בחשבון.',
  'Logged in. Your runs are backed up to your account.': 'נכנסת. הריצות שלך מגובות בחשבון.',
  'There was no account for this address yet, so a new one was created.': 'עדיין לא היה חשבון לכתובת הזאת, ולכן נוצר חשבון חדש.',
  'You already have an account, so you are logged in to it.': 'כבר יש לך חשבון, ולכן נכנסת אליו.',
  'Could not log in with {a}. Please try again.': 'הכניסה עם {a} לא הצליחה. נסה שוב.',
  'Logged in as {a}': 'מחובר בתור {a}',
  'Logged in': 'מחובר',
  'Not logged in': 'לא מחובר',
  'Your runs are only on this phone. Sign up to back them up, see them on your other devices and share a run live, or log in if you already have an account.': 'הריצות שלך נמצאות רק בטלפון הזה. הירשם כדי לגבות אותן, לראות אותן במכשירים האחרים שלך ולשתף ריצה בשידור חי, או היכנס אם כבר יש לך חשבון.',
  'Logged out. Your runs stay on this phone.': 'יצאת מהחשבון. הריצות נשארות בטלפון הזה.',
  'Sign in with Apple': 'כניסה עם Apple',
  'Sign in with Google': 'כניסה עם Google',
  'E-mail': 'דוא"ל',
  'Send me a code': 'שלח לי קוד',
  'Code': 'קוד',
  'Send a new code': 'שלח קוד חדש',
  'Use another address': 'כתובת אחרת',
  'Continue as a guest': 'המשך כאורח',
  'Delete my account': 'מחק את החשבון שלי',
  'We sent a 6-digit code to {a}. Type it here; it works for 10 minutes.': 'שלחנו קוד בן 6 ספרות אל {a}. הקלד אותו כאן; הוא תקף למשך 10 דקות.',
  'A new code is on its way.': 'קוד חדש בדרך אליך.',
  'Please type your e-mail address.': 'נא להקליד את כתובת הדוא"ל שלך.',
  'Please type the 6 digits of the code.': 'נא להקליד את 6 הספרות של הקוד.',
  'Your profile and your runs are saved to your account, and stay on this phone too.': 'הפרופיל והריצות שלך שמורים בחשבון, ונשארים גם בטלפון הזה.',
  'Tell RunTheTown who you are. Your name, your photo and your runs are saved to your account.': 'ספר ל-RunTheTown מי אתה. השם, התמונה והריצות שלך נשמרים בחשבון.',
  'Tap again to delete your account': 'הקש שוב כדי למחוק את החשבון',
  'This deletes your account and the runs saved in it from our server. The runs on this phone stay.': 'הפעולה מוחקת מהשרת שלנו את החשבון ואת הריצות השמורות בו. הריצות שבטלפון הזה נשארות.',
  'Your account was deleted. The runs on this phone are still here.': 'החשבון נמחק. הריצות שבטלפון הזה עדיין כאן.',
  'No connection. Try again when you are online.': 'אין חיבור. נסה שוב כשתהיה מחובר לרשת.',
  'That does not look like an e-mail address.': 'זה לא נראה כמו כתובת דוא"ל.',
  'Too many tries. Try again in a minute.': 'יותר מדי ניסיונות. נסה שוב בעוד דקה.',
  'Too many tries. Try again in {n} minutes.': 'יותר מדי ניסיונות. נסה שוב בעוד {n} דקות.',
  'That code is not right. One try left.': 'הקוד לא נכון. נשאר ניסיון אחד.',
  'That code is not right. {n} tries left.': 'הקוד לא נכון. נשארו {n} ניסיונות.',
  'This code no longer works. Ask for a new one.': 'הקוד הזה כבר לא תקף. בקש קוד חדש.',
  'The code could not be sent. Try again in a minute.': 'לא ניתן היה לשלוח את הקוד. נסה שוב בעוד דקה.',
  'This way of signing in is not available right now.': 'דרך הכניסה הזאת אינה זמינה כרגע.',
  'Something went wrong. Please try again.': 'משהו השתבש. נסה שוב.',
  'Please type your name.': 'אנא הקלד את שמך.',
  'Welcome, {a}. Your runs will be saved to your journal.': 'ברוך הבא, {a}. הריצות שלך יישמרו ביומן.',
  'runs': 'ריצות',
  'time': 'זמן',
  'No runs yet': 'עדיין אין ריצות',
  'Every run you finish, or stop after 500 m, is kept here with the route you ran.': 'כל ריצה שתסיים, או תעצור אחרי 500 מ׳, נשמרת כאן עם המסלול שרצת.',
  'Plan a run': 'תכנן ריצה',
  'in {n} run · {d}': 'בריצה אחת · {d}',
  'in {n} runs · {d}': 'ב-{n} ריצות · {d}',
  'Town run': 'עיר שרצת בה',
  '{n} towns run': '{n} ערים שרצת בהן',
  'Tap to start now': 'הקש כדי להתחיל עכשיו',
  'Starting the run. Tap to start now': 'הריצה מתחילה. הקש כדי להתחיל עכשיו',
  'Finding your routes…': 'מחפש לך מסלולים…',
  '{n} run · {d}': '{n} ריצה · {d}',
  '{n} runs · {d}': '{n} ריצות · {d}',
  'Export': 'ייצוא',
  'Run': 'ריצה',
  'Tap to explore the route': 'הקש כדי לחקור את המסלול',
  'See the route on the map': 'הצג את המסלול על המפה',
  'Run this route again': 'רוץ את המסלול הזה שוב',
  'Export GPX': 'ייצוא GPX',
  'Delete this run': 'מחק ריצה זו',
  'Tap again to delete': 'הקש שוב כדי למחוק',
  'Route': 'מסלול',
  'stopped early': 'הופסקה מוקדם',
  'From {a}': 'יציאה: {a}',
  'One way to {a}': 'כיוון אחד, יעד: {a}',
  'the finish': 'הסיום',
  'Planned {d}, completed': 'תוכנן {d}, הושלם',
  'Planned {d}, stopped early': 'תוכנן {d}, הופסק מוקדם',
  '{n}% of the run on the planned line; the picture shows where you actually went': '{n}% מהריצה על הקו המתוכנן; התמונה מראה לאן רצת בפועל',
  'Laps at {a}': 'הקפות: {a}',
  'Loop in {a}': 'סיבוב: {a}',
  'Rerouted or turned around on the way': 'ניתוב מחדש או סיבוב פרסה בדרך',
  'Country run (unpaved lanes and tracks)': 'ריצה כפרית (דרכי עפר ושבילים לא סלולים)',
  'This run has no start point saved.': 'לריצה הזו אין נקודת התחלה שמורה.',
  'Saved start': 'התחלה שמורה',
  'Saved finish': 'סיום שמור',
  'Pick {a} in the list to plan the laps again.': 'בחר את {a} ברשימה כדי לתכנן את ההקפות שוב.',
  'Could not export the journal.': 'לא ניתן לייצא את היומן.',
  'Could not export this run.': 'לא ניתן לייצא את הריצה.',
  'Could not share this run.': 'לא ניתן לשתף את הריצה.',
  '· orange: where you ran': '· כתום: היכן שרצת',
  '· grey: the planned route (no GPS track)': '· אפור: המסלול המתוכנן (ללא מסלול GPS)',
  '{a}: {b} in {c} with RunTheTown': '{a}: {b} ב-{c} עם RunTheTown',
  'No photo came through. Please try again.': 'לא התקבלה תמונה. נסה שוב.',
  'Opening {a} ({n} KB)…': 'פותח {a} ({n} KB)…',
  'Could not open that photo ({a}). Try a JPEG from your camera roll.': 'לא ניתן לפתוח את התמונה ({a}). נסה JPEG מגלריית המצלמה.',
  'View photo': 'הצג תמונה',
  'Choose another photo': 'בחר תמונה אחרת',
  'Remove photo': 'הסר תמונה',
  'Tap to close': 'הקש כדי לסגור',
  'Drag to move, slide to zoom. Only the circle is kept.': 'גרור כדי להזיז, החלק כדי להגדיל. רק העיגול נשמר.',
  'Use this photo': 'השתמש בתמונה זו',
  'Cancel': 'ביטול',
  'Zoom': 'הגדלה',

  // Settings
  'Voice': 'קול',
  'Who reads your directions. Tap Play to hear a sample.': 'מי מקריא לך את ההנחיות. הקש על נגן כדי לשמוע דוגמה.',
  'More voices on this phone': 'עוד קולות בטלפון הזה',
  'Fewer voices': 'פחות קולות',
  'What this phone reports': 'מה הטלפון מדווח',
  'Female': 'אישה',
  'Male': 'גבר',
  'not offered by this browser': 'לא מוצע בדפדפן זה',
  'standard': 'רגיל', 'enhanced': 'משופר', 'premium': 'פרימיום',
  '{a} English': 'אנגלית {a}',
  'American': 'אמריקאית', 'British': 'בריטית', 'Australian': 'אוסטרלית', 'Irish': 'אירית', 'South African': 'דרום-אפריקאית', 'Indian': 'הודית', 'Canadian': 'קנדית', 'New Zealand': 'ניו-זילנדית',
  'Play {a}': 'נגן {a}',
  '{a} are not on this device. On iPhone: Settings → Accessibility → Spoken Content → Voices → English → {b}.': '{a} אינם במכשיר הזה. ב-iPhone: הגדרות ← נגישות ← תוכן מוקרא ← קולות ← אנגלית ← {b}.',
  '{a} is not on this device. On iPhone: Settings → Accessibility → Spoken Content → Voices → English → {b}.': '{a} אינו במכשיר הזה. ב-iPhone: הגדרות ← נגישות ← תוכן מוקרא ← קולות ← אנגלית ← {b}.',
  "{a} are not available here: on iPhone, Safari and home-screen apps only get the built-in voices, not the ones you download (Apple's rule). They will read your directions in the App Store version. Until then pick one of the voices below.": '{a} אינם זמינים כאן: ב-iPhone, Safari ואפליקציות ממסך הבית מקבלים רק את הקולות המובנים, לא את אלה שהורדת (כלל של Apple). הם יקריאו את ההנחיות בגרסת ה-App Store. עד אז בחר אחד מהקולות שלמטה.',
  "{a} is not available here: on iPhone, Safari and home-screen apps only get the built-in voices, not the ones you download (Apple's rule). They will read your directions in the App Store version. Until then pick one of the voices below.": '{a} אינו זמין כאן: ב-iPhone, Safari ואפליקציות ממסך הבית מקבלים רק את הקולות המובנים, לא את אלה שהורדת (כלל של Apple). הוא יקריא את ההנחיות בגרסת ה-App Store. עד אז בחר אחד מהקולות שלמטה.',
  'Directions are read in Hebrew by {a}. The voice chosen above reads names that are written in English.': 'ההנחיות מוקראות בעברית על ידי {a}. הקול שנבחר למעלה מקריא שמות שכתובים באנגלית.',
  'Voice: {a}': 'קול: {a}',
  'default': 'ברירת מחדל',
  'Units': 'יחידות',
  'Kilometers': 'קילומטרים',
  'Miles': 'מיילים',
  'Announcements': 'הכרזות',
  'Splits': 'מקטעים',
  'Every kilometer or mile: the distance and your pace': 'כל קילומטר או מייל: המרחק והקצב',
  'Running spots nearby': 'מקומות ריצה בסביבה',
  'Landmarks': 'ציוני דרך',
  'Sights called out as you pass them on a tour, with a line or two about each from Wikipedia': 'אתרים מוכרזים כשעוברים לידם בסיור, עם שורה או שתיים על כל אחד מוויקיפדיה',
  'Quiet mode': 'מצב שקט',
  'Warn before a turn': 'התראה לפני פנייה',
  'How far ahead the next turn is announced': 'כמה מראש מוכרזת הפנייה הבאה',
  'Appearance': 'מראה',
  'Bright': 'בהיר',
  'Dark': 'כהה',
  'Dark keeps the map dark by day too.': 'במראה כהה המפה נשארת כהה גם ביום.',
  'Language': 'שפה',
  'English': 'English',
  'No Hebrew voice was found on this device, so directions are spoken in English. On iPhone: Settings → Accessibility → Spoken Content → Voices → Hebrew.': 'לא נמצא קול עברי במכשיר, ולכן ההנחיות נאמרות באנגלית. ב-iPhone: הגדרות ← נגישות ← תוכן מוקרא ← קולות ← עברית.',
  'Map during the run': 'המפה בזמן הריצה',
  'Follow me': 'עקוב אחריי',
  'The map moves with you; drag it to look around, tap Re-center to come back': 'המפה זזה איתך; גרור כדי להסתכל סביב, הקש על מרכז כדי לחזור',
  'Map turns with you': 'המפה מסתובבת איתך',
  'The way ahead is always up, like a car navigator. Off: north stays up': 'הדרך קדימה תמיד למעלה, כמו בניווט ברכב. כבוי: הצפון נשאר למעלה',
  'Dark map at night': 'מפה כהה בלילה',
  'Between 7 pm and 6 am the map goes dark, easier on the eyes': 'בין 19:00 ל-6:00 המפה מחשיכה, נוח יותר לעיניים',
  'Save runs to Apple Health': 'שמור ריצות ב-Apple Health',
  'Every run you keep becomes a workout in Health: distance, time and the route': 'כל ריצה שתשמור הופכת לאימון ב-Health: מרחק, זמן והמסלול',
  'Run on the Lock Screen': 'הריצה במסך הנעילה',
  'The next turn, your distance and pace on the locked screen (iOS 16.1 and later)': 'הפנייה הבאה, המרחק והקצב שלך על המסך הנעול (iOS 16.1 ומעלה)',
  'Apple Watch': 'Apple Watch',
  'The run shows on your watch, and each turn taps your wrist': 'הריצה מוצגת בשעון, וכל פנייה מורגשת בנקישה על פרק היד',
  'About': 'אודות',
  'Check for update': 'בדוק עדכון',
  'Checking for a new version…': 'בודק אם יש גרסה חדשה…',
  'Version {a} is out. It loads the next time you open the app (or reload now).': 'גרסה {a} יצאה. היא תיטען בפתיחה הבאה של האפליקציה (או רענן עכשיו).',
  'You have the latest version ({a}).': 'יש לך את הגרסה האחרונה ({a}).',
  'Could not check right now.': 'לא ניתן לבדוק כרגע.',

  // Planner
  'Start point': 'נקודת התחלה',
  'Tap the map or search to set your start point': 'הקש על המפה או חפש כדי לקבוע את נקודת ההתחלה',
  'Search hotel, address or place': 'חפש מלון, כתובת או מקום',
  'Search for a start point': 'חפש נקודת התחלה',
  'Clear search': 'נקה חיפוש',
  'Use my location': 'השתמש במיקום שלי',
  'Change the start point': 'שנה את נקודת ההתחלה',
  'Put north up': 'צפון למעלה',
  'Use GPS': 'השתמש ב-GPS',
  'Dropped pin': 'סיכה שהונחה', // the name a tapped pin had until Nov 2026: runs and routes saved then still carry it
  'Starting from': 'נקודת התחלה:',
  'Finishing at': 'נקודת סיום:',
  'Unnamed place': 'מקום ללא שם',
  'No matching places': 'אין מקומות מתאימים',
  'Searching…': 'מחפש…',
  'Suggestions are not answering right now.': 'ההצעות לא זמינות כרגע.',
  'Street on your map': 'רחוב במפה שלך',
  'Search for “{a}”': 'חפש את “{a}”',
  'Looks up exactly what you typed': 'מחפש בדיוק את מה שהקלדת',
  'Search by Photon · © OpenStreetMap': 'חיפוש על ידי Photon · © OpenStreetMap',
  'Powered by Geoapify · © OpenStreetMap': 'מופעל על ידי Geoapify · © OpenStreetMap',
  'No places found for that search.': 'לא נמצאו מקומות לחיפוש הזה.',
  'Search is unavailable right now. Tap the map instead.': 'החיפוש לא זמין כרגע. הקש על המפה במקום.',
  'Location is not available in this browser.': 'מיקום לא זמין בדפדפן זה.',
  "Couldn't get your location. Search for a place or tap the map instead.": 'לא ניתן לקבל את מיקומך. חפש מקום או הקש על המפה במקום.',
  'How do you want to run?': 'איך תרצה לרוץ?',
  'Streets': 'רחובות',
  'Loops from here on promenades, parks and quiet streets': 'סיבובים מכאן על טיילות, פארקים ורחובות שקטים',
  'A track, stadium or park loop nearby, with the way there and back': 'מסלול ריצה, אצטדיון או סיבוב בפארק קרוב, עם הדרך לשם וחזרה',
  'From here to a place you choose: a landmark, the beach, your hotel': 'מכאן למקום שתבחר: ציון דרך, הים, המלון שלך',
  'Where to?': 'לאן?',
  'Search a place, or tap the map': 'חפש מקום, או הקש על המפה',
  'Search for the finish': 'חפש את הסיום',
  'Clear the finish': 'נקה את הסיום',
  'Tap the map to drop the finish pin, or search above': 'הקש על המפה כדי להניח את סיכת הסיום, או חפש למעלה',
  'Looking for running tracks and parks nearby…': 'מחפש מסלולי ריצה ופארקים בסביבה…',
  '{n} running spot nearby · tap one to plan your laps': 'מקום ריצה אחד בסביבה · הקש עליו כדי לתכנן הקפות',
  '{n} running spots nearby · tap one to plan your laps': '{n} מקומות ריצה בסביבה · הקש על אחד כדי לתכנן הקפות',
  'No athletics tracks or stadiums near here': 'אין מסלולי אתלטיקה או אצטדיונים בסביבה',
  'No athletics track, stadium or park loop was found within 8 km of this start. Try another start, or run the streets.': 'לא נמצאו מסלול אתלטיקה, אצטדיון או סיבוב בפארק במרחק 8 ק"מ מנקודת ההתחלה. נסה התחלה אחרת, או רוץ ברחובות.',
  'Distance': 'מרחק',
  'Time': 'זמן',
  'Plan by distance or by time': 'תכנון לפי מרחק או לפי זמן',
  'Distance in kilometers': 'מרחק בקילומטרים',
  'Distance in miles': 'מרחק במיילים',
  'Time in minutes': 'זמן בדקות',
  'km': 'ק"מ',
  'mi': 'מייל',
  'min': 'דק׳',
  'min/km': 'דק׳/ק"מ',
  'min/mi': 'דק׳/מייל',
  '{n} km': '{n} ק"מ',
  '{n} m': '{n} מ׳',
  '{n} mi': '{n} מייל',
  '{n} ft': '{n} רגל',
  // A range of numbers is kept left to right inside the Hebrew line (\u2066…\u2069 isolates it).
  '{a}–{b} km': '\u2066{a}–{b}\u2069 ק"מ',
  '{a}–{b} mi': '\u2066{a}–{b}\u2069 מייל',
  '{a}–{b} min': '\u2066{a}–{b}\u2069 דק׳',
  '{a}–{b} min/km': '\u2066{a}–{b}\u2069 דק׳/ק"מ',
  '{a}–{b} min/mi': '\u2066{a}–{b}\u2069 דק׳/מייל',
  '{a} min/km': '{a} דק׳/ק"מ',
  '{a} min/mi': '{a} דק׳/מייל',
  'Type how many kilometers you want to run': 'הקלד כמה קילומטרים אתה רוצה לרוץ',
  'Type how many miles you want to run': 'הקלד כמה מיילים אתה רוצה לרוץ',
  'Enter a distance between {a} and {b} {c}': 'הזן מרחק בין {a} ל-{b} {c}',
  'Long run: the first map download for this area takes a few seconds longer.': 'ריצה ארוכה: הורדת המפה הראשונה לאזור הזה לוקחת כמה שניות יותר.',
  'Type how many minutes you want to run': 'הקלד כמה דקות אתה רוצה לרוץ',
  'Enter a time between {a} and {b} minutes': 'הזן זמן בין {a} ל-{b} דקות',
  'Pick the pace you want to run at': 'בחר את הקצב שבו תרצה לרוץ',
  'About {d} at {p} {u}': 'בערך {d} בקצב {p} {u}',
  'About {d} at {p} {u}. Long run: the first map download takes a few seconds longer': 'בערך {d} בקצב {p} {u}. ריצה ארוכה: הורדת המפה הראשונה לוקחת כמה שניות יותר',
  'About {a}–{b} at that pace; routes are planned for {d}': 'בערך \u2066{a}–{b}\u2069 בקצב הזה; המסלולים מתוכננים ל-{d}',
  'About {a}–{b} at that pace; routes are planned for {d}. Long run: the first map download takes a few seconds longer': 'בערך \u2066{a}–{b}\u2069 בקצב הזה; המסלולים מתוכננים ל-{d}. ריצה ארוכה: הורדת המפה הראשונה לוקחת כמה שניות יותר',
  'Pace': 'קצב',
  'Easy': 'קל',
  'Steady': 'יציב',
  'Brisk': 'נמרץ',
  'Fast': 'מהיר',
  'My usual pace': 'הקצב הרגיל שלי',
  'Landscape': 'נוף',
  'pick any': 'בחר כרצונך',
  'Parks & green': 'פארקים וירוק',
  'Waterfront': 'חוף ומים',
  'Quiet streets': 'רחובות שקטים',
  'Sightseeing': 'סיור',
  'Routes pass the city’s monumental landmarks, named on the map and announced on the run.': 'המסלולים עוברים ליד ציוני הדרך של העיר, מסומנים במפה ומוכרזים בריצה.',
  'Terrain': 'שטח',
  'Flat': 'שטוח',
  'Any': 'כל',
  'Hilly': 'הררי',
  'Find my routes': 'מצא לי מסלולים',
  'Getting ready…': 'מתכונן…',
  'Download this area for offline use': 'הורד את האזור לשימוש ללא חיבור',
  'Download this area again': 'הורד את האזור שוב',
  'Saved on this phone until {a}: the map and the streets within {d}': 'שמור בטלפון עד {a}: המפה והרחובות ברדיוס {d}',
  'Saved for offline use: the map and the streets within {d} of your start, for 14 days.': 'נשמר לשימוש ללא חיבור: המפה והרחובות ברדיוס {d} מנקודת ההתחלה, ל-14 יום.',
  'Saved for offline use: the map and the streets within {d} of your start, for 14 days. A few map pieces did not load; the rest is saved.': 'נשמר לשימוש ללא חיבור: המפה והרחובות ברדיוס {d} מנקודת ההתחלה, ל-14 יום. כמה חלקי מפה לא נטענו; השאר נשמר.',
  'You are offline. Download the area while you have a connection.': 'אין חיבור. הורד את האזור כשיש לך חיבור.',
  'Download for later': 'הורד למועד מאוחר יותר',
  'Downloaded routes': 'מסלולים שהורדו',
  'None on this phone. To keep a route for a run without a connection, choose it and tap Download for later.': 'אין מסלולים בטלפון הזה. כדי לשמור מסלול לריצה ללא חיבור, בחר אותו והקש על הורד למועד מאוחר יותר.',
  'Downloaded: on this phone until {a}': 'הורד: בטלפון הזה עד {a}',
  '{d} · on this phone until {a}': '{d} · בטלפון הזה עד {a}',
  'Delete': 'מחק',
  'Deleted from this phone.': 'נמחק מהטלפון הזה.',
  'You are offline. Download the route while you have a connection.': 'אין חיבור. הורד את המסלול כשיש לך חיבור.',
  'Downloaded with its map, for 14 days. When you are ready to run, open it from Downloaded routes.': 'הורד יחד עם המפה שלו, ל-14 יום. כשתהיה מוכן לרוץ, פתח אותו מתוך מסלולים שהורדו.',
  'Downloaded with its map, for 14 days. When you are ready to run, open it from Downloaded routes. A few map pieces did not load; the rest is saved.': 'הורד יחד עם המפה שלו, ל-14 יום. כשתהיה מוכן לרוץ, פתח אותו מתוך מסלולים שהורדו. כמה חלקי מפה לא נטענו; השאר נשמר.',
  'This route is no longer on the phone.': 'המסלול הזה כבר לא נמצא בטלפון.',
  'You have {n} downloaded routes, which is the most the app keeps. Delete one in Settings first.': 'יש לך {n} מסלולים שהורדו, וזה המספר המרבי שהאפליקציה שומרת. מחק אחד בהגדרות קודם.',
  'You are offline, and this area is not saved on the phone. Download it while you have a connection.': 'אין חיבור, והאזור הזה לא שמור בטלפון. הורד אותו כשיש לך חיבור.',
  'The download did not finish. Try again on a better connection.': 'ההורדה לא הושלמה. נסה שוב עם חיבור טוב יותר.',
  'This area is too large to download in one go. Pick a shorter distance.': 'האזור גדול מדי להורדה בפעם אחת. בחר מרחק קצר יותר.',
  'Downloading the map style…': 'מוריד את סגנון המפה…',
  'Downloading map fonts and icons… {n} of {m}': 'מוריד גופנים וסמלים… {n} מתוך {m}',
  'Downloading the map… {n} of {m}': 'מוריד את המפה… {n} מתוך {m}',
  'Map downloaded': 'המפה ירדה',
  'Designing routes…': 'מתכנן מסלולים…',
  'Designing routes… {n}%': 'מתכנן מסלולים… {n}%',
  'Designing the way there…': 'מתכנן את הדרך לשם…',
  'Looking for running tracks and parks…': 'מחפש מסלולי ריצה ופארקים…',
  'Map tiles unavailable, trying backup map servers…': 'אריחי המפה אינם זמינים, מנסה שרתי מפה חלופיים…',
  'Reading the landscape…': 'קורא את הנוף…',
  'Downloading map… {n} of {m} pieces': 'מוריד מפה… {n} מתוך {m} חלקים',
  'Downloading map (backup)… {n} of {m} pieces': 'מוריד מפה (גיבוי)… {n} מתוך {m} חלקים',
  "Couldn't build a route here. Try a shorter distance or another start point.": 'לא הצלחנו לבנות כאן מסלול. נסה מרחק קצר יותר או נקודת התחלה אחרת.',
  "Couldn't find a way from the start to the finish on the map. Try another finish.": 'לא נמצאה במפה דרך מההתחלה לסיום. נסה נקודת סיום אחרת.',
  'No runnable paths found near the start point. Try moving the pin onto a street.': 'לא נמצאו שבילים לריצה ליד נקודת ההתחלה. נסה להזיז את הסיכה אל רחוב.',
  'No runnable way reaches the finish from this start. Try moving the finish pin onto a street.': 'אין דרך לריצה שמגיעה לסיום מנקודת ההתחלה הזו. נסה להזיז את סיכת הסיום אל רחוב.',
  'The map servers are overloaded ({n} of {m} map pieces loaded). Press "Find my routes" again: pieces that loaded are saved, so the next try is faster.': 'שרתי המפה עמוסים ({n} מתוך {m} חלקי מפה נטענו). לחץ שוב על "מצא לי מסלולים": החלקים שנטענו נשמרו, כך שהניסיון הבא יהיה מהיר יותר.',
  'No streets or paths found around here.': 'לא נמצאו כאן רחובות או שבילים.',
  'The finish is right at the start. Pick a place further away.': 'הסיום נמצא ממש בנקודת ההתחלה. בחר מקום רחוק יותר.',
  'The finish is {n} km away, further than the longest run ({m} km). Pick a nearer one.': 'הסיום נמצא במרחק {n} ק"מ, רחוק יותר מהריצה הארוכה ביותר ({m} ק"מ). בחר סיום קרוב יותר.',
  'Working…': 'עובד…',
  'Pick where the run should end: search a place or tap the map.': 'בחר היכן הריצה תסתיים: חפש מקום או הקש על המפה.',
  'A few edge pieces of the map didn’t load, so routes stay within the part that did.': 'כמה חלקי מפה בשוליים לא נטענו, ולכן המסלולים נשארים בחלק שנטען.',
  'Country run: there is no paved network here, so unpaved lanes and tracks are included. Watch your footing.': 'ריצה כפרית: אין כאן רשת סלולה, ולכן נכללו דרכי עפר ושבילים. שים לב לדריכה.',
  'Something went wrong. Please try again.': 'משהו השתבש. נסה שוב.',
  'Still working on the last search — one moment.': 'עדיין עובד על החיפוש הקודם — רגע.',
  'Loading the map to the track…': 'טוען את המפה עד למסלול…',
  'The map could not be loaded. Please try again.': 'לא ניתן לטעון את המפה. נסה שוב.',
  'The map around this spot isn’t loaded yet. Set your start closer to it and try again.': 'המפה סביב המקום הזה עדיין לא נטענה. קבע התחלה קרובה יותר ונסה שוב.',

  // Results
  'Your routes': 'המסלולים שלך',
  'One way': 'כיוון אחד',
  'parks': 'פארקים',
  'waterfront': 'חוף ומים',
  'quiet': 'שקט',
  'sightseeing': 'סיור',
  'flat': 'שטוח',
  'hilly': 'הררי',
  '{a} · from {b}': '{a} · יציאה: {b}',
  '{a} · from {b} to {c}': '{a} · יציאה: {b} · יעד: {c}',
  'Tap a route to see it on the map, then choose it.': 'הקש על מסלול כדי לראות אותו במפה, ואז בחר בו.',
  'Choose this route': 'בחר במסלול הזה',
  'Set a start point first': 'קודם קבע נקודת התחלה',
  'Find my tour routes': 'מצא לי מסלולי סיור',
  'Landmarks on the way': 'ציוני דרך בדרך',
  'your pin on the map': 'הסיכה שלך במפה',
  'Only turns and the off-route chime': 'רק פניות וצליל הסטייה מהמסלול',
  'Only the landscape runs are shown: park paths, boardwalks and promenades for most of the way. Tap a route to see it on the map, then choose it.': 'מוצגות רק ריצות הנוף: שבילי פארק, טיילות ורציפים לרוב הדרך. הקש על מסלול כדי לראות אותו במפה, ואז בחר בו.',
  'Out & back': 'הלוך ושוב',
  'Laps': 'הקפות',
  'Start run with voice guidance': 'התחל ריצה עם הנחיה קולית',
  'Back to the routes': 'חזרה למסלולים',
  'Report a problem': 'דווח על בעיה',
  'Demo run (no GPS)': 'ריצת הדגמה (ללא GPS)',
  'Back to preferences': 'חזרה להעדפות',
  'Finish': 'סיום',
  'Turn around': 'סיבוב פרסה',
  'Elevation profile, {a}–{b} m': 'פרופיל גבהים, \u2066{a}–{b}\u2069 מ׳',
  '{a} into the run': '{a} אל תוך הריצה',

  // Route names (planner) and their card lines
  'City loop': 'סיבוב עירוני',
  'Seaside loop': 'סיבוב לחוף הים',
  'Waterfront loop': 'סיבוב לאורך המים',
  'Park loop': 'סיבוב בפארק',
  'Promenade loop': 'סיבוב בטיילת',
  'Quiet streets loop': 'סיבוב ברחובות שקטים',
  'Country loop': 'סיבוב כפרי',
  'Sightseeing loop': 'סיבוב סיור',
  'Sightseeing out & back': 'הלוך ושוב עם סיור',
  'Out & back along the sea': 'הלוך ושוב לאורך הים',
  'Out & back along the water': 'הלוך ושוב לאורך המים',
  'Out & back through the green': 'הלוך ושוב דרך הירוק',
  'Hilly city loop': 'סיבוב עירוני הררי',
  'Hilly seaside loop': 'סיבוב הררי לחוף הים',
  'Hilly waterfront loop': 'סיבוב הררי לאורך המים',
  'Hilly park loop': 'סיבוב הררי בפארק',
  'Hilly promenade loop': 'סיבוב הררי בטיילת',
  'Hilly quiet streets loop': 'סיבוב הררי ברחובות שקטים',
  'Hilly country loop': 'סיבוב כפרי הררי',
  // Routes named for a place on the map ({a}, {b} = names as the map writes them; a name is
  // never given a Hebrew prefix, so "past" is "על פני" and "to" is "עד"). The loop names
  // that begin with a theme ("Seaside loop to {a}") are added below the table.
  'Along the sea to {a} and back': 'לאורך הים עד {a} וחזרה',
  'Along the sea past {a} and back': 'לאורך הים על פני {a} וחזרה',
  'Along the water to {a} and back': 'לאורך המים עד {a} וחזרה',
  'Along the water past {a} and back': 'לאורך המים על פני {a} וחזרה',
  'Through the green to {a} and back': 'דרך הירוק עד {a} וחזרה',
  'Through the green past {a} and back': 'דרך הירוק על פני {a} וחזרה',
  'Along the {a} to {b} and back': 'לאורך {a} עד {b} וחזרה',
  'Along the {a} past {b} and back': 'לאורך {a} על פני {b} וחזרה',
  'Along the {a} and back': 'לאורך {a} וחזרה',
  'Along {a} to {b} and back': 'לאורך {a} עד {b} וחזרה',
  'Along {a} past {b} and back': 'לאורך {a} על פני {b} וחזרה',
  'Along {a} and back': 'לאורך {a} וחזרה',
  'Through {a} to {b} and back': 'דרך {a} עד {b} וחזרה',
  'Through {a} past {b} and back': 'דרך {a} על פני {b} וחזרה',
  'Through {a} and back': 'דרך {a} וחזרה',
  'Out & back to {a}': 'הלוך ושוב עד {a}',
  'Out & back past {a}': 'הלוך ושוב על פני {a}',
  'Turns around at {a} and {b}': 'סיבובי פרסה אחרי {a} ואחרי {b}',
  'Turns around {n} times: first at {a}, then every {b}': '{n} סיבובי פרסה: הראשון אחרי {a}, ואז כל {b}',
  'Sightseeing out & back to {a}': 'הלוך ושוב עם סיור עד {a}',
  'Sightseeing out & back past {a}': 'הלוך ושוב עם סיור על פני {a}',
  'Loop': 'סיבוב',
  'Hilly loop': 'סיבוב הררי',
  'Best way to {a}': 'הדרך הטובה ביותר אל {a}',
  'Shortest safe way to {a}': 'הדרך הבטוחה הקצרה ביותר אל {a}',
  'Scenic way to {a}': 'הדרך הנופית אל {a}',
  'Best way': 'הדרך הטובה ביותר',
  'Shortest safe way': 'הדרך הבטוחה הקצרה ביותר',
  'Scenic way': 'הדרך הנופית',
  'north': 'צפון', 'south': 'דרום', 'east': 'מזרח', 'west': 'מערב',
  'northeast': 'צפון-מזרח', 'northwest': 'צפון-מערב', 'southeast': 'דרום-מזרח', 'southwest': 'דרום-מערב',
  'north-northeast': 'צפון-צפון-מזרח', 'east-northeast': 'מזרח-צפון-מזרח', 'east-southeast': 'מזרח-דרום-מזרח', 'south-southeast': 'דרום-דרום-מזרח',
  'south-southwest': 'דרום-דרום-מערב', 'west-southwest': 'מערב-דרום-מערב', 'west-northwest': 'מערב-צפון-מערב', 'north-northwest': 'צפון-צפון-מערב',
  '{a} to the north': '{a} לכיוון צפון',
  '{a} to the south': '{a} לכיוון דרום',
  '{a} to the east': '{a} לכיוון מזרח',
  '{a} to the west': '{a} לכיוון מערב',
  '{a} to the northeast': '{a} לכיוון צפון-מזרח',
  '{a} to the northwest': '{a} לכיוון צפון-מערב',
  '{a} to the southeast': '{a} לכיוון דרום-מזרח',
  '{a} to the southwest': '{a} לכיוון דרום-מערב',
  '{a} to the north-northeast': '{a} לכיוון צפון-צפון-מזרח',
  '{a} to the east-northeast': '{a} לכיוון מזרח-צפון-מזרח',
  '{a} to the east-southeast': '{a} לכיוון מזרח-דרום-מזרח',
  '{a} to the south-southeast': '{a} לכיוון דרום-דרום-מזרח',
  '{a} to the south-southwest': '{a} לכיוון דרום-דרום-מערב',
  '{a} to the west-southwest': '{a} לכיוון מערב-דרום-מערב',
  '{a} to the west-northwest': '{a} לכיוון מערב-צפון-מערב',
  '{a} to the north-northwest': '{a} לכיוון צפון-צפון-מערב',
  '{a} loops': 'סיבובים: {a}',
  '{a} loop': 'סיבוב: {a}',
  'Same way there and back': 'אותה דרך לשם וחזרה',
  'One way: finishes at {a}, not back at the start': 'כיוון אחד: הסיום ביעד ({a}), לא בנקודת ההתחלה',
  'your destination': 'היעד שלך',
  'Takes the long way round for your distance: the direct way is {d}': 'הולך בדרך הארוכה בשביל המרחק שביקשת: הדרך הישירה היא {d}',
  '{a} climb · {b} descent': '{a} עלייה · {b} ירידה',
  'No road crossings': 'ללא חציות כביש',
  '{n} road crossing': 'חציית כביש אחת',
  '{n} road crossings': '{n} חציות כביש',
  '{n} traffic light': 'רמזור אחד',
  '{n} traffic lights': '{n} רמזורים',
  '{a} · {b}': '{a} · {b}',
  'no traffic lights': 'ללא רמזורים',
  'No traffic lights': 'ללא רמזורים',
  'no road crossings': 'ללא חציות כביש',
  '{n}% on {a}, {m}% on {b}': '{n}% על {a}, {m}% על {b}',
  '{n}% on {a}, the rest on {b}': '{n}% על {a}, השאר על {b}',
  'All of it on {a}': 'כולו על {a}',
  'park paths': 'שבילי פארק',
  'waterfront paths': 'שבילי חוף',
  'the seafront promenade': 'טיילת החוף',
  'car-free paths': 'שבילים ללא מכוניות',
  'quiet streets': 'רחובות שקטים',
  'streets': 'רחובות',
  'City streets': 'רחובות העיר',
  'Mostly quiet streets': 'בעיקר רחובות שקטים',
  'City streets near the green': 'רחובות העיר ליד הירוק',
  'City streets near the water': 'רחובות העיר ליד המים',
  'Mostly quiet streets near the green': 'בעיקר רחובות שקטים ליד הירוק',
  'Mostly quiet streets near the water': 'בעיקר רחובות שקטים ליד המים',
  '{n}% on unpaved lanes and tracks': '{n}% על דרכי עפר ושבילים',
  '{d} on unpaved lanes and tracks': '{d} על דרכי עפר ושבילים',
  '{d} on a road with no sidewalk': '{d} על כביש ללא מדרכה',
  '{d} without street lights': '{d} ללא תאורת רחוב',
  'Passes {n} sight: {a}': 'עובר ליד אתר אחד: {a}',
  'Passes {n} sights: {a}': 'עובר ליד {n} אתרים: {a}',
  ' +{n} more': ' +{n} נוספים',
  'Longer than asked: the way there alone is {d}': 'ארוך מהמבוקש: הדרך לשם לבדה היא {d}',
  'No street found near your start: starts at the track': 'לא נמצא רחוב ליד נקודת ההתחלה: מתחיל במסלול הריצה',
  'No way in found on the map: starts at {a}': 'לא נמצאה כניסה במפה: נקודת הפתיחה היא {a}',
  'Starts at {a}': 'נקודת פתיחה: {a}',
  'Car-free and flat': 'ללא מכוניות ושטוח',
  'Passes {n} sight': 'עובר ליד אתר אחד',
  'Passes {n} sights': 'עובר ליד {n} אתרים',
  'Laps done. Head back the same way': 'ההקפות הסתיימו. חזור באותה הדרך',
  'Head back the same way': 'חזור באותה הדרך',
  'In {d}, laps done. Head back the same way': 'בעוד {d}, ההקפות מסתיימות. חזור באותה הדרך',
  'In {d}, head back the same way': 'בעוד {d}, חזור באותה הדרך',
  '{n} laps of the {a} track': '{n} הקפות של מסלול {a}',
  '{n} lap of the {a} track': 'הקפה אחת של מסלול {a}',
  '{n} loops of {a} inside the park': '{n} סיבובים של {a} בתוך הפארק',
  '{n} loop of {a} inside the park': 'סיבוב אחד של {a} בתוך הפארק',
  '{d} to get there and back the same way': '{d} להגיע לשם ובחזרה באותה הדרך',
  '{d} to get there and back': '{d} להגיע לשם ובחזרה',
  'Laps plus the way there and back from your start': 'הקפות ועוד הדרך לשם ובחזרה מנקודת ההתחלה',
  '{a} · {b} · {d} in total': '{a} · {b} · {d} בסך הכול',
  'One lap is {d}': 'הקפה אחת היא {d}',
  'One loop is {d}': 'סיבוב אחד הוא {d}',
  'How many kilometers do you want to run?': 'כמה קילומטרים תרצה לרוץ?',
  'How many miles do you want to run?': 'כמה מיילים תרצה לרוץ?',
  'Plan laps': 'תכנן הקפות',
  'Loops in {a}': 'סיבובים: {a}',
  'Run loops here': 'רוץ סיבובים כאן',
  'Run laps here': 'רוץ הקפות כאן',
  'No running track outline on the map for this stadium': 'אין קו מתאר של מסלול ריצה במפה לאצטדיון הזה',
  '{a} athletics track': 'מסלול אתלטיקה של {a}',
  '{a} stadium': 'אצטדיון {a}',
  'stadium': 'אצטדיון',
  'park loop of {a}': 'סיבוב בפארק של {a}',
  '{a} · {b} away': '{a} · במרחק {b}',
  '{a} · {b} from your start': '{a} · {b} מנקודת ההתחלה',
  'Looking up its website…': 'מחפש את האתר שלו…',
  'Website · {a}': 'אתר · {a}',
  'Wikipedia': 'ויקיפדיה',
  'Search the web': 'חפש ברשת',
  'Google Maps': 'מפות Google',
  'Hours: {a}': 'שעות: {a}',
  'Free entry': 'כניסה חופשית',
  'Entry fee': 'כניסה בתשלום',
  'Members only': 'לחברים בלבד',

  // Run screen
  'Starting…': 'מתחילים…',
  'To the route': 'אל המסלול',
  'Your run starts where you meet the line': 'הריצה מתחילה כשתפגוש את הקו',
  'Off route': 'מחוץ למסלול',
  'Head back to the colored line': 'חזור אל הקו הצבעוני',
  'Route complete': 'המסלול הושלם',
  'Keep going if you like. End run when you’re done.': 'המשך אם תרצה. סיים ריצה כשתסיים.',
  'Keep going, or end the run': 'המשך, או סיים את הריצה',
  'Run ended': 'הריצה הסתיימה',
  '{d} away': 'במרחק {d}',
  'Re-center': 'מרכז',
  'km run': 'ק"מ שרצת',
  'mi run': 'מייל שרצת',
  'km to go': 'ק"מ נותרו',
  'mi to go': 'מייל נותרו',
  'Mute': 'השתק',
  'Unmute': 'בטל השתקה',
  'Pause': 'השהה',
  'Resume': 'המשך',
  'End run': 'סיים ריצה',
  'Tap again to end': 'הקש שוב לסיום',
  'Take me back to the start': 'קח אותי חזרה להתחלה',
  "If you are signed in you can share a run live. Only when you choose to, and only for that run, RunTheTown's server then keeps your first name, the planned route, where you are and the line you have run, so that whoever has your link can follow the run on a map. Anyone who has the link can look, so send it only to people you trust. The server erases all of it two hours after the run ends, at once when you stop sharing, and after six hours without word from your phone. A run you do not share sends none of this.": 'אם התחברת, אפשר לשתף ריצה בשידור חי. רק כשבוחרים בכך, ורק לאותה ריצה, השרת של RunTheTown שומר את שמך הפרטי, את המסלול המתוכנן, את מיקומך ואת הקו שרצת, כדי שמי שמחזיק בקישור שלך יוכל לעקוב אחרי הריצה על מפה. כל מי שמחזיק בקישור יכול לצפות, ולכן כדאי לשלוח אותו רק לאנשים שסומכים עליהם. השרת מוחק את הכול שעתיים אחרי סיום הריצה, מיד כשמפסיקים לשתף, ואחרי שש שעות בלי עדכון מהטלפון. ריצה שלא שותפה אינה שולחת דבר מכל זה.',
  // The directions' voice in a language other than Hebrew (Hebrew has its own lines).
  'Directions are read by {name}.': 'ההנחיות מוקראות על ידי {name}.',
  'No voice for this language was found on this device, so directions are spoken in English. On iPhone: Settings → Accessibility → Spoken Content → Voices.': 'לא נמצא במכשיר קול לשפה הזאת, ולכן ההנחיות נאמרות באנגלית. באייפון: הגדרות ← נגישות ← תוכן מוקרא ← קולות.',
  // Where locals run.
  '{n}% on paths local runners use': '{n}% בשבילים שרצים מקומיים משתמשים בהם',
  'Add my runs to the count': 'הוסף את הריצות שלי לספירה',
  'No name, and never a run’s first and last 300 m.': 'בלי שם, ולעולם בלי 300 המטרים הראשונים והאחרונים של ריצה.',
  'Route cards may say how much of a route is on paths local runners use. That comes from running routes marked on the map and from a count RunTheTown keeps: how many runs passed each stretch of path. A run is added to that count only if you are logged in and turned on “Add my runs” in Settings; it is added without your name and without its first and last 300 metres, and only the count is kept, not the run.': 'כרטיסי המסלול עשויים לציין כמה מהמסלול עובר בשבילים שרצים מקומיים משתמשים בהם. המידע מגיע ממסלולי ריצה המסומנים במפה ומספירה ש-RunTheTown שומרת: כמה ריצות עברו בכל קטע שביל. ריצה מתווספת לספירה רק אם אתה מחובר והפעלת את "הוסף את הריצות שלי" בהגדרות; היא מתווספת בלי שמך ובלי 300 המטרים הראשונים והאחרונים שלה, ונשמרת רק הספירה, לא הריצה.',
  // "No route here", log out everywhere, a route onto a watch, and what the Terms say of them.
  'No route came out for this start.': 'לא נמצא מסלול מנקודת ההתחלה הזאת.',
  'Tell RunTheTown, without your name': 'ספר על כך ל-RunTheTown, בלי שמך',
  'Thank you. Sent without your name: the place, what you asked for, and what the planner said.': 'תודה. נשלח בלי שמך: המקום, מה שביקשת ומה שהמתכנן השיב.',
  'The note could not be sent just now.': 'לא ניתן היה לשלוח את ההודעה כרגע.',
  'Log out everywhere': 'התנתק מכל המכשירים',
  'Logged out on every device. Your runs stay on this phone.': 'התנתקת מכל המכשירים. הריצות שלך נשארות בטלפון הזה.',
  'Export GPX for a watch': 'ייצוא GPX לשעון',
  'Where locals run': 'היכן רצים המקומיים',
  'Log in to turn this on.': 'היכנס כדי להפעיל.',
  'In the share sheet choose Garmin Connect, or your watch’s own app: the route opens there as a course.': 'בחר בגיליון השיתוף את Garmin Connect, או את האפליקציה של השעון שלך: המסלול ייפתח שם כמסלול לריצה.',
  'The route is in your downloads as a GPX file. Open it with Garmin Connect, or your watch’s own app, to send it to the watch.': 'המסלול נמצא בהורדות כקובץ GPX. פתח אותו ב-Garmin Connect, או באפליקציה של השעון שלך, כדי לשלוח אותו לשעון.',
  'The route could not be made into a file.': 'לא ניתן היה ליצור קובץ מהמסלול.',
  'A route you download to run later is kept on this device, with the map around it, for 14 days or until you delete it in Settings. It is not sent anywhere.': 'מסלול שהורדת כדי לרוץ בו מאוחר יותר נשמר במכשיר הזה, עם המפה שסביבו, למשך 14 יום או עד שתמחק אותו בהגדרות. הוא אינו נשלח לשום מקום.',
  'When no route comes out for a start, the app offers to tell RunTheTown. Only if you tap it, a note is sent with the place to about a hundred metres, the distance and kind of run you asked for, and what the planner said: no name, no account, nothing you typed. It is kept ninety days.': 'כשלא נמצא מסלול מנקודת התחלה, האפליקציה מציעה לספר על כך ל-RunTheTown. רק אם תקיש, תישלח הודעה עם המקום בדיוק של כמאה מטרים, המרחק וסוג הריצה שביקשת ומה שהמתכנן השיב: בלי שם, בלי חשבון ובלי דבר שהקלדת. היא נשמרת תשעים יום.',
  // For hotels: the page a hotel asks for its card on.
  'For hotels': 'למלונות',
  'Give your guests running routes from your front door.': 'תנו לאורחים שלכם מסלולי ריצה מפתח המלון.',
  'Print a card with a code. A guest scans it and gets running routes from your door, free, with no sign-up. We check that each request comes from the hotel.': 'הדפיסו כרטיס עם קוד. אורח סורק אותו ומקבל מסלולי ריצה מפתח המלון, בחינם וללא הרשמה. אנחנו בודקים שכל בקשה מגיעה מהמלון.',
  '1. Your hotel': '1. המלון שלכם',
  'Hotel name': 'שם המלון',
  'As guests know it': 'כפי שהאורחים מכירים אותו',
  'Front door': 'פתח המלון',
  "Search the hotel's address": 'חפשו את כתובת המלון',
  'Clear the address': 'נקה את הכתובת',
  'Routes will start at the address you choose.': 'המסלולים יתחילו בכתובת שתבחרו.',
  'Routes will start at {a}, {b}.': 'המסלולים יתחילו כאן: {a}, {b}.',
  'Routes will start at {a}.': 'המסלולים יתחילו כאן: {a}.',
  '2. The run': '2. הריצה',
  'Distance guests are offered first': 'המרחק שיוצע לאורחים תחילה',
  'Kind of run': 'סוג הריצה',
  'A guest can change the distance in the app.': 'האורח יכול לשנות את המרחק באפליקציה.',
  '3. Show it is your hotel': '3. הראו שזה המלון שלכם',
  'Your e-mail address at the hotel': 'כתובת הדוא"ל שלכם במלון',
  "An address at your hotel's own website is checked at once. Any other address is looked at by a person, usually within a day.": 'כתובת באתר של המלון עצמו נבדקת מיד. כל כתובת אחרת נבדקת על ידי אדם, בדרך כלל בתוך יום.',
  'Send me a code': 'שלחו לי קוד',
  'Send a new code': 'שלחו קוד חדש',
  'Code': 'קוד',
  'Confirm': 'אישור',
  'We sent a code to {email}. Type it here.': 'שלחנו קוד אל {email}. הקלידו אותו כאן.',
  'Fill in the hotel name and choose its address first.': 'מלאו תחילה את שם המלון ובחרו את כתובתו.',
  "RunTheTown keeps your hotel's name, the place of its door and this e-mail address, so that the code works and so that we can reach you. Nothing about your guests is kept.": 'RunTheTown שומרת את שם המלון, את מקום הפתח ואת כתובת הדוא"ל הזאת, כדי שהקוד יפעל וכדי שנוכל ליצור אתכם קשר. דבר על האורחים אינו נשמר.',
  'Your card': 'הכרטיס שלכם',
  'Opening your card…': 'פותח את הכרטיס שלכם…',
  'Verified: your address is at the hotel’s own website. Here is your card.': 'אומת: הכתובת שלכם נמצאת באתר של המלון עצמו. הנה הכרטיס שלכם.',
  'Thank you. Your address is not at the hotel’s own website, so a person will check the request. Your card will come to {email}, usually within a day.': 'תודה. הכתובת שלכם אינה באתר של המלון עצמו, ולכן אדם יבדוק את הבקשה. הכרטיס יישלח אל {email}, בדרך כלל בתוך יום.',
  'This request is still being checked. Your card will come by e-mail.': 'הבקשה עדיין בבדיקה. הכרטיס יישלח בדוא"ל.',
  'This request was not approved, so there is no card.': 'הבקשה לא אושרה, ולכן אין כרטיס.',
  'This card link is not valid. You can ask for a new card below.': 'הקישור לכרטיס אינו תקף. אפשר לבקש כרטיס חדש למטה.',
  'Run from our door': 'ריצה מפתח המלון',
  'The code guests scan': 'הקוד שהאורחים סורקים',
  "Scan with your phone's camera for running routes that start here: promenades, parks and quiet streets, with voice guidance.": 'סרקו במצלמת הטלפון וקבלו מסלולי ריצה שמתחילים כאן: טיילות, פארקים ורחובות שקטים, עם הנחיה קולית.',
  'Free · No sign-up · runthetown.app': 'חינם · בלי הרשמה · runthetown.app',
  'Print the card': 'הדפיסו את הכרטיס',
  'Download the code': 'הורידו את הקוד',
  'Copy the link': 'העתיקו את הקישור',
  'Try it as a guest': 'נסו כמו אורח',
  'Put the card at the front desk, in the lift or in the rooms. This page was sent to you by e-mail as well, to print the card again another day.': 'הניחו את הכרטיס בקבלה, במעלית או בחדרים. הדף הזה נשלח אליכם גם בדוא"ל, כדי להדפיס את הכרטיס שוב ביום אחר.',
  'This hotel code is not active.': 'הקוד של המלון הזה אינו פעיל.',
  "A hotel that asks for a card for its guests gives its name, the place of its front door and an e-mail address. RunTheTown's server keeps them so that the code on the card opens routes from that door, and so that we can reach the hotel. A guest who scans the code sends nothing about themselves.": 'מלון שמבקש כרטיס לאורחיו מוסר את שמו, את מקום פתח המלון וכתובת דוא"ל. השרת של RunTheTown שומר אותם כדי שהקוד שעל הכרטיס יפתח מסלולים מאותו פתח, וכדי שנוכל ליצור קשר עם המלון. אורח שסורק את הקוד אינו שולח דבר על עצמו.',
  // A run shared live: the runner's side.
  'Sharing live': 'משותפת בשידור חי',
  'Share live': 'שתף בשידור חי',
  'Sharing: no signal': 'שיתוף: אין קליטה',
  // The notice Android shows during a run.
  'Run in progress': 'הריצה מתנהלת',
  'Directions keep coming with the screen locked. Tap to open your run.': 'ההנחיות ממשיכות גם כשהמסך נעול. הקש כדי לפתוח את הריצה.',
  'Share this run live': 'שיתוף הריצה בשידור חי',
  'This run is shared live': 'הריצה משותפת בשידור חי',
  'Send a link to someone you trust. Whoever has the link sees where you are on the map until you end the run, and for two hours after that sees that you finished. Then it is erased.': 'שלח קישור למישהו שאתה סומך עליו. מי שמחזיק בקישור רואה היכן אתה על המפה עד שתסיים את הריצה, ובמשך שעתיים לאחר מכן רואה שסיימת. אחר כך הכול נמחק.',
  'Whoever has the link sees where you are until you end the run.': 'מי שמחזיק בקישור רואה היכן אתה עד שתסיים את הריצה.',
  'Sharing a run live needs an account, so that only you can show where you are. Sign up or log in from your profile before the run.': 'שיתוף ריצה בשידור חי דורש חשבון, כדי שרק אתה תוכל להראות היכן אתה. הירשם או התחבר מהפרופיל לפני הריצה.',
  'You are shown as {name}.': 'תוצג בשם {name} בדף שהקישור פותח.',
  'No name is shown: your profile has none.': 'לא יוצג שם: בפרופיל שלך אין שם.',
  'Send the link': 'שלח את הקישור',
  'Send the link again': 'שלח שוב את הקישור',
  'Stop sharing': 'הפסק לשתף',
  'Got it': 'הבנתי',
  'Follow my run live on RunTheTown': 'הריצה שלי בשידור חי, באפליקציית RunTheTown',
  'Link copied. Paste it in a message.': 'הקישור הועתק. הדבק אותו בהודעה.',
  'Sharing has stopped.': 'השיתוף הופסק.',
  'Sharing could not start. Check your connection and try again.': 'השיתוף לא התחיל. בדוק את החיבור ונסה שוב.',
  // A run shared live: what the contact sees. Hebrew without a gender for the runner.
  'Opening the run…': 'פותח את הריצה…',
  '{name} is about to start': 'הריצה של {name} עומדת להתחיל',
  'The run is about to start': 'הריצה עומדת להתחיל',
  '{name} is running': '{name} בריצה עכשיו',
  'A runner is on a run': 'הריצה בעיצומה',
  '{name} has paused': '{name} בהפסקה',
  'The runner has paused': 'הריצה בהפסקה',
  '{name} finished the run': 'הריצה של {name} הסתיימה',
  'The run is finished': 'הריצה הסתיימה',
  'No word from {name} for {n} minutes': 'כבר {n} דקות אין עדכון על {name}',
  'No word from the runner for {n} minutes': 'כבר {n} דקות אין עדכון על הריצה',
  'The map moves when the run begins.': 'המפה תזוז כשהריצה תתחיל.',
  'Updated just now': 'עודכן הרגע',
  'Updated {n} seconds ago': 'עודכן לפני {n} שניות',
  'Finished at {time}. This page closes two hours after the run.': 'הסתיימה בשעה {time}. הדף הזה נסגר שעתיים אחרי הריצה.',
  'The phone may have no signal. The line shows the way run so far.': 'ייתכן שלטלפון אין קליטה. הקו מראה את הדרך שנעשתה עד כה.',
  'No connection. Trying again…': 'אין חיבור. מנסה שוב…',
  'km so far': 'ק"מ עד כה',
  'mi so far': 'מייל עד כה',
  'km in all': 'ק"מ בסך הכול',
  'mi in all': 'מייל בסך הכול',
  'km planned': 'ק"מ מתוכננים',
  'mi planned': 'מייל מתוכננים',
  'Plan a run of your own': 'תכנן ריצה משלך',
  'This run is no longer shared': 'הריצה הזאת כבר לא משותפת',
  'A shared run is shown until two hours after it ends, or until the runner stops sharing.': 'ריצה משותפת מוצגת עד שעתיים אחרי סיומה, או עד שהרץ מפסיק לשתף.',
  'Open RunTheTown': 'פתח את RunTheTown',
  'Tap again to head back now': 'הקש שוב כדי לחזור עכשיו',
  'Something wrong here? Report it': 'משהו לא בסדר כאן? דווח',
  'Tap to change the demo speed': 'הקש כדי לשנות את מהירות ההדגמה',
  'Waiting for your position…': 'ממתין למיקום שלך…',
  'No way back was found from here. Keep following the route, or end the run.': 'לא נמצאה דרך חזרה מכאן. המשך לעקוב אחרי המסלול, או סיים את הריצה.',
  'The route now leads back to the start by the shortest safe way.': 'המסלול מוביל עכשיו חזרה להתחלה בדרך הבטוחה הקצרה ביותר.',
  'New route from here. The way back now follows the way you ran out.': 'מסלול חדש מכאן. הדרך חזרה עוקבת עכשיו אחרי הדרך שרצת החוצה.',
  'New route from here: it joins your run a little further on.': 'מסלול חדש מכאן: הוא מתחבר לריצה שלך קצת יותר הלאה.',
  'Turned around: the route now leads back to the start the way you came.': 'סיבוב פרסה: המסלול מוביל עכשיו חזרה להתחלה בדרך שבה באת.',
  'Directions keep coming with the screen locked or the phone in your pocket.': 'ההנחיות ממשיכות גם כשהמסך נעול או שהטלפון בכיס.',
  'Screen stays on during the run. Keep this page open; directions stop if you lock the phone or switch apps.': 'המסך נשאר דולק בזמן הריצה. השאר את הדף פתוח; ההנחיות נפסקות אם תנעל את הטלפון או תחליף אפליקציה.',
  'Keep the screen on and this page open, or directions stop. Turn off auto-lock for the run if you can.': 'השאר את המסך דולק ואת הדף פתוח, אחרת ההנחיות נפסקות. כבה נעילה אוטומטית לזמן הריצה אם אפשר.',
  'This browser can’t speak, so directions are shown on screen only.': 'הדפדפן הזה לא יכול לדבר, ולכן ההנחיות מוצגות על המסך בלבד.',
  'Location access is needed for live directions. Allow it in your browser settings, or try the demo run.': 'נדרשת גישה למיקום בשביל הנחיות חיות. אפשר אותה בהגדרות הדפדפן, או נסה את ריצת ההדגמה.',
  'Waiting for GPS… Go outside with a clear view of the sky.': 'ממתין ל-GPS… צא החוצה למקום עם שמיים פתוחים.',
  'Run complete': 'הריצה הושלמה',
  'Keep this run in your journal?': 'לשמור את הריצה ביומן?',
  'Demo runs are not kept.': 'ריצות הדגמה לא נשמרות.',
  'Save run': 'שמור ריצה',
  'Delete run': 'מחק ריצה',
  'Done': 'סיום',
  'Share this run': 'שתף את הריצה',
  'Saved to My runs.': 'נשמר בריצות שלי.',
  'The run could not be saved.': 'לא ניתן לשמור את הריצה.',
  'Run saved to your journal.': 'הריצה נשמרה ביומן שלך.',
  'Run saved to your journal (no map picture this time).': 'הריצה נשמרה ביומן שלך (ללא תמונת מפה הפעם).',
  'Could not save this run on the phone.': 'לא ניתן לשמור את הריצה בטלפון.',
  'Saved to Apple Health too.': 'נשמר גם ב-Apple Health.',
  // Android's health store.
  'Save runs to Health Connect': 'שמור ריצות ב-Health Connect',
  'Every run you keep becomes an exercise in Health Connect: distance, time and the route': 'כל ריצה שתשמור הופכת לאימון ב-Health Connect: מרחק, זמן והמסלול',
  'Saved to My runs and to Health Connect.': 'נשמר בריצות שלי וב-Health Connect.',
  'Not allowed yet. Turn this on to allow it in Health Connect.': 'עדיין לא אושר. הפעל כדי לאשר זאת ב-Health Connect.',
  'After the run': 'אחרי הריצה',
  // (the page is named as Health Connect itself names it in this language: read off its front page, Dec 13, 2026)
  'To save runs there, allow RunTheTown in Health Connect, under App permissions.': 'כדי לשמור שם ריצות, יש לאשר את RunTheTown ב-Health Connect, תחת "הרשאות שניתנות לאפליקציות".',
  'Run discarded.': 'הריצה נמחקה.',

  // Report
  'What went wrong with this route?': 'מה השתבש במסלול הזה?',
  'What went wrong with “{a}”?': 'מה השתבש ב״{a}״?',
  'What is wrong here? Your position is included.': 'מה לא בסדר כאן? המיקום שלך מצורף.',
  'Closed or private': 'סגור או פרטי',
  'Road with no sidewalk': 'כביש ללא מדרכה',
  'Felt unsafe': 'הרגיש לא בטוח',
  'Wrong directions': 'הנחיות שגויות',
  'Not the scenery promised': 'לא הנוף שהובטח',
  'Something else': 'משהו אחר',
  'Where exactly, and what did you see? (optional)': 'איפה בדיוק, ומה ראית? (לא חובה)',
  'Opens your e-mail app with the report filled in. The route and your position go with it, nothing else.': 'פותח את אפליקציית הדוא"ל שלך עם הדיווח מוכן. המסלול והמיקום שלך מצורפים, ותו לא.',
  'Send report': 'שלח דיווח',
  'Thanks. Your e-mail app opens with the report; just send it.': 'תודה. אפליקציית הדוא"ל נפתחת עם הדיווח; רק שלח אותו.',

  // Spoken directions (navigation.js builds these in English; they are translated piece by piece)
  'In {d}, turn left': 'בעוד {d}, פנה שמאלה',
  'In {d}, turn right': 'בעוד {d}, פנה ימינה',
  'Turn left': 'פנה שמאלה',
  'Turn right': 'פנה ימינה',
  'In {d}, bear left': 'בעוד {d}, פנה קלות שמאלה',
  'In {d}, bear right': 'בעוד {d}, פנה קלות ימינה',
  'Bear left': 'פנה קלות שמאלה',
  'Bear right': 'פנה קלות ימינה',
  'In {d}, make a sharp left': 'בעוד {d}, פנה בחדות שמאלה',
  'In {d}, make a sharp right': 'בעוד {d}, פנה בחדות ימינה',
  'Make a sharp left': 'פנה בחדות שמאלה',
  'Make a sharp right': 'פנה בחדות ימינה',
  'Sharp left': 'חד שמאלה',
  'Sharp right': 'חד ימינה',
  'In {d}, turn around': 'בעוד {d}, סובב פרסה',
  'Turn around and head back the same way': 'סובב פרסה וחזור באותה הדרך',
  "In {d}, you'll be back at the start": 'בעוד {d} תחזור לנקודת ההתחלה',
  'You have arrived back at the start': 'הגעת חזרה לנקודת ההתחלה',
  "In {d}, you'll reach your destination": 'בעוד {d} תגיע ליעד',
  'You have arrived at your destination': 'הגעת ליעד',
  ' onto ': ' לרחוב ',
  ' on ': ' ברחוב ',
  'Lap {n} of {m}.': 'הקפה {n} מתוך {m}.',
  'Lap {n} of {m}': 'הקפה {n} מתוך {m}',
  'In {d}, onto the track': 'בעוד {d}, אל מסלול הריצה',
  'Onto the track': 'אל מסלול הריצה',
  'In {d}, into {a}': 'בעוד {d}, אל {a}',
  'Into {a}': 'אל {a}',
  'Head north': 'המשך צפונה', 'Head south': 'המשך דרומה', 'Head east': 'המשך מזרחה', 'Head west': 'המשך מערבה',
  'Head northeast': 'המשך צפון-מזרחה', 'Head northwest': 'המשך צפון-מערבה', 'Head southeast': 'המשך דרום-מזרחה', 'Head southwest': 'המשך דרום-מערבה',
  'Head out': 'צא לדרך',
  'Follow the new route': 'עקוב אחרי המסלול החדש',
  'Starting your {a} kilometer run.': 'מתחילים ריצה של {a} קילומטר.',
  'Starting your {a} mile run.': 'מתחילים ריצה של {a} מייל.',
  'Run paused.': 'הריצה הושהתה.',
  'Resuming.': 'ממשיכים.',
  'Back on route.': 'חזרת למסלול.',
  "Turned around? Following the route back from here. {d} to go.": 'סובבת פרסה? עוקבים אחרי המסלול חזרה מכאן. נותרו {d}.',
  "Head to the start of the route. It's {d} ahead of you.": 'לך לתחילת המסלול. הוא {d} לפניך.',
  "Head to the start of the route. It's {d} behind you.": 'לך לתחילת המסלול. הוא {d} מאחוריך.',
  "Head to the start of the route. It's {d} to your right.": 'לך לתחילת המסלול. הוא {d} מימינך.',
  "Head to the start of the route. It's {d} to your left.": 'לך לתחילת המסלול. הוא {d} משמאלך.',
  "Head to the start of the route. It's {d} to the {a}.": 'לך לתחילת המסלול. הוא {d} לכיוון {a}.',
  "You're off the route. It's {d} ahead of you.": 'אתה מחוץ למסלול. הוא {d} לפניך.',
  "You're off the route. It's {d} behind you.": 'אתה מחוץ למסלול. הוא {d} מאחוריך.',
  "You're off the route. It's {d} to your right.": 'אתה מחוץ למסלול. הוא {d} מימינך.',
  "You're off the route. It's {d} to your left.": 'אתה מחוץ למסלול. הוא {d} משמאלך.',
  "You're off the route. It's {d} to the {a}.": 'אתה מחוץ למסלול. הוא {d} לכיוון {a}.',
  'On your left: ': 'משמאלך: ',
  'On your right: ': 'מימינך: ',
  'Just ahead: ': 'ממש לפניך: ',
  ', a {a}.': ', {a}.',
  'museum': 'מוזיאון', 'castle': 'טירה', 'palace': 'ארמון', 'fort': 'מבצר', 'city gate': 'שער העיר', 'monument': 'אנדרטה',
  'historic site': 'אתר היסטורי', 'cathedral': 'קתדרלה', 'ruins': 'חורבות', 'attraction': 'אטרקציה', 'lighthouse': 'מגדלור',
  'viewpoint': 'תצפית', 'theatre': 'תיאטרון', 'memorial': 'אנדרטת זיכרון', 'aquarium': 'אקווריום', 'zoo': 'גן חיות',
  'clock tower': 'מגדל שעון', 'town hall': 'בית העירייה', 'artwork': 'יצירת אמנות',
  '{n} kilometer.': '{n} קילומטר.',
  '{n} kilometers.': '{n} קילומטרים.',
  '{n} mile.': '{n} מייל.',
  '{n} miles.': '{n} מייל.',
  '{a}. Last kilometer {p}.': '{a}. הקילומטר האחרון {p}.',
  '{a}. Last mile {p}.': '{a}. המייל האחרון {p}.',
  '{m} minutes {s} seconds per kilometer': '{m} דקות ו-{s} שניות לקילומטר',
  '{m} minutes per kilometer': '{m} דקות לקילומטר',
  '{m} minutes {s} seconds per mile': '{m} דקות ו-{s} שניות למייל',
  '{m} minutes per mile': '{m} דקות למייל',
  "Route complete, you're back at the start. Keep going if you like; press End run when you're done.": 'המסלול הושלם, חזרת לנקודת ההתחלה. המשך אם תרצה; לחץ על סיים ריצה כשתסיים.',
  "Route complete, you're at your destination. Keep going if you like; press End run when you're done.": 'המסלול הושלם, הגעת ליעד. המשך אם תרצה; לחץ על סיים ריצה כשתסיים.',
  'Run finished. {a} in {n} minute.': 'הריצה הסתיימה. {a} בדקה אחת.',
  'Run finished. {a} in {n} minutes.': 'הריצה הסתיימה. {a} ב-{n} דקות.',
  'Run finished. {a} in {n} minute. Average pace {p}.': 'הריצה הסתיימה. {a} בדקה אחת. קצב ממוצע {p}.',
  'Run finished. {a} in {n} minutes. Average pace {p}.': 'הריצה הסתיימה. {a} ב-{n} דקות. קצב ממוצע {p}.',
  '{n} kilometers': '{n} קילומטר',
  '{n} kilometer': 'קילומטר אחד',
  '{n} mile': 'מייל אחד',
  '{n} meters': '{n} מטר',
  '{n} miles': '{n} מייל',
  'one mile': 'מייל אחד',
  'three quarters of a mile': 'שלושה רבעי מייל',
  'half a mile': 'חצי מייל',
  'a quarter mile': 'רבע מייל',
  '{n} feet': '{n} רגל',
  'Taking you back to the start: {d} to go.': 'לוקח אותך חזרה להתחלה: נותרו {d}.',
  'Taking you back to the start: {d} to go. Head {a}.': 'לוקח אותך חזרה להתחלה: נותרו {d}. המשך לכיוון {a}.',
  'Taking you back to the start: {d} to go. Head {a} on {b}.': 'לוקח אותך חזרה להתחלה: נותרו {d}. המשך לכיוון {a} ברחוב {b}.',
  'Turned around? Heading back the way you came. {d} to the start.': 'סובבת פרסה? חוזרים בדרך שבה באת. {d} עד ההתחלה.',
};

// A loop named for a place keeps its theme and adds the place: "Seaside loop to {a}",
// "Loop through {a}", "Hilly park loop along the {a}". One entry per theme and joining
// word, built from the themes' own Hebrew, so that no wide template ("{a} to {b}") is
// let loose on the rest of the app's texts.
const ROUTE_LOOP_THEMES = ['Loop', 'Hilly loop', 'City loop', 'Seaside loop', 'Waterfront loop', 'Park loop', 'Promenade loop', 'Quiet streets loop', 'Country loop', 'Sightseeing loop',
  'Hilly city loop', 'Hilly seaside loop', 'Hilly waterfront loop', 'Hilly park loop', 'Hilly promenade loop', 'Hilly quiet streets loop', 'Hilly country loop'];
const ROUTE_BACK_THEMES = ['Out & back', 'Out & back along the sea', 'Out & back along the water', 'Out & back through the green', 'Sightseeing out & back'];
const ROUTE_LOOP_JOINS = { 'to': 'עד', 'past': 'על פני', 'through': 'דרך', 'along the': 'לאורך', 'along': 'לאורך', 'around': 'סביב' };
const ROUTE_HEADINGS = ['north', 'south', 'east', 'west', 'northeast', 'northwest', 'southeast', 'southwest',
  'north-northeast', 'east-northeast', 'east-southeast', 'south-southeast', 'south-southwest', 'west-southwest', 'west-northwest', 'north-northwest'];
for (const theme of ROUTE_LOOP_THEMES) {
  for (const [en, he] of Object.entries(ROUTE_LOOP_JOINS)) HE_TEXT[`${theme} ${en} {a}`] = `${HE_TEXT[theme]} ${he} {a}`;
}
// The compass names, each written out whole: "Quiet streets loop to the north" must never
// be read as the loop that goes to a place called "the north".
for (const theme of [...ROUTE_LOOP_THEMES, ...ROUTE_BACK_THEMES]) {
  for (const d of ROUTE_HEADINGS) HE_TEXT[`${theme} to the ${d}`] = `${HE_TEXT[theme]} לכיוון ${HE_TEXT[d]}`;
}
// Two routes of one search that would carry the same name: the later one says where it
// heads, in brackets ("Loop along the Spree (north)"), or that it is another way ("(alt)").
// The brackets close the whole name, so these templates are tried before every other.
const ROUTE_BRACKETS = new Set();
for (const d of ROUTE_HEADINGS) {
  HE_TEXT[`{a} (${d})`] = `{a} (${HE_TEXT[d]})`;
  ROUTE_BRACKETS.add(`{a} (${d})`);
}
HE_TEXT['{a} (alt)'] = '{a} (חלופה)';
ROUTE_BRACKETS.add('{a} (alt)');

// Several out-and-backs on one promenade. Two different ones are named for both far ends:
// "Along the sea to {a} and to {b} and back", each end with "to" or "past", one entry
// for every way such a name begins.
const ROUTE_DOUBLE_LEADS = [['Along the sea', 'לאורך הים'], ['Along the water', 'לאורך המים'], ['Through the green', 'דרך הירוק'],
  ['Along the {a}', 'לאורך {a}'], ['Along {a}', 'לאורך {a}'], ['Through {a}', 'דרך {a}']];
const ROUTE_DOUBLE_VERBS = { to: 'עד', past: 'על פני' };
for (const [v, vHe] of Object.entries(ROUTE_DOUBLE_VERBS)) {
  for (const [w, wHe] of Object.entries(ROUTE_DOUBLE_VERBS)) {
    for (const [lead, leadHe] of ROUTE_DOUBLE_LEADS) {
      const [x, y] = lead.includes('{a}') ? ['{b}', '{c}'] : ['{a}', '{b}'];
      HE_TEXT[`${lead} ${v} ${x} and ${w} ${y} and back`] = `${leadHe} ${vHe} ${x} ו${wHe} ${y} וחזרה`;
    }
    HE_TEXT[`Out & back ${v} {a} and ${w} {b}`] = `הלוך ושוב ${vHe} {a} ו${wHe} {b}`;
  }
}
// The end of such a name closes the whole of it, like the brackets above: both ways (two
// out-and-backs the map names no place for), twice, three times (one run again).
HE_TEXT['{a}, both ways'] = '{a}, לשני הכיוונים';
HE_TEXT['{a}, twice'] = '{a}, פעמיים';
HE_TEXT['{a}, {n} times'] = '{a}, {n} פעמים';
for (const k of ['{a}, both ways', '{a}, twice', '{a}, {n} times']) ROUTE_BRACKETS.add(k);

// ---- Lookup ----
// Which table each language reads. A language is offered (LANGUAGES) once its table is here.
const I18N_TABLES = { he: HE_TEXT, es: ES_TEXT, fr: FR_TEXT, de: DE_TEXT, pt: PT_TEXT };
const I18N_DECIMAL_COMMA = new Set(['es', 'fr', 'de', 'pt']);
const I18N_SMALL_AFTER = new Set(['es', 'fr', 'pt']);
const i18nCompiled = {}; // language -> [{ re, out, names }], built on first use
const i18nEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function i18nCompile() {
  const i18nTemplates = (i18nCompiled[uiLang] = []);
  for (const [en, he] of Object.entries(i18nTable())) {
    if (!/\{[a-z]+\}/.test(en)) continue;
    const names = [];
    const re = new RegExp('^' + i18nEsc(en).replace(/\\\{([a-z]+)\\\}/g, (_, k) => { names.push(k); return /^[nms]$/.test(k) ? '(\\d[\\d.,]*)' : '(.+?)'; }) + '$', 's');
    i18nTemplates.push({ re, out: he, names, fixed: ROUTE_BRACKETS.has(en) ? Infinity : en.replace(/\{[a-z]+\}/g, '').length });
  }
  // The template with the most fixed text first: "{a} · {b} · {d} in total" before "{a} · {b}".
  i18nTemplates.sort((p, q) => q.fixed - p.fixed);
}

/** Puts `vars` into the {name} placeholders of `text` (no translation). */
export function fillText(text, vars) {
  return vars ? String(text).replace(/\{([a-z]+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : String(text);
}

// A route named for a place is written in English with the place as the map's English has
// it ("Along the sea to Tel-Aviv Marina and back"). Its Hebrew is made from the same
// sentence with the place as it is written locally ("... to מרינה תל-אביב and back"):
// the app tells us that second form here, and tr() takes it from there.
const i18nLocalForms = new Map();
export function teachLocalForm(text, local) {
  if (text && local && text !== local) i18nLocalForms.set(String(text), String(local));
}

/**
 * The text in the current language. `tr('No runs yet')`; a finished English sentence is
 * matched against the templates, so tr(`Welcome, ${name}.`) works too. Unknown text comes
 * back unchanged.
 */
export function tr(text, depth = 0) {
  const table = i18nTable();
  if (text == null || !table) return text;
  const s = String(text);
  if (Object.hasOwn(table, s)) return table[s];
  // The page's own texts carry line breaks and indentation: matched without them.
  const norm = s.replace(/\s+/g, ' ').trim();
  if (!norm || !/[A-Za-z]/.test(norm)) return s;
  const keepEdges = (he) => s.replace(/^(\s*)[\s\S]*?(\s*)$/, (_, a, b) => a + he + b);
  if (Object.hasOwn(table, norm)) return keepEdges(table[norm]);
  if (depth > 6) return s;
  // A place as it is written locally stands in a Hebrew sentence only: the other languages
  // are written in the letters the map's English names are in.
  if (uiLang === 'he' && i18nLocalForms.has(norm)) return keepEdges(tr(i18nLocalForms.get(norm), depth + 1));
  if (!i18nCompiled[uiLang]) i18nCompile();
  for (const { re, out, names } of i18nCompiled[uiLang]) {
    const m = norm.match(re);
    if (!m) continue;
    const got = {};
    // A number caught from an English sentence has a point; the languages written with a
    // decimal comma get the comma, so a voice says "5,2 kilómetros" as its speakers do.
    names.forEach((k, i) => { got[k] = /^[nms]$/.test(k) && I18N_DECIMAL_COMMA.has(uiLang) ? m[i + 1].replace(/^(\d+)\.(\d+)$/, '$1,$2') : tr(m[i + 1], depth + 1); });
    return keepEdges(fillText(out, got));
  }
  // A direction said after another begins with a small letter ("Bear right, then bear right"):
  // Hebrew has no capitals, so the entry of the capitalised words is the one that answers.
  if (/^[a-z]/.test(norm)) {
    const cap = norm[0].toUpperCase() + norm.slice(1), he = tr(cap, depth + 1);
    // Spanish, French and Portuguese go on in small letters as the English did ("…, luego
    // gira a la derecha"). German is left as the table has it: its nouns keep their capital.
    if (he !== cap) return keepEdges(I18N_SMALL_AFTER.has(uiLang) ? he[0].toLowerCase() + he.slice(1) : he);
  }
  return s;
}

// ---- The page ----
const I18N_SKIP = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE']);
const I18N_ATTRS = ['placeholder', 'aria-label', 'title'];
const i18nSkipped = (el) => !el || I18N_SKIP.has(el.tagName) || !!el.closest?.('[data-no-i18n]');

// One text node: a language on → remember the English and show the translation; English →
// put the English back. (`__he` holds the translation shown, whatever the language; `__lang`
// which language it is in, so a switch from one language to another translates the English
// kept, not the translation.)
function translateTextNode(n) {
  if (i18nSkipped(n.parentElement)) return;
  if (uiLang !== 'en') {
    if (n.__he === n.nodeValue && n.__en != null) {
      if (n.__lang === uiLang) return; // already ours
    } else {
      if (!/[A-Za-z]/.test(n.nodeValue)) return;
      n.__en = n.nodeValue;
    }
    n.__he = tr(n.__en);
    n.__lang = uiLang;
    if (n.__he !== n.nodeValue) n.nodeValue = n.__he;
  } else if (n.__en != null) {
    if (n.nodeValue === n.__he) n.nodeValue = n.__en;
    n.__en = n.__he = null;
  }
}
function translateAttrs(el) {
  if (i18nSkipped(el)) return;
  for (const attr of I18N_ATTRS) {
    if (!el.hasAttribute(attr)) continue;
    const en = `__en_${attr}`, he = `__he_${attr}`, lang = `__lang_${attr}`, now = el.getAttribute(attr);
    if (uiLang !== 'en') {
      if (el[he] === now && el[en] != null) { if (el[lang] === uiLang) continue; } else el[en] = now;
      el[he] = tr(el[en]);
      el[lang] = uiLang;
      if (el[he] !== now) el.setAttribute(attr, el[he]);
    } else if (el[en] != null) {
      if (now === el[he]) el.setAttribute(attr, el[en]);
      el[en] = el[he] = null;
    }
  }
}
function translateTree(root) {
  if (root.nodeType === 3) return translateTextNode(root);
  if (root.nodeType !== 1 || i18nSkipped(root)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) translateTextNode(n);
  translateAttrs(root);
  for (const el of root.querySelectorAll(I18N_ATTRS.map((a) => `[${a}]`).join(','))) translateAttrs(el);
}

/**
 * Puts the whole page into the current language and sets the writing direction
 * (right to left for Hebrew). Call after setLanguage().
 */
export function applyLanguage(root = globalThis.document?.body) {
  if (!root) return;
  document.documentElement.lang = uiLang;
  document.documentElement.dir = uiLang === 'he' ? 'rtl' : 'ltr';
  translateTree(root);
}

/** From now on, every text the app writes to the page is translated as it lands. Call once. */
export function watchLanguage(root = globalThis.document?.body) {
  if (!root || typeof MutationObserver === 'undefined') return null;
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') { for (const n of r.addedNodes) translateTree(n); }
      else if (r.type === 'characterData') {
        // Rewritten in place: in English the remembered copy is stale; in Hebrew it is new English to translate.
        if (uiLang !== 'en') translateTextNode(r.target);
        else if (r.target.__en != null && r.target.nodeValue !== r.target.__en) r.target.__en = r.target.__he = null;
      } else if (r.type === 'attributes' && uiLang !== 'en') translateAttrs(r.target);
    }
  });
  obs.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: I18N_ATTRS });
  return obs;
}
