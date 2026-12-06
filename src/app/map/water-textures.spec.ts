import { TerrainCode } from './catalog';
import { createMapProject } from './map-project';
import { MAP_THEMES, mapThemePalette } from './themes';
import {
  WATER_TEXTURE_VARIANTS,
  buildWaterTextureTile,
  normalizeWaterTextureRandomise,
  normalizeWaterTextures,
  projectWaterTextureRandomise,
  projectWaterTextures,
  setProjectWaterTextureRandomise,
  setProjectWaterTextures,
  waterCellRects,
  waterLakeRects,
  withWaterTexture,
  withWaterTextureRandomise,
  type WaterTextureTile,
} from './water-textures';

const SIZE = 96;

function channel(tile: WaterTextureTile, x: number, y: number, c: number): number {
  return tile.data[(y * SIZE + x) * 4 + c];
}

/** Mean absolute difference between two columns (or rows) of the tile. */
function lineDiff(tile: WaterTextureTile, a: number, b: number, vertical: boolean): number {
  let sum = 0;
  for (let i = 0; i < SIZE; i++) {
    for (let c = 0; c < 3; c++) {
      sum += vertical
        ? Math.abs(channel(tile, a, i, c) - channel(tile, b, i, c))
        : Math.abs(channel(tile, i, a, c) - channel(tile, i, b, c));
    }
  }
  return sum / (SIZE * 3);
}

function mean(tile: WaterTextureTile): number[] {
  const out = [0, 0, 0];
  for (let i = 0; i < SIZE * SIZE; i++) for (let c = 0; c < 3; c++) out[c] += tile.data[i * 4 + c];
  return out.map((v) => v / (SIZE * SIZE));
}

describe('water texture settings', () => {
  it('accepts one or both known variants and stores a copy, removing the key for null', () => {
    expect(normalizeWaterTextures({ sea: 'waves', water: 'stipple' })).toEqual({ sea: 'waves', water: 'stipple' });
    expect(normalizeWaterTextures({ sea: 'waves' })).toEqual({ sea: 'waves' });
    expect(normalizeWaterTextures({ water: 'stipple' })).toEqual({ water: 'stipple' });
    expect(normalizeWaterTextures({ sea: 'lava', water: 'waves' })).toBeNull();
    expect(normalizeWaterTextures({ sea: 'waves', water: undefined })).toBeNull();
    expect(normalizeWaterTextures({ sea: 'waves', deep: 'waves' })).toBeNull();
    expect(normalizeWaterTextures({})).toBeNull();
    expect(normalizeWaterTextures(null)).toBeNull();

    const project = createMapProject({ width: 64, height: 64 });
    expect(projectWaterTextures(project)).toBeNull();
    const choice = { sea: 'currents' as const, water: 'ripples' as const };
    setProjectWaterTextures(project, choice);
    expect(project.settings.waterTextures).toEqual(choice);
    expect(project.settings.waterTextures).not.toBe(choice);
    expect(projectWaterTextures(project)).toEqual(choice);
    setProjectWaterTextures(project, null);
    expect(Object.hasOwn(project.settings, 'waterTextures')).toBe(false);
  });

  it('replaces or removes one area, leaving the other, and gives null when none remain', () => {
    expect(withWaterTexture(null, 'sea', 'waves')).toEqual({ sea: 'waves' });
    expect(withWaterTexture({ sea: 'waves', water: 'ripples' }, 'sea', null)).toEqual({ water: 'ripples' });
    expect(withWaterTexture({ sea: 'waves', water: 'ripples' }, 'water', 'stipple')).toEqual({ sea: 'waves', water: 'stipple' });
    expect(withWaterTexture({ sea: 'waves' }, 'sea', null)).toBeNull();
    expect(withWaterTexture(null, 'water', null)).toBeNull();
  });
});

describe('water texture tiles', () => {
  it('builds identical bytes for the same input', () => {
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const a = buildWaterTextureTile('coloured', 'sea', variant);
      const b = buildWaterTextureTile('coloured', 'sea', variant);
      expect(a.width).toBe(SIZE);
      expect(a.height).toBe(SIZE);
      expect(Array.from(a.data)).toEqual(Array.from(b.data));
    }
  });

  it('gives four pairwise different, opaque tiles with marks in both shades', () => {
    const tiles = WATER_TEXTURE_VARIANTS.map((v) => buildWaterTextureTile('parchment', 'sea', v));
    for (let i = 0; i < tiles.length; i++) {
      for (let j = i + 1; j < tiles.length; j++) {
        expect(Array.from(tiles[i].data), `${WATER_TEXTURE_VARIANTS[i]} vs ${WATER_TEXTURE_VARIANTS[j]}`).not.toEqual(Array.from(tiles[j].data));
      }
    }
    const base = parseInt(mapThemePalette('parchment').terrainColors[TerrainCode.Sea].slice(1, 3), 16);
    for (const [k, tile] of tiles.entries()) {
      const reds = new Set<number>();
      for (let i = 0; i < SIZE * SIZE; i++) {
        expect(tile.data[i * 4 + 3]).toBe(255);
        reds.add(tile.data[i * 4]);
      }
      const values = [...reds];
      // A darker and a lighter shade, both at low contrast.
      expect(Math.min(...values), WATER_TEXTURE_VARIANTS[k]).toBeLessThan(base - 10);
      expect(Math.max(...values), WATER_TEXTURE_VARIANTS[k]).toBeGreaterThan(base + 4);
      expect(Math.min(...values), WATER_TEXTURE_VARIANTS[k]).toBeGreaterThanOrEqual(base - 30);
      expect(Math.max(...values), WATER_TEXTURE_VARIANTS[k]).toBeLessThanOrEqual(base + 20);
    }
  });

  it('is seamless: the wrap from the last to the first column and row is no harsher than inside the tile', () => {
    for (const variant of WATER_TEXTURE_VARIANTS) {
      const tile = buildWaterTextureTile('coloured', 'water', variant);
      for (const vertical of [true, false]) {
        let worst = 0;
        for (let i = 0; i + 1 < SIZE; i++) worst = Math.max(worst, lineDiff(tile, i, i + 1, vertical));
        expect(lineDiff(tile, SIZE - 1, 0, vertical), `${variant} ${vertical ? 'columns' : 'rows'}`).toBeLessThanOrEqual(worst);
      }
    }
  });

  it('is coloured from the theme terrain colour of the Sea or the Water, in every theme', () => {
    for (const theme of MAP_THEMES) {
      for (const terrain of ['sea', 'water'] as const) {
        const color = mapThemePalette(theme).terrainColors[terrain === 'sea' ? TerrainCode.Sea : TerrainCode.Water];
        const rgb = [1, 3, 5].map((s) => parseInt(color.slice(s, s + 2), 16));
        for (const variant of WATER_TEXTURE_VARIANTS) {
          const avg = mean(buildWaterTextureTile(theme, terrain, variant));
          for (let c = 0; c < 3; c++) expect(Math.abs(avg[c] - rgb[c]), `${theme} ${terrain} ${variant}`).toBeLessThan(6);
        }
      }
    }
    expect(Array.from(buildWaterTextureTile('coloured', 'sea', 'waves').data)).not.toEqual(
      Array.from(buildWaterTextureTile('monochrome', 'sea', 'waves').data),
    );
  });
});

