import {
  BIOME_TYPES,
  BiomeCode,
  CatalogEntry,
  DEFAULT_LAND_BIOME,
  TERRAIN_TYPES,
  TerrainCode,
} from './catalog';

describe('catalog codes', () => {
  it('should export the terrain codes as a const object', () => {
    expect(TerrainCode).toEqual({ Sea: 0, Water: 1, Land: 2 });
  });

  it('should export the biome codes as a const object', () => {
    expect(BiomeCode).toEqual({
      None: 0,
      Grass: 1,
      Sand: 2,
      Rocks: 3,
      Forest: 4,
      Snow: 5,
      Swamp: 6,
      Hills: 7,
    });
  });

  it('should default painted land to Grass', () => {
    expect(DEFAULT_LAND_BIOME).toBe(BiomeCode.Grass);
    expect(DEFAULT_LAND_BIOME).toBe(1);
  });
});

describe('catalog entries', () => {
  it('should list exactly the three terrain types in order', () => {
    expect(TERRAIN_TYPES.map((e) => [e.id, e.label, e.code])).toEqual([
      ['sea', 'Sea', TerrainCode.Sea],
      ['water', 'Water', TerrainCode.Water],
      ['land', 'Land', TerrainCode.Land],
    ]);
  });

  it('should list exactly the eight biome types in order', () => {
    expect(BIOME_TYPES.map((e) => [e.id, e.label, e.code])).toEqual([
      ['none', 'None', BiomeCode.None],
      ['grass', 'Grass/Plains', BiomeCode.Grass],
      ['sand', 'Sand/Desert', BiomeCode.Sand],
      ['rocks', 'Rocks', BiomeCode.Rocks],
      ['forest', 'Forest', BiomeCode.Forest],
      ['snow', 'Snow', BiomeCode.Snow],
      ['swamp', 'Swamp', BiomeCode.Swamp],
      ['hills', 'Hills', BiomeCode.Hills],
    ]);
  });

  const catalogs: [string, readonly CatalogEntry[]][] = [
    ['terrain', TERRAIN_TYPES],
    ['biome', BIOME_TYPES],
  ];

  for (const [name, entries] of catalogs) {
    it(`should give every ${name} entry a #rrggbb color`, () => {
      for (const entry of entries) {
        expect(entry.color).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    });

    it(`should keep ${name} codes, ids and colors unique`, () => {
      expect(new Set(entries.map((e) => e.code)).size).toBe(entries.length);
      expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
      expect(new Set(entries.map((e) => e.color.toLowerCase())).size).toBe(entries.length);
    });
  }
});
