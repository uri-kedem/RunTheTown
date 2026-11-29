// The names on the map that a route can be called by: the park it runs through, the river
// or lake it runs along, the place at its far end. All of it comes from the map the planner
// has already downloaded (see `named` in osmFromVectorTiles and parseOverpass): parks as
// outlines and labels, waters as named lines and labels, and named points (marinas,
// stadiums, neighbourhoods, the great sights). Kept as two grids of the landscape's own
// size, one name per cell, so that asking "which park is this stretch in" costs nothing.

// A name a traveller can read and find: Latin letters, not a number, not a sentence. A
// garden named in Hebrew or Greek letters only is passed over (the map service adds no
// transliteration), and so is "Edifício na Rua do Arco da Graça, esquina com a Calçada Nova".
const PLACE_NAME_MAX = 32;
export function placeNameOk(s) {
  return typeof s === 'string' && s.length >= 3 && s.length <= PLACE_NAME_MAX && /[A-Za-zÀ-ɏ]{2}/.test(s) && !/^\d+$/.test(s);
}

// The sights a guidebook's map shows by name. Statues, plaques and viewpoints are sights
// on a tour, but "to Lying Horse and back" tells a runner nothing.
const PLACE_SIGHTS = /^(museum|castle|palace|fort|city gate|monument|cathedral|lighthouse)$/;

// How near the far end of a run a place must be for the run to go "to" it, in metres, and
// how far down the list each kind stands: a marina or a great sight before a park, a park
// before a small garden or the name of the neighbourhood (whose label marks the middle of
// an area, not a spot).
const PLACE_REACH = { harbour: 250, sight: 200, stadium: 250, lake: 150, garden: 120, district: 350 };
const PLACE_BIAS = { harbour: 0, sight: 0.05, park: 0.1, lake: 0.1, stadium: 0.3, garden: 0.5, district: 0.5 };
// A drawn park of a hectare (16 cells) is a park; a smaller one counts as a garden.
const PARK_CELLS = 16;
// Water takes its name across the water for 1.5 km at most (60 cells), and gives it to the
// 100 m of bank beside it (4 cells, the landscape grid's own "by the water").
const WATER_SPREAD = 60;
const BANK_SPREAD = 4;
// A river's name reaches into the sea only where the river's own line runs through it for
// a kilometre (40 cells): the Tagus at Lisbon is sea in the map. The Yarkon merely ends there.
const ESTUARY_CELLS = 40;

export class PlaceNames {
  constructor(proj, radius, cell = 25) {
    this.proj = proj;
    this.cell = cell;
    this.half = radius;
    this.n = Math.ceil((2 * radius) / cell);
    this.list = []; // [{ kind, name, local, cells }]: kind is park, river, lake, harbour, stadium, sight, district
    this.byKey = new Map();
    this.park = new Int16Array(this.n * this.n).fill(-1); // the named park a cell lies in
    this.water = new Int16Array(this.n * this.n).fill(-1); // the named water a cell lies in or beside
    this.points = []; // [{ id, x, y, kind }]: places a run can go to
  }

  col(x) {
    return Math.floor((x + this.half) / this.cell);
  }
  row(y) {
    return Math.floor((y + this.half) / this.cell);
  }
  center(i) {
    return i * this.cell + this.cell / 2 - this.half;
  }
  idx(x, y) {
    const c = this.col(x);
    const r = this.row(y);
    return c < 0 || r < 0 || c >= this.n || r >= this.n ? -1 : r * this.n + c;
  }

  // One entry per kind and name: a river comes in as many pieces as it crosses tiles.
  id(kind, name, local) {
    const key = kind + '|' + name;
    let i = this.byKey.get(key);
    if (i === undefined) {
      i = this.list.length;
      this.list.push({ kind, name, local: local || name, cells: 0 });
      this.byKey.set(key, i);
    }
    return i;
  }

  /** The named park at (x, y), as an index into `list`, or -1. */
  parkAt(x, y) {
    const i = this.idx(x, y);
    return i < 0 ? -1 : this.park[i];
  }

  /** The named river or lake at or beside (x, y), as an index into `list`, or -1. */
  waterAt(x, y) {
    const i = this.idx(x, y);
    return i < 0 ? -1 : this.water[i];
  }

