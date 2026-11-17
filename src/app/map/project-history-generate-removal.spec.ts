import { TerrainCode, BiomeCode } from './catalog';
import { MAX_HISTORY } from './history';
import type { PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import {
  ProjectHistory,
  packCells,
  type GenerateHistoryEntry,
  type GenerateRemovedItems,
  type HistoryEntry,
} from './project-history';
import type { PlacedSymbol } from './symbols';

/**
 * S5d: the 'generate' history entry can carry the symbols, paths and labels a generation removed
 * (optional removedSymbols, removedPaths, removedLabels). Undo removes the inserted decorations and
 * restores the removed items as fresh copies in their original order; redo removes them again and
 * re-inserts the decorations. Entries are built through an unknown cast because the new fields are
 * not part of the existing entry type. Small maps only (16 x 12 cells).
 */

type RemovalEntry = GenerateHistoryEntry & GenerateRemovedItems;
const entryOf = (e: RemovalEntry): HistoryEntry => e as unknown as HistoryEntry;

interface Flags {
  type?: string;
  symbols?: boolean;
  paths?: boolean;
  labels?: boolean;
}
const flagsOf = (effect: unknown): Flags => effect as Flags;

const sym = (x: number, y: number, kind: PlacedSymbol['kind'] = 'mountain', scale = 1): PlacedSymbol => ({
  kind,
  x,
  y,
  scale,
});

const path = (kind: PlacedPath['kind'], ys: number): PlacedPath => ({
  kind,
  width: 4,
  points: [
    { x: 10, y: ys },
    { x: 30, y: ys + 5 },
    { x: 50, y: ys },
  ],
});

const label = (text: string, x: number, y: number): PlacedLabel => ({
  text,
  x,
  y,
  size: 32,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
});

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const OLD_SYMBOLS: PlacedSymbol[] = [sym(5, 5, 'castle'), sym(20, 20, 'tower'), sym(30, 8, 'village', 1.5)];
const OLD_PATHS: PlacedPath[] = [path('river', 10), path('road', 30)];
const OLD_LABELS: PlacedLabel[] = [label('Anchor', 32, 24), label('Bay', 12, 40)];
const D1 = sym(40, 10, 'conifer', 0.75);
const D2 = sym(50, 30, 'mountain', 1.5);

interface Setup {
  project: MapProject;
  history: ProjectHistory;
  entry: RemovalEntry;
  beforeTerrain: Uint8Array;
  beforeBiome: Uint8Array;
  afterTerrain: Uint8Array;
  afterBiome: Uint8Array;
  removedSymbols: PlacedSymbol[];
  removedPaths: PlacedPath[];
  removedLabels: PlacedLabel[];
}

interface Removal {
  symbols?: PlacedSymbol[];
  paths?: PlacedPath[];
  labels?: PlacedLabel[];
  decorations?: PlacedSymbol[];
}

/**
 * Mimics the store: the history entry is pushed for a project that already equals the 'after'
 * state (items cleared, decorations inserted at index 0, new rasters written).
 */
function setup(removal: Removal): Setup {
  const project = createMapProject({ width: 64, height: 48 });
  const beforeTerrain = project.terrain.slice();
  const beforeBiome = project.biome.slice();
  beforeTerrain[3] = TerrainCode.Land;
  beforeBiome[3] = BiomeCode.Sand;
  const afterTerrain = new Uint8Array(project.terrain.length);
  const afterBiome = new Uint8Array(project.biome.length);
  for (let i = 10; i < 20; i++) {
    afterTerrain[i] = TerrainCode.Land;
    afterBiome[i] = i % 2 === 0 ? BiomeCode.Forest : BiomeCode.Hills;
  }
  afterTerrain[30] = TerrainCode.Water;
  project.terrain.set(afterTerrain);
  project.biome.set(afterBiome);

  const decorations = removal.decorations ?? [];
  const removedSymbols = removal.symbols ?? [];
  const removedPaths = removal.paths ?? [];
  const removedLabels = removal.labels ?? [];
  project.symbols.push(...decorations.map((s) => ({ ...s })));

  const entry: RemovalEntry = {
    type: 'generate',
    before: packCells(beforeTerrain, beforeBiome),
    after: packCells(afterTerrain, afterBiome),
    insertIndex: 0,
    symbols: decorations.map((s) => ({ ...s })),
    removedSymbols,
    removedPaths,
    removedLabels,
  };
  const history = new ProjectHistory();
  history.push(entryOf(entry));
  return {
    project,
    history,
    entry,
    beforeTerrain,
    beforeBiome,
    afterTerrain,
    afterBiome,
    removedSymbols,
    removedPaths,
    removedLabels,
  };
}

const ALL: Removal = { symbols: OLD_SYMBOLS, paths: OLD_PATHS, labels: OLD_LABELS, decorations: [D1, D2] };

describe('ProjectHistory generate entries with removed items', () => {
  it('undo removes the decorations and restores the removed symbols, paths and labels in order', () => {
    const s = setup({ ...ALL, symbols: clone(OLD_SYMBOLS), paths: clone(OLD_PATHS), labels: clone(OLD_LABELS) });
    expect(s.project.symbols).toEqual([D1, D2]);
    s.history.undo(s.project);
    expect(s.project.symbols).toEqual(OLD_SYMBOLS);
    expect(s.project.paths).toEqual(OLD_PATHS);
    expect(s.project.labels).toEqual(OLD_LABELS);
  });

  it('undo restores the before rasters in place next to the removed items', () => {
    const s = setup(ALL);
    const terrainRef = s.project.terrain;
    const biomeRef = s.project.biome;
    s.history.undo(s.project);
    expect(s.project.terrain).toBe(terrainRef);
    expect(s.project.biome).toBe(biomeRef);
    expect(bytesEqual(s.project.terrain, s.beforeTerrain)).toBe(true);
    expect(bytesEqual(s.project.biome, s.beforeBiome)).toBe(true);
    expect(s.project.symbols).toEqual(OLD_SYMBOLS);
  });

  it('undo restores the removed items as fresh objects, not the ones passed to push', () => {
    const s = setup({ ...ALL, symbols: clone(OLD_SYMBOLS), paths: clone(OLD_PATHS), labels: clone(OLD_LABELS) });
    s.history.undo(s.project);
    for (let i = 0; i < s.removedSymbols.length; i++) {
      expect(s.project.symbols[i]).toEqual(s.removedSymbols[i]);
      expect(s.project.symbols[i]).not.toBe(s.removedSymbols[i]);
    }
    for (let i = 0; i < s.removedPaths.length; i++) {
      expect(s.project.paths[i]).not.toBe(s.removedPaths[i]);
      expect(s.project.paths[i].points).not.toBe(s.removedPaths[i].points);
      expect(s.project.paths[i].points[0]).not.toBe(s.removedPaths[i].points[0]);
    }
    for (let i = 0; i < s.removedLabels.length; i++) {
      expect(s.project.labels[i]).not.toBe(s.removedLabels[i]);
    }
  });

  it('undo restores removed paths and labels when there were no removed symbols and no decorations', () => {
    const s = setup({ paths: OLD_PATHS, labels: OLD_LABELS });
    s.history.undo(s.project);
    expect(s.project.symbols).toEqual([]);
    expect(s.project.paths).toEqual(OLD_PATHS);
    expect(s.project.labels).toEqual(OLD_LABELS);
  });

  it('undo restores removed symbols when no decoration was inserted', () => {
    const s = setup({ symbols: OLD_SYMBOLS });
    expect(s.project.symbols).toEqual([]);
    s.history.undo(s.project);
    expect(s.project.symbols).toEqual(OLD_SYMBOLS);
  });

  it('redo empties the symbols, paths and labels and re-inserts fresh copies of the decorations', () => {
    const s = setup(ALL);
    s.history.undo(s.project);
    s.history.redo(s.project);
    expect(s.project.symbols).toEqual([D1, D2]);
    expect(s.project.symbols[0]).not.toBe(s.entry.symbols[0]);
    expect(s.project.paths).toEqual([]);
    expect(s.project.labels).toEqual([]);
    expect(bytesEqual(s.project.terrain, s.afterTerrain)).toBe(true);
    expect(bytesEqual(s.project.biome, s.afterBiome)).toBe(true);
  });

  it('redo leaves no symbols when the generation inserted no decorations', () => {
    const s = setup({ symbols: OLD_SYMBOLS, paths: OLD_PATHS });
    s.history.undo(s.project);
    expect(s.project.symbols).toEqual(OLD_SYMBOLS);
    s.history.redo(s.project);
    expect(s.project.symbols).toEqual([]);
    expect(s.project.paths).toEqual([]);
  });

  it('gives the same states on repeated undo and redo, each compared with its own snapshot', () => {
    const s = setup(ALL);
    const afterSymbols = clone(s.project.symbols);
    for (let round = 0; round < 3; round++) {
      s.history.undo(s.project);
      expect(s.project.symbols).toEqual(OLD_SYMBOLS);
      expect(s.project.paths).toEqual(OLD_PATHS);
      expect(s.project.labels).toEqual(OLD_LABELS);
      expect(bytesEqual(s.project.terrain, s.beforeTerrain)).toBe(true);
      s.history.redo(s.project);
      expect(s.project.symbols).toEqual(afterSymbols);
      expect(s.project.paths).toEqual([]);
      expect(s.project.labels).toEqual([]);
      expect(bytesEqual(s.project.terrain, s.afterTerrain)).toBe(true);
    }
  });

  it('counts the whole generation with its removal as one undo step', () => {
    const s = setup(ALL);
    expect(s.history.undoSize).toBe(1);
    s.history.undo(s.project);
    expect(s.history.canUndo).toBe(false);
    expect(s.history.redoSize).toBe(1);
  });

  it('is not affected by later changes to the arrays and items passed to push', () => {
    const s = setup({ ...ALL, symbols: clone(OLD_SYMBOLS), paths: clone(OLD_PATHS), labels: clone(OLD_LABELS) });
    s.removedSymbols[0].x = -500;
    s.removedSymbols.push(sym(1, 1, 'tower'));
    s.removedPaths[0].points[0].x = -500;
    s.removedPaths[0].points.push({ x: 1, y: 1 });
    s.removedPaths.pop();
    s.removedLabels[0].text = 'changed';
    s.removedLabels.length = 0;
    s.history.undo(s.project);
    expect(s.project.symbols).toEqual(OLD_SYMBOLS);
    expect(s.project.paths).toEqual(OLD_PATHS);
    expect(s.project.labels).toEqual(OLD_LABELS);
  });

  it('is not affected by changes to items restored by undo when redo and undo run again', () => {
    const s = setup(ALL);
    s.history.undo(s.project);
    s.project.paths[0].points[0].x = 999;
    s.project.paths[1].kind = 'sea-route';
    s.project.labels[0].text = 'mutated';
    s.project.symbols[0].x = 777;
    s.history.redo(s.project);
    expect(s.project.paths).toEqual([]);
    s.history.undo(s.project);
    expect(s.project.symbols).toEqual(OLD_SYMBOLS);
    expect(s.project.paths).toEqual(OLD_PATHS);
    expect(s.project.labels).toEqual(OLD_LABELS);
  });

  it('restores 10000 removed symbols and removes 3000 decorations without an error', () => {
    const many: PlacedSymbol[] = [];
    for (let i = 0; i < 10000; i++) many.push(sym(i % 60, (i * 7) % 40, 'tower'));
    const decorations: PlacedSymbol[] = [];
    for (let i = 0; i < 3000; i++) decorations.push(sym(i % 50, (i * 3) % 40, 'conifer'));
    const s = setup({ symbols: many, decorations });
    expect(s.project.symbols).toHaveLength(3000);
    s.history.undo(s.project);
    expect(s.project.symbols).toHaveLength(10000);
    expect(s.project.symbols[0]).toEqual(many[0]);
    expect(s.project.symbols[9999]).toEqual(many[9999]);
    s.history.redo(s.project);
    expect(s.project.symbols).toHaveLength(3000);
    expect(s.project.symbols[2999]).toEqual(decorations[2999]);
  }, 30000);
});

describe('ProjectHistory generate effect flags with removed items', () => {
  it('reports symbols, paths and labels true on undo and redo when all three were removed', () => {
    const s = setup(ALL);
    const undone = flagsOf(s.history.undo(s.project));
    expect(undone.type).toBe('generate');
    expect(undone.symbols).toBe(true);
    expect(undone.paths).toBe(true);
    expect(undone.labels).toBe(true);
    const redone = flagsOf(s.history.redo(s.project));
    expect(redone.symbols).toBe(true);
    expect(redone.paths).toBe(true);
    expect(redone.labels).toBe(true);
  });

  it('reports symbols true when only removed symbols are non-empty and nothing was inserted', () => {
    const s = setup({ symbols: OLD_SYMBOLS });
    const undone = flagsOf(s.history.undo(s.project));
    expect(undone.symbols).toBe(true);
    expect(undone.paths).not.toBe(true);
    expect(undone.labels).not.toBe(true);
    const redone = flagsOf(s.history.redo(s.project));
    expect(redone.symbols).toBe(true);
  });

  it('reports only paths true when only paths were removed and nothing was inserted', () => {
    const s = setup({ paths: OLD_PATHS });
    const undone = flagsOf(s.history.undo(s.project));
    expect(undone.paths).toBe(true);
    expect(undone.symbols).toBe(false);
    expect(undone.labels).not.toBe(true);
    const redone = flagsOf(s.history.redo(s.project));
    expect(redone.paths).toBe(true);
    expect(redone.symbols).toBe(false);
    expect(redone.labels).not.toBe(true);
  });

  it('reports only labels true when only labels were removed and nothing was inserted', () => {
    const s = setup({ labels: OLD_LABELS });
    const undone = flagsOf(s.history.undo(s.project));
    expect(undone.labels).toBe(true);
    expect(undone.symbols).toBe(false);
    expect(undone.paths).not.toBe(true);
    const redone = flagsOf(s.history.redo(s.project));
    expect(redone.labels).toBe(true);
    expect(redone.paths).not.toBe(true);
  });

  it('reports symbols true for inserted decorations alone and no paths or labels flag', () => {
    const s = setup({ decorations: [D1] });
    const undone = flagsOf(s.history.undo(s.project));
    expect(undone.symbols).toBe(true);
    expect(undone.paths).not.toBe(true);
    expect(undone.labels).not.toBe(true);
  });

  it('keeps the full-map rect in the effect', () => {
    const s = setup(ALL);
    const effect = s.history.undo(s.project) as unknown as { rect: unknown };
    expect(effect.rect).toEqual({ minCol: 0, minRow: 0, maxCol: s.project.columns - 1, maxRow: s.project.rows - 1 });
  });
});

describe('ProjectHistory generate entries without removal fields', () => {
  it('leaves paths and labels alone and reports no paths or labels change', () => {
    const project = createMapProject({ width: 64, height: 48 });
    project.paths.push(clone(OLD_PATHS[0]));
    project.labels.push(clone(OLD_LABELS[0]));
    project.symbols.push(sym(1, 1, 'tower'), { ...D1 });
    const zeros = new Uint8Array(project.terrain.length);
    const ones = zeros.slice();
    ones[5] = 1 << 3;
    const history = new ProjectHistory();
    history.push(
      entryOf({ type: 'generate', before: zeros, after: ones, insertIndex: 1, symbols: [{ ...D1 }] }),
    );
    const undone = flagsOf(history.undo(project));
    expect(undone.symbols).toBe(true);
    expect(undone.paths).not.toBe(true);
    expect(undone.labels).not.toBe(true);
    expect(project.symbols).toEqual([sym(1, 1, 'tower')]);
    expect(project.paths).toEqual([OLD_PATHS[0]]);
    expect(project.labels).toEqual([OLD_LABELS[0]]);
    const redone = flagsOf(history.redo(project));
    expect(redone.symbols).toBe(true);
    expect(project.symbols).toEqual([sym(1, 1, 'tower'), D1]);
    expect(project.paths).toEqual([OLD_PATHS[0]]);
  });

  it('keeps exactly MAX_HISTORY undo steps when generate entries with and without removal are mixed', () => {
    const project = createMapProject({ width: 64, height: 48 });
    const zeros = new Uint8Array(project.terrain.length);
    const history = new ProjectHistory();
    for (let i = 0; i < MAX_HISTORY + 5; i++) {
      if (i % 2 === 0) {
        history.push(
          entryOf({
            type: 'generate',
            before: zeros.slice(),
            after: zeros.slice(),
            insertIndex: 0,
            symbols: [],
            removedSymbols: [sym(i, i)],
            removedPaths: [path('road', 10)],
            removedLabels: [label('x', 1, 1)],
          }),
        );
      } else {
        history.push({ type: 'symbol-add', index: 0, symbol: sym(i, i) });
      }
    }
    expect(history.undoSize).toBe(MAX_HISTORY);
  });
});
