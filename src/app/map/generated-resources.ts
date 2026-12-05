import { BiomeCode, TerrainCode } from './catalog';
import type { ResourceAmount } from './generation-options';
import { CELL_SIZE } from './map-project';
import { createPrng, hash2, type Prng } from './prng';
import type { ResourceKind } from './resources';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from './symbols';

/**
 * Generated resources (options.resources): a few resource badges on the Resources layer, each on a
 * cell whose terrain suits it (wood in Forest, fish just off a coast …), spaced from each other and
 * from every generated symbol (and clear of settlement drawings). Pure TypeScript: no DOM, Angular, Konva or Worker globals. Uses its own
 * PRNG stream, so it never changes any other generated output.
 */

export const RESOURCE_SALT = 95;
/** Least distance, in map units, between two generated resources. */
export const RESOURCE_SPACING = 80;
/** Least distance, in map units, from the centre of any other generated symbol. */
export const RESOURCE_SYMBOL_SPACING = 24;
/**
 * Settlement and fortification art is much larger than a tree or a hill, so a resource keeps clear of
 * its drawing: half its design box at its scale, plus this margin, and never less than the spacing above.
 */
const SETTLEMENT_MARGIN = 8;
const SETTLEMENT_KINDS: ReadonlySet<string> = new Set(SYMBOL_CATEGORIES
  .filter((category) => category.id === 'settlements' || category.id === 'fortifications')
  .flatMap((category) => [...category.kinds]));
/** Inclusive resource counts of each amount for the reference map (about 1024 x 768 with its usual land). */
export const RESOURCE_COUNTS: Readonly<Record<Exclude<ResourceAmount, 'none'>, readonly [number, number]>> = {
  few: [4, 7],
  some: [8, 14],
  many: [15, 24],
};
/** The Land cells of the reference map: a 1024 x 768 map with the default 40% land, in 4-unit cells. */
const REFERENCE_LAND_CELLS = (1024 / CELL_SIZE) * (768 / CELL_SIZE) * 0.4;
/** At most this many resources on any map. */
const MAX_RESOURCES = 400;
/** Cells between a resource centre and the map frame, so the whole badge stays on the map. */
const EDGE_CELLS = 5;
const ATTEMPTS_PER_RESOURCE = 40;
/** How strongly each kind is preferred among the kinds with suitable cells. */
const WEIGHTS: Readonly<Record<ResourceKind, number>> = {
  'resource-wood': 10,
  'resource-stone': 8,
  'resource-iron': 7,
  'resource-coal': 5,
  'resource-gold': 3,
  'resource-diamond': 1.5,
  'resource-wheat': 9,
  'resource-rice': 5,
  'resource-fish': 8,
  'resource-salt': 4,
  'resource-grapes': 4,
  'resource-horses': 6,
};
const KINDS = Object.keys(WEIGHTS) as ResourceKind[];

export interface ResourceGrid {
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  readonly terrain: Uint8Array;
  readonly biome: Uint8Array;
  /** Non-zero on cells a river runs through (World generator); absent without rivers. */
  readonly riverCells?: Uint8Array;
}

/**
 * The resources for this grid, given the symbols already generated; [] for 'none' or when no cell
 * suits any resource.
 */
export function placeResources(
  seed: number,
  grid: ResourceGrid,
  existing: readonly PlacedSymbol[],
  amount: ResourceAmount,
): PlacedSymbol[] {
  if (amount === 'none') return [];
  const { columns, rows, terrain } = grid;
  if (columns <= 2 * EDGE_CELLS || rows <= 2 * EDGE_CELLS) return [];
  const candidates = suitableCells(grid);
  const kinds = KINDS.filter((kind) => candidates[kind].length > 0);
  if (kinds.length === 0) return [];
  let land = 0;
  for (let i = 0; i < terrain.length; i++) if (terrain[i] === TerrainCode.Land) land++;
  const prng = createPrng(hash2(seed, RESOURCE_SALT, 0));
  const [min, max] = RESOURCE_COUNTS[amount];
  const nominal = min + prng.next() * (max - min);
  const count = Math.min(MAX_RESOURCES, Math.max(1, Math.round(nominal * (land / REFERENCE_LAND_CELLS))));
  const weights = new Map(kinds.map((kind) => [kind, WEIGHTS[kind]]));
  const placed: PlacedSymbol[] = [];
  const near = (x: number, y: number, list: readonly PlacedSymbol[], spacing: number): boolean =>
    list.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < spacing * spacing);
  const clearance = (s: PlacedSymbol): number => SETTLEMENT_KINDS.has(s.kind)
    ? Math.max(RESOURCE_SYMBOL_SPACING, (SYMBOL_DESIGN_SIZE / 2) * s.scale + SETTLEMENT_MARGIN) : RESOURCE_SYMBOL_SPACING;
  const nearSymbol = (x: number, y: number): boolean =>
    existing.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < clearance(s) * clearance(s));
  for (let n = 0; n < count; n++) {
    const kind = pickKind(prng, weights);
    const cells = candidates[kind];
    for (let attempt = 0; attempt < ATTEMPTS_PER_RESOURCE; attempt++) {
      // Three draws per attempt, so later attempts do not depend on earlier outcomes.
      const cell = cells[prng.nextUint32() % cells.length];
      const jx = prng.next(), jy = prng.next();
      const c = cell % columns;
      const x = (c + 0.25 + jx * 0.5) * CELL_SIZE;
      const y = ((cell - c) / columns + 0.25 + jy * 0.5) * CELL_SIZE;
      if (near(x, y, placed, RESOURCE_SPACING) || nearSymbol(x, y)) continue;
      placed.push({ kind, x: round2(x), y: round2(y), scale: 1 });
      // Each placed kind becomes less likely, so a map shows a mix of resources.
      weights.set(kind, (weights.get(kind) ?? 0) / 2);
      break;
    }
  }
  return placed;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function pickKind(prng: Prng, weights: ReadonlyMap<ResourceKind, number>): ResourceKind {
  let total = 0;
  for (const weight of weights.values()) total += weight;
  let r = prng.next() * total;
  let last: ResourceKind = KINDS[0];
  for (const [kind, weight] of weights) {
    last = kind;
    if ((r -= weight) < 0) return kind;
  }
  return last;
}

