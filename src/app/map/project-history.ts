import type { Point } from './coordinates';
import { MAX_HISTORY, applyPatch, type EditPatch } from './history';
import type { PlacedLabel } from './labels';
import type { CellRect, MapProject } from './map-project';
import type { PlacedPath } from './paths';
import type { PlacedSymbol } from './symbols';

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
 * One landmass generation: the packed cells ((terrain << 3) | biome, one byte per cell) before and
 * after it, and the decorations it inserted at insertIndex. Costs 2 bytes per cell.
 */
export interface GenerateHistoryEntry {
  type: 'generate';
  before: Uint8Array;
  after: Uint8Array;
  insertIndex: number;
  symbols: PlacedSymbol[];
}

/** The effect of undoing or redoing a generation: the full-map rect, and whether symbols changed. */
export interface GenerateHistoryEffect {
  type: 'generate';
  rect: CellRect;
  symbols: boolean;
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

function copySymbol(s: PlacedSymbol): PlacedSymbol {
  return { kind: s.kind, x: s.x, y: s.y, scale: s.scale };
}

function copyPath(p: PlacedPath): PlacedPath {
  return { kind: p.kind, width: p.width, points: p.points.map((q) => ({ x: q.x, y: q.y })) };
}

function copyLabel(l: PlacedLabel): PlacedLabel {
  return {
    text: l.text,
    x: l.x,
    y: l.y,
    size: l.size,
    font: l.font,
    bold: l.bold,
    italic: l.italic,
    color: l.color,
    halo: l.halo,
    letterSpacing: l.letterSpacing,
  };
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
      return { type: entry.type, index: entry.index, label: copyLabel(entry.label) };
    case 'label-edit':
      return {
        type: 'label-edit',
        index: entry.index,
        before: copyLabel(entry.before),
        after: copyLabel(entry.after),
      };
    case 'generate':
      return {
        type: 'generate',
        before: entry.before.slice(),
        after: entry.after.slice(),
        insertIndex: entry.insertIndex,
        symbols: entry.symbols.map(copySymbol),
      };
  }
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
      else project.labels.splice(entry.index, 0, copyLabel(entry.label));
      return { type: 'labels' };
    case 'label-delete':
      if (direction === 'undo') project.labels.splice(entry.index, 0, copyLabel(entry.label));
      else project.labels.splice(entry.index, 1);
      return { type: 'labels' };
    case 'label-edit':
      // Replaced with a fresh copy, never changed in place, so no caller-held object is touched.
      if (entry.index < project.labels.length) {
        project.labels[entry.index] = copyLabel(direction === 'undo' ? entry.before : entry.after);
      }
      return { type: 'labels' };
    case 'generate': {
      const packed = direction === 'undo' ? entry.before : entry.after;
      if (packed.length === project.terrain.length && packed.length === project.biome.length) {
        for (let i = 0; i < packed.length; i++) {
          const v = packed[i];
          project.terrain[i] = v >> 3;
          project.biome[i] = v & 7;
        }
      }
      if (entry.symbols.length > 0) {
        if (direction === 'undo') project.symbols.splice(entry.insertIndex, entry.symbols.length);
        else project.symbols.splice(entry.insertIndex, 0, ...entry.symbols.map(copySymbol));
      }
      return {
        type: 'generate',
        rect: { minCol: 0, minRow: 0, maxCol: project.columns - 1, maxRow: project.rows - 1 },
        symbols: entry.symbols.length > 0,
      };
    }
  }
}

export class ProjectHistory {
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
