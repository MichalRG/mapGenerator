import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions, type GenerationOptions } from './generation-options';
import { generateCliffs, CLIFF_COUNT_RANGES, MIN_GENERATED_CLIFF_LENGTH, MAX_GENERATED_CLIFF_LENGTH } from './generated-cliffs';
import { SEA_CREATURE_KINDS } from './generated-sea-creatures';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { DEFAULT_CLIFF_WIDTH, MAX_PATHS, type PlacedPath } from './paths';
import { isInsideMap } from './symbols';
import type { Point } from './coordinates';

/**
 * Generator extras (spec-mapgen-generator-extras): generated cliffs, Wilds, flat trees and sea
 * creatures, each from its own PRNG stream, so absent keys and every other output stay unchanged.
 */

const SIZE = { width: 1024, height: 768 };
const WORLD: GenerationOptions = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world' };
const CLASSIC: GenerationOptions = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true };

const cache = new Map<string, GeneratedLandmass>();
function gen(options: GenerationOptions, size = SIZE): GeneratedLandmass {
  const key = JSON.stringify([options, size]);
  let result = cache.get(key);
  if (!result) {
    result = generateLandmass(options, size);
    cache.set(key, result);
  }
  return result;
}

const isCreature = (kind: string): boolean => (SEA_CREATURE_KINDS as readonly string[]).includes(kind);

function polylineLength(points: readonly Point[]): number {
  let length = 0;
  for (let k = 1; k < points.length; k++) length += Math.hypot(points[k].x - points[k - 1].x, points[k].y - points[k - 1].y);
  return length;
}

/** Every point along the polyline, every half cell. */
function samples(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1];
    const b = points[k];
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_SIZE / 2)));
    for (let s = 0; s <= steps; s++) out.push({ x: a.x + ((b.x - a.x) * s) / steps, y: a.y + ((b.y - a.y) * s) / steps });
  }
  return out;
}

function cellOf(p: Point, columns: number): [number, number] {
  return [Math.floor(p.x / CELL_SIZE), Math.floor(p.y / CELL_SIZE)];
}

/** Lower ground: Sea, Water, or Land that is not Hills, Rocks or Snow. */
function isLower(result: GeneratedLandmass, col: number, row: number): boolean {
  if (col < 0 || row < 0 || col >= result.columns || row >= result.rows) return false;
  const i = row * result.columns + col;
  if (result.terrain[i] !== TerrainCode.Land) return true;
  const b = result.biome[i];
  return b !== BiomeCode.Hills && b !== BiomeCode.Rocks && b !== BiomeCode.Snow;
}

/** The cells on the drop side minus the cells on the other side that are lower ground, 2 cells out. */
function dropSideScore(result: GeneratedLandmass, cliff: PlacedPath, lower = isLower): number {
  const sign = cliff.cliffSide === 'left' ? -1 : 1;
  let score = 0;
  for (let k = 1; k < cliff.points.length; k++) {
    const a = cliff.points[k - 1];
    const b = cliff.points[k];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // With y down, (-dy, dx) is on the right of the drawing direction.
    const nx = (-(b.y - a.y) / len) * sign;
    const ny = ((b.x - a.x) / len) * sign;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const d = 2.5 * CELL_SIZE;
    const drop = cellOf({ x: mid.x + nx * d, y: mid.y + ny * d }, result.columns);
    const top = cellOf({ x: mid.x - nx * d, y: mid.y - ny * d }, result.columns);
    score += (lower(result, drop[0], drop[1]) ? 1 : 0) - (lower(result, top[0], top[1]) ? 1 : 0);
  }
  return score;
}

function riverCells(result: GeneratedLandmass): Set<number> {
  const cells = new Set<number>();
  for (const path of result.paths ?? []) {
    for (const p of samples(path.points)) {
      const [c, r] = cellOf(p, result.columns);
      cells.add(r * result.columns + c);
    }
  }
  return cells;
}

