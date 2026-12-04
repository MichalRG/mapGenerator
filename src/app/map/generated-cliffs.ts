import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import type { Cliffs } from './generation-options';
import { CELL_SIZE } from './map-project';
import { DEFAULT_CLIFF_WIDTH, type GeneratedCliff } from './paths';
import { createPrng, hash2, type Prng } from './prng';

/**
 * Generated Cliff paths: coastal cliffs along high coastline runs (the drop faces the sea) and inland
 * escarpments along strong elevation steps at the edges of Hills and Rocks (the drop faces the lower
 * side). Pure TypeScript: no DOM, Angular, Konva or Worker globals. Uses its own PRNG stream, so it
 * never changes any other generated output; the same inputs always give the same cliffs.
 */

export const CLIFF_SEED_SALT = 91;
/** Smoothed cliff length bounds, in map units. */
export const MIN_GENERATED_CLIFF_LENGTH = 60;
export const MAX_GENERATED_CLIFF_LENGTH = 260;
/** Cells within this Chebyshev distance of a river or road cell never carry a cliff. */
export const CLIFF_PATH_CLEARANCE = 3;
/** Cells within this Chebyshev distance of a settlement site never carry a cliff. */
export const CLIFF_SETTLEMENT_CLEARANCE = 4;
/** Cliff counts for a 1024 × 768 map, scaled with the map area. */
export const CLIFF_COUNT_RANGES: Readonly<Record<Exclude<Cliffs, 'none'>, readonly [number, number]>> = {
  few: [2, 4],
  some: [5, 8],
  many: [9, 14],
};
const REFERENCE_AREA = 1024 * 768;
const MAX_GENERATED_CLIFFS = 200;
/** Cells kept clear along the map frame. */
const EDGE_MARGIN = 2;
/** Cells around an accepted cliff where no other cliff may start or run. */
const CLIFF_SPACING = 4;
/** The top share of coastal Land heights that may become coastal cliffs. */
const COAST_SHARE = 0.35;
/** The top share of hill-edge elevation steps that may become escarpments. */
const STEP_SHARE = 0.5;
/** Raw (cell-centre) walks aim for this least length, so the smoothed curve stays above the minimum. */
const MIN_RAW_LENGTH = 72;
/** A control point every this many chain cells. */
const SAMPLE_CELLS = 3;
const ELEVATION_LEVELS = 65536;
const COAST = 1;
const INLAND = 2;
const DIAGONAL = Math.SQRT1_2;
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1],
];

export interface CliffGrid {
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  readonly terrain: Uint8Array;
  readonly biome: Uint8Array;
  /** Quantized elevation (0..65535) per cell. */
  readonly elevation: Uint16Array;
}

export interface CliffObstacles {
  /** Generated rivers and roads; cliffs keep CLIFF_PATH_CLEARANCE cells away from them. */
  readonly paths?: readonly { readonly points: readonly Point[] }[];
  /** Settlement sites; cliffs keep CLIFF_SETTLEMENT_CLEARANCE cells away from them. */
  readonly sites?: readonly Point[];
}

/**
 * Up to `capacity` cliffs for the requested amount; [] for 'none', no capacity or no candidates.
 * Never throws for a consistent grid.
 */
export function generateCliffs(
  seed: number,
  grid: CliffGrid,
  amount: Cliffs,
  obstacles: CliffObstacles,
  capacity: number,
): GeneratedCliff[] {
  if (amount === 'none' || capacity <= 0) return [];
  const { columns, rows, width, height } = grid;
  if (columns < 2 * EDGE_MARGIN + 3 || rows < 2 * EDGE_MARGIN + 3) return [];
  const prng = createPrng(hash2(seed, CLIFF_SEED_SALT, 0));
  const [lo, hi] = CLIFF_COUNT_RANGES[amount];
  const base = lo + Math.floor(prng.next() * (hi - lo + 1));
  const target = Math.min(capacity, MAX_GENERATED_CLIFFS, Math.max(1, Math.round((base * width * height) / REFERENCE_AREA)));

  const blocked = blockedCells(grid, obstacles);
  const fields: CandidateFields = {
    kind: new Uint8Array(columns * rows),
    score: new Uint16Array(columns * rows),
    downX: new Int8Array(columns * rows),
    downY: new Int8Array(columns * rows),
    acceptLevel: [0, 0, 0],
  };
  const { kind, score, downX, downY } = fields;
  const coast = findCoastalCandidates(grid, blocked, fields);
  const inland = findInlandCandidates(grid, blocked, fields);
  shuffle(coast, prng);
  shuffle(inland, prng);

  const used = new Uint8Array(columns * rows);
  const stamps = new Int32Array(columns * rows);
  const walker: Walker = { grid, kind, used, stamps, stamp: 0 };
  const cliffs: GeneratedCliff[] = [];
  const lists = [coast, inland];
  const next = [0, 0];
  let turn = 0;
  while (cliffs.length < target) {
    if (next[turn] >= lists[turn].length) turn = 1 - turn;
    if (next[turn] >= lists[turn].length) break;
    const start = lists[turn][next[turn]++];
    turn = 1 - turn;
    if (used[start]) continue;
    const maxLength = MIN_RAW_LENGTH + prng.next() * (MAX_GENERATED_CLIFF_LENGTH - MIN_RAW_LENGTH);
    const chain = traceChain(walker, start, maxLength);
    let total = 0;
    for (const cell of chain) total += score[cell];
    const high = total >= fields.acceptLevel[kind[start]] * chain.length;
    const cliff = high && chain.length >= 3 ? chainToCliff(chain, columns, downX, downY) : null;
    if (!cliff) {
      for (const cell of chain) used[cell] = 1;
      continue;
    }
    for (const cell of chain) markAround(used, cell, columns, rows, CLIFF_SPACING);
    cliffs.push(cliff);
  }
  return cliffs;
}

