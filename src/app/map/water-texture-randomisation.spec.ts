import { mapThemePalette } from './themes';
import { TerrainCode } from './catalog';
import {
  RANDOMISED_WATER_TILE_MAX,
  buildRandomisedWaterTile,
  randomisedWaterSeed,
  randomisedWaterTileSize,
} from './water-texture-randomisation';
import { WATER_TEXTURE_TILE_SIZE, WATER_TEXTURE_VARIANTS, type WaterTextureTile } from './water-textures';

const W = 288;
const H = 192;

function pixel(tile: WaterTextureTile, x: number, y: number): number {
  return tile.data[(y * tile.width + x) * 4];
}

/** Mean absolute red difference between two columns (vertical) or two rows of the tile. */
function lineDiff(tile: WaterTextureTile, a: number, b: number, vertical: boolean): number {
  const length = vertical ? tile.height : tile.width;
  let sum = 0;
  for (let i = 0; i < length; i++) sum += vertical ? Math.abs(pixel(tile, a, i) - pixel(tile, b, i)) : Math.abs(pixel(tile, i, a) - pixel(tile, i, b));
  return sum / length;
}

const SEA_RED = parseInt(mapThemePalette('coloured').terrainColors[TerrainCode.Sea].slice(1, 3), 16);
const isMark = (value: number): boolean => Math.abs(value - SEA_RED) > 3;

/** Of the pixels where either point is a mark, the share where the pixel dx right and dy below is equal. */
function repeatShare(tile: WaterTextureTile, dx: number, dy: number): number {
  let same = 0,
    total = 0;
  for (let y = 0; y + dy < tile.height; y++) {
    for (let x = 0; x + dx < tile.width; x++) {
      const a = pixel(tile, x, y),
        b = pixel(tile, x + dx, y + dy);
      if (!isMark(a) && !isMark(b)) continue;
      total++;
      if (a === b) same++;
    }
  }
  return same / total;
}

describe('randomised water textures', () => {
  const tiles = new Map(WATER_TEXTURE_VARIANTS.map((variant) => [variant, buildRandomisedWaterTile('coloured', 'sea', variant, W, H, 7)]));

  it('builds identical bytes for the same input and other bytes for another seed', () => {
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const again = buildRandomisedWaterTile('coloured', 'sea', variant, W, H, 7);
      expect(again.data, variant).toEqual(tiles.get(variant)!.data);
      expect(buildRandomisedWaterTile('coloured', 'sea', variant, W, H, 8).data, variant).not.toEqual(again.data);
    }
  });

  it('is as large as the map, clamped to 96 .. 2048 per side', () => {
    expect([tiles.get('waves')!.width, tiles.get('waves')!.height]).toEqual([W, H]);
    expect(randomisedWaterTileSize(2048)).toBe(2048);
    expect(randomisedWaterTileSize(4096)).toBe(RANDOMISED_WATER_TILE_MAX);
    expect(randomisedWaterTileSize(40)).toBe(96);
    expect(randomisedWaterTileSize(Number.NaN)).toBe(96);
  });

  it('does not repeat the plain tile: shifting by one plain tile matches far fewer pixels than the plain texture', () => {
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const tile = tiles.get(variant)!;
      // The plain texture matches itself completely (share 1) one tile (96 px) away.
      expect(repeatShare(tile, WATER_TEXTURE_TILE_SIZE, 0), variant).toBeLessThan(0.3);
      expect(repeatShare(tile, 0, WATER_TEXTURE_TILE_SIZE), variant).toBeLessThan(0.3);
    }
  });

  it('is seamless: the wrap from the last to the first column and row is no harsher than inside the tile', () => {
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const tile = tiles.get(variant)!;
      for (const vertical of [true, false]) {
        const size = vertical ? tile.width : tile.height;
        let worst = 0;
        for (let i = 0; i + 1 < size; i++) worst = Math.max(worst, lineDiff(tile, i, i + 1, vertical));
        expect(lineDiff(tile, size - 1, 0, vertical), `${variant} ${vertical ? 'columns' : 'rows'}`).toBeLessThanOrEqual(worst);
      }
    }
  });

  it('has calmer and busier patches', () => {
    // Variance of the marks per 48 px block differs clearly across the tile.
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const tile = buildRandomisedWaterTile('coloured', 'sea', variant, 768, 768, 3);
      const busy: number[] = [];
      for (let by = 0; by < 768; by += 48) {
        for (let bx = 0; bx < 768; bx += 48) {
          let marks = 0;
          for (let y = by; y < by + 48; y++) for (let x = bx; x < bx + 48; x++) if (Math.abs(pixel(tile, x, y) - SEA_RED) > 6) marks++;
          busy.push(marks);
        }
      }
      expect(Math.max(...busy), variant).toBeGreaterThan(2 * Math.min(...busy) + 10);
    }
  });

  it('is opaque and coloured from the given colour with the plain shades', () => {
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const tile = buildRandomisedWaterTile('coloured', 'water', variant, 96, 96, 1, '#646464');
      let min = 255,
        max = 0;
      for (let i = 0; i < tile.data.length; i += 4) {
        expect(tile.data[i + 3]).toBe(255);
        min = Math.min(min, tile.data[i]);
        max = Math.max(max, tile.data[i]);
      }
      expect(min, variant).toBeGreaterThanOrEqual(100 - 30);
      expect(max, variant).toBeLessThanOrEqual(100 + 20);
      expect(max - min, variant).toBeGreaterThan(8);
    }
  });

  it('seeds from the map size and the terrain', () => {
    const seed = randomisedWaterSeed(2048, 2048, 'sea');
    expect(randomisedWaterSeed(2048, 2048, 'sea')).toBe(seed);
    expect(randomisedWaterSeed(2048, 2048, 'water')).not.toBe(seed);
    expect(randomisedWaterSeed(4096, 2048, 'sea')).not.toBe(seed);
    expect(randomisedWaterSeed(2048, 4096, 'sea')).not.toBe(seed);
  });
});
