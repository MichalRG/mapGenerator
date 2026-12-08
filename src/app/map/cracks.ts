import { TerrainCode } from './catalog';
import { CELL_SIZE, type MapProject } from './map-project';
import { createPrng, hash2, type Prng } from './prng';

/** An independent Land overlay; existing Wilds codes retain their meaning. */
export type CrackCode = 0 | 1;

/** All coordinates are in map space so the painted pattern aligns across export tiles. */
export interface CracksOverlay {
  readonly paintRuns: readonly number[];
  readonly trunks: readonly (readonly number[])[];
  readonly branches: readonly (readonly number[])[];
}

const SEED = 0x63726163;
const CELLS_PER_PATCH = 12;
const PATCH_SIZE = CELLS_PER_PATCH * CELL_SIZE;
type Point = readonly [x: number, y: number];

export function anyCracks(cracks: Uint8Array | undefined): boolean {
  return cracks?.some(value => value !== 0) ?? false;
}

export function pruneCracks(project: Pick<MapProject, 'cracks'>): void {
  if (project.cracks && !anyCracks(project.cracks)) delete project.cracks;
}

/** Lay out long fissures in map space, and clip them to the painted Land when drawing. */
export function buildCracksOverlay(
  source: Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain'> & Partial<Pick<MapProject, 'cracks'>>,
): CracksOverlay | null {
  const { cracks, terrain, columns, rows, width, height } = source;
  if (!cracks || cracks.length !== columns * rows || terrain.length !== cracks.length) return null;
  const paintRuns: number[] = [];
  const trunks: number[][] = [], branches: number[][] = [];
  const patchColumns = Math.ceil(columns / CELLS_PER_PATCH);
  const patches = new Map<number, number>();
  const painted = (col: number, row: number): boolean => {
    if (col < 0 || col >= columns || row < 0 || row >= rows) return false;
    const i = row * columns + col;
    return cracks[i] === 1 && terrain[i] === TerrainCode.Land;
  };
  for (let row = 0; row < rows; row++) {
    let col = 0;
    while (col < columns) {
      if (!painted(col, row)) { col++; continue; }
      const start = col++;
      while (painted(col, row)) col++;
      const x = start * CELL_SIZE, y = row * CELL_SIZE;
      paintRuns.push(x, y, Math.min(col * CELL_SIZE, width) - x, Math.min(CELL_SIZE, height - y));
      const patchRow = Math.floor(row / CELLS_PER_PATCH);
      for (let pc = Math.floor(start / CELLS_PER_PATCH); pc <= Math.floor((col - 1) / CELLS_PER_PATCH); pc++) {
        const key = patchRow * patchColumns + pc;
        if (!patches.has(key)) patches.set(key, row * columns + Math.max(start, pc * CELLS_PER_PATCH));
      }
    }
  }
  for (const [key, dab] of patches) {
    const patch = fissurePatch(key % patchColumns, Math.floor(key / patchColumns));
    trunks.push(...patch.trunks);
    branches.push(...patch.branches);
    if (![...patch.trunks, ...patch.branches].some(line => crossesPaint(line, painted))) {
      // Narrow strokes can miss the main network. Leave one fine fissure where the brush touched.
      const x = (dab % columns) * CELL_SIZE, y = Math.floor(dab / columns) * CELL_SIZE;
      const w = Math.min(CELL_SIZE, width - x), h = Math.min(CELL_SIZE, height - y);
      trunks.push([x + w * 0.1, y + h * 0.75, x + w * 0.45, y + h * 0.48,
        x + w * 0.58, y + h * 0.54, x + w * 0.9, y + h * 0.16]);
      branches.push([x + w * 0.45, y + h * 0.48, x + w * 0.3, y + h * 0.16]);
    }
  }
  return paintRuns.length ? { paintRuns, trunks, branches } : null;
}

function fissurePatch(col: number, row: number): { trunks: number[][]; branches: number[][] } {
  const x = col * PATCH_SIZE, y = row * PATCH_SIZE;
  const random = createPrng(hash2(SEED, col, row));
  const junction: Point = [x + PATCH_SIZE * (0.32 + random.next() * 0.36),
    y + PATCH_SIZE * (0.32 + random.next() * 0.36)];
  // Neighbors use the same endpoint on their shared edge.
  const edge = (salt: number, a: number, b: number): number =>
    PATCH_SIZE * (0.2 + 0.6 * hash2(SEED ^ salt, a, b) / 0x100000000);
  const ends: Point[] = [
    [x + edge(1, col, row), y],
    [x + PATCH_SIZE, y + edge(2, col + 1, row)],
    [x + edge(1, col, row + 1), y + PATCH_SIZE],
    [x, y + edge(2, col, row)],
  ];
  const start = random.nextUint32() % 4;
  const turn = random.next() < 0.62 ? 2 : 1;
  const arm = (side: number): number[] => jaggedLine(junction, ends[side % 4], random);
  const trunks = [arm(start), arm(start + turn)];
  const branches = [arm(start + (turn === 2 ? 1 : 2))];
  for (const trunk of trunks) {
    const fork: Point = [trunk[4], trunk[5]];
    const dx = trunk[6] - trunk[2], dy = trunk[7] - trunk[3];
    const span = Math.hypot(dx, dy) || 1;
    const length = (random.next() < 0.5 ? -1 : 1) * (4 + random.next() * 6) / span;
    const tip: Point = [fork[0] + dx * 0.45 - dy * length, fork[1] + dy * 0.45 + dx * length];
    branches.push(jaggedLine(fork, tip, random, 3));
  }
  return { trunks, branches };
}

function jaggedLine(start: Point, end: Point, random: Prng, steps = 6): number[] {
  const dx = end[0] - start[0], dy = end[1] - start[1];
  const line = [...start];
  for (let i = 1; i < steps; i++) {
    const t = (i + (random.next() - 0.5) * 0.45) / steps;
    const bend = (random.next() - 0.5) * 0.29;
    line.push(start[0] + dx * t - dy * bend, start[1] + dy * t + dx * bend);
  }
  line.push(...end);
  return line;
}

function crossesPaint(line: readonly number[], painted: (col: number, row: number) => boolean): boolean {
  for (let i = 2; i < line.length; i += 2) {
    const dx = line[i] - line[i - 2], dy = line[i + 1] - line[i - 1];
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / (CELL_SIZE / 2)));
    for (let j = 0; j <= steps; j++) {
      const x = line[i - 2] + dx * j / steps, y = line[i - 1] + dy * j / steps;
      if (painted(Math.floor(x / CELL_SIZE), Math.floor(y / CELL_SIZE))) return true;
    }
  }
  return false;
}
