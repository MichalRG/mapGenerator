import { BiomeCode, TerrainCode } from './catalog';
import { MAX_HISTORY, type EditPatch } from './history';
import type { PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import {
  MAX_HISTORY_BYTES,
  ProjectHistory,
  historyEntryBytes,
  packCells,
  type HistoryEntry,
} from './project-history';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from './symbols';

/**
 * P1 DEBT D2 (AC1 to AC12): the undo history has a byte budget next to the count cap. Every entry gets a
 * pure estimate (historyEntryBytes); a push drops the oldest undo entries while the total of the undo and
 * redo stacks is over the budget, but always keeps the newest entry. Dropping never changes the project.
 *
 * The two-argument constructor and the historyBytes getter are reached through casts, so at base the only
 * compile errors are the missing MAX_HISTORY_BYTES and historyEntryBytes exports. Each undo and redo step
 * is compared with its own recorded snapshot, and rasters are compared with loops, never deep toEqual.
 */

type BudgetHistoryConstructor = new (maxEntries?: number, maxBytes?: number) => ProjectHistory;
const BudgetHistory = ProjectHistory as unknown as BudgetHistoryConstructor;

interface HistoryBytesView {
  readonly historyBytes: number;
}
const bytesOf = (history: ProjectHistory): number => (history as unknown as HistoryBytesView).historyBytes;

const MAP_WIDTH = 64;
const MAP_HEIGHT = 48;

const newProject = (): MapProject => createMapProject({ width: MAP_WIDTH, height: MAP_HEIGHT });

/** A stroke entry whose patch changes `cells` cells starting at `first` (Sea to Land, None to Grass). */
function strokeOf(cells: number, first = 0): HistoryEntry {
  const patch: EditPatch = {
    indices: new Uint32Array(cells),
    terrainBefore: new Uint8Array(cells).fill(TerrainCode.Sea),
    terrainAfter: new Uint8Array(cells).fill(TerrainCode.Land),
    biomeBefore: new Uint8Array(cells).fill(BiomeCode.None),
    biomeAfter: new Uint8Array(cells).fill(BiomeCode.Grass),
    bounds: { minCol: 0, minRow: 0, maxCol: 0, maxRow: 0 },
  };
  for (let i = 0; i < cells; i++) patch.indices[i] = first + i;
  return { type: 'stroke', patch };
}

/** Paints one cell on the project the way the store does before it pushes the stroke. */
function paintCell(project: MapProject, cell: number): HistoryEntry {
  const entry = strokeOf(1, cell);
  if (entry.type !== 'stroke') throw new Error('unreachable');
  entry.patch.terrainBefore[0] = project.terrain[cell];
  entry.patch.biomeBefore[0] = project.biome[cell];
  project.terrain[cell] = TerrainCode.Land;
  project.biome[cell] = BiomeCode.Grass;
  return entry;
}

const castle = (x = 10): PlacedSymbol => ({ kind: 'castle', x, y: 10, scale: 1 });
const customSymbol = (asset: string): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x: 5, y: 5, scale: 1 }) as unknown as PlacedSymbol;
const pathOf = (points: number): PlacedPath => ({
  kind: 'road',
  width: 4,
  points: Array.from({ length: points }, (_, i) => ({ x: i, y: i })),
});
const labelOf = (text: string): PlacedLabel => ({
  text,
  x: 10,
  y: 10,
  size: 32,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
});

function generateOf(cells: number, extra: Record<string, unknown> = {}): HistoryEntry {
  return {
    type: 'generate',
    before: new Uint8Array(cells),
    after: new Uint8Array(cells),
    insertIndex: 0,
    symbols: [],
    ...extra,
  } as unknown as HistoryEntry;
}

const bytes = (entry: HistoryEntry): number => historyEntryBytes(entry);

function copyOf(array: Uint8Array): Uint8Array {
  return array.slice();
}

function expectSameCells(actual: Uint8Array, expected: Uint8Array, label: string): void {
  expect(actual.length, label).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) {
      throw new Error(`${label}: cell ${i} is ${actual[i]}, expected ${expected[i]}`);
    }
  }
}

