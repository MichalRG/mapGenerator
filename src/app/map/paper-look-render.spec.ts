import { TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import { drawInnerShading, drawPaperGrain, drawRipples } from './paper-look-render';
import { mapThemePalette, setProjectTheme, type MapTheme } from './themes';

/**
 * The paper look drawing (P1 THEME T2): grain speckles, inner shading on the land side of every coast
 * and ripple lines in the water. The functions are pure and only call context methods and write
 * properties, so a recording context sees everything. The new symbols are called through local casts,
 * and the recorded calls are replayed with a tiny model of the canvas state (save/restore, current
 * path, clip, globalAlpha, colours) so the specs measure what would be painted, not how it is called.
 */

type Call = [string, ...unknown[]];
type Pt = [number, number];
type Cell = [number, number, number];

const lookOf = buildPaperLook as unknown as (project: MapProject, theme?: unknown) => { grain: unknown } | null;
const grainDraw = drawPaperGrain as unknown as (ctx: unknown, grain: unknown, width: number, height: number) => void;
const shadingDraw = drawInnerShading as unknown as (ctx: unknown, geometry: CoastlineGeometry, look: unknown) => void;
const ripplesDraw = drawRipples as unknown as (ctx: unknown, look: unknown) => void;

const THEMES = ['parchment', 'monochrome'] as const;

// ---- recording and replay -------------------------------------------------------------------------

interface Recording {
  log: Call[];
  gets: string[];
  context: unknown;
}

function recording(): Recording {
  const log: Call[] = [];
  const gets: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      gets.push(name);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, gets, context };
}

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** '#rgb', '#rrggbb', '#rrggbbaa', 'rgb(r, g, b)' and 'rgba(r, g, b, a)'. */
function parseColor(value: unknown): Rgba {
  const s = String(value).trim().toLowerCase();
  let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: m[2] ? parseInt(m[2], 16) / 255 : 1,
    };
  }
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return { r: parseInt(m[1] + m[1], 16), g: parseInt(m[2] + m[2], 16), b: parseInt(m[3] + m[3], 16), a: 1 };
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] === undefined ? 1 : Number(rgb[4]) };
  throw new Error(`cannot read the colour '${s}'`);
}

interface Subpath {
  points: Pt[];
  closed: boolean;
}

interface Clip {
  subpaths: Subpath[];
  rule: string;
}

/** One fillRect or stroke, with the canvas state that applied when it was called. */
interface Painted {
  kind: 'fillRect' | 'stroke';
  rect: [number, number, number, number];
  lineWidth: number;
  color: Rgba;
  /** The colour alpha times globalAlpha. */
  alpha: number;
  dash: number[];
  subpaths: Subpath[];
  clips: Clip[];
}

interface State {
  fillStyle: string;
  strokeStyle: string;
  globalAlpha: number;
  lineWidth: number;
  lineDash: number[];
  clips: Clip[];
}

function replay(log: Call[]): Painted[] {
  const out: Painted[] = [];
  const stack: State[] = [];
  let state: State = { fillStyle: '#000000', strokeStyle: '#000000', globalAlpha: 1, lineWidth: 1, lineDash: [], clips: [] };
  let path: Subpath[] = [];
  const copyPath = (): Subpath[] => path.map((s: Subpath) => ({ points: s.points.slice(), closed: s.closed }));
  for (const call of log) {
    const name = call[0];
    const args = call.slice(1);
    switch (name) {
      case 'save':
        stack.push({ ...state, lineDash: state.lineDash.slice(), clips: state.clips.slice() });
        break;
      case 'restore': {
        const previous = stack.pop();
        if (previous) state = previous;
        break;
      }
      case 'set:fillStyle':
        state.fillStyle = String(args[0]);
        break;
      case 'set:strokeStyle':
        state.strokeStyle = String(args[0]);
        break;
      case 'set:globalAlpha':
        state.globalAlpha = Number(args[0]);
        break;
      case 'set:lineWidth':
        state.lineWidth = Number(args[0]);
        break;
      case 'setLineDash':
        state.lineDash = Array.isArray(args[0]) ? (args[0] as number[]).slice() : [];
        break;
      case 'beginPath':
        path = [];
        break;
      case 'moveTo':
        path.push({ points: [[Number(args[0]), Number(args[1])]], closed: false });
        break;
      case 'lineTo':
        if (path.length === 0) path.push({ points: [], closed: false });
        path[path.length - 1].points.push([Number(args[0]), Number(args[1])]);
        break;
      case 'rect': {
        const [x, y, w, h] = args.map(Number);
        path.push({ points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true });
        break;
      }
      case 'closePath':
        if (path.length > 0) path[path.length - 1].closed = true;
        break;
      case 'clip':
        state.clips = [...state.clips, { subpaths: copyPath(), rule: args[0] === undefined ? 'nonzero' : String(args[0]) }];
        break;
      case 'fillRect': {
        const [x, y, w, h] = args.map(Number);
        const color = parseColor(state.fillStyle);
        out.push({
          kind: 'fillRect',
          rect: [x, y, w, h],
          lineWidth: state.lineWidth,
          color,
          alpha: color.a * state.globalAlpha,
          dash: state.lineDash.slice(),
          subpaths: [],
          clips: state.clips.slice(),
        });
        break;
      }
      case 'stroke': {
        const color = parseColor(state.strokeStyle);
        out.push({
          kind: 'stroke',
          rect: [0, 0, 0, 0],
          lineWidth: state.lineWidth,
          color,
          alpha: color.a * state.globalAlpha,
          dash: state.lineDash.slice(),
          subpaths: copyPath(),
          clips: state.clips.slice(),
        });
        break;
      }
      default:
        break;
    }
  }
  return out;
}