describe('waterLakeRects', () => {
  it('is empty without Water cells', () => {
    expect(waterLakeRects(createMapProject({ width: 64, height: 64 }))).toEqual([]);
  });

  it('covers every Water cell grown by one cell, merging equal runs of rows', () => {
    const project = createMapProject({ width: 64, height: 64 });
    const { columns, cellSize } = project;
    project.terrain.fill(TerrainCode.Land);
    for (let row = 4; row < 7; row++) for (let col = 5; col < 9; col++) project.terrain[row * columns + col] = TerrainCode.Water;
    expect(waterLakeRects(project)).toEqual([{ x: 4 * cellSize, y: 3 * cellSize, width: 6 * cellSize, height: 5 * cellSize }]);
  });

  it('clamps the growth at the map edge', () => {
    const project = createMapProject({ width: 64, height: 64 });
    project.terrain.fill(TerrainCode.Land);
    project.terrain[0] = TerrainCode.Water;
    expect(waterLakeRects(project)).toEqual([{ x: 0, y: 0, width: 2 * project.cellSize, height: 2 * project.cellSize }]);
  });

  it('never grows into Sea cells, so a lake touching the sea stays off it', () => {
    const project = createMapProject({ width: 64, height: 64 });
    const { columns, cellSize } = project;
    // Columns 0..4 stay Sea; Land from column 5; a lake in columns 5..6 touching the sea.
    for (let row = 0; row < project.rows; row++) for (let col = 5; col < columns; col++) project.terrain[row * columns + col] = TerrainCode.Land;
    for (let row = 3; row < 5; row++) for (let col = 5; col < 7; col++) project.terrain[row * columns + col] = TerrainCode.Water;
    expect(waterLakeRects(project)).toEqual([{ x: 5 * cellSize, y: 2 * cellSize, width: 3 * cellSize, height: 4 * cellSize }]);
  });
});

describe('waterCellRects', () => {
  it('covers exactly the Water cells, without the grown halo, merging equal runs of rows', () => {
    const project = createMapProject({ width: 64, height: 64 });
    const { columns, cellSize } = project;
    expect(waterCellRects(project)).toEqual([]);
    project.terrain.fill(TerrainCode.Land);
    for (let row = 4; row < 7; row++) for (let col = 5; col < 9; col++) project.terrain[row * columns + col] = TerrainCode.Water;
    expect(waterCellRects(project)).toEqual([{ x: 5 * cellSize, y: 4 * cellSize, width: 4 * cellSize, height: 3 * cellSize }]);
  });
});

describe('water texture Randomise setting', () => {
  it('normalises to the true flags, null when none is on, undefined for invalid input', () => {
    expect(normalizeWaterTextureRandomise({ sea: true, water: false })).toEqual({ sea: true });
    expect(normalizeWaterTextureRandomise({ sea: false })).toBeNull();
    expect(normalizeWaterTextureRandomise({})).toBeNull();
    for (const bad of [null, true, [], { sea: 'yes' }, { sea: true, deep: true }]) expect(normalizeWaterTextureRandomise(bad), JSON.stringify(bad)).toBeUndefined();
  });

  it('switches one area, removing the key when none remains', () => {
    const project = createMapProject({ width: 128, height: 128 });
    expect(projectWaterTextureRandomise(project)).toBeNull();
    setProjectWaterTextureRandomise(project, withWaterTextureRandomise(null, 'water', true));
    expect(project.settings.waterTextureRandomise).toEqual({ water: true });
    setProjectWaterTextureRandomise(project, withWaterTextureRandomise(projectWaterTextureRandomise(project), 'sea', true));
    expect(projectWaterTextureRandomise(project)).toEqual({ sea: true, water: true });
    expect(withWaterTextureRandomise({ sea: true }, 'sea', false)).toBeNull();
    setProjectWaterTextureRandomise(project, null);
    expect(Object.hasOwn(project.settings, 'waterTextureRandomise')).toBe(false);
  });
});
