import type { Point } from '../map/coordinates';
import { createMapProject, type MapProject } from '../map/map-project';
import { MAX_PATHS, MAX_PATH_POINTS, type PlacedPath } from '../map/paths';
import { serializeProject } from '../map/project-file';
import { EditorStore, type PathEditing } from './editor-store';
import type { ToolId } from './tools';

/**
 * New tool ids and path members are reached through casts, so this file's only compile-time
 * dependency on the not-yet-written code is the `PathEditing` import. History is only ever read
 * through canUndo()/canRedo() and project.paths, and undo/redo/selectTool/finishPath are never
 * used to inspect state while a draft or a drag is open.
 */
const tid = (id: string): ToolId => id as unknown as ToolId;

/** Calls with deliberately wrong argument types, which PathEditing may declare more narrowly. */
interface Loose {
  selectPathKind(value: unknown): void;
  setPathWidth(value: unknown): void;
  addPathPoint(value: unknown): void;
  selectPathAt(value: unknown): void;
  dragPath(value: unknown): void;
  erasePathAt(value: unknown): void;
}
const loose = (store: EditorStore): Loose => store as unknown as Loose;

interface Rig {
  store: EditorStore;
  p: PathEditing;
  paths: number;
  symbols: number;
  regions: number;
}

/** A fresh store whose three change streams are counted. */
function rig(): Rig {
  const store = new EditorStore();
  const r: Rig = { store, p: store as unknown as PathEditing, paths: 0, symbols: 0, regions: 0 };
  r.p.pathsChanged.subscribe(() => r.paths++);
  store.symbolsChanged.subscribe(() => r.symbols++);
  store.regionChanged.subscribe(() => r.regions++);
  return r;
}

const pt = (x: number, y: number): Point => ({ x, y });

/** A horizontal two-point path: always a straight line, so distances are exact. */
function hline(y: number, kind: PlacedPath['kind'] = 'road', width = 6, x0 = 100, x1 = 300): PlacedPath {
  return { kind, width, points: [pt(x0, y), pt(x1, y)] };
}

/** Seeds paths straight into the project (no history). */
function seed(r: Rig, ...paths: PlacedPath[]): void {
  r.store.project.paths.push(...paths.map((p) => JSON.parse(JSON.stringify(p)) as PlacedPath));
}

function listed(r: Rig): PlacedPath[] {
  return JSON.parse(JSON.stringify(r.store.project.paths)) as PlacedPath[];
}

/** Draws a draft with Draw path and leaves it open. */
function draft(r: Rig, ...points: Point[]): void {
  r.store.selectTool(tid('draw-path'));
  for (const p of points) r.p.addPathPoint(p);
}

/** Draws and finishes one path with Draw path. */
function draw(r: Rig, ...points: Point[]): void {
  draft(r, ...points);
  expect(r.p.finishPath()).toBe(true);
}

function use(r: Rig, id: string): void {
  r.store.selectTool(tid(id));
}

function placeSymbol(r: Rig, x: number, y: number): void {
  r.store.selectTool('place-symbol');
  r.store.placeSymbol(pt(x, y));
}

function stroke(r: Rig, x: number, y: number): void {
  r.store.selectTool('land');
  r.store.beginStroke(pt(x, y));
  r.store.extendStroke(pt(x + 60, y + 20));
  r.store.endStroke();
}

function checksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) sum = (sum + bytes[i] * ((i % 251) + 1)) % 1_000_000_007;
  return sum;
}

function snapshot(project: MapProject): string {
  return JSON.stringify({
    terrain: checksum(project.terrain),
    biome: checksum(project.biome),
    symbols: project.symbols.map((q) => [q.kind, q.x, q.y, q.scale]),
    paths: project.paths.map((q) => [q.kind, q.width, q.points.map((c) => [c.x, c.y])]),
  });
}

describe('EditorStore paths: defaults', () => {
  it('starts with a river kind, width 4, no path selected and no draft', () => {
    const { p } = rig();
    expect(p.activePathKind()).toBe('river');
    expect(p.pathWidth()).toBe(4);
    expect(p.selectedPathIndex()).toBe(-1);
    expect(p.draftPath()).toBeNull();
  });
});