const count = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;

/** Every value written to fillStyle or strokeStyle. */
function colourWrites(log: Call[]): string[] {
  return log.filter((c: Call) => c[0] === 'set:fillStyle' || c[0] === 'set:strokeStyle').map((c: Call) => String(c[1]));
}

function insideSubpaths(subpaths: Subpath[], x: number, y: number): boolean {
  let inside = false;
  for (const sp of subpaths) {
    const pts = sp.points;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function distToSegment(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function strokeCovers(event: Painted, x: number, y: number): boolean {
  const half = event.lineWidth / 2;
  for (const sp of event.subpaths) {
    const pts = sp.points;
    for (let i = 0; i + 1 < pts.length; i++) {
      if (distToSegment(x, y, pts[i], pts[i + 1]) <= half) return true;
    }
    if (sp.closed && pts.length > 2 && distToSegment(x, y, pts[pts.length - 1], pts[0]) <= half) return true;
  }
  return false;
}

/** The combined opacity painted at a point by the recorded strokes, each stroke counting once. */
function shadeAt(events: Painted[], x: number, y: number): number {
  let keep = 1;
  for (const event of events) {
    if (event.kind !== 'stroke') continue;
    if (!event.clips.every((clip: Clip) => insideSubpaths(clip.subpaths, x, y))) continue;
    if (strokeCovers(event, x, y)) keep *= 1 - event.alpha;
  }
  return 1 - keep;
}

// ---- fixtures ---------------------------------------------------------------------------------------

function cellsOf(col0: number, row0: number, col1: number, row1: number, code: number): Cell[] {
  const out: Cell[] = [];
  for (let row = row0; row <= row1; row++) for (let col = col0; col <= col1; col++) out.push([col, row, code]);
  return out;
}

function mapOf(width: number, height: number, cells: Cell[] = [], theme: MapTheme = 'parchment'): MapProject {
  const project = createMapProject({ width, height });
  for (const [col, row, code] of cells) project.terrain[row * project.columns + col] = code;
  setProjectTheme(project, theme);
  return project;
}

const LAND = TerrainCode.Land;
const WATER = TerrainCode.Water;

/** 128 x 96 units: Land in the west half, so the coast is a vertical line at x = 64 that ends on the frame. */
const westCoast = (theme: MapTheme = 'parchment'): MapProject => mapOf(128, 96, cellsOf(0, 0, 15, 23, LAND), theme);

/** 128 x 96 units: an island (x 24..72, y 20..60) with a lake (x 40..56, y 32..48), a land margin of Sea around it. */
const lakeIsland = (theme: MapTheme = 'parchment'): MapProject =>
  mapOf(128, 96, [...cellsOf(6, 5, 17, 14, LAND), ...cellsOf(10, 8, 13, 11, WATER)], theme);

/** 128 x 96 units of Land with a 6 x 6 cell sea pocket in the middle (x 52..76, y 36..60). */
const pocketMap = (theme: MapTheme = 'parchment'): MapProject =>
  mapOf(128, 96, [...cellsOf(0, 0, 31, 23, LAND), ...cellsOf(13, 9, 18, 14, TerrainCode.Sea)], theme);

/** A land mass of 128 x 96 units with a Sea band, a Water lake and Land cells all present, for the grain. */
const grainMap = (theme: MapTheme = 'parchment'): MapProject =>
  mapOf(128, 96, [...cellsOf(4, 4, 27, 19, LAND), ...cellsOf(12, 9, 17, 13, WATER)], theme);

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value, got none');
  return value;
}

function grainLog(project: MapProject, theme: MapTheme): Recording {
  const look = must(lookOf(project, theme));
  const rec = recording();
  grainDraw(rec.context, look.grain, project.width, project.height);
  return rec;
}

function shadingLog(project: MapProject, theme: MapTheme): Recording {
  const look = must(lookOf(project, theme));
  const rec = recording();
  shadingDraw(rec.context, buildCoastline(project, theme), look);
  return rec;
}

function ripplesLog(project: MapProject, theme: MapTheme): Recording {
  const look = must(lookOf(project, theme));
  const rec = recording();
  ripplesDraw(rec.context, look);
  return rec;
}

function cellKind(project: MapProject, x: number, y: number): number {
  const col = Math.min(project.columns - 1, Math.max(0, Math.floor(x / CELL_SIZE)));
  const row = Math.min(project.rows - 1, Math.max(0, Math.floor(y / CELL_SIZE)));
  return project.terrain[row * project.columns + col];
}

/** The distance from a point to the nearest centre of a Land cell. */
function nearestLandCentre(project: MapProject, x: number, y: number): number {
  let best = Infinity;
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      if (project.terrain[row * project.columns + col] !== LAND) continue;
      best = Math.min(best, Math.hypot((col + 0.5) * CELL_SIZE - x, (row + 0.5) * CELL_SIZE - y));
    }
  }
  return best;
}

