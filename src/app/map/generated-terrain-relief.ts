import { BiomeCode, TerrainCode } from './catalog';
import { CELL_SIZE } from './map-project';
import { createPrng, hash2 } from './prng';
import type { Point } from './coordinates';
import type { PlacedSymbol } from './symbols';
import type { DecorationClearance } from './land-decoration-clearance';

interface ReliefGrid {
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
  readonly terrain: Uint8Array;
  readonly biome: Uint8Array;
  readonly riverCells?: Uint8Array;
}

const DUNES = ['dune', 'dune-pair', 'dune-field'] as const;
const HILLS = ['hill-pair', 'hill-range'] as const;
const CANDIDATE_CELLS = 10;

function green(biome: number): boolean {
  return biome === BiomeCode.Grass || biome === BiomeCode.Forest || biome === BiomeCode.Hills;
}

/** An independent pass so the existing decorations and resource placements keep their positions. */
export function placeTerrainRelief(
  seed: number,
  grid: ReliefGrid,
  decorations: readonly Point[],
  settlements: readonly Point[],
  room: number,
  spacing: number,
  settlementClearance: number,
  clearsWater: DecorationClearance,
): PlacedSymbol[] {
  if (room <= 0) return [];
  const { columns, rows, width, height, terrain, biome, riverCells } = grid;
  const random = createPrng(hash2(seed, 3, 1));
  const buckets = new Map<number, Point[]>();
  const stride = Math.ceil(width / spacing) + 2;
  const add = (point: Point) => {
    const key = Math.floor(point.y / spacing) * stride + Math.floor(point.x / spacing);
    const existing = buckets.get(key);
    if (existing) existing.push(point);
    else buckets.set(key, [point]);
  };
  for (const point of decorations) add(point);
  const crowded = (x: number, y: number) => {
    const bx = Math.floor(x / spacing), by = Math.floor(y / spacing);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = buckets.get((by + dy) * stride + bx + dx);
        if (bucket?.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < spacing ** 2)) return true;
      }
    }
    return false;
  };
  const relief: PlacedSymbol[] = [];
  for (let r = 0; r < rows; r += CANDIDATE_CELLS) {
    for (let c = 0; c < columns; c += CANDIDATE_CELLS) {
      if (relief.length >= room) return relief;
      const col = c + Math.floor(random.next() * CANDIDATE_CELLS);
      const row = r + Math.floor(random.next() * CANDIDATE_CELLS);
      const chance = random.next(), variant = random.next();
      const x = (col + 0.5) * CELL_SIZE, y = (row + 0.5) * CELL_SIZE;
      if (col >= columns || row >= rows || x >= width || y >= height) continue;
      const i = row * columns + col, b = biome[i];
      if (terrain[i] !== TerrainCode.Land || riverCells?.[i]) continue;
      const sand = b === BiomeCode.Sand;
      const density = sand ? 0.65 : b === BiomeCode.Hills ? 0.32
        : b === BiomeCode.Grass ? 0.13 : b === BiomeCode.Forest ? 0.07 : 0;
      if (chance >= density || crowded(x, y)) continue;
      if (settlements.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < settlementClearance ** 2)) continue;
      // Avoid drawing accents across beaches, rivers or mixed biome edges.
      if (col < 2 || row < 2 || col + 2 >= columns || row + 2 >= rows) continue;
      const footprint = [i - 2, i + 2, i - 2 * columns, i + 2 * columns];
      if (!footprint.every(cell => terrain[cell] === TerrainCode.Land && !riverCells?.[cell] &&
        (sand ? biome[cell] === BiomeCode.Sand : green(biome[cell])))) continue;
      const variants = sand ? DUNES : HILLS;
      const symbol = { kind: variants[Math.floor(variant * variants.length)], x, y,
        scale: [0.55, 0.6, 0.65, 0.7][Math.floor(variant * 4)] };
      if (!clearsWater(symbol)) continue;
      add(symbol);
      relief.push(symbol);
    }
  }
  return relief;
}
