import type { Point } from './coordinates';
import { MAX_HISTORY, applyPatch, type EditPatch } from './history';
import { copyPlacedLabel, type PlacedLabel } from './labels';
import type { CellRect, MapProject } from './map-project';
import type { PlacedPath } from './paths';
import { copyPlacedSymbol, symbolUsesAsset, type PlacedSymbol } from './symbols';

/**
 * One undo/redo history for terrain and biome strokes, symbol, path and label edits, capped together.
 * Pure TypeScript: no DOM, Angular or Konva.
 */

export type HistoryEntry =
  | { type: 'stroke'; patch: EditPatch }
  | { type: 'symbol-add'; index: number; symbol: PlacedSymbol }
  | { type: 'symbol-move'; index: number; from: Point; to: Point }
  | { type: 'symbol-delete'; index: number; symbol: PlacedSymbol }
  | { type: 'path-add'; index: number; path: PlacedPath }
  | { type: 'path-delete'; index: number; path: PlacedPath }
  | { type: 'path-edit'; index: number; before: PlacedPath; after: PlacedPath }
  | { type: 'label-add'; index: number; label: PlacedLabel }
  | { type: 'label-delete'; index: number; label: PlacedLabel }
  | { type: 'label-edit'; index: number; before: PlacedLabel; after: PlacedLabel }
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
}

/**
 * One landmass generation: the packed cells ((terrain << 3) | biome, one byte per cell) before and
 * after it, the decorations it inserted at insertIndex and, optionally, the items it removed
 * (GenerateRemovedItems). Costs 2 bytes per cell plus the copies of the items.
 */
export interface GenerateHistoryEntry extends GenerateRemovedItems {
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
  type: 'generate';
  rect: CellRect;
  symbols: boolean;
  paths?: boolean;
  labels?: boolean;
}

/** Packs each cell as (terrain << 3) | biome into a fresh array. */
export function packCells(terrain: Uint8Array, biome: Uint8Array): Uint8Array {
  const packed = new Uint8Array(terrain.length);
  for (let i = 0; i < packed.length; i++) {
    packed[i] = ((terrain[i] & 7) << 3) | (biome[i] & 7);
  }
  return packed;
}

/** What an undo or redo changed: a raster region, the symbols, the paths, the labels, or nothing (empty stack). */
export type HistoryEffect =
  | { type: 'region'; rect: CellRect }
  | { type: 'symbols' }
  | { type: 'paths' }
  | { type: 'labels' }
  | GenerateHistoryEffect
  | null;

// Keeps the asset reference of a custom symbol (A1).
function copySymbol(s: PlacedSymbol): PlacedSymbol {
  return copyPlacedSymbol(s);
}

function copyPath(p: PlacedPath): PlacedPath {
  return { kind: p.kind, width: p.width, points: p.points.map((q) => ({ x: q.x, y: q.y })) };
}

