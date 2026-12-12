import { TerrainCode } from './catalog';
import type { Coastline } from './generation-options';
import { createNoise2D, fractalNoise2D } from './noise';
import { createPrng, hash2 } from './prng';

interface Basin {
  readonly x: number;
  readonly y: number;
  readonly radiusX: number;
  readonly radiusY: number;
}

/** Cut a winding sea through a regional map. The caller classifies water connected to the frame. */
export function carveCentralSea(
  seed: number, terrain: Uint8Array, columns: number, rows: number, coastline?: Coastline,
): void {
  terrain.fill(TerrainCode.Land);
  const horizontal = columns >= rows;
  const length = horizontal ? columns : rows;
  const depth = horizontal ? rows : columns;
  const random = createPrng(hash2(seed, 55, 0));
  const noise = createNoise2D(hash2(seed, 55, 1));
  const tilt = (random.next() - 0.5) * 0.3;
  const offset = (random.next() - 0.5) * 0.11;
  const width = 0.08 + random.next() * 0.047;
  const curve = (x: number) => 0.5 + offset + tilt * (x - 0.5) + (noise(x * 3, 0.6) - 0.5) * 0.32;
  const bays: Basin[] = [];
  const islands: Basin[] = [];
  const bayCount = 4 + Math.floor(random.next() * 3);
  for (let i = 0; i < bayCount; i++) {
    const x = (i + 0.12 + random.next() * 0.76) / bayCount;
    const side = random.next() < 0.5 ? 1 : -1;
    bays.push({
      x, y: curve(x) + side * width * 0.94,
      radiusX: 0.038 + random.next() * 0.082,
      radiusY: 0.064 + random.next() * 0.11,
    });
  }
  const groups = 2 + Math.floor(random.next() * 3);
  for (let i = 0; i < groups; i++) {
    const x = (i + 0.22 + random.next() * 0.56) / groups;
    const side = random.next() < 0.5 ? 1 : -1;
    const count = 1 + Math.floor(random.next() * 3);
    for (let n = 0; n < count; n++) {
      const islandX = Math.min(0.96, x + n * (0.023 + random.next() * 0.022));
      const scale = n === 0 ? 1 : 0.45 + random.next() * 0.38;
      islands.push({
        x: islandX, y: curve(islandX) + side * (0.037 + random.next() * 0.045),
        radiusX: scale * (0.013 + random.next() * 0.028),
        radiusY: scale * (0.017 + random.next() * 0.026),
      });
    }
  }
  const roughness = coastline === 'smooth' ? 0.22 : coastline === 'rugged' ? 1.4 : 1;
  for (let along = 0; along < length; along++) {
    const x = along / Math.max(1, length - 1);
    const center = curve(x);
    const halfWidth = width + (noise(x * 6 + 5, 0.6) - 0.5) * 0.104;
    const activeBays = bays.filter((bay) => Math.abs(x - bay.x) < bay.radiusX * 1.3);
    const activeIslands = islands.filter((island) => Math.abs(x - island.x) < island.radiusX * 1.4);
    for (let across = 0; across < depth; across++) {
      const y = across / Math.max(1, depth - 1);
      const distance = Math.abs(y - center);
      if (distance > 0.34) continue;
      const detail = (fractalNoise2D(noise, x * 35 + 17, y * 30 + 41, 3, 0.5) - 0.5) * roughness;
      let sea = distance <= Math.max(0.016, 1.5 / depth);
      if (!sea) {
        sea = distance < halfWidth + 0.105 * detail ||
          activeBays.some((bay) => basinDistance(x, y, bay) < 1 + detail);
        if (sea && activeIslands.some((island) => basinDistance(x, y, island) < 1 + 1.3 * detail)) sea = false;
      }
      if (sea) terrain[horizontal ? across * columns + along : along * columns + across] = TerrainCode.Water;
    }
  }
}

function basinDistance(x: number, y: number, basin: Basin): number {
  const dx = (x - basin.x) / basin.radiusX;
  const dy = (y - basin.y) / basin.radiusY;
  return dx * dx + dy * dy;
}
