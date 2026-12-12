import type { Point } from './coordinates';
import { copyLegend, type MapLegend } from './map-legend';
import type { BiomeCode } from './catalog';
import { copyBiomeLooks, setProjectBiomeLooks, type BiomeLooks } from './biome-looks';
import { copyGenerationProvenance, type GenerationProvenance } from './generation-provenance';
import { MAX_HISTORY, applyPatch, type EditPatch } from './history';
import { copyPlacedLabel, effectiveLabelBackground, type PlacedLabel } from './labels';
import { setProjectDescription, type CellRect, type MapProject } from './map-project';
import type { PlaceNotes } from './place-notes';
import { copyPlacedPath, type PlacedPath } from './paths';
import { copyPlacedRegion, type PlacedRegion } from './regions';
import { copyPlacedSymbol, symbolUsesAsset, type PlacedSymbol } from './symbols';
import { setSymbolAttributeField, type SymbolAttributeKey, type SymbolAttributeValues } from './symbol-attributes';
import { setProjectWaterTextureRandomise, type WaterTextureRandomise } from './water-textures';

/**
 * One undo/redo history for terrain and biome strokes, symbol, path and label edits, capped together.
 * Pure TypeScript: no DOM, Angular or Konva.
 */

export type HistoryEntry =
  | { type: 'legend-edit'; before: MapLegend | undefined; after: MapLegend | undefined }
  | { type: 'biome-look'; biome: BiomeCode; before: BiomeLooks; after: BiomeLooks }
  | { type: 'water-texture-randomise'; before: WaterTextureRandomise | null; after: WaterTextureRandomise | null }
  | { type: 'stroke'; patch: EditPatch }
  | { type: 'symbol-add'; index: number; symbol: PlacedSymbol }
  | { type: 'symbol-scatter'; index: number; symbols: readonly PlacedSymbol[] }
  | { type: 'symbol-move'; index: number; from: Point; to: Point }
  | { type: 'symbol-scale'; scale: number; items: readonly { index: number; before: number }[] }
  | { type: 'symbol-shade'; index: number; before: number | undefined; after: number | undefined }
  | { type: 'symbol-mirror'; index: number; before: boolean | undefined; after: true | undefined }
  | { type: 'symbol-opacity'; index: number; before: number | undefined; after: number | undefined }
  | {
    type: 'symbol-attribute'; key: SymbolAttributeKey; index: number;
    before: SymbolAttributeValues[SymbolAttributeKey] | undefined; after: SymbolAttributeValues[SymbolAttributeKey] | undefined;
  }
  | { type: 'symbol-delete'; index: number; symbol: PlacedSymbol }
  | { type: 'symbol-delete-many'; items: readonly { index: number; symbol: PlacedSymbol }[] }
  | { type: 'path-add'; index: number; path: PlacedPath }
  | { type: 'path-delete'; index: number; path: PlacedPath }
  | { type: 'path-edit'; index: number; before: PlacedPath; after: PlacedPath }
  | { type: 'label-add'; index: number; label: PlacedLabel }
  | { type: 'label-delete'; index: number; label: PlacedLabel }
  | { type: 'label-edit'; index: number; before: PlacedLabel; after: PlacedLabel }
  | { type: 'region-add'; index: number; region: PlacedRegion }
  | { type: 'region-delete'; index: number; region: PlacedRegion }
  | { type: 'region-edit'; index: number; before: PlacedRegion; after: PlacedRegion }
  | { type: 'details-edit'; field: 'title' | 'description'; before: string; after: string }
  | { type: 'note-edit'; target: 'symbol' | 'label' | 'region'; index: number; field: keyof PlaceNotes; before: string; after: string }
  | GenerateHistoryEntry;

/**
 * The symbols, paths and labels a keep-off dialog generation removed before inserting its
 * decorations (S5d). Each array holds the whole slot as it was, in order; absent means nothing of
 * that kind was removed. Undo restores them at index 0 after removing the decorations; redo removes
 * the first removedX.length items again.
 */
export interface GenerateRemovedItems {
  removedSymbols?: PlacedSymbol[];
  removedPaths?: PlacedPath[];
  removedLabels?: PlacedLabel[];
  removedRegions?: PlacedRegion[];
}

/**
 * One landmass generation: the packed cells ((wilds << 6) | (terrain << 3) | biome, one byte per cell) before and
 * after it, the decorations it inserted at insertIndex and, optionally, the items it removed
 * (GenerateRemovedItems). Costs 2 bytes per cell plus the copies of the items.
 */
