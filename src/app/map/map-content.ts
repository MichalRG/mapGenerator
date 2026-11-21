import { BiomeCode, TerrainCode } from './catalog';
import type { MapProject } from './map-project';

/**
 * True when any terrain cell is not Sea or any biome cell is not None: replacing such a map with a
 * generated landmass loses painted work, so the Generate dialog asks first. Only the rasters are
 * read; symbols, paths and labels are checked separately by hasPlacedItems. Scans in place with an
 * early exit and no allocation.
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

/**
 * True when the map has at least one symbol, path or label (S5d): a keep-off dialog generation
 * removes them, so the Generate dialog asks first. Terrain and biomes are ignored.
 */
export function hasPlacedItems(project: Pick<MapProject, 'symbols' | 'paths' | 'labels'> & Partial<Pick<MapProject, 'regions'>>): boolean {
  return project.symbols.length > 0 || project.paths.length > 0 || project.labels.length > 0 || (project.regions?.length ?? 0) > 0;
}
