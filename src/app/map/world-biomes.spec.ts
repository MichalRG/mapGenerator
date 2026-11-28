/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from './world-relief';

type Shares = Readonly<{
  plains: number;
  forest: number;
  desert: number;
  swamp: number;
  snow: number;
}>;
type Preset = 'temperate' | 'arid' | 'lush' | 'cold' | 'swampy' | 'custom';
type Areas = 'none' | 'few' | 'some' | 'many';
interface ClimateOptions {
  climatePreset?: Preset;
  desertAreas?: Areas;
  swampAreas?: Areas;
  coldNorth?: boolean;
  customShares?: Shares;
}
interface ClimateGrid {
  columns: number;
  rows: number;
  terrain: Uint8Array;
  elevation: Uint16Array;
  biome: Uint8Array;
}
interface ClimateApi {
  assignWorldClimateBiomes(
    seed: number,
    grid: ClimateGrid,
    options: ClimateOptions,
  ): void;
}
interface TargetsApi {
  worldClimateCellTargets(
    options: ClimateOptions,
    eligibleCells: number,
  ): Shares;
}
const keys = ['plains', 'forest', 'desert', 'swamp', 'snow'] as const;
const codes = [
  BiomeCode.Grass,
  BiomeCode.Forest,
  BiomeCode.Sand,
  BiomeCode.Swamp,
  BiomeCode.Snow,
];
const presets: Record<Exclude<Preset, 'custom'>, Shares> = {
  temperate: { plains: 55, forest: 31, desert: 7, swamp: 3, snow: 4 },
  arid: { plains: 29, forest: 12, desert: 53, swamp: 5, snow: 1 },
  lush: { plains: 24, forest: 61, desert: 5, swamp: 8, snow: 2 },
  cold: { plains: 26, forest: 19, desert: 6, swamp: 4, snow: 45 },
  swampy: { plains: 32, forest: 28, desert: 7, swamp: 30, snow: 3 },
};

