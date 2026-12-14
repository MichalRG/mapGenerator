import { TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { createPrng, hash2, type Prng } from './prng';
import type { PlacedSymbol } from './symbols';

type IslandSite = readonly [x: number, y: number];

interface CoveSite {
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  direction: -1 | 1;
}

export interface PirateCove {
  harbour: Point;
  fog: PlacedSymbol[];
}

export const PIRATE_HARBOUR_NAME = 'Smuggler’s Haven';
export const DRAGON_ISLE_NAME = 'Dragon Isle';

interface IslandChainFeatures {
  cove?: CoveSite;
  dragon?: Point;
}

const LARGE_SITES: readonly IslandSite[] = [
  [0.27, 0.285], [0.5, 0.285], [0.73, 0.285],
  [0.27, 0.715], [0.5, 0.715], [0.73, 0.715],
];

const SMALL_SITES: readonly IslandSite[] = [
  [0.205, 0.065], [0.4, 0.065], [0.6, 0.065], [0.795, 0.065],
  [0.205, 0.5], [0.4, 0.5], [0.6, 0.5], [0.795, 0.5],
  [0.205, 0.935], [0.4, 0.935], [0.6, 0.935], [0.795, 0.935],
];

/** Separate bands leave navigable channels between the two island sizes and any mainland. */
export function paintIslandChain(seed: number, terrain: Uint8Array, columns: number, rows: number): IslandChainFeatures {
  terrain.fill(TerrainCode.Sea);
  const random = createPrng(hash2(seed, 151, 0));
  const large = 3 + random.nextUint32() % 3;
  const small = 5 + random.nextUint32() % 4;
  const mainlandRoll = random.next();
  const mainland = mainlandRoll < 0.2 ? 0 : mainlandRoll < 0.8 ? 1 : 2;
  const firstCoast = random.next() < 0.5 ? -0.11 : 1.11;
  const hasCove = hash2(seed, 153, 0) % 3 === 0 || hash2(seed, 153, 3) % 2 === 0;
  const coveIndex = hasCove ? hash2(seed, 153, 1) % large : -1;
  const hasDragon = hash2(seed, 156, 0) / 4294967296 < 0.3;
  // Draw from the large islands that do not already have a hidden harbour.
  const dragonPick = hash2(seed, 156, 1) % (large - Number(hasCove));
  const dragonIndex = hasDragon ? dragonPick + Number(hasCove && dragonPick >= coveIndex) : -1;
  const features: IslandChainFeatures = {};
  for (const [index, [x, y]] of sampleSites(LARGE_SITES, large, random).entries()) {
    const centerX = x + (random.next() - 0.5) * 0.032;
    const centerY = y + (random.next() - 0.5) * 0.016;
    const radiusX = 0.066 + random.next() * 0.013;
    const radiusY = 0.105 + random.next() * 0.025;
    paintIsland(terrain, columns, rows, centerX, centerY, radiusX, radiusY, random);
    if (index === coveIndex) {
      // Face the channels between islands and away from any mainland at the map edges.
      const direction = x < 0.5 ? 1 : x > 0.5 ? -1 : hash2(seed, 153, 2) % 2 === 0 ? 1 : -1;
      features.cove = { x: centerX, y: centerY, radiusX, radiusY, direction };
    }
    if (index === dragonIndex && Math.min(radiusX * columns, radiusY * rows) >= 16) {
      features.dragon = {
        x: (Math.floor(centerX * columns) + 0.5) * CELL_SIZE,
        y: (Math.floor(centerY * rows) + 0.5) * CELL_SIZE,
      };
    }
  }
  for (const [x, y] of sampleSites(SMALL_SITES, small, random)) {
    paintIsland(terrain, columns, rows, x + (random.next() - 0.5) * 0.06, y + (random.next() - 0.5) * 0.012,
      0.019 + random.next() * 0.014, 0.022 + random.next() * 0.014, random);
  }
  for (let side = 0; side < mainland; side++) {
    paintIsland(terrain, columns, rows, side === 0 ? firstCoast : 1 - firstCoast, 0.5 + (random.next() - 0.5) * 0.1,
      0.181 + random.next() * 0.014, 0.31 + random.next() * 0.13, random);
  }
  return features;
}

/** Cuts a sheltered harbour and a narrow, offset entrance after the coastline brush. */
export function carvePirateCove(
  terrain: Uint8Array, columns: number, rows: number, site: CoveSite,
): PirateCove | undefined {
  const { direction } = site;
  const x = site.x * columns;
  const y = site.y * rows;
  const radiusX = site.radiusX * columns;
  const radiusY = site.radiusY * rows;
  if (Math.min(radiusX, radiusY) < 16) return undefined;
  const point = (forward: number, across: number): Point => ({
    x: (Math.floor(x + direction * radiusX * forward) + 0.5) * CELL_SIZE,
    y: (Math.floor(y + radiusY * across) + 0.5) * CELL_SIZE,
  });
  const harbour = point(0.055, -0.035);
  const harbourCell = Math.floor(harbour.y / CELL_SIZE) * columns + Math.floor(harbour.x / CELL_SIZE);
  if (terrain[harbourCell] !== TerrainCode.Land) return undefined;
  const edgeA = x + direction * radiusX * 0.12;
  const edgeB = x + direction * radiusX * 1.25;
  const left = Math.max(0, Math.floor(Math.min(edgeA, edgeB)));
  const right = Math.min(columns, Math.ceil(Math.max(edgeA, edgeB)));
  const top = Math.max(0, Math.floor(y - radiusY * 0.38));
  const bottom = Math.min(rows, Math.ceil(y + radiusY * 0.38));
  for (let row = top; row < bottom; row++) {
    const across = (row + 0.5 - y) / radiusY;
    for (let col = left; col < right; col++) {
      const forward = direction * (col + 0.5 - x) / radiusX;
      const basinX = (forward - 0.46) / 0.33;
      const basinY = across / 0.34;
      const chamber = basinX * basinX + basinY * basinY < 1;
      const entrance = forward >= 0.49 && Math.abs(across - (forward - 0.49) * 0.27) < 0.115;
      if (chamber || entrance) terrain[row * columns + col] = TerrainCode.Sea;
    }
  }
  return {
    harbour,
    fog: [
      { kind: 'fog', ...point(0.19, 0.13), scale: 1.5 },
      { kind: 'fog', ...point(0.66, 0.21), scale: 1.95, mirror: direction < 0 },
      { kind: 'fog', ...point(1.05, 0.10), scale: 2.15 },
      { kind: 'fog', ...point(0.90, -0.24), scale: 1.6, mirror: direction > 0 },
    ],
  };
}

/** Reserve connected islands, including coastal cells joined diagonally by the renderer. */
export function connectedIslandCells(
  terrain: Uint8Array, columns: number, rows: number, sites: readonly Point[],
): Uint8Array {
  const cells = new Uint8Array(terrain.length);
  const queue: number[] = [];
  for (const { x, y } of sites) {
    const start = Math.floor(y / CELL_SIZE) * columns + Math.floor(x / CELL_SIZE);
    if (cells[start] || terrain[start] !== TerrainCode.Land) continue;
    cells[start] = 1;
    queue.push(start);
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    const x = cell % columns;
    const y = Math.floor(cell / columns);
    for (let row = Math.max(0, y - 1); row <= Math.min(rows - 1, y + 1); row++) {
      for (let col = Math.max(0, x - 1); col <= Math.min(columns - 1, x + 1); col++) {
        const next = row * columns + col;
        if (cells[next] || terrain[next] !== TerrainCode.Land) continue;
        cells[next] = 1;
        queue.push(next);
      }
    }
  }
  return cells;
}

function sampleSites(sites: readonly IslandSite[], count: number, random: Prng): IslandSite[] {
  const available = [...sites];
  return Array.from({ length: count }, () => available.splice(random.nextUint32() % available.length, 1)[0]);
}

function paintIsland(
  terrain: Uint8Array, columns: number, rows: number,
  x: number, y: number, radiusX: number, radiusY: number, random: Prng,
): void {
  const directionX = random.next() - 0.5;
  const directionY = random.next() - 0.5;
  const length = Math.sqrt(directionX * directionX + directionY * directionY) || 1;
  const twistX = directionX / length;
  const twistY = directionY / length;
  const left = Math.max(0, Math.floor((x - radiusX * 1.18) * columns));
  const right = Math.min(columns, Math.ceil((x + radiusX * 1.18) * columns));
  const top = Math.max(0, Math.floor((y - radiusY * 1.18) * rows));
  const bottom = Math.min(rows, Math.ceil((y + radiusY * 1.18) * rows));
  for (let row = top; row < bottom; row++) {
    const dy = ((row + 0.5) / rows - y) / radiusY;
    for (let col = left; col < right; col++) {
      const dx = ((col + 0.5) / columns - x) / radiusX;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > 1.18) continue;
      const u = (dx * twistX - dy * twistY) / (distance || 1);
      const v = (dx * twistY + dy * twistX) / (distance || 1);
      const v2 = v * v;
      // Smooth angular lobes create headlands and bays without detached coastal specks.
      const coast = 1 + 0.105 * u * (4 * u * u - 3) + 0.065 * v * (16 * v2 * v2 - 20 * v2 + 5);
      if (distance <= coast) terrain[row * columns + col] = TerrainCode.Land;
    }
  }
}
