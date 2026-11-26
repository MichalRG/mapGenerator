/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import * as catalog from './catalog';
import * as mapProject from './map-project';
import type { SymbolKind } from './symbols';

interface DecorationPolicy {
  selectLandDecorationKind(
    biome: number,
    chance: number,
    variant: number,
  ): SymbolKind | null;
  hasOpenSeaClearance(
    terrain: Uint8Array,
    columns: number,
    rows: number,
    col: number,
    row: number,
  ): boolean;
}

// Keep the absent planned module from preventing unrelated behavioral RED tests from compiling.
function policy(): DecorationPolicy {
  const filename = resolve('src/app/map/landmass-decoration-policy.ts');
  expect(
    existsSync(filename),
    'G1 planned public decoration policy is available',
  ).toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown => {
      if (id === './catalog') return catalog;
      if (id === './map-project') return mapProject;
      if (id.startsWith('.'))
        return load(
          resolve(dirname(file), id.endsWith('.ts') ? id : id + '.ts'),
        );
      return createRequire(file)(id);
    };
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: file,
    });
    new Function('require', 'module', 'exports', output.outputText)(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  const exports = load(filename);
  expect(typeof exports['selectLandDecorationKind']).toBe('function');
  expect(typeof exports['hasOpenSeaClearance']).toBe('function');
  return exports as unknown as DecorationPolicy;
}

const { BiomeCode, TerrainCode } = catalog;
const below = (value: number): number => value - Number.EPSILON;

describe('G1 weighted decoration policy', () => {
  it('G1 Snow and Hills select their primary variant below 70 percent and mountain thereafter', () => {
    const { selectLandDecorationKind: select } = policy();
    for (const [biome, primary] of [
      [BiomeCode.Snow, 'snowy-peak'],
      [BiomeCode.Hills, 'hill'],
    ] as const) {
      for (const variant of [0, below(0.7)])
        expect(select(biome, 0, variant)).toBe(primary);
      for (const variant of [0.7, below(1)])
        expect(select(biome, 0, variant)).toBe('mountain');
    }
  });

  it('G1 Rocks selects mountain trio and range at the 55 and 90 percent boundaries', () => {
    const { selectLandDecorationKind: select } = policy();
    for (const [variant, kind] of [
      [0, 'mountain'],
      [below(0.55), 'mountain'],
      [0.55, 'mountain-trio'],
      [below(0.9), 'mountain-trio'],
      [0.9, 'mountain-range'],
      [below(1), 'mountain-range'],
    ] as const)
      expect(select(BiomeCode.Rocks, 0, variant)).toBe(kind);
  });

  it('G1 Forest selects all five variants at the 30 60 77.5 and 95 percent boundaries', () => {
    const { selectLandDecorationKind: select } = policy();
    for (const [variant, kind] of [
      [0, 'conifer'],
      [below(0.3), 'conifer'],
      [0.3, 'deciduous'],
      [below(0.6), 'deciduous'],
      [0.6, 'conifer-group'],
      [below(0.775), 'conifer-group'],
      [0.775, 'deciduous-group'],
      [below(0.95), 'deciduous-group'],
      [0.95, 'dead-tree'],
      [below(1), 'dead-tree'],
    ] as const)
      expect(select(BiomeCode.Forest, 0, variant)).toBe(kind);
  });

  it('G1 Swamp accepts only dead trees below five percent and other Land biomes stay undecorated', () => {
    const { selectLandDecorationKind: select } = policy();
    for (const variant of [0, 0.5, below(1)]) {
      for (const chance of [0, below(0.05)])
        expect(select(BiomeCode.Swamp, chance, variant)).toBe('dead-tree');
      for (const chance of [0.05, 0.5, below(1)])
        expect(select(BiomeCode.Swamp, chance, variant)).toBeNull();
      for (const biome of [BiomeCode.None, BiomeCode.Grass]) {
        expect(select(biome, 0, variant)).toBeNull();
      }
      expect(select(BiomeCode.Sand, below(0.05), variant)).toBe('desert-bush');
      expect(select(BiomeCode.Sand, 0.05, variant)).toBeNull();
    }
  });

  it('G1 preserves the 75 percent mountain-biome and 60 percent Forest acceptance gates', () => {
    const { selectLandDecorationKind: select } = policy();
    for (const biome of [
      BiomeCode.Snow,
      BiomeCode.Rocks,
      BiomeCode.Hills,
      BiomeCode.Forest,
    ]) {
      const cutoff = biome === BiomeCode.Forest ? 0.6 : 0.75;
      for (const variant of [0, 0.5, below(1)]) {
        expect(select(biome, below(cutoff), variant)).not.toBeNull();
        expect(select(biome, cutoff, variant)).toBeNull();
        expect(select(biome, below(1), variant)).toBeNull();
      }
    }
  });

  it('G1 open Sea clearance uses Euclidean cell-centre distance includes 48 and rejects Water', () => {
    const { hasOpenSeaClearance: clear } = policy();
    const radius = 48 / mapProject.CELL_SIZE;
    const columns = radius * 2 + 3;
    const rows = columns;
    const col = radius + 1;
    const row = col;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
    const index = row * columns + col;
    expect(clear(terrain, columns, rows, col, row)).toBe(true);
    for (const [dx, dy] of [
      [0, radius - 1],
      [radius, 0],
      [radius + 1, 0],
      [8, 8],
      [9, 8],
      [-8, -8],
    ]) {
      const land = (row + dy) * columns + col + dx;
      terrain[land] = TerrainCode.Land;
      const expected = Math.hypot(dx, dy) * mapProject.CELL_SIZE >= 48;
      expect(
        clear(terrain, columns, rows, col, row),
        `offset ${dx},${dy}`,
      ).toBe(expected);
      terrain[land] = TerrainCode.Sea;
    }
    terrain[index] = TerrainCode.Water;
    expect(clear(terrain, columns, rows, col, row)).toBe(false);
    terrain[index] = TerrainCode.Land;
    expect(clear(terrain, columns, rows, col, row)).toBe(false);
    terrain[index] = TerrainCode.Sea;
    terrain[columns - 1] = TerrainCode.Land;
    expect(clear(terrain, columns, rows, 0, 1)).toBe(true);
    expect(clear(terrain, columns, rows, columns - 1, 1)).toBe(false);
    const blocked = new Uint8Array(columns * rows).fill(TerrainCode.Land);
    blocked[index] = TerrainCode.Sea;
    expect(clear(blocked, columns, rows, col, row)).toBe(false);
  });
});
