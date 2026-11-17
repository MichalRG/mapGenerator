import { TerrainCode } from './catalog';
import { buildLandDistance, traceIsolines } from './distance-field';
import { CELL_SIZE } from './map-project';

/**
 * The land distance field behind the ripple lines: the exact Euclidean distance, in map units, from a
 * cell centre to the nearest Land cell centre, and the isolines of that field. The new symbols are
 * called through local casts so these specs depend only on the documented call shapes.
 */

interface IsoLineData {
  closed: boolean;
  points: ArrayLike<number>;
}

const fieldOf = buildLandDistance as unknown as (columns: number, rows: number, terrain: Uint8Array) => Float32Array;
const isolines = traceIsolines as unknown as (
  field: Float32Array,
  columns: number,
  rows: number,
  level: number,
  width: number,
  height: number,
) => IsoLineData[];

/** A terrain raster of Sea with the given cells set. */
function raster(columns: number, rows: number, cells: Array<[number, number, number]>): Uint8Array {
  const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
  for (const [col, row, code] of cells) terrain[row * columns + col] = code;
  return terrain;
}

function block(col0: number, row0: number, col1: number, row1: number, code: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let row = row0; row <= row1; row++) for (let col = col0; col <= col1; col++) out.push([col, row, code]);
  return out;
}

/** The brute-force distance from a point to the nearest Land cell centre. */
function nearestLand(columns: number, rows: number, terrain: Uint8Array, x: number, y: number): number {
  let best = Infinity;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      if (terrain[row * columns + col] !== TerrainCode.Land) continue;
      const dx = (col + 0.5) * CELL_SIZE - x;
      const dy = (row + 0.5) * CELL_SIZE - y;
      best = Math.min(best, Math.sqrt(dx * dx + dy * dy));
    }
  }
  return best;
}

function cellTerrain(columns: number, rows: number, terrain: Uint8Array, x: number, y: number): number {
  const col = Math.min(columns - 1, Math.max(0, Math.floor(x / CELL_SIZE)));
  const row = Math.min(rows - 1, Math.max(0, Math.floor(y / CELL_SIZE)));
  return terrain[row * columns + col];
}

describe('buildLandDistance', () => {
  function expectExactField(columns: number, rows: number, terrain: Uint8Array): void {
    const field = fieldOf(columns, rows, terrain);
    expect(field.length).toBe(columns * rows);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const expected = nearestLand(columns, rows, terrain, (col + 0.5) * CELL_SIZE, (row + 0.5) * CELL_SIZE);
        const actual = field[row * columns + col];
        if (Math.abs(actual - expected) > 1e-3) {
          throw new Error(`cell ${col},${row}: expected ${expected}, got ${actual}`);
        }
      }
    }
  }

  it('gives every cell its exact distance to the nearest Land cell centre for a single island', () => {
    expectExactField(13, 9, raster(13, 9, block(3, 2, 5, 4, TerrainCode.Land)));
  });

  it('gives every cell its exact distance to the nearest Land cell centre with a lake and a strait', () => {
    expectExactField(
      16,
      11,
      raster(16, 11, [
        ...block(1, 1, 6, 6, TerrainCode.Land),
        ...block(3, 3, 4, 4, TerrainCode.Water),
        ...block(9, 2, 12, 8, TerrainCode.Land),
      ]),
    );
  });

  it('gives Infinity to every cell of a map without Land', () => {
    const field = fieldOf(7, 5, raster(7, 5, block(1, 1, 2, 2, TerrainCode.Water)));
    expect(field.length).toBe(35);
    for (let i = 0; i < field.length; i++) {
      if (field[i] !== Infinity) throw new Error(`cell ${i} is ${field[i]}, expected Infinity`);
    }
  });

  it('gives 0 to every cell of an all-Land map', () => {
    const field = fieldOf(6, 4, new Uint8Array(24).fill(TerrainCode.Land));
    for (let i = 0; i < field.length; i++) {
      if (field[i] !== 0) throw new Error(`cell ${i} is ${field[i]}, expected 0`);
    }
  });
});

