import {
  Brush,
  DEFAULT_BRUSH_RADIUS,
  MAX_BRUSH_RADIUS,
  MIN_BRUSH_RADIUS,
  normalizeBrushRadius,
  rasterizeSegment,
  resolveCell,
} from './brush';
import { BiomeCode, DEFAULT_LAND_BIOME, TerrainCode } from './catalog';
import { Point } from './coordinates';
import { CELL_SIZE, createMapProject } from './map-project';

type Grid = { columns: number; rows: number; cellSize: number };

// Same capsule formula the spec states: cell center within `radius` of the segment.
function bruteForce(grid: Grid, from: Point, to: Point, radius: number): number[] {
  const out: number[] = [];
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len2 = dx * dx + dy * dy;
  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.columns; col++) {
      const cx = (col + 0.5) * grid.cellSize;
      const cy = (row + 0.5) * grid.cellSize;
      let t = len2 === 0 ? 0 : ((cx - from.x) * dx + (cy - from.y) * dy) / len2;
      t = Math.min(1, Math.max(0, t));
      const ex = cx - (from.x + t * dx);
      const ey = cy - (from.y + t * dy);
      if (ex * ex + ey * ey <= radius * radius) {
        out.push(row * grid.columns + col);
      }
    }
  }
  return out;
}

function expectStrictlyAscendingInBounds(indices: number[], grid: Grid): void {
  const total = grid.columns * grid.rows;
  for (let i = 0; i < indices.length; i++) {
    expect(Number.isInteger(indices[i])).toBe(true);
    expect(indices[i]).toBeGreaterThanOrEqual(0);
    expect(indices[i]).toBeLessThan(total);
    if (i > 0) {
      expect(indices[i]).toBeGreaterThan(indices[i - 1]);
    }
  }
}

describe('brush radius constants', () => {
  it('should export the pinned values', () => {
    expect(MIN_BRUSH_RADIUS).toBe(4);
    expect(MAX_BRUSH_RADIUS).toBe(256);
    expect(DEFAULT_BRUSH_RADIUS).toBe(32);
  });
});

describe('normalizeBrushRadius', () => {
  const previous = 40;

  it('should keep the previous value for empty or invalid input', () => {
    const invalid: (string | number | null | undefined)[] = [
      '',
      ' ',
      '   ',
      '\t\n',
      null,
      undefined,
      NaN,
      Infinity,
      -Infinity,
      'abc',
    ];
    for (const input of invalid) {
      expect(normalizeBrushRadius(input, previous)).toBe(previous);
    }
  });

  it('should round numbers and numeric strings', () => {
    expect(normalizeBrushRadius(12.6, previous)).toBe(13);
    expect(normalizeBrushRadius('20', previous)).toBe(20);
    expect(normalizeBrushRadius('12.4', previous)).toBe(12);
    expect(normalizeBrushRadius(32, previous)).toBe(32);
  });

  it('should clamp to the allowed range', () => {
    expect(normalizeBrushRadius(3, previous)).toBe(4);
    expect(normalizeBrushRadius(0, previous)).toBe(4);
    expect(normalizeBrushRadius(-5, previous)).toBe(4);
    expect(normalizeBrushRadius(1000, previous)).toBe(256);
    expect(normalizeBrushRadius('1000', previous)).toBe(256);
    expect(normalizeBrushRadius(4, previous)).toBe(4);
    expect(normalizeBrushRadius(256, previous)).toBe(256);
  });

  it('should never turn an empty string into 4 or 0', () => {
    expect(normalizeBrushRadius('', 50)).toBe(50);
    expect(normalizeBrushRadius(' ', 50)).toBe(50);
  });
});