// Entries own copies, so later mutations of project.symbols or of the pushed object never alter history.
function copyEntry(entry: HistoryEntry): HistoryEntry {
  switch (entry.type) {
    case 'stroke':
      return { type: 'stroke', patch: entry.patch };
    case 'symbol-add':
    case 'symbol-delete':
      return { type: entry.type, index: entry.index, symbol: copySymbol(entry.symbol) };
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
      if (entry.removedSymbols) copy.removedSymbols = entry.removedSymbols.map(copySymbol);
      if (entry.removedPaths) copy.removedPaths = entry.removedPaths.map(copyPath);
      if (entry.removedLabels) copy.removedLabels = entry.removedLabels.map(copyPlacedLabel);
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

function hasRemovalFields(entry: GenerateHistoryEntry): boolean {
  return entry.removedSymbols !== undefined || entry.removedPaths !== undefined || entry.removedLabels !== undefined;
}

function apply(project: MapProject, entry: HistoryEntry, direction: 'undo' | 'redo'): HistoryEffect {
  switch (entry.type) {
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
    case 'symbol-move': {
      const target = project.symbols[entry.index];
      const p = direction === 'undo' ? entry.from : entry.to;
      if (target) {
        target.x = p.x;
        target.y = p.y;
      }
      return { type: 'symbols' };
    }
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
      return { type: 'labels' };
    case 'generate': {
      const packed = direction === 'undo' ? entry.before : entry.after;
      const removedSymbols = entry.removedSymbols ?? [];
      const removedPaths = entry.removedPaths ?? [];
      const removedLabels = entry.removedLabels ?? [];
      if (direction === 'undo') {
        // Remove the decorations first, then put the removed items back in front, as fresh copies.
        if (entry.symbols.length > 0) project.symbols.splice(entry.insertIndex, entry.symbols.length);
        if (removedSymbols.length > 0) insertCopies(project.symbols, 0, removedSymbols, copySymbol);
        if (removedPaths.length > 0) insertCopies(project.paths, 0, removedPaths, copyPath);
        if (removedLabels.length > 0) insertCopies(project.labels, 0, removedLabels, copyPlacedLabel);
      } else {
        if (removedSymbols.length > 0) project.symbols.splice(0, removedSymbols.length);
        if (removedPaths.length > 0) project.paths.splice(0, removedPaths.length);
        if (removedLabels.length > 0) project.labels.splice(0, removedLabels.length);
      }
      if (packed.length === project.terrain.length && packed.length === project.biome.length) {
        for (let i = 0; i < packed.length; i++) {
          const v = packed[i];
          project.terrain[i] = v >> 3;
          project.biome[i] = v & 7;
        }
      }
      if (direction === 'redo' && entry.symbols.length > 0) {
        insertCopies(project.symbols, entry.insertIndex, entry.symbols, copySymbol);
      }
      const effect: GenerateHistoryEffect = {
        type: 'generate',
        rect: { minCol: 0, minRow: 0, maxCol: project.columns - 1, maxRow: project.rows - 1 },
        symbols: entry.symbols.length > 0 || removedSymbols.length > 0,
      };
      if (hasRemovalFields(entry)) {
        effect.paths = removedPaths.length > 0;
        effect.labels = removedLabels.length > 0;
      }
      return effect;
    }
  }
}

/** Whether any undo or redo step refers to an imported icon (A1 T14). */
export interface AssetHistoryQuery {
  usesAsset(id: unknown): boolean;
}

// Only symbol-add, symbol-delete and generate entries hold symbols, and so icon references.
function entryUsesAsset(entry: HistoryEntry, id: string): boolean {
  switch (entry.type) {
    case 'symbol-add':
    case 'symbol-delete':
      return symbolUsesAsset(entry.symbol, id);
    case 'generate':
      return (
        entry.symbols.some((s) => symbolUsesAsset(s, id)) ||
        (entry.removedSymbols?.some((s) => symbolUsesAsset(s, id)) ?? false)
      );
    default:
      return false;
  }
}

export class ProjectHistory implements AssetHistoryQuery {
  private readonly maxEntries: number;
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];

  constructor(maxEntries = MAX_HISTORY) {
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(1, Math.floor(maxEntries)) : MAX_HISTORY;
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

  push(entry: HistoryEntry): void {
    this.undoStack.push(copyEntry(entry));
    this.redoStack.length = 0;
    while (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
  }

  /** True when an entry on the undo or the redo stack holds a custom symbol of the icon id. */
  usesAsset(id: unknown): boolean {
    if (typeof id !== 'string' || id === '') return false;
    return (
      this.undoStack.some((e) => entryUsesAsset(e, id)) || this.redoStack.some((e) => entryUsesAsset(e, id))
    );
  }

  undo(project: MapProject): HistoryEffect {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.redoStack.push(entry);
    return apply(project, entry, 'undo');
  }

  redo(project: MapProject): HistoryEffect {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    this.undoStack.push(entry);
    return apply(project, entry, 'redo');
  }
}
