import { TerrainCode } from './catalog';
import { labelFontEntry } from './labels';
import { BORDER_FRAME_STYLES, compassLayout, COMPASS_STYLES, frameLayout, type CompassLayout, type FrameLayout } from './map-decorations';
import {
  drawCompassRose,
  drawFrameLines,
  drawFrameMargin,
  type DecorationContext,
} from './map-decorations-render';
import { buildPaperGrain, type PaperGrain } from './paper-look';
import { MAP_THEMES, mapThemePalette, type MapTheme } from './themes';

/**
 * Drawing of the border frame and compass rose (P1 THEME T3) on the spec's own fake context: it records
 * every method call, every property write and every property read, so the pure functions can be checked
 * for what they draw and for what they must not do (transform, read, leave a save open). Everything the
 * new functions draw is replayed through a small paint model (path, even-odd or non-zero fill, clips),
 * so the margin can be checked region by region. Owner rules 9 and 10: every helper type has a local
 * name that no DOM or global type shares, and no assertion here covers a log of frozen drawing code.
 */

type OpRecord = [string, ...unknown[]];

interface Pnt {
  x: number;
  y: number;
}

interface MapSize {
  width: number;
  height: number;
}

interface FakeSurface {
  ctx: DecorationContext;
  ops: OpRecord[];
  mark(name: string): void;
}

const PROPERTY_NAMES = new Set([
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'lineJoin',
  'lineCap',
  'miterLimit',
  'lineDashOffset',
  'globalAlpha',
  'globalCompositeOperation',
  'font',
  'textAlign',
  'textBaseline',
  'direction',
  'canvas',
  'shadowBlur',
  'shadowColor',
  'filter',
  'imageSmoothingEnabled',
]);

/** A context whose methods record themselves, whose property writes are recorded and whose reads are flagged. */
function makeSurface(throwOn?: string): FakeSurface {
  const ops: OpRecord[] = [];
  const proxy = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      if (typeof key === 'symbol') return undefined;
      if (PROPERTY_NAMES.has(key)) {
        ops.push([`read:${key}`]);
        return undefined;
      }
      return (...args: unknown[]): undefined => {
        ops.push([key, ...args]);
        if (key === throwOn) throw new Error(`forced ${key} failure`);
        return undefined;
      };
    },
    set(_target, key, value): boolean {
      ops.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return {
    ctx: proxy as unknown as DecorationContext,
    ops,
    mark: (name: string): void => {
      ops.push([`mark:${name}`]);
    },
  };
}

const num = (value: unknown): number => Number(value);
const lower = (value: unknown): string => String(value).toLowerCase();
const isGrey = (color: string): boolean => /^#([0-9a-f]{2})\1\1$/i.test(color);

function must<T>(value: T | null, what: string): T {
  if (value === null) throw new Error(`expected ${what}`);
  return value;
}

const frameFor = (size: MapSize): FrameLayout => must(frameLayout(size), `a frame layout for ${size.width} x ${size.height}`);
const compassFor = (size: MapSize, frameOn: boolean): CompassLayout =>
  must(compassLayout(size, frameOn), `a compass layout for ${size.width} x ${size.height}`);

type MarginGrainArg = Parameters<typeof drawFrameMargin>[3];
const grainArg = (grain: PaperGrain | null, drawGrain?: () => void): MarginGrainArg =>
  ({ grain, drawGrain }) as unknown as MarginGrainArg;

const LAND = (theme: MapTheme): string => lower(mapThemePalette(theme).terrainColors[TerrainCode.Land]);

function paletteColors(theme: MapTheme): Set<string> {
  const palette = mapThemePalette(theme);
  return new Set(
    [...palette.terrainColors, ...palette.biomeColors, palette.ink, palette.river, palette.road, palette.seaRoute].map(lower),
  );
}

// ---------------------------------------------------------------------------------------------
// A paint model: replays the recorded calls into regions, clips and strokes.

interface RegionDef {
  contours: Pnt[][];
  rule: 'nonzero' | 'evenodd';
}

interface PaintRecord {
  region: RegionDef;
  clips: RegionDef[];
  color: string;
  centre: Pnt | null;
  rectSize: Pnt | null;
}

interface StrokeRecord {
  contours: Pnt[][];
  width: number;
  color: string;
  closed: boolean;
}

interface MarkRecord {
  name: string;
  clips: RegionDef[];
}

interface Replay {
  paints: PaintRecord[];
  strokes: StrokeRecord[];
  marks: MarkRecord[];
}

interface GfxState {
  fill: string;
  stroke: string;
  width: number;
  clips: RegionDef[];
}

const rectContour = (x: number, y: number, w: number, h: number): Pnt[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

function windingOf(contour: Pnt[], p: Pnt): number {
  let wn = 0;
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % contour.length];
    const side = (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y);
    if (a.y <= p.y) {
      if (b.y > p.y && side > 0) wn++;
    } else if (b.y <= p.y && side < 0) {
      wn--;
    }
  }
  return wn;
}

