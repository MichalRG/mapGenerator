import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline, type CoastlineGeometry } from '../map/coastline';
import { drawCoastline } from '../map/coastline-render';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import { drawPaperGrain } from '../map/paper-look-render';
import { drawPaths, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { setProjectTheme, type MapTheme } from '../map/themes';
import { PngEncoder } from './png-export';

/**
 * Export PNG with the paper look (P1 THEME T2). A Parchment or Monochrome project gets the grain,
 * inner shading and ripples through the same pure functions as the canvas, between the raster and the
 * paths; a Coloured project is drawn exactly as before. A Proxy context records every call and
 * property write. Failures are forced through context members that only one step uses.
 */

type Call = [string, ...unknown[]];

const coastT = drawCoastline as unknown as (
  ctx: unknown,
  geometry: CoastlineGeometry,
  theme?: MapTheme,
  look?: unknown,
) => void;
const lookOf = buildPaperLook as unknown as (project: MapProject, theme?: unknown) => { grain: unknown } | null;
const grainDraw = drawPaperGrain as unknown as (ctx: unknown, grain: unknown, width: number, height: number) => void;

interface FakeImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface RecordingContext {
  log: Call[];
  gets: string[];
  context: Record<string, unknown>;
}

interface RecordingOptions {
  /** True for the context the encoder gets: it also answers createImageData and putImageData. */
  real?: boolean;
  /** Methods that throw this value when called (the call is logged first). */
  throws?: Record<string, unknown>;
}

function recording(options: RecordingOptions = {}): RecordingContext {
  const log: Call[] = [];
  const gets: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      gets.push(name);
      if (options.real && name === 'createImageData') {
        return (w: number, h: number): FakeImage => {
          log.push(['createImageData', w, h]);
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        };
      }
      if (options.real && name === 'putImageData') {
        return (...args: unknown[]): void => {
          log.push(['putImageData', ...args]);
        };
      }
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        if (options.throws && Object.prototype.hasOwnProperty.call(options.throws, name)) throw options.throws[name];
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, gets, context: context as Record<string, unknown> };
}

const count = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;

/** A 128 x 96 map: a forested island with a lake, roomy enough for ripples and shading. */
function coastal(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  for (let row = 6; row <= 15; row++) {
    for (let col = 6; col <= 17; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = BiomeCode.Forest;
    }
  }
  for (let row = 9; row <= 11; row++) for (let col = 10; col <= 13; col++) project.terrain[row * project.columns + col] = TerrainCode.Water;
  setProjectTheme(project, theme);
  return project;
}

function uniform(terrain: number, theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  project.terrain.fill(terrain);
  setProjectTheme(project, theme);
  return project;
}

const PATHS: PlacedPath[] = [{ kind: 'road', width: 3, points: [{ x: 5, y: 80 }, { x: 120, y: 70 }] }];
const SYMBOLS: PlacedSymbol[] = [{ kind: 'castle', x: 90, y: 40, scale: 1 }];
const LABELS: PlacedLabel[] = [
  { text: 'Northmere', x: 64, y: 48, size: 12, font: 'serif', bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0 },
];

function withContent(project: MapProject): MapProject {
  project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
  project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
  project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
  return project;
}

/** What a draw function logs on a fresh recording context. */
function logOf(draw: (context: unknown) => void): Call[] {
  const fake = recording();
  draw(fake.context);
  return fake.log;
}

