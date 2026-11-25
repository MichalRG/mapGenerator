import { BiomeTextureCoverage } from '../map/biome-texture-render';
import { loadBiomeTextureTiles } from './biome-texture-tiles';
import { hasLandArea } from '../map/land-area-path';
import { projectBiomeTextures, type MapProject } from '../map/map-project';
import { isPaintableBiome, projectBiomeLook } from '../map/biome-looks';
import { greyscaleColor, type MapTheme } from '../map/themes';
import type { BiomeCode } from '../map/catalog';
import type { TextureSource } from './texture-images';
import type { BiomeDrawing, MapDrawing } from './png-export';
export { BiomeTextureCanvas } from './biome-texture-canvas';

export async function prepareBiomeTextures(
  drawing: MapDrawing,
  source?: TextureSource,
): Promise<BiomeDrawing | null> {
  const { project, theme, visibility, geometry, look, loaded } = drawing;
  if (visibility?.land === false) return null;
  const a2 = !!(look && loaded?.land && hasLandArea(geometry));
  if (a2 && !project.settings.biomeLooks) return null;
  const prepared = await loadBiomeLooks(project, theme, source);
  return biomeLookDrawing(project, prepared, a2);
}

export async function loadBiomeLooks(
  project: MapProject,
  theme: MapTheme,
  source?: TextureSource,
) {
  const enabled = projectBiomeTextures(project);
  const tiles = new Map<BiomeCode, HTMLCanvasElement>();
  const explicit = new Map<BiomeCode, HTMLCanvasElement>();
  const colors = new Map<BiomeCode, string>();
  if (enabled) {
    for (const [biome, tile] of await loadBiomeTextureTiles(theme))
      tiles.set(biome, tile);
  }
  for (let biome = 1; biome <= 7; biome++) {
    if (!isPaintableBiome(biome)) continue;
    const choice = projectBiomeLook(project, biome);
    if (choice.mode === 'built-in') continue;
    tiles.delete(biome);
    if (choice.mode === 'manual') {
      colors.set(
        biome,
        theme === 'monochrome' ? greyscaleColor(choice.color) : choice.color,
      );
    } else if (enabled) {
      if (!source) throw new Error('the biome texture source is missing');
      const drawable = await source.load(choice.png, theme);
      if (!drawable) throw new Error('the biome texture image is missing');
      const canvas = document.createElement('canvas');
      canvas.width = drawable.width;
      canvas.height = drawable.height;
      const ctx = canvas.getContext('2d');
      if (!ctx)
        throw new Error('the biome texture image could not be prepared');
      ctx.drawImage(drawable.image, 0, 0);
      tiles.set(biome, canvas);
      explicit.set(biome, canvas);
    }
  }
  return { tiles, explicit, colors };
}

export function biomeLookDrawing(
  project: MapProject,
  prepared: Awaited<ReturnType<typeof loadBiomeLooks>>,
  a2: boolean,
): BiomeDrawing {
  return {
    tiles: a2 ? new Map() : prepared.tiles,
    coverage: new BiomeTextureCoverage(project),
    selective: !!project.settings.biomeLooks,
    ...(a2 ? { above: prepared.explicit, colors: prepared.colors } : {}),
  };
}
