import { BIOME_TYPES, TERRAIN_TYPES, TerrainCode } from './catalog';
import { copyGenerationProvenance, type GenerationProvenance } from './generation-provenance';
import type { MapProject } from './map-project';
import { projectMapScale, unitsPerPixel } from './map-scale';
import { PICTOGRAM_MARKER_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { isCustomSymbol, type PlacedSymbol, type SymbolKind } from './symbols';
import { isResourceKind } from './resources';
import { isCrestItem } from './crests';

/**
 * The structured settlement export: raw, rule-agnostic facts about every settlement-like symbol and
 * its surroundings, for game systems that apply their own rules. Pure TypeScript: no DOM, Angular or Konva.
 */

export const SETTLEMENT_EXPORT_FORMAT = 'fantasy-map-generator.settlements';
export const SETTLEMENT_EXPORT_VERSION = 1;
export const SETTLEMENT_NEARBY_RADIUS = 128;
export const SETTLEMENT_COAST_RADIUS = 24;
/** A label names a settlement when its anchor is within this many map units times the symbol scale. */
export const SETTLEMENT_LABEL_RADIUS = 96;

const EXPORTED_CATEGORIES = ['settlements', 'fortifications', 'markers'] as const;
export type SettlementCategory = (typeof EXPORTED_CATEGORIES)[number];

const CATEGORY_OF_KIND: ReadonlyMap<string, SettlementCategory> = new Map(
  SYMBOL_CATEGORIES.flatMap((category) => {
    const id = EXPORTED_CATEGORIES.find((c) => c === category.id);
    // Pictogram markers (battle, skull, tools …) mark events and resources, not settlements.
    const kinds = category.kinds.filter((kind) => !PICTOGRAM_MARKER_KINDS.includes(kind));
    return id ? kinds.map((kind): [string, SettlementCategory] => [kind, id]) : [];
  }),
);

/** The size class of a 3D settlement, the same classes World generation maps its settlements to. */
export type SettlementSizeClass = 'hamlet' | 'village' | 'town' | 'city' | 'castle' | 'port';

const ISO_SIZE_CLASS: ReadonlyMap<string, SettlementSizeClass> = new Map([
  ['iso-hamlet', 'hamlet'],
  ['iso-village', 'village'],
  ['iso-town', 'town'],
  ['iso-city', 'city'],
  ['iso-castle', 'castle'],
  ['iso-port', 'port'],
]);

export interface SettlementExportScale {
  distance: number;
  unit: string;
  unitsPerPixel: number;
}

export interface SettlementExportMap {
  name: string;
  width: number;
  height: number;
  scale?: SettlementExportScale;
  generation?: GenerationProvenance;
}

export interface ExportedSettlement {
  id: string;
  kind: SymbolKind;
  category: SettlementCategory;
  /** Only on 3D settlements, whose kind does not name its size the way the illustrated kinds do. */
  sizeClass?: SettlementSizeClass;
  name: string | null;
  nameSource: 'notes' | 'label' | null;
  description?: string;
  x: number;
  y: number;
  terrain: string;
  biome: string;
  coastal: boolean;
  nearWater: boolean;
  nearbySymbols: Record<string, number>;
  nearbyBiomes: Record<string, number>;
  roads: number;
}

export interface SettlementExport {
  format: typeof SETTLEMENT_EXPORT_FORMAT;
  version: typeof SETTLEMENT_EXPORT_VERSION;
  map: SettlementExportMap;
  nearbyRadius: number;
  coastRadius: number;
  settlements: ExportedSettlement[];
}

interface Point {
  x: number;
  y: number;
}

const round = (value: number, decimals: number): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

const present = (text: string | undefined): text is string => !!text && text.trim() !== '';

const catalogId = (entries: typeof TERRAIN_TYPES, code: number): string =>
  entries.find((entry) => entry.code === code)?.id ?? 'unknown';

function sortedRecord(counts: Map<string, number>, map: (value: number) => number = (v) => v): Record<string, number> {
  const record: Record<string, number> = {};
  for (const key of [...counts.keys()].sort()) record[key] = map(counts.get(key)!);
  return record;
}

/** Calls visit with the index of every grid cell whose rectangle lies within radius of the point. */
function forEachCellWithin(project: MapProject, point: Point, radius: number, visit: (index: number) => void): void {
  const size = project.cellSize;
  const minCol = Math.max(0, Math.floor((point.x - radius) / size));
  const maxCol = Math.min(project.columns - 1, Math.floor((point.x + radius) / size));
  const minRow = Math.max(0, Math.floor((point.y - radius) / size));
  const maxRow = Math.min(project.rows - 1, Math.floor((point.y + radius) / size));
  const limit = radius * radius;
  for (let row = minRow; row <= maxRow; row++) {
    const top = row * size;
    const dy = point.y < top ? top - point.y : point.y > top + size ? point.y - top - size : 0;
    for (let col = minCol; col <= maxCol; col++) {
      const left = col * size;
      const dx = point.x < left ? left - point.x : point.x > left + size ? point.x - left - size : 0;
      if (dx * dx + dy * dy <= limit) visit(row * project.columns + col);
    }
  }
}

function cellIndexAt(project: MapProject, point: Point): number {
  const col = Math.min(project.columns - 1, Math.max(0, Math.floor(point.x / project.cellSize)));
  const row = Math.min(project.rows - 1, Math.max(0, Math.floor(point.y / project.cellSize)));
  return row * project.columns + col;
}

function segmentDistanceSquared(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x, vy = b.y - a.y;
  const lengthSquared = vx * vx + vy * vy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / lengthSquared));
  const dx = a.x + t * vx - p.x, dy = a.y + t * vy - p.y;
  return dx * dx + dy * dy;
}