describe('PngEncoder paper look', () => {
  let encoder: PngEncoder;
  let fake: RecordingContext;
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
  const GRAIN_FAILED = 'the paper texture could not be drawn';
  const COAST_FAILED = 'the coastline could not be drawn';

  function install(options: RecordingOptions = {}): void {
    fake = recording({ real: true, ...options });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => fake.context) as unknown as HTMLCanvasElement['getContext'],
    );
  }

  /** The calls between putImageData and toBlob. */
  function drawnCalls(): Call[] {
    const putIndex = fake.log.findIndex((c: Call) => c[0] === 'putImageData');
    const blobIndex = fake.log.findIndex((c: Call) => c[0] === 'toBlob');
    return fake.log.slice(putIndex + 1, blobIndex === -1 ? undefined : blobIndex);
  }

  async function rejection(project: MapProject): Promise<Error> {
    try {
      await encoder.encode(project);
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      return e as Error;
    }
    throw new Error('expected the promise to reject');
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    install();
    toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      fake.log.push(['toBlob']);
      callback(pngBlob);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ---- Coloured is unchanged ----------------------------------------------------------------------------------

  it('draws exactly the three-argument coastline for a Coloured project, with no grain, shading or ripples', async () => {
    const project = coastal('coloured');
    await encoder.encode(project);
    const expected = logOf((c) => coastT(c, buildCoastline(project, undefined), undefined));
    expect(expected.length).toBeGreaterThan(20);
    expect(drawnCalls()).toEqual(expected);
    expect(count(fake.log, 'fillRect')).toBe(0);
    expect(fake.log.some((c: Call) => c[0] === 'set:globalAlpha')).toBe(false);
    expect(fake.gets).not.toContain('fillRect');
  });

  // ---- Parchment and Monochrome ----------------------------------------------------------------------------------

  it('draws the grain, shading and ripples before the paths, symbols and labels, as the pure functions draw them', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      install();
      const project = withContent(coastal(theme));
      await encoder.encode(project);
      const coast = logOf((c) => coastT(c, buildCoastline(project, theme), theme, lookOf(project, theme)));
      expect(count(coast, 'fillRect'), `${theme} grain`).toBeGreaterThan(20);
      const tail = [
        ...logOf((c) => drawPaths(c as PathContext, project.paths, theme)),
        ...logOf((c) => drawSymbols(c as SymbolContext, project.symbols, theme)),
        ...logOf((c) => drawLabels(c as LabelContext, project.labels)),
      ];
      expect(drawnCalls(), theme).toEqual([...coast, ...tail]);
    }
  });

  it('draws the same grain calls as the pure grain drawing for the project size', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      install();
      const project = coastal(theme);
      await encoder.encode(project);
      const look = lookOf(project, theme);
      const grain = logOf((c) => grainDraw(c, look?.grain, project.width, project.height));
      expect(grain.length, theme).toBeGreaterThan(20);
      const encoded = drawnCalls().filter((c: Call) => c[0] === 'fillRect');
      expect(encoded, theme).toEqual(grain.filter((c: Call) => c[0] === 'fillRect'));
    }
  });

  it('still draws the grain, and no stroke, on an all-Sea and an all-Land map in a paper theme', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      for (const terrain of [TerrainCode.Sea, TerrainCode.Land]) {
        install();
        const project = uniform(terrain, theme);
        await encoder.encode(project);
        const calls = drawnCalls();
        expect(calls, `${theme} ${terrain}`).toEqual(logOf((c) => coastT(c, buildCoastline(project, theme), theme, lookOf(project, theme))));
        expect(count(calls, 'fillRect'), `${theme} ${terrain}`).toBeGreaterThan(20);
        expect(count(calls, 'stroke'), `${theme} ${terrain}`).toBe(0);
        expect(count(calls, 'save'), `${theme} ${terrain}`).toBe(count(calls, 'restore'));
      }
    }
  });

  it('draws the grain after the raster is put and before toBlob', async () => {
    await encoder.encode(coastal('parchment'));
    const names = fake.log.map((c: Call) => c[0]).filter((n: string) => !n.startsWith('set:'));
    expect(names[0]).toBe('createImageData');
    expect(names[1]).toBe('putImageData');
    expect(names[names.length - 1]).toBe('toBlob');
    expect(names.indexOf('fillRect')).toBeGreaterThan(1);
  });

  // ---- failures ------------------------------------------------------------------------------------------------------------

  it('rejects with the paper texture message when the grain throws an Error, in both paper themes', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      install({ throws: { fillRect: new Error('canvas exploded') } });
      const error = await rejection(withContent(coastal(theme)));
      expect(error.message, theme).toBe(GRAIN_FAILED);
    }
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the paper texture message when the grain throws a non-Error, also on a map without a coastline', async () => {
    install({ throws: { fillRect: 'not an error object' } });
    const error = await rejection(uniform(TerrainCode.Sea, 'parchment'));
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(GRAIN_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('draws no path, symbol or label after a failed grain', async () => {
    install({ throws: { fillRect: new Error('canvas exploded') } });
    await rejection(withContent(coastal('parchment')));
    expect(count(drawnCalls(), 'fillText')).toBe(0);
    expect(count(drawnCalls(), 'bezierCurveTo')).toBe(0);
  });

  it('keeps the coastline message when a fill, clip or stroke inside the coastline drawing throws, in a paper theme', async () => {
    for (const member of ['fill', 'clip', 'stroke']) {
      for (const theme of ['parchment', 'monochrome'] as const) {
        install({ throws: { [member]: new Error(`${member} failed`) } });
        const error = await rejection(withContent(coastal(theme)));
        expect(error.message, `${theme} ${member}`).toBe(COAST_FAILED);
      }
    }
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('keeps the labels message for a label failure in a paper theme, after the paper look is drawn', async () => {
    install({ throws: { fillText: new Error('text failed') } });
    const error = await rejection(withContent(coastal('parchment')));
    expect(error.message).toBe('the labels could not be drawn');
    expect(count(drawnCalls(), 'fillRect')).toBeGreaterThan(20);
  });

  it('leaves the project unchanged after a failure and encodes again with a working context', async () => {
    const project = withContent(coastal('parchment'));
    const terrain = project.terrain.slice();
    const rest = JSON.stringify({ s: project.symbols, p: project.paths, l: project.labels, settings: project.settings });
    install({ throws: { fillRect: new Error('canvas exploded') } });
    await rejection(project);
    expect(project.terrain.every((v: number, i: number) => v === terrain[i])).toBe(true);
    expect(JSON.stringify({ s: project.symbols, p: project.paths, l: project.labels, settings: project.settings })).toBe(rest);
    install();
    await expect(encoder.encode(project)).resolves.toBe(pngBlob);
    expect(count(drawnCalls(), 'fillRect')).toBeGreaterThan(20);
  });
});
