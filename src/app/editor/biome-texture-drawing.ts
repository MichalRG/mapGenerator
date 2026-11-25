import { BiomeTextureCoverage } from '../map/biome-texture-render';
import { loadBiomeTextureTiles } from './biome-texture-tiles';
import { hasLandArea } from '../map/land-area-path';
import type { BiomeDrawing, MapDrawing } from './png-export';
export { BiomeTextureCanvas } from './biome-texture-canvas';

export async function prepareBiomeTextures(
  drawing: MapDrawing,
): Promise<BiomeDrawing | null> {
  const { project, theme, visibility, geometry, look, loaded } = drawing;
  if (
    visibility?.land === false ||
    (look && loaded?.land && hasLandArea(geometry))
  )
    return null;
  const tiles = await loadBiomeTextureTiles(theme);
  return { tiles, coverage: new BiomeTextureCoverage(project) };
}