export interface GenerateHistoryEntry extends GenerateRemovedItems {
  cracks?: { before: Uint8Array | null; after: Uint8Array | null };
  labels?: PlacedLabel[];
  labelInsertIndex?: number;
  paths?: PlacedPath[];
  pathInsertIndex?: number;
  biomeLooks?: BiomeLooks;
  /** The generation provenance before and after this step; null means none. */
  provenance?: { before: GenerationProvenance | null; after: GenerationProvenance | null };
  type: 'generate';
  before: Uint8Array;
  after: Uint8Array;
  insertIndex: number;
  symbols: PlacedSymbol[];
}

/**
 * The effect of undoing or redoing a generation: the full-map rect, whether symbols changed
 * (decorations or removed symbols), and, only for entries with removal fields, whether paths and
 * labels changed.
 */
export interface GenerateHistoryEffect {
  biomeLooks?: boolean;
  provenance?: boolean;
  type: 'generate';
  rect: CellRect;
  symbols: boolean;
  paths?: boolean;
  labels?: boolean;
  regions?: boolean;
}

/** Packs each cell as (wilds << 6) | (terrain << 3) | biome into a fresh array; absent Wilds pack as 0. */
export function packCells(terrain: Uint8Array, biome: Uint8Array, wilds?: Uint8Array): Uint8Array {
  const packed = new Uint8Array(terrain.length);
  for (let i = 0; i < packed.length; i++) {
    packed[i] = ((wilds?.[i] ?? 0) & 3) << 6 | ((terrain[i] & 7) << 3) | (biome[i] & 7);
  }
  return packed;
}

/**
 * Writes packCells output back into the project rasters when the length matches; the Wilds raster is
 * created for a non-zero value and removed when every cell is 0.
 */
export function unpackCells(project: MapProject, packed: Uint8Array): void {
  if (packed.length !== project.terrain.length || packed.length !== project.biome.length) return;
  let wilds = project.wilds && project.wilds.length === packed.length ? project.wilds : null;
  let any = false;
  for (let i = 0; i < packed.length; i++) {
    const v = packed[i];
    project.terrain[i] = (v >> 3) & 7;
    project.biome[i] = v & 7;
    const w = v >> 6;
    if (w !== 0) {
      any = true;
      wilds ??= new Uint8Array(packed.length);
    }
    if (wilds) wilds[i] = w;
  }
  if (any && wilds) project.wilds = wilds;
  else delete project.wilds;
}

/** What an undo or redo changed, or null for an empty stack. Metadata effects do not redraw the map. */
export type HistoryEffect =
  | { type: 'legend' }
  | { type: 'biome-looks' }
  | { type: 'water-texture-randomise' }
  | { type: 'region'; rect: CellRect }
  | { type: 'symbols' }
  | { type: 'paths' }
  | { type: 'labels'; backgroundIndex?: number }
  | { type: 'regions' }
  | { type: 'details' }
  | { type: 'notes' }
  | GenerateHistoryEffect
  | null;

// Keeps the asset reference of a custom symbol (A1).
function copySymbol(s: PlacedSymbol): PlacedSymbol {
  return copyPlacedSymbol(s);
}

function copyPath(p: PlacedPath): PlacedPath {
  return copyPlacedPath(p);
}