function expectSameExceptExtras(a: GeneratedLandmass, b: GeneratedLandmass, symbolsToo = true): void {
  expect(a.terrain).toEqual(b.terrain);
  expect(a.biome).toEqual(b.biome);
  expect(a.paths).toEqual(b.paths);
  expect(a.labels).toEqual(b.labels);
  expect(a.settlementCount).toEqual(b.settlementCount);
  expect(a.roadLinks).toEqual(b.roadLinks);
  if (symbolsToo) expect(a.symbols).toEqual(b.symbols);
}

describe('generator extras', () => {
  describe('legacy options', () => {
    it('gives the same output when the extras are absent or at their absent values', () => {
      for (const base of [WORLD, CLASSIC]) {
        const plain = generateLandmass(base, SIZE);
        const absent = generateLandmass({ ...base, cliffs: 'none', wilds: 'none', treeStyle: 'classic', seaCreatures: false }, SIZE);
        expect(absent).toEqual(plain);
        expect(Object.hasOwn(plain, 'cliffs')).toBe(false);
        expect(Object.hasOwn(plain, 'wilds')).toBe(false);
      }
    });

    it('drops absent values in validation, so provenance and presets record only real extras', () => {
      const checked = validateGenerationOptions({ ...CLASSIC, cliffs: 'none', wilds: 'none', treeStyle: 'classic', seaCreatures: false });
      expect(checked).toEqual({ ok: true, options: CLASSIC });
      const extras = validateGenerationOptions({ ...WORLD, cliffs: 'many', wilds: 'heavy', treeStyle: 'flat', seaCreatures: true });
      expect(extras.ok && extras.options).toEqual(expect.objectContaining({ cliffs: 'many', wilds: 'heavy', treeStyle: 'flat', seaCreatures: true }));
    });
  });

  describe('bad options', () => {
    it.each([
      ['cliffs', 'lots', 'cliffs must be none, few, some or many'],
      ['wilds', 'some', 'wilds must be none, light or heavy'],
      ['treeStyle', 'round', 'treeStyle must be classic, flat or 3d'],
      ['seaCreatures', 'yes', 'seaCreatures must be true or false'],
    ])('rejects %s: %s with a reason', (key, value, reason) => {
      expect(validateGenerationOptions({ ...CLASSIC, [key]: value })).toEqual({ ok: false, reason });
      expect(() => generateLandmass({ ...CLASSIC, [key]: value } as unknown as GenerationOptions, SIZE)).toThrowError(RangeError);
    });
  });

  describe('cliffs', () => {
    it.each([
      ['world', WORLD],
      ['classic', CLASSIC],
    ])('places 5 to 8 cliff paths for some on a normal %s map, with the drop facing lower ground', (_, base) => {
      const result = gen({ ...base, cliffs: 'some' });
      const cliffs = result.cliffs ?? [];
      expect(cliffs.length).toBeGreaterThanOrEqual(5);
      expect(cliffs.length).toBeLessThanOrEqual(8);
      let total = 0;
      for (const cliff of cliffs) {
        expect(Object.keys(cliff).sort()).toEqual(cliff.cliffSide ? ['cliffSide', 'kind', 'points', 'width'] : ['kind', 'points', 'width']);
        expect(cliff.kind).toBe('cliff');
        expect(cliff.width).toBe(DEFAULT_CLIFF_WIDTH);
        expect(cliff.points.length).toBeGreaterThanOrEqual(3);
        const length = polylineLength(cliff.points);
        expect(length).toBeGreaterThanOrEqual(MIN_GENERATED_CLIFF_LENGTH);
        expect(length).toBeLessThanOrEqual(MAX_GENERATED_CLIFF_LENGTH);
        for (const p of cliff.points) expect(isInsideMap(SIZE, p)).toBe(true);
        const score = dropSideScore(result, cliff);
        expect(score).toBeGreaterThanOrEqual(0);
        total += score;
      }
      expect(total).toBeGreaterThan(0);
    });

    it.each(['few', 'many'] as const)('scales the count for %s', (amount) => {
      const [lo, hi] = CLIFF_COUNT_RANGES[amount];
      const count = gen({ ...CLASSIC, cliffs: amount }).cliffs?.length ?? 0;
      expect(count).toBeGreaterThanOrEqual(lo);
      expect(count).toBeLessThanOrEqual(hi);
    });

    it('keeps cliffs 2 or more cells clear of rivers and roads, and 3 cells from settlements', () => {
      const result = gen({ ...WORLD, cliffs: 'many', rivers: 'many', settlements: 'many' });
      expect(result.cliffs?.length).toBeGreaterThan(0);
      expect(result.paths?.some((p) => p.kind === 'river')).toBe(true);
      const blocked = riverCells(result);
      const sites = result.symbols.slice(0, result.settlementCount ?? 0);
      expect(sites.length).toBeGreaterThan(0);
      for (const cliff of result.cliffs ?? []) {
        for (const p of samples(cliff.points)) {
          const [c, r] = cellOf(p, result.columns);
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) expect(blocked.has((r + dy) * result.columns + c + dx)).toBe(false);
          }
          for (const site of sites) {
            const [sc, sr] = cellOf(site, result.columns);
            expect(Math.max(Math.abs(sc - c), Math.abs(sr - r))).toBeGreaterThanOrEqual(3);
          }
        }
      }
    });

    it('places no cliffs and raises no error without candidates', () => {
      expect(generateLandmass({ ...CLASSIC, cliffs: 'many' }, { width: 8, height: 8 }).cliffs).toBeUndefined();
      const columns = 40;
      const rows = 30;
      const sea = {
        width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows,
        terrain: new Uint8Array(columns * rows).fill(TerrainCode.Sea),
        biome: new Uint8Array(columns * rows), elevation: new Uint16Array(columns * rows),
      };
      expect(generateCliffs(1, sea, 'many', {}, 100)).toEqual([]);
    });

    it('adds no cliffs when rivers and roads leave no path capacity', () => {
      const grid = cliffGrid();
      expect(generateCliffs(5, grid, 'many', {}, 100).length).toBeGreaterThan(0);
      expect(generateCliffs(5, grid, 'many', {}, 0)).toEqual([]);
      expect(generateCliffs(5, grid, 'many', {}, 1).length).toBe(1);
    });

    it('puts the drop on the sea side of a coastal cliff', () => {
      const grid = cliffGrid();
      const cliffs = generateCliffs(5, grid, 'some', {}, 100);
      expect(cliffs.length).toBeGreaterThan(0);
      const landmass = { ...grid, symbols: [] } as GeneratedLandmass;
      const sea = (r: GeneratedLandmass, col: number, row: number): boolean => r.terrain[row * r.columns + col] === TerrainCode.Sea;
      for (const cliff of cliffs) {
        expect(dropSideScore(landmass, cliff, sea)).toBeGreaterThan(0);
        const flipped = { ...cliff, cliffSide: cliff.cliffSide === 'left' ? undefined : ('left' as const) };
        expect(dropSideScore(landmass, flipped, sea)).toBeLessThan(0);
        // The island rises to the north (row 3), so the high coast is the northern half (rows 3 to 21).
        for (const p of cliff.points) expect(p.y).toBeLessThan(21 * CELL_SIZE);
      }
    });

    it('puts inland escarpments on the edge of a Hills plateau with the drop facing the lower Grass', () => {
      const grid = plateauGrid();
      const cliffs = generateCliffs(5, grid, 'some', {}, 100);
      expect(cliffs.length).toBeGreaterThan(0);
      const landmass = { ...grid, symbols: [] } as GeneratedLandmass;
      const grass = (r: GeneratedLandmass, col: number, row: number): boolean => r.biome[row * r.columns + col] === BiomeCode.Grass;
      for (const cliff of cliffs) {
        for (const p of cliff.points) {
          const [c, r] = cellOf(p, grid.columns);
          // Near the plateau edge (cols 30..89, rows 25..54), far from the coast (rows/cols 3).
          expect(c >= 26 && c <= 93 && r >= 21 && r <= 58).toBe(true);
        }
        expect(dropSideScore(landmass, cliff, grass)).toBeGreaterThan(0);
        const flipped = { ...cliff, cliffSide: cliff.cliffSide === 'left' ? undefined : ('left' as const) };
        expect(dropSideScore(landmass, flipped, grass)).toBeLessThan(0);
      }
    });

    it('keeps rivers, roads and cliffs within the path cap on a busy World map', () => {
      const result = gen({ ...WORLD, rivers: 'many', settlements: 'many', roads: 'all', cliffs: 'many' });
      expect(result.cliffs?.length).toBeGreaterThan(0);
      expect((result.paths?.length ?? 0) + (result.cliffs?.length ?? 0)).toBeLessThanOrEqual(MAX_PATHS);
    });
  });

  describe('wilds', () => {
    it.each([
      ['light', 0.08, 0.12],
      ['heavy', 0.2, 0.3],
    ] as const)('marks about the %s share of Land, never Sea, Water or Snow', (amount, lo, hi) => {
      for (const base of [WORLD, CLASSIC]) {
        const result = gen({ ...base, wilds: amount });
        const wilds = result.wilds;
        expect(wilds).toBeInstanceOf(Uint8Array);
        expect(wilds?.length).toBe(result.columns * result.rows);
        let land = 0;
        let marked = 0;
        const codes = [0, 0, 0, 0];
        for (let i = 0; i < result.terrain.length; i++) {
          const w = wilds![i];
          codes[w]++;
          if (result.terrain[i] === TerrainCode.Land) land++;
          if (w === 0) continue;
          marked++;
          expect(result.terrain[i]).toBe(TerrainCode.Land);
          expect(result.biome[i]).not.toBe(BiomeCode.Snow);
        }
        expect(marked / land).toBeGreaterThanOrEqual(lo);
        expect(marked / land).toBeLessThanOrEqual(hi);
        expect(codes[1]).toBeGreaterThan(codes[2]);
        expect(codes[1]).toBeGreaterThan(codes[3]);
        expect(codes[2]).toBeGreaterThan(0);
        expect(codes[3]).toBeGreaterThan(0);
      }
    });

    it('gives no raster on an all-Sea map', () => {
      expect(generateLandmass({ ...CLASSIC, wilds: 'heavy' }, { width: 8, height: 8 }).wilds).toBeUndefined();
    });
  });

  describe('flat trees', () => {
    it('remaps the generated trees and keeps every position', () => {
      const classic = gen(WORLD);
      const flat = gen({ ...WORLD, treeStyle: 'flat' });
      const map: Record<string, string> = {
        conifer: 'flat-conifer', 'conifer-group': 'flat-conifer-group',
        deciduous: 'flat-deciduous', 'deciduous-group': 'flat-deciduous-group',
      };
      expect(flat.symbols.length).toBe(classic.symbols.length);
      let remapped = 0;
      classic.symbols.forEach((symbol, k) => {
        const other = flat.symbols[k];
        expect({ x: other.x, y: other.y, scale: other.scale }).toEqual({ x: symbol.x, y: symbol.y, scale: symbol.scale });
        expect(other.kind).toBe(map[symbol.kind] ?? symbol.kind);
        if (map[symbol.kind]) remapped++;
      });
      expect(remapped).toBeGreaterThan(0);
      expectSameExceptExtras(classic, flat, false);
    });
  });

  describe('sea creatures', () => {
    it('places 1 to 3 creatures in open sea, at least 4 cells from Land and clear of other symbols', () => {
      for (const base of [WORLD, CLASSIC]) {
        const plain = gen(base);
        const result = gen({ ...base, seaCreatures: true });
        const creatures = result.symbols.filter((s) => isCreature(s.kind));
        expect(creatures.length).toBeGreaterThanOrEqual(1);
        expect(creatures.length).toBeLessThanOrEqual(3);
        expect(result.symbols.slice(0, plain.symbols.length)).toEqual(plain.symbols);
        expect(result.symbols.length).toBe(plain.symbols.length + creatures.length);
        for (const creature of creatures) {
          const [c, r] = cellOf(creature, result.columns);
          for (let dy = -4; dy <= 4; dy++) {
            for (let dx = -4; dx <= 4; dx++) {
              expect(result.terrain[(r + dy) * result.columns + c + dx]).toBe(TerrainCode.Sea);
            }
          }
          for (const other of plain.symbols) {
            expect(Math.hypot(other.x - creature.x, other.y - creature.y)).toBeGreaterThanOrEqual(48);
          }
        }
      }
    });

    it('places none without decorations or without open sea', () => {
      const plain = generateLandmass({ ...WORLD, decorate: false }, SIZE);
      expect(generateLandmass({ ...WORLD, decorate: false, seaCreatures: true }, SIZE)).toEqual(plain);
      const crowded = generateLandmass({ ...CLASSIC, landAmount: 0.7, style: 'pangaea', seaCreatures: true }, { width: 64, height: 48 });
      expect(crowded.symbols.some((s) => isCreature(s.kind))).toBe(false);
    });
  });

  describe('isolation and determinism', () => {
    it('keeps every other output identical when one extra is toggled', () => {
      for (const base of [WORLD, CLASSIC]) {
        const plain = gen(base);
        const cliffs = gen({ ...base, cliffs: 'some' });
        expectSameExceptExtras(plain, cliffs);
        expect(cliffs.wilds).toBeUndefined();
        const wilds = gen({ ...base, wilds: 'light' });
        expectSameExceptExtras(plain, wilds);
        expect(wilds.cliffs).toBeUndefined();
        const all = gen({ ...base, cliffs: 'some', wilds: 'light', treeStyle: 'flat', seaCreatures: true });
        expectSameExceptExtras(plain, all, false);
        expect(all.cliffs).toEqual(cliffs.cliffs);
        expect(all.wilds).toEqual(wilds.wilds);
      }
    });

    it('gives the same output for the same options and seed', () => {
      const options: GenerationOptions = { ...WORLD, cliffs: 'many', wilds: 'heavy', treeStyle: 'flat', seaCreatures: true };
      expect(generateLandmass(options, SIZE)).toEqual(generateLandmass(options, SIZE));
    });
  });
});