describe('EditorStore paths: addPathPoint', () => {
  it('changes nothing unless Draw path is the active tool', () => {
    const r = rig();
    for (const id of ['land', 'pan', 'select-path', 'erase-path', 'place-symbol']) {
      use(r, id);
      r.p.addPathPoint(pt(100, 100));
      expect(r.p.draftPath(), id).toBeNull();
    }
    expect(r.paths).toBe(0);
    expect(r.store.project.paths).toEqual([]);
  });

  it('ignores missing, non-finite and outside points under Draw path without clamping or emitting', () => {
    const r = rig();
    use(r, 'draw-path');
    const bad: unknown[] = [
      undefined,
      null,
      pt(Number.NaN, 5),
      pt(5, Number.NaN),
      pt(Number.POSITIVE_INFINITY, 5),
      pt(5, Number.NEGATIVE_INFINITY),
      pt(-0.01, 5),
      pt(5, -0.01),
      pt(2048.01, 5),
      pt(5, 2048.01),
      pt(-100, -100),
      pt(5000, 5000),
    ];
    for (const point of bad) loose(r.store).addPathPoint(point);
    expect(r.p.draftPath()).toBeNull();
    expect(r.paths).toBe(0);
    r.p.addPathPoint(pt(100, 100));
    loose(r.store).addPathPoint(pt(-5, 100));
    loose(r.store).addPathPoint(pt(100, 2100));
    loose(r.store).addPathPoint(pt(Number.NaN, 300));
    expect(r.p.draftPath()).toEqual([pt(100, 100)]);
    expect(r.paths).toBe(1);
  });

  it('starts a draft with the first point and appends each further point as a new array, emitting once each', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.addPathPoint(pt(10, 10));
    const first = r.p.draftPath();
    expect(first).toEqual([pt(10, 10)]);
    expect(r.paths).toBe(1);
    r.p.addPathPoint(pt(50, 10));
    const second = r.p.draftPath();
    expect(second).toEqual([pt(10, 10), pt(50, 10)]);
    expect(second).not.toBe(first);
    expect(first).toEqual([pt(10, 10)]);
    expect(r.paths).toBe(2);
    r.p.addPathPoint(pt(90, 40));
    expect(r.p.draftPath()).toEqual([pt(10, 10), pt(50, 10), pt(90, 40)]);
    expect(r.paths).toBe(3);
  });

  it('accepts points on the map border', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.addPathPoint(pt(0, 0));
    r.p.addPathPoint(pt(2048, 2048));
    expect(r.p.draftPath()).toEqual([pt(0, 0), pt(2048, 2048)]);
  });

  it('ignores a point exactly 4 map units from the previous one at scale 1 and accepts one just beyond', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.addPathPoint(pt(100, 100));
    r.p.addPathPoint(pt(104, 100));
    expect(r.p.draftPath()).toEqual([pt(100, 100)]);
    expect(r.paths).toBe(1);
    r.p.addPathPoint(pt(100, 103));
    r.p.addPathPoint(pt(102, 102));
    expect(r.p.draftPath()).toEqual([pt(100, 100)]);
    r.p.addPathPoint(pt(104.01, 100));
    expect(r.p.draftPath()).toEqual([pt(100, 100), pt(104.01, 100)]);
    expect(r.paths).toBe(2);
  });

  it('measures the spacing against the last accepted point, not the first', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.addPathPoint(pt(100, 100));
    r.p.addPathPoint(pt(110, 100));
    r.p.addPathPoint(pt(113, 100));
    expect(r.p.draftPath()).toEqual([pt(100, 100), pt(110, 100)]);
    r.p.addPathPoint(pt(114.5, 100));
    expect(r.p.draftPath()?.length).toBe(3);
  });

  it('halves the spacing in map units at zoom 2', () => {
    const r = rig();
    r.store.zoomAt(pt(0, 0), 2);
    expect(r.store.view().scale).toBe(2);
    use(r, 'draw-path');
    r.p.addPathPoint(pt(100, 100));
    r.p.addPathPoint(pt(102, 100));
    expect(r.p.draftPath()).toEqual([pt(100, 100)]);
    r.p.addPathPoint(pt(102.01, 100));
    expect(r.p.draftPath()).toEqual([pt(100, 100), pt(102.01, 100)]);
  });

  it('doubles the spacing in map units at zoom 0.5', () => {
    const r = rig();
    r.store.zoomAt(pt(0, 0), 0.5);
    expect(r.store.view().scale).toBe(0.5);
    use(r, 'draw-path');
    r.p.addPathPoint(pt(100, 100));
    r.p.addPathPoint(pt(108, 100));
    expect(r.p.draftPath()).toEqual([pt(100, 100)]);
    r.p.addPathPoint(pt(108.01, 100));
    expect(r.p.draftPath()?.length).toBe(2);
  });

  it('ignores further points once the draft holds 500 points, without emitting', () => {
    const r = rig();
    use(r, 'draw-path');
    for (let i = 0; i < MAX_PATH_POINTS; i++) r.p.addPathPoint(pt(5 + i * 4.02, 100));
    expect(r.p.draftPath()?.length).toBe(MAX_PATH_POINTS);
    expect(r.paths).toBe(MAX_PATH_POINTS);
    r.p.addPathPoint(pt(2040, 500));
    r.p.addPathPoint(pt(2040, 900));
    expect(r.p.draftPath()?.length).toBe(MAX_PATH_POINTS);
    expect(r.paths).toBe(MAX_PATH_POINTS);
  });

  it('starts no draft when the project already holds 2000 paths, but starts one at 1999', () => {
    const r = rig();
    const one = hline(100);
    for (let i = 0; i < MAX_PATHS - 1; i++) r.store.project.paths.push(one);
    use(r, 'draw-path');
    r.p.addPathPoint(pt(500, 500));
    expect(r.p.draftPath()).toEqual([pt(500, 500)]);
    r.p.cancelPath();
    r.store.project.paths.push(one);
    expect(r.store.project.paths.length).toBe(MAX_PATHS);
    const before = r.paths;
    r.p.addPathPoint(pt(500, 500));
    expect(r.p.draftPath()).toBeNull();
    expect(r.paths).toBe(before);
  });

  it('never changes project.paths or the history while drafting', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100), pt(300, 150));
    expect(r.p.draftPath()?.length).toBe(3);
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(false);
  });
});