interface CandidateFields {
  /** 0, COAST or INLAND per cell: the cells a cliff of that kind may run along. */
  readonly kind: Uint8Array;
  /** The coastal height or the inland elevation step per walkable cell. */
  readonly score: Uint16Array;
  readonly downX: Int8Array;
  readonly downY: Int8Array;
  /** The least mean score of a kept run, by kind. */
  readonly acceptLevel: number[];
}

interface Walker {
  readonly grid: CliffGrid;
  readonly kind: Uint8Array;
  readonly used: Uint8Array;
  readonly stamps: Int32Array;
  stamp: number;
}

/** Cells near the frame, near rivers and roads, and near settlement sites. */
function blockedCells(grid: CliffGrid, obstacles: CliffObstacles): Uint8Array {
  const { columns, rows } = grid;
  const cells = columns * rows;
  const nearPaths = new Uint8Array(cells);
  for (const path of obstacles.paths ?? []) {
    const points = path.points;
    for (let k = 0; k < points.length; k++) {
      const a = points[k];
      const b = points[Math.min(points.length - 1, k + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / (CELL_SIZE / 2)));
      for (let s = 0; s <= steps; s++) {
        nearPaths[cellAt(a.x + (dx * s) / steps, a.y + (dy * s) / steps, columns, rows)] = 1;
      }
    }
  }
  const blocked = dilate(nearPaths, columns, rows, CLIFF_PATH_CLEARANCE);
  for (const site of obstacles.sites ?? []) {
    markAround(blocked, cellAt(site.x, site.y, columns, rows), columns, rows, CLIFF_SETTLEMENT_CLEARANCE);
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (c < EDGE_MARGIN || r < EDGE_MARGIN || c >= columns - EDGE_MARGIN || r >= rows - EDGE_MARGIN) {
        blocked[r * columns + c] = 1;
      }
    }
  }
  return blocked;
}

function cellAt(x: number, y: number, columns: number, rows: number): number {
  const c = Math.min(columns - 1, Math.max(0, Math.floor(x / CELL_SIZE)));
  const r = Math.min(rows - 1, Math.max(0, Math.floor(y / CELL_SIZE)));
  return r * columns + c;
}

/** Chebyshev dilation of a 0/1 mask by `radius` cells (separable: rows, then columns). */
function dilate(mask: Uint8Array, columns: number, rows: number, radius: number): Uint8Array {
  const across = new Uint8Array(mask.length);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (!mask[r * columns + c]) continue;
      for (let x = Math.max(0, c - radius); x <= Math.min(columns - 1, c + radius); x++) across[r * columns + x] = 1;
    }
  }
  const out = new Uint8Array(mask.length);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      if (!across[r * columns + c]) continue;
      for (let y = Math.max(0, r - radius); y <= Math.min(rows - 1, r + radius); y++) out[y * columns + c] = 1;
    }
  }
  return out;
}

function markAround(mask: Uint8Array, cell: number, columns: number, rows: number, radius: number): void {
  const c = cell % columns;
  const r = (cell - c) / columns;
  for (let y = Math.max(0, r - radius); y <= Math.min(rows - 1, r + radius); y++) {
    for (let x = Math.max(0, c - radius); x <= Math.min(columns - 1, c + radius); x++) mask[y * columns + x] = 1;
  }
}

/** Lowest level L such that the values at or above L hold at most `share` of `total`. */
function levelForTopShare(histogram: Uint32Array, total: number, share: number): number {
  const limit = share * total;
  let above = 0;
  for (let level = histogram.length - 1; level >= 0; level--) {
    above += histogram[level];
    if (above > limit) return level + 1;
  }
  return 0;
}

