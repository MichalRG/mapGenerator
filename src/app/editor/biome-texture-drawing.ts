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
  shadeColor,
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
  const themeColor = (color: string) => theme === 'monochrome' ? greyscaleColor(color) : color;
  for (const { code } of BIOME_TYPES) {
    const biome = code as BiomeCode;
    const choice = projectBiomeLook(project, biome);
    if (choice.mode === 'manual') {
      colors.set(biome, themeColor(choice.color));
      continue;
    }
    const textureColor = choice.textureColor ? themeColor(choice.textureColor) : undefined;
    const shade = builtInShade(biome, choice);
    if (!enabled) {
      if (textureColor) colors.set(biome, shade ? shadeColor(textureColor, shade) : textureColor);
      continue;
    }
    let canvas: HTMLCanvasElement;
    if (choice.mode === 'built-in') {
      const variant = choice.builtInVariant ?? 1;
      if (shade || textureColor) {
        canvas = await loadShadedBiomeTextureTile(theme, variant, biome, shade, textureColor);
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
      if (textureColor) {
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        tintBiomePixels(pixels.data, textureColor);
        ctx.putImageData(pixels, 0, 0);
      }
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
    if (choice.mode === 'png' || choice.overrideLandTexture || textureColor)
      explicit.set(biome, canvas);
  }
  return { tiles, explicit, colors };
}

/** Give the copied PNG a new average colour while keeping its light/dark detail and alpha. */
export function tintBiomePixels(data: Uint8ClampedArray, color: string): void {
  const luminance = (i: number) => 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  let total = 0;
  let opacity = 0;
  for (let i = 0; i < data.length; i += 4) {
    total += luminance(i) * data[i + 3];
    opacity += data[i + 3];
  }
  if (!opacity) return;
  const center = total / opacity;
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const difference = luminance(i) - center;
    data[i] = red + difference;
    data[i + 1] = green + difference;
    data[i + 2] = blue + difference;
  }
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
