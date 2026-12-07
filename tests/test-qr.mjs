// The QR code the app draws itself (js/qr.js), for the hotel card.
//
// A code cannot be judged by eye, and Node has no scanner. So each code below was drawn once
// and read back by a real one (macOS's own QR detector, Dec 6, 2026: every text came back
// exactly, at least one code of each size from version 1 to 15), and its pattern's fingerprint is
// kept here. A change to qr.js that alters a single module of any of them fails this suite,
// and must be read back by a scanner again before the fingerprints are replaced.
import { createHash } from 'node:crypto';
import { qrMatrix, qrSvg, qrVersionFor } from '../js/qr.js';

let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };
const fingerprint = (m) => createHash('sha256').update(m.map((r) => r.map((b) => (b ? 1 : 0)).join('')).join('\n')).digest('hex').slice(0, 16);

// [text, version, fingerprint of the pattern a scanner read back]
const READ_BACK = [
  ["RTT", 1, '5d8462d47f95e06c'],
  ["https://runthetown.app/", 2, '8d2eb229920366d8'],
  ["https://runthetown.app/?live=Ab3dEf6hIj", 3, '96ba88c7fc4ce3ac'],
  ["מלון על הים, תל אביב: ריצה מהדלת", 4, '6076333a379b630a'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=Hotel&km=5&plan=1", 5, '51f5cb24f5273649'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=Dan%20Panorama%20Tel%20Aviv&km=5&plan=1", 6, '2f5c47bdd17de040'],
  ["https://runthetown.app/?start=-33.85678,151.21530&name=The%20Langham%20Sydney%20Observatory%20Hill&km=8&mode=tour&plan=1", 7, '80461c0e5f04fa61'],
  ["https://runthetown.app/?start=48.85837,2.29448&name=H%C3%B4tel%20de%20la%20Tour%20Eiffel%20et%20du%20Champ%20de%20Mars%20Paris&km=10&mode=tour&plan=1", 8, '4436298ede236201'],
  ["https://runthetown.app/?start=52.51627,13.37770&name=Hotel%20am%20Brandenburger%20Tor%20und%20Tiergarten%20Berlin%20Mitte%20Unter%20den%20Linden&km=10&mode=tour&plan=1&x=12", 9, '9679caf92065ee8b'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=%D7%9E%D7%9C%D7%95%D7%9F%20%D7%93%D7%9F%20%D7%A4%D7%A0%D7%95%D7%A8%D7%9E%D7%94%20%D7%AA%D7%9C%20%D7%90%D7%91%D7%99%D7%91&km=5&plan=1", 10, '3cc44b255ae8e3dd'],
  ['x'.repeat(213), 10, 'f8a692e420006d88'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=%D7%9E%D7%9C%D7%95%D7%9F%20%D7%93%D7%9F%20%D7%A4%D7%A0%D7%95%D7%A8%D7%9E%D7%94%20%D7%AA%D7%9C%20%D7%90%D7%91%D7%99%D7%91%20%D7%A2%D7%9C%20%D7%97%D7%95%D7%A3%20%D7%94%D7%99%D7%9D%20&km=5&plan=1", 11, '3a74e54b8dd05129'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=%D7%9E%D7%9C%D7%95%D7%9F%20%D7%93%D7%9F%20%D7%A4%D7%A0%D7%95%D7%A8%D7%9E%D7%94%20%D7%AA%D7%9C%20%D7%90%D7%91%D7%99%D7%91%20%D7%A2%D7%9C%20%D7%97%D7%95%D7%A3%20%D7%94%D7%99%D7%9D%20%D7%95%D7%94%D7%98%D7%99%D7%99%D7%9C&km=5&plan=1", 12, '9ba079557de2aac2'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=%D7%9E%D7%9C%D7%95%D7%9F%20%D7%93%D7%9F%20%D7%A4%D7%A0%D7%95%D7%A8%D7%9E%D7%94%20%D7%AA%D7%9C%20%D7%90%D7%91%D7%99%D7%91%20%D7%A2%D7%9C%20%D7%97%D7%95%D7%A3%20%D7%94%D7%99%D7%9D%20%D7%95%D7%94%D7%98%D7%99%D7%99%D7%9C%D7%AA%20%D7%94%D7%99%D7%A4%D7%94&km=5&plan=1", 13, '9f94271734d8fcf1'],
  ["https://runthetown.app/?start=32.07950,34.83450&name=%D7%9E%D7%9C%D7%95%D7%9F%20%D7%93%D7%9F%20%D7%A4%D7%A0%D7%95%D7%A8%D7%9E%D7%94%20%D7%AA%D7%9C%20%D7%90%D7%91%D7%99%D7%91%20%D7%A2%D7%9C%20%D7%97%D7%95%D7%A3%20%D7%94%D7%99%D7%9D%20%D7%95%D7%94%D7%98%D7%99%D7%99%D7%9C%D7%AA%20%D7%94%D7%99%D7%A4%D7%94%20%D7%91%D7%99%D7%95%D7%AA%D7%A8%20%D7%91&km=5&plan=1", 14, '87ac50fe81387210'],
  ['y'.repeat(412), 15, '0b1aad4d28c99084'],
];

for (const [text, version, print] of READ_BACK) {
  const bytes = new TextEncoder().encode(text).length;
  const m = qrMatrix(text);
  check(qrVersionFor(bytes) === version && m.length === 17 + 4 * version && m.every((row) => row.length === m.length), `${bytes} bytes make a version ${version} code, ${m.length} modules a side`);
  check(fingerprint(m) === print, `and its pattern is the one a scanner read back (${text.slice(0, 44)}${text.length > 44 ? '…' : ''})`);
}

// What every code has, whatever it says.
{
  const m = qrMatrix('https://runthetown.app/?start=32.07950,34.83450&name=Hotel&km=5&plan=1');
  const n = m.length;
  const corner = (r0, c0) => [0, 1, 2, 3, 4, 5, 6].every((i) => m[r0][c0 + i] && m[r0 + 6][c0 + i] && m[r0 + i][c0] && m[r0 + i][c0 + 6]) && m[r0 + 3][c0 + 3] && !m[r0 + 1][c0 + 1] && !m[r0 + 5][c0 + 5];
  check(corner(0, 0) && corner(0, n - 7) && corner(n - 7, 0), 'the three corner squares a scanner looks for');
  check([8, 10, 12, 14].every((i) => m[6][i] && !m[6][i + 1] && m[i][6] && !m[i + 1][6]) && m[n - 8][8], 'the dotted lines between them, and the module that is always dark');
  const share = m.flat().filter(Boolean).length / (n * n);
  check(share > 0.38 && share < 0.62, `about as much dark as light, so no scanner is dazzled (${Math.round(share * 100)}% dark)`);
}

// The limits, and the picture.
{
  check(qrVersionFor(0) === 1 && qrVersionFor(14) === 1 && qrVersionFor(15) === 2 && qrVersionFor(213) === 10 && qrVersionFor(214) === 11 && qrVersionFor(412) === 15 && qrVersionFor(413) === 0, 'a longer text takes a bigger code, up to 412 bytes');
  let refused = false;
  try { qrMatrix('x'.repeat(413)); } catch { refused = true; }
  check(refused, 'a text too long for any code is refused, not cut short');
  const svg = qrSvg('https://runthetown.app/');
  check(svg.startsWith('<svg') && /viewBox="0 0 33 33"/.test(svg) && (svg.match(/M\d+ \d+h1v1h-1z/g) || []).length === qrMatrix('https://runthetown.app/').flat().filter(Boolean).length, 'the picture is one square for each dark module, with the quiet margin of four modules around');
  check(!/<script|href=|http/i.test(svg.replace('http://www.w3.org/2000/svg', '')), 'and nothing in it is fetched from anywhere');
  check(JSON.stringify(qrMatrix('RunTheTown')) === JSON.stringify(qrMatrix('RunTheTown')), 'the same text always makes the same code');
}

console.log(failures ? `\n${failures} QR test(s) FAILED` : '\nAll QR tests passed');
process.exit(failures ? 1 : 0);
