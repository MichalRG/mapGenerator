import { BiomeCode, TerrainCode } from './catalog';
import type { MapProject } from './map-project';

/**
 * True when any terrain cell is not Sea or any biome cell is not None: replacing such a map with a
 * generated landmass loses painted work, so the Generate dialog asks first. Symbols, paths and labels
 * are ignored, because generation keeps them. Scans in place with an early exit and no allocation.
 */
export function hasPaintedTerrain(project: Pick<MapProject, 'terrain' | 'biome'>): boolean {
  const { terrain, biome } = project;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== TerrainCode.Sea) return true;
  }
  for (let i = 0; i < biome.length; i++) {
    if (biome[i] !== BiomeCode.None) return true;
  }
  return false;
}
