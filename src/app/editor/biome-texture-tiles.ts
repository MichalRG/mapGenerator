import type { BiomeCode } from '../map/catalog';
import type { MapTheme } from '../map/themes';
import type { BiomeTextureVariant } from '../map/biome-looks';
import type { BiomeTextureTile } from '../map/biome-textures';

export function loadBiomeTextureTiles(
  theme: MapTheme,
  variant: BiomeTextureVariant = 1,
): Promise<ReadonlyMap<BiomeCode, HTMLCanvasElement>> {
  const key = `${theme}:${variant}`;
  let pending = preparations.get(key);
  if (!pending) {
    pending = import('../map/biome-textures').then(
      ({ buildBiomeTextureTiles }) => {
        const result = new Map<BiomeCode, HTMLCanvasElement>();
        for (const [biome, tile] of buildBiomeTextureTiles(theme, variant))
          result.set(biome, tileCanvas(tile));
        return result;
      },
    );
    preparations.set(key, pending);
  }
  return pending;
}

const preparations = new Map<
  string,
  Promise<ReadonlyMap<BiomeCode, HTMLCanvasElement>>
>();

/** One built-in tile with custom colour or shade. */
export function loadShadedBiomeTextureTile(
  theme: MapTheme,
  variant: BiomeTextureVariant,
  biome: BiomeCode,
  shade: number,
  textureColor?: string,
): Promise<HTMLCanvasElement> {
  const key = `${theme}:${variant}:${biome}:${shade}:${textureColor ?? ''}`;
  let pending = shadedPreparations.get(key);
  if (!pending) {
    pending = import('../map/biome-textures').then(
      ({ buildShadedBiomeTextureTile }) =>
        tileCanvas(buildShadedBiomeTextureTile(biome, theme, variant, shade, textureColor)),
    );
    const loading = pending;
    loading.catch(() => {
      if (shadedPreparations.get(key) === loading) shadedPreparations.delete(key);
    });
    // Every shade adds a tile, so a long session starts over instead of growing.
    if (shadedPreparations.size >= 64) shadedPreparations.clear();
    shadedPreparations.set(key, pending);
  }
  return pending;
}

function tileCanvas(tile: BiomeTextureTile): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = tile.width;
  canvas.height = tile.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('the biome texture pixels could not be prepared');
  const image = ctx.createImageData(tile.width, tile.height);
  image.data.set(tile.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

const shadedPreparations = new Map<string, Promise<HTMLCanvasElement>>();
