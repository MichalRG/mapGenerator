/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import {
  buildBiomeTextureTiles,
  type BiomeTextureTile,
} from './biome-textures';
import { BiomeCode } from './catalog';
import { MAX_TEXTURE_DIMENSION } from './textures';

type Randomise = (source: BiomeTextureTile, seed: number) => BiomeTextureTile;

function randomiser(): Randomise {
  const entry = resolve('src/app/map/biome-texture-randomisation.ts');
  expect(existsSync(entry), 'the planned pure randomisation API exists').toBe(
    true,
  );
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
  const fn = load(entry)['buildRandomisedBiomeTile'];
  expect(typeof fn).toBe('function');
  return fn as Randomise;
}

function asymmetric(width: number, height: number): BiomeTextureTile {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const alpha = x < width / 2 && y < height / 2 ? 0 : 160;
      data.set(
        alpha ? [43, 121, 67, alpha] : [255, 0, 255, 0],
        (y * width + x) * 4,
      );
    }
  return { width, height, data };
}

describe('T3 pure deterministic randomisation', () => {
  it('T3 randomisation breaks short periods deterministically with bounded seamless alpha-preserving sources', () => {
    const randomise = randomiser();
    const structured = buildBiomeTextureTiles('coloured').get(BiomeCode.Sand)!;
    for (const source of [
      structured,
      asymmetric(31, 17),
      asymmetric(MAX_TEXTURE_DIMENSION, MAX_TEXTURE_DIMENSION),
    ]) {
      const original = source.data.slice();
      const tile = randomise(source, 1729);
      const again = randomise(source, 1729);
      expect(tile.data.length).toBe(again.data.length);
      expect(
        tile.data.every((byte, index) => byte === again.data[index]),
        'repeated preparation produces identical bytes',
      ).toBe(true);
      expect(source.data.length).toBe(original.length);
      expect(
        source.data.every((byte, index) => byte === original[index]),
        'preparation leaves every source byte unchanged',
      ).toBe(true);
      expect(tile.width).toBeGreaterThan(0);
      expect(tile.height).toBeGreaterThan(0);
      expect(tile.width).toBeLessThanOrEqual(source.width * 2);
      expect(tile.height).toBeLessThanOrEqual(source.height * 2);
      expect(tile.data.length).toBe(tile.width * tile.height * 4);
      expect(tile.width).toBeGreaterThan(source.width);
      expect(tile.height).toBeGreaterThan(source.height);
      const sample = (x: number, y: number) => {
        const col = Math.floor(((x % tile.width) + tile.width) % tile.width);
        const row = Math.floor(((y % tile.height) + tile.height) % tile.height);
        return tile.data
          .slice((row * tile.width + col) * 4, (row * tile.width + col) * 4 + 4)
          .join(',');
      };
      let varies = false;
      for (
        let y = 0;
        y < tile.height - source.height;
        y += tile.height / 13
      )
        for (
          let x = 0;
          x < tile.width - source.width;
          x += tile.width / 17
        )
          varies ||=
            sample(x, y) !== sample(x + source.width, y + source.height);
      expect(varies, 'the native short repeat is broken').toBe(true);
      let transparent = false,
        visible = false,
        contaminated = false;
      for (let i = 0; i < tile.data.length; i += 4) {
        transparent ||= tile.data[i + 3] === 0;
        visible ||= tile.data[i + 3] > 0;
        if (source !== structured && tile.data[i + 3] > 8)
          contaminated ||=
            Math.abs(tile.data[i] - 43) > 2 ||
            Math.abs(tile.data[i + 1] - 121) > 2 ||
            Math.abs(tile.data[i + 2] - 67) > 2;
      }
      expect(visible).toBe(true);
      if (source !== structured) {
        expect(transparent).toBe(true);
        expect(
          contaminated,
          'transparent RGB must not bleed into visible PNG samples',
        ).toBe(false);
      }
      for (const horizontal of [true, false]) {
        const length = horizontal ? tile.width : tile.height;
        const cross = horizontal ? tile.height : tile.width;
        const edges = Array.from({ length }, (_, k) => {
          let total = 0;
          for (let t = 0; t < cross; t++)
            for (let c = 0; c < 4; c++) {
              const a =
                (horizontal ? t * tile.width + k : k * tile.width + t) * 4;
              const b =
                (horizontal
                  ? t * tile.width + ((k + 1) % length)
                  : ((k + 1) % length) * tile.width + t) * 4;
              const value = (i: number) =>
                c === 3
                  ? tile.data[i + 3]
                  : (tile.data[i + c] * tile.data[i + 3]) / 255;
              total += Math.abs(value(a) - value(b));
            }
          return total / (cross * 4);
        });
        expect(edges.at(-1)!).toBeLessThanOrEqual(
          Math.max(...edges.slice(0, -1)) * 1.5 + 1,
        );
      }
    }
  });
});