// Entries own copies, so later mutations of project.symbols or of the pushed object never alter history.
function copyEntry(entry: HistoryEntry): HistoryEntry {
  switch (entry.type) {
    case 'legend-edit':
      return { ...entry, before: entry.before && copyLegend(entry.before), after: entry.after && copyLegend(entry.after) };
    case 'biome-look':
      return { ...entry, before: copyBiomeLooks(entry.before), after: copyBiomeLooks(entry.after) };
    case 'water-texture-randomise':
      return { ...entry, before: entry.before && { ...entry.before }, after: entry.after && { ...entry.after } };
    case 'symbol-scatter':
      return { ...entry, symbols: entry.symbols.map(copySymbol) };
    case 'symbol-scale':
      return { ...entry, items: entry.items.map((item) => ({ ...item })) };
    case 'region-add':
    case 'region-delete':
      return { ...entry, region: copyPlacedRegion(entry.region) };
    case 'region-edit':
      return { ...entry, before: copyPlacedRegion(entry.before), after: copyPlacedRegion(entry.after) };
    case 'details-edit':
    case 'note-edit':
    case 'symbol-shade':
    case 'symbol-mirror':
    case 'symbol-opacity':
    case 'symbol-attribute':
      return { ...entry };
    case 'stroke':
      return { type: 'stroke', patch: entry.patch };
    case 'symbol-add':
    case 'symbol-delete':
      return { type: entry.type, index: entry.index, symbol: copySymbol(entry.symbol) };
    case 'symbol-delete-many':
      return { type: entry.type, items: entry.items.map(({ index, symbol }) => ({ index, symbol: copySymbol(symbol) })) };
    case 'symbol-move':
      return {
        type: 'symbol-move',
        index: entry.index,
        from: { x: entry.from.x, y: entry.from.y },
        to: { x: entry.to.x, y: entry.to.y },
      };
    case 'path-add':
    case 'path-delete':
      return { type: entry.type, index: entry.index, path: copyPath(entry.path) };
    case 'path-edit':
      return {
        type: 'path-edit',
        index: entry.index,
        before: copyPath(entry.before),
        after: copyPath(entry.after),
      };
    case 'label-add':
    case 'label-delete':
      return { type: entry.type, index: entry.index, label: copyPlacedLabel(entry.label) };
    case 'label-edit':
      return {
        type: 'label-edit',
        index: entry.index,
        before: copyPlacedLabel(entry.before),
        after: copyPlacedLabel(entry.after),
      };
    case 'generate': {
      const copy: GenerateHistoryEntry = {
        type: 'generate',
        before: entry.before.slice(),
        after: entry.after.slice(),
        insertIndex: entry.insertIndex,
        symbols: entry.symbols.map(copySymbol),
      };
      if (entry.cracks) copy.cracks = { before: entry.cracks.before?.slice() ?? null, after: entry.cracks.after?.slice() ?? null };
      if (entry.removedSymbols) copy.removedSymbols = entry.removedSymbols.map(copySymbol);
      if (entry.removedPaths) copy.removedPaths = entry.removedPaths.map(copyPath);
      if (entry.paths) {
        copy.paths = entry.paths.map(copyPath);
        copy.pathInsertIndex = entry.pathInsertIndex;
      }
      if (entry.labels) {
        copy.labels = entry.labels.map(copyPlacedLabel);
        copy.labelInsertIndex = entry.labelInsertIndex;
      }
      if (entry.removedLabels) copy.removedLabels = entry.removedLabels.map(copyPlacedLabel);
      if (entry.removedRegions) copy.removedRegions = entry.removedRegions.map(copyPlacedRegion);
      if (entry.biomeLooks) copy.biomeLooks = copyBiomeLooks(entry.biomeLooks);
      if (entry.provenance) copy.provenance = copyProvenancePair(entry.provenance);
      return copy;
    }
  }
}

/** Inserts fresh copies of items at index, one by one, so no call spreads thousands of arguments. */
function insertCopies<T>(target: T[], index: number, items: readonly T[], copy: (item: T) => T): void {
  const tail = target.splice(index);
  for (const item of items) target.push(copy(item));
  for (const item of tail) target.push(item);
}

function copyProvenancePair(pair: NonNullable<GenerateHistoryEntry['provenance']>): NonNullable<GenerateHistoryEntry['provenance']> {
  return {
    before: pair.before ? copyGenerationProvenance(pair.before) : null,
    after: pair.after ? copyGenerationProvenance(pair.after) : null,
  };
}

function hasRemovalFields(entry: GenerateHistoryEntry): boolean {
  return entry.removedSymbols !== undefined || entry.removedPaths !== undefined || entry.removedLabels !== undefined || entry.removedRegions !== undefined;
}

