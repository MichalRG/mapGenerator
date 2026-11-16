import type { Point } from '../map/coordinates';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import { ProjectHistory, type HistoryEntry } from '../map/project-history';
import { EditorStore, type LabelStreams, type PathEditing } from './editor-store';
import type { ToolId } from './tools';

/**
 * Label history entries are pushed straight into the store's history (the S4b1 store has no label
 * operations). State is only ever read after store.undo() or store.redo(), never through canUndo()
 * right after a direct push, because the store updates its canUndo signal only inside its own methods.
 */
const entry = (e: object): HistoryEntry => e as unknown as HistoryEntry;
const tid = (id: string): ToolId => id as unknown as ToolId;
const labelsOf = (project: MapProject): PlacedLabel[] => project.labels as PlacedLabel[];
const historyOf = (store: EditorStore): ProjectHistory => (store as unknown as { history: ProjectHistory }).history;

interface Rig {
  store: EditorStore;
  labels: number;
  symbols: number;
  paths: number;
  regions: number;
  replaced: number;
}

/** A fresh store whose change streams are counted. */
function rig(): Rig {
  const store = new EditorStore();
  const r: Rig = { store, labels: 0, symbols: 0, paths: 0, regions: 0, replaced: 0 };
  (store as unknown as LabelStreams).labelsChanged.subscribe(() => r.labels++);
  (store as unknown as PathEditing).pathsChanged.subscribe(() => r.paths++);
  store.symbolsChanged.subscribe(() => r.symbols++);
  store.regionChanged.subscribe(() => r.regions++);
  store.projectReplaced.subscribe(() => r.replaced++);
  return r;
}

function counts(r: Rig): { labels: number; symbols: number; paths: number; regions: number } {
  return { labels: r.labels, symbols: r.symbols, paths: r.paths, regions: r.regions };
}

function lab(text: string, x = 100, y = 100): PlacedLabel {
  return {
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
  };
}

const pt = (x: number, y: number): Point => ({ x, y });

describe('EditorStore labelsChanged', () => {
  it('is exposed as an Observable of void', () => {
    const store = new EditorStore();
    const streams = store as unknown as LabelStreams;
    expect(typeof streams.labelsChanged.subscribe).toBe('function');
  });

  it('emits nothing at construction', () => {
    const r = rig();
    expect(counts(r)).toEqual({ labels: 0, symbols: 0, paths: 0, regions: 0 });
  });

  it('emits once, and only on labelsChanged, when a label-add entry is undone', () => {
    const r = rig();
    const a = lab('Alpha');
    labelsOf(r.store.project).push(a);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    r.store.undo();
    expect(labelsOf(r.store.project)).toEqual([]);
    expect(counts(r)).toEqual({ labels: 1, symbols: 0, paths: 0, regions: 0 });
  });

  it('emits once, and only on labelsChanged, when a label-add entry is redone', () => {
    const r = rig();
    const a = lab('Alpha');
    labelsOf(r.store.project).push(a);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    r.store.undo();
    r.store.redo();
    expect(labelsOf(r.store.project)).toEqual([a]);
    expect(counts(r)).toEqual({ labels: 2, symbols: 0, paths: 0, regions: 0 });
  });

  it('emits once, and only on labelsChanged, for undo and redo of a label-delete entry', () => {
    const r = rig();
    const a = lab('Alpha');
    historyOf(r.store).push(entry({ type: 'label-delete', index: 0, label: a }));
    r.store.undo();
    expect(labelsOf(r.store.project)).toEqual([a]);
    expect(counts(r)).toEqual({ labels: 1, symbols: 0, paths: 0, regions: 0 });
    r.store.redo();
    expect(labelsOf(r.store.project)).toEqual([]);
    expect(counts(r)).toEqual({ labels: 2, symbols: 0, paths: 0, regions: 0 });
  });

  it('emits once, and only on labelsChanged, for undo and redo of a label-edit entry', () => {
    const r = rig();
    const before = lab('Before');
    const after = { ...lab('After'), size: 64 };
    labelsOf(r.store.project).push({ ...after });
    historyOf(r.store).push(entry({ type: 'label-edit', index: 0, before, after }));
    r.store.undo();
    expect(labelsOf(r.store.project)).toEqual([before]);
    expect(counts(r)).toEqual({ labels: 1, symbols: 0, paths: 0, regions: 0 });
    r.store.redo();
    expect(labelsOf(r.store.project)).toEqual([after]);
    expect(counts(r)).toEqual({ labels: 2, symbols: 0, paths: 0, regions: 0 });
  });

  it('updates canUndo and canRedo after the undo and redo calls', () => {
    const r = rig();
    const a = lab('Alpha');
    labelsOf(r.store.project).push(a);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    r.store.undo();
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(true);
    r.store.redo();
    expect(r.store.canUndo()).toBe(true);
    expect(r.store.canRedo()).toBe(false);
  });

  it('emits nothing when undo or redo finds an empty history', () => {
    const r = rig();
    r.store.undo();
    r.store.redo();
    expect(counts(r)).toEqual({ labels: 0, symbols: 0, paths: 0, regions: 0 });
  });

  it('does not emit labelsChanged for a stroke undo and redo', () => {
    const r = rig();
    r.store.selectTool(tid('land'));
    r.store.beginStroke(pt(500, 500));
    r.store.endStroke();
    const before = counts(r);
    r.store.undo();
    r.store.redo();
    expect(r.labels).toBe(0);
    expect(r.regions).toBeGreaterThan(before.regions);
    expect(r.symbols).toBe(before.symbols);
    expect(r.paths).toBe(before.paths);
  });

  it('does not emit labelsChanged for a symbol undo and redo', () => {
    const r = rig();
    r.store.selectTool(tid('place-symbol'));
    r.store.placeSymbol(pt(500, 500));
    const before = counts(r);
    r.store.undo();
    expect(r.symbols).toBe(before.symbols + 1);
    r.store.redo();
    expect(r.symbols).toBe(before.symbols + 2);
    expect(r.labels).toBe(0);
    expect(r.paths).toBe(before.paths);
    expect(r.regions).toBe(before.regions);
  });

  it('does not emit labelsChanged for a path undo and redo', () => {
    const r = rig();
    const p = r.store as unknown as PathEditing;
    r.store.selectTool(tid('draw-path'));
    p.addPathPoint(pt(100, 100));
    p.addPathPoint(pt(400, 100));
    expect(p.finishPath()).toBe(true);
    const before = counts(r);
    r.store.undo();
    expect(r.paths).toBe(before.paths + 1);
    r.store.redo();
    expect(r.paths).toBe(before.paths + 2);
    expect(r.labels).toBe(0);
    expect(r.symbols).toBe(before.symbols);
    expect(r.regions).toBe(before.regions);
  });

  it('routes a label entry on top of a symbol entry to the labels stream, then the symbol entry to the symbols stream', () => {
    const r = rig();
    r.store.selectTool(tid('place-symbol'));
    r.store.placeSymbol(pt(500, 500));
    const a = lab('Alpha');
    labelsOf(r.store.project).push(a);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    const symbolsBefore = r.symbols;
    r.store.undo();
    expect(r.labels).toBe(1);
    expect(r.symbols).toBe(symbolsBefore);
    r.store.undo();
    expect(r.labels).toBe(1);
    expect(r.symbols).toBe(symbolsBefore + 1);
    expect(r.store.project.symbols.length).toBe(0);
    expect(labelsOf(r.store.project)).toEqual([]);
  });
});

