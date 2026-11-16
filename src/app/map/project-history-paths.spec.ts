import type { Brush } from './brush';
import { TerrainCode } from './catalog';
import { MAX_HISTORY, StrokeRecorder, type EditPatch } from './history';
import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import { ProjectHistory, type HistoryEntry } from './project-history';
import type { PlacedSymbol } from './symbols';

// Path entries are built through an unknown cast, and the paths slot is read through a PlacedPath[]
// cast, so this file depends on the new path types only through its import of ./paths.
const entry = (e: object): HistoryEntry => e as unknown as HistoryEntry;
const pathsOf = (project: MapProject): PlacedPath[] => project.paths as PlacedPath[];

const LAND: Brush = { kind: 'terrain', terrain: TerrainCode.Land };
const PATHS_EFFECT = { type: 'paths' };

function smallProject(): MapProject {
  return createMapProject({ width: 40, height: 40 });
}

function river(...xs: number[]): PlacedPath {
  return { kind: 'river', width: 4, points: xs.map((x: number) => ({ x, y: x / 2 })) };
}

function road(...xs: number[]): PlacedPath {
  return { kind: 'road', width: 6, points: xs.map((x: number) => ({ x, y: 30 - x / 2 })) };
}

function clone(path: PlacedPath): PlacedPath {
  return JSON.parse(JSON.stringify(path)) as PlacedPath;
}

function sym(x: number, y: number): PlacedSymbol {
  return { kind: 'mountain', x, y, scale: 1 };
}

/** Paints Land on the cells (so the project already reflects the stroke) and returns its patch. */
function stroke(project: MapProject, indices: number[]): EditPatch {
  const recorder = new StrokeRecorder(project);
  recorder.paint(LAND, indices);
  const patch = recorder.finish();
  if (!patch) throw new Error('expected the stroke to change at least one cell');
  return patch;
}

describe('ProjectHistory path-add', () => {
  it('removes the added path on undo and reports a paths effect', () => {
    const project = smallProject();
    const a = river(0, 10, 20);
    pathsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([]);
  });

  it('inserts a fresh deep copy at the same index on redo and reports a paths effect', () => {
    const project = smallProject();
    const [a, b, c] = [river(0, 10), road(5, 15, 25), river(1, 2, 3)];
    pathsOf(project).push(a, b, c);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 1, path: b }));
    history.undo(project);
    expect(pathsOf(project)).toEqual([a, c]);
    expect(history.redo(project)).toEqual(PATHS_EFFECT);
    const paths = pathsOf(project);
    expect(paths).toEqual([a, b, c]);
    expect(paths[1]).not.toBe(b);
    expect(paths[1].points).not.toBe(b.points);
    expect(paths[1].points[0]).not.toBe(b.points[0]);
  });

  it('is not affected by later changes to the pushed path or its points', () => {
    const project = smallProject();
    const a = river(0, 10, 20);
    const original = clone(a);
    pathsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    a.kind = 'road';
    a.width = 30;
    a.points[0].x = 999;
    a.points.push({ x: 1, y: 1 });
    history.undo(project);
    history.redo(project);
    expect(pathsOf(project)).toEqual([original]);
  });

  it('does not let a change to an inserted path leak into a later redo', () => {
    const project = smallProject();
    const a = river(0, 10, 20);
    const original = clone(a);
    pathsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    history.undo(project);
    history.redo(project);
    const inserted = pathsOf(project)[0];
    inserted.width = 31;
    inserted.points[0].x = -5;
    inserted.points.pop();
    history.undo(project);
    expect(pathsOf(project)).toEqual([]);
    history.redo(project);
    expect(pathsOf(project)).toEqual([original]);
    expect(pathsOf(project)[0]).not.toBe(inserted);
  });
});