function apply(project: MapProject, entry: HistoryEntry, direction: 'undo' | 'redo'): HistoryEffect {
  switch (entry.type) {
    case 'legend-edit': {
      const value = direction === 'undo' ? entry.before : entry.after;
      if (value) project.legend = copyLegend(value);
      else delete project.legend;
      return { type: 'legend' };
    }
    case 'biome-look': {
      const looks = { ...project.settings.biomeLooks };
      delete looks[entry.biome];
      Object.assign(looks, direction === 'undo' ? entry.before : entry.after);
      setProjectBiomeLooks(project, looks);
      return { type: 'biome-looks' };
    }
    case 'water-texture-randomise':
      setProjectWaterTextureRandomise(project, direction === 'undo' ? entry.before : entry.after);
      return { type: 'water-texture-randomise' };
    case 'symbol-scatter':
      if (direction === 'undo') project.symbols.splice(entry.index, entry.symbols.length);
      else insertCopies(project.symbols, entry.index, entry.symbols, copySymbol);
      return { type: 'symbols' };
    case 'region-add':
      if (direction === 'undo') project.regions.splice(entry.index, 1);
      else project.regions.splice(entry.index, 0, copyPlacedRegion(entry.region));
      return { type: 'regions' };
    case 'region-delete':
      if (direction === 'undo') project.regions.splice(entry.index, 0, copyPlacedRegion(entry.region));
      else project.regions.splice(entry.index, 1);
      return { type: 'regions' };
    case 'region-edit':
      if (entry.index < project.regions.length) project.regions[entry.index] = copyPlacedRegion(direction === 'undo' ? entry.before : entry.after);
      return { type: 'regions' };
    case 'details-edit': {
      const text = direction === 'undo' ? entry.before : entry.after;
      if (entry.field === 'title') project.settings.name = text;
      else setProjectDescription(project, text);
      return { type: 'details' };
    }
    case 'note-edit': {
      const item = entry.target === 'symbol' ? project.symbols[entry.index] : entry.target === 'label' ? project.labels[entry.index] : project.regions[entry.index];
      const text = direction === 'undo' ? entry.before : entry.after;
      if (item) {
        if (text === '') delete item[entry.field];
        else item[entry.field] = text;
      }
      return { type: 'notes' };
    }
    case 'stroke': {
      const rect = applyPatch(project, entry.patch, direction);
      return rect ? { type: 'region', rect } : null;
    }
    case 'symbol-add':
      if (direction === 'undo') project.symbols.splice(entry.index, 1);
      else project.symbols.splice(entry.index, 0, copySymbol(entry.symbol));
      return { type: 'symbols' };
    case 'symbol-delete':
      if (direction === 'undo') project.symbols.splice(entry.index, 0, copySymbol(entry.symbol));
      else project.symbols.splice(entry.index, 1);
      return { type: 'symbols' };
    case 'symbol-delete-many':
      if (direction === 'undo') {
        for (const { index, symbol } of entry.items) project.symbols.splice(index, 0, copySymbol(symbol));
      } else {
        for (let i = entry.items.length - 1; i >= 0; i--) project.symbols.splice(entry.items[i].index, 1);
      }
      return { type: 'symbols' };
    case 'symbol-shade': {
      const target = project.symbols[entry.index];
      const shade = direction === 'undo' ? entry.before : entry.after;
      if (target) {
        if (shade === undefined) delete target.shade;
        else target.shade = shade;
      }
      return { type: 'symbols' };
    }
    case 'symbol-mirror': {
      const target = project.symbols[entry.index];
      const mirror = direction === 'undo' ? entry.before : entry.after;
      if (target) {
        if (mirror === undefined) delete target.mirror;
        else target.mirror = mirror;
      }
      return { type: 'symbols' };
    }
    case 'symbol-opacity': {
      const target = project.symbols[entry.index];
      const opacity = direction === 'undo' ? entry.before : entry.after;
      if (target) {
        if (opacity === undefined) delete target.opacity;
        else target.opacity = opacity;
      }
      return { type: 'symbols' };
    }
    case 'symbol-attribute': {
      const target = project.symbols[entry.index];
      if (target) setSymbolAttributeField(target, entry.key, direction === 'undo' ? entry.before : entry.after);
      return { type: 'symbols' };
    }
    case 'symbol-move': {
      const target = project.symbols[entry.index];
      const p = direction === 'undo' ? entry.from : entry.to;
      if (target) {
        target.x = p.x;
        target.y = p.y;
      }
      return { type: 'symbols' };
    }
    case 'symbol-scale':
      for (const { index, before } of entry.items) {
        const symbol = project.symbols[index];
        if (symbol) symbol.scale = direction === 'undo' ? before : entry.scale;
      }
      return { type: 'symbols' };
    case 'path-add':
      if (direction === 'undo') project.paths.splice(entry.index, 1);
      else project.paths.splice(entry.index, 0, copyPath(entry.path));
      return { type: 'paths' };
    case 'path-delete':
      if (direction === 'undo') project.paths.splice(entry.index, 0, copyPath(entry.path));
      else project.paths.splice(entry.index, 1);
      return { type: 'paths' };
    case 'path-edit':
      // Replaced with a fresh copy, never changed in place, so no caller-held object is touched.
      if (entry.index < project.paths.length) {
        project.paths[entry.index] = copyPath(direction === 'undo' ? entry.before : entry.after);
      }
      return { type: 'paths' };
    case 'label-add':
      if (direction === 'undo') project.labels.splice(entry.index, 1);
      else project.labels.splice(entry.index, 0, copyPlacedLabel(entry.label));
      return { type: 'labels' };
    case 'label-delete':
      if (direction === 'undo') project.labels.splice(entry.index, 0, copyPlacedLabel(entry.label));
      else project.labels.splice(entry.index, 1);
      return { type: 'labels' };
    case 'label-edit':
      // Replaced with a fresh copy, never changed in place, so no caller-held object is touched.
      if (entry.index < project.labels.length) {
        project.labels[entry.index] = copyPlacedLabel(direction === 'undo' ? entry.before : entry.after);
      }
      return effectiveLabelBackground(entry.before) !== effectiveLabelBackground(entry.after)
        ? { type: 'labels', backgroundIndex: entry.index } : { type: 'labels' };
    case 'generate': {
      if (entry.biomeLooks) setProjectBiomeLooks(project, direction === 'undo' ? entry.biomeLooks : undefined);
      if (entry.provenance) {
        const provenance = direction === 'undo' ? entry.provenance.before : entry.provenance.after;
        if (provenance) project.settings.generation = copyGenerationProvenance(provenance);
        else delete project.settings.generation;
      }
      const packed = direction === 'undo' ? entry.before : entry.after;
      const removedSymbols = entry.removedSymbols ?? [];
      const removedPaths = entry.removedPaths ?? [];
      const paths = entry.paths ?? [];
      const pathInsertIndex = entry.pathInsertIndex ?? 0;
      const labels = entry.labels ?? [];
      const labelInsertIndex = entry.labelInsertIndex ?? 0;
      const removedLabels = entry.removedLabels ?? [];
      const removedRegions = entry.removedRegions ?? [];
      if (direction === 'undo') {
        // Remove the decorations first, then put the removed items back in front, as fresh copies.
        if (entry.symbols.length > 0) project.symbols.splice(entry.insertIndex, entry.symbols.length);
        if (paths.length > 0) project.paths.splice(pathInsertIndex, paths.length);
        if (labels.length > 0) project.labels.splice(labelInsertIndex, labels.length);
        if (removedSymbols.length > 0) insertCopies(project.symbols, 0, removedSymbols, copySymbol);
        if (removedPaths.length > 0) insertCopies(project.paths, 0, removedPaths, copyPath);
        if (removedLabels.length > 0) insertCopies(project.labels, 0, removedLabels, copyPlacedLabel);
        if (removedRegions.length > 0) insertCopies(project.regions, 0, removedRegions, copyPlacedRegion);
      } else {
        if (removedSymbols.length > 0) project.symbols.splice(0, removedSymbols.length);
        if (removedPaths.length > 0) project.paths.splice(0, removedPaths.length);
        if (removedLabels.length > 0) project.labels.splice(0, removedLabels.length);
        if (removedRegions.length > 0) project.regions.splice(0, removedRegions.length);
      }
      unpackCells(project, packed);
      if (entry.cracks) {
        const cracks = entry.cracks[direction === 'undo' ? 'before' : 'after'];
        if (cracks) project.cracks = cracks.slice();
        else delete project.cracks;
      }
      if (direction === 'redo' && entry.symbols.length > 0) {
        insertCopies(project.symbols, entry.insertIndex, entry.symbols, copySymbol);
      }
      if (direction === 'redo' && paths.length > 0)
        insertCopies(project.paths, pathInsertIndex, paths, copyPath);
      if (direction === 'redo' && labels.length > 0)
        insertCopies(project.labels, labelInsertIndex, labels, copyPlacedLabel);
      const effect: GenerateHistoryEffect = {
        type: 'generate',
        rect: { minCol: 0, minRow: 0, maxCol: project.columns - 1, maxRow: project.rows - 1 },
        symbols: entry.symbols.length > 0 || removedSymbols.length > 0,
      };
      if (entry.biomeLooks) effect.biomeLooks = true;
      if (entry.provenance) effect.provenance = true;
      if (hasRemovalFields(entry)) {
        effect.paths = removedPaths.length > 0;
        effect.labels = removedLabels.length > 0;
        if (entry.removedRegions) effect.regions = removedRegions.length > 0;
      }
      if (paths.length > 0) effect.paths = true;
      if (labels.length > 0) effect.labels = true;
      return effect;
    }
  }
}

