import { TestBed } from '@angular/core/testing';
import type { InjectionToken } from '@angular/core';
import { mapToScreen, type Point } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { MAX_PATHS, MAX_PATH_POINTS, PATH_KINDS, PATH_MIN_POINT_SPACING_PX, type PlacedPath } from '../map/paths';
import { parseProjectFile, serializeProject } from '../map/project-file';
import * as editorModule from './editor-store';
import { EditorStore } from './editor-store';
import * as seedModule from './seed-source';

interface FreehandEditor {
  freehandEnabled(): boolean;
  setFreehandEnabled(enabled: boolean): void;
  pathWobble(): 'off' | 'low' | 'high';
  setPathWobble(input: unknown): void;
  freehandPathActive(): boolean;
  freehandPathPreview(): PlacedPath | null;
  beginFreehandPath(mapPoint: Point, screenPoint: Point): boolean;
  extendFreehandPath(mapPoint: Point, screenPoint: Point): void;
  finishFreehandPath(mapPoint: Point, screenPoint: Point): boolean;
  cancelFreehandPath(): boolean;
}
const start = { x: 100, y: 100 }, end = { x: 380, y: 100 };
function api(store: EditorStore): FreehandEditor {
  const result = store as unknown as FreehandEditor;
  expect(typeof result.setFreehandEnabled, 'W1 exposes an editor-only freehand mode').toBe('function');
  return result;
}
function editor(inject = false): EditorStore {
  const store = inject ? TestBed.runInInjectionContext(() => new EditorStore()) : new EditorStore();
  store.loadProject(createMapProject({ width: 512, height: 512 }));
  store.selectTool('draw-path');
  return store;
}
function enable(store: EditorStore): FreehandEditor {
  const result = api(store);
  result.setFreehandEnabled(true);
  return result;
}
function draw(store: EditorStore, from = start, to = end): void {
  const result = enable(store);
  expect(result.beginFreehandPath(from, mapToScreen(store.view(), from))).toBe(true);
  result.finishFreehandPath(to, mapToScreen(store.view(), to));
}
function snapshot(store: EditorStore): unknown[] {
  return [store.documentRevision(), store.documentDirty(), store.canUndo(), store.canRedo()];
}
function seedProvider(): void {
  const exports = { ...seedModule, ...editorModule } as Record<string, unknown>;
  const token = exports['FREEHAND_PATH_SEED_SOURCE'];
  expect(token, 'W1 has an independently injectable freehand seed source').toBeDefined();
  TestBed.configureTestingModule({
    providers: [{ provide: token as InjectionToken<() => number>, useValue: () => 918273 }],
  });
}