function inRegion(region: RegionDef, p: Pnt): boolean {
  let total = 0;
  let parity = 0;
  for (const contour of region.contours) {
    const w = windingOf(contour, p);
    total += w;
    parity += Math.abs(w);
  }
  return region.rule === 'evenodd' ? parity % 2 === 1 : total !== 0;
}

const clippedIn = (clips: RegionDef[], p: Pnt): boolean => clips.every((clip) => inRegion(clip, p));
const paintCovers = (paint: PaintRecord, p: Pnt): boolean => clippedIn(paint.clips, p) && inRegion(paint.region, p);

function replay(ops: OpRecord[]): Replay {
  const paints: PaintRecord[] = [];
  const strokes: StrokeRecord[] = [];
  const marks: MarkRecord[] = [];
  let state: GfxState = { fill: '#000000', stroke: '#000000', width: 1, clips: [] };
  const stack: GfxState[] = [];
  let contours: Pnt[][] = [];
  let current: Pnt[] | null = null;
  let closed = false;
  const copyContours = (): Pnt[][] => contours.map((c) => c.map((p) => ({ ...p })));
  const ruleOf = (value: unknown): 'nonzero' | 'evenodd' => (value === 'evenodd' ? 'evenodd' : 'nonzero');

  for (const op of ops) {
    const [name, ...a] = op;
    switch (name) {
      case 'save':
        stack.push({ ...state, clips: [...state.clips] });
        break;
      case 'restore': {
        const previous = stack.pop();
        if (previous) state = previous;
        break;
      }
      case 'beginPath':
        contours = [];
        current = null;
        closed = false;
        break;
      case 'moveTo':
        current = [{ x: num(a[0]), y: num(a[1]) }];
        contours.push(current);
        break;
      case 'lineTo':
        if (current) current.push({ x: num(a[0]), y: num(a[1]) });
        else {
          current = [{ x: num(a[0]), y: num(a[1]) }];
          contours.push(current);
        }
        break;
      case 'closePath':
        closed = true;
        current = null;
        break;
      case 'rect':
        contours.push(rectContour(num(a[0]), num(a[1]), num(a[2]), num(a[3])));
        closed = true;
        current = null;
        break;
      case 'clip':
        state.clips = [...state.clips, { contours: copyContours(), rule: ruleOf(a[0]) }];
        break;
      case 'fill':
        paints.push({
          region: { contours: copyContours(), rule: ruleOf(a[0]) },
          clips: [...state.clips],
          color: state.fill,
          centre: null,
          rectSize: null,
        });
        break;
      case 'fillRect': {
        const [x, y, w, h] = [num(a[0]), num(a[1]), num(a[2]), num(a[3])];
        paints.push({
          region: { contours: [rectContour(x, y, w, h)], rule: 'nonzero' },
          clips: [...state.clips],
          color: state.fill,
          centre: { x: x + w / 2, y: y + h / 2 },
          rectSize: { x: w, y: h },
        });
        break;
      }
      case 'stroke':
        strokes.push({ contours: copyContours(), width: state.width, color: state.stroke, closed });
        break;
      case 'strokeRect': {
        const [x, y, w, h] = [num(a[0]), num(a[1]), num(a[2]), num(a[3])];
        strokes.push({ contours: [rectContour(x, y, w, h)], width: state.width, color: state.stroke, closed: true });
        break;
      }
      case 'set:fillStyle':
        state.fill = lower(a[0]);
        break;
      case 'set:strokeStyle':
        state.stroke = lower(a[0]);
        break;
      case 'set:lineWidth':
        state.width = num(a[0]);
        break;
      default:
        if (name.startsWith('mark:')) marks.push({ name: name.slice(5), clips: [...state.clips] });
        break;
    }
  }
  return { paints, strokes, marks };
}

function boundsOf(contours: Pnt[][]): { minX: number; minY: number; maxX: number; maxY: number } {
  const all = contours.flat();
  return {
    minX: Math.min(...all.map((p) => p.x)),
    minY: Math.min(...all.map((p) => p.y)),
    maxX: Math.max(...all.map((p) => p.x)),
    maxY: Math.max(...all.map((p) => p.y)),
  };
}

// ---------------------------------------------------------------------------------------------

const SQUARE: MapSize = { width: 2048, height: 2048 };
const SMALL_GRAIN_SIZES: MapSize[] = [
  { width: 256, height: 256 },
  { width: 300, height: 200 },
];

function runCompass(theme: MapTheme, layout: CompassLayout | null, throwOn?: string): FakeSurface {
  const surface = makeSurface(throwOn);
  drawCompassRose(surface.ctx, layout, theme);
  return surface;
}

function runMargin(theme: MapTheme, layout: FrameLayout | null, grain?: MarginGrainArg, throwOn?: string): FakeSurface {
  const surface = makeSurface(throwOn);
  drawFrameMargin(surface.ctx, layout, theme, grain);
  return surface;
}

function runLines(theme: MapTheme, layout: FrameLayout | null, throwOn?: string): FakeSurface {
  const surface = makeSurface(throwOn);
  drawFrameLines(surface.ctx, layout, theme);
  return surface;
}

const TRANSFORMS = new Set(['translate', 'scale', 'rotate', 'setTransform', 'transform', 'resetTransform']);