describe('history byte budget constants', () => {
  it('sets the byte budget to 256 MiB and keeps the entry cap at 100', () => {
    expect(MAX_HISTORY_BYTES).toBe(268435456);
    expect(MAX_HISTORY).toBe(100);
  });
});

describe('historyEntryBytes', () => {
  it('is at least 8 bytes per changed cell of a stroke and a finite non-negative integer', () => {
    for (const cells of [1, 10, 1000]) {
      const value = bytes(strokeOf(cells));
      expect(Number.isFinite(value), `${cells} cells finite`).toBe(true);
      expect(Number.isInteger(value), `${cells} cells integer`).toBe(true);
      expect(value, `${cells} cells`).toBeGreaterThanOrEqual(8 * cells);
    }
  });

  it('returns the same value for two equal entries and a larger value for a larger stroke', () => {
    expect(bytes(strokeOf(50))).toBe(bytes(strokeOf(50)));
    expect(bytes(strokeOf(51))).toBeGreaterThan(bytes(strokeOf(50)));
    const labelA = { type: 'label-add', index: 0, label: labelOf('Northmere') } as HistoryEntry;
    const labelB = { type: 'label-add', index: 0, label: labelOf('Northmere') } as HistoryEntry;
    expect(bytes(labelA)).toBe(bytes(labelB));
  });

  it('adds only a small fixed amount to the packed rasters of a generate entry', () => {
    for (const cells of [512 * 512, 1024 * 1024]) {
      const value = bytes(generateOf(cells));
      expect(Number.isInteger(value), `${cells} cells integer`).toBe(true);
      expect(value, `${cells} cells lower bound`).toBeGreaterThanOrEqual(2 * cells);
      expect(value, `${cells} cells upper bound`).toBeLessThanOrEqual(2 * cells + 4096);
    }
  });

  it('counts every kind of item that a generate entry holds', () => {
    const cells = 1000;
    const base = bytes(generateOf(cells));
    const withItem: Record<string, HistoryEntry> = {
      symbols: generateOf(cells, { symbols: [castle()] }),
      removedSymbols: generateOf(cells, { removedSymbols: [castle()] }),
      removedPaths: generateOf(cells, { removedPaths: [pathOf(2)] }),
      removedLabels: generateOf(cells, { removedLabels: [labelOf('Name')] }),
    };
    for (const [slot, entry] of Object.entries(withItem)) {
      expect(bytes(entry), slot).toBeGreaterThan(base);
    }
  });

  it('never lowers the estimate when a generate entry holds one more item or path point', () => {
    const cells = 1000;
    for (const count of [0, 1, 5]) {
      const fewer = generateOf(cells, { symbols: Array.from({ length: count }, () => castle()) });
      const more = generateOf(cells, { symbols: Array.from({ length: count + 1 }, () => castle()) });
      expect(bytes(more), `${count} symbols`).toBeGreaterThan(bytes(fewer));
    }
    for (const points of [2, 3, 50]) {
      const fewer = generateOf(cells, { removedPaths: [pathOf(points)] });
      const more = generateOf(cells, { removedPaths: [pathOf(points + 1)] });
      expect(bytes(more), `${points} points`).toBeGreaterThan(bytes(fewer));
    }
  });

  it('estimates more for a removed path of 500 points than for one of 2 points', () => {
    const short = generateOf(512 * 512, { removedPaths: [pathOf(2)] });
    const long = generateOf(512 * 512, { removedPaths: [pathOf(500)] });
    expect(bytes(long)).toBeGreaterThan(bytes(short));
  });

  it('counts the points of a path in add, delete and edit entries', () => {
    const add = (n: number): HistoryEntry => ({ type: 'path-add', index: 0, path: pathOf(n) });
    const del = (n: number): HistoryEntry => ({ type: 'path-delete', index: 0, path: pathOf(n) });
    expect(bytes(add(200))).toBeGreaterThan(bytes(add(2)));
    expect(bytes(del(200))).toBeGreaterThan(bytes(del(2)));
  });

  it('counts both the before and the after item of a path edit and of a label edit', () => {
    const pathEdit = (before: number, after: number): HistoryEntry => ({
      type: 'path-edit',
      index: 0,
      before: pathOf(before),
      after: pathOf(after),
    });
    expect(bytes(pathEdit(300, 2))).toBeGreaterThan(bytes(pathEdit(2, 2)));
    expect(bytes(pathEdit(2, 300))).toBeGreaterThan(bytes(pathEdit(2, 2)));
    const long = 'x'.repeat(100);
    const labelEdit = (before: string, after: string): HistoryEntry => ({
      type: 'label-edit',
      index: 0,
      before: labelOf(before),
      after: labelOf(after),
    });
    expect(bytes(labelEdit(long, 'a'))).toBeGreaterThan(bytes(labelEdit('a', 'a')));
    expect(bytes(labelEdit('a', long))).toBeGreaterThan(bytes(labelEdit('a', 'a')));
  });

  it('grows with the text length of a label', () => {
    const add = (text: string): HistoryEntry => ({ type: 'label-add', index: 0, label: labelOf(text) });
    const del = (text: string): HistoryEntry => ({ type: 'label-delete', index: 0, label: labelOf(text) });
    expect(bytes(add('x'.repeat(100)))).toBeGreaterThan(bytes(add('x')));
    expect(bytes(del('x'.repeat(100)))).toBeGreaterThan(bytes(del('x')));
  });
});