describe('traceIsolines', () => {
  /** An island in a roomy sea, so the 8, 16 and 24 unit lines all exist: 40 x 40 cells, 160 x 160 units. */
  function island(): { columns: number; rows: number; width: number; height: number; terrain: Uint8Array } {
    return { columns: 40, rows: 40, width: 160, height: 160, terrain: raster(40, 40, block(17, 17, 22, 22, TerrainCode.Land)) };
  }

  function inMap(points: ArrayLike<number>, width: number, height: number): boolean {
    for (let i = 0; i + 1 < points.length; i += 2) {
      if (points[i] < -1e-6 || points[i] > width + 1e-6 || points[i + 1] < -1e-6 || points[i + 1] > height + 1e-6) return false;
    }
    return true;
  }

  function expectLineAtLevel(level: number): void {
    const { columns, rows, width, height, terrain } = island();
    const lines = isolines(fieldOf(columns, rows, terrain), columns, rows, level, width, height);
    expect(lines.length).toBeGreaterThan(0);
    let sampled = 0;
    for (const line of lines) {
      const p = line.points;
      expect(p.length % 2).toBe(0);
      expect(p.length).toBeGreaterThanOrEqual(4);
      expect(inMap(p, width, height)).toBe(true);
      for (let i = 0; i + 1 < p.length; i += 2) {
        const d = nearestLand(columns, rows, terrain, p[i], p[i + 1]);
        if (Math.abs(d - level) > CELL_SIZE) {
          throw new Error(`level ${level}: point ${p[i]},${p[i + 1]} is ${d} from the nearest Land`);
        }
        if (cellTerrain(columns, rows, terrain, p[i], p[i + 1]) === TerrainCode.Land) {
          throw new Error(`level ${level}: point ${p[i]},${p[i + 1]} is on a Land cell`);
        }
        sampled++;
      }
    }
    expect(sampled).toBeGreaterThan(8);
  }

  it('traces the 8 unit line at 8 units from the nearest Land, on non-Land cells inside the map', () => {
    expectLineAtLevel(8);
  });

  it('traces the 16 unit line at 16 units from the nearest Land, on non-Land cells inside the map', () => {
    expectLineAtLevel(16);
  });

  it('traces the 24 unit line at 24 units from the nearest Land, on non-Land cells inside the map', () => {
    expectLineAtLevel(24);
  });

  it('keeps the lines of two nearby islands from crossing: no point is nearer to Land than its level allows', () => {
    // Two islands 16 units apart: the 16 and 24 unit lines of one would run through the other's 8 unit zone.
    const columns = 20;
    const rows = 40;
    const terrain = raster(columns, rows, [...block(5, 15, 9, 24, TerrainCode.Land), ...block(14, 15, 18, 24, TerrainCode.Land)]);
    const field = fieldOf(columns, rows, terrain);
    for (const level of [8, 16, 24]) {
      for (const line of isolines(field, columns, rows, level, 80, 160)) {
        const p = line.points;
        for (let i = 0; i + 1 < p.length; i += 2) {
          const d = nearestLand(columns, rows, terrain, p[i], p[i + 1]);
          if (Math.abs(d - level) > CELL_SIZE) throw new Error(`level ${level}: point ${p[i]},${p[i + 1]} is ${d} from the nearest Land`);
        }
      }
    }
  });

  it('keeps the lines inside the frame when the map size is not a multiple of the cell size', () => {
    // 61 x 45 units: the last cell centres (62 and 46) lie beyond the frame, and the island touches that corner.
    const columns = 16;
    const rows = 12;
    const terrain = raster(columns, rows, block(12, 8, 15, 11, TerrainCode.Land));
    const field = fieldOf(columns, rows, terrain);
    let total = 0;
    for (const level of [8, 16]) {
      for (const line of isolines(field, columns, rows, level, 61, 45)) {
        expect(inMap(line.points, 61, 45), `level ${level}`).toBe(true);
        total += line.points.length;
      }
    }
    expect(total).toBeGreaterThan(0);
  });

  it('draws no line where no water is that far from land: a narrow strait and a small lake', () => {
    // A strait two cells (8 units) wide between two Land masses: every non-Land cell is 4 units from Land.
    const strait = raster(20, 10, [...block(0, 0, 7, 9, TerrainCode.Land), ...block(10, 0, 19, 9, TerrainCode.Land)]);
    const straitField = fieldOf(20, 10, strait);
    for (const level of [8, 16, 24]) expect(isolines(straitField, 20, 10, level, 80, 40), `strait ${level}`).toEqual([]);
    // A 3 x 3 lake in a Land mass is at most 8 units from Land, so the 16 and 24 unit lines do not exist.
    const lake = raster(15, 15, [...block(0, 0, 14, 14, TerrainCode.Land), ...block(6, 6, 8, 8, TerrainCode.Water)]);
    const lakeField = fieldOf(15, 15, lake);
    for (const level of [16, 24]) expect(isolines(lakeField, 15, 15, level, 60, 60), `lake ${level}`).toEqual([]);
  });

  it('draws no line for an all-Sea map or an all-Land map', () => {
    const sea = fieldOf(10, 8, raster(10, 8, []));
    const land = fieldOf(10, 8, new Uint8Array(80).fill(TerrainCode.Land));
    for (const level of [8, 16, 24]) {
      expect(isolines(sea, 10, 8, level, 40, 32), `sea ${level}`).toEqual([]);
      expect(isolines(land, 10, 8, level, 40, 32), `land ${level}`).toEqual([]);
    }
  });

  it('returns no lines for a field that does not match the raster size', () => {
    const { columns, rows, width, height, terrain } = island();
    const field = fieldOf(columns, rows, terrain);
    expect(isolines(field.slice(0, 10), columns, rows, 8, width, height)).toEqual([]);
    expect(isolines(field, columns, rows, 8, 0, height)).toEqual([]);
  });
});
