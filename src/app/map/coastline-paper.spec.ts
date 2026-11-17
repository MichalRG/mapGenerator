import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { COASTLINE_WIDTH, drawCoastline } from './coastline-render';
import { createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import { drawInnerShading, drawPaperGrain, drawRipples } from './paper-look-render';
import { setProjectTheme, themeSymbolColor, type MapTheme } from './themes';
import { INK } from './symbol-art';

/**
 * drawCoastline with the paper look (P1 THEME T2). The three-argument form stays what it was; a
 * paper look passed as the fourth argument is drawn between the coastline fills and the ink outline:
 * grain over the fringe fills, then the inner shading and the ripples, then the outline. An optional
 * fifth argument replaces the pure grain drawing (the canvas passes a cached pattern).
 */

type Call = [string, ...unknown[]];

const drawT = drawCoastline as unknown as (
  ctx: unknown,
  geometry: CoastlineGeometry,
  theme?: MapTheme,
  look?: unknown,
  drawGrain?: () => void,
) => void;
const lookOf = buildPaperLook as unknown as (project: MapProject, theme?: unknown) => { grain: unknown } | null;
const grainDraw = drawPaperGrain as unknown as (ctx: unknown, grain: unknown, width: number, height: number) => void;
const shadingDraw = drawInnerShading as unknown as (ctx: unknown, geometry: CoastlineGeometry, look: unknown) => void;
const ripplesDraw = drawRipples as unknown as (ctx: unknown, look: unknown) => void;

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

/** A forested island with a lake and a bay on a 128 x 96 map, roomy enough for ripples and grain. */
function coastal(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 6; row <= 15; row++) {
    for (let col = 6; col <= 17; col++) put(col, row, TerrainCode.Land, col < 12 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  for (let row = 9; row <= 11; row++) for (let col = 10; col <= 13; col++) put(col, row, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, theme);
  return project;
}

function seaMap(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  setProjectTheme(project, theme);
  return project;
}

function landMap(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  project.terrain.fill(TerrainCode.Land);
  setProjectTheme(project, theme);
  return project;
}

/** drawCoastline of a project in a theme, with or without the look built for it. */
function drawn(project: MapProject, theme: MapTheme, withLook: boolean, drawGrain?: () => void): Recording {
  const rec = recording();
  const geometry = buildCoastline(project, theme);
  if (withLook) drawT(rec.context, geometry, theme, lookOf(project, theme), drawGrain);
  else drawT(rec.context, geometry, theme);
  return rec;
}

const count = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;
const indexesOf = (log: Call[], name: string): number[] =>
  log.map((c: Call, i: number) => (c[0] === name ? i : -1)).filter((i: number) => i >= 0);

/** The index just past the last point where `sub` occurs inside `log` as a contiguous run, or -1. */
function findRun(log: Call[], sub: Call[]): number {
  if (sub.length === 0) return -1;
  const key = (c: Call): string => JSON.stringify(c);
  const keys = log.map(key);
  const subKeys = sub.map(key);
  for (let start = 0; start + subKeys.length <= keys.length; start++) {
    let ok = true;
    for (let k = 0; k < subKeys.length; k++) {
      if (keys[start + k] !== subKeys[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return start;
  }
  return -1;
}

/** Each stroke call with the lineWidth and strokeStyle written most recently before it (save/restore aware). */
function strokesOf(log: Call[]): Array<{ index: number; width: number; style: string }> {
  const out: Array<{ index: number; width: number; style: string }> = [];
  const stack: Array<{ width: number; style: string }> = [];
  let width = 1;
  let style = '#000000';
  log.forEach((call: Call, index: number) => {
    switch (call[0]) {
      case 'save':
        stack.push({ width, style });
        break;
      case 'restore': {
        const previous = stack.pop();
        if (previous) {
          width = previous.width;
          style = previous.style;
        }
        break;
      }
      case 'set:lineWidth':
        width = Number(call[1]);
        break;
      case 'set:strokeStyle':
        style = String(call[1]).toLowerCase();
        break;
      case 'stroke':
        out.push({ index, width, style });
        break;
      default:
        break;
    }
  });
  return out;
}

const THEMES = ['parchment', 'monochrome'] as const;

describe('drawCoastline with a paper look', () => {
  it('draws the same calls as the three-argument form when the look is null or undefined, in every theme', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      for (const project of [coastal(theme), seaMap(theme), landMap(theme)]) {
        const base = drawn(project, theme, false);
        for (const look of [null, undefined]) {
          const rec = recording();
          drawT(rec.context, buildCoastline(project, theme), theme, look);
          expect(rec.log, theme).toEqual(base.log);
          expect(rec.gets, theme).toEqual(base.gets);
        }
        // A grain drawer without a look is never called.
        let called = 0;
        const rec = recording();
        drawT(rec.context, buildCoastline(project, theme), theme, null, () => {
          called++;
        });
        expect(called, theme).toBe(0);
        expect(rec.log, theme).toEqual(base.log);
      }
    }
  });

  it('draws the coastline in this order: map clip, fringe fills, grain, shading and ripples, then the ink outline', () => {
    for (const theme of THEMES) {
      const rec = drawn(coastal(theme), theme, true);
      const log = rec.log;
      const project = coastal(theme);
      // The first clip is the map rectangle and comes before anything is painted.
      const firstClip = log.findIndex((c: Call) => c[0] === 'clip');
      const firstRect = log.findIndex((c: Call) => c[0] === 'rect');
      expect(log[firstRect], theme).toEqual(['rect', 0, 0, project.width, project.height]);
      expect(firstClip, theme).toBeGreaterThan(firstRect);
      const grainIdx = indexesOf(log, 'fillRect');
      expect(grainIdx.length, theme).toBeGreaterThan(20);
      expect(grainIdx[0], theme).toBeGreaterThan(firstClip);
      const fills = indexesOf(log, 'fill');
      expect(fills.length, theme).toBeGreaterThan(0);
      // Fringe fills first, then the grain over them.
      expect(Math.max(...fills), theme).toBeLessThan(grainIdx[0]);
      // Shading and ripples are strokes: all after the grain, and under the ink outline.
      const strokes = strokesOf(log);
      const outline = strokes.filter((s) => s.width === COASTLINE_WIDTH);
      expect(outline.length, `${theme} outline strokes`).toBe(1);
      expect(outline[0].style, theme).toBe(themeSymbolColor(theme, INK).toLowerCase());
      expect(outline[0].index, theme).toBe(strokes[strokes.length - 1].index);
      const others = strokes.filter((s) => s.width !== COASTLINE_WIDTH);
      expect(others.length, `${theme} shading and ripple strokes`).toBeGreaterThan(0);
      for (const s of others) {
        expect(s.index, theme).toBeGreaterThan(grainIdx[grainIdx.length - 1]);
        expect(s.index, theme).toBeLessThan(outline[0].index);
      }
      expect(Math.max(...grainIdx), theme).toBeLessThan(Math.min(...others.map((s) => s.index)));
      expect(count(log, 'save'), theme).toBe(count(log, 'restore'));
    }
  });

  it('draws exactly the pure grain, shading and ripple calls inside the coastline, once each', () => {
    for (const theme of THEMES) {
      const project = coastal(theme);
      const geometry = buildCoastline(project, theme);
      const look = lookOf(project, theme);
      const rec = drawn(project, theme, true);
      const grain = recording();
      grainDraw(grain.context, look?.grain, project.width, project.height);
      const shading = recording();
      shadingDraw(shading.context, geometry, look);
      const ripples = recording();
      ripplesDraw(ripples.context, look);
      expect(grain.log.length, theme).toBeGreaterThan(20);
      expect(shading.log.length, theme).toBeGreaterThan(0);
      expect(ripples.log.length, theme).toBeGreaterThan(0);
      for (const [name, part] of [['grain', grain], ['shading', shading], ['ripples', ripples]] as const) {
        const start = findRun(rec.log, part.log);
        expect(start, `${theme} ${name} is drawn as the pure function draws it`).toBeGreaterThanOrEqual(0);
        // Drawn once: the same run does not occur again.
        const rest = rec.log.slice(start + part.log.length);
        expect(findRun(rest, part.log), `${theme} ${name} once`).toBe(-1);
      }
    }
  });

  it('draws the grain, and nothing that strokes, on a map without a coastline', () => {
    for (const theme of THEMES) {
      for (const project of [seaMap(theme), landMap(theme)]) {
        const rec = drawn(project, theme, true);
        expect(count(rec.log, 'fillRect'), `${theme} grain`).toBeGreaterThan(20);
        expect(count(rec.log, 'stroke'), `${theme} no stroke`).toBe(0);
        expect(count(rec.log, 'save'), theme).toBe(count(rec.log, 'restore'));
        // The grain stays inside the map clip.
        const clip = rec.log.findIndex((c: Call) => c[0] === 'clip');
        const firstGrain = rec.log.findIndex((c: Call) => c[0] === 'fillRect');
        expect(clip, theme).toBeGreaterThanOrEqual(0);
        expect(firstGrain, theme).toBeGreaterThan(clip);
        const rect = rec.log.find((c: Call) => c[0] === 'rect');
        expect(rect, theme).toEqual(['rect', 0, 0, project.width, project.height]);
      }
    }
  });

  it('draws the grain through the given drawer, once, between the fringe fills and the shading', () => {
    for (const theme of THEMES) {
      for (const project of [coastal(theme), seaMap(theme)]) {
        const rec = recording();
        let called = 0;
        drawT(rec.context, buildCoastline(project, theme), theme, lookOf(project, theme), () => {
          called++;
          rec.log.push(['GRAIN']);
        });
        expect(called, theme).toBe(1);
        // The pure grain is not drawn as well.
        expect(count(rec.log, 'fillRect'), theme).toBe(0);
        const marker = rec.log.findIndex((c: Call) => c[0] === 'GRAIN');
        const fills = indexesOf(rec.log, 'fill');
        if (fills.length > 0) expect(Math.max(...fills), theme).toBeLessThan(marker);
        const strokes = strokesOf(rec.log);
        for (const s of strokes) expect(s.index, theme).toBeGreaterThan(marker);
        expect(count(rec.log, 'save'), theme).toBe(count(rec.log, 'restore'));
      }
    }
  });

  it('rethrows a failing grain drawer and still restores every save', () => {
    for (const theme of THEMES) {
      const rec = recording();
      const project = coastal(theme);
      expect(() =>
        drawT(rec.context, buildCoastline(project, theme), theme, lookOf(project, theme), () => {
          throw new Error('grain failed');
        }),
      ).toThrow('grain failed');
      expect(count(rec.log, 'save'), theme).toBe(count(rec.log, 'restore'));
    }
  });
});
