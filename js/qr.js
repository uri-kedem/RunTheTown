// A QR code, drawn by the app itself: the hotel card (app.js, "For hotels") carries one that
// opens routes from the hotel's door. Nothing is fetched for it and no service is asked: the
// link is turned into the pattern here, on the device.
//
// What is built: the standard's "byte" mode (any text, as UTF-8), error correction level M
// (a card with a coffee ring on it still scans), versions 1 to 15 (up to 412 bytes: a link to
// a hotel's door with a long name in Hebrew, where every letter takes six). The steps are the
// standard's own: the text as bits,
// the Reed-Solomon check words, the fixed patterns, the data laid in zigzag, the mask that
// scores best.

// Per version (index 0 unused), at level M: check words per block, and the blocks as
// [how many, data words in each].
const QR_BLOCKS = [null,
  [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]],
  [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]],
  [30, [[1, 50], [4, 51]]], [22, [[6, 36], [2, 37]]], [22, [[8, 37], [1, 38]]], [24, [[4, 40], [5, 41]]], [24, [[5, 41], [5, 42]]],
];
// Where the small "alignment" squares are centred, per version.
const QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
  [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70]];
const QR_MAX_VERSION = 15;

// Arithmetic in the field the check words live in (GF(256), polynomial 0x11D).
const QR_EXP = new Uint8Array(512);
const QR_LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { QR_EXP[i] = x; QR_LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255];
const qrMul = (a, b) => (a && b ? QR_EXP[QR_LOG[a] + QR_LOG[b]] : 0);

// The check words of one block of data words.
function qrCheckWords(data, count) {
  // The generator polynomial: (x - 1)(x - 2)(x - 4)… `count` factors.
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) { next[j] ^= gen[j]; next[j + 1] ^= qrMul(gen[j], QR_EXP[i]); }
    gen = next;
  }
  const rest = new Array(count).fill(0);
  for (const word of data) {
    const lead = word ^ rest.shift();
    rest.push(0);
    for (let j = 0; j < count; j++) rest[j] ^= qrMul(gen[j + 1], lead);
  }
  return rest;
}

// The 15 bits that say "level M, mask n", and the 18 that name the version (7 and up):
// each a few bits of data and the remainder of a division that guards them.
function qrFormatBits(mask) {
  const data = (0b00 << 3) | mask; // 00 is level M
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
function qrVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
  return (version << 12) | rem;
}

/** The most bytes of text a code can hold. */
export const QR_MAX_BYTES = 412;

/** The smallest version (1 to 15) whose code holds `bytes` bytes of text, or 0 when none does. */
export function qrVersionFor(bytes) {
  for (let v = 1; v <= QR_MAX_VERSION; v++) {
    const words = QR_BLOCKS[v][1].reduce((sum, [n, size]) => sum + n * size, 0);
    if (bytes <= Math.floor((words * 8 - 4 - (v < 10 ? 8 : 16)) / 8)) return v;
  }
  return 0;
}