describe('EditorStore paths: finishPath and cancelPath', () => {
  it('returns false and emits nothing when there is no draft', () => {
    const r = rig();
    expect(r.p.finishPath()).toBe(false);
    use(r, 'draw-path');
    expect(r.p.finishPath()).toBe(false);
    expect(r.paths).toBe(0);
    expect(r.store.canUndo()).toBe(false);
  });

  it('appends the draft as a path with the current kind and width, as one undo entry', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100), pt(300, 160));
    const open = r.p.draftPath();
    const before = r.paths;
    expect(r.p.finishPath()).toBe(true);
    expect(listed(r)).toEqual([
      { kind: 'river', width: 4, points: [pt(100, 100), pt(200, 100), pt(300, 160)] },
    ]);
    expect(r.store.project.paths[0].points).not.toBe(open);
    expect(r.p.draftPath()).toBeNull();
    expect(r.paths).toBe(before + 1);
    expect(r.store.canUndo()).toBe(true);
    expect(r.store.canRedo()).toBe(false);
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(r.store.selectedSymbolIndex()).toBe(-1);
    // Exactly one entry: one undo empties the history again.
    r.store.undo();
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.project.paths).toEqual([]);
  });

  it('discards a one-point draft: returns true, no path, no history, one emit', () => {
    const r = rig();
    draft(r, pt(100, 100));
    const before = r.paths;
    expect(r.p.finishPath()).toBe(true);
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.p.draftPath()).toBeNull();
    expect(r.paths).toBe(before + 1);
  });

  it('clears the redo stack when a path is finished', () => {
    const r = rig();
    placeSymbol(r, 500, 500);
    r.store.undo();
    expect(r.store.canRedo()).toBe(true);
    draw(r, pt(100, 100), pt(200, 100));
    expect(r.store.canRedo()).toBe(false);
  });

  it('cancels a draft: returns true, emits once and leaves paths and history alone', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    const before = r.paths;
    expect(r.p.cancelPath()).toBe(true);
    expect(r.p.draftPath()).toBeNull();
    expect(r.paths).toBe(before + 1);
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('returns false from cancelPath and emits nothing when there is no draft', () => {
    const r = rig();
    use(r, 'draw-path');
    expect(r.p.cancelPath()).toBe(false);
    expect(r.paths).toBe(0);
    draw(r, pt(100, 100), pt(200, 100));
    const before = r.paths;
    expect(r.p.cancelPath()).toBe(false);
    expect(r.paths).toBe(before);
    expect(r.store.project.paths.length).toBe(1);
  });
});

describe('EditorStore paths: tool switches while drafting', () => {
  it('finishes a valid draft when any other tool is selected', () => {
    for (const id of ['land', 'pan', 'select-path', 'erase-path', 'place-symbol', 'select-symbol']) {
      const r = rig();
      draft(r, pt(100, 100), pt(200, 100));
      use(r, id);
      expect(r.p.draftPath(), id).toBeNull();
      expect(listed(r), id).toEqual([{ kind: 'river', width: 4, points: [pt(100, 100), pt(200, 100)] }]);
      expect(r.store.canUndo(), id).toBe(true);
      expect(r.p.selectedPathIndex(), id).toBe(-1);
    }
  });

  it('discards a one-point draft when another tool is selected', () => {
    const r = rig();
    draft(r, pt(100, 100));
    use(r, 'land');
    expect(r.p.draftPath()).toBeNull();
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('keeps the draft, the paths and the history when Draw path is selected again', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    use(r, 'draw-path');
    expect(r.store.activeToolId()).toBe('draw-path');
    expect(r.p.draftPath()).toEqual([pt(100, 100), pt(200, 100)]);
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    r.p.addPathPoint(pt(300, 100));
    expect(r.p.draftPath()?.length).toBe(3);
  });

  it('changes nothing for unknown tool ids while drafting', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    for (const id of ['bogus', 'toString', '__proto__', 'constructor', '']) {
      use(r, id);
      expect(r.store.activeToolId(), id).toBe('draw-path');
      expect(r.p.draftPath(), id).toEqual([pt(100, 100), pt(200, 100)]);
    }
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('keeps the path selection for unknown tool ids and when Select path is selected again', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    use(r, 'bogus');
    use(r, '__proto__');
    expect(r.store.activeToolId()).toBe('select-path');
    expect(r.p.selectedPathIndex()).toBe(0);
    use(r, 'select-path');
    expect(r.p.selectedPathIndex()).toBe(0);
  });
});

describe('EditorStore paths: draft style', () => {
  it('gives the next finished path the kind and width chosen under Draw path', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.selectPathKind('road');
    r.p.setPathWidth('7');
    expect(r.p.activePathKind()).toBe('road');
    expect(r.p.pathWidth()).toBe(7);
    draw(r, pt(100, 100), pt(200, 100));
    expect(listed(r)).toEqual([{ kind: 'road', width: 7, points: [pt(100, 100), pt(200, 100)] }]);
  });

  it('uses the style current when the draft is finished, even if it changed mid-draft', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    r.p.selectPathKind('sea-route');
    r.p.setPathWidth(9);
    expect(r.p.finishPath()).toBe(true);
    expect(listed(r)).toEqual([{ kind: 'sea-route', width: 9, points: [pt(100, 100), pt(200, 100)] }]);
  });

  it('ignores invalid kinds', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.selectPathKind('road');
    for (const bad of ['lava', '__proto__', 'toString', '', 1, null, undefined, {}, ['road']]) {
      loose(r.store).selectPathKind(bad);
      expect(r.p.activePathKind()).toBe('road');
    }
  });

  it('keeps the previous width for unusable input and clamps and rounds usable input', () => {
    const r = rig();
    use(r, 'draw-path');
    r.p.setPathWidth(6);
    for (const bad of ['abc', '', '   ', Number.NaN, null, undefined, {}]) {
      loose(r.store).setPathWidth(bad);
      expect(r.p.pathWidth()).toBe(6);
    }
    r.p.setPathWidth(0);
    expect(r.p.pathWidth()).toBe(1);
    r.p.setPathWidth(99);
    expect(r.p.pathWidth()).toBe(32);
    r.p.setPathWidth(3.6);
    expect(r.p.pathWidth()).toBe(4);
    r.p.setPathWidth('12');
    expect(r.p.pathWidth()).toBe(12);
    r.p.setPathWidth(-5);
    expect(r.p.pathWidth()).toBe(1);
  });

  it('emits pathsChanged for a style change with an open draft and pushes no history entry', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    const before = r.paths;
    r.p.selectPathKind('road');
    expect(r.paths).toBe(before + 1);
    r.p.setPathWidth(9);
    expect(r.paths).toBe(before + 2);
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.project.paths).toEqual([]);
    expect(r.p.draftPath()?.length).toBe(2);
  });
});

