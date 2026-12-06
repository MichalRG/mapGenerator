import { BiomeCode, TerrainCode } from './catalog';
import type { ResourceAmount } from './generation-options';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { createPrng, hash2, type Prng } from './prng';
import type { ResourceKind } from './resources';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from './symbols';

/**
 * Generated resources (options.resources): a few resource badges on the Resources layer, each where
 * the terrain under its whole badge and the mountains and hills around suit it (gold among mountains,
 * wood in forest, wheat on open plains, fish just off a coast …), spaced from each other and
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
  'resource-gold': 2,
  'resource-diamond': 1,
  'resource-wheat': 9,
  'resource-rice': 5,
  'resource-fish': 8,
  'resource-salt': 4,
  'resource-grapes': 4,
  'resource-horses': 6,
  'resource-pigs': 5,
  'resource-cattle': 6,
  'resource-sheep': 6,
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
  /** The World climate has a cold north: no rice in the top third of the map. */
  readonly coldNorth?: boolean;
}

/** Ring around a settlement centre, in map units, where its resources go ('settlements' placement). */
export const SETTLEMENT_RESOURCE_MIN_DISTANCE = 40;
export const SETTLEMENT_RESOURCE_MAX_DISTANCE = 150;
/** Resources per settlement for each amount: [smaller settlements, cities and castle towns]. */
export const SETTLEMENT_RESOURCE_COUNTS: Readonly<Record<Exclude<ResourceAmount, 'none'>, readonly [number, number]>> = {
  few: [1, 1],
  some: [1, 2],
  many: [2, 3],
};

/** A generated settlement for the 'settlements' placement; `large` for cities and castle towns. */
export interface ResourceSettlement extends Point {
  readonly large: boolean;
}

/** The resource count of an amount for this grid: the amount's range scaled by the Land area. */
function resourceCount(prng: Prng, terrain: Uint8Array, amount: Exclude<ResourceAmount, 'none'>): number {
  let land = 0;
  for (let i = 0; i < terrain.length; i++) if (terrain[i] === TerrainCode.Land) land++;
  const [min, max] = RESOURCE_COUNTS[amount];
  const nominal = min + prng.next() * (max - min);
  return Math.min(MAX_RESOURCES, Math.max(1, Math.round(nominal * (land / REFERENCE_LAND_CELLS))));
}

function symbolClearance(s: PlacedSymbol): number {
  return SETTLEMENT_KINDS.has(s.kind)
    ? Math.max(RESOURCE_SYMBOL_SPACING, (SYMBOL_DESIGN_SIZE / 2) * s.scale + SETTLEMENT_MARGIN) : RESOURCE_SYMBOL_SPACING;
}

/**
 * The resources around the settlements (listed largest first): each gets SETTLEMENT_RESOURCE_COUNTS
 * of the amount (the upper value for `large` ones; 'few' only for as many settlements as the map's
 * Few count), in the ring SETTLEMENT_RESOURCE_MIN_DISTANCE to SETTLEMENT_RESOURCE_MAX_DISTANCE around
 * it, on cells suiting the kind, with the same spacing as the whole-map placement and a different kind
 * for each resource of one settlement while the terrain around offers one. [] for 'none' or without
 * settlements.
 */