/** A rectangular island rising to the north, with Sea all round. */
function cliffGrid(): Parameters<typeof generateCliffs>[1] {
  const columns = 200;
  const rows = 60;
  const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
  const biome = new Uint8Array(columns * rows);
  const elevation = new Uint16Array(columns * rows);
  for (let r = 3; r < 40; r++) {
    for (let c = 3; c < columns - 3; c++) {
      const i = r * columns + c;
      terrain[i] = TerrainCode.Land;
      biome[i] = BiomeCode.Grass;
      elevation[i] = 30000 + (40 - r) * 100 + ((c * 37) % 50);
    }
  }
  return { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome, elevation };
}

/**
 * Land inside a Sea frame: flat Grass at one height (so no coastal run is high) around a Hills plateau
 * with varied heights (so the hill-edge steps differ), away from the coast.
 */
function plateauGrid(): Parameters<typeof generateCliffs>[1] {
  const columns = 120;
  const rows = 80;
  const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
  const biome = new Uint8Array(columns * rows);
  const elevation = new Uint16Array(columns * rows);
  for (let r = 3; r < rows - 3; r++) {
    for (let c = 3; c < columns - 3; c++) {
      const i = r * columns + c;
      terrain[i] = TerrainCode.Land;
      const plateau = r >= 25 && r < 55 && c >= 30 && c < 90;
      biome[i] = plateau ? BiomeCode.Hills : BiomeCode.Grass;
      elevation[i] = plateau ? 40000 + ((c * 37 + r * 11) % 50) * 20 : 20000;
    }
  }
  return { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome, elevation };
}