describe('EditorStore paths: Select path', () => {
  it('changes nothing unless Select path is active', () => {
    const r = rig();
    seed(r, hline(100));
    const before = listed(r);
    for (const id of ['land', 'draw-path', 'erase-path', 'select-symbol']) {
      use(r, id);
      r.p.selectPathAt(pt(200, 100));
      r.p.dragPath(pt(260, 150));
      r.p.endPathDrag();
      expect(r.p.selectedPathIndex(), id).toBe(-1);
      expect(listed(r), id).toEqual(before);
    }
    expect(r.store.canUndo()).toBe(false);
    expect(r.paths).toBe(0);
  });

  it('ignores a non-finite press and keeps an existing selection', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    loose(r.store).selectPathAt(pt(Number.NaN, 100));
    loose(r.store).selectPathAt(undefined);
    expect(r.p.selectedPathIndex()).toBe(-1);
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    loose(r.store).selectPathAt(pt(100, Number.POSITIVE_INFINITY));
    expect(r.p.selectedPathIndex()).toBe(0);
  });

  it('selects a path within half its width plus 6 pixels and emits when the selection changes', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    // Hit distance 9 = 6 / 2 + 6 px; the margins keep float noise in the curve samples out of the way.
    r.p.selectPathAt(pt(200, 108.99));
    expect(r.p.selectedPathIndex()).toBe(0);
    expect(r.paths).toBeGreaterThanOrEqual(1);
    r.p.endPathDrag();
    r.p.selectPathAt(pt(200, 109.01));
    expect(r.p.selectedPathIndex()).toBe(-1);
    r.p.endPathDrag();
    r.p.selectPathAt(pt(200, 91.01));
    expect(r.p.selectedPathIndex()).toBe(0);
  });

  it('scales the hit tolerance with the view scale', () => {
    const r = rig();
    seed(r, hline(100));
    r.store.zoomAt(pt(0, 0), 2);
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 105.99));
    expect(r.p.selectedPathIndex()).toBe(0);
    r.p.endPathDrag();
    r.p.selectPathAt(pt(200, 106.01));
    expect(r.p.selectedPathIndex()).toBe(-1);
  });

  it('selects the topmost of several overlapping paths', () => {
    const r = rig();
    seed(r, hline(100), hline(102), hline(500));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 101));
    expect(r.p.selectedPathIndex()).toBe(1);
    r.p.endPathDrag();
    r.p.selectPathAt(pt(200, 500));
    expect(r.p.selectedPathIndex()).toBe(2);
  });

  it('loads the selected path style into the controls without a history entry', () => {
    const r = rig();
    seed(r, hline(100, 'sea-route', 9), hline(400, 'road', 2.5));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.activePathKind()).toBe('sea-route');
    expect(r.p.pathWidth()).toBe(9);
    r.p.selectPathAt(pt(200, 400));
    r.p.endPathDrag();
    expect(r.p.activePathKind()).toBe('road');
    expect(r.p.pathWidth()).toBe(3);
    expect(r.store.project.paths[1].width).toBe(2.5);
    expect(r.store.canUndo()).toBe(false);
    // The loaded style is also the default for the next drawn path.
    draw(r, pt(600, 600), pt(700, 600));
    expect(listed(r)[2]).toEqual({ kind: 'road', width: 3, points: [pt(600, 600), pt(700, 600)] });
  });

  it('clears the selection and starts no drag on a press on empty map', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    const before = r.paths;
    r.p.selectPathAt(pt(1500, 1500));
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(r.paths).toBe(before + 1);
    r.p.dragPath(pt(1600, 1600));
    r.p.endPathDrag();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('drags a whole path by the pointer delta, emits once per step and commits one undoable edit', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    const before = r.paths;
    r.p.dragPath(pt(250, 130));
    expect(listed(r)[0].points).toEqual([pt(150, 130), pt(350, 130)]);
    expect(r.paths).toBe(before + 1);
    r.p.dragPath(pt(260, 140));
    expect(listed(r)[0].points).toEqual([pt(160, 140), pt(360, 140)]);
    expect(r.paths).toBe(before + 2);
    expect(r.store.canUndo()).toBe(false);
    r.p.endPathDrag();
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
    r.store.redo();
    expect(listed(r)[0].points).toEqual([pt(160, 140), pt(360, 140)]);
  });

  it('keeps every point inside the map when a whole path is dragged past the border', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(-300, 100));
    expect(listed(r)[0].points).toEqual([pt(0, 100), pt(200, 100)]);
    r.p.dragPath(pt(5000, 100));
    expect(listed(r)[0].points).toEqual([pt(1848, 100), pt(2048, 100)]);
    r.p.dragPath(pt(200, -900));
    expect(listed(r)[0].points).toEqual([pt(100, 0), pt(300, 0)]);
    r.p.dragPath(pt(200, 9000));
    expect(listed(r)[0].points).toEqual([pt(100, 2048), pt(300, 2048)]);
    r.p.endPathDrag();
    expect(r.store.canUndo()).toBe(true);
  });

  it('drags one control point of the selected path, clamped to the map, as one undoable edit', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.store.canUndo()).toBe(false);
    r.p.selectPathAt(pt(103, 100));
    const before = r.paths;
    r.p.dragPath(pt(153, 120));
    expect(listed(r)[0].points).toEqual([pt(150, 120), pt(300, 100)]);
    expect(r.paths).toBe(before + 1);
    r.p.dragPath(pt(-1000, 100));
    expect(listed(r)[0].points).toEqual([pt(0, 100), pt(300, 100)]);
    r.p.dragPath(pt(3000, 5000));
    expect(listed(r)[0].points).toEqual([pt(2048, 2048), pt(300, 100)]);
    r.p.endPathDrag();
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('lets the handles of the selected path win over a topmost path at the same spot', () => {
    const r = rig();
    seed(r, hline(100), hline(104));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 92));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    r.p.selectPathAt(pt(100, 104));
    expect(r.p.selectedPathIndex()).toBe(0);
    r.p.dragPath(pt(130, 104));
    r.p.endPathDrag();
    expect(listed(r)[0].points).toEqual([pt(130, 100), pt(300, 100)]);
    expect(listed(r)[1]).toEqual(hline(104));
  });

  it('picks the later control point when two handles are equally close', () => {
    const r = rig();
    seed(r, { kind: 'road', width: 4, points: [pt(100, 100), pt(110, 100)] });
    use(r, 'select-path');
    r.p.selectPathAt(pt(105, 100));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    r.p.selectPathAt(pt(105, 100));
    r.p.dragPath(pt(125, 100));
    r.p.endPathDrag();
    expect(listed(r)[0].points).toEqual([pt(100, 100), pt(130, 100)]);
  });

  it('selects the path under the press again when the press is far from the selected path handles', () => {
    const r = rig();
    seed(r, hline(100), hline(400));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    r.p.selectPathAt(pt(200, 400));
    expect(r.p.selectedPathIndex()).toBe(1);
    r.p.dragPath(pt(200, 450));
    r.p.endPathDrag();
    expect(listed(r)[0]).toEqual(hline(100));
    expect(listed(r)[1].points).toEqual([pt(100, 450), pt(300, 450)]);
  });

  it('pushes no history entry when a press and release leave the points unchanged', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.store.canUndo()).toBe(false);
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 130));
    r.p.dragPath(pt(200, 100));
    r.p.endPathDrag();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('makes a second endPathDrag a no-op', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(220, 100));
    r.p.endPathDrag();
    r.p.endPathDrag();
    r.store.undo();
    expect(r.store.canUndo()).toBe(false);
    expect(listed(r)).toEqual([hline(100)]);
  });
});

