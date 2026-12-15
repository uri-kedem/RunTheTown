// The wheel the runner turns to choose a distance or a time: upright columns of numbers under
// a band, as on the phone's own timer. Each column is turned by itself (kilometers and tenths,
// or hours and minutes); the row under the band is the choice. Nothing is typed.
//
// The scrolling is the browser's own (a scroll box that snaps to its rows), so a flick carries
// on and settles the way every list on the phone does. Beside each column sits an ordinary
// slider that is not seen: it is what the keyboard and a screen reader work, so the wheel can
// be turned with the arrow keys or a screen reader's own gesture, without a swipe.

const wheelRound1 = (v) => Math.round(v * 10) / 10;
const wheelSeq = (from, to, step = 1) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, i) => from + i * step);

/**
 * A distance on two columns: whole units and tenths, for any distance from `min` to `max` in
 * the unit on screen (1 to 42.2 km, 0.6 to 26.2 miles). Every tenth can be chosen.
 */
export function distanceWheel(min, max) {
  return {
    min, max, kind: 'distance',
    cols: [wheelSeq(Math.floor(min), Math.floor(max)), wheelSeq(0, 9)],
    text: [(v) => String(v), (v) => `.${v}`],
    split: (value) => { const t = Math.round(value * 10); return [Math.floor(t / 10), t % 10]; },
    join: (a, b) => wheelRound1(a + b / 10),
  };
}

/** A time on two columns: hours, and minutes in steps of `step`, from `min` to `max` minutes. */
export function timeWheel(min, max, step = 5) {
  return {
    min, max, kind: 'time',
    cols: [wheelSeq(0, Math.floor(max / 60)), wheelSeq(0, 59, step)],
    text: [(v) => String(v), (v) => String(v).padStart(2, '0')],
    split: (value) => [Math.floor(value / 60), value % 60],
    join: (a, b) => a * 60 + b,
  };
}

/**
 * A pace on two columns: minutes and seconds in steps of `step`, from `min` to `max` seconds
 * for the unit of distance on screen (3:00 to 10:00 a kilometer).
 */
export function paceWheel(min, max, step = 5) {
  return {
    min, max, kind: 'pace',
    cols: [wheelSeq(Math.floor(min / 60), Math.floor(max / 60)), wheelSeq(0, 59, step)],
    text: [(v) => String(v), (v) => `:${String(v).padStart(2, '0')}`],
    split: (value) => [Math.floor(value / 60), value % 60],
    join: (a, b) => a * 60 + b,
  };
}

/**
 * What two columns standing on `a` and `b` mean: their value, held inside the limits. The
 * columns can be turned past a limit (42 and .7, or 0 h 05); the value never is.
 */
export function wheelValue(wheel, a, b) {
  return Math.max(wheel.min, Math.min(wheel.max, wheel.join(a, b)));
}