describe('ProjectHistory path-delete', () => {
  it('inserts a fresh deep copy at the same index on undo and reports a paths effect', () => {
    const project = smallProject();
    const [a, b, c] = [river(0, 10), road(5, 15, 25), river(1, 2, 3)];
    pathsOf(project).push(a, c);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-delete', index: 1, path: b }));
    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    const paths = pathsOf(project);
    expect(paths).toEqual([a, b, c]);
    expect(paths[1]).not.toBe(b);
    expect(paths[1].points).not.toBe(b.points);
  });

  it('removes the path again on redo and reports a paths effect', () => {
    const project = smallProject();
    const [a, b, c] = [river(0, 10), road(5, 15, 25), river(1, 2, 3)];
    pathsOf(project).push(a, c);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-delete', index: 1, path: b }));
    history.undo(project);
    expect(history.redo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([a, c]);
  });

  it('keeps the deleted path as it was when pushed, whatever happens to the original', () => {
    const project = smallProject();
    const b = road(5, 15, 25);
    const original = clone(b);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-delete', index: 0, path: b }));
    b.points[1].y = 777;
    b.width = 1;
    history.undo(project);
    expect(pathsOf(project)).toEqual([original]);
  });

  it('does not let a change to a restored path leak into a later undo', () => {
    const project = smallProject();
    const b = road(5, 15, 25);
    const original = clone(b);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-delete', index: 0, path: b }));
    history.undo(project);
    const restored = pathsOf(project)[0];
    restored.points[0].x = 123;
    restored.kind = 'river';
    history.redo(project);
    expect(pathsOf(project)).toEqual([]);
    history.undo(project);
    expect(pathsOf(project)).toEqual([original]);
    expect(pathsOf(project)[0]).not.toBe(restored);
  });
});

describe('ProjectHistory path-edit', () => {
  const before = (): PlacedPath => river(0, 10, 20);
  const after = (): PlacedPath => ({ kind: 'road', width: 9, points: [{ x: 0, y: 0 }, { x: 11, y: 12 }, { x: 25, y: 5 }] });

  it('puts the before path back on undo and the after path again on redo', () => {
    const project = smallProject();
    pathsOf(project).push(after());
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 0, before: before(), after: after() }));
    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([before()]);
    expect(history.redo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([after()]);
  });

  it('replaces the element with a fresh copy instead of changing it in place', () => {
    const project = smallProject();
    const edited = after();
    pathsOf(project).push(edited);
    const pushedBefore = before();
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 0, before: pushedBefore, after: after() }));
    history.undo(project);
    const restored = pathsOf(project)[0];
    expect(pathsOf(project)).not.toContain(edited);
    expect(restored).not.toBe(edited);
    expect(restored).not.toBe(pushedBefore);
    expect(restored.points).not.toBe(pushedBefore.points);
    // The element that was replaced keeps its old values.
    expect(edited).toEqual(after());
    history.redo(project);
    const reapplied = pathsOf(project)[0];
    expect(pathsOf(project)).not.toContain(restored);
    expect(reapplied).not.toBe(restored);
    expect(restored).toEqual(before());
  });

  it('leaves the other paths in the project untouched', () => {
    const project = smallProject();
    const first = river(1, 2);
    const last = road(7, 8);
    pathsOf(project).push(first, after(), last);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 1, before: before(), after: after() }));
    history.undo(project);
    expect(pathsOf(project).length).toBe(3);
    expect(pathsOf(project)[0]).toBe(first);
    expect(pathsOf(project)[2]).toBe(last);
    expect(pathsOf(project)[1]).toEqual(before());
  });

  it('is not affected by later changes to the pushed before and after paths', () => {
    const project = smallProject();
    pathsOf(project).push(after());
    const b = before();
    const a = after();
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 0, before: b, after: a }));
    b.points[0].x = 500;
    b.width = 2;
    a.points.pop();
    a.kind = 'river';
    history.undo(project);
    expect(pathsOf(project)).toEqual([before()]);
    history.redo(project);
    expect(pathsOf(project)).toEqual([after()]);
  });

  it('does not let a change to a path that undo inserted leak into a later redo or undo', () => {
    const project = smallProject();
    pathsOf(project).push(after());
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 0, before: before(), after: after() }));
    history.undo(project);
    const fromUndo = pathsOf(project)[0];
    fromUndo.points[0].x = -50;
    fromUndo.width = 1;
    history.redo(project);
    const fromRedo = pathsOf(project)[0];
    fromRedo.points[1].y = -60;
    history.undo(project);
    expect(pathsOf(project)).toEqual([before()]);
    history.redo(project);
    expect(pathsOf(project)).toEqual([after()]);
  });

  it('changes nothing when the index is beyond the end of the paths, but still reports a paths effect', () => {
    const project = smallProject();
    const only = river(3, 4);
    pathsOf(project).push(only);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 3, before: before(), after: after() }));
    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project).length).toBe(1);
    expect(pathsOf(project)[0]).toBe(only);
    expect(only).toEqual(river(3, 4));
    expect(history.redo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project).length).toBe(1);
    expect(pathsOf(project)[0]).toBe(only);
  });

  it('changes nothing for an edit when there are no paths at all', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-edit', index: 0, before: before(), after: after() }));
    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([]);
  });
});