/** The distance from a point to the nearest cell square that is (or is not) Land. */
function nearestCellSquare(project: MapProject, x: number, y: number, land: boolean): number {
  let best = Infinity;
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      if ((project.terrain[row * project.columns + col] === LAND) !== land) continue;
      const dx = Math.max(col * CELL_SIZE - x, 0, x - (col + 1) * CELL_SIZE);
      const dy = Math.max(row * CELL_SIZE - y, 0, y - (row + 1) * CELL_SIZE);
      best = Math.min(best, Math.hypot(dx, dy));
    }
  }
  return best;
}

// ---- no paper look ---------------------------------------------------------------------------------------

describe('the paper look drawing without a paper look', () => {
  it('touches no context member when there is no grain or paper look, for Coloured, no theme and an unknown theme', () => {
    const project = lakeIsland('coloured');
    const geometry = buildCoastline(project);
    for (const theme of ['coloured', undefined, 'dark', 7]) {
      const none = lookOf(project, theme);
      expect(none, String(theme)).toBeNull();
      const rec = recording();
      grainDraw(rec.context, none, project.width, project.height);
      shadingDraw(rec.context, geometry, none);
      ripplesDraw(rec.context, none);
      expect(rec.log, String(theme)).toEqual([]);
      expect(rec.gets, String(theme)).toEqual([]);
    }
  });
});

// ---- grain ---------------------------------------------------------------------------------------------------

