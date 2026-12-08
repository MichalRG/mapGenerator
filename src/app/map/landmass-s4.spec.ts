/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import { DECORATION_MIN_SPACING, MAX_DECORATIONS, generateLandmass } from './landmass';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import * as policy from './landmass-decoration-policy';

function loadPolicy(): {
  qualifiesForOasis(grid: MapProject, column: number, row: number, sample: number, totalSquares: number): boolean;
} {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown => id.startsWith('.')
      ? load(resolve(dirname(file), id + '.ts'))
      : createRequire(file)(id);
    new Function('require', 'module', 'exports', ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText)(require, module, module.exports);
    return module.exports;
  };
  const exports = load(resolve('src/app/map/landmass-decoration-policy.ts'));
  expect(exports['qualifiesForOasis'], 'public oasis eligibility predicate').toBeTypeOf('function');
  return exports as ReturnType<typeof loadPolicy>;
}

const hash = (value: Uint8Array | string): string => createHash('sha256').update(value).digest('hex');
const options = { seed: 42, style: 'pangaea', landAmount: 0.7, decorate: true } as const;
const sandKinds = ['desert-bush', 'oasis'];

describe('S4 Sand decorations', () => {
  it('S4 Sand bushes use the five percent boundary without changing other biome gates', () => {
    for (const variant of [0, 0.5, 1 - Number.EPSILON]) {
      for (const sample of [0, 0.05 - Number.EPSILON])
        expect(policy.selectLandDecorationKind(BiomeCode.Sand, sample, variant)).toBe('desert-bush');
      for (const sample of [0.05, 0.5, 1 - Number.EPSILON])
        expect(policy.selectLandDecorationKind(BiomeCode.Sand, sample, variant)).toBeNull();
      expect(policy.selectLandDecorationKind(BiomeCode.Grass, 0, variant)).toBeNull();
      expect(policy.selectLandDecorationKind(BiomeCode.None, 0, variant)).toBeNull();
    }
  });

  it('S4 oasis rarity counts all candidate squares and requires the complete centred Sand footprint', () => {
    const positive = generateLandmass({ ...options, seed: 273 }, { width: 1025, height: 769 });
    expect(positive.symbols.some((symbol) => ['oasis'].includes(symbol.kind)), 'uncrowded large Sand fixture produces an oasis').toBe(true);
    const { qualifiesForOasis: qualifies } = loadPolicy();
    const grid = createMapProject({ width: CELL_SIZE * 35, height: CELL_SIZE * 35 });
    const reset = () => {
      grid.terrain.fill(TerrainCode.Land);
      grid.biome.fill(BiomeCode.Sand);
    };
    reset();
    for (const total of [1, 100, 101, 10000]) {
      const threshold = Math.min(0.005, 0.5 / total);
      expect(qualifies(grid, 17, 17, 0, total)).toBe(true);
      expect(qualifies(grid, 17, 17, threshold - Number.EPSILON, total)).toBe(true);
      expect(qualifies(grid, 17, 17, threshold, total)).toBe(false);
    }
    for (const [column, row] of [[7, 17], [17, 7], [28, 17], [17, 28]])
      expect(qualifies(grid, column, row, 0, 1)).toBe(false);
    for (const [column, row] of [[8, 8], [26, 26]])
      expect(qualifies(grid, column, row, 0, 1)).toBe(true);
    for (let dy = -8; dy <= 8; dy++) {
      for (let dx = -8; dx <= 8; dx++) {
        const index = (17 + dy) * grid.columns + 17 + dx;
        for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
          grid.terrain[index] = terrain;
          expect(qualifies(grid, 17, 17, 0, 1), `terrain at ${dx},${dy}`).toBe(false);
        }
        grid.terrain[index] = TerrainCode.Land;
        grid.biome[index] = BiomeCode.Grass;
        expect(qualifies(grid, 17, 17, 0, 1), `biome at ${dx},${dy}`).toBe(false);
        grid.biome[index] = BiomeCode.Sand;
      }
    }
    for (const strip of [false, true]) {
      reset();
      grid.biome.fill(BiomeCode.Grass);
      for (let y = 0; y < grid.rows; y++)
        if (strip || y === 17) grid.biome[y * grid.columns + 17] = BiomeCode.Sand;
      expect(qualifies(grid, 17, 17, 0, 1)).toBe(false);
    }
    const partial = createMapProject({ width: CELL_SIZE * 17 - 1, height: CELL_SIZE * 17 });
    partial.terrain.fill(TerrainCode.Land);
    partial.biome.fill(BiomeCode.Sand);
    expect(qualifies(partial, 8, 8, 0, 1)).toBe(false);
  });

  it('S4 real generation preserves pinned legacy records and rasters before adding deterministic spaced Sand art', () => {
    const fixtures = [
      // One legacy decoration overhangs an inland lake at this size.
      { width: 1025, height: 769, count: 184,
        terrain: 'bb6e694315062c0064b3c20d5ee6b51207c580ed66198fc89866205af7c0b0aa',
        biome: 'f257411129cebe244742b4bf6ae905e94c9d91513509bc458c9d270a8164ad00',
        symbols: '9880e0e9ce97ff37104596b7c7b3980ab0356c6efba84e71dd9254cb59918853' },
      { width: 4096, height: 4096, count: MAX_DECORATIONS,
        terrain: '611463f490f4d16297fa694ec35e72937e456bf21280d4ea76039b278f592122',
        biome: '462a8f470a61e9efd4a4f6d25435f31e0529281f470db3e29d2d36eba8206dba',
        symbols: 'ffbd26f68fca0a11d00d3a2f4929085531e5a63158e70cf2efe239264f258424' },
    ];
    let bushes = 0;
    for (const fixture of fixtures) {
      const generated = generateLandmass(options, fixture);
      const legacy = generated.symbols.filter((symbol) => !sandKinds.includes(symbol.kind));
      expect(legacy).toHaveLength(fixture.count);
      expect(hash(JSON.stringify(legacy))).toBe(fixture.symbols);
      expect(generated.symbols.slice(0, legacy.length)).toEqual(legacy);
      expect(hash(generated.terrain)).toBe(fixture.terrain);
      expect(hash(generated.biome)).toBe(fixture.biome);
      expect(generateLandmass(options, fixture)).toEqual(generated);
      const off = generateLandmass({ ...options, decorate: false }, fixture);
      expect(off.symbols).toEqual([]);
      expect(off.terrain).toEqual(generated.terrain);
      expect(off.biome).toEqual(generated.biome);
      expect(generated.symbols.length).toBeLessThanOrEqual(MAX_DECORATIONS);
      expect(generated.symbols.filter((symbol) => ['oasis'].includes(symbol.kind)).length).toBeLessThanOrEqual(2);
      for (const [index, symbol] of generated.symbols.entries()) {
        if (!sandKinds.includes(symbol.kind)) continue;
        const col = Math.floor(symbol.x / CELL_SIZE);
        const row = Math.floor(symbol.y / CELL_SIZE);
        expect(generated.terrain[row * generated.columns + col]).toBe(TerrainCode.Land);
        expect(generated.biome[row * generated.columns + col]).toBe(BiomeCode.Sand);
        if (['desert-bush'].includes(symbol.kind)) bushes++;
        if (['oasis'].includes(symbol.kind)) {
          expect((col - 8) * CELL_SIZE).toBeGreaterThanOrEqual(0);
          expect((row - 8) * CELL_SIZE).toBeGreaterThanOrEqual(0);
          expect((col + 9) * CELL_SIZE).toBeLessThanOrEqual(fixture.width);
          expect((row + 9) * CELL_SIZE).toBeLessThanOrEqual(fixture.height);
          for (let y = row - 8; y <= row + 8; y++)
            for (let x = col - 8; x <= col + 8; x++) {
              expect(generated.terrain[y * generated.columns + x]).toBe(TerrainCode.Land);
              expect(generated.biome[y * generated.columns + x]).toBe(BiomeCode.Sand);
            }
        }
        for (const other of generated.symbols.slice(0, index))
          expect((symbol.x - other.x) ** 2 + (symbol.y - other.y) ** 2).toBeGreaterThanOrEqual(DECORATION_MIN_SPACING ** 2);
      }
    }
    expect(bushes, 'positive Sand fixture produces desert bushes').toBeGreaterThan(0);
  }, 120000);
});