// Assertion-level RED for the approved pure seams, without unresolved TS imports.
function loadModule(
  relative: string,
  exported: string,
): Record<string, unknown> {
  const file = resolve(relative);
  expect(existsSync(file), `GN2 must provide ${exported}`).toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(path: string): Record<string, unknown> {
    const hit = cache.get(path);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(path, module);
    const source = ts.transpileModule(readFileSync(path, 'utf8'), {
      fileName: path,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    runInNewContext(
      source,
      {
        module,
        exports: module.exports,
        Uint8Array,
        Uint16Array,
        Uint32Array,
        Int8Array,
        Int16Array,
        Int32Array,
        Float32Array,
        Float64Array,
        require: (name: string) => {
          if (!name.startsWith('.'))
            throw new Error(`Unexpected nonlocal climate dependency: ${name}`);
          return load(
            resolve(dirname(path), name.endsWith('.ts') ? name : name + '.ts'),
          );
        },
      },
      { filename: path },
    );
    return module.exports;
  }
  const result = load(file);
  expect(typeof result[exported], exported).toBe('function');
  return result;
}
function classifier(): ClimateApi {
  return loadModule(
    'src/app/map/world-biomes.ts',
    'assignWorldClimateBiomes',
  ) as unknown as ClimateApi;
}
function targets(): TargetsApi {
  return loadModule(
    'src/app/map/world-climate-options.ts',
    'worldClimateCellTargets',
  ) as unknown as TargetsApi;
}
function board(ridge = true, ponds = true): ClimateGrid {
  const columns = 192,
    rows = 144;
  const grid: ClimateGrid = {
    columns,
    rows,
    terrain: new Uint8Array(columns * rows).fill(TerrainCode.Sea),
    elevation: new Uint16Array(columns * rows),
    biome: new Uint8Array(columns * rows),
  };
  for (let y = 8; y < 136; y++) {
    for (let x = 8; x < 184; x++) {
      const i = y * columns + x;
      grid.terrain[i] = TerrainCode.Land;
      grid.elevation[i] = 18000 + 32 * x;
      if (ridge && x >= 84 && x < 100 && y >= 20 && y < 124)
        grid.elevation[i] = 46000;
      if (x === 8) grid.biome[i] = BiomeCode.Sand;
      if (ridge && x >= 90 && x < 94 && y >= 48 && y < 96)
        grid.biome[i] = BiomeCode.Rocks;
      if (x >= 96 && x < 104 && y >= 48 && y < 96)
        grid.biome[i] = BiomeCode.Hills;
    }
  }
  if (ponds) {
    for (const [px, py] of [
      [28, 28],
      [64, 80],
      [144, 100],
    ]) {
      for (let y = py - 8; y < py + 16; y++) {
        for (let x = px - 8; x < px + 16; x++) {
          const i = y * columns + x;
          grid.elevation[i] = 12000;
          if (x >= px && x < px + 8 && y >= py && y < py + 8) {
            grid.terrain[i] = TerrainCode.Water;
            grid.biome[i] = BiomeCode.None;
          }
        }
      }
    }
  }
  return grid;
}
function clone(grid: ClimateGrid): ClimateGrid {
  return {
    ...grid,
    terrain: grid.terrain.slice(),
    elevation: grid.elevation.slice(),
    biome: grid.biome.slice(),
  };
}
function eligible(grid: ClimateGrid): Uint8Array {
  return grid.terrain.map((t, i) =>
    Number(t === TerrainCode.Land && grid.biome[i] === BiomeCode.None),
  );
}
function groups(
  grid: ClimateGrid,
  code: number,
  mask: Uint8Array = new Uint8Array(grid.biome.length).fill(1),
): number[][] {
  const seen = new Uint8Array(grid.biome.length);
  const result: number[][] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !mask[start] || grid.biome[start] !== code) continue;
    const cells = [start];
    seen[start] = 1;
    for (let head = 0; head < cells.length; head++) {
      const i = cells[head],
        x = i % grid.columns;
      const neighbours = [i - grid.columns, i + grid.columns];
      if (x > 0) neighbours.push(i - 1);
      if (x + 1 < grid.columns) neighbours.push(i + 1);
      for (const j of neighbours) {
        if (
          j < 0 ||
          j >= seen.length ||
          seen[j] ||
          !mask[j] ||
          grid.biome[j] !== code
        )
          continue;
        seen[j] = 1;
        cells.push(j);
      }
    }
    result.push(cells);
  }
  return result;
}
function counts(grid: ClimateGrid, mask: Uint8Array): number[] {
  return codes.map((code) =>
    grid.biome.reduce((n, b, i) => n + Number(mask[i] === 1 && b === code), 0),
  );
}
function assertValid(input: ClimateGrid, output: ClimateGrid): void {
  expect(output.terrain).toEqual(input.terrain);
  expect(output.elevation).toEqual(input.elevation);
  for (let i = 0; i < input.terrain.length; i++) {
    if (input.terrain[i] !== TerrainCode.Land)
      expect(output.biome[i], `water ${i}`).toBe(BiomeCode.None);
    else if (input.biome[i] !== BiomeCode.None)
      expect(output.biome[i], `protected ${i}`).toBe(input.biome[i]);
    else expect(codes, `eligible ${i}`).toContain(output.biome[i]);
  }
}
function generated(
  api: ClimateApi,
  input: ClimateGrid,
  options: ClimateOptions,
  seed = 42,
): ClimateGrid {
  const output = clone(input);
  api.assignWorldClimateBiomes(seed, output, options);
  assertValid(input, output);
  return output;
}
function mean(indices: number[], value: (i: number) => number): number {
  expect(indices.length).toBeGreaterThan(0);
  return indices.reduce((sum, i) => sum + value(i), 0) / indices.length;
}
function solidLowSnow(grid: ClimateGrid): boolean {
  return groups(grid, BiomeCode.Snow).some((region) =>
    region.some((i) => {
      if (
        (i % grid.columns) + 1 >= grid.columns ||
        i + grid.columns + 1 >= grid.biome.length
      )
        return false;
      return [i, i + 1, i + grid.columns, i + grid.columns + 1].every(
        (j) =>
          grid.biome[j] === BiomeCode.Snow &&
          grid.elevation[j] < WORLD_MOUNTAIN_MIN,
      );
    }),
  );
}