describe('drawPaperGrain', () => {
  it('draws the same calls on every build and draw, with no randomness or time', () => {
    for (const theme of THEMES) {
      const project = grainMap(theme);
      const first = grainLog(project, theme).log;
      expect(first.length, theme).toBeGreaterThan(20);
      // Unrelated edits and a second build change nothing.
      project.symbols.push({ kind: 'castle', x: 40, y: 40, scale: 1 });
      project.paths.push({ kind: 'road', width: 3, points: [{ x: 5, y: 40 }, { x: 60, y: 35 }] });
      const random = vi.spyOn(Math, 'random');
      const now = vi.spyOn(Date, 'now');
      try {
        const second = grainLog(project, theme).log;
        const third = grainLog(project, theme).log;
        expect(random).not.toHaveBeenCalled();
        expect(now).not.toHaveBeenCalled();
        expect(second, theme).toEqual(first);
        expect(third, theme).toEqual(first);
      } finally {
        random.mockRestore();
        now.mockRestore();
      }
    }
  });

  it('draws the same grain whatever the terrain and biomes of a map of the same size', () => {
    for (const theme of THEMES) {
      const a = grainLog(grainMap(theme), theme).log;
      const b = grainLog(mapOf(128, 96, [], theme), theme).log;
      const c = grainLog(lakeIsland(theme), theme).log;
      expect(b, theme).toEqual(a);
      expect(c, theme).toEqual(a);
    }
  });

  it('puts speckles on Land cells, Sea cells and Water cells alike', () => {
    for (const theme of THEMES) {
      const project = grainMap(theme);
      const seen = new Set<number>();
      for (const event of replay(grainLog(project, theme).log)) {
        if (event.kind !== 'fillRect') continue;
        seen.add(cellKind(project, event.rect[0] + event.rect[2] / 2, event.rect[1] + event.rect[3] / 2));
      }
      expect(seen.has(LAND), `${theme} Land`).toBe(true);
      expect(seen.has(TerrainCode.Sea), `${theme} Sea`).toBe(true);
      expect(seen.has(WATER), `${theme} Water`).toBe(true);
    }
  });

  it('keeps every speckle inside the map, also when the size is not a multiple of 4', () => {
    for (const [width, height] of [[64, 48], [61, 45], [5, 3], [1, 1]]) {
      for (const theme of THEMES) {
        const events = replay(grainLog(mapOf(width, height, [], theme), theme).log);
        if (width === 64) expect(events.length, `${theme} ${width}x${height}`).toBeGreaterThan(0);
        for (const event of events) {
          const [x, y, w, h] = event.rect;
          const where = `${theme} ${width}x${height} speckle ${x},${y} ${w}x${h}`;
          expect(w, where).toBeGreaterThan(0);
          expect(h, where).toBeGreaterThan(0);
          expect(x, where).toBeGreaterThanOrEqual(0);
          expect(y, where).toBeGreaterThanOrEqual(0);
          expect(x + w, where).toBeLessThanOrEqual(width + 1e-9);
          expect(y + h, where).toBeLessThanOrEqual(height + 1e-9);
        }
      }
    }
  });

  it('covers the whole map, also beyond the first 256 units in both directions', () => {
    for (const theme of THEMES) {
      const events = replay(grainLog(mapOf(600, 300, [], theme), theme).log);
      expect(events.some((e: Painted) => e.rect[0] >= 256), `${theme} beyond 256 in x`).toBe(true);
      expect(events.some((e: Painted) => e.rect[0] >= 520), `${theme} near the right edge`).toBe(true);
      expect(events.some((e: Painted) => e.rect[1] >= 256), `${theme} beyond 256 in y`).toBe(true);
    }
  });

  it('draws fine speckles that are at most 0.15 opaque and about 0.08 on average', () => {
    for (const theme of THEMES) {
      const events = replay(grainLog(grainMap(theme), theme).log).filter((e: Painted) => e.kind === 'fillRect');
      expect(events.length, theme).toBeGreaterThan(50);
      let sum = 0;
      for (const event of events) {
        expect(event.alpha, `${theme} opacity`).toBeGreaterThan(0);
        expect(event.alpha, `${theme} opacity`).toBeLessThanOrEqual(0.15);
        expect(event.rect[2], `${theme} width`).toBeLessThanOrEqual(2);
        expect(event.rect[3], `${theme} height`).toBeLessThanOrEqual(2);
        sum += event.alpha;
      }
      const mean = sum / events.length;
      expect(mean, `${theme} mean opacity`).toBeGreaterThanOrEqual(0.04);
      expect(mean, `${theme} mean opacity`).toBeLessThanOrEqual(0.12);
    }
  });

  it('draws Parchment grain in a warm brown and Monochrome grain in a neutral grey', () => {
    for (const event of replay(grainLog(grainMap('parchment'), 'parchment').log)) {
      expect(event.color.r).toBeGreaterThan(event.color.b);
    }
    const mono = replay(grainLog(grainMap('monochrome'), 'monochrome').log);
    expect(mono.length).toBeGreaterThan(50);
    for (const event of mono) {
      expect(event.color.r).toBe(event.color.g);
      expect(event.color.g).toBe(event.color.b);
    }
  });
});

// ---- inner shading ------------------------------------------------------------------------------------