export function placeSettlementResources(
  seed: number,
  grid: ResourceGrid,
  existing: readonly PlacedSymbol[],
  amount: ResourceAmount,
  settlements: readonly ResourceSettlement[],
): PlacedSymbol[] {
  if (amount === 'none' || settlements.length === 0) return [];
  const { columns, rows } = grid;
  if (columns <= 2 * EDGE_CELLS || rows <= 2 * EDGE_CELLS) return [];
  const candidates = suitableCells(grid, existing);
  const masks = new Uint16Array(columns * rows);
  KINDS.forEach((kind, bit) => { for (const cell of candidates[kind]) masks[cell] |= 1 << bit; });
  // Wheat and cattle cells near a river are listed more than once (see suitableCells); keep that preference in the rings.
  const riverCopies = new Map(RIVER_KINDS.map((kind) => {
    const copies = new Uint8Array(columns * rows);
    for (const cell of candidates[kind]) copies[cell]++;
    return [kind, copies] as const;
  }));
  const prng = createPrng(hash2(seed, RESOURCE_SALT, 1));
  const towns = amount === 'few' ? settlements.slice(0, resourceCount(prng, grid.terrain, 'few')) : settlements;
  const [smaller, larger] = SETTLEMENT_RESOURCE_COUNTS[amount];
  const placed: PlacedSymbol[] = [];
  const inner = SETTLEMENT_RESOURCE_MIN_DISTANCE, outer = SETTLEMENT_RESOURCE_MAX_DISTANCE;
  const near = (x: number, y: number): boolean =>
    placed.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < RESOURCE_SPACING * RESOURCE_SPACING) ||
    existing.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < symbolClearance(s) * symbolClearance(s));
  for (const town of towns) {
    if (placed.length >= MAX_RESOURCES) break;
    const ring = new Map<ResourceKind, number[]>();
    const reach = Math.ceil(outer / CELL_SIZE) + 1;
    const tc = Math.floor(town.x / CELL_SIZE), tr = Math.floor(town.y / CELL_SIZE);
    for (let r = Math.max(0, tr - reach); r <= Math.min(rows - 1, tr + reach); r++) {
      for (let c = Math.max(0, tc - reach); c <= Math.min(columns - 1, tc + reach); c++) {
        const mask = masks[r * columns + c];
        if (mask === 0) continue;
        const dx = (c + 0.5) * CELL_SIZE - town.x, dy = (r + 0.5) * CELL_SIZE - town.y;
        const d = dx * dx + dy * dy;
        if (d < inner * inner || d > outer * outer) continue;
        KINDS.forEach((kind, bit) => {
          if (mask & (1 << bit)) {
            const cell = r * columns + c;
            const copies = riverCopies.get(kind)?.[cell] ?? 1;
            let list = ring.get(kind);
            if (!list) ring.set(kind, (list = []));
            for (let k = 0; k < copies; k++) list.push(cell);
          }
        });
      }
    }
    // Kinds in KINDS order, so the weighted pick does not depend on the scan order above.
    const weights = new Map(KINDS.filter((kind) => ring.has(kind)).map((kind) => [kind, WEIGHTS[kind]]));
    let wanted = town.large ? larger : smaller;
    let repeats = false;
    while (wanted > 0 && placed.length < MAX_RESOURCES) {
      if (weights.size === 0) {
        // Every kind around was tried once: a settlement with one kind of terrain repeats it.
        if (repeats) break;
        repeats = true;
        for (const kind of KINDS) if (ring.has(kind)) weights.set(kind, WEIGHTS[kind]);
        if (weights.size === 0) break;
      }
      const kind = pickKind(prng, weights);
      // Each kind once per settlement before any repeats, so each settlement shows a mix.
      weights.delete(kind);
      const cells = ring.get(kind)!;
      for (let attempt = 0; attempt < ATTEMPTS_PER_RESOURCE; attempt++) {
        const cell = cells[prng.nextUint32() % cells.length];
        const jx = prng.next(), jy = prng.next();
        const c = cell % columns;
        const x = (c + 0.25 + jx * 0.5) * CELL_SIZE;
        const y = ((cell - c) / columns + 0.25 + jy * 0.5) * CELL_SIZE;
        const d = (x - town.x) * (x - town.x) + (y - town.y) * (y - town.y);
        if (d < inner * inner || d > outer * outer || near(x, y)) continue;
        placed.push({ kind, x: round2(x), y: round2(y), scale: 1 });
        wanted--;
        break;
      }
    }
  }
  return placed;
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
  const candidates = suitableCells(grid, existing);
  const kinds = KINDS.filter((kind) => candidates[kind].length > 0);
  if (kinds.length === 0) return [];
  const prng = createPrng(hash2(seed, RESOURCE_SALT, 0));
  const count = resourceCount(prng, terrain, amount);
  const weights = new Map(kinds.map((kind) => [kind, WEIGHTS[kind]]));
  const placed: PlacedSymbol[] = [];
  const near = (x: number, y: number, list: readonly PlacedSymbol[], spacing: number): boolean =>
    list.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) < spacing * spacing);
  const clearance = symbolClearance;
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


/** Generated mountain-type symbols: near two of them is mountain area. */
export const MOUNTAIN_SYMBOL_KINDS: ReadonlySet<string> = new Set(['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak',
  'blended-peak', 'blended-range', 'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge', 'iso-peak', 'iso-snowy-peak', 'iso-range',
  'iso-peak-outlined', 'iso-snowy-peak-outlined', 'iso-range-outlined']);