describe('GN2 World climate acceptance', () => {
  it('GN2 apportions normalized shares with exclusions fallback and stable remainder ties', () => {
    const api = targets();
    const custom = { plains: 10, forest: 15, desert: 20, swamp: 5, snow: 0 };
    expect(
      api.worldClimateCellTargets(
        { climatePreset: 'custom', customShares: custom },
        101,
      ),
    ).toEqual({ plains: 20, forest: 30, desert: 41, swamp: 10, snow: 0 });
    expect(
      api.worldClimateCellTargets(
        { climatePreset: 'custom', customShares: custom, desertAreas: 'none' },
        101,
      ),
    ).toEqual({ plains: 34, forest: 50, desert: 0, swamp: 17, snow: 0 });
    for (const customShares of [
      { plains: 0, forest: 0, desert: 0, swamp: 0, snow: 0 },
      { plains: 0, forest: 0, desert: 100, swamp: 0, snow: 0 },
    ]) {
      expect(
        api.worldClimateCellTargets(
          { climatePreset: 'custom', customShares, desertAreas: 'none' },
          101,
        ),
      ).toEqual({ plains: 60, forest: 34, desert: 0, swamp: 3, snow: 4 });
    }
    expect(
      api.worldClimateCellTargets(
        {
          climatePreset: 'custom',
          customShares: { plains: 1, forest: 1, desert: 1, swamp: 1, snow: 1 },
        },
        3,
      ),
    ).toEqual({ plains: 1, forest: 1, desert: 1, swamp: 0, snow: 0 });
    for (const climatePreset of Object.keys(presets) as Exclude<
      Preset,
      'custom'
    >[]) {
      expect(api.worldClimateCellTargets({ climatePreset }, 100)).toEqual(
        presets[climatePreset],
      );
      expect(
        api.worldClimateCellTargets(
          { climatePreset, customShares: custom },
          100,
        ),
      ).toEqual(presets[climatePreset]);
    }
    expect(api.worldClimateCellTargets({}, 0)).toEqual({
      plains: 0,
      forest: 0,
      desert: 0,
      swamp: 0,
      snow: 0,
    });
  });

  it('GN2 meets feasible preset shares and grows counted patches without violating exclusions or fragmented land', () => {
    const api = classifier(),
      input = board(),
      mask = eligible(input);
    const denominator = mask.reduce((n, value) => n + value, 0);
    const output = new Map<Preset, number[]>();
    for (const climatePreset of Object.keys(presets) as Exclude<
      Preset,
      'custom'
    >[]) {
      const options: ClimateOptions = {
        climatePreset,
        desertAreas: 'some',
        swampAreas: 'some',
      };
      const map = generated(api, input, options);
      const measured = counts(map, mask);
      output.set(climatePreset, measured);
      for (let k = 0; k < keys.length; k++) {
        // Denominator excludes input beaches and relief reservations; absolute tolerance is 5 percentage points.
        expect(
          Math.abs(
            measured[k] / denominator - presets[climatePreset][keys[k]] / 100,
          ),
          `${climatePreset} ${keys[k]}`,
        ).toBeLessThanOrEqual(0.05);
      }
      expect(generated(api, input, options).biome).toEqual(map.biome);
      for (const code of [
        BiomeCode.Forest,
        BiomeCode.Sand,
        BiomeCode.Swamp,
        BiomeCode.Snow,
      ]) {
        expect(
          groups(map, code, mask).every((region) => region.length > 1),
          `${climatePreset} speckle ${code}`,
        ).toBe(true);
      }
    }
    expect(output.get('arid')![2]).toBeGreaterThan(output.get('temperate')![2]);
    expect(output.get('lush')![1]).toBeGreaterThan(output.get('temperate')![1]);
    expect(output.get('cold')![4]).toBeGreaterThan(output.get('temperate')![4]);
    expect(output.get('swampy')![3]).toBeGreaterThan(
      output.get('temperate')![3],
    );
    const plains = generated(api, input, {
      climatePreset: 'custom',
      customShares: { plains: 70, forest: 10, desert: 5, swamp: 5, snow: 10 },
    });
    const forest = generated(api, input, {
      climatePreset: 'custom',
      customShares: { plains: 20, forest: 60, desert: 5, swamp: 5, snow: 10 },
    });
    expect(counts(plains, mask)[0]).toBeGreaterThan(counts(forest, mask)[0]);
    const customShares = {
      plains: 40,
      forest: 20,
      desert: 20,
      swamp: 20,
      snow: 0,
    };
    for (const [areas, count] of [
      ['few', 1],
      ['some', 3],
      ['many', 6],
    ] as const) {
      const map = generated(api, input, {
        climatePreset: 'custom',
        customShares,
        desertAreas: areas,
        swampAreas: areas,
      });
      for (const code of [BiomeCode.Sand, BiomeCode.Swamp]) {
        const regions = groups(map, code, mask);
        expect(regions.length, `${areas} ${code}`).toBe(count);
        expect(regions.every((region) => region.length >= 4)).toBe(true);
      }
      for (let k = 0; k < keys.length; k++) {
        expect(
          Math.abs(
            counts(map, mask)[k] / denominator - customShares[keys[k]] / 100,
          ),
        ).toBeLessThanOrEqual(0.05);
      }
    }
    for (const climatePreset of ['arid', 'swampy', 'custom'] as const) {
      for (const disabled of ['desertAreas', 'swampAreas'] as const) {
        const options: ClimateOptions = {
          climatePreset,
          customShares,
          [disabled]: 'none',
        };
        const map = generated(api, input, options),
          measured = counts(map, mask);
        expect(measured[disabled === 'desertAreas' ? 2 : 3]).toBe(0);
        expect(measured[disabled === 'desertAreas' ? 3 : 2]).toBeGreaterThan(0);
      }
    }
    const zero = generated(api, input, {
      climatePreset: 'custom',
      customShares: { plains: 80, forest: 20, desert: 0, swamp: 0, snow: 0 },
      desertAreas: 'many',
      swampAreas: 'many',
    });
    expect(counts(zero, mask).slice(2)).toEqual([0, 0, 0]);
    const fragmented: ClimateGrid = {
      columns: 24,
      rows: 24,
      terrain: new Uint8Array(24 * 24),
      elevation: new Uint16Array(24 * 24).fill(18000),
      biome: new Uint8Array(24 * 24),
    };
    for (const [x, y] of [
      [4, 4],
      [14, 14],
    ]) {
      for (const offset of [0, 1, fragmented.columns, fragmented.columns + 1]) {
        fragmented.terrain[y * fragmented.columns + x + offset] =
          TerrainCode.Land;
      }
    }
    for (const [x, y] of [
      [4, 18],
      [9, 18],
      [14, 5],
      [18, 9],
    ])
      fragmented.terrain[y * fragmented.columns + x] = TerrainCode.Land;
    const limited = generated(api, fragmented, {
      climatePreset: 'custom',
      customShares: { plains: 0, forest: 0, desert: 50, swamp: 50, snow: 0 },
      desertAreas: 'many',
      swampAreas: 'many',
    });
    for (const code of [BiomeCode.Sand, BiomeCode.Swamp]) {
      const regions = groups(limited, code);
      expect(regions.length).toBeLessThan(6);
      expect(regions.every((region) => region.length >= 4)).toBe(true);
    }
  }, 120000);

  it('GN2 snowfields follow height and latitude while deserts swamps and forests follow matched climate ground', () => {
    const api = classifier(),
      input = board();
    const snowOptions: ClimateOptions = {
      climatePreset: 'cold',
      coldNorth: false,
    };
    const cold = generated(api, input, snowOptions);
    expect(solidLowSnow(cold)).toBe(true);
    const snowCells = groups(cold, BiomeCode.Snow).flat();
    const landCells = [...input.terrain.keys()].filter(
      (i) =>
        input.terrain[i] === TerrainCode.Land &&
        input.biome[i] === BiomeCode.None,
    );
    expect(mean(snowCells, (i) => input.elevation[i])).toBeGreaterThan(
      mean(landCells, (i) => input.elevation[i]),
    );
    const north = generated(api, input, { ...snowOptions, coldNorth: true });
    expect(
      mean(groups(north, BiomeCode.Snow).flat(), (i) =>
        Math.floor(i / input.columns),
      ),
    ).toBeLessThan(mean(snowCells, (i) => Math.floor(i / input.columns)));
    expect(counts(north, eligible(input))[4] / landCells.length).toBeCloseTo(
      counts(cold, eligible(input))[4] / landCells.length,
      1,
    );
    expect(
      solidLowSnow(
        generated(api, board(false), {
          climatePreset: 'temperate',
          coldNorth: true,
        }),
      ),
    ).toBe(true);
    const temperate = generated(api, input, {
      climatePreset: 'temperate',
      coldNorth: false,
    });
    expect(
      groups(temperate, BiomeCode.Snow)
        .flat()
        .every((i) => input.elevation[i] >= WORLD_MOUNTAIN_MIN),
    ).toBe(true);
    const flat = generated(api, board(false), {
      climatePreset: 'temperate',
      coldNorth: false,
    });
    expect(groups(flat, BiomeCode.Snow)).toEqual([]);
    const checked = validateGenerationOptions({
      seed: 42,
      generator: 'world',
      style: 'pangaea',
      landAmount: 0.6,
      decorate: false,
      mountains: 'none',
      climatePreset: 'temperate',
      coldNorth: false,
    });
    expect(checked.ok).toBe(true);
    if (!checked.ok) throw new Error(checked.reason);
    const map = generateLandmass(checked.options, { width: 1025, height: 769 });
    expect(
      [...map.biome].some((b) => b === BiomeCode.Snow || b === BiomeCode.Rocks),
    ).toBe(false);
    const relief = buildWorldRelief(42, map.terrain, map.columns, map.rows, {
      mountains: 'none',
      mountainPasses: 'some',
    });
    expect([...relief].every((height) => height < WORLD_MOUNTAIN_MIN)).toBe(
      true,
    );
    const northernOptions = validateGenerationOptions({
      ...checked.options,
      coldNorth: true,
    });
    expect(northernOptions.ok).toBe(true);
    if (!northernOptions.ok) throw new Error(northernOptions.reason);
    const northernMap = generateLandmass(northernOptions.options, {
      width: 1025,
      height: 769,
    });
    expect(northernMap.terrain).toEqual(map.terrain);
    expect(solidLowSnow({ ...northernMap, elevation: relief })).toBe(true);

    function occupancy(
      grid: ClimateGrid,
      code: number,
      x0: number,
      x1: number,
      y0: number,
      y1: number,
    ): number {
      let selected = 0,
        land = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = y * grid.columns + x;
          if (grid.terrain[i] !== TerrainCode.Land) continue;
          land++;
          selected += Number(grid.biome[i] === code);
        }
      expect(land).toBeGreaterThan(0);
      return selected / land;
    }
    function pondDistance(i: number): number {
      const x = i % input.columns,
        y = Math.floor(i / input.columns);
      return Math.min(
        ...[
          [28, 28],
          [64, 80],
          [144, 100],
        ].map(
          ([px, py]) =>
            Math.max(px - x, 0, x - (px + 7)) +
            Math.max(py - y, 0, y - (py + 7)),
        ),
      );
    }
    let shadowAdvantage = 0,
      interiorAdvantage = 0,
      forestDistanceAdvantage = 0,
      swampDistanceAdvantage = 0,
      swampHeightAdvantage = 0;
    for (const seed of [1, 42, 137]) {
      const ridge = board(false, false),
        noRidge = clone(ridge);
      // Equal-height comparison plots; the only difference between paired boards is the intervening ridge.
      ridge.elevation.fill(18000);
      noRidge.elevation.fill(18000);
      for (let y = 20; y < 124; y++)
        for (let x = 92; x < 100; x++)
          ridge.elevation[y * ridge.columns + x] = 46000;
      const desertOptions: ClimateOptions = {
        climatePreset: 'arid',
        coldNorth: false,
      };
      const dry = generated(api, ridge, desertOptions, seed),
        control = generated(api, noRidge, desertOptions, seed);
      const lee = (g: ClimateGrid) =>
        occupancy(g, BiomeCode.Sand, 100, 116, 24, 120) -
        occupancy(g, BiomeCode.Sand, 76, 92, 24, 120);
      shadowAdvantage += lee(dry) - lee(control);
      interiorAdvantage +=
        occupancy(control, BiomeCode.Sand, 52, 140, 40, 104) -
        occupancy(control, BiomeCode.Sand, 12, 28, 24, 120);
      const wet = board(false),
        dryGround = board(false, false);
      // Keep elevation identical, including low collars; remove only inland water for the control.
      dryGround.elevation.set(wet.elevation);
      for (const [preset, code] of [
        ['lush', BiomeCode.Forest],
        ['swampy', BiomeCode.Swamp],
      ] as const) {
        const withWater = generated(api, wet, { climatePreset: preset }, seed);
        const withoutWater = generated(
          api,
          dryGround,
          { climatePreset: preset },
          seed,
        );
        const selected = groups(withWater, code).flat(),
          comparison = groups(withoutWater, code).flat();
        const distanceAdvantage =
          mean(comparison, pondDistance) - mean(selected, pondDistance);
        if (code === BiomeCode.Forest)
          forestDistanceAdvantage += distanceAdvantage;
        else {
          swampDistanceAdvantage += distanceAdvantage;
          const candidates = [...wet.terrain.keys()].filter(
            (i) =>
              wet.terrain[i] === TerrainCode.Land &&
              wet.biome[i] === BiomeCode.None,
          );
          swampHeightAdvantage +=
            mean(candidates, (i) => wet.elevation[i]) -
            mean(selected, (i) => wet.elevation[i]);
        }
      }
    }
    expect(shadowAdvantage).toBeGreaterThan(0);
    expect(interiorAdvantage).toBeGreaterThan(0);
    expect(forestDistanceAdvantage).toBeGreaterThan(0);
    expect(swampDistanceAdvantage).toBeGreaterThan(0);
    expect(swampHeightAdvantage).toBeGreaterThan(0);
  }, 120000);
});