describe('EditorStore paths: restyling the selected path', () => {
  function selected(): Rig {
    const r = rig();
    seed(r, hline(100, 'road', 6));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    return r;
  }

  it('changes only the kind of the selected path as one undo entry and sets the default', () => {
    const r = selected();
    const before = r.paths;
    r.p.selectPathKind('sea-route');
    expect(listed(r)).toEqual([hline(100, 'sea-route', 6)]);
    expect(r.p.activePathKind()).toBe('sea-route');
    expect(r.paths).toBeGreaterThan(before);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('changes only the width of the selected path as one undo entry and sets the default', () => {
    const r = selected();
    r.p.setPathWidth(12);
    expect(listed(r)).toEqual([hline(100, 'road', 12)]);
    expect(r.p.pathWidth()).toBe(12);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('pushes one entry per change when kind and width are both restyled', () => {
    const r = selected();
    r.p.selectPathKind('river');
    r.p.setPathWidth(10);
    expect(listed(r)).toEqual([hline(100, 'river', 10)]);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100, 'river', 6)]);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('pushes no entry for a value equal to the path style', () => {
    const r = selected();
    r.p.selectPathKind('road');
    r.p.setPathWidth(6);
    r.p.setPathWidth('6');
    expect(r.store.canUndo()).toBe(false);
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
  });

  it('ignores invalid kinds and unusable widths without touching the path', () => {
    const r = selected();
    loose(r.store).selectPathKind('lava');
    loose(r.store).setPathWidth('abc');
    loose(r.store).setPathWidth(Number.NaN);
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.p.activePathKind()).toBe('road');
    expect(r.p.pathWidth()).toBe(6);
  });

  it('counts a loaded fractional width as different from its rounded value', () => {
    const r = rig();
    seed(r, hline(100, 'road', 2.5));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.pathWidth()).toBe(3);
    r.p.setPathWidth(3);
    expect(r.store.project.paths[0].width).toBe(3);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(r.store.project.paths[0].width).toBe(2.5);
    expect(r.store.canUndo()).toBe(false);
  });

  it('changes only the defaults under Select path and Erase path when nothing is selected', () => {
    const r = rig();
    seed(r, hline(100, 'road', 6));
    use(r, 'select-path');
    r.p.selectPathKind('sea-route');
    r.p.setPathWidth(10);
    expect(r.p.activePathKind()).toBe('sea-route');
    expect(r.p.pathWidth()).toBe(10);
    use(r, 'erase-path');
    r.p.selectPathKind('river');
    r.p.setPathWidth(2);
    expect(r.p.activePathKind()).toBe('river');
    expect(r.p.pathWidth()).toBe(2);
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('ends a drag first, so a drag followed by a restyle is two undo steps', () => {
    const r = selected();
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 100));
    r.p.selectPathKind('sea-route');
    expect(listed(r)).toEqual([
      { kind: 'sea-route', width: 6, points: [pt(150, 100), pt(350, 100)] },
    ]);
    r.store.undo();
    expect(listed(r)).toEqual([{ kind: 'road', width: 6, points: [pt(150, 100), pt(350, 100)] }]);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100, 'road', 6)]);
    expect(r.store.canUndo()).toBe(false);
  });
});