describe('EditorStore project replacement and labels', () => {
  it('emits no labelsChanged for newProject', () => {
    const r = rig();
    r.store.newProject();
    expect(r.labels).toBe(0);
    expect(r.replaced).toBe(1);
  });

  it('emits no labelsChanged for loadProject and installs the labels as they are', () => {
    const r = rig();
    const project = createMapProject({ width: 64, height: 48 });
    const a = lab('Alpha');
    labelsOf(project).push(a);
    const slot = project.labels;
    r.store.loadProject(project);
    expect(r.labels).toBe(0);
    expect(r.replaced).toBe(1);
    expect(r.store.project).toBe(project);
    expect(r.store.project.labels).toBe(slot);
    expect(labelsOf(r.store.project)[0]).toBe(a);
  });

  it('starts an empty history after loadProject, so entries pushed before are gone', () => {
    const r = rig();
    const a = lab('Alpha');
    labelsOf(r.store.project).push(a);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    r.store.loadProject(createMapProject({ width: 64, height: 48 }));
    r.store.undo();
    expect(r.labels).toBe(0);
    expect(r.store.canUndo()).toBe(false);
  });

  it('accepts label entries in the history that loadProject installed', () => {
    const r = rig();
    const project = createMapProject({ width: 64, height: 48 });
    const a = lab('Alpha');
    labelsOf(project).push(a);
    r.store.loadProject(project);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    r.store.undo();
    expect(r.labels).toBe(1);
    expect(labelsOf(r.store.project)).toEqual([]);
    expect(labelsOf(project)).toEqual([]);
  });

  it('starts an empty history after newProject, so entries pushed before are gone', () => {
    const r = rig();
    const a = lab('Alpha');
    labelsOf(r.store.project).push(a);
    historyOf(r.store).push(entry({ type: 'label-add', index: 0, label: a }));
    r.store.newProject();
    r.store.undo();
    expect(r.labels).toBe(0);
    expect(labelsOf(r.store.project)).toEqual([]);
  });

  it('gives a new project an empty labels list', () => {
    const store = new EditorStore();
    labelsOf(store.project).push(lab('Alpha'));
    store.newProject();
    expect(store.project.labels).toEqual([]);
  });
});