function methodNames(ops: OpRecord[]): string[] {
  const names = new Set<string>();
  for (const op of ops) {
    if (!op[0].startsWith('set:') && !op[0].startsWith('read:') && !op[0].startsWith('mark:')) names.add(op[0]);
  }
  return [...names];
}

function balance(ops: OpRecord[]): { final: number; lowest: number } {
  let depth = 0;
  let lowest = 0;
  for (const op of ops) {
    if (op[0] === 'save') depth++;
    if (op[0] === 'restore') depth--;
    lowest = Math.min(lowest, depth);
  }
  return { final: depth, lowest };
}

// ---------------------------------------------------------------------------------------------
// Compass rose

interface GlyphBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** The estimated glyph box of every fillText call: 0.75 em wide and 0.72 em high around its anchor. */
function textBoxes(ops: OpRecord[]): Array<{ text: string; box: GlyphBox; font: string }> {
  const out: Array<{ text: string; box: GlyphBox; font: string }> = [];
  let font = '';
  let align = 'start';
  let baseline = 'alphabetic';
  for (const op of ops) {
    if (op[0] === 'set:font') font = String(op[1]);
    else if (op[0] === 'set:textAlign') align = String(op[1]);
    else if (op[0] === 'set:textBaseline') baseline = String(op[1]);
    else if (op[0] === 'fillText') {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? NaN);
      const w = 0.75 * size;
      const h = 0.72 * size;
      const x = num(op[2]);
      const y = num(op[3]);
      const minX = align === 'center' ? x - w / 2 : align === 'right' || align === 'end' ? x - w : x;
      const minY =
        baseline === 'middle' ? y - h / 2 : baseline === 'top' || baseline === 'hanging' ? y : y - h;
      out.push({ text: String(op[1]), box: { minX, maxX: minX + w, minY, maxY: minY + h }, font });
    }
  }
  return out;
}

/** Every coordinate a drawing passes, as boxes: points, circles, rectangles and text glyph boxes. */
function drawnBoxes(ops: OpRecord[]): GlyphBox[] {
  const boxes: GlyphBox[] = [];
  const point = (x: number, y: number): void => {
    boxes.push({ minX: x, maxX: x, minY: y, maxY: y });
  };
  for (const op of ops) {
    const [name, ...a] = op;
    if (name === 'moveTo' || name === 'lineTo') point(num(a[0]), num(a[1]));
    else if (name === 'arc') {
      const [x, y, r] = [num(a[0]), num(a[1]), num(a[2])];
      boxes.push({ minX: x - r, maxX: x + r, minY: y - r, maxY: y + r });
    } else if (name === 'rect' || name === 'fillRect' || name === 'strokeRect') {
      const [x, y, w, h] = [num(a[0]), num(a[1]), num(a[2]), num(a[3])];
      boxes.push({ minX: Math.min(x, x + w), maxX: Math.max(x, x + w), minY: Math.min(y, y + h), maxY: Math.max(y, y + h) });
    } else if (name === 'quadraticCurveTo') {
      point(num(a[0]), num(a[1]));
      point(num(a[2]), num(a[3]));
    } else if (name === 'bezierCurveTo') {
      point(num(a[0]), num(a[1]));
      point(num(a[2]), num(a[3]));
      point(num(a[4]), num(a[5]));
    }
  }
  for (const text of textBoxes(ops)) boxes.push(text.box);
  return boxes;
}

function vertices(ops: OpRecord[]): Pnt[] {
  return ops.filter((op) => op[0] === 'moveTo' || op[0] === 'lineTo').map((op) => ({ x: num(op[1]), y: num(op[2]) }));
}

function strokeColorsOf(ops: OpRecord[]): Set<string> {
  return new Set(replay(ops).strokes.map((s) => s.color));
}

function compassCases(): Array<{ label: string; layout: CompassLayout }> {
  return [
    { label: 'square, frame on', layout: compassFor(SQUARE, true) },
    { label: 'square, frame off', layout: compassFor(SQUARE, false) },
    { label: 'smallest map', layout: compassFor({ width: 128, height: 128 }, true) },
    { label: 'wide map', layout: compassFor({ width: 3000, height: 1000 }, true) },
    { label: 'tall map', layout: compassFor({ width: 500, height: 4000 }, false) },
  ];
}

