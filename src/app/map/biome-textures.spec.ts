/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { BIOME_TYPES, BiomeCode, TerrainCode } from './catalog';
import { cellColor } from './raster-renderer';
import { MAP_THEMES, type MapTheme } from './themes';

interface TextureTile {
  readonly width: number;
  readonly height: number;
  readonly data?: Uint8ClampedArray;
  readonly pixels?: Uint8ClampedArray;
}
type BuildTiles = (theme: MapTheme) => ReadonlyMap<BiomeCode, TextureTile>;

// Each generator() call evaluates fresh module instances; only the transpiled text is shared.
const transpiled = new Map<string, string>();

function transpile(file: string): string {
  let text = transpiled.get(file);
  if (text === undefined) {
    text = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    transpiled.set(file, text);
  }
  return text;
}

function firstMismatch(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  if (a.length !== b.length) return Math.min(a.length, b.length);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return i;
  return -1;
}

// As in symbol-placement.spec.ts, missing planned modules fail an assertion, not test collection.
function generator(): BuildTiles {
  const filename = resolve('src/app/map/biome-textures.ts');
  expect(
    existsSync(filename),
    'T1 provides buildBiomeTextureTiles without requiring a DOM',
  ).toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const previous = cache.get(file);
    if (previous) return previous.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown =>
      id.startsWith('.')
        ? load(resolve(dirname(file), id.endsWith('.ts') ? id : `${id}.ts`))
        : createRequire(file)(id);
    new Function('require', 'module', 'exports', transpile(file))(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  const build = load(filename)['buildBiomeTextureTiles'];
  expect(typeof build).toBe('function');
  return build as BuildTiles;
}

function pixels(tile: TextureTile): Uint8ClampedArray {
  const data = tile.data ?? tile.pixels;
  expect(
    data,
    'a procedural tile exposes its opaque RGBA pixel buffer',
  ).toBeDefined();
  return data!;
}

function means(tile: TextureTile): number[] {
  const data = pixels(tile),
    result = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    for (let channel = 0; channel < result.length; channel++)
      result[channel] += data[i + channel];
  }
  return result.map((n) => n / (tile.width * tile.height));
}

describe('T1 procedural biome tile pixels', () => {
  it('T1 eight non-flat distinct treatments use biome palettes None land and neutral Monochrome pixels', () => {
    const build = generator();
    for (const theme of MAP_THEMES) {
      const tiles = build(theme);
      const signatures = new Set<string>();
      for (const { code } of BIOME_TYPES) {
        const tile = tiles.get(code as BiomeCode);
        expect(tile, `${theme}: biome ${code}`).toBeDefined();
        const data = pixels(tile!);
        expect(Number.isInteger(tile!.width) && tile!.width > 1).toBe(true);
        expect(Number.isInteger(tile!.height) && tile!.height > 1).toBe(true);
        expect(data.length).toBe(tile!.width * tile!.height * 4);
        const colours = new Set<string>();
        for (let i = 0; i < data.length; i += 4) {
          expect(data[i + 3], `${theme}, ${code}: opaque base`).toBe(255);
          colours.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
          if (theme === 'monochrome') {
            expect(data[i]).toBe(data[i + 1]);
            expect(data[i + 1]).toBe(data[i + 2]);
          }
        }
        expect(
          colours.size,
          `${theme}: biome ${code} is not a flat swatch`,
        ).toBeGreaterThan(1);
        const motif: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          const next = (i + 4) % data.length;
          motif.push(
            Math.sign(
              data[i] +
                data[i + 1] +
                data[i + 2] -
                data[next] -
                data[next + 1] -
                data[next + 2],
            ),
          );
        }
        signatures.add(`${tile!.width},${tile!.height}:${motif.join(',')}`);
        const base = cellColor(TerrainCode.Land, code, theme);
        const average = means(tile!);
        // Broad family bounds allow artistic variation, not unrelated biome colours.
        for (let channel = 0; channel < base.length; channel++) {
          expect(
            Math.abs(average[channel] - base[channel]),
            `${theme}, ${code}: palette family`,
          ).toBeLessThan(48);
        }
        if (code === BiomeCode.None && theme === 'coloured') {
          const swatch = BIOME_TYPES.find(
            (entry) => entry.code === BiomeCode.None,
          )!.color;
          const wrongBase = [1, 3, 5].map((start) =>
            parseInt(swatch.slice(start, start + 2), 16),
          );
          const distance = (rgb: readonly number[]) =>
            rgb.reduce(
              (sum, n, channel) => sum + (n - average[channel]) ** 2,
              0,
            );
          expect(
            distance(base),
            'None uses Land, not the unused None catalogue swatch',
          ).toBeLessThan(distance(wrongBase));
        }
        if (code === BiomeCode.Snow && theme === 'coloured') {
          expect(
            Array.from({ length: data.length / 4 }, (_, i) => i * 4).some(
              (i) => data[i + 2] > data[i] && data[i] < base[0],
            ),
          ).toBe(true);
        }
      }
      expect(
        signatures.size,
        `${theme}: treatments differ in motif, not only their flat base colours`,
      ).toBe(BIOME_TYPES.length);
    }
  });

  it('T1 independent seeded preparations repeat exactly without introducing a wrap-edge discontinuity', () => {
    for (const theme of MAP_THEMES) {
      const first = generator()(theme),
        second = generator()(theme);
      for (const { code } of BIOME_TYPES) {
        const a = first.get(code as BiomeCode)!,
          b = second.get(code as BiomeCode)!;
        const data = pixels(a);
        expect([a.width, a.height]).toEqual([b.width, b.height]);
        expect(
          firstMismatch(data, pixels(b)),
          `${theme}, ${code}: first differing byte`,
        ).toBe(-1);
        const difference = (x1: number, y1: number, x2: number, y2: number) => {
          let sum = 0;
          for (let c = 0; c < 3; c++)
            sum += Math.abs(
              data[(y1 * a.width + x1) * 4 + c] -
                data[(y2 * a.width + x2) * 4 + c],
            );
          return sum / 3;
        };
        for (const horizontal of [true, false]) {
          const length = horizontal ? a.width : a.height;
          const cross = horizontal ? a.height : a.width;
          const edgeDifferences = Array.from({ length }, (_, k) => {
            let sum = 0;
            for (let t = 0; t < cross; t++)
              sum += horizontal
                ? difference(k, t, (k + 1) % length, t)
                : difference(t, k, t, (k + 1) % length);
            return sum / cross;
          });
          const internal = Math.max(...edgeDifferences.slice(0, -1));
          expect(
            edgeDifferences.at(-1)!,
            `${theme}, ${code}: wrap is not an exceptional hard edge`,
          ).toBeLessThanOrEqual(internal * 1.5 + 1);
        }
      }
    }
  });
});