describe('ProjectHistory byte budget', () => {
  it('starts at 0 bytes and rises by the estimate of each pushed entry', () => {
    const history = new ProjectHistory();
    expect(bytesOf(history)).toBe(0);
    const entries = [strokeOf(3), strokeOf(40, 10), { type: 'symbol-add', index: 0, symbol: castle() } as HistoryEntry];
    let expected = 0;
    for (const entry of entries) {
      history.push(entry);
      expected += bytes(entry);
      expect(bytesOf(history), entry.type).toBe(expected);
    }
  });

  it('keeps the total unchanged on undo and on redo, because entries only move between the stacks', () => {
    const history = new ProjectHistory();
    const project = newProject();
    for (let i = 0; i < 3; i++) history.push(paintCell(project, i));
    const total = bytesOf(history);
    expect(total).toBeGreaterThan(0);
    history.undo(project);
    expect(bytesOf(history)).toBe(total);
    history.undo(project);
    expect(bytesOf(history)).toBe(total);
    history.redo(project);
    expect(bytesOf(history)).toBe(total);
  });

  it('removes the bytes of the redo entries when a push clears the redo stack', () => {
    const history = new ProjectHistory();
    const project = newProject();
    const first = paintCell(project, 0);
    history.push(first);
    history.push(strokeOf(10, 20));
    history.push(strokeOf(100, 40));
    history.undo(project);
    history.undo(project);
    const next = strokeOf(2, 30);
    history.push(next);
    expect(history.redoSize).toBe(0);
    expect(bytesOf(history)).toBe(bytes(first) + bytes(next));
  });

  it('drops the oldest entries first so that the total stays within the budget', () => {
    const one = bytes(strokeOf(1));
    const budget = 2 * one + 1;
    const history = new BudgetHistory(MAX_HISTORY, budget);
    const pushed: HistoryEntry[] = [];
    for (let i = 0; i < 5; i++) {
      const entry = strokeOf(1, i);
      pushed.push(entry);
      history.push(entry);
      expect(history.undoSize, `after push ${i + 1}`).toBe(Math.min(i + 1, 2));
      expect(bytesOf(history), `after push ${i + 1}`).toBeLessThanOrEqual(budget);
      const kept = pushed.slice(-history.undoSize);
      expect(bytesOf(history), `after push ${i + 1} total`).toBe(kept.reduce((sum, e) => sum + bytes(e), 0));
    }
  });

  it('drops a large old entry for newer small ones and keeps the entry cap as well', () => {
    const small = bytes(strokeOf(1));
    const history = new BudgetHistory(3, 3 * small + bytes(strokeOf(1)));
    history.push(strokeOf(500));
    history.push(strokeOf(1, 600));
    history.push(strokeOf(1, 601));
    expect(history.undoSize).toBe(2);
    history.push(strokeOf(1, 602));
    history.push(strokeOf(1, 603));
    expect(history.undoSize).toBe(3);
    expect(bytesOf(history)).toBe(3 * small);
  });

  it('keeps a single entry that is larger than the whole budget, and undo restores the project before it', () => {
    const project = newProject();
    const before = copyOf(project.terrain);
    const history = new BudgetHistory(MAX_HISTORY, 1);
    const entry = strokeOf(50);
    if (entry.type !== 'stroke') throw new Error('unreachable');
    for (let i = 0; i < 50; i++) project.terrain[i] = TerrainCode.Land;
    history.push(entry);
    expect(history.undoSize).toBe(1);
    expect(history.canUndo).toBe(true);
    expect(bytesOf(history)).toBe(bytes(entry));
    expect(bytesOf(history)).toBeGreaterThan(1);
    history.undo(project);
    expectSameCells(project.terrain, before, 'terrain after undo');
    expect(history.canUndo).toBe(false);
  });

  it('keeps only the newest of several entries that each exceed the budget', () => {
    const history = new BudgetHistory(MAX_HISTORY, 1);
    history.push(strokeOf(20));
    history.push(strokeOf(30, 100));
    history.push(strokeOf(10, 200));
    expect(history.undoSize).toBe(1);
    expect(bytesOf(history)).toBe(bytes(strokeOf(10, 200)));
  });

  it('undoes and redoes the kept strokes against their own snapshots under a small budget', () => {
    const project = newProject();
    const one = bytes(strokeOf(1));
    const history = new BudgetHistory(MAX_HISTORY, 2 * one + 1);
    const snapshots: Uint8Array[] = [copyOf(project.terrain)];
    const biomeSnapshots: Uint8Array[] = [copyOf(project.biome)];
    for (let i = 0; i < 5; i++) {
      history.push(paintCell(project, i));
      snapshots.push(copyOf(project.terrain));
      biomeSnapshots.push(copyOf(project.biome));
    }
    expect(history.undoSize).toBe(2);
    history.undo(project);
    expectSameCells(project.terrain, snapshots[4], 'terrain after the first undo');
    expectSameCells(project.biome, biomeSnapshots[4], 'biome after the first undo');
    history.undo(project);
    expectSameCells(project.terrain, snapshots[3], 'terrain after the second undo');
    expectSameCells(project.biome, biomeSnapshots[3], 'biome after the second undo');
    expect(history.canUndo).toBe(false);
    expect(history.undo(project)).toBeNull();
    expectSameCells(project.terrain, snapshots[3], 'terrain after an undo with nothing left');
    history.redo(project);
    expectSameCells(project.terrain, snapshots[4], 'terrain after the first redo');
    history.redo(project);
    expectSameCells(project.terrain, snapshots[5], 'terrain after the second redo');
    expectSameCells(project.biome, biomeSnapshots[5], 'biome after the second redo');
    expect(history.canRedo).toBe(false);
  });

  it('undoes and redoes the kept generations against their own snapshots under a small budget', () => {
    const project = newProject();
    const cells = project.terrain.length;
    const probe = bytes(generateOf(cells));
    const history = new BudgetHistory(MAX_HISTORY, 2 * probe + 1);
    const snapshots: Uint8Array[] = [packCells(project.terrain, project.biome)];
    for (let i = 0; i < 4; i++) {
      const before = packCells(project.terrain, project.biome);
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Forest;
      const after = packCells(project.terrain, project.biome);
      history.push({ type: 'generate', before, after, insertIndex: 0, symbols: [] });
      snapshots.push(after);
    }
    expect(history.undoSize).toBe(2);
    history.undo(project);
    expectSameCells(packCells(project.terrain, project.biome), snapshots[3], 'after the first undo');
    history.undo(project);
    expectSameCells(packCells(project.terrain, project.biome), snapshots[2], 'after the second undo');
    expect(history.canUndo).toBe(false);
    history.redo(project);
    history.redo(project);
    expectSameCells(packCells(project.terrain, project.biome), snapshots[4], 'after both redos');
  });

  it('leaves the terrain, biome, symbols, paths and labels of the project untouched when a push drops entries', () => {
    const project = newProject();
    project.symbols.push(castle(20));
    project.paths.push(pathOf(3));
    project.labels.push(labelOf('Keep me'));
    const history = new BudgetHistory(MAX_HISTORY, 1);
    // The caller edits the project first, as the store does; then the entries are pushed.
    const entries = [paintCell(project, 0), paintCell(project, 1), paintCell(project, 2)];
    history.push(entries[0]);
    const terrain = copyOf(project.terrain);
    const biome = copyOf(project.biome);
    const symbols = JSON.stringify(project.symbols);
    const paths = JSON.stringify(project.paths);
    const labels = JSON.stringify(project.labels);
    history.push(entries[1]);
    history.push(entries[2]);
    expect(history.undoSize).toBe(1);
    expectSameCells(project.terrain, terrain, 'terrain');
    expectSameCells(project.biome, biome, 'biome');
    expect(JSON.stringify(project.symbols)).toBe(symbols);
    expect(JSON.stringify(project.paths)).toBe(paths);
    expect(JSON.stringify(project.labels)).toBe(labels);
  });

  it('keeps the total within the budget while entries sit on the redo stack and clears them on a push', () => {
    const project = newProject();
    const one = bytes(strokeOf(1));
    const budget = 2 * one + 1;
    const history = new BudgetHistory(MAX_HISTORY, budget);
    for (let i = 0; i < 4; i++) history.push(paintCell(project, i));
    expect(history.undoSize).toBe(2);
    history.undo(project);
    history.undo(project);
    expect(history.redoSize).toBe(2);
    expect(bytesOf(history)).toBeLessThanOrEqual(budget);
    history.redo(project);
    expect(bytesOf(history)).toBeLessThanOrEqual(budget);
    history.push(paintCell(project, 10));
    expect(history.redoSize).toBe(0);
    expect(history.undoSize).toBe(2);
    expect(bytesOf(history)).toBeLessThanOrEqual(budget);
  });

  it('floors a fractional budget and raises it to at least 1 byte', () => {
    for (const budget of [0.5, 1.9]) {
      const history = new BudgetHistory(MAX_HISTORY, budget);
      history.push(strokeOf(5));
      history.push(strokeOf(5, 10));
      expect(history.undoSize, `budget ${budget}`).toBe(1);
      expect(bytesOf(history), `budget ${budget}`).toBe(bytes(strokeOf(5, 10)));
    }
  });

  it('falls back to the default budget when maxBytes is missing, not finite or not positive', () => {
    for (const budget of [undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -5]) {
      const history = new BudgetHistory(MAX_HISTORY, budget);
      for (let i = 0; i < 3; i++) history.push(strokeOf(10, i * 10));
      expect(history.undoSize, `budget ${String(budget)}`).toBe(3);
    }
  });

  it('forgets an icon once the budget has dropped every entry that holds one of its symbols', () => {
    const history = new BudgetHistory(MAX_HISTORY, 1);
    const query = history as unknown as { usesAsset(id: unknown): boolean };
    history.push({ type: 'symbol-add', index: 0, symbol: customSymbol('icon-1') });
    expect(query.usesAsset('icon-1')).toBe(true);
    history.push({ type: 'symbol-delete', index: 0, symbol: customSymbol('icon-1') });
    expect(query.usesAsset('icon-1')).toBe(true);
    history.push(strokeOf(3));
    expect(query.usesAsset('icon-1')).toBe(false);
  });
});
