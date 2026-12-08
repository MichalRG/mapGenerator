/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import type { PlacedPath } from './paths';
import type { assignWorldClimateBiomes } from './world-biomes';

const base = { seed: 42, style: 'continents', landAmount: 0.4, decorate: true };
const size = { width: 513, height: 385 };
// Captured at e4da811934fb9b3d1cb5c4cdea42ff6a31ea9e67 before production changes.
const pins = {
  classic: {
    terrain: '82933d026f4169e228946b49063ae1f51e99051c5251dfeefa5d553ef10e578d',
    biome: '356cf1b933ba53b083e018ece583e237a85428053c62ea567e6cc851682daca9',
    symbols: '7138db0d62733747f5647951883aeb86823605bb1969d27fbdaa1ea6f459865c',
  },
  world: {
    terrain: '04c77b22a6234138398dd9cccb481c1bcde563f0c8e693c75f3692e565e530d4',
    biome: '954ef5414692f842f718937dba266e2685e49fcb74e495e57cc72e9a91930ed5',
    symbols: '565a609dcfc4d74f9fc16286457e4d73cd8bf33559745b37569aa81d1a5a75a8',
  },
};
function accepted(input: unknown) {
  const checked = validateGenerationOptions(input);
  expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
  if (!checked.ok) throw new Error(checked.reason);
  return checked.options;
}
function pathsOf(value: object): PlacedPath[] {
  return (value as { paths?: PlacedPath[] }).paths ?? [];
}
function hash(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}
function loadReservedGeneration(
  capture: (biome: Uint8Array) => void,
): typeof generateLandmass {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const require = (id: string): unknown =>
      id.startsWith('.')
        ? load(resolve(dirname(file), id.endsWith('.ts') ? id : id + '.ts'))
        : createRequire(file)(id);
    new Function(
      'require',
      'module',
      'exports',
      ts.transpileModule(readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      }).outputText,
    )(require, module, module.exports);
    if (file === resolve('src/app/map/world-biomes.ts')) {
      const assign = module.exports[
        'assignWorldClimateBiomes'
      ] as typeof assignWorldClimateBiomes;
      module.exports['assignWorldClimateBiomes'] = (
        ...args: Parameters<typeof assignWorldClimateBiomes>
      ) => {
        capture(args[1].biome.slice());
        return assign(...args);
      };
    }
    return module.exports;
  }
  const exports = load(resolve('src/app/map/landmass.ts'));
  expect(exports['generateLandmass']).toBeTypeOf('function');
  return exports['generateLandmass'] as typeof generateLandmass;
}
function riverCells(
  paths: PlacedPath[],
  columns: number,
  rows: number,
): Set<number> {
  const result = new Set<number>();
  for (const path of paths) {
    for (let i = 1; i < path.points.length; i++) {
      const a = path.points[i - 1],
        b = path.points[i];
      const steps = Math.max(
        1,
        Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_SIZE / 8)),
      );
      for (let s = 0; s <= steps; s++) {
        const c = Math.min(
          columns - 1,
          Math.floor((a.x + ((b.x - a.x) * s) / steps) / CELL_SIZE),
        );
        const r = Math.min(
          rows - 1,
          Math.floor((a.y + ((b.y - a.y) * s) / steps) / CELL_SIZE),
        );
        result.add(r * columns + c);
      }
    }
  }
  return result;
}

