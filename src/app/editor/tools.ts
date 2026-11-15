import { BIOME_TYPES, BiomeCode, TERRAIN_TYPES, TerrainCode, type CatalogEntry } from '../map/catalog';
import type { Brush } from '../map/brush';

export type ToolId =
  | 'pan'
  | 'land'
  | 'water'
  | 'sea'
  | 'grass'
  | 'sand'
  | 'rocks'
  | 'forest'
  | 'snow'
  | 'swamp'
  | 'hills';

export interface ToolDef {
  id: ToolId;
  label: string;
  group: 'view' | 'terrain' | 'biome';
  brush: Brush | null;
}

/** The TERRAIN_TYPES or BIOME_TYPES entry a brush paints, if any. */
export function brushCatalogEntry(brush: Brush): CatalogEntry | undefined {
  return brush.kind === 'terrain'
    ? TERRAIN_TYPES.find((e) => e.code === brush.terrain)
    : BIOME_TYPES.find((e) => e.code === brush.biome);
}

function brushTool(id: ToolId, group: ToolDef['group'], brush: Brush): ToolDef {
  return { id, label: brushCatalogEntry(brush)?.label ?? id, group, brush };
}

function terrainTool(id: ToolId, terrain: TerrainCode): ToolDef {
  return brushTool(id, 'terrain', { kind: 'terrain', terrain });
}

function biomeTool(id: ToolId, biome: BiomeCode): ToolDef {
  return brushTool(id, 'biome', { kind: 'biome', biome });
}

export const TOOLS: readonly ToolDef[] = [
  { id: 'pan', label: 'Pan', group: 'view', brush: null },
  terrainTool('land', TerrainCode.Land),
  terrainTool('water', TerrainCode.Water),
  terrainTool('sea', TerrainCode.Sea),
  biomeTool('grass', BiomeCode.Grass),
  biomeTool('sand', BiomeCode.Sand),
  biomeTool('rocks', BiomeCode.Rocks),
  biomeTool('forest', BiomeCode.Forest),
  biomeTool('snow', BiomeCode.Snow),
  biomeTool('swamp', BiomeCode.Swamp),
  biomeTool('hills', BiomeCode.Hills),
];

export const DEFAULT_TOOL_ID: ToolId = 'land';