/** Steps from every cell to the nearest cell matching `source` (4-neighbour), capped at `cap`. */
function distanceTo(grid: ResourceGrid, source: (i: number) => boolean, cap: number): Uint8Array {
  const { columns, rows } = grid;
  const cells = columns * rows;
  const distance = new Uint8Array(cells).fill(cap);
  const queue = new Int32Array(cells);
  let head = 0, tail = 0;
  for (let i = 0; i < cells; i++) {
    if (source(i)) {
      distance[i] = 0;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const next = distance[i] + 1;
    if (next >= cap) continue;
    const c = i % columns;
    for (let k = 0; k < 4; k++) {
      const j = k === 0 ? (c > 0 ? i - 1 : -1) : k === 1 ? (c < columns - 1 ? i + 1 : -1)
        : k === 2 ? i - columns : i + columns < cells ? i + columns : -1;
      if (j >= 0 && distance[j] > next) {
        distance[j] = next;
        queue[tail++] = j;
      }
    }
  }
  return distance;
}

/** The candidate cells of every kind, away from the map frame. */
function suitableCells(grid: ResourceGrid): Record<ResourceKind, number[]> {
  const { columns, rows, terrain, biome, riverCells } = grid;
  const toLand = distanceTo(grid, (i) => terrain[i] === TerrainCode.Land, 8);
  const toWater = distanceTo(grid, (i) => terrain[i] !== TerrainCode.Land || (riverCells?.[i] ?? 0) !== 0, 8);
  const toSea = distanceTo(grid, (i) => terrain[i] === TerrainCode.Sea, 8);
  const toSnow = distanceTo(grid, (i) => terrain[i] === TerrainCode.Land && biome[i] === BiomeCode.Snow, 8);
  const toRocky = distanceTo(grid, (i) => terrain[i] === TerrainCode.Land && (biome[i] === BiomeCode.Rocks || biome[i] === BiomeCode.Hills), 8);
  const out = Object.fromEntries(KINDS.map((kind) => [kind, [] as number[]])) as Record<ResourceKind, number[]>;
  const warmRow = Math.floor(rows * 0.35);
  for (let r = EDGE_CELLS; r < rows - EDGE_CELLS; r++) {
    for (let c = EDGE_CELLS; c < columns - EDGE_CELLS; c++) {
      const i = r * columns + c;
      if (terrain[i] !== TerrainCode.Land) {
        // Fish: open water just off a coast, so the badge sits on the water.
        if (toLand[i] >= 3 && toLand[i] <= 5) out['resource-fish'].push(i);
        continue;
      }
      const b = biome[i];
      const plain = b === BiomeCode.Grass || b === BiomeCode.None;
      const rocky = b === BiomeCode.Rocks || b === BiomeCode.Hills;
      if (b === BiomeCode.Forest) out['resource-wood'].push(i);
      if (rocky) {
        out['resource-stone'].push(i);
        out['resource-iron'].push(i);
        out['resource-gold'].push(i);
      }
      if (b === BiomeCode.Hills) out['resource-coal'].push(i);
      if (b === BiomeCode.Rocks || (b === BiomeCode.Snow && toRocky[i] <= 2) || (rocky && toSnow[i] <= 2)) out['resource-diamond'].push(i);
      if (plain) {
        out['resource-wheat'].push(i);
        out['resource-horses'].push(i);
      }
      if (b === BiomeCode.Swamp || (plain && toWater[i] <= 2)) out['resource-rice'].push(i);
      if (b === BiomeCode.Sand || (toSea[i] >= 2 && toSea[i] <= 3 && b !== BiomeCode.Snow)) out['resource-salt'].push(i);
      if ((b === BiomeCode.Grass || b === BiomeCode.Hills) && r >= warmRow && toSnow[i] >= 8) out['resource-grapes'].push(i);
    }
  }
  return out;
}
