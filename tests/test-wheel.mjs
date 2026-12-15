// The wheel of the distance and the time (js/wheel.js): what its two columns mean, and that the
// value it gives never leaves the planner's limits, wherever the columns are turned.
import { distanceWheel, timeWheel, paceWheel, wheelValue } from '../js/wheel.js';
let failures = 0;
const check = (ok, what) => { console.log(`  ${ok ? 'PASS' : 'FAIL'} ${what}`); if (!ok) failures++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('Wheel: a distance in kilometers');
{
  const w = distanceWheel(1, 42.2);
  check(w.cols[0][0] === 1 && w.cols[0].at(-1) === 42 && w.cols[0].length === 42 && same(w.cols[1], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 'the columns are the whole kilometers from 1 to 42 and the ten tenths');
  check(same(w.split(5), [5, 0]) && same(w.split(7.3), [7, 3]) && same(w.split(4.9), [4, 9]) && same(w.split(42.2), [42, 2]) && same(w.split(21.1), [21, 1]), 'a distance is put on the columns exactly: 7.3 is 7 and .3, 4.9 is 4 and .9');
  check(w.join(7, 3) === 7.3 && w.join(4, 9) === 4.9 && w.join(13, 7) === 13.7 && w.join(1, 1) === 1.1, 'and read back from them to one tenth, with no stray digits');
  let exact = true;
  for (let t = 10; t <= 422; t++) { const v = t / 10, [a, b] = w.split(v); if (wheelValue(w, a, b) !== Math.round(v * 10) / 10) exact = false; }
  check(exact, 'every tenth from 1.0 to 42.2 can be chosen and comes back as itself');
  check(wheelValue(w, 42, 9) === 42.2 && wheelValue(w, 42, 3) === 42.2 && wheelValue(w, 42, 2) === 42.2 && wheelValue(w, 42, 1) === 42.1, 'turned past the marathon (42 and .9) the value is 42.2, never more');
  check(same(w.split(wheelValue(w, 42, 9)), [42, 2]), 'and the columns it springs back to are 42 and .2');
  check(w.text[0](5) === '5' && w.text[1](0) === '.0' && w.text[1](7) === '.7', 'the rows read "5" and ".0"');
}

console.log('Wheel: a distance in miles');
{
  const w = distanceWheel(0.6, 26.2);
  check(w.cols[0][0] === 0 && w.cols[0].at(-1) === 26, 'the whole miles start at 0, since the shortest run is 0.6 of a mile');
  check(wheelValue(w, 0, 0) === 0.6 && wheelValue(w, 0, 3) === 0.6 && wheelValue(w, 0, 7) === 0.7 && wheelValue(w, 26, 9) === 26.2, 'under 0.6 the value is 0.6, over 26.2 it is 26.2');
  check(same(w.split(wheelValue(w, 0, 0)), [0, 6]) && same(w.split(3.1), [3, 1]), '0 and .0 springs back to 0 and .6; a 5 km route is 3 and .1');
}

console.log('Wheel: a time');
{
  const w = timeWheel(10, 360);
  check(same(w.cols[0], [0, 1, 2, 3, 4, 5, 6]) && same(w.cols[1], [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]), 'the columns are the hours from 0 to 6 and the minutes in fives');
  check(same(w.split(30), [0, 30]) && same(w.split(90), [1, 30]) && same(w.split(360), [6, 0]) && w.join(1, 30) === 90, '90 minutes is 1 hour and 30');
  check(wheelValue(w, 0, 0) === 10 && wheelValue(w, 0, 5) === 10 && wheelValue(w, 0, 10) === 10 && wheelValue(w, 0, 15) === 15, 'under ten minutes (0 h 00, 0 h 05) the value is 10');
  check(wheelValue(w, 6, 0) === 360 && wheelValue(w, 6, 55) === 360 && same(w.split(wheelValue(w, 6, 55)), [6, 0]), 'over six hours (6 h 55) it is 6 hours, and the minutes spring back to 00');
  check(w.text[1](5) === '05' && w.text[1](0) === '00' && w.text[0](1) === '1', 'the minutes are written with two digits');
  let inside = true;
  for (const a of w.cols[0]) for (const b of w.cols[1]) { const v = wheelValue(w, a, b); if (v < 10 || v > 360) inside = false; }
  check(inside, 'no pair of rows gives a time outside 10 minutes to 6 hours');
}

console.log('Wheel: a pace');
{
  const w = paceWheel(180, 600);
  check(same(w.cols[0], [3, 4, 5, 6, 7, 8, 9, 10]) && w.cols[1].length === 12 && w.cols[1][1] === 5 && w.cols[1].at(-1) === 55, 'the columns are the minutes from 3 to 10 and the seconds in fives');
  check(same(w.split(390), [6, 30]) && w.join(6, 30) === 390 && same(w.split(180), [3, 0]) && same(w.split(600), [10, 0]), '6:30 a kilometer is 6 and :30');
  check(w.text[0](6) === '6' && w.text[1](30) === ':30' && w.text[1](5) === ':05' && w.text[1](0) === ':00', 'the rows read "6" and ":30"');
  check(wheelValue(w, 10, 55) === 600 && wheelValue(w, 10, 5) === 600 && wheelValue(w, 3, 0) === 180 && same(w.split(wheelValue(w, 10, 55)), [10, 0]), 'slower than 10:00 the value is 10:00, and the seconds spring back to :00');
  const mi = paceWheel(300, 960);
  check(mi.cols[0][0] === 5 && mi.cols[0].at(-1) === 16 && wheelValue(mi, 16, 30) === 960, 'a mile: from 5:00 to 16:00');
  let inside = true;
  for (const a of w.cols[0]) for (const b of w.cols[1]) { const v = wheelValue(w, a, b); if (v < 180 || v > 600) inside = false; }
  check(inside, 'no pair of rows gives a pace outside 3:00 to 10:00');
}

console.log(failures ? `\n${failures} wheel test(s) FAILED` : '\nAll wheel tests passed');
process.exit(failures ? 1 : 0);