/** Generated hill symbols: near one of them is hill area. */
export const HILL_SYMBOL_KINDS: ReadonlySet<string> = new Set(['hill', 'foothills', 'iso-hill', 'iso-foothills', 'iso-hill-outlined', 'iso-foothills-outlined']);
/** Cells from a candidate cell to the edge of its footprint: the badge (about 26 units) covers 7 x 7 cells. */
export const FOOTPRINT_REACH = 3;
/** The kinds that prefer river plains: wheat and cattle. */
const RIVER_KINDS: readonly ResourceKind[] = ['resource-wheat', 'resource-cattle'];
/** Cells from a candidate cell where a river makes wheat and cattle more likely. */
const RIVER_REACH = 6;
/** How many times a wheat or cattle cell near a river is listed, so they prefer river plains without needing them. */
const RIVER_COPIES = 4;
/**
 * A badge lies up to 1.42 units from its cell centre, so symbol distances are judged with this slack:
 * "within" a radius means within the radius less the slack of the cell centre, "beyond" it means
 * beyond the radius plus the slack, and every rule holds at the badge itself.
 */
const SLACK = 2;

/** For every cell, how many of the points lie within `radius` map units of its centre. */
function pointCounts(grid: ResourceGrid, points: readonly Point[], radius: number): Uint16Array {
  const { columns, rows } = grid;
  const counts = new Uint16Array(columns * rows);
  const reach = Math.ceil(radius / CELL_SIZE) + 1;
  for (const p of points) {
    const pc = Math.floor(p.x / CELL_SIZE), pr = Math.floor(p.y / CELL_SIZE);
    for (let r = Math.max(0, pr - reach); r <= Math.min(rows - 1, pr + reach); r++) {
      const dy = (r + 0.5) * CELL_SIZE - p.y;
      for (let c = Math.max(0, pc - reach); c <= Math.min(columns - 1, pc + reach); c++) {
        const dx = (c + 0.5) * CELL_SIZE - p.x;
        if (dx * dx + dy * dy <= radius * radius) counts[r * columns + c]++;
      }
    }
  }
  return counts;
}

/** Summed-area table of a cell flag, so any box count costs four lookups. */
function integral(grid: ResourceGrid, flag: (i: number) => boolean): Int32Array {
  const { columns, rows } = grid;
  const sums = new Int32Array((columns + 1) * (rows + 1));
  for (let r = 0; r < rows; r++) {
    let row = 0;
    for (let c = 0; c < columns; c++) {
      if (flag(r * columns + c)) row++;
      sums[(r + 1) * (columns + 1) + c + 1] = sums[r * (columns + 1) + c + 1] + row;
    }
  }
  return sums;
}

/** The count in the box of `reach` cells around (c, r), clipped to the map. */
function boxSum(grid: ResourceGrid, sums: Int32Array, c: number, r: number, reach: number): number {
  const w = grid.columns + 1;
  const c0 = Math.max(0, c - reach), r0 = Math.max(0, r - reach);
  const c1 = Math.min(grid.columns, c + reach + 1), r1 = Math.min(grid.rows, r + reach + 1);
  return sums[r1 * w + c1] - sums[r0 * w + c1] - sums[r1 * w + c0] + sums[r0 * w + c0];
}

/**
 * The candidate cells of every kind, away from the map frame, judged by the whole badge footprint (the
 * 7 x 7 cells around the cell) and by the generated mountain and hill symbols near it. Wheat and cattle
 * cells near a river are listed RIVER_COPIES times.
 */
