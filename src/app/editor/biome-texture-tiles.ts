import type { BiomeCode } from '../map/catalog';
import type { MapTheme } from '../map/themes';

export function loadBiomeTextureTiles(
  theme: MapTheme,
): Promise<ReadonlyMap<BiomeCode, HTMLCanvasElement>> {
  let pending = preparations.get(theme);
  if (!pending) {
    pending = import('../map/biome-textures').then(
      ({ buildBiomeTextureTiles }) => {
        const result = new Map<BiomeCode, HTMLCanvasElement>();
        for (const [biome, tile] of buildBiomeTextureTiles(theme)) {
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
    preparations.set(theme, pending);
  }
  return pending;
}

const preparations = new Map<
  MapTheme,
  Promise<ReadonlyMap<BiomeCode, HTMLCanvasElement>>
>();