// One column: a scroll box of rows, the row in its middle being the column's value.
class WheelColumn {
  constructor(el, { onTurn, onHold, onMove = () => {} }) {
    this.rows = el.querySelector('.wheel-rows');
    // The scroll box is for fingers and mice only: the keyboard has the slider. Left to itself a
    // browser makes a scroll box a stop of the Tab key, one that says nothing and turns the other way.
    this.rows.tabIndex = -1;
    this.slider = el.querySelector('input');
    this.values = [];
    this.index = 0;
    this.onTurn = onTurn;
    const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.glide = () => (still?.matches ? 'auto' : 'smooth');
    const rows = this.rows;

    // The row under the band is the value at every moment of the scroll, not only at its end.
    let frame = 0;
    rows.addEventListener('scroll', () => {
      onMove();
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; this._read(); });
    }, { passive: true });

    // A finger on the column: the wheel must not be put right under it (see Wheel._settle), and
    // what the column does from now on is the runner's turn (see place()).
    rows.addEventListener('touchstart', () => { this.touched = true; onHold(true); }, { passive: true });
    for (const ev of ['touchend', 'touchcancel']) rows.addEventListener(ev, () => onHold(false), { passive: true });
    for (const ev of ['wheel', 'pointerdown']) rows.addEventListener(ev, () => { this.touched = true; }, { passive: true });

    // A tap on a row turns the column to it: the way without a swipe, for a finger or a mouse.
    rows.addEventListener('click', (e) => {
      const row = e.target.closest('.wheel-stop');
      if (row && !this._dragged) this.turnTo(Number(row.dataset.i), true);
    });

    // A mouse has no flick: the column is dragged with the button held. (A finger scrolls the
    // box itself; this is for the pointer of a computer only.)
    let drag = null;
    rows.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { at: e.clientY, from: rows.scrollTop, moved: false };
      this._dragged = false;
    });
    globalThis.addEventListener?.('pointermove', (e) => {
      if (!drag) return;
      const d = e.clientY - drag.at;
      if (!drag.moved && Math.abs(d) < 4) return;
      if (!drag.moved) { drag.moved = true; rows.classList.add('dragging'); onHold(true); }
      rows.scrollTo({ top: drag.from - d, behavior: 'auto' });
    });
    const drop = () => {
      if (!drag) return;
      const moved = drag.moved;
      drag = null;
      if (!moved) return;
      this._dragged = true; // the click that follows a drag is not a tap on a row
      setTimeout(() => { this._dragged = false; }, 0);
      rows.classList.remove('dragging');
      onHold(false);
      this.turnTo(Math.round(rows.scrollTop / this._size()), true);
    };
    globalThis.addEventListener?.('pointerup', drop);
    globalThis.addEventListener?.('pointercancel', drop);

    // The keyboard and the screen reader move the unseen slider; the column follows it at once,
    // with no glide: on a glide the rows passing under the band would each be read as the value
    // (a screen reader would say every number on the way from 5 to 42).
    this.slider.addEventListener('input', () => this.turnTo(Number(this.slider.value), false, true));
    // The column the keyboard is on shows a ring (the slider itself is not seen). Only for the
    // keyboard: a column that was given the focus by a tap, or by its dialog opening, shows none.
    const ring = (on) => el.classList.toggle('focus', on);
    this.slider.addEventListener('focus', () => ring(this.slider.matches(':focus-visible')));
    this.slider.addEventListener('keydown', () => ring(true));
    this.slider.addEventListener('blur', () => ring(false));

    // A column that was not on the screen (the wheel closed, its dialog hidden) has no scroll
    // position to keep: when it comes back, or changes size, it is put on its value again.
    if (globalThis.ResizeObserver) new ResizeObserver(() => this.place()).observe(rows);
  }

  get value() { return this.values[this.index]; }

  /** These rows, with the column on `value` (given a row of its own if it has none). No onTurn. */
  show(values, value, text) {
    this.values = values.includes(value) ? values : [...values, value].sort((a, b) => a - b);
    this.index = this.values.indexOf(value);
    const rows = this.rows;
    // The same rows as before (the wheel is only set to another value): they are left standing.
    // Rows are made again only when they change (kilometers to hours), because of what an
    // iPhone does then (see place()).
    const words = this.values.map(text).join('|');
    if (words === this.words) { this._mark(); this.place(); return; }
    this.words = words;
    rows.textContent = '';
    const pad = () => { const p = document.createElement('span'); p.className = 'wheel-pad'; return p; };
    rows.appendChild(pad()); // the room above the first row and under the last, so each can reach the band
    this.values.forEach((v, i) => {
      const el = document.createElement('span');
      el.className = 'wheel-stop';
      el.dataset.i = String(i);
      el.dataset.noI18n = ''; // a number, not a word
      const fig = document.createElement('span'); // the figure: it is what grows and shrinks, the row keeps its size for the finger
      fig.className = 'wheel-fig';
      fig.textContent = text(v);
      el.appendChild(fig);
      rows.appendChild(el);
    });
    rows.appendChild(pad());
    this.slider.min = '0';
    this.slider.max = String(this.values.length - 1);
    this.slider.step = '1';
    this._mark();
    this.place();
  }

  _size() { return this.rows.querySelector('.wheel-stop')?.offsetHeight || 0; }

  /**
   * The column put on its value at once (its rows were made, or it came back on screen).
   * An iPhone remembers which row a snapping scroll box rested on by its number, and after the
   * rows are made again it pulls the box back to that number (the minutes went to the third
   * row, 10, because the tenths had been on .2: found in the Simulator on Dec 14, 2026). So for
   * a moment after a placing, a row the box moves to by itself is not taken as a turn of the
   * runner's: the column is put back on its value (see _read).
   */
  place() {
    this.placed = performance.now();
    this.touched = false;
    if (this._size()) this.rows.scrollTo({ top: this.index * this._size(), behavior: 'auto' });
  }

  // Which row is under the band now; told to the wheel when it is another one.
  _read() {
    const size = this._size();
    if (!size) return;
    const i = Math.max(0, Math.min(this.values.length - 1, Math.round(this.rows.scrollTop / size)));
    if (i === this.index) return;
    // Moved right after a placing, with no finger on it: the browser's doing, not a turn.
    if (performance.now() - (this.placed || -1e9) < 400 && !this.touched) { this.rows.scrollTo({ top: this.index * size, behavior: 'auto' }); return; }
    this.index = i;
    this._mark();
    this.onTurn();
  }

  /** Turned to a row by a tap, a drag let go, the slider, or the wheel putting itself right. */
  turnTo(i, glide, atOnce = false) {
    i = Math.max(0, Math.min(this.values.length - 1, i));
    const size = this._size();
    this.touched = true;
    if (size) this.rows.scrollTo({ top: i * size, behavior: glide ? this.glide() : 'auto' });
    if (i === this.index) return;
    // The scroll reports the rows on its way. The keyboard's step is taken at once, so a screen
    // reader hears the new value; so is a turn of a column that is not on screen.
    if (atOnce || !size) { this.index = i; this._mark(); this.onTurn(); }
  }

  _mark() {
    this.rows.querySelectorAll('.wheel-stop').forEach((el, i) => el.classList.toggle('on', i === this.index));
    this.slider.value = String(this.index);
  }
}