describe('EditorStore paths: Erase path', () => {
  it('changes nothing unless Erase path is active', () => {
    const r = rig();
    seed(r, hline(100));
    for (const id of ['land', 'select-path', 'draw-path', 'erase-symbol']) {
      use(r, id);
      r.p.erasePathAt(pt(200, 100));
    }
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.paths).toBe(0);
  });

  it('removes the topmost hit path as one undoable delete and emits', () => {
    const r = rig();
    seed(r, hline(100), hline(102), hline(500));
    use(r, 'erase-path');
    const before = r.paths;
    r.p.erasePathAt(pt(200, 101));
    expect(listed(r)).toEqual([hline(100), hline(500)]);
    expect(r.paths).toBe(before + 1);
    expect(r.store.canUndo()).toBe(true);
    r.p.erasePathAt(pt(200, 101));
    expect(listed(r)).toEqual([hline(500)]);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100), hline(500)]);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100), hline(102), hline(500)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('erases within the tolerance and no further', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'erase-path');
    r.p.erasePathAt(pt(200, 109.01));
    expect(r.store.project.paths.length).toBe(1);
    r.p.erasePathAt(pt(200, 108.99));
    expect(r.store.project.paths.length).toBe(0);
  });

  it('changes nothing, pushes no entry and emits nothing on a miss or a non-finite point', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'erase-path');
    r.p.erasePathAt(pt(1500, 1500));
    loose(r.store).erasePathAt(pt(Number.NaN, 100));
    loose(r.store).erasePathAt(undefined);
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.paths).toBe(0);
  });
});

describe('EditorStore paths: deleteSelectedPath', () => {
  it('deletes the selected path as one undoable delete, clears the selection and returns true', () => {
    const r = rig();
    seed(r, hline(100), hline(400), hline(700));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 400));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(1);
    expect(r.p.deleteSelectedPath()).toBe(true);
    expect(listed(r)).toEqual([hline(100), hline(700)]);
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100), hline(400), hline(700)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('ends a path drag first, so a moved path is deleted after one edit entry', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 100));
    expect(r.p.deleteSelectedPath()).toBe(true);
    expect(r.store.project.paths).toEqual([]);
    r.store.undo();
    expect(listed(r)).toEqual([{ kind: 'road', width: 6, points: [pt(150, 100), pt(350, 100)] }]);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('returns false and changes nothing without a selection or outside Select path', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    expect(r.p.deleteSelectedPath()).toBe(false);
    for (const id of ['land', 'draw-path', 'erase-path', 'select-symbol']) {
      use(r, id);
      expect(r.p.deleteSelectedPath(), id).toBe(false);
    }
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.paths).toBe(0);
  });
});

describe('EditorStore paths: selection lifecycle', () => {
  it('ends a drag and clears the path selection when another tool is selected', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 100));
    use(r, 'land');
    expect(r.p.selectedPathIndex()).toBe(-1);
    // The drag was ended like a release: its edit is committed and later moves do nothing.
    expect(r.store.canUndo()).toBe(true);
    r.p.dragPath(pt(900, 900));
    expect(listed(r)).toEqual([{ kind: 'road', width: 6, points: [pt(150, 100), pt(350, 100)] }]);
    r.store.undo();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('keeps the path selection and the symbol selection independent', () => {
    const r = rig();
    seed(r, hline(100));
    r.store.project.symbols.push({ kind: 'castle', x: 800, y: 800, scale: 1 });
    use(r, 'select-symbol');
    r.store.selectSymbolAt(pt(800, 800));
    expect(r.store.selectedSymbolIndex()).toBe(0);
    r.p.selectPathAt(pt(200, 100));
    loose(r.store).selectPathKind('sea-route');
    r.p.setPathWidth(9);
    expect(r.p.deleteSelectedPath()).toBe(false);
    r.p.erasePathAt(pt(200, 100));
    expect(r.store.selectedSymbolIndex()).toBe(0);
    expect(r.p.selectedPathIndex()).toBe(-1);

    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    r.store.selectSymbolAt(pt(800, 800));
    expect(r.store.deleteSelectedSymbol()).toBe(false);
    r.store.eraseSymbolAt(pt(800, 800));
    r.store.placeSymbol(pt(10, 10));
    expect(r.p.selectedPathIndex()).toBe(0);
    expect(r.store.selectedSymbolIndex()).toBe(-1);
    expect(r.store.project.symbols.length).toBe(1);
  });

  it('emits only pathsChanged for path operations', () => {
    const r = rig();
    draw(r, pt(100, 100), pt(200, 100), pt(300, 100));
    draw(r, pt(100, 400), pt(300, 400));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(240, 130));
    r.p.endPathDrag();
    r.p.selectPathKind('road');
    r.p.setPathWidth(11);
    r.p.selectPathAt(pt(1500, 1500));
    r.p.selectPathAt(pt(200, 400));
    r.p.endPathDrag();
    expect(r.p.deleteSelectedPath()).toBe(true);
    use(r, 'erase-path');
    r.p.erasePathAt(pt(240, 130));
    use(r, 'draw-path');
    r.p.addPathPoint(pt(1000, 1000));
    r.p.cancelPath();
    expect(r.paths).toBeGreaterThan(8);
    expect(r.symbols).toBe(0);
    expect(r.regions).toBe(0);
  });

  it('never emits pathsChanged for strokes and symbol operations, including their undo and redo', () => {
    const r = rig();
    stroke(r, 400, 400);
    placeSymbol(r, 900, 900);
    r.store.project.symbols.push({ kind: 'tower', x: 1200, y: 1200, scale: 1 });
    use(r, 'select-symbol');
    r.store.selectSymbolAt(pt(1200, 1200));
    r.store.dragSymbol(pt(1300, 1300));
    r.store.endSymbolDrag();
    r.store.deleteSelectedSymbol();
    use(r, 'erase-symbol');
    r.store.eraseSymbolAt(pt(900, 900));
    r.store.undo();
    r.store.undo();
    r.store.undo();
    r.store.redo();
    r.store.redo();
    expect(r.symbols).toBeGreaterThan(0);
    expect(r.regions).toBeGreaterThan(0);
    expect(r.paths).toBe(0);
    expect(r.p.selectedPathIndex()).toBe(-1);
  });
});