/** Whether any undo or redo step refers to an imported icon (A1 T14). */
export interface AssetHistoryQuery {
  usesAsset(id: unknown): boolean;
}

// Entries holding symbol records also retain their icon references.
function entryUsesAsset(entry: HistoryEntry, id: string): boolean {
  switch (entry.type) {
    case 'symbol-scatter':
      return entry.symbols.some((symbol) => symbolUsesAsset(symbol, id));
    case 'symbol-add':
    case 'symbol-delete':
      return symbolUsesAsset(entry.symbol, id);
    case 'symbol-delete-many':
      return entry.items.some(({ symbol }) => symbolUsesAsset(symbol, id));
    case 'generate':
      return (
        entry.symbols.some((s) => symbolUsesAsset(s, id)) ||
        (entry.removedSymbols?.some((s) => symbolUsesAsset(s, id)) ?? false)
      );
    default:
      return false;
  }
}

/**
 * The byte budget of the undo history (P1 DEBT D2, A1): the estimated size of the undo and redo stacks
 * together. A push that goes over it drops the oldest undo entries first, but always keeps the newest.
 */
export const MAX_HISTORY_BYTES = 268435456;

const ENTRY_BYTES = 64;
const SYMBOL_BYTES = 64;
const MOVE_BYTES = 32;
const PATH_BYTES = 64;
const PATH_POINT_BYTES = 16;
const LABEL_BYTES = 128;
const CHAR_BYTES = 2;