export class Wheel {
  /**
   * @param box the element that holds the columns (each a .wheel-col with its rows and slider)
   * @param onChange called with the value when the runner turns the wheel to another one
   * @param onTick called as each row passes under the band while the runner turns (the phone's tick)
   */
  constructor(box, { onChange = () => {}, onTick = () => {} } = {}) {
    this.box = box;
    this.onChange = onChange;
    this.onTick = onTick;
    this.say = (v) => String(v);
    this.holding = 0;
    this.lastInput = -1e9;
    this.cols = [...box.querySelectorAll('.wheel-col')].map((el) => new WheelColumn(el, { onTurn: () => this._turned(), onHold: (h) => this._hold(h), onMove: () => this._settleSoon() }));
    // When the runner last touched the wheel: a tick is for a turn of theirs, never for the
    // wheel being set from elsewhere.
    for (const ev of ['touchstart', 'touchmove', 'wheel', 'pointerdown', 'keydown', 'click']) box.addEventListener(ev, () => { this.lastInput = performance.now(); }, { passive: true });
  }

  /** The value the wheel stands on, always inside its limits. */
  get value() { return wheelValue(this.wheel, this.cols[0].value, this.cols[1].value); }

  /** Shows `wheel` (from distanceWheel or timeWheel) standing on `value`; `say(v)` is what a screen reader hears. Calls no onChange. */
  show(wheel, value, say = (v) => String(v)) {
    this.wheel = wheel;
    this.say = say;
    this.box.dataset.kind = wheel.kind;
    const v = Math.max(wheel.min, Math.min(wheel.max, value));
    const parts = wheel.split(v);
    this.cols.forEach((c, i) => c.show(wheel.cols[i], parts[i], wheel.text[i]));
    this.last = this.value;
    this._label();
  }

  /** The columns put on their values again (the wheel was opened, or came back on screen). */
  place() { this.cols.forEach((c) => c.place()); }

  _hold(h) {
    this.holding = Math.max(0, this.holding + (h ? 1 : -1));
    if (!this.holding) this._settleSoon();
  }

  _turned() {
    if (performance.now() - this.lastInput < 2500) this.onTick();
    this._label();
    const v = this.value;
    if (v !== this.last) { this.last = v; this.onChange(v); }
    this._settleSoon();
  }

  // Columns turned past a limit (42 and .7) are put back on the value they mean (42 and .2),
  // once the wheel has come to rest and no finger is on it. A timer, not the browser's
  // "scroll ended" event, which the iPhones this app still runs on do not have. The timer is
  // set again by every movement of a column, not only by a change of row: after a slow drag
  // let go past a limit the browser's own snapping runs on after the first putting-back and
  // would leave the band on 42.3 (found by the design review, Dec 14, 2026).
  _settleSoon() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this._settle(), 180);
  }
  _settle() {
    if (this.holding) return;
    const parts = this.wheel.split(this.value);
    this.cols.forEach((c, i) => { if (c.value !== parts[i]) c.turnTo(c.values.indexOf(parts[i]), true); });
  }

  _label() {
    const text = this.say(this.value);
    this.cols.forEach((c) => c.slider.setAttribute('aria-valuetext', text));
  }
}
