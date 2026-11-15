export const TerrainCode = { Sea: 0, Water: 1, Land: 2 } as const;
export type TerrainCode = (typeof TerrainCode)[keyof typeof TerrainCode];

export const BiomeCode = {
  None: 0,
  Grass: 1,
  Sand: 2,
  Rocks: 3,
  Forest: 4,
  Snow: 5,
  Swamp: 6,
  Hills: 7,
} as const;
export type BiomeCode = (typeof BiomeCode)[keyof typeof BiomeCode];

export interface CatalogEntry {
  code: number;
  id: string;
  label: string;
  color: string;
}

export const TERRAIN_TYPES: readonly CatalogEntry[] = [
  { code: TerrainCode.Sea, id: 'sea', label: 'Sea', color: '#1f4e79' },
  { code: TerrainCode.Water, id: 'water', label: 'Water', color: '#4f8fc0' },
  { code: TerrainCode.Land, id: 'land', label: 'Land', color: '#c8b98a' },
];

// The None colour is never rendered: Land + None falls back to the Land terrain colour.
export const BIOME_TYPES: readonly CatalogEntry[] = [
  { code: BiomeCode.None, id: 'none', label: 'None', color: '#d9d0b4' },
  { code: BiomeCode.Grass, id: 'grass', label: 'Grass/Plains', color: '#7fb24a' },
  { code: BiomeCode.Sand, id: 'sand', label: 'Sand/Desert', color: '#e6d08a' },
  { code: BiomeCode.Rocks, id: 'rocks', label: 'Rocks', color: '#8a8580' },
  { code: BiomeCode.Forest, id: 'forest', label: 'Forest', color: '#2f6b2f' },
  { code: BiomeCode.Snow, id: 'snow', label: 'Snow', color: '#f4f6f8' },
  { code: BiomeCode.Swamp, id: 'swamp', label: 'Swamp', color: '#5a6b3a' },
  { code: BiomeCode.Hills, id: 'hills', label: 'Hills', color: '#a68b5b' },
];

export const DEFAULT_LAND_BIOME = BiomeCode.Grass;
