import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { drawCoastline, type CoastlineContext } from '../map/coastline-render';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import { drawPaths, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { renderMapImage } from '../map/raster-renderer';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { PngEncoder } from './png-export';

type Call = [string, ...unknown[]];

interface FakeImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface RecordingContext {
  /** Every call and every property write, in order. Writes are logged as 'set:<prop>'. */
  log: Call[];
  /** Every member name read from the context. */
  gets: string[];
  images: FakeImage[];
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
  const images: FakeImage[] = [];
  const target: Record<string, unknown> = {};
  let alpha = 1;
  const alphas: number[] = [];
  const context = new Proxy(target, {
    get(_target, key): unknown {
      const name = String(key);
      gets.push(name);
      if (name === 'globalAlpha') return alpha;
      if (name === 'createLinearGradient') return (...axis: number[]) => {
        const stops: [number, string][] = [];
        const gradient = { axis, stops };
        Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
        log.push([name, ...axis]);
        return gradient;
      };
      if (options.real && name === 'createImageData') {
        return (w: number, h: number): FakeImage => {
          log.push(['createImageData', w, h]);
          const image = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          images.push(image);
          return image;
        };
      }
      if (options.real && name === 'putImageData') {
        return (...args: unknown[]): void => {
          log.push(['putImageData', ...args]);
        };
      }
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        if (name === 'save') alphas.push(alpha);
        if (name === 'restore') alpha = alphas.pop() ?? alpha;
        if (options.throws && Object.prototype.hasOwnProperty.call(options.throws, name)) throw options.throws[name];
      };
    },
    set(_target, key, value): boolean {
      if (key === 'globalAlpha') alpha = Number(value);
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, gets, images, context: context as unknown as Record<string, unknown> };
}

const names = (log: Call[]): string[] => log.map((c: Call): string => c[0]);
const count = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;

/** A 16 x 12-cell map (64 x 48 units): a forested island with a lake, Land on the frame and Sea/Water edges. */
function coastalProject(): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 2; row <= 8; row++) {
    for (let col = 2; col <= 9; col++) put(col, row, TerrainCode.Land, col < 6 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(5, 5, TerrainCode.Water, BiomeCode.None);
  put(6, 5, TerrainCode.Water, BiomeCode.None);
  put(0, 9, TerrainCode.Land, BiomeCode.Grass);
  put(0, 10, TerrainCode.Land, BiomeCode.Grass);
  for (let row = 3; row <= 4; row++) for (let col = 11; col <= 13; col++) put(col, row, TerrainCode.Water, BiomeCode.None);
  return project;
}

function uniform(terrain: number): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  project.terrain.fill(terrain);
  return project;
}

function seaAndWater(): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      if ((col + row) % 2 === 0) project.terrain[row * project.columns + col] = TerrainCode.Water;
    }
  }
  return project;
}

const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 30, y: 25 }, { x: 55, y: 20 }] },
  { kind: 'road', width: 3, points: [{ x: 5, y: 40 }, { x: 60, y: 35 }] },
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'mountain', x: 20, y: 20, scale: 1 },
  { kind: 'castle', x: 40, y: 30, scale: 1 },
];
const LABELS: PlacedLabel[] = [
  {
    text: 'Northmere',
    x: 32,
    y: 24,
    size: 12,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  },
];

function withContent(project: MapProject): MapProject {
  project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
  project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
  project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
  return project;
}

/** What a draw function logs on a fresh recording context, even when it throws part-way. */
function logOf(draw: (context: Record<string, unknown>) => void, throws?: Record<string, unknown>): Call[] {
  const fake = recording({ throws });
  try {
    draw(fake.context);
  } catch {
    // The partial log is what the caller wants.
  }
  return fake.log;
}

const coastLog = (project: MapProject, throws?: Record<string, unknown>): Call[] =>
  logOf((c: Record<string, unknown>) => drawCoastline(c as unknown as CoastlineContext, buildCoastline(project)), throws);
const pathLog = (project: MapProject): Call[] => logOf((c: Record<string, unknown>) =>
  Reflect.apply(drawPaths, undefined, [c as unknown as PathContext, project.paths, undefined, project]));
const symbolLog = (symbols: PlacedSymbol[]): Call[] =>
  logOf((c: Record<string, unknown>) => drawSymbols(c as unknown as SymbolContext, symbols));
