import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { setProjectBorderFrame } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import { setProjectTheme, type MapTheme } from '../map/themes';
import type { MapTexture, ProjectTextures, TextureDrawable } from '../map/textures';
import { PngEncoder } from './png-export';
import type { TextureSource } from './texture-images';

/**
 * A2 T6 (AC20, AC21, AC29): Export PNG with imported textures. In Parchment and Monochrome it waits
 * for every texture of the project to decode, builds one repeating pattern per texture and draws them
 * through the shared pure code; Coloured and projects without textures neither decode nor wait and make
 * the base calls. A missing or failed texture rejects with the area's message and finishes nothing.
 * The canvas context is a recording Proxy; decoding is a fake TextureSource.
 */

type CallRecord = [string, ...unknown[]];

const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
const WIDTH = 400;
const HEIGHT = 300;

const LAND: MapTexture = { name: 'Grass', data: 'data:image/png;base64,AAAA' };
const SEA: MapTexture = { name: 'Waves', data: 'data:image/png;base64,BBBB' };
const drawableOf = (name: string): TextureDrawable => ({ image: { name } as unknown as CanvasImageSource, width: 16, height: 16 });

/** An island on a 400 x 300 map, so that both the land and the sea area exist. */
function islandProject(theme: MapTheme, textures?: ProjectTextures, frame = false): MapProject {
  const project = createMapProject({ width: WIDTH, height: HEIGHT });
  for (let row = 20; row < 50; row++) {
    for (let col = 30; col < 70; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = BiomeCode.Grass;
    }
  }
  setProjectTheme(project, theme);
  if (frame) setProjectBorderFrame(project, true);
  if (textures) (project as unknown as { textures?: ProjectTextures }).textures = textures;
  return project;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('PngEncoder with imported textures', () => {
  let encoder: PngEncoder;
  let log: CallRecord[];
  let toBlobCalls: number;
  let patterns: Array<Record<string, unknown>>;
  let patternResult: 'pattern' | 'null';

  type EncodeWithTextures = (project: MapProject, icons?: unknown, textures?: TextureSource) => Promise<Blob>;
  const encode = (project: MapProject, textures?: TextureSource): Promise<Blob> =>
    (encoder.encode as unknown as EncodeWithTextures).call(encoder, project, undefined, textures);

  /** A source whose load() resolves from a table keyed by texture name; 'fail' rejects. */
  function source(table: Record<string, TextureDrawable | 'fail'>): TextureSource & { load: ReturnType<typeof vi.fn> } {
    const load = vi.fn((texture: MapTexture): Promise<TextureDrawable> => {
      const entry = Object.prototype.hasOwnProperty.call(table, texture.name) ? table[texture.name] : undefined;
      if (!entry || entry === 'fail') return Promise.reject(new Error('cannot decode'));
      return Promise.resolve(entry);
    });
    return { load } as unknown as TextureSource & { load: ReturnType<typeof vi.fn> };
  }

  const both = (): TextureSource & { load: ReturnType<typeof vi.fn> } =>
    source({ Grass: drawableOf('grass'), Waves: drawableOf('waves') });

  beforeEach(() => {
    log = [];
    patterns = [];
    patternResult = 'pattern';
    toBlobCalls = 0;
    encoder = TestBed.inject(PngEncoder);
    const context = new Proxy({} as Record<PropertyKey, unknown>, {
      get: (_target, key) => {
        if (key === 'createImageData') {
          return (w: number, h: number) => {
            log.push(['createImageData', w, h]);
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        if (key === 'createPattern') {
          return (image: unknown, repetition: unknown) => {
            log.push(['createPattern', image, repetition]);
            if (patternResult === 'null') return null;
            const pattern = { pattern: patterns.length };
            patterns.push(pattern);
            return pattern;
          };
        }
        return (...args: unknown[]) => {
          log.push([String(key), ...args]);
        };
      },
      set: (_target, key, value) => {
        log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => context) as unknown as HTMLCanvasElement['getContext'],
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      toBlobCalls++;
      log.push(['toBlob']);
      callback(pngBlob);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function rejection(project: MapProject, textures?: TextureSource): Promise<Error> {
    try {
      await encode(project, textures);
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      return e as Error;
    }
    throw new Error('expected the promise to reject');
  }

  const fillsWith = (pattern: unknown): number => log.filter((c: CallRecord) => c[0] === 'set:fillStyle' && c[1] === pattern).length;

  it('loads each texture for the theme, builds a repeating pattern of its image and fills the map with it', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      log.length = 0;
      patterns.length = 0;
      const textures = both();
      const blob = await encode(islandProject(theme, { land: LAND, sea: SEA }), textures);
      expect(blob).toBe(pngBlob);
      expect(textures.load.mock.calls.map((c: unknown[]) => [(c[0] as MapTexture).name, c[1]]), theme).toEqual([
        ['Grass', theme],
        ['Waves', theme],
      ]);
      const made = log.filter((c: CallRecord) => c[0] === 'createPattern');
      expect(made.length, theme).toBe(2);
      expect(made.map((c: CallRecord) => c[2]), theme).toEqual(['repeat', 'repeat']);
      expect(made.map((c: CallRecord) => (c[1] as { name: string }).name).sort(), theme).toEqual(['grass', 'waves']);
      // Each pattern is used as a fill style over the map rectangle, from the map origin.
      for (const pattern of patterns) {
        const at = log.findIndex((c: CallRecord) => c[0] === 'set:fillStyle' && c[1] === pattern);
        expect(at, theme).toBeGreaterThan(-1);
        expect(log.slice(at + 1).find((c: CallRecord) => c[0] === 'fillRect'), theme).toEqual(['fillRect', 0, 0, WIDTH, HEIGHT]);
      }
    }
  });

  it('loads only the textures that the project has', async () => {
    const landOnly = both();
    await encode(islandProject('parchment', { land: LAND }), landOnly);
    expect(landOnly.load.mock.calls.map((c: unknown[]) => (c[0] as MapTexture).name)).toEqual(['Grass']);
    expect(log.filter((c: CallRecord) => c[0] === 'createPattern').length).toBe(1);

    log.length = 0;
    const seaOnly = both();
    await encode(islandProject('monochrome', { sea: SEA }), seaOnly);
    expect(seaOnly.load.mock.calls.map((c: unknown[]) => (c[0] as MapTexture).name)).toEqual(['Waves']);
    expect(log.filter((c: CallRecord) => c[0] === 'createPattern').length).toBe(1);
  });

  it('waits for every texture before it draws or finishes', async () => {
    const land = deferred<TextureDrawable>();
    const sea = deferred<TextureDrawable>();
    const load = vi.fn((texture: MapTexture) => (texture.name === 'Grass' ? land.promise : sea.promise));
    const pending = encode(islandProject('parchment', { land: LAND, sea: SEA }), { load } as unknown as TextureSource);

    await flush();
    expect(toBlobCalls).toBe(0);
    expect(log.some((c: CallRecord) => c[0] === 'createPattern' || c[0] === 'putImageData')).toBe(false);

    land.resolve(drawableOf('grass'));
    await flush();
    expect(toBlobCalls).toBe(0);
    expect(log.some((c: CallRecord) => c[0] === 'createPattern' || c[0] === 'putImageData')).toBe(false);

    sea.resolve(drawableOf('waves'));
    await expect(pending).resolves.toBe(pngBlob);
    expect(toBlobCalls).toBe(1);
    expect(log.filter((c: CallRecord) => c[0] === 'createPattern').length).toBe(2);
  });

  it('draws the land texture on the margin paper of the border frame too, with the same pattern', async () => {
    await encode(islandProject('parchment', { land: LAND }, true), both());
    expect(log.filter((c: CallRecord) => c[0] === 'createPattern').length).toBe(1);
    // Once for the land of the coastline and once for the margin paper.
    expect(fillsWith(patterns[0])).toBe(2);
  });

  it('never loads or draws a texture in Coloured, and makes exactly the calls of a project without textures', async () => {
    await encode(islandProject('coloured'), undefined);
    const base = log.slice();
    log.length = 0;
    patterns.length = 0;
    const textures = both();
    await encode(islandProject('coloured', { land: LAND, sea: SEA }), textures);
    expect(textures.load).not.toHaveBeenCalled();
    expect(log).toEqual(base);
    expect(log.some((c: CallRecord) => c[0] === 'createPattern')).toBe(false);

    // Coloured needs no source at all, and a texture that would fail never matters.
    log.length = 0;
    await expect(encode(islandProject('coloured', { land: LAND }), source({ Grass: 'fail' }))).resolves.toBe(pngBlob);
  });

  it('does not load anything and makes the base calls in a paper theme without textures', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      log.length = 0;
      await encode(islandProject(theme), undefined);
      const base = log.slice();
      log.length = 0;
      const textures = both();
      await encode(islandProject(theme), textures);
      expect(textures.load, theme).not.toHaveBeenCalled();
      expect(log, theme).toEqual(base);
      expect(base.some((c: CallRecord) => c[0] === 'createPattern'), theme).toBe(false);
    }
  });

  it('rejects with the land message when the land texture cannot be decoded, even if the sea texture can', async () => {
    const error = await rejection(islandProject('parchment', { land: LAND, sea: SEA }), source({ Grass: 'fail', Waves: drawableOf('waves') }));
    expect(error.message).toBe('the land texture could not be drawn');
    expect(toBlobCalls).toBe(0);
  });

  it('rejects with the sea message when only the sea texture cannot be decoded', async () => {
    const error = await rejection(islandProject('monochrome', { land: LAND, sea: SEA }), source({ Grass: drawableOf('grass'), Waves: 'fail' }));
    expect(error.message).toBe('the sea texture could not be drawn');
    expect(toBlobCalls).toBe(0);
  });

  it('names the land texture first when both fail', async () => {
    const error = await rejection(islandProject('parchment', { land: LAND, sea: SEA }), source({ Grass: 'fail', Waves: 'fail' }));
    expect(error.message).toBe('the land texture could not be drawn');
  });

  it('rejects when there is no texture source for a paper theme that has textures', async () => {
    const error = await rejection(islandProject('parchment', { sea: SEA }), undefined);
    expect(error.message).toBe('the sea texture could not be drawn');
    expect(toBlobCalls).toBe(0);
  });

  it('rejects with the area message when the context cannot make a pattern', async () => {
    patternResult = 'null';
    const error = await rejection(islandProject('parchment', { land: LAND }), both());
    expect(error.message).toBe('the land texture could not be drawn');
    expect(toBlobCalls).toBe(0);
  });
});
