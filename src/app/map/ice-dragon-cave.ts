import { BiomeCode } from './catalog';
import { mapToCellIndex, type Point } from './coordinates';
import type { MapProject } from './map-project';
import { createPrng, hash2 } from './prng';

export const ICE_DRAGON_CAVE_NAME = 'Ice Dragon’s Cave';

const CHANCE = 0.2;
const SEED_SALT = 157;
const FRAME_MARGIN = 75;
const CAVE_OFFSETS = [[-26, 28], [26, 28], [-34, 15], [34, 15], [-36, 36], [36, 36]] as const;
const DRAGON_OFFSETS = [[-52, 14], [52, 14], [-36, 34], [36, 34], [-48, -19], [48, -19]] as const;

export function findIceDragonCave(seed: number, project: MapProject): { cave: Point; dragon: Point } | undefined {
  const random = createPrng(hash2(seed, SEED_SALT, 0));
  if (random.next() >= CHANCE) return undefined;

  const peaks = project.symbols.filter(({ kind, x, y }) =>
    kind === 'iso-snowy-peak' && project.biome[mapToCellIndex(project, x, y)] === BiomeCode.Snow);
  if (!peaks.length) return undefined;

  const firstPeak = random.nextUint32() % peaks.length;
  const isSnow = (x: number, y: number) => project.biome[mapToCellIndex(project, x, y)] === BiomeCode.Snow;
  const usable = ({ x, y }: Point, clearance: number) =>
    Math.min(x, y, project.width - x, project.height - y) >= FRAME_MARGIN &&
    isSnow(x, y) && isSnow(x - 9, y) && isSnow(x + 9, y) && isSnow(x, y - 9) && isSnow(x, y + 9) &&
    project.symbols.every((symbol) =>
      (x - symbol.x) ** 2 + (y - symbol.y) ** 2 >= (clearance + 7 * symbol.scale) ** 2);

  for (let i = 0; i < peaks.length; i++) {
    const peak = peaks[(firstPeak + i) % peaks.length];
    for (const [dx, dy] of CAVE_OFFSETS) {
      const cave = { x: peak.x + dx, y: peak.y + dy };
      if (!usable(cave, 19)) continue;
      for (const [offsetX, offsetY] of DRAGON_OFFSETS) {
        const dragon = { x: cave.x + offsetX, y: cave.y + offsetY };
        if (usable(dragon, 24)) return { cave, dragon };
      }
    }
  }
  return undefined;
}
