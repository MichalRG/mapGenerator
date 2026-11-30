import { TerrainCode } from './catalog';
import { createNoise2D, fractalNoise2D } from './noise';
import { hash2 } from './prng';
import type { WorldClimateGrid } from './world-biomes';

export interface WorldClimateFields {
  readonly wetness: Uint16Array;
  readonly temperature: Uint16Array;
  readonly seaDistance: Uint16Array;
  readonly waterDistance: Uint16Array;
  readonly variation: Uint16Array;
  readonly rainShadow: Uint16Array;
}

export function buildWorldClimateFields(
  seed: number,
  grid: WorldClimateGrid,
  coldNorth: boolean,
): WorldClimateFields {
  const { columns, rows, terrain, elevation } = grid;
  const cells = columns * rows;
  const shorter = Math.min(columns, rows);
  const seaDistance = distanceTo(terrain, columns, rows, TerrainCode.Sea);
  const waterDistance = distanceTo(terrain, columns, rows, TerrainCode.Water);
  const wetness = new Uint16Array(cells);
  const temperature = new Uint16Array(cells);
  const variation = new Uint16Array(cells);
  const rainShadow = new Uint16Array(cells);
  const moisture = createNoise2D(hash2(seed, 72, 0));
  const edges = createNoise2D(hash2(seed, 73, 0));
  const warp = createNoise2D(hash2(seed, 78, 0));
  const spacing = Math.max(1, shorter / 256);
  const latticeColumns = Math.ceil(columns / spacing) + 1;
  const latticeRows = Math.ceil(rows / spacing) + 1;
  const moistureSamples = new Float64Array(latticeColumns * latticeRows);
  const edgeSamples = new Float64Array(moistureSamples.length);
  for (let y = 0; y < latticeRows; y++) {
    for (let x = 0; x < latticeColumns; x++) {
      const u = (x * spacing) / shorter,
        v = (y * spacing) / shorter;
      const wx =
        u + (fractalNoise2D(warp, u * 24, v * 24, 2, 0.5) - 0.5) * 0.18;
      const wy =
        v +
        (fractalNoise2D(warp, u * 24 + 17.31, v * 24 + 41.73, 2, 0.5) - 0.5) *
          0.18;
      const i = y * latticeColumns + x;
      moistureSamples[i] = fractalNoise2D(moisture, wx * 5, wy * 5, 3, 0.5);
      edgeSamples[i] = fractalNoise2D(edges, wx * 12, wy * 12, 3, 0.5);
    }
  }
  const reach = Math.max(4, shorter / 10);
  for (let r = 0; r < rows; r++) {
    const y = Math.floor(r / spacing),
      fy = r / spacing - y;
    let windward = 0;
    for (let c = columns - 1; c >= 0; c--) {
      const i = r * columns + c;
      windward = Math.max(0, windward - 1 / reach);
      wetness[i] = Math.floor(Math.min(1, windward) * 1023);
      windward = Math.max(
        windward,
        Math.max(0, (elevation[i] - 32000) / 24000),
      );
    }
    let shadow = 0;
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      shadow = Math.max(0, shadow - 1 / reach);
      const ridge = Math.max(0, (elevation[i] - 32000) / 24000);
      const lee = shadow;
      rainShadow[i] = Math.floor(Math.min(1, lee) * 1023);
      shadow = Math.max(shadow, ridge);
      const inland = Math.max(0, 1 - waterDistance[i] / reach);
      const coast = Math.max(0, 1 - seaDistance[i] / reach);
      const x = Math.floor(c / spacing),
        fx = c / spacing - x;
      const j = y * latticeColumns + x;
      const noise = interpolate(moistureSamples, j, latticeColumns, fx, fy);
      wetness[i] = Math.floor(
        1023 *
          Math.max(
            0,
            Math.min(
              1,
              0.15 +
                noise * 0.55 +
                inland * 0.65 +
                coast * 0.15 -
                lee * 0.65 +
                (wetness[i] / 1023) * 0.65,
            ),
          ),
      );
      const latitude = coldNorth ? (1 - r / Math.max(1, rows - 1)) * 0.65 : 0;
      temperature[i] = Math.floor(
        1023 * Math.max(0, 1 - elevation[i] / 90000 - latitude),
      );
      variation[i] = Math.floor(
        1023 * interpolate(edgeSamples, j, latticeColumns, fx, fy),
      );
    }
  }
  return {
    wetness,
    temperature,
    seaDistance,
    waterDistance,
    variation,
    rainShadow,
  };
}

function interpolate(
  values: Float64Array,
  i: number,
  columns: number,
  x: number,
  y: number,
): number {
  const top = values[i] + (values[i + 1] - values[i]) * x;
  const bottom =
    values[i + columns] + (values[i + columns + 1] - values[i + columns]) * x;
  return top + (bottom - top) * y;
}

export function addRiverWetness(
  fields: WorldClimateFields,
  terrain: Uint8Array,
  columns: number,
  riverCells: Uint8Array,
): void {
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TerrainCode.Land) continue;
    const c = i % columns;
    if (
      (c > 0 && riverCells[i - 1]) ||
      (c + 1 < columns && riverCells[i + 1]) ||
      (i >= columns && riverCells[i - columns]) ||
      (i + columns < terrain.length && riverCells[i + columns])
    ) {
      // Effective moisture can exceed baseline saturation; Snow still uses temperature.
      fields.wetness[i] += 700;
    }
  }
}

// Two bounded raster sweeps compute Manhattan proximity without a full-grid queue.
function distanceTo(
  terrain: Uint8Array,
  columns: number,
  rows: number,
  code: number,
): Uint16Array {
  const distance = new Uint16Array(terrain.length).fill(65534);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (terrain[i] === code) distance[i] = 0;
      else
        distance[i] = Math.min(
          distance[i],
          c > 0 ? distance[i - 1] + 1 : 65534,
          r > 0 ? distance[i - columns] + 1 : 65534,
        );
    }
  }
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = columns - 1; c >= 0; c--) {
      const i = r * columns + c;
      distance[i] = Math.min(
        distance[i],
        c + 1 < columns ? distance[i + 1] + 1 : 65534,
        r + 1 < rows ? distance[i + columns] + 1 : 65534,
      );
    }
  }
  return distance;
}