describe('drawCompassRose', () => {
  it('draws every variant at a relocated, frame-clamped centre', () => {
    const layout = compassLayout(SQUARE, true, { x: 0, y: 0 })!;
    expect(layout.left).toBeCloseTo(SQUARE.width * 0.05);
    expect(layout.top).toBeCloseTo(SQUARE.height * 0.05);
    const outputs = COMPASS_STYLES.map(({ id }) => {
      const surface = runCompass('coloured', null);
      drawCompassRose(surface.ctx, layout, 'coloured', id);
      const labels = textBoxes(surface.ops);
      expect(labels.length).toBe(id === 'nautical' ? 4 : 1);
      return JSON.stringify(surface.ops);
    });
    expect(new Set(outputs).size).toBe(COMPASS_STYLES.length);
  });
  it('draws the letter N with fillText in the serif label font family', () => {
    const family = labelFontEntry('serif')?.family;
    expect(family).toBeTruthy();
    for (const theme of MAP_THEMES) {
      const boxes = textBoxes(runCompass(theme, compassFor(SQUARE, true)).ops);
      expect(boxes.length, theme).toBeGreaterThanOrEqual(1);
      for (const entry of boxes) {
        expect(entry.text, theme).toBe('N');
        expect(entry.font, theme).toContain(family as string);
      }
    }
  });

  it('puts the N above the centre of the rose, on the north side', () => {
    for (const { label, layout } of compassCases()) {
      const [entry] = textBoxes(runCompass('parchment', layout).ops);
      expect(entry, label).toBeDefined();
      const centreX = (entry.box.minX + entry.box.maxX) / 2;
      const centreY = (entry.box.minY + entry.box.maxY) / 2;
      expect(centreY, label).toBeLessThan(layout.centerY);
      expect(Math.abs(centreX - layout.centerX), label).toBeLessThan(layout.radius * 0.1);
    }
  });

  it('keeps every coordinate, and the estimated glyph box of the N, inside the layout box', () => {
    for (const theme of MAP_THEMES) {
      for (const { label, layout } of compassCases()) {
        const eps = layout.size * 1e-9 + 1e-9;
        const boxes = drawnBoxes(runCompass(theme, layout).ops);
        expect(boxes.length, `${theme} ${label}`).toBeGreaterThan(0);
        for (const box of boxes) {
          expect(box.minX, `${theme} ${label}`).toBeGreaterThanOrEqual(layout.left - eps);
          expect(box.minY, `${theme} ${label}`).toBeGreaterThanOrEqual(layout.top - eps);
          expect(box.maxX, `${theme} ${label}`).toBeLessThanOrEqual(layout.left + layout.size + eps);
          expect(box.maxY, `${theme} ${label}`).toBeLessThanOrEqual(layout.top + layout.size + eps);
        }
      }
    }
  });

  it('draws four longer cardinal points with north toward negative y and four shorter intercardinal points', () => {
    const layout = compassFor(SQUARE, true);
    const eps = layout.radius * 1e-6;
    for (const theme of MAP_THEMES) {
      const pts = vertices(runCompass(theme, layout).ops).map((p) => ({
        dx: p.x - layout.centerX,
        dy: p.y - layout.centerY,
      }));
      const dist = (p: { dx: number; dy: number }): number => Math.hypot(p.dx, p.dy);
      const longest = Math.max(...pts.map(dist));
      expect(longest, theme).toBeGreaterThan(0);
      expect(longest, theme).toBeLessThanOrEqual(layout.radius + eps);

      // The four longest points sit on the axes: north up (negative y), east, south and west.
      const axes: Array<[string, number, number]> = [
        ['north', 0, -1],
        ['east', 1, 0],
        ['south', 0, 1],
        ['west', -1, 0],
      ];
      for (const [name, ax, ay] of axes) {
        const found = pts.some((p) => Math.abs(p.dx - ax * longest) <= eps && Math.abs(p.dy - ay * longest) <= eps);
        expect(found, `${theme} ${name} point`).toBe(true);
      }

      // Each diagonal holds a point, and none of them reaches as far as the cardinal points.
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const onDiagonal = pts.filter(
            (p) => Math.sign(p.dx) === sx && Math.sign(p.dy) === sy && Math.abs(Math.abs(p.dx) - Math.abs(p.dy)) <= eps,
          );
          expect(onDiagonal.length, `${theme} diagonal ${sx},${sy}`).toBeGreaterThan(0);
          const reach = Math.max(...onDiagonal.map(dist));
          expect(reach, `${theme} diagonal ${sx},${sy}`).toBeLessThan(longest - eps);
        }
      }
    }
  });

  it('strokes only palette colours and uses the theme ink for outlines', () => {
    for (const theme of MAP_THEMES) {
      const ink = lower(mapThemePalette(theme).ink);
      const colors = strokeColorsOf(runCompass(theme, compassFor(SQUARE, true)).ops);
      expect(colors.size, theme).toBeGreaterThan(0);
      expect(colors.has(ink), `${theme} uses ${ink}`).toBe(true);
      const palette = paletteColors(theme);
      for (const color of colors) expect(palette.has(color), `${theme} stroke ${color}`).toBe(true);
    }
  });

  it('writes only grey colours in Monochrome', () => {
    const ops = runCompass('monochrome', compassFor(SQUARE, true)).ops;
    const written = ops.filter((op) => op[0] === 'set:fillStyle' || op[0] === 'set:strokeStyle');
    expect(written.length).toBeGreaterThan(0);
    for (const op of written) expect(isGrey(String(op[1])), `${op[0]} ${String(op[1])}`).toBe(true);
  });

  it('draws different stroke colours in Parchment than in Coloured', () => {
    const layout = compassFor(SQUARE, true);
    const coloured = [...strokeColorsOf(runCompass('coloured', layout).ops)].sort();
    const parchment = [...strokeColorsOf(runCompass('parchment', layout).ops)].sort();
    expect(parchment).not.toEqual(coloured);
  });

  it('touches no context member for a null compass layout', () => {
    for (const theme of MAP_THEMES) expect(runCompass(theme, null).ops, theme).toEqual([]);
  });

  it('never transforms the context and never reads a context property in the compass drawing', () => {
    for (const theme of MAP_THEMES) {
      for (const { label, layout } of compassCases()) {
        const ops = runCompass(theme, layout).ops;
        expect(methodNames(ops).filter((name) => TRANSFORMS.has(name)), `${theme} ${label}`).toEqual([]);
        expect(ops.filter((op) => op[0].startsWith('read:')), `${theme} ${label}`).toEqual([]);
      }
    }
  });

  it('keeps save and restore balanced in the compass drawing, also when a drawing call throws', () => {
    const layout = compassFor(SQUARE, true);
    const normal = runCompass('parchment', layout).ops;
    expect(balance(normal)).toEqual({ final: 0, lowest: 0 });
    const names = methodNames(normal).filter((name) => name !== 'save' && name !== 'restore');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const surface = makeSurface(name);
      expect(() => drawCompassRose(surface.ctx, layout, 'parchment'), `${name} throws`).toThrow();
      expect(balance(surface.ops), `${name} throws`).toEqual({ final: 0, lowest: 0 });
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Border frame margin

function bandProbes(size: MapSize, margin: number): Pnt[] {
  const { width: w, height: h } = size;
  const m = margin;
  return [
    { x: m / 2, y: h / 2 },
    { x: w - m / 2, y: h / 2 },
    { x: w / 2, y: m / 2 },
    { x: w / 2, y: h - m / 2 },
    { x: m / 2, y: m / 2 },
    { x: w - m / 2, y: h - m / 2 },
    { x: m - 0.01, y: h / 2 },
    { x: w - m + 0.01, y: h / 2 },
    { x: w / 2, y: m - 0.01 },
    { x: w / 2, y: h - m + 0.01 },
    { x: 0.01, y: 0.01 },
    { x: w - 0.01, y: h - 0.01 },
  ];
}

function interiorProbes(size: MapSize, margin: number): Pnt[] {
  const { width: w, height: h } = size;
  const m = margin;
  return [
    { x: w / 2, y: h / 2 },
    { x: m + 0.01, y: h / 2 },
    { x: w - m - 0.01, y: h / 2 },
    { x: w / 2, y: m + 0.01 },
    { x: w / 2, y: h - m - 0.01 },
    { x: m + 0.01, y: m + 0.01 },
    { x: w - m - 0.01, y: h - m - 0.01 },
    { x: w / 4, y: h / 4 },
  ];
}

const insideInterior = (p: Pnt, size: MapSize, margin: number): boolean =>
  p.x > margin && p.x < size.width - margin && p.y > margin && p.y < size.height - margin;

describe('drawFrameMargin', () => {
  it('fills the whole band with the theme Land colour, and nothing in the interior', () => {
    for (const theme of MAP_THEMES) {
      const layout = frameFor(SQUARE);
      const { paints } = replay(runMargin(theme, layout).ops);
      expect(paints.length, theme).toBeGreaterThan(0);
      for (const probe of bandProbes(SQUARE, layout.margin)) {
        const land = paints.filter((paint) => paintCovers(paint, probe) && paint.color === LAND(theme));
        expect(land.length, `${theme} band ${probe.x},${probe.y}`).toBeGreaterThan(0);
      }
      for (const probe of interiorProbes(SQUARE, layout.margin)) {
        const touching = paints.filter((paint) => paintCovers(paint, probe));
        expect(touching.length, `${theme} interior ${probe.x},${probe.y}`).toBe(0);
      }
    }
  });

  it('fills the band of a non-square map and leaves its interior untouched', () => {
    const size: MapSize = { width: 3000, height: 1000 };
    const layout = frameFor(size);
    const { paints } = replay(runMargin('parchment', layout).ops);
    for (const probe of bandProbes(size, layout.margin)) {
      expect(paints.some((paint) => paintCovers(paint, probe) && paint.color === LAND('parchment')), `${probe.x},${probe.y}`).toBe(true);
    }
    for (const probe of interiorProbes(size, layout.margin)) {
      expect(paints.some((paint) => paintCovers(paint, probe)), `${probe.x},${probe.y}`).toBe(false);
    }
  });

  it('draws no rectangle that lies entirely inside the interior', () => {
    const layout = frameFor(SQUARE);
    for (const theme of MAP_THEMES) {
      const { paints } = replay(runMargin(theme, layout).ops);
      for (const paint of paints) {
        if (!paint.rectSize || paint.clips.length > 0) continue;
        const b = boundsOf(paint.region.contours);
        const inside =
          b.minX >= layout.margin && b.minY >= layout.margin && b.maxX <= SQUARE.width - layout.margin && b.maxY <= SQUARE.height - layout.margin;
        expect(inside, `${theme} rect ${b.minX},${b.minY}`).toBe(false);
      }
    }
  });

  it('draws the paper grain only inside the band in Parchment and Monochrome', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const grain = buildPaperGrain(theme) as PaperGrain;
      for (const size of SMALL_GRAIN_SIZES) {
        const layout = frameFor(size);
        const { paints } = replay(runMargin(theme, layout, grainArg(grain)).ops);
        const speckles = paints.filter((paint) => paint.rectSize && paint.color === lower(grain.color));
        expect(speckles.length, `${theme} ${size.width}`).toBeGreaterThan(20);
        let leaked = 0;
        let inBand = 0;
        for (const speckle of speckles) {
          const centre = speckle.centre as Pnt;
          const covered = paintCovers(speckle, centre);
          if (insideInterior(centre, size, layout.margin)) {
            if (covered) leaked++;
          } else if (covered) {
            inBand++;
          }
        }
        expect(leaked, `${theme} ${size.width}: speckles reaching the interior`).toBe(0);
        expect(inBand, `${theme} ${size.width}: speckles in the band`).toBeGreaterThan(20);
        // The band is still filled with the paper colour under the grain.
        const land = paints.filter((paint) => paint.color === LAND(theme));
        for (const probe of bandProbes(size, layout.margin)) {
          expect(land.some((paint) => paintCovers(paint, probe)), `${theme} ${probe.x},${probe.y}`).toBe(true);
        }
      }
    }
  });

  it('draws the grain through the drawGrain callback inside the band clip when one is given', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const grain = buildPaperGrain(theme) as PaperGrain;
      const layout = frameFor(SMALL_GRAIN_SIZES[0]);
      const surface = makeSurface();
      const callback = vi.fn(() => surface.mark('grain'));
      drawFrameMargin(surface.ctx, layout, theme, grainArg(grain, callback));
      expect(callback, theme).toHaveBeenCalledTimes(1);
      const { paints, marks } = replay(surface.ops);
      expect(marks.length, theme).toBe(1);
      for (const probe of bandProbes(SMALL_GRAIN_SIZES[0], layout.margin)) {
        expect(clippedIn(marks[0].clips, probe), `${theme} band ${probe.x},${probe.y}`).toBe(true);
      }
      for (const probe of interiorProbes(SMALL_GRAIN_SIZES[0], layout.margin)) {
        expect(clippedIn(marks[0].clips, probe), `${theme} interior ${probe.x},${probe.y}`).toBe(false);
      }
      // The pure grain is not drawn a second time.
      expect(paints.filter((paint) => paint.rectSize && paint.color === lower(grain.color)).length, theme).toBe(0);
    }
  });

  it('draws no grain in Coloured, even when a grain and a callback are given', () => {
    const grain = buildPaperGrain('parchment') as PaperGrain;
    const layout = frameFor(SMALL_GRAIN_SIZES[0]);
    const callback = vi.fn();
    const { paints } = replay(runMargin('coloured', layout, grainArg(grain, callback)).ops);
    expect(callback).not.toHaveBeenCalled();
    expect(paints.filter((paint) => paint.rectSize && paint.color === lower(grain.color)).length).toBe(0);
    expect(paints.some((paint) => paint.color === LAND('coloured'))).toBe(true);
  });

  it('draws no grain when none is given, in every theme', () => {
    const layout = frameFor(SMALL_GRAIN_SIZES[0]);
    const arguments_: Array<MarginGrainArg | undefined> = [undefined, null as unknown as MarginGrainArg, grainArg(null)];
    for (const theme of MAP_THEMES) {
      for (const arg of arguments_) {
        const { paints } = replay(runMargin(theme, layout, arg).ops);
        expect(paints.filter((paint) => paint.rectSize && paint.rectSize.x <= 1 && paint.rectSize.y <= 1).length, theme).toBe(0);
        expect(paints.some((paint) => paint.color === LAND(theme)), theme).toBe(true);
      }
    }
  });

  it('writes only grey colours in Monochrome, grain included', () => {
    const grain = buildPaperGrain('monochrome') as PaperGrain;
    const ops = runMargin('monochrome', frameFor(SMALL_GRAIN_SIZES[0]), grainArg(grain)).ops;
    const written = ops.filter((op) => op[0] === 'set:fillStyle' || op[0] === 'set:strokeStyle');
    expect(written.length).toBeGreaterThan(0);
    for (const op of written) expect(isGrey(String(op[1])), `${op[0]} ${String(op[1])}`).toBe(true);
  });

  it('touches no context member for a null margin layout', () => {
    const grain = buildPaperGrain('parchment') as PaperGrain;
    for (const theme of MAP_THEMES) {
      expect(runMargin(theme, null).ops, theme).toEqual([]);
      expect(runMargin(theme, null, grainArg(grain)).ops, theme).toEqual([]);
    }
  });

  it('never transforms the context and never reads a context property in the margin drawing', () => {
    const grain = buildPaperGrain('parchment') as PaperGrain;
    for (const theme of MAP_THEMES) {
      for (const arg of [undefined, grainArg(grain)]) {
        const ops = runMargin(theme, frameFor(SMALL_GRAIN_SIZES[0]), arg).ops;
        expect(methodNames(ops).filter((name) => TRANSFORMS.has(name)), theme).toEqual([]);
        expect(ops.filter((op) => op[0].startsWith('read:')), theme).toEqual([]);
      }
    }
  });

  it('keeps save and restore balanced, also when a drawing call or the grain callback throws', () => {
    const grain = buildPaperGrain('parchment') as PaperGrain;
    const layout = frameFor(SMALL_GRAIN_SIZES[0]);
    const normal = runMargin('parchment', layout, grainArg(grain)).ops;
    expect(balance(normal)).toEqual({ final: 0, lowest: 0 });
    const names = methodNames(normal).filter((name) => name !== 'save' && name !== 'restore');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const surface = makeSurface(name);
      expect(() => drawFrameMargin(surface.ctx, layout, 'parchment', grainArg(grain)), `${name} throws`).toThrow();
      expect(balance(surface.ops), `${name} throws`).toEqual({ final: 0, lowest: 0 });
    }
    const surface = makeSurface();
    const failing = (): void => {
      throw new Error('forced grain failure');
    };
    expect(() => drawFrameMargin(surface.ctx, layout, 'parchment', grainArg(grain, failing))).toThrow('forced grain failure');
    expect(balance(surface.ops)).toEqual({ final: 0, lowest: 0 });
  });
});