function touchesSea4(terrain: Uint8Array, i: number, c: number, columns: number, rows: number): boolean {
  return (
    (c > 0 && terrain[i - 1] === TerrainCode.Sea) ||
    (c < columns - 1 && terrain[i + 1] === TerrainCode.Sea) ||
    (i >= columns && terrain[i - columns] === TerrainCode.Sea) ||
    (i < (rows - 1) * columns && terrain[i + columns] === TerrainCode.Sea)
  );
}

/**
 * Every unblocked Land cell touching Sea is walkable (its drop points to the sea); the cells in the top
 * COAST_SHARE of coastal heights are the starts, and a run is kept when its mean height reaches the
 * coastal median, so cliffs follow high coastline runs without breaking at every dip.
 */
function findCoastalCandidates(grid: CliffGrid, blocked: Uint8Array, fields: CandidateFields): number[] {
  const { columns, rows, terrain, elevation } = grid;
  const { kind, score, downX, downY } = fields;
  const histogram = new Uint32Array(ELEVATION_LEVELS);
  let coastal = 0;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TerrainCode.Land || !touchesSea4(terrain, i, i % columns, columns, rows)) continue;
    histogram[elevation[i]]++;
    coastal++;
  }
  if (coastal === 0) return [];
  const startLevel = levelForTopShare(histogram, coastal, COAST_SHARE);
  fields.acceptLevel[COAST] = levelForTopShare(histogram, coastal, 0.5);
  const out: number[] = [];
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TerrainCode.Land || blocked[i]) continue;
    const c = i % columns;
    if (!touchesSea4(terrain, i, c, columns, rows)) continue;
    let dx = 0;
    let dy = 0;
    for (const [ox, oy] of DIRECTIONS) {
      if (terrain[i + oy * columns + ox] === TerrainCode.Sea) {
        dx += ox;
        dy += oy;
      }
    }
    if (dx === 0 && dy === 0) continue;
    kind[i] = COAST;
    score[i] = elevation[i];
    downX[i] = dx;
    downY[i] = dy;
    if (elevation[i] >= startLevel) out.push(i);
  }
  return out;
}

function isHighland(biome: number): boolean {
  return biome === BiomeCode.Hills || biome === BiomeCode.Rocks || biome === BiomeCode.Snow;
}

/**
 * Inland Hills and Rocks cells next to lower non-highland Land are walkable (their drop points to the
 * lower neighbours); the cells in the top STEP_SHARE of those elevation steps are the starts, and a
 * run is kept when its mean step reaches the median step.
 */
function findInlandCandidates(grid: CliffGrid, blocked: Uint8Array, fields: CandidateFields): number[] {
  const { columns, rows, terrain, biome, elevation } = grid;
  const { kind, score, downX, downY } = fields;
  const histogram = new Uint32Array(ELEVATION_LEVELS);
  const edges: number[] = [];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < columns - 1; c++) {
      const i = r * columns + c;
      if (terrain[i] !== TerrainCode.Land || (biome[i] !== BiomeCode.Hills && biome[i] !== BiomeCode.Rocks)) continue;
      if (touchesSea4(terrain, i, c, columns, rows)) continue;
      let lowest = elevation[i];
      let dx = 0;
      let dy = 0;
      for (let d = 0; d < 4; d++) {
        const [ox, oy] = DIRECTIONS[d];
        const j = i + oy * columns + ox;
        if (terrain[j] !== TerrainCode.Land || isHighland(biome[j]) || elevation[j] >= elevation[i]) continue;
        lowest = Math.min(lowest, elevation[j]);
        dx += ox;
        dy += oy;
      }
      if (lowest >= elevation[i] || (dx === 0 && dy === 0)) continue;
      histogram[elevation[i] - lowest]++;
      edges.push(i);
      if (blocked[i]) continue;
      kind[i] = INLAND;
      score[i] = elevation[i] - lowest;
      downX[i] = dx;
      downY[i] = dy;
    }
  }
  if (edges.length === 0) return [];
  const startLevel = Math.max(1, levelForTopShare(histogram, edges.length, STEP_SHARE));
  fields.acceptLevel[INLAND] = levelForTopShare(histogram, edges.length, 0.5);
  return edges.filter((i) => kind[i] === INLAND && score[i] >= startLevel);
}

function shuffle(list: number[], prng: Prng): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = prng.nextUint32() % (i + 1);
    const t = list[i];
    list[i] = list[j];
    list[j] = t;
  }
}

