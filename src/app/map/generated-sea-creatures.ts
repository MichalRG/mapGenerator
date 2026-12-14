import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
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
  grid: SeaGrid,
  existing: readonly PlacedSymbol[],
): PlacedSymbol[] {
  const open = openSeaCells(grid, SEA_CREATURE_LAND_CLEARANCE);
  const count = Math.min(MAX_SEA_CREATURES, Math.max(1, Math.floor(open.length / CELLS_PER_CREATURE)));
  return placeOpenSeaSymbols(hash2(seed, SEA_CREATURE_SALT, 0), grid.columns, open, existing, {
    count, kinds: SEA_CREATURE_KINDS, scale: SEA_CREATURE_SCALE,
  });
}

interface SeaGrid {
  columns: number;
  rows: number;
  terrain: Uint8Array;
}

export function placePirateShips(seed: number, grid: SeaGrid, existing: readonly PlacedSymbol[]): PlacedSymbol[] {
  return placeOpenSeaSymbols(hash2(seed, 152, 0), grid.columns, openSeaCells(grid, 9, 17), existing, {
    count: 2 + hash2(seed, 152, 1) % 2, kinds: ['pirate-ship'], scale: 0.95,
  });
}

export function placeSeaWaves(seed: number, grid: SeaGrid, existing: readonly PlacedSymbol[]): PlacedSymbol[] {
  if (hash2(seed, 154, 0) % 5 === 0) return [];
  return placeOpenSeaSymbols(hash2(seed, 154, 1), grid.columns, openSeaCells(grid, 7, 17), existing, {
    count: 4 + hash2(seed, 154, 2) % 6, kinds: ['sea-waves'], scale: 0.85, spacing: 110,
  });
}

export function findCoveEncounter(
  seed: number, grid: SeaGrid, harbour: Point, existing: readonly PlacedSymbol[],
): (Point & { creature: 'kraken' | 'leviathan' }) | undefined {
  const rng = createPrng(hash2(seed, 155, 0));
  if (rng.next() >= 0.3) return undefined;
  const creature = rng.next() < 0.5 ? 'kraken' : 'leviathan';
  const candidates = openSeaCells(grid, 15, 20).map((cell) => seaPoint(cell, grid.columns))
    .filter((point) => {
      const distance = Math.hypot(point.x - harbour.x, point.y - harbour.y);
      return distance >= 125 && distance <= 275;
    });
  if (!candidates.length) return undefined;
  const start = rng.nextUint32() % candidates.length;
  for (let i = 0; i < candidates.length; i++) {
    const point = candidates[(start + i) % candidates.length];
    if (existing.every((symbol) => Math.hypot(symbol.x - point.x, symbol.y - point.y) >= 55 + 21 * symbol.scale))
      return { creature, ...point };
  }
  return undefined;
}

function seaPoint(cell: number, columns: number): Point {
  return { x: (cell % columns + 0.5) * CELL_SIZE, y: (Math.floor(cell / columns) + 0.5) * CELL_SIZE };
}

function placeOpenSeaSymbols(
  seed: number, columns: number, open: readonly number[], existing: readonly PlacedSymbol[],
  { count, kinds, scale, spacing = CREATURE_SPACING }:
    { count: number; kinds: readonly SymbolKind[]; scale: number; spacing?: number },
): PlacedSymbol[] {
  if (!open.length) return [];
  const prng = createPrng(seed);
  const placed: PlacedSymbol[] = [];
  const near = (x: number, y: number, list: readonly PlacedSymbol[], spacing: number): boolean =>
    list.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < spacing * spacing);
  for (let attempt = 0; attempt < ATTEMPTS && placed.length < count; attempt++) {
    // Two draws per attempt, so later attempts do not depend on earlier outcomes.
    const pick = prng.nextUint32() % open.length;
    const variant = prng.next();
    const { x, y } = seaPoint(open[pick], columns);
    if (near(x, y, existing, SEA_CREATURE_SYMBOL_SPACING) || near(x, y, placed, spacing)) continue;
    placed.push({ kind: kinds[Math.floor(variant * kinds.length)], x, y, scale });
  }
  return placed;
}

/** Sea cells with the required clearance from land and the map frame. */
export function openSeaCells({ terrain, columns, rows }: SeaGrid, d: number, frame = d): number[] {
  if (columns <= 2 * frame || rows <= 2 * frame) return [];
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
  for (let r = frame; r < rows - frame; r++) {
    for (let c = frame; c < columns - frame; c++) {
      let clear = true;
      for (let y = r - d + 1; y <= r + d - 1 && clear; y++) if (across[y * columns + c] < d) clear = false;
      if (clear) out.push(r * columns + c);
    }
  }
  return out;
}