describe('drawInnerShading', () => {
  it('draws no shading for an all-Sea map and an all-Land map', () => {
    for (const theme of THEMES) {
      expect(count(shadingLog(mapOf(64, 48, [], theme), theme).log, 'stroke'), `${theme} sea`).toBe(0);
      expect(count(shadingLog(mapOf(64, 48, cellsOf(0, 0, 15, 11, LAND), theme), theme).log, 'stroke'), `${theme} land`).toBe(0);
    }
  });

  it('shades in the theme ink, with the same opacity profile in Parchment and Monochrome', () => {
    const profile = (theme: MapTheme): number[] => {
      const events = replay(shadingLog(westCoast(theme), theme).log);
      expect(events.length, theme).toBeGreaterThan(0);
      const ink = parseColor(mapThemePalette(theme).ink);
      for (const event of events) {
        expect([event.color.r, event.color.g, event.color.b], theme).toEqual([ink.r, ink.g, ink.b]);
      }
      const values: number[] = [];
      for (let d = 0.5; d <= 20; d += 0.5) values.push(shadeAt(events, 64 - d, 48));
      return values;
    };
    const parchment = profile('parchment');
    const monochrome = profile('monochrome');
    expect(parchment.length).toBe(monochrome.length);
    parchment.forEach((value: number, i: number) => expect(value).toBeCloseTo(monochrome[i], 9));
  });

  it('shades the land side of a straight coast at about 0.35, never more inland, and not at all from 12 units in', () => {
    for (const theme of THEMES) {
      const events = replay(shadingLog(westCoast(theme), theme).log);
      const atCoast = shadeAt(events, 63.5, 48);
      expect(atCoast, theme).toBeGreaterThanOrEqual(0.3);
      expect(atCoast, theme).toBeLessThanOrEqual(0.4);
      let previous = atCoast;
      for (let depth = 1; depth <= 20; depth += 0.5) {
        const value = shadeAt(events, 64 - depth, 48);
        expect(value, `${theme} depth ${depth}`).toBeLessThanOrEqual(previous + 1e-9);
        if (depth >= 12.5) expect(value, `${theme} depth ${depth}`).toBeLessThan(1e-9);
        previous = value;
      }
      // Something is still shaded well inland of the coast line, so the band is not a hairline.
      expect(shadeAt(events, 64 - 5, 48), theme).toBeGreaterThan(0.05);
      // The sea side stays clean.
      for (let outside = 65; outside <= 100; outside += 5) {
        expect(shadeAt(events, outside, 48), `${theme} sea side ${outside}`).toBeLessThan(1e-9);
      }
    }
  });

  it('draws no shading along the map frame where Land meets it, away from any coast', () => {
    for (const theme of THEMES) {
      const events = replay(shadingLog(westCoast(theme), theme).log);
      for (const [x, y] of [[5, 1], [30, 1], [5, 95], [30, 95], [1, 48], [1, 20], [1, 80]]) {
        expect(shadeAt(events, x, y), `${theme} west coast map, frame point ${x},${y}`).toBeLessThan(1e-9);
      }
      const pocket = replay(shadingLog(pocketMap(theme), theme).log);
      for (const [x, y] of [[2, 2], [64, 1], [126, 94], [1, 48], [127, 48], [64, 95]]) {
        expect(shadeAt(pocket, x, y), `${theme} pocket map, frame point ${x},${y}`).toBeLessThan(1e-9);
      }
    }
  });

  it('shades the land side of a lake shore and of a sea coast, but not the lake, the sea or the outside', () => {
    for (const theme of THEMES) {
      const events = replay(shadingLog(lakeIsland(theme), theme).log);
      const seaCoast = shadeAt(events, 25, 40);
      expect(seaCoast, `${theme} sea coast`).toBeGreaterThanOrEqual(0.3);
      expect(seaCoast, `${theme} sea coast`).toBeLessThanOrEqual(0.4);
      const lakeShore = shadeAt(events, 39, 40);
      expect(lakeShore, `${theme} lake shore`).toBeGreaterThanOrEqual(0.3);
      expect(lakeShore, `${theme} lake shore`).toBeLessThanOrEqual(0.4);
      expect(shadeAt(events, 48, 40), `${theme} inside the lake`).toBeLessThan(1e-9);
      expect(shadeAt(events, 23, 40), `${theme} just outside the island`).toBeLessThan(1e-9);
      expect(shadeAt(events, 100, 80), `${theme} open sea`).toBeLessThan(1e-9);
      const pocket = replay(shadingLog(pocketMap(theme), theme).log);
      expect(shadeAt(pocket, 51, 48), `${theme} land beside the pocket`).toBeGreaterThanOrEqual(0.3);
      expect(shadeAt(pocket, 64, 48), `${theme} inside the pocket`).toBeLessThan(1e-9);
    }
  });

  it('keeps the shading within one cell of the land side and within 12 units plus one cell inland, everywhere', () => {
    for (const theme of THEMES) {
      for (const project of [lakeIsland(theme), pocketMap(theme)]) {
        const events = replay(shadingLog(project, theme).log);
        let shaded = 0;
        for (let y = 2; y < project.height; y += 2) {
          for (let x = 2; x < project.width; x += 2) {
            const value = shadeAt(events, x, y);
            const where = `${theme} point ${x},${y}`;
            expect(value, where).toBeLessThanOrEqual(0.36);
            if (value > 0) shaded++;
            if (cellKind(project, x, y) === LAND) {
              if (nearestCellSquare(project, x, y, false) > 12 + CELL_SIZE) expect(value, `${where} inland`).toBeLessThan(1e-9);
            } else if (nearestCellSquare(project, x, y, true) > CELL_SIZE) {
              expect(value, `${where} on the water side`).toBeLessThan(1e-9);
            }
          }
        }
        expect(shaded, theme).toBeGreaterThan(50);
      }
    }
  });
});