describe('ProjectHistory with paths, strokes and symbols together', () => {
  it('undoes and redoes the three kinds of entry in one last-in-first-out order', () => {
    const project = smallProject();
    const history = new ProjectHistory();

    history.push({ type: 'stroke', patch: stroke(project, [0, 1, 2]) });
    project.symbols.push(sym(10, 10));
    history.push({ type: 'symbol-add', index: 0, symbol: sym(10, 10) });
    const a = river(0, 10, 20);
    pathsOf(project).push(a);
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    const edited: PlacedPath = { kind: 'road', width: 8, points: [{ x: 1, y: 1 }, { x: 30, y: 30 }] };
    pathsOf(project)[0] = edited;
    history.push(entry({ type: 'path-edit', index: 0, before: a, after: edited }));
    expect(history.undoSize).toBe(4);

    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([a]);
    expect(history.undo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([]);
    expect(history.undo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([]);
    expect(history.undo(project)).toMatchObject({ type: 'region' });
    expect(project.terrain[0]).toBe(TerrainCode.Sea);

    expect(history.redo(project)).toMatchObject({ type: 'region' });
    expect(project.terrain[0]).toBe(TerrainCode.Land);
    expect(history.redo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([sym(10, 10)]);
    expect(history.redo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([a]);
    expect(history.redo(project)).toEqual(PATHS_EFFECT);
    expect(pathsOf(project)).toEqual([edited]);
    expect(history.redo(project)).toBeNull();
  });

  it('counts path entries in undoSize and redoSize and updates canUndo and canRedo', () => {
    const project = smallProject();
    const a = river(0, 10);
    const b = road(5, 15);
    pathsOf(project).push(a, b);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    history.push(entry({ type: 'path-add', index: 1, path: b }));
    expect(history.undoSize).toBe(2);
    expect(history.canRedo).toBe(false);
    history.undo(project);
    expect(history.undoSize).toBe(1);
    expect(history.redoSize).toBe(1);
    expect(history.canRedo).toBe(true);
    history.undo(project);
    expect(history.canUndo).toBe(false);
    expect(history.redoSize).toBe(2);
  });

  it('clears the redo stack when a path entry is pushed', () => {
    const project = smallProject();
    const a = river(0, 10);
    const b = road(5, 15);
    pathsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    history.undo(project);
    expect(history.canRedo).toBe(true);
    pathsOf(project).push(b);
    history.push(entry({ type: 'path-add', index: 0, path: b }));
    expect(history.canRedo).toBe(false);
    expect(history.redoSize).toBe(0);
    expect(history.redo(project)).toBeNull();
    expect(pathsOf(project)).toEqual([b]);
  });

  it('clears the redo stack when a stroke is pushed after a path undo', () => {
    const project = smallProject();
    const a = river(0, 10);
    pathsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    history.undo(project);
    history.push({ type: 'stroke', patch: stroke(project, [5]) });
    expect(history.redoSize).toBe(0);
    expect(history.redo(project)).toBeNull();
  });

  it('caps path entries together with the other entries and drops the oldest first', () => {
    const project = smallProject();
    const history = new ProjectHistory(3);
    for (let i = 0; i < 5; i++) {
      const p = river(i, i + 10);
      pathsOf(project).push(p);
      history.push(entry({ type: 'path-add', index: i, path: p }));
    }
    expect(history.undoSize).toBe(3);
    history.undo(project);
    history.undo(project);
    history.undo(project);
    expect(pathsOf(project).length).toBe(2);
    expect(history.undo(project)).toBeNull();
    expect(pathsOf(project).length).toBe(2);
  });

  it('drops an old stroke when a symbol and a path push the history over a cap of 2', () => {
    const project = smallProject();
    const history = new ProjectHistory(2);
    history.push({ type: 'stroke', patch: stroke(project, [0]) });
    project.symbols.push(sym(5, 5));
    history.push({ type: 'symbol-add', index: 0, symbol: sym(5, 5) });
    const a = river(0, 10);
    pathsOf(project).push(a);
    history.push(entry({ type: 'path-add', index: 0, path: a }));
    expect(history.undoSize).toBe(2);
    history.undo(project);
    history.undo(project);
    expect(history.undo(project)).toBeNull();
    expect(project.terrain[0]).toBe(TerrainCode.Land);
  });

  it('keeps at most MAX_HISTORY entries when only path entries are pushed', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const a = river(0, 10);
    for (let i = 0; i < MAX_HISTORY + 5; i++) history.push(entry({ type: 'path-add', index: 0, path: a }));
    expect(history.undoSize).toBe(MAX_HISTORY);
    expect(project.paths).toEqual([]);
  });
});
