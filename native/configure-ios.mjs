#!/usr/bin/env node
// Configures the Xcode project for RunTheTown's native pieces (see configure-ios.rb) and
// writes the permission texts, in English and Hebrew, and the Live Activity switch. Part of
// `npm run ios`; safe to rerun. Uses the Ruby and xcodeproj gem that CocoaPods brings.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const plist = join(root, 'ios/App/App/Info.plist');

// The sentences iOS shows when it asks for a permission live in one table, in every language.
// They are written out again at every run, so that a corrected sentence reaches the project; the
// Watch app's are written by configure-ios.rb, because Xcode makes that app's Info.plist itself.
const table = JSON.parse(readFileSync(join(root, 'native/ios-permission-texts.json'), 'utf8'));
const texts = table.app;

// Looked at before anything is written: a text left out would reach the runner as an empty question.
const LANGUAGES = ['en', 'he'];
const missing = ['app', 'watch'].flatMap((part) => Object.entries(table[part]).flatMap(([key, text]) => LANGUAGES.filter((language) => !text[language]?.trim()).map((language) => `${part} ${key} (${language})`)));
if (missing.length) throw new Error(`native/ios-permission-texts.json has no text for ${missing.join(', ')}`);

const inPlist = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' }));

// A permission added in Xcode and not in the table would have no Hebrew. It is not deleted here,
// since iOS closes an app that asks for something it does not explain: whoever added it decides.
const unknown = Object.keys(inPlist).filter((key) => /^NS\w+UsageDescription$/.test(key) && !texts[key]);
if (unknown.length) throw new Error(`Info.plist explains ${unknown.join(', ')}, which native/ios-permission-texts.json does not hold: add it there in every language, or take it out of Info.plist`);

// plutil and not PlistBuddy, which loses an apostrophe or a quotation mark inside a text.
for (const [key, text] of Object.entries(texts)) {
  if (inPlist[key] === text.en) continue;
  execFileSync('plutil', ['-replace', key, '-string', text.en, plist]);
  console.log(`Info.plist: ${key} written`);
}
if (inPlist.NSSupportsLiveActivities !== true) {
  execFileSync('plutil', ['-replace', 'NSSupportsLiveActivities', '-bool', 'YES', plist]);
  console.log('Info.plist: NSSupportsLiveActivities written');
}

// One small file per language, which iOS looks for by its name. English has one too, although
// Info.plist already says it: that makes English plainly a language of the app, and not only the
// one to fall back on. The right-to-left mark is written as a code so that it can be seen.
const quoted = (text) => `"${text.replace(/["\\]/g, '\\$&').replace(/\u200F/g, '\\U200F')}"`;
for (const language of LANGUAGES) {
  const folder = join(root, `ios/App/App/${language}.lproj`);
  const file = join(folder, 'InfoPlist.strings');
  const lines = Object.entries(texts).map(([key, text]) => `"${key}" = ${quoted(text[language])};\n`);
  const content = `/* Written by native/configure-ios.mjs from native/ios-permission-texts.json. Change a text there. */\n${lines.join('')}`;
  if (existsSync(file) && readFileSync(file, 'utf8') === content) continue;
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, content);
  console.log(`${language}.lproj/InfoPlist.strings written`);
}

// Ruby with the xcodeproj gem: CocoaPods' own copy (Homebrew), else whatever `gem` installed.
const cellar = '/opt/homebrew/Cellar/cocoapods';
let env = { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' };
if (existsSync(cellar)) {
  const v = readdirSync(cellar).sort().pop();
  const gems = join(cellar, v, 'libexec');
  if (existsSync(join(gems, 'gems'))) env = { ...env, GEM_HOME: gems }; // GEM_PATH is left alone so Ruby's own default gems (rexml) stay visible
}
// Homebrew's Ruby (the one CocoaPods was built for), not the old system one.
const ruby = ['/opt/homebrew/opt/ruby/bin/ruby', '/usr/local/opt/ruby/bin/ruby'].find((p) => existsSync(p)) || 'ruby';
execFileSync(ruby, [join(root, 'native/configure-ios.rb')], { stdio: 'inherit', env });