function polylineWithin(points: readonly Point[], p: Point, radius: number): boolean {
  const limit = radius * radius;
  if (points.length === 1) return segmentDistanceSquared(p, points[0], points[0]) <= limit;
  for (let i = 1; i < points.length; i++) {
    if (segmentDistanceSquared(p, points[i - 1], points[i]) <= limit) return true;
  }
  return false;
}

function settlementName(project: MapProject, symbol: PlacedSymbol): Pick<ExportedSettlement, 'name' | 'nameSource'> {
  if (present(symbol.name)) return { name: symbol.name, nameSource: 'notes' };
  const radius = SETTLEMENT_LABEL_RADIUS * symbol.scale;
  const limit = radius * radius;
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const label of project.labels) {
    if (!present(label.text)) continue;
    const dx = label.x - symbol.x, dy = label.y - symbol.y;
    const distance = dx * dx + dy * dy;
    if (distance <= limit && distance < bestDistance) {
      best = label.text;
      bestDistance = distance;
    }
  }
  return best === null ? { name: null, nameSource: null } : { name: best, nameSource: 'label' };
}

function exportedSettlement(project: MapProject, symbol: PlacedSymbol, index: number, category: SettlementCategory): ExportedSettlement {
  const point = { x: symbol.x, y: symbol.y };
  const under = cellIndexAt(project, point);

  let coastal = false, nearWater = false;
  forEachCellWithin(project, point, SETTLEMENT_COAST_RADIUS, (cell) => {
    if (project.terrain[cell] === TerrainCode.Sea) coastal = true;
    else if (project.terrain[cell] === TerrainCode.Water) nearWater = true;
  });

  const biomeCounts = new Map<string, number>();
  let landCells = 0;
  forEachCellWithin(project, point, SETTLEMENT_NEARBY_RADIUS, (cell) => {
    if (project.terrain[cell] !== TerrainCode.Land) return;
    const id = catalogId(BIOME_TYPES, project.biome[cell]);
    biomeCounts.set(id, (biomeCounts.get(id) ?? 0) + 1);
    landCells++;
  });

  const symbolCounts = new Map<string, number>();
  const nearbyLimit = SETTLEMENT_NEARBY_RADIUS * SETTLEMENT_NEARBY_RADIUS;
  project.symbols.forEach((other, otherIndex) => {
    if (otherIndex === index || isCustomSymbol(other) || isResourceKind(other.kind) || isCrestItem(other)) return;
    const dx = other.x - point.x, dy = other.y - point.y;
    if (dx * dx + dy * dy <= nearbyLimit) symbolCounts.set(other.kind, (symbolCounts.get(other.kind) ?? 0) + 1);
  });

  const roads = project.paths.filter((path) =>
    path.kind === 'road' && path.points.length > 0 && polylineWithin(path.points, point, SETTLEMENT_COAST_RADIUS)).length;

  return {
    id: `s${index}`,
    kind: symbol.kind as SymbolKind,
    category,
    ...(ISO_SIZE_CLASS.has(symbol.kind) ? { sizeClass: ISO_SIZE_CLASS.get(symbol.kind) } : {}),
    ...settlementName(project, symbol),
    ...(present(symbol.description) ? { description: symbol.description } : {}),
    x: round(symbol.x, 1),
    y: round(symbol.y, 1),
    terrain: catalogId(TERRAIN_TYPES, project.terrain[under]),
    biome: catalogId(BIOME_TYPES, project.biome[under]),
    coastal,
    nearWater,
    nearbySymbols: sortedRecord(symbolCounts),
    nearbyBiomes: sortedRecord(biomeCounts, (count) => round(count / landCells, 3)),
    roads,
  };
}

function exportedMap(project: MapProject): SettlementExportMap {
  const map: SettlementExportMap = { name: project.settings.name, width: project.width, height: project.height };
  const scale = projectMapScale(project);
  const perPixel = unitsPerPixel(scale, project.width);
  if (scale && perPixel !== null) map.scale = { distance: scale.distance, unit: scale.unit, unitsPerPixel: perPixel };
  if (project.settings.generation) map.generation = copyGenerationProvenance(project.settings.generation);
  return map;
}

/** The settlement export of a project; deterministic, never mutates the project. */
export function buildSettlementExport(project: MapProject): SettlementExport {
  const settlements: ExportedSettlement[] = [];
  project.symbols.forEach((symbol, index) => {
    if (isCustomSymbol(symbol)) return;
    const category = CATEGORY_OF_KIND.get(symbol.kind);
    if (category) settlements.push(exportedSettlement(project, symbol, index, category));
  });
  return {
    format: SETTLEMENT_EXPORT_FORMAT,
    version: SETTLEMENT_EXPORT_VERSION,
    map: exportedMap(project),
    nearbyRadius: SETTLEMENT_NEARBY_RADIUS,
    coastRadius: SETTLEMENT_COAST_RADIUS,
    settlements,
  };
}