describe('resolveCell', () => {
  const land: Brush = { kind: 'terrain', terrain: TerrainCode.Land };
  const water: Brush = { kind: 'terrain', terrain: TerrainCode.Water };
  const sea: Brush = { kind: 'terrain', terrain: TerrainCode.Sea };
  const biomes = Object.values(BiomeCode);

  it('should turn sea and water into land with the default biome', () => {
    for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
      for (const biome of biomes) {
        expect(resolveCell(land, terrain, biome)).toEqual({
          terrain: TerrainCode.Land,
          biome: DEFAULT_LAND_BIOME,
        });
      }
    }
  });

  it('should leave existing land untouched under the land brush', () => {
    expect(resolveCell(land, TerrainCode.Land, BiomeCode.Forest)).toEqual({
      terrain: TerrainCode.Land,
      biome: BiomeCode.Forest,
    });
    expect(resolveCell(land, TerrainCode.Land, BiomeCode.None)).toEqual({
      terrain: TerrainCode.Land,
      biome: BiomeCode.None,
    });
  });

  it('should make water and reset the biome on any cell', () => {
    for (const terrain of Object.values(TerrainCode)) {
      for (const biome of biomes) {
        expect(resolveCell(water, terrain, biome)).toEqual({
          terrain: TerrainCode.Water,
          biome: BiomeCode.None,
        });
      }
    }
  });

  it('should make sea and reset the biome on any cell', () => {
    for (const terrain of Object.values(TerrainCode)) {
      for (const biome of biomes) {
        expect(resolveCell(sea, terrain, biome)).toEqual({
          terrain: TerrainCode.Sea,
          biome: BiomeCode.None,
        });
      }
    }
  });

  it('should switch between water and sea by changing only the terrain', () => {
    expect(resolveCell(sea, TerrainCode.Water, BiomeCode.None)).toEqual({
      terrain: TerrainCode.Sea,
      biome: BiomeCode.None,
    });
    expect(resolveCell(water, TerrainCode.Sea, BiomeCode.None)).toEqual({
      terrain: TerrainCode.Water,
      biome: BiomeCode.None,
    });
  });

  it('should apply every biome brush to land only', () => {
    for (const biome of biomes) {
      const brush: Brush = { kind: 'biome', biome };
      for (const prior of biomes) {
        expect(resolveCell(brush, TerrainCode.Land, prior)).toEqual({
          terrain: TerrainCode.Land,
          biome,
        });
      }
      expect(resolveCell(brush, TerrainCode.Sea, BiomeCode.None)).toEqual({
        terrain: TerrainCode.Sea,
        biome: BiomeCode.None,
      });
      expect(resolveCell(brush, TerrainCode.Water, BiomeCode.None)).toEqual({
        terrain: TerrainCode.Water,
        biome: BiomeCode.None,
      });
    }
  });

  it('should paint biome None on land', () => {
    expect(
      resolveCell({ kind: 'biome', biome: BiomeCode.None }, TerrainCode.Land, BiomeCode.Snow),
    ).toEqual({ terrain: TerrainCode.Land, biome: BiomeCode.None });
  });
});