/** A run of same-kind candidate cells through start: walks to one end, then back along the run. */
function traceChain(walker: Walker, start: number, maxLength: number): number[] {
  const first = walk(walker, start, maxLength);
  if (first.length + CELL_SIZE / DIAGONAL > maxLength) return first.cells;
  const second = walk(walker, first.cells[first.cells.length - 1], maxLength);
  return second.length > first.length ? second.cells : first.cells;
}

/**
 * Follows unused candidate cells of the start's kind, preferring to keep the current heading and
 * never turning back on itself (each visited cell's neighbours are claimed for this walk).
 */
function walk(walker: Walker, start: number, maxLength: number): { cells: number[]; length: number } {
  const { grid, kind, used, stamps } = walker;
  const { columns, rows } = grid;
  const stamp = ++walker.stamp;
  const type = kind[start];
  const cells = [start];
  let length = 0;
  let cur = start;
  let headingX = 0;
  let headingY = 0;
  for (;;) {
    const c = cur % columns;
    const r = (cur - c) / columns;
    let best = -1;
    let bestScore = -Infinity;
    let bestX = 0;
    let bestY = 0;
    for (let d = 0; d < DIRECTIONS.length; d++) {
      const [ox, oy] = DIRECTIONS[d];
      if (c + ox < 0 || c + ox >= columns || r + oy < 0 || r + oy >= rows) continue;
      const n = cur + oy * columns + ox;
      if (kind[n] !== type || used[n] || stamps[n] === stamp) continue;
      const unit = d < 4 ? 1 : DIAGONAL;
      const score = headingX === 0 && headingY === 0 ? (d < 4 ? 1 : 0.9) : (headingX * ox + headingY * oy) * unit;
      if ((headingX !== 0 || headingY !== 0) && score < -0.1) continue;
      if (score > bestScore) {
        bestScore = score;
        best = n;
        bestX = ox * unit;
        bestY = oy * unit;
      }
    }
    for (const [ox, oy] of DIRECTIONS) {
      if (c + ox < 0 || c + ox >= columns || r + oy < 0 || r + oy >= rows) continue;
      stamps[cur + oy * columns + ox] = stamp;
    }
    stamps[cur] = stamp;
    if (best < 0) break;
    const step = bestX !== 0 && bestY !== 0 ? CELL_SIZE / DIAGONAL : CELL_SIZE;
    if (length + step > maxLength) break;
    length += step;
    // A blended heading follows gentle bends without zig-zagging on staircase runs.
    const hx = headingX * 0.5 + bestX;
    const hy = headingY * 0.5 + bestY;
    const norm = Math.sqrt(hx * hx + hy * hy);
    headingX = hx / norm;
    headingY = hy / norm;
    cur = best;
    cells.push(best);
  }
  return { cells, length };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Control points every SAMPLE_CELLS chain cells, lightly smoothed; null when too short or too long. */
function chainToCliff(chain: readonly number[], columns: number, downX: Int8Array, downY: Int8Array): GeneratedCliff | null {
  const centre = (cell: number): Point => {
    const c = cell % columns;
    return { x: (c + 0.5) * CELL_SIZE, y: ((cell - c) / columns + 0.5) * CELL_SIZE };
  };
  const samples: Point[] = [];
  for (let k = 0; k < chain.length; k += SAMPLE_CELLS) samples.push(centre(chain[k]));
  if ((chain.length - 1) % SAMPLE_CELLS !== 0) samples.push(centre(chain[chain.length - 1]));
  if (samples.length < 3) return null;
  const points = samples.map((p, k) => {
    if (k === 0 || k === samples.length - 1) return { x: round2(p.x), y: round2(p.y) };
    const a = samples[k - 1];
    const b = samples[k + 1];
    return { x: round2((a.x + 2 * p.x + b.x) / 4), y: round2((a.y + 2 * p.y + b.y) / 4) };
  });
  let length = 0;
  for (let k = 1; k < points.length; k++) {
    const dx = points[k].x - points[k - 1].x;
    const dy = points[k].y - points[k - 1].y;
    length += Math.sqrt(dx * dx + dy * dy);
  }
  if (length < MIN_GENERATED_CLIFF_LENGTH || length > MAX_GENERATED_CLIFF_LENGTH) return null;
  // With y down, (-dy, dx) is on the right of the drawing direction; the drop goes where the ground falls.
  let side = 0;
  for (let k = 0; k + 1 < chain.length; k++) {
    const a = chain[k];
    const b = chain[k + 1];
    const tx = (b % columns) - (a % columns);
    const ty = Math.floor(b / columns) - Math.floor(a / columns);
    side += -ty * downX[a] + tx * downY[a];
  }
  return {
    kind: 'cliff',
    width: DEFAULT_CLIFF_WIDTH,
    points,
    ...(side < 0 ? { cliffSide: 'left' as const } : {}),
  };
}