function symbolBytes(s: PlacedSymbol): number {
  return SYMBOL_BYTES + notesBytes(s) + (typeof s.asset === 'string' ? CHAR_BYTES * s.asset.length : 0);
}

function notesBytes(notes: PlaceNotes): number {
  return CHAR_BYTES * ((notes.name?.length ?? 0) + (notes.description?.length ?? 0));
}

function pathBytes(p: PlacedPath): number {
  return PATH_BYTES + PATH_POINT_BYTES * (Array.isArray(p.points) ? p.points.length : 0);
}

function labelBytes(l: PlacedLabel): number {
  return LABEL_BYTES + notesBytes(l) + CHAR_BYTES * (typeof l.text === 'string' ? l.text.length : 0);
}

function regionBytes(region: PlacedRegion): number {
  return 64 + 16 * region.points.length + notesBytes(region);
}

function sumBytes<T>(items: readonly T[] | undefined, cost: (item: T) => number): number {
  let total = 0;
  if (items) for (const item of items) total += cost(item);
  return total;
}

/**
 * The estimated memory of one history entry (D2, A2): the byteLength of every typed array it holds
 * (a stroke's shared patch counted once), 64 B per entry, 64 B per symbol plus 2 B per character of a
 * custom asset id, 64 B plus 16 B per point per path, 128 B plus 2 B per text character per label, and
 * 32 B for a symbol move. Metadata costs 2 B per character, including both scalar-edit values.
 * Pure; reads only the entry, never the project.
 */