describe('rasterizeSegment', () => {
  const grid = createMapProject();

  it('should cover a horizontal stroke without gaps', () => {
    const result = rasterizeSegment(grid, { x: 10, y: 100 }, { x: 1000, y: 100 }, CELL_SIZE);
    const row = 25;
    const set = new Set(result);
    for (let col = Math.floor(10 / 4); col <= Math.floor(1000 / 4); col++) {
      expect(set.has(row * grid.columns + col)).toBe(true);
    }
    expectStrictlyAscendingInBounds(result, grid);
    expect(result).toEqual(bruteForce(grid, { x: 10, y: 100 }, { x: 1000, y: 100 }, CELL_SIZE));
  });

  it('should match a brute-force capsule check on a diagonal stroke', () => {
    const from = { x: 13.3, y: 77.7 };
    const to = { x: 901.1, y: 345.9 };
    const result = rasterizeSegment(grid, from, to, 17.5);
    expect(result).toEqual(bruteForce(grid, from, to, 17.5));
    expectStrictlyAscendingInBounds(result, grid);
  });

  it('should match a brute-force check on a small non-square grid', () => {
    const small = createMapProject({ width: 100, height: 60 });
    const from = { x: 7.3, y: 51.1 };
    const to = { x: 88.8, y: 3.3 };
    for (const radius of [4, 9.5, 30]) {
      expect(rasterizeSegment(small, from, to, radius)).toEqual(
        bruteForce(small, from, to, radius),
      );
    }
  });

  it('should return a disc when from equals to', () => {
    const p = { x: 500.3, y: 700.9 };
    const result = rasterizeSegment(grid, p, p, 40);
    expect(result.length).toBeGreaterThan(0);
    expect(result).toEqual(bruteForce(grid, p, p, 40));
  });

  it('should include cell centers at exactly the radius', () => {
    // Point (50, 50) is a cell center; centers 8 units away along an axis lie on the boundary.
    const result = rasterizeSegment(grid, { x: 50, y: 50 }, { x: 50, y: 50 }, 8);
    const at = (x: number, y: number) => Math.floor(y / 4) * grid.columns + Math.floor(x / 4);
    expect(result).toContain(at(58, 50));
    expect(result).toContain(at(42, 50));
    expect(result).toContain(at(50, 58));
    expect(result).toContain(at(50, 42));
    expect(result).not.toContain(at(62, 50));
  });

  it('should clip a stroke that leaves the left edge without wrapping', () => {
    const from = { x: -100, y: 100 };
    const to = { x: 20, y: 100 };
    const result = rasterizeSegment(grid, from, to, 12);
    expect(result.length).toBeGreaterThan(0);
    expectStrictlyAscendingInBounds(result, grid);
    expect(result).toEqual(bruteForce(grid, from, to, 12));
    // A wrap from x < 0 would put cells at the far right edge of the previous row.
    for (const idx of result) {
      expect(idx % grid.columns).toBeLessThan(10);
    }
  });

  it('should clip a stroke that leaves the right edge without wrapping', () => {
    const from = { x: 2000, y: 100 };
    const to = { x: 3000, y: 100 };
    const result = rasterizeSegment(grid, from, to, 12);
    expect(result.length).toBeGreaterThan(0);
    expectStrictlyAscendingInBounds(result, grid);
    expect(result).toEqual(bruteForce(grid, from, to, 12));
    for (const idx of result) {
      expect(idx % grid.columns).toBeGreaterThan(480);
    }
  });

  it('should clip strokes past the top and bottom edges', () => {
    for (const [from, to] of [
      [
        { x: 100, y: -300 },
        { x: 100, y: 30 },
      ],
      [
        { x: 100, y: 2000 },
        { x: 100, y: 5000 },
      ],
    ]) {
      const result = rasterizeSegment(grid, from, to, 12);
      expectStrictlyAscendingInBounds(result, grid);
      expect(result).toEqual(bruteForce(grid, from, to, 12));
    }
  });

  it('should return an empty array for a stroke entirely outside the map', () => {
    expect(rasterizeSegment(grid, { x: -500, y: -500 }, { x: -400, y: -400 }, 8)).toEqual([]);
    expect(rasterizeSegment(grid, { x: 5000, y: 5000 }, { x: 6000, y: 5000 }, 8)).toEqual([]);
  });

  it('should return an empty array for NaN coordinates', () => {
    expect(rasterizeSegment(grid, { x: NaN, y: 10 }, { x: 20, y: 20 }, 8)).toEqual([]);
    expect(rasterizeSegment(grid, { x: 10, y: 10 }, { x: 20, y: NaN }, 8)).toEqual([]);
  });

  it('should not throw for off-map, huge or degenerate input', () => {
    expect(() =>
      rasterizeSegment(grid, { x: -1e9, y: -1e9 }, { x: 1e9, y: 1e9 }, 256),
    ).not.toThrow();
    expect(() => rasterizeSegment(grid, { x: 10, y: 10 }, { x: 20, y: 20 }, 0)).not.toThrow();
    expect(() => rasterizeSegment(grid, { x: 10, y: 10 }, { x: 20, y: 20 }, -3)).not.toThrow();
    expect(() => rasterizeSegment(grid, { x: 10, y: 10 }, { x: 20, y: 20 }, NaN)).not.toThrow();
  });
});
