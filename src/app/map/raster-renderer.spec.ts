import { BIOME_TYPES, BiomeCode, TERRAIN_TYPES, TerrainCode } from './catalog';
import { createMapProject, MapProject } from './map-project';
import { cellColor, PixelBuffer, renderCells } from './raster-renderer';

const SENTINEL = 77;

function rgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function terrainRgb(code: number): [number, number, number] {
  return rgb(TERRAIN_TYPES.find((e) => e.code === code)!.color);
}

function biomeRgb(code: number): [number, number, number] {
  return rgb(BIOME_TYPES.find((e) => e.code === code)!.color);
}

function makeBuffer(project: MapProject): PixelBuffer {
  const data = new Uint8ClampedArray(project.columns * project.rows * 4);
  data.fill(SENTINEL);
  return { data, width: project.columns, height: project.rows };
}

function pixel(buffer: PixelBuffer, col: number, row: number): number[] {
  const o = (row * buffer.width + col) * 4;
  return Array.from(buffer.data.slice(o, o + 4));
}

// 24x16 map units gives a 6x4 cell grid.
function smallProject(): MapProject {
  const p = createMapProject({ width: 24, height: 16 });
  p.terrain.set([
    TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land, TerrainCode.Land, TerrainCode.Land, TerrainCode.Sea,
    TerrainCode.Land, TerrainCode.Land, TerrainCode.Land, TerrainCode.Land, TerrainCode.Water, TerrainCode.Sea,
    TerrainCode.Sea, TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land, TerrainCode.Land, TerrainCode.Land,
    TerrainCode.Land, TerrainCode.Sea, TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land, TerrainCode.Land,
  ]);
  p.biome.set([
    0, 0, BiomeCode.Grass, BiomeCode.Forest, BiomeCode.None, 0,
    BiomeCode.Sand, BiomeCode.Rocks, BiomeCode.Snow, BiomeCode.Swamp, 0, 0,
    0, 0, 0, BiomeCode.Hills, BiomeCode.Grass, BiomeCode.None,
    BiomeCode.Forest, 0, 0, 0, BiomeCode.Sand, BiomeCode.Hills,
  ]);
  return p;
}

describe('cellColor', () => {
  it('should use the terrain color for sea and water whatever the biome', () => {
    for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
      for (const biome of Object.values(BiomeCode)) {
        expect(Array.from(cellColor(terrain, biome))).toEqual(terrainRgb(terrain));
      }
    }
  });

  it('should use the biome color for land with a biome', () => {
    for (const biome of Object.values(BiomeCode)) {
      if (biome === BiomeCode.None) continue;
      expect(Array.from(cellColor(TerrainCode.Land, biome))).toEqual(biomeRgb(biome));
    }
  });

  it('should use the land terrain color for land without a biome', () => {
    expect(Array.from(cellColor(TerrainCode.Land, BiomeCode.None))).toEqual(
      terrainRgb(TerrainCode.Land),
    );
  });

  it('should render sea, water and land differently', () => {
    const colors = [TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land].map((t) =>
      cellColor(t, BiomeCode.None).join(','),
    );
    expect(new Set(colors).size).toBe(3);
  });

  it('should not throw for codes outside the catalogs', () => {
    expect(() => cellColor(99, 0)).not.toThrow();
    expect(() => cellColor(TerrainCode.Land, 99)).not.toThrow();
    expect(() => cellColor(-1, -1)).not.toThrow();
  });
});

describe('renderCells', () => {
  it('should write every cell as opaque RGB when no rect is given', () => {
    const p = smallProject();
    const buffer = makeBuffer(p);
    renderCells(p, buffer);
    for (let row = 0; row < p.rows; row++) {
      for (let col = 0; col < p.columns; col++) {
        const i = row * p.columns + col;
        expect(pixel(buffer, col, row)).toEqual([...cellColor(p.terrain[i], p.biome[i]), 255]);
      }
    }
  });

  it('should render a default project as uniform sea', () => {
    const p = createMapProject({ width: 16, height: 16 });
    const buffer = makeBuffer(p);
    renderCells(p, buffer);
    const sea = terrainRgb(TerrainCode.Sea);
    for (let col = 0; col < p.columns; col++) {
      expect(pixel(buffer, col, 0)).toEqual([...sea, 255]);
    }
  });

  it('should write only the pixels inside the rect', () => {
    const p = smallProject();
    const buffer = makeBuffer(p);
    renderCells(p, buffer, { minCol: 1, minRow: 1, maxCol: 3, maxRow: 2 });
    for (let row = 0; row < p.rows; row++) {
      for (let col = 0; col < p.columns; col++) {
        const inside = col >= 1 && col <= 3 && row >= 1 && row <= 2;
        const i = row * p.columns + col;
        const expected = inside
          ? [...cellColor(p.terrain[i], p.biome[i]), 255]
          : [SENTINEL, SENTINEL, SENTINEL, SENTINEL];
        expect(pixel(buffer, col, row)).toEqual(expected);
      }
    }
  });

  it('should write a single-cell rect', () => {
    const p = smallProject();
    const buffer = makeBuffer(p);
    renderCells(p, buffer, { minCol: 2, minRow: 0, maxCol: 2, maxRow: 0 });
    expect(pixel(buffer, 2, 0)).toEqual([...cellColor(TerrainCode.Land, BiomeCode.Grass), 255]);
    expect(pixel(buffer, 3, 0)).toEqual([SENTINEL, SENTINEL, SENTINEL, SENTINEL]);
    expect(pixel(buffer, 1, 0)).toEqual([SENTINEL, SENTINEL, SENTINEL, SENTINEL]);
  });

  it('should write only the in-grid part of a rect that overhangs the grid', () => {
    const p = smallProject();
    const buffer = makeBuffer(p);
    expect(() =>
      renderCells(p, buffer, { minCol: -3, minRow: -2, maxCol: 1, maxRow: 0 }),
    ).not.toThrow();
    for (let row = 0; row < p.rows; row++) {
      for (let col = 0; col < p.columns; col++) {
        const inside = col <= 1 && row === 0;
        const i = row * p.columns + col;
        const expected = inside
          ? [...cellColor(p.terrain[i], p.biome[i]), 255]
          : [SENTINEL, SENTINEL, SENTINEL, SENTINEL];
        expect(pixel(buffer, col, row)).toEqual(expected);
      }
    }
  });

  it('should write nothing for a rect wholly outside the grid', () => {
    const p = smallProject();
    for (const rect of [
      { minCol: 10, minRow: 0, maxCol: 12, maxRow: 2 },
      { minCol: 0, minRow: 10, maxCol: 2, maxRow: 12 },
      { minCol: -5, minRow: -5, maxCol: -1, maxRow: -1 },
    ]) {
      const buffer = makeBuffer(p);
      expect(() => renderCells(p, buffer, rect)).not.toThrow();
      expect(Array.from(buffer.data).every((v) => v === SENTINEL)).toBe(true);
    }
  });

  it('should not throw for a buffer that does not match the grid', () => {
    const p = smallProject();
    const buffer: PixelBuffer = { data: new Uint8ClampedArray(8), width: 2, height: 1 };
    expect(() => renderCells(p, buffer)).not.toThrow();
  });
});
