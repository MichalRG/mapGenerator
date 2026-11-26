import type { BiomeCode } from '../map/catalog';
import type { MapTheme } from '../map/themes';
import type { BiomeTextureVariant } from '../map/biome-looks';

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
        for (const [biome, tile] of buildBiomeTextureTiles(theme, variant)) {
          const canvas = document.createElement('canvas');
          canvas.width = tile.width;
          canvas.height = tile.height;
          const ctx = canvas.getContext('2d');
          if (!ctx)
            throw new Error('the biome texture pixels could not be prepared');
          const image = ctx.createImageData(tile.width, tile.height);
          image.data.set(tile.data);
          ctx.putImageData(image, 0, 0);
          result.set(biome, canvas);
        }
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