export function historyEntryBytes(entry: HistoryEntry): number {
  let total = ENTRY_BYTES;
  switch (entry.type) {
    case 'legend-edit':
      total += CHAR_BYTES * (JSON.stringify(entry.before ?? null).length + JSON.stringify(entry.after ?? null).length);
      break;
    case 'biome-look':
    case 'water-texture-randomise':
      total += CHAR_BYTES * (JSON.stringify(entry.before).length + JSON.stringify(entry.after).length);
      break;
    case 'symbol-scatter':
      total += sumBytes(entry.symbols, symbolBytes);
      break;
    case 'region-add':
    case 'region-delete':
      total += regionBytes(entry.region);
      break;
    case 'region-edit':
      total += regionBytes(entry.before) + regionBytes(entry.after);
      break;
    case 'details-edit':
    case 'note-edit':
      total += CHAR_BYTES * (entry.before.length + entry.after.length);
      break;
    case 'stroke': {
      const p = entry.patch;
      total +=
        p.indices.byteLength +
        p.terrainBefore.byteLength +
        p.terrainAfter.byteLength +
        p.biomeBefore.byteLength +
        p.biomeAfter.byteLength +
        (p.wildsBefore?.byteLength ?? 0) +
        (p.wildsAfter?.byteLength ?? 0) +
        (p.cracksBefore?.byteLength ?? 0) + (p.cracksAfter?.byteLength ?? 0);
      break;
    }
    case 'symbol-add':
    case 'symbol-delete':
      total += symbolBytes(entry.symbol);
      break;
    case 'symbol-delete-many':
      for (const { symbol } of entry.items) total += 8 + symbolBytes(symbol);
      break;
    case 'symbol-move':
      total += MOVE_BYTES;
      break;
    case 'symbol-scale':
      total += entry.items.length * 16;
      break;
    case 'symbol-shade':
    case 'symbol-mirror':
    case 'symbol-opacity':
    case 'symbol-attribute':
      total += 16;
      break;
    case 'path-add':
    case 'path-delete':
      total += pathBytes(entry.path);
      break;
    case 'path-edit':
      total += pathBytes(entry.before) + pathBytes(entry.after);
      break;
    case 'label-add':
    case 'label-delete':
      total += labelBytes(entry.label);
      break;
    case 'label-edit':
      total += labelBytes(entry.before) + labelBytes(entry.after);
      break;
    case 'generate':
      total += (entry.cracks?.before?.byteLength ?? 0) + (entry.cracks?.after?.byteLength ?? 0);
      if (entry.biomeLooks) total += CHAR_BYTES * JSON.stringify(entry.biomeLooks).length;
      if (entry.provenance) total += CHAR_BYTES * JSON.stringify(entry.provenance).length;
      total +=
        entry.before.byteLength +
        entry.after.byteLength +
        sumBytes(entry.symbols, symbolBytes) +
        sumBytes(entry.paths, pathBytes) +
        sumBytes(entry.labels, labelBytes) +
        sumBytes(entry.removedSymbols, symbolBytes) +
        sumBytes(entry.removedPaths, pathBytes) +
        sumBytes(entry.removedLabels, labelBytes) +
        sumBytes(entry.removedRegions, regionBytes);
      break;
  }
  return Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
}

/** A stored entry with its estimate, computed once at push. */
interface StoredEntry {
  readonly entry: HistoryEntry;
  readonly bytes: number;
}

export class ProjectHistory implements AssetHistoryQuery {
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private readonly undoStack: StoredEntry[] = [];
  private readonly redoStack: StoredEntry[] = [];
  private totalBytes = 0;

  constructor(maxEntries = MAX_HISTORY, maxBytes = MAX_HISTORY_BYTES) {
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(1, Math.floor(maxEntries)) : MAX_HISTORY;
    this.maxBytes = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.max(1, Math.floor(maxBytes)) : MAX_HISTORY_BYTES;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoSize(): number {
    return this.undoStack.length;
  }

  get redoSize(): number {
    return this.redoStack.length;
  }

  /** The estimated size of the undo and redo stacks together (D2). */
  get historyBytes(): number {
    return this.totalBytes;
  }

  push(entry: HistoryEntry): void {
    const copy = copyEntry(entry);
    const bytes = historyEntryBytes(copy);
    this.undoStack.push({ entry: copy, bytes });
    for (const stored of this.redoStack) this.totalBytes -= stored.bytes;
    this.redoStack.length = 0;
    this.totalBytes += bytes;
    // Oldest first; the newest entry is always kept, even when it alone is over the budget.
    while (
      this.undoStack.length > this.maxEntries ||
      (this.totalBytes > this.maxBytes && this.undoStack.length > 1)
    ) {
      const dropped = this.undoStack.shift();
      if (dropped) this.totalBytes -= dropped.bytes;
    }
  }

  /** True when an entry on the undo or the redo stack holds a custom symbol of the icon id. */
  usesAsset(id: unknown): boolean {
    if (typeof id !== 'string' || id === '') return false;
    return (
      this.undoStack.some((e) => entryUsesAsset(e.entry, id)) || this.redoStack.some((e) => entryUsesAsset(e.entry, id))
    );
  }

  undo(project: MapProject): HistoryEffect {
    const stored = this.undoStack.pop();
    if (!stored) return null;
    this.redoStack.push(stored);
    return apply(project, stored.entry, 'undo');
  }

  redo(project: MapProject): HistoryEffect {
    const stored = this.redoStack.pop();
    if (!stored) return null;
    this.undoStack.push(stored);
    return apply(project, stored.entry, 'redo');
  }
}