  // The cells whose centre lies inside the rings (even-odd, like LandscapeGrid.fillPolygon).
  cellsOf(rings) {
    const segs = [];
    let minY = Infinity;
    let maxY = -Infinity;
    for (const ring of rings) {
      for (let i = 0; i + 1 < ring.length; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[i + 1];
        if (y1 === y2) continue;
        segs.push(x1, y1, x2, y2);
        minY = Math.min(minY, y1, y2);
        maxY = Math.max(maxY, y1, y2);
      }
    }
    const out = [];
    if (!segs.length) return out;
    const n = this.n;
    const xs = [];
    for (let r = Math.max(0, this.row(minY)); r <= Math.min(n - 1, this.row(maxY)); r++) {
      const y = this.center(r);
      xs.length = 0;
      for (let s = 0; s < segs.length; s += 4) {
        const y1 = segs[s + 1];
        const y2 = segs[s + 3];
        if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) xs.push(segs[s] + ((y - y1) / (y2 - y1)) * (segs[s + 2] - segs[s]));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(0, Math.ceil((xs[k] + this.half) / this.cell - 0.5));
        const c1 = Math.min(n - 1, Math.floor((xs[k + 1] + this.half) / this.cell - 0.5));
        for (let c = c0; c <= c1; c++) out.push(r * n + c);
      }
    }
    return out;
  }

  /**
   * Fills the grids from what the map names. `named` = { areas, labels, waters, points }
   * (see osmFromVectorTiles), `grid` = the LandscapeGrid of the same area (for where the
   * water is), `sights` = the landmarks the map reader found.
   */
  build(named, grid, sights = []) {
    this.buildParks(named.areas || [], (named.labels || []).filter((l) => placeNameOk(l.name)));
    this.buildWaters((named.waters || []).filter((w) => placeNameOk(w.name)), grid);
    for (const p of named.points || []) {
      if (!placeNameOk(p.name)) continue;
      const [x, y] = this.proj.toXY(p.lat, p.lon);
      this.points.push({ id: this.id(p.kind, p.name, p.local), x, y, kind: p.kind });
    }
    for (const s of sights) {
      if (!placeNameOk(s.name) || !PLACE_SIGHTS.test(s.kind || '')) continue;
      const [x, y] = this.proj.toXY(s.lat, s.lon);
      this.points.push({ id: this.id('sight', s.name, s.local), x, y, kind: 'sight' });
    }
    return this;
  }

  // Parks. The map draws a city park as an outline with no name and writes the name at a
  // point; a park that crosses tiles arrives in pieces, already told apart by `of` (pieces
  // of one park share it). Each whole park gets the label that is its own.
  buildParks(areas, labels) {
    const n = this.n;
    const toXY = ([lat, lon]) => this.proj.toXY(lat, lon);
    const parks = new Map();
    areas.forEach((a, k) => {
      const piece = { rings: a.rings.map((r) => r.map(toXY)) };
      piece.cells = this.cellsOf(piece.rings);
      const key = a.of ?? `own${k}`;
      let p = parks.get(key);
      if (!p) parks.set(key, (p = { pieces: [], area: 0, sx: 0, sy: 0, name: null, local: null, own: null, box: [Infinity, Infinity, -Infinity, -Infinity] }));
      p.pieces.push(piece);
      for (const r of piece.rings) {
        for (const [x, y] of r) {
          if (x < p.box[0]) p.box[0] = x;
          if (y < p.box[1]) p.box[1] = y;
          if (x > p.box[2]) p.box[2] = x;
          if (y > p.box[3]) p.box[3] = y;
        }
      }
      p.area += piece.cells.length;
      for (const i of piece.cells) {
        p.sx += this.center(i % n);
        p.sy += this.center((i / n) | 0);
      }
      // A reserve, or a park from the backup map, carries its own name.
      if (a.name && !p.name && placeNameOk(a.name)) {
        p.name = a.name;
        p.local = a.local;
      }
    });
    const inRings = (rings, x, y) => {
      let inside = false;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i];
          const [xj, yj] = ring[j];
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      return inside;
    };
    // The stretch of a park's outline that (x, y) lies in, along the east-west line through it.
    const stretch = (p, x, y) => {
      const spans = [];
      for (const piece of p.pieces) {
        const xs = [];
        for (const r of piece.rings) {
          for (let i = 0; i + 1 < r.length; i++) {
            const [x1, y1] = r[i];
            const [x2, y2] = r[i + 1];
            if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
          }
        }
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i], xs[i + 1]]);
      }
      // Pieces overlap a little at the tile edges: stretches that touch are one.
      spans.sort((a, b) => a[0] - b[0]);
      let cur = null;
      for (const s of spans) {
        if (cur && s[0] <= cur[1] + 5) cur[1] = Math.max(cur[1], s[1]);
        else {
          if (cur && cur[0] <= x && x <= cur[1]) return cur;
          cur = [s[0], s[1]];
        }
      }
      return cur && cur[0] <= x && x <= cur[1] ? cur : null;
    };
    const spots = labels.map((l) => {
      const [x, y] = this.proj.toXY(l.lat, l.lon);
      return { name: l.name, local: l.local, x, y, span: null, taken: false };
    });
    // Which label is the park's own? The map service writes the name of a drawn park at the
    // middle of the park's stretch on one east-west line, to the metre (Tiergarten, Hyde
    // Park, Ganei Yehoshua); the labels of the gardens and lawns inside it sit anywhere.
    // (The label nearest the park's middle, the first rule tried, named Yarkon Park after
    // a corner of it.) A park with one label inside takes it as it is; with several and none
    // at the middle of a stretch, the one nearest the park's middle.
    for (const p of parks.values()) {
      if (p.name || !p.area) continue;
      // A city has thousands of parks and labels: only a label within the park's box is tried.
      const inside = spots.filter((l) => l.x >= p.box[0] && l.x <= p.box[2] && l.y >= p.box[1] && l.y <= p.box[3] && p.pieces.some((piece) => inRings(piece.rings, l.x, l.y)));
      if (!inside.length) continue;
      let own = inside.filter((l) => {
        l.span = stretch(p, l.x, l.y);
        return l.span && Math.abs(l.x - (l.span[0] + l.span[1]) / 2) <= Math.max(6, 0.02 * (l.span[1] - l.span[0]));
      });
      if (!own.length && inside.length === 1) own = inside;
      if (!own.length) {
        const cx = p.sx / p.area;
        const cy = p.sy / p.area;
        own = [inside.reduce((a, b) => (Math.hypot(b.x - cx, b.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? b : a))];
      }
      p.own = own;
    }
    // The largest park is written last: a run in the rose garden of a great park is a run
    // in the park.
    const order = [...parks.values()].sort((a, b) => a.area - b.area);
    for (const p of order) {
      if (p.name) {
        const id = this.id('park', p.name, p.local);
        for (const piece of p.pieces) for (const i of piece.cells) this.park[i] = id;
        continue;
      }
      if (!p.own) continue;
      const ids = p.own.map((l) => {
        l.taken = true;
        return this.id('park', l.name, l.local);
      });
      const width = (l) => (l.span ? l.span[1] - l.span[0] : 0);
      // Parks that touch are one outline in the map (Yarkon Park and the Sportek beside
      // it). Each own label then holds the ground about its own stretch, as wide and as
      // tall as the stretch is wide, and the rest is the park with the widest stretch.
      const widest = p.own.reduce((a, l, j) => (width(l) > width(p.own[a]) ? j : a), 0);
      for (const piece of p.pieces) {
        for (const i of piece.cells) {
          let k = 0;
          if (ids.length > 1) {
            const x = this.center(i % n);
            const y = this.center((i / n) | 0);
            let best = Infinity;
            k = widest;
            p.own.forEach((l, j) => {
              if (!l.span || x < l.span[0] || x > l.span[1] || Math.abs(y - l.y) > width(l) / 2) return;
              const d = (l.x - x) ** 2 + (l.y - y) ** 2;
              if (d < best) {
                best = d;
                k = j;
              }
            });
          }
          this.park[i] = ids[k];
        }
      }
    }
    for (let i = 0; i < n * n; i++) if (this.park[i] >= 0) this.list[this.park[i]].cells++;
    // A label that names no drawn park (a garden inside one, a square with no outline)
    // still marks a spot a run can turn at.
    for (const l of spots) if (!l.taken) this.points.push({ id: this.id('park', l.name, l.local), x: l.x, y: l.y, kind: 'garden' });
  }

  // Waters. A river is a named line down its middle, a lake a named point (or a line) in
  // it; the water itself carries no name. Every water cell takes the name of the nearest
  // named line or label across the water, so a wide river names both banks and a canal
  // 200 m from the river keeps its own name.
  buildWaters(waters, grid) {
    const n = this.n;
    const wid = this.water;
    const fresh = grid?.lakeBody || null;
    const sea = grid?.seaBody || null;
    const great = grid?.greatLake || null; // a great lake the landscape counts as sea (Lake Zurich)
    const seeds = [];
    const inSea = new Map(); // river id -> cells of its line that lie in the sea
    for (const w of waters) {
      const kind = w.kind === 'lake' ? 'lake' : 'river';
      const id = this.id(kind, w.name, w.local);
      const pts = w.pts.map(([lat, lon]) => this.proj.toXY(lat, lon));
      const put = (x, y) => {
        let i = this.idx(x, y);
        if (i < 0) return;
        if (kind === 'lake' && !(fresh?.[i] || sea?.[i])) {
          // A label a little off its pond: the nearest water cell within two.
          const r0 = (i / n) | 0;
          const c0 = i % n;
          i = -1;
          for (let dr = -2; dr <= 2 && i < 0; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              const r = r0 + dr;
              const c = c0 + dc;
              if (r >= 0 && c >= 0 && r < n && c < n && (fresh?.[r * n + c] || great?.[r * n + c])) {
                i = r * n + c;
                break;
              }
            }
          }
          if (i < 0) return;
        }
        if (wid[i] >= 0) return;
        wid[i] = id;
        seeds.push(i);
        if (kind === 'river' && sea?.[i]) inSea.set(id, (inSea.get(id) || 0) + 1);
      };
      if (pts.length === 1) put(pts[0][0], pts[0][1]);
      for (let k = 0; k + 1 < pts.length; k++) {
        const [x1, y1] = pts[k];
        const [x2, y2] = pts[k + 1];
        const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (this.cell / 2)));
        for (let s = 0; s <= steps; s++) put(x1 + ((x2 - x1) * s) / steps, y1 + ((y2 - y1) * s) / steps);
      }
      if (kind === 'lake') {
        const [x, y] = pts[(pts.length / 2) | 0];
        this.points.push({ id, x, y, kind: 'lake' });
      }
    }
    const spread = (from, steps, ok) => {
      let frontier = from;
      for (let step = 0; step < steps && frontier.length; step++) {
        const next = [];
        for (const i of frontier) {
          const r = (i / n) | 0;
          const c = i - r * n;
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const rr = r + dr;
            const cc = c + dc;
            if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
            const j = rr * n + cc;
            if (wid[j] >= 0 || !ok(j, wid[i])) continue;
            wid[j] = wid[i];
            next.push(j);
          }
        }
        frontier = next;
      }
    };
    // Across rivers and lakes freely; into the sea only for an estuary's river, and for a
    // lake's name over the great lake it stands in.
    spread(seeds, WATER_SPREAD, (j, id) => {
      if (fresh?.[j]) return true;
      if (!sea?.[j]) return false;
      return this.list[id].kind === 'lake' ? !!great?.[j] : (inSea.get(id) || 0) >= ESTUARY_CELLS;
    });
    const wet = [];
    for (let i = 0; i < n * n; i++) if (wid[i] >= 0) wet.push(i);
    spread(wet, BANK_SPREAD, () => true);
  }

  /**
   * The named places a run reaches at (x, y), best first: [{ id, score }]. Each kind counts
   * only so close (a place 400 m off is not where the run goes); `loose` widens or narrows
   * that reach.
   */
  near(x, y, loose = 1) {
    const best = new Map();
    const offer = (id, score) => {
      if (!best.has(id) || score < best.get(id)) best.set(id, score);
    };
    // In a drawn park, or within 50 m of it.
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const id = this.parkAt(x + dc * this.cell, y + dr * this.cell);
        if (id >= 0) offer(id, (this.list[id].cells >= PARK_CELLS ? PLACE_BIAS.park : PLACE_BIAS.garden) + (dr || dc ? 0.2 : 0));
      }
    }
    const w = this.waterAt(x, y);
    if (w >= 0 && this.list[w].kind === 'lake') offer(w, PLACE_BIAS.lake);
    for (const q of this.points) {
      const d = Math.hypot(q.x - x, q.y - y);
      if (d <= PLACE_REACH[q.kind] * loose) offer(q.id, d / PLACE_REACH[q.kind] + PLACE_BIAS[q.kind]);
    }
    return [...best].sort((a, b) => a[1] - b[1]).map(([id, score]) => ({ id, score }));
  }
}