const labelLog = (labels: PlacedLabel[]): Call[] =>
  logOf((c: Record<string, unknown>) => drawLabels(c as unknown as LabelContext, labels));

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

describe('PngEncoder coastline step', () => {
  let encoder: PngEncoder;
  let fake: RecordingContext;
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
  const DRAWING_FAILED = 'the coastline could not be drawn';

  function install(options: RecordingOptions = {}): void {
    fake = recording({ real: true, ...options });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => fake.context) as unknown as HTMLCanvasElement['getContext'],
    );
  }

  /** The calls between putImageData and toBlob. */
  function drawn(): Call[] {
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

  // ---- order and content -------------------------------------------------------------------------

  it('draws the coastline right after putImageData and before toBlob', async () => {
    await encoder.encode(coastalProject());
    const all = names(fake.log).filter((n: string) => !n.startsWith('set:'));
    expect(all[0]).toBe('createImageData');
    expect(all[1]).toBe('putImageData');
    expect(all[2]).toBe('save');
    expect(all[all.length - 1]).toBe('toBlob');
    expect(all[all.length - 2]).toBe('restore');
    expect(count(fake.log, 'save')).toBe(count(fake.log, 'restore'));
  });

  it('draws exactly what drawCoastline draws for buildCoastline of the project', async () => {
    const project = coastalProject();
    await encoder.encode(project);
    const expected = coastLog(project);
    expect(expected.length).toBeGreaterThan(20);
    expect(drawn()).toEqual(expected);
  });

  it('draws the coastline, then the paths, symbols and labels, each log unchanged', async () => {
    const project = withContent(coastalProject());
    await encoder.encode(project);
    const expected = [...coastLog(project), ...pathLog(project), ...symbolLog(project.symbols), ...labelLog(project.labels)];
    expect(drawn()).toEqual(expected);
  });

  it('draws the coastline before the first path call when paths are present', async () => {
    const project = coastalProject();
    project.paths.push(...PATHS);
    await encoder.encode(project);
    expect(drawn()).toEqual([...coastLog(project), ...pathLog(project)]);
  });

  it('draws only the symbols after the coastline when there are no paths', async () => {
    const project = coastalProject();
    project.symbols.push(...SYMBOLS);
    await encoder.encode(project);
    expect(drawn()).toEqual([...coastLog(project), ...symbolLog(SYMBOLS)]);
  });

  it('draws the paths, symbols and labels unchanged on a map without a coastline', async () => {
    const project = withContent(uniform(TerrainCode.Land));
    await encoder.encode(project);
    expect(drawn()).toEqual([...pathLog(project), ...symbolLog(project.symbols), ...labelLog(project.labels)]);
  });

  it('resolves with the blob that toBlob produces', async () => {
    const blob = await encoder.encode(coastalProject());
    expect(blob).toBe(pngBlob);
    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(toBlob.mock.calls[0][1]).toBe('image/png');
  });

  // ---- maps without a boundary ---------------------------------------------------------------------

  it('touches no context member besides createImageData and putImageData for an all-Sea map', async () => {
    await encoder.encode(createMapProject({ width: 64, height: 48 }));
    expect(names(fake.log)).toEqual(['createImageData', 'putImageData', 'toBlob']);
    expect(fake.gets).toEqual(['createImageData', 'putImageData']);
  });

  it('touches no context member besides createImageData and putImageData for an all-Land map', async () => {
    await encoder.encode(uniform(TerrainCode.Land));
    expect(names(fake.log)).toEqual(['createImageData', 'putImageData', 'toBlob']);
    expect(fake.gets).toEqual(['createImageData', 'putImageData']);
  });

  it('touches no context member besides createImageData and putImageData for an all-Water map', async () => {
    await encoder.encode(uniform(TerrainCode.Water));
    expect(names(fake.log)).toEqual(['createImageData', 'putImageData', 'toBlob']);
    expect(fake.gets).toEqual(['createImageData', 'putImageData']);
  });

  it('touches no context member besides createImageData and putImageData for a map of Sea and Water only', async () => {
    await encoder.encode(seaAndWater());
    expect(names(fake.log)).toEqual(['createImageData', 'putImageData', 'toBlob']);
    expect(fake.gets).toEqual(['createImageData', 'putImageData']);
  });

  // ---- raster untouched ------------------------------------------------------------------------------

  it('passes putImageData the same bytes that renderMapImage renders', async () => {
    const project = coastalProject();
    await encoder.encode(project);
    expect(fake.images).toHaveLength(1);
    const image = fake.images[0];
    const expected: FakeImage = { data: new Uint8ClampedArray(64 * 48 * 4), width: 64, height: 48 };
    renderMapImage(project, expected);
    expect(sameBytes(image.data, expected.data)).toBe(true);
    const put = fake.log.find((c: Call) => c[0] === 'putImageData');
    expect(put?.[1]).toBe(image);
    expect(put?.[2]).toBe(0);
    expect(put?.[3]).toBe(0);
  });

  // ---- failures -----------------------------------------------------------------------------------------

  it('rejects with the coastline could not be drawn message when a coastline call throws an Error', async () => {
    install({ throws: { fill: new Error('canvas exploded') } });
    const error = await rejection(withContent(coastalProject()));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the coastline could not be drawn message when a coastline call throws a non-Error', async () => {
    install({ throws: { clip: 'not an error object' } });
    const error = await rejection(withContent(coastalProject()));
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('draws no path, symbol or label after a failed coastline call', async () => {
    const project = withContent(coastalProject());
    install({ throws: { stroke: new Error('stroke failed') } });
    await rejection(project);
    expect(drawn()).toEqual(coastLog(project, { stroke: new Error('stroke failed') }));
    expect(count(drawn(), 'fillText')).toBe(0);
    expect(count(drawn(), 'strokeText')).toBe(0);
  });

  it('does not use the paths, symbols or labels message for a coastline failure', async () => {
    install({ throws: { fill: new Error('canvas exploded') } });
    const error = await rejection(withContent(coastalProject()));
    expect(error.message).not.toBe('the paths could not be drawn');
    expect(error.message).not.toBe('the symbols could not be drawn');
    expect(error.message).not.toBe('the labels could not be drawn');
  });

  it('leaves the project unchanged after a coastline failure and encodes again with a working context', async () => {
    const project = withContent(coastalProject());
    const terrain = project.terrain.slice();
    const biome = project.biome.slice();
    const symbols = JSON.stringify(project.symbols);
    const paths = JSON.stringify(project.paths);
    const labels = JSON.stringify(project.labels);
    install({ throws: { fill: new Error('canvas exploded') } });
    await rejection(project);
    expect(sameBytes(project.terrain, terrain)).toBe(true);
    expect(sameBytes(project.biome, biome)).toBe(true);
    expect(JSON.stringify(project.symbols)).toBe(symbols);
    expect(JSON.stringify(project.paths)).toBe(paths);
    expect(JSON.stringify(project.labels)).toBe(labels);
    install();
    const blob = await encoder.encode(project);
    expect(blob).toBe(pngBlob);
    expect(drawn()).toEqual([...coastLog(project), ...pathLog(project), ...symbolLog(project.symbols), ...labelLog(project.labels)]);
  });

  // ---- scale and purity ----------------------------------------------------------------------------------

  it('draws the coastline at 1 px per map unit with no transform of its own', async () => {
    const project = coastalProject();
    await encoder.encode(project);
    const calls = drawn();
    for (const key of ['translate', 'scale', 'rotate', 'transform', 'setTransform', 'resetTransform']) {
      expect(count(calls, key), key).toBe(0);
    }
    const geometry = buildCoastline(project);
    const first = geometry.contours[0].points;
    expect(calls.find((c: Call) => c[0] === 'moveTo' && c[1] === first[0] && c[2] === first[1])).toBeDefined();
  });

  it('leaves the terrain, biome, symbols, paths and labels of the project unchanged', async () => {
    const project = withContent(coastalProject());
    const terrain = project.terrain.slice();
    const biome = project.biome.slice();
    const symbols = JSON.stringify(project.symbols);
    const paths = JSON.stringify(project.paths);
    const labels = JSON.stringify(project.labels);
    await encoder.encode(project);
    expect(sameBytes(project.terrain, terrain)).toBe(true);
    expect(sameBytes(project.biome, biome)).toBe(true);
    expect(JSON.stringify(project.symbols)).toBe(symbols);
    expect(JSON.stringify(project.paths)).toBe(paths);
    expect(JSON.stringify(project.labels)).toBe(labels);
  });
});