describe('EditorStore paths: undo and redo', () => {
  it('finishes a valid draft first, so undo removes the just-finished path', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    r.store.undo();
    expect(r.store.project.paths).toEqual([]);
    expect(r.p.draftPath()).toBeNull();
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(true);
    r.store.redo();
    expect(listed(r)).toEqual([{ kind: 'river', width: 4, points: [pt(100, 100), pt(200, 100)] }]);
  });

  it('finishes a valid draft first on redo, which clears the redo stack so nothing is restored', () => {
    const r = rig();
    placeSymbol(r, 500, 500);
    r.store.undo();
    expect(r.store.canRedo()).toBe(true);
    draft(r, pt(100, 100), pt(200, 100));
    r.store.redo();
    expect(r.p.draftPath()).toBeNull();
    expect(r.store.project.paths.length).toBe(1);
    expect(r.store.project.symbols).toEqual([]);
    expect(r.store.canRedo()).toBe(false);
    expect(r.store.canUndo()).toBe(true);
  });

  it('discards a one-point draft on undo and then undoes the existing history', () => {
    const r = rig();
    placeSymbol(r, 500, 500);
    draft(r, pt(100, 100));
    r.store.undo();
    expect(r.p.draftPath()).toBeNull();
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.project.symbols).toEqual([]);
    expect(r.store.canRedo()).toBe(true);
    expect(r.store.canUndo()).toBe(false);
  });

  it('discards a one-point draft on redo and then redoes the existing history', () => {
    const r = rig();
    placeSymbol(r, 500, 500);
    r.store.undo();
    draft(r, pt(100, 100));
    r.store.redo();
    expect(r.p.draftPath()).toBeNull();
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.project.symbols.length).toBe(1);
    expect(r.store.canRedo()).toBe(false);
  });

  it('ends a path drag and clears the path selection, then applies one history step', () => {
    const r = rig();
    draw(r, pt(100, 100), pt(300, 100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(260, 100));
    r.store.undo();
    // The drag edit was committed and then undone; the path-add entry is still there.
    expect(listed(r)).toEqual([{ kind: 'river', width: 4, points: [pt(100, 100), pt(300, 100)] }]);
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(r.store.canUndo()).toBe(true);
    expect(r.store.canRedo()).toBe(true);
    r.p.dragPath(pt(900, 900));
    expect(listed(r)[0].points).toEqual([pt(100, 100), pt(300, 100)]);
  });

  it('clears the path selection on redo as well', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 100));
    r.p.endPathDrag();
    r.store.undo();
    r.p.selectPathAt(pt(200, 100));
    r.p.endPathDrag();
    expect(r.p.selectedPathIndex()).toBe(0);
    r.store.redo();
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(listed(r)[0].points).toEqual([pt(150, 100), pt(350, 100)]);
  });

  it('emits pathsChanged and neither symbolsChanged nor regionChanged for path entries', () => {
    const r = rig();
    draw(r, pt(100, 100), pt(300, 100));
    r.symbols = 0;
    r.regions = 0;
    r.paths = 0;
    r.store.undo();
    expect(r.paths).toBe(1);
    r.store.redo();
    expect(r.paths).toBe(2);
    expect(r.symbols).toBe(0);
    expect(r.regions).toBe(0);
    use(r, 'erase-path');
    r.p.erasePathAt(pt(200, 100));
    r.paths = 0;
    r.store.undo();
    r.store.redo();
    expect(r.paths).toBe(2);
    expect(r.symbols).toBe(0);
    expect(r.regions).toBe(0);
  });

  it('emits symbolsChanged and not pathsChanged for symbol entries, and regionChanged for strokes', () => {
    const r = rig();
    stroke(r, 400, 400);
    placeSymbol(r, 900, 900);
    r.symbols = 0;
    r.regions = 0;
    r.paths = 0;
    r.store.undo();
    expect(r.symbols).toBeGreaterThan(0);
    expect(r.regions).toBe(0);
    r.symbols = 0;
    r.store.undo();
    expect(r.regions).toBeGreaterThan(0);
    expect(r.symbols).toBe(0);
    r.store.redo();
    r.store.redo();
    expect(r.paths).toBe(0);
  });

  it('reads project.paths afresh after undo and redo of an edit', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 100));
    r.p.endPathDrag();
    const moved = r.store.project.paths[0];
    expect(moved.points).toEqual([pt(150, 100), pt(350, 100)]);
    r.store.undo();
    const restored = r.store.project.paths[0];
    expect(restored).not.toBe(moved);
    expect(restored.points).toEqual([pt(100, 100), pt(300, 100)]);
    expect(moved.points).toEqual([pt(150, 100), pt(350, 100)]);
    // A new selection and drag work on the restored object, not on the stale one.
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(200, 160));
    r.p.endPathDrag();
    expect(listed(r)[0].points).toEqual([pt(100, 160), pt(300, 160)]);
    expect(moved.points).toEqual([pt(150, 100), pt(350, 100)]);
    r.store.undo();
    expect(listed(r)[0].points).toEqual([pt(100, 100), pt(300, 100)]);
  });

  it('undoes interleaved strokes, symbol edits and path edits in reverse and redoes them forward', () => {
    const r = rig();
    const states: string[] = [snapshot(r.store.project)];
    stroke(r, 400, 400);
    states.push(snapshot(r.store.project));
    placeSymbol(r, 1000, 1000);
    states.push(snapshot(r.store.project));
    draw(r, pt(200, 300), pt(400, 300));
    states.push(snapshot(r.store.project));
    draw(r, pt(200, 600), pt(400, 600));
    states.push(snapshot(r.store.project));
    use(r, 'select-path');
    r.p.selectPathAt(pt(300, 300));
    r.p.dragPath(pt(340, 360));
    r.p.endPathDrag();
    states.push(snapshot(r.store.project));
    r.p.selectPathAt(pt(300, 600));
    r.p.endPathDrag();
    expect(r.p.deleteSelectedPath()).toBe(true);
    states.push(snapshot(r.store.project));
    expect(r.store.project.paths.length).toBe(1);

    // Each step is compared with its own recorded snapshot; no uniqueness is required.
    for (let i = states.length - 2; i >= 0; i--) {
      r.store.undo();
      expect(snapshot(r.store.project), `undo to state ${i}`).toBe(states[i]);
    }
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(true);
    for (let i = 1; i < states.length; i++) {
      r.store.redo();
      expect(snapshot(r.store.project), `redo to state ${i}`).toBe(states[i]);
    }
    expect(r.store.canRedo()).toBe(false);
  });
});