// ---- ripples ------------------------------------------------------------------------------------------------

describe('drawRipples', () => {
  const NOMINAL = [
    { distance: 8, opacity: 0.55 },
    { distance: 16, opacity: 0.35 },
    { distance: 24, opacity: 0.18 },
  ];

  /** The strokes of the ripples with every vertex and segment midpoint checked against the Land. */
  function checkedRipples(project: MapProject, theme: MapTheme): { levels: Set<number>; strokes: Painted[] } {
    const strokes = replay(ripplesLog(project, theme).log).filter((e: Painted) => e.kind === 'stroke');
    const levels = new Set<number>();
    for (const stroke of strokes) {
      const samples: Pt[] = [];
      for (const sp of stroke.subpaths) {
        sp.points.forEach((p: Pt, i: number) => {
          samples.push(p);
          const next = sp.points[i + 1];
          if (next) samples.push([(p[0] + next[0]) / 2, (p[1] + next[1]) / 2]);
        });
      }
      expect(samples.length, theme).toBeGreaterThan(0);
      let sum = 0;
      const distances = samples.map((p: Pt) => {
        expect(p[0], `${theme} x`).toBeGreaterThanOrEqual(-1e-6);
        expect(p[0], `${theme} x`).toBeLessThanOrEqual(project.width + 1e-6);
        expect(p[1], `${theme} y`).toBeGreaterThanOrEqual(-1e-6);
        expect(p[1], `${theme} y`).toBeLessThanOrEqual(project.height + 1e-6);
        expect(cellKind(project, p[0], p[1]), `${theme} ripple point ${p[0]},${p[1]} is on Land`).not.toBe(LAND);
        const d = nearestLandCentre(project, p[0], p[1]);
        sum += d;
        return d;
      });
      const mean = sum / distances.length;
      const level = NOMINAL.reduce((best, n) => (Math.abs(n.distance - mean) < Math.abs(best.distance - mean) ? n : best));
      distances.forEach((d: number, i: number) => {
        if (Math.abs(d - level.distance) > CELL_SIZE) {
          throw new Error(`${theme}: ripple point ${samples[i][0]},${samples[i][1]} is ${d} from the nearest Land, expected ${level.distance}`);
        }
      });
      // The line fades with distance: its opacity is the one of its level.
      expect(Math.abs(stroke.alpha - level.opacity), `${theme} opacity of the ${level.distance} line`).toBeLessThanOrEqual(0.03);
      levels.add(level.distance);
    }
    return { levels, strokes };
  }

  const roomyIsland = (theme: MapTheme): MapProject => mapOf(160, 160, cellsOf(17, 17, 22, 22, LAND), theme);

  it('draws no ripples for an all-Sea map and an all-Land map', () => {
    for (const theme of THEMES) {
      expect(count(ripplesLog(mapOf(64, 48, [], theme), theme).log, 'stroke'), `${theme} sea`).toBe(0);
      expect(count(ripplesLog(mapOf(64, 48, cellsOf(0, 0, 15, 11, LAND), theme), theme).log, 'stroke'), `${theme} land`).toBe(0);
    }
  });

  it('draws no ripples where no water is 8 units from land: a narrow strait and a small lake', () => {
    for (const theme of THEMES) {
      const strait = mapOf(80, 40, [...cellsOf(0, 0, 7, 9, LAND), ...cellsOf(10, 0, 19, 9, LAND)], theme);
      expect(count(ripplesLog(strait, theme).log, 'stroke'), `${theme} strait`).toBe(0);
      const lake = mapOf(60, 60, [...cellsOf(0, 0, 14, 14, LAND), ...cellsOf(6, 6, 7, 7, WATER)], theme);
      expect(count(ripplesLog(lake, theme).log, 'stroke'), `${theme} lake`).toBe(0);
    }
  });

  it('strokes thin solid lines, 0.6 wide, in the theme sea-route colour', () => {
    for (const theme of THEMES) {
      const { strokes } = checkedRipples(roomyIsland(theme), theme);
      expect(strokes.length, theme).toBeGreaterThan(0);
      const seaRoute = parseColor(mapThemePalette(theme).seaRoute);
      for (const stroke of strokes) {
        expect(stroke.lineWidth, theme).toBeCloseTo(0.6, 9);
        expect(stroke.dash, theme).toEqual([]);
        expect([stroke.color.r, stroke.color.g, stroke.color.b], theme).toEqual([seaRoute.r, seaRoute.g, seaRoute.b]);
      }
    }
  });

  it('puts the lines at 8, 16 and 24 units from the nearest Land, fading with distance', () => {
    for (const theme of THEMES) {
      const { levels } = checkedRipples(roomyIsland(theme), theme);
      expect([...levels].sort((a: number, b: number) => a - b), theme).toEqual([8, 16, 24]);
    }
  });

  it('merges the lines of two nearby islands instead of crossing them, and keeps them inside the map', () => {
    for (const theme of THEMES) {
      const islands = mapOf(80, 160, [...cellsOf(5, 15, 9, 24, LAND), ...cellsOf(14, 15, 18, 24, LAND)], theme);
      const { strokes } = checkedRipples(islands, theme);
      expect(strokes.length, theme).toBeGreaterThan(0);
    }
  });

  it('keeps the lines inside the frame of a map whose size is not a multiple of the cell size', () => {
    for (const theme of THEMES) {
      const corner = mapOf(61, 45, cellsOf(12, 8, 15, 11, LAND), theme);
      const { strokes } = checkedRipples(corner, theme);
      expect(strokes.length, theme).toBeGreaterThan(0);
    }
  });
});