// ---------------------------------------------------------------------------------------------
// Border frame lines

describe('drawFrameLines', () => {
  it('uses separate line, margin, and ornament colours when a preset is customised', () => {
    const layout = frameFor(SQUARE);
    const options = { outer: '#56613d', inner: '#716346', margin: '#d9cfad', ornamentColor: '#746c47', ornament: 'botanical' } as const;
    const { ctx, ops } = makeSurface();
    drawFrameMargin(ctx, layout, 'parchment', null, null, options.margin);
    drawFrameLines(ctx, layout, 'parchment', 'nautical', options);
    expect(ops.filter(([method]) => method === 'set:strokeStyle').map(([, color]) => color))
      .toEqual([options.outer, options.inner, options.ornamentColor]);
    expect(ops).toContainEqual(['set:fillStyle', options.margin]);
    expect(ops.some(([method]) => method === 'quadraticCurveTo')).toBe(true);
    expect(ops.some(([method]) => method === 'fillRect')).toBe(false);
    const braided = makeSurface();
    drawFrameLines(braided.ctx, layout, 'parchment', 'nautical', { ...options, ornament: 'knotwork' });
    expect(braided.ops.some(([method]) => method === 'quadraticCurveTo')).toBe(true);
    expect(braided.ops.some(([method]) => method === 'arc')).toBe(false);
    const plain = makeSurface();
    drawFrameLines(plain.ctx, layout, 'parchment', 'ornate', { ornament: 'none' });
    expect(plain.ops.filter(([method]) => method === 'strokeRect')).toHaveLength(2);
  });

  it('draws distinct in-band ornament for each frame choice', () => {
    const layout = frameFor({ width: 1680, height: 1240 });
    const traces = BORDER_FRAME_STYLES.map(({ id }) => {
      const { ctx, ops } = makeSurface();
      drawFrameLines(ctx, layout, 'parchment-tinted', id);
      expect(ops[0]).toEqual(['save']);
      expect(ops.at(-1)).toEqual(['restore']);
      return ops;
    });
    expect(new Set(traces.map((trace) => JSON.stringify(trace))).size).toBe(BORDER_FRAME_STYLES.length);
    expect(traces[1].some(([method]) => method === 'quadraticCurveTo')).toBe(true);
    expect(traces[2].some(([method]) => method === 'fillRect')).toBe(true);
    expect(traces[3].some(([method]) => method === 'fill')).toBe(true);
    for (const trace of traces) {
      for (const [method, ...coordinates] of trace) {
        if (method !== 'moveTo' && method !== 'lineTo' && method !== 'quadraticCurveTo') continue;
        for (let i = 0; i < coordinates.length; i += 2) {
          const x = num(coordinates[i]), y = num(coordinates[i + 1]);
          expect(Math.min(x, layout.width - x, y, layout.height - y)).toBeGreaterThan(0);
          expect(Math.min(x, layout.width - x, y, layout.height - y)).toBeLessThan(layout.margin);
        }
      }
    }
  });

  it('draws floral scrollwork as a single broken frame and mirrors the corner curves', () => {
    const layout = frameFor({ width: 1440, height: 960 });
    const { ctx, ops } = makeSurface();
    drawFrameLines(ctx, layout, 'parchment', 'floral', { outer: '#424530', ornamentColor: '#112233' });
    expect(ops.some(([method]) => method === 'strokeRect')).toBe(false);
    expect(ops.filter(([method]) => method === 'lineTo')).toHaveLength(4);
    expect(ops).toContainEqual(['set:strokeStyle', '#424530']);
    expect(ops).toContainEqual(['set:fillStyle', '#112233']);
    const curves = ops.filter(([method]) => method === 'bezierCurveTo');
    expect(curves.length).toBeGreaterThan(32);
    const first = curves[0].slice(1).map(num);
    const reflected = curves[curves.length / 4].slice(1).map(num);
    reflected.forEach((value, i) => expect(value).toBeCloseTo(i % 2 === 0 ? layout.width - first[i] : first[i]));
  });

  const SIZES: MapSize[] = [
    { width: 2048, height: 2048 },
    { width: 128, height: 128 },
    { width: 3000, height: 1000 },
    { width: 300, height: 200 },
  ];

  it('strokes two closed rectangles in the theme ink with the layout line widths', () => {
    for (const theme of MAP_THEMES) {
      for (const size of SIZES) {
        const layout = frameFor(size);
        const { strokes } = replay(runLines(theme, layout).ops);
        const label = `${theme} ${size.width} x ${size.height}`;
        expect(strokes.length, label).toBe(2);
        for (const stroke of strokes) {
          expect(stroke.closed, label).toBe(true);
          expect(stroke.color, label).toBe(lower(mapThemePalette(theme).ink));
        }
        const widths = strokes.map((s) => s.width).sort((a, b) => b - a);
        expect(widths[0], label).toBeCloseTo(layout.outerWidth, 9);
        expect(widths[1], label).toBeCloseTo(layout.innerWidth, 9);
      }
    }
  });

  it('keeps each rectangle and its stroke inside the margin band, the outer line nearer the edge', () => {
    for (const size of SIZES) {
      const layout = frameFor(size);
      const { strokes } = replay(runLines('parchment', layout).ops);
      const [outer, inner] = [...strokes].sort((a, b) => b.width - a.width);
      const ob = boundsOf(outer.contours);
      const ib = boundsOf(inner.contours);
      const eps = 1e-9;
      const label = `${size.width} x ${size.height}`;
      // Each stroke reaches half its width beyond the rectangle on both sides.
      expect(ob.minX - outer.width / 2, label).toBeGreaterThanOrEqual(-eps);
      expect(ob.minY - outer.width / 2, label).toBeGreaterThanOrEqual(-eps);
      expect(ob.maxX + outer.width / 2, label).toBeLessThanOrEqual(size.width + eps);
      expect(ob.maxY + outer.width / 2, label).toBeLessThanOrEqual(size.height + eps);
      expect(ib.minX + inner.width / 2, label).toBeLessThanOrEqual(layout.margin + eps);
      expect(ib.minY + inner.width / 2, label).toBeLessThanOrEqual(layout.margin + eps);
      expect(ib.maxX - inner.width / 2, label).toBeGreaterThanOrEqual(size.width - layout.margin - eps);
      expect(ib.maxY - inner.width / 2, label).toBeGreaterThanOrEqual(size.height - layout.margin - eps);
      // The inner line lies inside the outer one, with a gap between the two strokes.
      const gapLeft = ib.minX - inner.width / 2 - (ob.minX + outer.width / 2);
      const gapTop = ib.minY - inner.width / 2 - (ob.minY + outer.width / 2);
      expect(gapLeft, label).toBeGreaterThan(0);
      expect(gapTop, label).toBeGreaterThan(0);
      // Both rectangles are centred on the map.
      expect(ob.minX + ob.maxX, label).toBeCloseTo(size.width, 6);
      expect(ib.minY + ib.maxY, label).toBeCloseTo(size.height, 6);
    }
  });

  it('draws in Monochrome only in greys', () => {
    const ops = runLines('monochrome', frameFor(SQUARE)).ops;
    const written = ops.filter((op) => op[0] === 'set:fillStyle' || op[0] === 'set:strokeStyle');
    expect(written.length).toBeGreaterThan(0);
    for (const op of written) expect(isGrey(String(op[1])), `${op[0]} ${String(op[1])}`).toBe(true);
  });

  it('uses a different ink in Parchment than in Coloured', () => {
    const layout = frameFor(SQUARE);
    const coloured = replay(runLines('coloured', layout).ops).strokes.map((s) => s.color);
    const parchment = replay(runLines('parchment', layout).ops).strokes.map((s) => s.color);
    expect(parchment).not.toEqual(coloured);
  });

  it('touches no context member for a null frame lines layout', () => {
    for (const theme of MAP_THEMES) expect(runLines(theme, null).ops, theme).toEqual([]);
  });

  it('never transforms the context and never reads a context property in the frame lines drawing', () => {
    for (const theme of MAP_THEMES) {
      const ops = runLines(theme, frameFor(SQUARE)).ops;
      expect(methodNames(ops).filter((name) => TRANSFORMS.has(name)), theme).toEqual([]);
      expect(ops.filter((op) => op[0].startsWith('read:')), theme).toEqual([]);
    }
  });

  it('keeps save and restore balanced in the frame lines drawing, also when a drawing call throws', () => {
    const layout = frameFor(SQUARE);
    const normal = runLines('parchment', layout).ops;
    expect(balance(normal)).toEqual({ final: 0, lowest: 0 });
    const names = methodNames(normal).filter((name) => name !== 'save' && name !== 'restore');
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const surface = makeSurface(name);
      expect(() => drawFrameLines(surface.ctx, layout, 'parchment'), `${name} throws`).toThrow();
      expect(balance(surface.ops), `${name} throws`).toEqual({ final: 0, lowest: 0 });
    }
  });
});