describe('EditorStore paths: project replacement and file output', () => {
  it('drops the draft, the drag and the selection silently on newProject', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    const replaced: unknown[] = [];
    r.store.projectReplaced.subscribe((p) => replaced.push(p));
    const before = r.paths;
    r.store.newProject();
    expect(r.p.draftPath()).toBeNull();
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(r.paths).toBe(before);
    expect(replaced.length).toBe(1);
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('drops a path drag and the path selection silently on loadProject, leaving the loaded path alone', () => {
    const r = rig();
    seed(r, hline(100));
    use(r, 'select-path');
    r.p.selectPathAt(pt(200, 100));
    r.p.dragPath(pt(250, 100));
    const loaded = createMapProject();
    loaded.paths.push(hline(100));
    const replaced: unknown[] = [];
    r.store.projectReplaced.subscribe((p) => replaced.push(p));
    r.paths = 0;
    r.store.loadProject(loaded);
    expect(r.p.selectedPathIndex()).toBe(-1);
    expect(r.paths).toBe(0);
    expect(replaced.length).toBe(1);
    r.p.dragPath(pt(900, 900));
    r.p.endPathDrag();
    expect(listed(r)).toEqual([hline(100)]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('drops an open draft on loadProject without a history entry', () => {
    const r = rig();
    draft(r, pt(100, 100), pt(200, 100));
    r.paths = 0;
    r.store.loadProject(createMapProject());
    expect(r.p.draftPath()).toBeNull();
    expect(r.paths).toBe(0);
    expect(r.store.project.paths).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.p.finishPath()).toBe(false);
  });

  it('keeps the open draft out of the saved project file', () => {
    const r = rig();
    draw(r, pt(100, 100), pt(200, 100));
    draft(r, pt(500, 500), pt(600, 500), pt(700, 520));
    const file = JSON.parse(serializeProject(r.store.project)) as { paths: unknown[] };
    expect(file.paths).toEqual([
      { kind: 'river', width: 4, points: [pt(100, 100), pt(200, 100)] },
    ]);
    expect(r.p.draftPath()?.length).toBe(3);
  });
});

describe('EditorStore paths: status text', () => {
  it('shows the Draw path kind label and width', () => {
    const r = rig();
    use(r, 'draw-path');
    expect(r.store.statusText()).toBe('Draw path: River · Width 4');
    r.p.selectPathKind('sea-route');
    r.p.setPathWidth(9);
    expect(r.store.statusText()).toBe('Draw path: Sea route · Width 9');
    r.p.selectPathKind('road');
    expect(r.store.statusText()).toBe('Draw path: Road · Width 9');
  });

  it('shows just the tool label for Select path and Erase path', () => {
    const r = rig();
    use(r, 'select-path');
    expect(r.store.statusText()).toBe('Select path');
    use(r, 'erase-path');
    expect(r.store.statusText()).toBe('Erase path');
  });

  it('keeps the brush, view and symbol status texts after path tools were used', () => {
    const r = rig();
    use(r, 'draw-path');
    use(r, 'land');
    expect(r.store.statusText()).toBe('Terrain brush: Land · Size 32');
    use(r, 'grass');
    expect(r.store.statusText()).toBe('Biome brush: Grass/Plains · Size 32');
    use(r, 'pan');
    expect(r.store.statusText()).toBe('Pan');
    use(r, 'place-symbol');
    expect(r.store.statusText()).toBe('Place symbol: Mountain · Scale 1');
    use(r, 'erase-path');
    expect(r.store.statusText()).toBe('Erase path');
  });
});
