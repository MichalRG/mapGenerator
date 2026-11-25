/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { BIOME_TYPES, type BiomeCode } from '../map/catalog';
import type { MapTheme } from '../map/themes';

type LoadTiles = (
  theme: MapTheme,
) => Promise<ReadonlyMap<BiomeCode, HTMLCanvasElement>>;
interface TilePixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  pixels: Uint8ClampedArray;
}

function loader(
  build: (theme: MapTheme) => ReadonlyMap<BiomeCode, TilePixels>,
) {
  const entry = resolve('src/app/editor/biome-texture-tiles.ts');
  const generator = resolve('src/app/map/biome-textures.ts');
  expect(
    existsSync(entry),
    'T1 provides the shared lazy tile preparation API',
  ).toBe(true);
  const imported = vi.fn(() => ({ buildBiomeTextureTiles: build }));
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    if (file === generator) return imported();
    const previous = cache.get(file);
    if (previous) return previous.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown =>
      id.startsWith('.')
        ? load(resolve(dirname(file), id.endsWith('.ts') ? id : `${id}.ts`))
        : createRequire(file)(id);
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    });
    new Function('require', 'module', 'exports', output.outputText)(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  const fn = load(entry)['loadBiomeTextureTiles'];
  expect(typeof fn).toBe('function');
  return { load: fn as LoadTiles, imported };
}

function sourcePixels(theme: MapTheme): ReadonlyMap<BiomeCode, TilePixels> {
  return new Map(
    BIOME_TYPES.map(({ code }) => {
      const width = 3,
        height = 5;
      const data = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < data.length; i += 4)
        data.set([code + 20, theme === 'coloured' ? 77 : 99, i, 255], i);
      return [code as BiomeCode, { width, height, data, pixels: data }];
    }),
  );
}

describe('T1 lazy preparation and theme cache', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ImageData',
      class {
        readonly width: number;
        readonly height: number;
        readonly data: Uint8ClampedArray;
        readonly colorSpace = 'srgb';
        constructor(
          dataOrWidth: Uint8ClampedArray | number,
          widthOrHeight: number,
          height?: number,
        ) {
          this.width =
            typeof dataOrWidth === 'number' ? dataOrWidth : widthOrHeight;
          this.height =
            typeof dataOrWidth === 'number'
              ? widthOrHeight
              : (height ?? dataOrWidth.length / (4 * widthOrHeight));
          this.data =
            typeof dataOrWidth === 'number'
              ? new Uint8ClampedArray(this.width * this.height * 4)
              : dataOrWidth;
        }
      },
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('T1 concurrent requests share exact generated tile sources and theme revisits reuse preparation', async () => {
    const written = new Map<
      HTMLCanvasElement,
      { width: number; height: number; data: number[] }
    >();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        const canvas = this;
        return {
          createImageData: (width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          }),
          putImageData: (image: ImageData) =>
            written.set(canvas, {
              width: canvas.width,
              height: canvas.height,
              data: Array.from(image.data),
            }),
        } as unknown as CanvasRenderingContext2D;
      },
    );
    const build = vi.fn(sourcePixels);
    const api = loader(build);
    expect(api.imported).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
    const [a, b] = await Promise.all([
      api.load('coloured'),
      api.load('coloured'),
    ]);
    expect(a).toBe(b);
    expect(build).toHaveBeenCalledTimes(1);
    const paper = await api.load('parchment');
    expect(paper).not.toBe(a);
    expect(build).toHaveBeenCalledTimes(2);
    const again = await api.load('coloured');
    expect(again).toBe(a);
    expect(build).toHaveBeenCalledTimes(2);
    for (const [theme, tiles] of [
      ['coloured', a],
      ['parchment', paper],
    ] as const) {
      for (const [code, expected] of sourcePixels(theme)) {
        const canvas = tiles.get(code);
        expect(canvas).toBeInstanceOf(HTMLCanvasElement);
        expect(written.get(canvas!)).toEqual({
          width: expected.width,
          height: expected.height,
          data: Array.from(expected.data),
        });
        expect(again.get(code)).toBe(a.get(code));
      }
    }
  });

  it('T1 shared preparation rejects generation or unavailable pixel contexts without retrying as success', async () => {
    const failure = new Error('test procedural generation failed');
    const build = vi.fn(() => {
      throw failure;
    });
    const first = loader(build);
    const attempts = await Promise.allSettled([
      first.load('coloured'),
      first.load('coloured'),
    ]);
    expect(attempts.map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(build).toHaveBeenCalledTimes(1);
    await expect(first.load('coloured')).rejects.toThrow();
    expect(build).toHaveBeenCalledTimes(1);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await expect(loader(sourcePixels).load('monochrome')).rejects.toThrow();
  });
});