/**
 * The code for a text: a square of booleans, `true` for a dark module (matrix[row][col]),
 * without the quiet margin around it. Throws when the text is too long (over 412 bytes).
 */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  const version = qrVersionFor(bytes.length);
  if (!version) throw new Error('too long for a QR code');
  const [checkCount, groups] = QR_BLOCKS[version];
  const dataWords = groups.reduce((sum, [n, size]) => sum + n * size, 0);

  // The text as bits: "bytes follow", how many, the bytes, an end mark, then filler words.
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, dataWords * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((v, bit) => (v << 1) | bit, 0));
  for (let pad = 0xec; words.length < dataWords; pad ^= 0xec ^ 0x11) words.push(pad);

  // Cut into blocks, each with its check words; then dealt out a word from each in turn.
  const blocks = [];
  let at = 0;
  for (const [n, size] of groups) for (let i = 0; i < n; i++) { const data = words.slice(at, at + size); at += size; blocks.push({ data, check: qrCheckWords(data, checkCount) }); }
  const stream = [];
  const longest = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.data.length) stream.push(b.data[i]);
  for (let i = 0; i < checkCount; i++) for (const b of blocks) stream.push(b.check[i]);

  // The square: the fixed patterns first, each module marked as taken.
  const size = 17 + 4 * version;
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const taken = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, on) => { if (r >= 0 && r < size && c >= 0 && c < size) { dark[r][c] = !!on; taken[r][c] = true; } };
  // The three big corner squares, with the light band around each.
  for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      set(r0 + r, c0 + c, ring <= 3 && ring !== 2);
    }
  }
  // The small squares that keep a scanner straight on a bigger code (not on top of a corner).
  const centres = QR_ALIGN[version];
  for (const r of centres) for (const c of centres) {
    if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  // The dotted lines between the corners, and the one module that is always dark.
  for (let i = 8; i < size - 8; i++) { if (!taken[6][i]) set(6, i, i % 2 === 0); if (!taken[i][6]) set(i, 6, i % 2 === 0); }
  set(size - 8, 8, true);
  // Room kept for the format bits (written once the mask is chosen) and the version bits.
  for (let i = 0; i < 9; i++) { if (!taken[8][i]) set(8, i, false); if (!taken[i][8]) set(i, 8, false); }
  for (let i = 0; i < 8; i++) { set(8, size - 1 - i, false); if (!taken[size - 1 - i][8]) set(size - 1 - i, 8, false); }
  if (version >= 7) {
    const v = qrVersionBits(version);
    for (let i = 0; i < 18; i++) { const on = (v >> i) & 1; set(Math.floor(i / 3), size - 11 + (i % 3), on); set(size - 11 + (i % 3), Math.floor(i / 3), on); }
  }

  // The data, in a zigzag of two-module columns from the bottom right, skipping what is taken.
  const cells = [];
  for (let right = size - 1, up = true; right >= 1; right -= 2, up = !up) {
    if (right === 6) right = 5; // the vertical dotted line has no data
    for (let i = 0; i < size; i++) {
      const r = up ? size - 1 - i : i;
      for (const c of [right, right - 1]) if (!taken[r][c]) cells.push([r, c]);
    }
  }
  cells.forEach(([r, c], i) => { dark[r][c] = i < stream.length * 8 && ((stream[i >> 3] >> (7 - (i & 7))) & 1) === 1; });

  // The eight masks; the one whose result is easiest on a scanner (lowest penalty) is kept.
  const MASKS = [
    (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];
  const withMask = (mask) => {
    const m = dark.map((row) => row.slice());
    for (const [r, c] of cells) if (MASKS[mask](r, c)) m[r][c] = !m[r][c];
    const f = qrFormatBits(mask);
    const bit = (i) => ((f >> i) & 1) === 1;
    // The format bits, twice: around the top-left corner, and split between the other two.
    for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
    m[7][8] = bit(6); m[8][8] = bit(7); m[8][7] = bit(8);
    for (let i = 9; i < 15; i++) m[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) m[8][size - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) m[size - 15 + i][8] = bit(i);
    return m;
  };
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    const m = withMask(mask);
    const score = qrPenalty(m);
    if (!best || score < best.score) best = { m, score };
  }
  return best.m;
}

// How hard a finished square is on a scanner, by the standard's four rules: long runs of
// one colour, 2x2 blocks, shapes that look like a corner square, and an uneven share of dark.
function qrPenalty(m) {
  const n = m.length;
  let score = 0;
  const line = (get) => {
    let run = 1;
    for (let i = 1; i < n; i++) {
      if (get(i) === get(i - 1)) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    if (run >= 5) score += run - 2;
    for (let i = 0; i + 10 < n; i++) {
      const p = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k) => get(i + k));
      const a = p[0] && !p[1] && p[2] && p[3] && p[4] && !p[5] && p[6] && !p[7] && !p[8] && !p[9] && !p[10];
      const b = !p[0] && !p[1] && !p[2] && !p[3] && p[4] && !p[5] && p[6] && p[7] && p[8] && !p[9] && p[10];
      if (a || b) score += 40;
    }
  };
  for (let r = 0; r < n; r++) line((i) => m[r][i]);
  for (let c = 0; c < n; c++) line((i) => m[i][c]);
  for (let r = 0; r + 1 < n; r++) for (let c = 0; c + 1 < n; c++) if (m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) score += 3;
  const darkCount = m.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
  score += Math.floor(Math.abs((darkCount * 20) / (n * n) - 10)) * 10;
  return score;
}

/**
 * The code as an SVG picture (text), with the quiet margin a scanner needs around it:
 * `margin` modules on every side. One path, dark on light, sharp at any size.
 */
export function qrSvg(text, { margin = 4, dark = '#111315', light = '#ffffff' } = {}) {
  const m = qrMatrix(text);
  const n = m.length + 2 * margin;
  let d = '';
  m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + margin} ${r + margin}h1v1h-1z`; }));
  // The colours are written as styles, not attributes: a page's own rules for its icons (an
  // outline, no fill) would otherwise redraw the code as a blot.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img"><rect width="${n}" height="${n}" style="fill:${light};stroke:none"/><path d="${d}" style="fill:${dark};stroke:none"/></svg>`;
}
