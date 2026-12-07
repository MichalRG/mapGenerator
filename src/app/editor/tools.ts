import { BIOME_TYPES, BiomeCode, TERRAIN_TYPES, TerrainCode, type CatalogEntry } from '../map/catalog';
import type { Brush } from '../map/brush';
import type { MapLayer } from '../map/layers';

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
  | 'hills'
  | 'wilds'
  | 'place-symbol'
  | 'select-symbol'
  | 'erase-symbol'
  | 'draw-path'
  | 'select-path'
  | 'erase-path'
  | 'draw-region'
  | 'select-region'
  | 'add-label'
  | 'select-label'
  | 'erase-label'
  | 'measure'
  | 'resource'
  | 'crest';

export interface ToolDef {
  id: ToolId;
  label: string;
  group: 'view' | 'terrain' | 'biome' | 'symbol' | 'resource' | 'path' | 'region' | 'label';
  // Cracks are selected through Wilds Effect, never a separate tool.
  brush: Exclude<Brush, { kind: 'cracks' }> | null;
}

/** The TERRAIN_TYPES or BIOME_TYPES entry a brush paints, if any. */
export function brushCatalogEntry(brush: Brush): CatalogEntry | undefined {
  if (brush.kind === 'wilds' || brush.kind === 'cracks') return undefined;
  return brush.kind === 'terrain'
    ? TERRAIN_TYPES.find((e) => e.code === brush.terrain)
    : BIOME_TYPES.find((e) => e.code === brush.biome);
}

/** Whether the tool can Bucket fill: terrain and biome brushes can; Wilds paint with the brush only. */
export function toolSupportsBucket(tool: ToolDef): boolean {
  return tool.brush !== null && tool.brush.kind !== 'wilds';
}

function brushTool(id: ToolId, group: ToolDef['group'], brush: NonNullable<ToolDef['brush']>): ToolDef {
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
  // Measure shows the distance of a dragged line; it never changes the document.
  { id: 'measure', label: 'Measure', group: 'view', brush: null },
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

/**
 * The Wilds overlay brush (dust and grass tufts on Land), kept apart from TOOLS like the other groups but
 * listed right after it, so the Biomes group shows it after the biome brushes. The store sets the
 * painted code from the Wilds Mode and Style.
 */
export const WILDS_TOOLS: readonly ToolDef[] = [
  { id: 'wilds', label: 'Wilds', group: 'biome', brush: { kind: 'wilds', wilds: 1 } },
];

/** Symbol tools, kept apart from TOOLS so the terrain and biome tool list stays unchanged. */
export const SYMBOL_TOOLS: readonly ToolDef[] = [
  { id: 'place-symbol', label: 'Place symbol', group: 'symbol', brush: null },
  { id: 'select-symbol', label: 'Select symbol', group: 'symbol', brush: null },
  { id: 'erase-symbol', label: 'Erase symbol', group: 'symbol', brush: null },
];

/**
 * The Resource tool (Resources layer) and the Crest tool (Crests layer), each placing the item chosen in
 * its own picker. Both sit in the Resources group of the toolbar.
 */
export const RESOURCE_TOOLS: readonly ToolDef[] = [
  { id: 'resource', label: 'Resource', group: 'resource', brush: null },
  { id: 'crest', label: 'Crest', group: 'resource', brush: null },
];

/** Path tools (rivers, roads, sea routes), kept apart from TOOLS and SYMBOL_TOOLS. */
export const PATH_TOOLS: readonly ToolDef[] = [
  { id: 'draw-path', label: 'Draw path', group: 'path', brush: null },
  { id: 'select-path', label: 'Select path', group: 'path', brush: null },
  { id: 'erase-path', label: 'Erase path', group: 'path', brush: null },
];

/** Label tools (S4b2a), kept apart from the other groups; the Toolbar shows them from S4b2b. */
export const LABEL_TOOLS: readonly ToolDef[] = [
  { id: 'add-label', label: 'Add label', group: 'label', brush: null },
  { id: 'select-label', label: 'Select label', group: 'label', brush: null },
  { id: 'erase-label', label: 'Erase label', group: 'label', brush: null },
];

export const REGION_TOOLS: readonly ToolDef[] = [
  { id: 'draw-region', label: 'Draw region', group: 'region', brush: null },
  { id: 'select-region', label: 'Select region', group: 'region', brush: null },
];

/**
 * Every selectable tool: TOOLS, WILDS_TOOLS, SYMBOL_TOOLS, PATH_TOOLS, REGION_TOOLS, LABEL_TOOLS and RESOURCE_TOOLS. The store and the toolbar both use this list,
 * so they cannot drift apart. Look ids up with find, never through an object index.
 */
export const ALL_TOOLS: readonly ToolDef[] = [...TOOLS, ...WILDS_TOOLS, ...SYMBOL_TOOLS, ...PATH_TOOLS, ...REGION_TOOLS, ...LABEL_TOOLS, ...RESOURCE_TOOLS];

/**
 * The map layer a tool works on (P1 LAYERS L1), for the status-line note: symbol, path and label tools
 * give their layer; the Land terrain tool and every biome tool give 'land'; the Water and Sea terrain
 * tools give 'water'; Pan and Measure give null.
 */
export function toolLayer(tool: ToolDef): MapLayer | null {
  switch (tool.group) {
    case 'symbol':
      return 'symbols';
    case 'resource':
      return tool.id === 'crest' ? 'crests' : 'resources';
    case 'path':
      return 'paths';
    case 'region':
      return 'regions';
    case 'label':
      return 'labels';
    case 'biome':
      return 'land';
    case 'terrain':
      return tool.brush?.kind === 'terrain' && tool.brush.terrain === TerrainCode.Land ? 'land' : 'water';
    default:
      return null;
  }
}

/**
 * The layers whose lock can block a tool (P1 LAYERS L2), for the status-line lock notes: symbol, path
 * and label tools give their layer; biome tools give Land; the Land, Water and Sea terrain tools give
 * Land and then Water, because either lock can block them; Pan gives none.
 */
export function toolLockLayers(tool: ToolDef): MapLayer[] {
  if (tool.group === 'terrain') return ['land', 'water'];
  const layer = toolLayer(tool);
  return layer === null ? [] : [layer];
}
