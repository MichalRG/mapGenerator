import { BIOME_TYPES, BiomeCode, TERRAIN_TYPES, TerrainCode } from '../map/catalog';
import { DEFAULT_TOOL_ID, TOOLS, type ToolId } from './tools';

describe('TOOLS', () => {
  it('lists the tools in the documented order', () => {
    const ids: ToolId[] = TOOLS.map((t) => t.id);
    expect(ids).toEqual([
      'pan',
      'measure',
      'land',
      'water',
      'sea',
      'grass',
      'sand',
      'rocks',
      'forest',
      'snow',
      'swamp',
      'hills',
    ]);
  });

  it('has unique ids', () => {
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
  });

  it('uses the documented labels', () => {
    expect(TOOLS.map((t) => t.label)).toEqual([
      'Pan',
      'Measure',
      'Land',
      'Water',
      'Sea',
      'Grass/Plains',
      'Sand/Desert',
      'Rocks',
      'Forest',
      'Snow',
      'Swamp',
      'Hills',
    ]);
  });

  it('defines pan as a view tool without a brush', () => {
    const pan = TOOLS.find((t) => t.id === 'pan');
    expect(pan).toEqual({ id: 'pan', label: 'Pan', group: 'view', brush: null });
  });

  it('maps land, water and sea to terrain brushes', () => {
    const byId = (id: ToolId) => TOOLS.find((t) => t.id === id);
    expect(byId('land')?.group).toBe('terrain');
    expect(byId('water')?.group).toBe('terrain');
    expect(byId('sea')?.group).toBe('terrain');
    expect(byId('land')?.brush).toEqual({ kind: 'terrain', terrain: TerrainCode.Land });
    expect(byId('water')?.brush).toEqual({ kind: 'terrain', terrain: TerrainCode.Water });
    expect(byId('sea')?.brush).toEqual({ kind: 'terrain', terrain: TerrainCode.Sea });
  });

  it('maps each biome tool to its biome brush', () => {
    const expected: Record<string, number> = {
      grass: BiomeCode.Grass,
      sand: BiomeCode.Sand,
      rocks: BiomeCode.Rocks,
      forest: BiomeCode.Forest,
      snow: BiomeCode.Snow,
      swamp: BiomeCode.Swamp,
      hills: BiomeCode.Hills,
    };
    for (const [id, biome] of Object.entries(expected)) {
      const tool = TOOLS.find((t) => t.id === id);
      expect(tool?.group).toBe('biome');
      expect(tool?.brush).toEqual({ kind: 'biome', biome });
    }
  });

  it('keeps terrain and biome labels equal to the catalog labels', () => {
    const terrainLabels = TERRAIN_TYPES.map((t) => t.label);
    const biomeLabels = BIOME_TYPES.map((t) => t.label);
    for (const tool of TOOLS.filter((t) => t.group === 'terrain')) {
      expect(terrainLabels).toContain(tool.label);
    }
    for (const tool of TOOLS.filter((t) => t.group === 'biome')) {
      expect(biomeLabels).toContain(tool.label);
    }
  });

  it('offers no clear-biome tool', () => {
    expect(TOOLS.some((t) => (t.id as string) === 'none')).toBe(false);
    expect(TOOLS.filter((t) => t.group === 'biome')).toHaveLength(7);
  });

  it('defaults to the land tool', () => {
    expect(DEFAULT_TOOL_ID).toBe('land');
    expect(TOOLS.some((t) => t.id === DEFAULT_TOOL_ID)).toBe(true);
  });
});