function suitableCells(grid: ResourceGrid, existing: readonly PlacedSymbol[]): Record<ResourceKind, number[]> {
  const { columns, rows, terrain, biome, riverCells } = grid;
  const land = (i: number): boolean => terrain[i] === TerrainCode.Land;
  const toLand = distanceTo(grid, land, 8);
  const toSnow = distanceTo(grid, (i) => land(i) && biome[i] === BiomeCode.Snow, 17);
  const mountains = existing.filter((s) => MOUNTAIN_SYMBOL_KINDS.has(s.kind));
  const mountainsIn56 = pointCounts(grid, mountains, 56 - SLACK);
  const mountainsNear56 = pointCounts(grid, mountains, 56 + SLACK);
  const mountainsNear60 = pointCounts(grid, mountains, 60 + SLACK);
  const mountainsIn64 = pointCounts(grid, mountains, 64 - SLACK);
  const mountainsIn90 = pointCounts(grid, mountains, 90 - SLACK);
  const snowyPeaksIn64 = pointCounts(grid, mountains.filter((s) => s.kind === 'snowy-peak' || s.kind === 'iso-snowy-peak'), 64 - SLACK);
  const hillsIn48 = pointCounts(grid, existing.filter((s) => HILL_SYMBOL_KINDS.has(s.kind)), 48 - SLACK);
  const biomeSums = (...codes: number[]): Int32Array => integral(grid, (i) => land(i) && codes.includes(biome[i]));
  const sums = {
    water: integral(grid, (i) => !land(i)),
    wet: integral(grid, (i) => !land(i) || (riverCells?.[i] ?? 0) !== 0),
    river: integral(grid, (i) => land(i) && (riverCells?.[i] ?? 0) !== 0),
    plain: biomeSums(BiomeCode.Grass, BiomeCode.None),
    forest: biomeSums(BiomeCode.Forest),
    swamp: biomeSums(BiomeCode.Swamp),
    sand: biomeSums(BiomeCode.Sand),
    rocks: biomeSums(BiomeCode.Rocks),
    snow: biomeSums(BiomeCode.Snow),
    hills: biomeSums(BiomeCode.Hills),
  };
  const out = Object.fromEntries(KINDS.map((kind) => [kind, [] as number[]])) as Record<ResourceKind, number[]>;
  const coldRows = grid.coldNorth ? Math.ceil(rows / 3) : 0;
  const warmRow = Math.ceil(rows / 2);
  for (let r = EDGE_CELLS; r < rows - EDGE_CELLS; r++) {
    for (let c = EDGE_CELLS; c < columns - EDGE_CELLS; c++) {
      const i = r * columns + c;
      if (!land(i)) {
        // Fish: open water just off a coast, so the badge sits on the water.
        if (toLand[i] >= 3 && toLand[i] <= 5) out['resource-fish'].push(i);
        continue;
      }
      const at = (table: Int32Array): number => boxSum(grid, table, c, r, FOOTPRINT_REACH);
      const total = (2 * FOOTPRINT_REACH + 1) ** 2;
      const water = at(sums.water) / total, wet = at(sums.wet) / total;
      const plain = at(sums.plain) / total, forest = at(sums.forest) / total, swamp = at(sums.swamp) / total;
      const sand = at(sums.sand) / total, rocks = at(sums.rocks) / total, snow = at(sums.snow) / total;
      const hills = at(sums.hills) / total;
      const mountainArea = mountainsIn56[i] >= 2 || rocks + snow >= 0.5;
      const clearOfMountains = mountainsNear56[i] < 2 && rocks + snow < 0.5;
      const hillArea = hillsIn48[i] >= 1 || hills >= 0.5;
      const dry = water < 0.3;
      if (dry) {
        if (mountainArea && water === 0 && swamp + forest < 0.5) out['resource-gold'].push(i);
        // Snow within 15 steps lies within 60 units of the cell centre.
        if (mountainArea && (mountainsIn64[i] >= 3 || snowyPeaksIn64[i] >= 1 || toSnow[i] <= 15)) out['resource-diamond'].push(i);
        if (mountainArea || hillArea) out['resource-iron'].push(i);
        if (mountainArea || hillArea || rocks + hills >= 0.5) out['resource-stone'].push(i);
        if ((hillArea || (mountainsNear56[i] === 0 && mountainsIn90[i] >= 1)) && snow < 0.5) out['resource-coal'].push(i);
        if (forest >= 0.7) out['resource-wood'].push(i);
        if (plain >= 0.7 && forest + swamp <= 0.15 && clearOfMountains) {
          // Wheat and cattle share the lush-plain rule.
          const copies = boxSum(grid, sums.river, c, r, RIVER_REACH) > 0 ? RIVER_COPIES : 1;
          for (const kind of RIVER_KINDS) for (let k = 0; k < copies; k++) out[kind].push(i);
        }
        if (plain >= 0.75 && forest <= 0.1 && mountainsNear60[i] === 0) out['resource-horses'].push(i);
        if (plain + hills >= 0.7 && swamp === 0 && clearOfMountains) out['resource-sheep'].push(i);
        // Forest edge: pasture with woodland, the woodland and not marsh making the rest.
        if (plain >= 0.5 && forest >= 0.15 && forest <= 0.5 && swamp < forest) out['resource-pigs'].push(i);
        // 12 or more steps from Snow is more than 8 cells away in any direction.
        if (plain + hills >= 0.7 && swamp === 0 && forest <= 0.15 && r >= warmRow && toSnow[i] >= 12 && clearOfMountains) {
          out['resource-grapes'].push(i);
        }
      }
      // Rice and salt may sit on a shore, but the badge stays mostly on land.
      const shore = water < 0.5;
      const plainCell = biome[i] === BiomeCode.Grass || biome[i] === BiomeCode.None;
      if (((dry && swamp >= 0.4) || (shore && plainCell && plain >= 0.5 && wet >= 0.15)) && r >= coldRows && toSnow[i] > FOOTPRINT_REACH) {
        out['resource-rice'].push(i);
      }
      if ((dry && sand >= 0.5) || (shore && sand >= 0.1 && water >= 0.15)) out['resource-salt'].push(i);
    }
  }
  return out;
}
