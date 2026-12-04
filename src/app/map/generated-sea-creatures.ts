import { TerrainCode } from './catalog';
import { CELL_SIZE } from './map-project';
import { createPrng, hash2 } from './prng';
import type { PlacedSymbol, SymbolKind } from './symbols';

/**
 * Generated sea creatures: one to three sea serpents and sea snakes in open sea, away from Land and
 * from the other symbols. Pure TypeScript: no DOM, Angular, Konva or Worker globals. Uses its own
 * PRNG stream, so it never changes any other generated output.
 */

export const SEA_CREATURE_SALT = 94;
export const SEA_CREATURE_KINDS: readonly SymbolKind[] = ['sea-serpent', 'sea-snake'];
export const MAX_SEA_CREATURES = 3;
/** Least Chebyshev distance, in cells, from any non-Sea cell (at least 4 by the spec, more for the symbol's size). */
export const SEA_CREATURE_LAND_CLEARANCE = 6;
/** Least distance, in map units, from any other symbol and between two creatures. */
export const SEA_CREATURE_SYMBOL_SPACING = 48;
const CREATURE_SPACING = 160;
/** One creature per this many open-sea cells, at least one and at most MAX_SEA_CREATURES. */
const CELLS_PER_CREATURE = 4000;
const ATTEMPTS = 60;
/** Scale 0.7: a multiple of 0.05 within the symbol scale range. */
const SEA_CREATURE_SCALE = 0.7;

/**
 * The creatures to add for this grid, given the symbols already placed; [] when no open sea is
 * far enough from Land and the map frame.
 */
export function placeSeaCreatures(
  seed: number,
  grid: { columns: number; rows: number; terrain: Uint8Array },
  existing: readonly PlacedSymbol[],
): PlacedSymbol[] {
  const { columns, rows, terrain } = grid;
  const open = openSeaCells(terrain, columns, rows);
  if (open.length === 0) return [];
  const prng = createPrng(hash2(seed, SEA_CREATURE_SALT, 0));
  const count = Math.min(MAX_SEA_CREATURES, Math.max(1, Math.floor(open.length / CELLS_PER_CREATURE)));
  const creatures: PlacedSymbol[] = [];
  const near = (x: number, y: number, list: readonly PlacedSymbol[], spacing: number): boolean =>
    list.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < spacing * spacing);
  for (let attempt = 0; attempt < ATTEMPTS && creatures.length < count; attempt++) {
    // Two draws per attempt, so later attempts do not depend on earlier outcomes.
    const pick = prng.nextUint32() % open.length;
    const variant = prng.next();
    const cell = open[pick];
    const c = cell % columns;
    const x = (c + 0.5) * CELL_SIZE;
    const y = ((cell - c) / columns + 0.5) * CELL_SIZE;
    if (near(x, y, existing, SEA_CREATURE_SYMBOL_SPACING) || near(x, y, creatures, CREATURE_SPACING)) continue;
    const kind = SEA_CREATURE_KINDS[Math.floor(variant * SEA_CREATURE_KINDS.length)];
    creatures.push({ kind, x, y, scale: SEA_CREATURE_SCALE });
  }
  return creatures;
}

/** Sea cells at least SEA_CREATURE_LAND_CLEARANCE cells from every non-Sea cell and from the frame. */
function openSeaCells(terrain: Uint8Array, columns: number, rows: number): number[] {
  const d = SEA_CREATURE_LAND_CLEARANCE;
  if (columns <= 2 * d || rows <= 2 * d) return [];
  // Chebyshev distance to the nearest non-Sea cell by a separable two-pass row/column transform.
  const across = new Int32Array(columns * rows);
  const far = columns + rows;
  for (let r = 0; r < rows; r++) {
    let last = -far;
    for (let c = 0; c < columns; c++) {
      if (terrain[r * columns + c] !== TerrainCode.Sea) last = c;
      across[r * columns + c] = c - last;
    }
    last = 2 * far;
    for (let c = columns - 1; c >= 0; c--) {
      if (terrain[r * columns + c] !== TerrainCode.Sea) last = c;
      across[r * columns + c] = Math.min(across[r * columns + c], last - c);
    }
  }
  const out: number[] = [];
  for (let r = d; r < rows - d; r++) {
    for (let c = d; c < columns - d; c++) {
      let clear = true;
      for (let y = r - d + 1; y <= r + d - 1 && clear; y++) if (across[y * columns + c] < d) clear = false;
      if (clear) out.push(r * columns + c);
    }
  }
  return out;
}
