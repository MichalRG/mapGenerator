import { BiomeTextureCoverage } from '../map/biome-texture-render';
import {
  loadBiomeTextureTiles,
  loadShadedBiomeTextureTile,
} from './biome-texture-tiles';
import { hasLandArea } from '../map/land-area-path';
import { projectBiomeTextures, type MapProject } from '../map/map-project';
import {
  builtInShade,
  hasExplicitBiomeLooks,
  projectBiomeLook,
  type BiomeTextureVariant,
} from '../map/biome-looks';
import { greyscaleColor, type MapTheme } from '../map/themes';
import { BIOME_TYPES, type BiomeCode } from '../map/catalog';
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
  if (!shouldDrawBiomeLooks(project, a2)) return null;
  const prepared = await loadBiomeLooks(project, theme, source);
  return biomeLookDrawing(project, prepared, a2);
}

export function shouldDrawBiomeLooks(
  project: MapProject,
  globalLandDrawable: boolean,
): boolean {
  return (
    hasExplicitBiomeLooks(project) ||
    (projectBiomeTextures(project) &&
      (!globalLandDrawable ||
        Object.values(project.settings.biomeLooks ?? {}).some(
          (choice) => choice.mode === 'built-in' && choice.overrideLandTexture,
        )))
  );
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
  const families = new Map<
    BiomeTextureVariant,
    Awaited<ReturnType<typeof loadBiomeTextureTiles>>
  >();
  for (const { code } of BIOME_TYPES) {
    const biome = code as BiomeCode;
    const choice = projectBiomeLook(project, biome);
    if (choice.mode === 'manual') {
      colors.set(
        biome,
        theme === 'monochrome' ? greyscaleColor(choice.color) : choice.color,
      );
      continue;
    }
    if (!enabled) continue;
    let canvas: HTMLCanvasElement;
    if (choice.mode === 'built-in') {
      const variant = choice.builtInVariant ?? 1;
      const shade = builtInShade(biome, choice);
      if (shade) {
        canvas = await loadShadedBiomeTextureTile(theme, variant, biome, shade);
      } else {
        let family = families.get(variant);
        if (!family) {
          family =
            variant === 1
              ? await loadBiomeTextureTiles(theme)
              : await loadBiomeTextureTiles(theme, variant);
          families.set(variant, family);
        }
        const tile = family.get(biome);
        if (!tile) throw new Error('the biome texture tile is missing');
        canvas = tile;
      }
    } else {
      if (!source) throw new Error('the biome texture source is missing');
      const drawable = await source.load(choice.png, theme);
      if (!drawable) throw new Error('the biome texture image is missing');
      canvas = document.createElement('canvas');
      canvas.width = drawable.width;
      canvas.height = drawable.height;
      const ctx = canvas.getContext('2d');
      if (!ctx)
        throw new Error('the biome texture image could not be prepared');
      ctx.drawImage(drawable.image, 0, 0);
    }
    if (choice.randomiseTexture) {
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('the biome texture pixels could not be read');
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { buildRandomisedBiomeTile } =
        await import('../map/biome-texture-randomisation');
      const tile = buildRandomisedBiomeTile(
        image,
        1729 +
          biome * 101 +
          (choice.mode === 'png' ? 19 : (choice.builtInVariant ?? 1)),
      );
      canvas = document.createElement('canvas');
      canvas.width = tile.width;
      canvas.height = tile.height;
      const target = canvas.getContext('2d');
      if (!target)
        throw new Error('the randomised biome texture could not be prepared');
      target.putImageData(
        new ImageData(tile.data, tile.width, tile.height),
        0,
        0,
      );
    }
    tiles.set(biome, canvas);
    if (choice.mode === 'png' || choice.overrideLandTexture)
      explicit.set(biome, canvas);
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
    selective: a2 || hasExplicitBiomeLooks(project),
    colors: prepared.colors,
    ...(a2 ? { above: prepared.explicit } : {}),
  };
}