// ---- all of it ---------------------------------------------------------------------------------------------------

describe('the paper look drawing as a whole', () => {
  it('writes only grey colours in Monochrome, for the grain, the shading and the ripples', () => {
    const project = lakeIsland('monochrome');
    const roomy = mapOf(160, 160, cellsOf(17, 17, 22, 22, LAND), 'monochrome');
    const writes = [
      ...colourWrites(grainLog(project, 'monochrome').log),
      ...colourWrites(shadingLog(project, 'monochrome').log),
      ...colourWrites(ripplesLog(roomy, 'monochrome').log),
    ];
    expect(writes.length).toBeGreaterThan(3);
    for (const value of writes) {
      const c = parseColor(value);
      expect([c.r, c.g], value).toEqual([c.b, c.b]);
    }
  });

  it('balances every save with a restore and writes no transform', () => {
    for (const theme of THEMES) {
      const project = lakeIsland(theme);
      const roomy = mapOf(160, 160, cellsOf(17, 17, 22, 22, LAND), theme);
      for (const rec of [grainLog(project, theme), shadingLog(project, theme), ripplesLog(roomy, theme)]) {
        expect(count(rec.log, 'save'), theme).toBe(count(rec.log, 'restore'));
        expect(rec.log.length, theme).toBeGreaterThan(0);
        for (const name of ['translate', 'scale', 'rotate', 'transform', 'setTransform', 'resetTransform']) {
          expect(count(rec.log, name), `${theme} ${name}`).toBe(0);
        }
      }
    }
  });
});