describe('GN3 generated World effects and compatibility', () => {
  it('GN3 World rivers are seeded decoration independent riparian wet and preserve Classic None and protected biomes', () => {
    for (const options of [base, { ...base, generator: 'classic' }]) {
      const classic = generateLandmass(accepted(options), size);
      expect(pathsOf(classic)).toEqual([]);
      expect(hash(classic.terrain)).toBe(pins.classic.terrain);
      expect(hash(classic.biome)).toBe(pins.classic.biome);
      expect(hash(JSON.stringify(classic.symbols))).toBe(pins.classic.symbols);
    }
    const world = accepted({ ...base, generator: 'world', settlements: 'none' });
    const generated = generateLandmass(world, size);
    expect(pathsOf(generated).length).toBeGreaterThan(0);
    const none = generateLandmass(
      accepted({ ...base, generator: 'world', rivers: 'none', settlements: 'none' }),
      size,
    );
    expect(pathsOf(none)).toEqual([]);
    expect(hash(none.terrain)).toBe(pins.world.terrain);
    const repeatNone = generateLandmass(
      accepted({ ...base, generator: 'world', rivers: 'none', settlements: 'none' }),
      size,
    );
    expect(hash(none.biome)).toBe(hash(repeatNone.biome));
    expect(hash(JSON.stringify(none.symbols))).toBe(
      hash(JSON.stringify(repeatNone.symbols)),
    );
    expect(generateLandmass(world, size)).toEqual(generated);
    for (const options of [
      { ...base, generator: 'world', decorate: false, settlements: 'none' },
      { ...base, generator: 'world', mountainStyle: 'blended', settlements: 'none' },
    ]) {
      const alternative = generateLandmass(accepted(options), size);
      expect(pathsOf(alternative)).toEqual(pathsOf(generated));
      expect(alternative.terrain).toEqual(generated.terrain);
      expect(alternative.biome).toEqual(generated.biome);
    }
    const hills = generateLandmass(
      accepted({
        ...base,
        generator: 'world',
        mountains: 'none',
        settlements: 'none',
      }),
      { width: 1025, height: 769 },
    );
    expect(pathsOf(hills).length).toBeGreaterThan(0);
    let wetNeighbours = 0,
      greenerWith = 0,
      greenerWithout = 0,
      desertWith = 0,
      desertWithout = 0;
    let sandDecorations = 0;
    let reserved: Uint8Array = new Uint8Array();
    const generateWithReserved = loadReservedGeneration((biome) => {
      reserved = biome;
    });
    for (const seed of [1, 7, 42, 137, 20261116]) {
      const options = accepted({
        ...base,
        seed,
        generator: 'world',
        rivers: 'many',
        settlements: 'none',
      });
      const without = generateWithReserved(
        accepted({ ...base, seed, generator: 'world', rivers: 'none', settlements: 'none' }),
        {
          width: 1025,
          height: 769,
        },
      );
      const protectedBiomes = reserved.slice();
      const withRivers = generateWithReserved(options, {
        width: 1025,
        height: 769,
      });
      expect(pathsOf(withRivers).length).toBeGreaterThan(0);
      expect(withRivers.terrain).toEqual(without.terrain);
      const cells = riverCells(
        pathsOf(withRivers),
        withRivers.columns,
        withRivers.rows,
      );
      const adjacent = new Set<number>();
      for (const cell of cells) {
        const c = cell % withRivers.columns;
        const neighbours = [
          ...(c > 0 ? [cell - 1] : []),
          ...(c + 1 < withRivers.columns ? [cell + 1] : []),
          ...(cell >= withRivers.columns ? [cell - withRivers.columns] : []),
          ...(cell + withRivers.columns < withRivers.terrain.length
            ? [cell + withRivers.columns]
            : []),
        ];
        for (const i of neighbours)
          if (!cells.has(i) && withRivers.terrain[i] === TerrainCode.Land)
            adjacent.add(i);
      }
      expect(adjacent.size).toBeGreaterThan(0);
      for (const i of adjacent) {
        wetNeighbours++;
        const green = (b: number) =>
          b === BiomeCode.Forest || b === BiomeCode.Swamp;
        greenerWith += Number(green(withRivers.biome[i]));
        greenerWithout += Number(green(without.biome[i]));
        desertWith += Number(withRivers.biome[i] === BiomeCode.Sand);
        desertWithout += Number(without.biome[i] === BiomeCode.Sand);
      }
      for (let i = 0; i < without.terrain.length; i++) {
        if (
          without.terrain[i] !== TerrainCode.Land ||
          protectedBiomes[i] !== BiomeCode.None
        )
          expect(withRivers.biome[i]).toBe(without.biome[i]);
      }
      for (const symbol of withRivers.symbols) {
        const cell =
          Math.floor(symbol.y / CELL_SIZE) * withRivers.columns +
          Math.floor(symbol.x / CELL_SIZE);
        expect(cells.has(cell), `decoration ${symbol.kind} on river cell`).toBe(
          false,
        );
        if (withRivers.biome[cell] === BiomeCode.Sand) sandDecorations++;
      }
      const excluded = generateLandmass(
        accepted({
          ...base,
          seed,
          generator: 'world',
          rivers: 'many',
          climatePreset: 'custom',
          settlements: 'none',
          customShares: {
            plains: 100,
            forest: 0,
            desert: 0,
            swamp: 0,
            snow: 0,
          },
          desertAreas: 'none',
          swampAreas: 'none',
        }),
        size,
      );
      expect(excluded.biome.includes(BiomeCode.Forest)).toBe(false);
      expect(excluded.biome.includes(BiomeCode.Swamp)).toBe(false);
    }
    expect(wetNeighbours).toBeGreaterThan(0);
    expect(greenerWith).toBeGreaterThan(greenerWithout);
    expect(desertWith).toBeLessThan(desertWithout);
    expect(
      sandDecorations,
      'exercise deferred Sand decorations, not only trees',
    ).toBeGreaterThan(0);
  }, 120000);
});