describe('W1 freehand editor transactions', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('W1 editor preferences survive tools New Generate and Open without preference history', async () => {
    const store = editor(), prefs = api(store);
    expect(prefs.freehandEnabled()).toBe(false);
    expect(prefs.pathWobble()).toBe('off');
    const unchanged = snapshot(store);
    prefs.setFreehandEnabled(true);
    prefs.setPathWobble('high');
    store.selectTool('pan');
    store.selectTool('draw-path');
    expect(snapshot(store)).toEqual(unchanged);
    store.newProject({ width: 128, height: 128 });
    expect(prefs.freehandEnabled()).toBe(true);
    expect(prefs.pathWobble()).toBe('high');
    const fresh = createMapProject({ width: 128, height: 128 });
    fresh.terrain.fill(2);
    store.setGenerationClient({
      generate: async () => ({
        columns: fresh.columns, rows: fresh.rows,
        terrain: fresh.terrain, biome: fresh.biome, symbols: [],
      }),
      dispose: () => {},
    });
    expect(await store.generateMap({ seed: 1, decorate: false })).toBe('applied');
    expect(prefs.freehandEnabled()).toBe(true);
    expect(prefs.pathWobble()).toBe('high');
    const generated = snapshot(store);
    expect(store.canUndo()).toBe(true);
    prefs.setPathWobble('low');
    prefs.setPathWobble('high');
    expect(snapshot(store)).toEqual(generated);
    store.undo();
    const undone = snapshot(store);
    expect(store.canRedo()).toBe(true);
    prefs.setFreehandEnabled(false);
    prefs.setFreehandEnabled(true);
    expect(snapshot(store)).toEqual(undone);
    const parsed = parseProjectFile(serializeProject(createMapProject({ width: 256, height: 256 })));
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    expect(prefs.freehandEnabled()).toBe(true);
    expect(prefs.pathWobble()).toBe('high');
    const loaded = snapshot(store);
    prefs.setPathWobble('low');
    prefs.setFreehandEnabled(false);
    expect(snapshot(store)).toEqual(loaded);
  });

  it('W1 press captures kind width and wobble while release supplies the endpoint', () => {
    seedProvider();
    for (const kind of PATH_KINDS) {
      const control = editor(true), changed = editor(true);
      for (const store of [control, changed]) {
        const prefs = enable(store);
        store.selectPathKind(kind);
        store.setPathWidth(7);
        prefs.setPathWobble('low');
        expect(prefs.beginFreehandPath(start, start)).toBe(true);
        prefs.extendFreehandPath({ x: 200, y: 160 }, { x: 200, y: 160 });
      }
      changed.selectPathKind(kind === 'road' ? 'river' : 'road');
      changed.setPathWidth(15);
      api(changed).setPathWobble('high');
      for (const store of [control, changed]) api(store).finishFreehandPath(end, end);
      expect(changed.project.paths).toEqual(control.project.paths);
      expect(changed.project.paths.length).toBe(1);
      const path = changed.project.paths[0];
      expect(path).toMatchObject({ kind, width: 7, geometry: 'linear' });
      expect(path.points[0]).toEqual(start);
      expect(path.points.at(-1)).toEqual(end);
      expect(path.points.length).toBeGreaterThanOrEqual(2);
      expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
      expect(api(changed).freehandPathPreview()).toBeNull();
    }
  });

  it('W1 tiny strokes use maximum screen excursion and never change document history', () => {
    for (const scale of [0.25, 1, 4]) {
      for (const displacement of [0, PATH_MIN_POINT_SPACING_PX, PATH_MIN_POINT_SPACING_PX + 0.1]) {
        const store = editor(), prefs = enable(store);
        store.zoomAt({ x: 0, y: 0 }, scale / store.view().scale);
        store.selectPathKind('road');
        const before = snapshot(store);
        const from = mapToScreen(store.view(), start);
        const to = { x: start.x + displacement / store.view().scale, y: start.y };
        expect(prefs.beginFreehandPath(start, from)).toBe(true);
        prefs.finishFreehandPath(to, { x: from.x + displacement, y: from.y });
        if (displacement <= PATH_MIN_POINT_SPACING_PX) {
          expect(store.project.paths).toEqual([]);
          expect(snapshot(store)).toEqual(before);
        } else expect(store.project.paths.length).toBe(1);
      }
      const store = editor(), prefs = enable(store);
      store.zoomAt({ x: 0, y: 0 }, scale / store.view().scale);
      const from = mapToScreen(store.view(), start);
      prefs.beginFreehandPath(start, from);
      const excursion = { x: 150, y: 100 };
      prefs.extendFreehandPath(excursion, mapToScreen(store.view(), excursion));
      prefs.finishFreehandPath(start, from);
      expect(store.project.paths.length, 'returning to press does not erase a valid excursion').toBe(1);
    }
  });

  it('W1 rejects outside presses and clamps finite samples and wobble to inclusive map bounds', () => {
    const store = editor(), prefs = enable(store);
    for (const point of [{ x: -1, y: 10 }, { x: 513, y: 10 }, { x: NaN, y: 10 }])
      expect(prefs.beginFreehandPath(point, start)).toBe(false);
    expect(store.canUndo()).toBe(false);
    prefs.setPathWobble('high');
    expect(prefs.beginFreehandPath({ x: 0, y: 0 }, start)).toBe(true);
    prefs.extendFreehandPath({ x: NaN, y: Infinity }, { x: 150, y: 150 });
    prefs.extendFreehandPath({ x: 600, y: -10 }, { x: 200, y: 100 });
    prefs.finishFreehandPath({ x: 600, y: 600 }, { x: 300, y: 300 });
    expect(store.project.paths.length).toBe(1);
    const points = store.project.paths[0].points;
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points.at(-1)).toEqual({ x: 512, y: 512 });
    for (const p of points) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(store.project.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(store.project.height);
    }
    const collapsed = editor(), empty = enable(collapsed);
    const before = snapshot(collapsed);
    empty.beginFreehandPath({ x: 0, y: 0 }, start);
    empty.finishFreehandPath({ x: -100, y: -100 }, end);
    expect(collapsed.project.paths).toEqual([]);
    expect(snapshot(collapsed)).toEqual(before);
  });

  it('W1 store interruptions discard transient strokes and late events cannot commit', () => {
    const transitions: [string, (store: EditorStore) => void][] = [
      ['cancel', (s) => { api(s).cancelFreehandPath(); }],
      ['tool', (s) => s.selectTool('pan')],
      ['mode', (s) => api(s).setFreehandEnabled(false)],
      ['lock', (s) => { s.setLayerLocked('paths', true); }],
      ['undo', (s) => s.undo()],
      ['redo', (s) => s.redo()],
      ['New modal', (s) => s.openNewDialog()],
      ['Generate modal', (s) => s.openGenerateDialog()],
      ['Export modal', (s) => s.openExportDialog()],
      ['Details modal', (s) => s.openMapDetails()],
      ['Detail modal', (s) => s.openDetailDialog()],
      ['replacement', (s) => s.loadProject(createMapProject({ width: 512, height: 512 }))],
    ];
    for (const [name, transition] of transitions) {
      const store = editor(), prefs = enable(store);
      prefs.beginFreehandPath(start, start);
      prefs.extendFreehandPath(end, end);
      expect(prefs.freehandPathActive(), name).toBe(true);
      transition(store);
      expect(prefs.freehandPathActive(), name).toBe(false);
      expect(prefs.freehandPathPreview(), name).toBeNull();
      const after = snapshot(store);
      prefs.extendFreehandPath({ x: 400, y: 200 }, { x: 400, y: 200 });
      prefs.finishFreehandPath(end, end);
      expect(store.project.paths, name).toEqual([]);
      expect(snapshot(store), name).toEqual(after);
      expect(store.canUndo(), name).toBe(false);
    }
  });

  it('W1 locked and full projects reject strokes while the last capacity slot is usable', () => {
    for (const count of [0, MAX_PATHS - 1, MAX_PATHS]) {
      const store = editor(), prefs = enable(store);
      store.project.paths.push(...Array.from({ length: count }, (): PlacedPath => ({
        kind: 'road', width: 4, points: [{ ...start }, { ...end }],
      })));
      if (count === 0) store.setLayerLocked('paths', true);
      const before = snapshot(store);
      const accepted = prefs.beginFreehandPath(start, start);
      expect(accepted).toBe(count === MAX_PATHS - 1);
      prefs.finishFreehandPath(end, end);
      expect(store.project.paths.length).toBe(count === MAX_PATHS - 1 ? MAX_PATHS : count);
      if (!accepted) expect(snapshot(store)).toEqual(before);
      else {
        const full = snapshot(store);
        expect(prefs.beginFreehandPath(start, start)).toBe(false);
        prefs.finishFreehandPath(end, end);
        expect(snapshot(store)).toEqual(full);
      }
    }
  });

  it('W1 one undo removes only the stroke and redo restores materialized wobble exactly', () => {
    const store = editor();
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    store.selectTool('draw-path');
    const prefs = enable(store);
    prefs.setPathWobble('high');
    draw(store);
    const committed = structuredClone(store.project.paths);
    expect(committed.length).toBe(1);
    store.undo();
    expect(store.project.paths).toEqual([]);
    expect(store.project.symbols.length).toBe(1);
    expect(store.canUndo()).toBe(true);
    prefs.setPathWobble('off');
    store.redo();
    expect(store.project.paths).toEqual(committed);
    expect(store.canRedo()).toBe(false);
    store.undo();
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('W1 committed paths keep ordinary selection handle editing and erasing without rerolling', () => {
    const store = editor(), prefs = enable(store);
    store.selectPathKind('road');
    prefs.setPathWobble('high');
    draw(store);
    const before = structuredClone(store.project.paths[0]);
    expect(before.points.length).toBeGreaterThan(2);
    store.selectTool('select-path');
    store.selectPathAt(before.points[0]);
    store.endPathDrag();
    expect(store.selectedPathIndex()).toBe(0);
    store.selectPathAt(before.points[1]);
    const moved = { x: before.points[1].x, y: before.points[1].y + 20 };
    store.dragPath(moved);
    store.endPathDrag();
    expect(store.project.paths[0].points[1]).toEqual(moved);
    expect(store.project.paths[0].points.filter((_, i) => i !== 1))
      .toEqual(before.points.filter((_, i) => i !== 1));
    expect(store.project.paths[0].geometry).toBe('linear');
    store.selectTool('erase-path');
    store.erasePathAt(before.points[0]);
    expect(store.project.paths).toEqual([]);
  });
});
