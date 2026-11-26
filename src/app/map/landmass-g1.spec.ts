import { BiomeCode, TerrainCode } from './catalog';
import type { GenerationOptions } from './generation-options';
import {
  DECORATION_MIN_SPACING,
  MAX_DECORATIONS,
  generateLandmass,
  type GeneratedLandmass,
} from './landmass';
import { CELL_SIZE } from './map-project';
import { isInsideMap, normalizeSymbolScale } from './symbols';

const SEA = ['ship', 'sailing-ship', 'big-fish', 'whirlpool'];
const ROSTERS: Readonly<Record<number, readonly string[]>> = {
  [BiomeCode.Snow]: ['snowy-peak', 'mountain'],
  [BiomeCode.Hills]: ['hill', 'mountain'],
  [BiomeCode.Rocks]: ['mountain', 'mountain-trio', 'mountain-range'],
  [BiomeCode.Forest]: [
    'conifer',
    'deciduous',
    'conifer-group',
    'deciduous-group',
    'dead-tree',
  ],
  [BiomeCode.Swamp]: ['dead-tree'],
  [BiomeCode.Sand]: ['desert-bush', 'oasis'],
};

function nearestLandSquared(
  g: GeneratedLandmass,
  col: number,
  row: number,
): number {
  let nearest = Infinity;
  for (let i = 0; i < g.terrain.length; i++) {
    if (g.terrain[i] !== TerrainCode.Land) continue;
    const dx = ((i % g.columns) - col) * CELL_SIZE;
    const dy = (Math.floor(i / g.columns) - row) * CELL_SIZE;
    nearest = Math.min(nearest, dx * dx + dy * dy);
  }
  return nearest;
}

describe('G1 generated decorations', () => {
  it('G1 generates the richer Land roster only on its eligible biomes', () => {
    const reached = new Set<string>();
    for (const style of [
      'continents',
      'islands',
      'archipelago',
      'pangaea',
    ] as const) {
      for (const seed of [1, 42, 20261116]) {
        const g = generateLandmass(
          { seed, style, landAmount: 0.4, decorate: true },
          { width: 1025, height: 769 },
        );
        for (const s of g.symbols) {
          const index =
            Math.floor(s.y / CELL_SIZE) * g.columns +
            Math.floor(s.x / CELL_SIZE);
          if (SEA.includes(s.kind)) continue;
          expect(g.terrain[index]).toBe(TerrainCode.Land);
          expect(ROSTERS[g.biome[index]] ?? []).toContain(s.kind);
          reached.add(s.kind);
        }
      }
    }
    for (const kind of new Set(Object.entries(ROSTERS).filter(([biome]) => Number(biome) !== BiomeCode.Sand).flatMap(([, kinds]) => kinds)))
      expect(reached).toContain(kind);
  }, 120000);

  it('G1 reaches all four sparse Sea kinds across seeds and never decorates lakes or coastal Sea', () => {
    const reached = new Set<string>();
    const compact = generateLandmass(
      { seed: 42, style: 'continents', landAmount: 0.4, decorate: true },
      { width: 48, height: 48 },
    );
    expect(compact.terrain).toContain(TerrainCode.Land);
    expect(compact.terrain).toContain(TerrainCode.Sea);
    for (let i = 0; i < compact.terrain.length; i++) {
      if (compact.terrain[i] !== TerrainCode.Sea) continue;
      expect(
        nearestLandSquared(
          compact,
          i % compact.columns,
          Math.floor(i / compact.columns),
        ),
      ).toBeLessThan(48 * 48);
    }
    expect(compact.symbols.filter((s) => SEA.includes(s.kind))).toEqual([]);
    for (const seed of [
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
    ]) {
      const g = generateLandmass(
        { seed, style: 'continents', landAmount: 0.4, decorate: true },
        { width: 769, height: 577 },
      );
      const sea = g.symbols.filter((s) => SEA.includes(s.kind));
      expect(sea.length).toBeLessThanOrEqual(5);
      for (const s of g.symbols) {
        const col = Math.floor(s.x / CELL_SIZE);
        const row = Math.floor(s.y / CELL_SIZE);
        const terrain = g.terrain[row * g.columns + col];
        if (terrain !== TerrainCode.Land) expect(SEA).toContain(s.kind);
        if (!SEA.includes(s.kind)) continue;
        expect(terrain).toBe(TerrainCode.Sea);
        expect(nearestLandSquared(g, col, row)).toBeGreaterThanOrEqual(48 * 48);
        reached.add(s.kind);
      }
    }
    expect([...reached].sort()).toEqual([...SEA].sort());
  }, 120000);

  it('G1 shares candidate squares spacing normalized scales and capacity across Land and Sea', () => {
    for (const size of [
      { width: 1025, height: 769 },
      { width: 4096, height: 4096 },
    ]) {
      const g = generateLandmass(
        { seed: 42, style: 'pangaea', landAmount: 0.7, decorate: true },
        size,
      );
      expect(g.symbols.length).toBeGreaterThan(0);
      expect(g.symbols.length).toBeLessThanOrEqual(MAX_DECORATIONS);
      if (size.width === 4096) expect(g.symbols).toHaveLength(MAX_DECORATIONS);
      const squares = new Set<string>();
      const buckets = new Map<string, typeof g.symbols>();
      for (const s of g.symbols) {
        expect(isInsideMap(size, s)).toBe(true);
        expect(normalizeSymbolScale(s.scale, 1)).toBe(s.scale);
        const bx = Math.floor(s.x / DECORATION_MIN_SPACING);
        const by = Math.floor(s.y / DECORATION_MIN_SPACING);
        const key = `${bx},${by}`;
        expect(squares.has(key)).toBe(false);
        squares.add(key);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            for (const other of buckets.get(`${bx + dx},${by + dy}`) ?? []) {
              expect(
                (s.x - other.x) ** 2 + (s.y - other.y) ** 2,
              ).toBeGreaterThanOrEqual(DECORATION_MIN_SPACING ** 2);
            }
          }
        }
        buckets.set(key, [s]);
      }
    }
  }, 120000);

  it('G1 Decorations off suppresses every generated kind without changing either raster', () => {
    const options: GenerationOptions = {
      seed: 42,
      style: 'continents',
      landAmount: 0.4,
      decorate: true,
    };
    const size = { width: 1025, height: 769 };
    const on = generateLandmass(options, size);
    expect(on.symbols.some((s) => !SEA.includes(s.kind))).toBe(true);
    expect(on.symbols.some((s) => SEA.includes(s.kind))).toBe(true);
    const off = generateLandmass({ ...options, decorate: false }, size);
    expect(off.symbols).toEqual([]);
    expect(off.terrain).toEqual(on.terrain);
    expect(off.biome).toEqual(on.biome);
  }, 120000);
});
