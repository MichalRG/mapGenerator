import type { Subscription } from 'rxjs';
import { TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { MAP_LAYERS, type MapLayer } from '../map/layers';
import { createMapProject } from '../map/map-project';
import {
  EditorStore,
  type LabelCurveEditing,
  type LabelEditing,
  type LayerLocking,
  type PathEditing,
} from './editor-store';
import type { ToolId } from './tools';

/**
 * What a locked layer blocks in the store (P1 LAYERS L2, AC9 to AC11, AC15). Every test asserts the
 * lock first (the helper lock() checks isLayerLocked), then that the project arrays, the selection
 * indices and the change streams stay as they were, then that the same calls work again after the
 * unlock. The Properties-panel setters change only the next-item defaults while their layer is locked.
 * Undo and redo are used only where no draft, drag or stroke is open (owner rule 7): undoDepth() is
 * called last in a test.
 */

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });
const json = (value: unknown): string => JSON.stringify(value);

describe('EditorStore lock gates', () => {
  let store: EditorStore;
  let locks: LayerLocking;
  let paths: PathEditing;
  let labels: LabelEditing;
  let curve: LabelCurveEditing;
  const subscriptions: Subscription[] = [];
  let symbolEmits = 0;
  let pathEmits = 0;
  let labelEmits = 0;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 1024, height: 768 }));
    locks = store as unknown as LayerLocking;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
    curve = store as unknown as LabelCurveEditing;
    symbolEmits = 0;
    pathEmits = 0;
    labelEmits = 0;
    subscriptions.push(
      store.symbolsChanged.subscribe(() => symbolEmits++),
      paths.pathsChanged.subscribe(() => pathEmits++),
      labels.labelsChanged.subscribe(() => labelEmits++),
    );
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  function undoDepth(): number {
    let steps = 0;
    while (store.canUndo()) {
      store.undo();
      steps++;
    }
    for (let i = 0; i < steps; i++) store.redo();
    return steps;
  }

  function lock(id: MapLayer): void {
    expect(locks.setLayerLocked(id, true), `lock ${id}`).toBe(true);
    expect(locks.isLayerLocked(id), `${id} is locked`).toBe(true);
  }

  function unlock(id: MapLayer): void {
    expect(locks.setLayerLocked(id, false), `unlock ${id}`).toBe(true);
  }

  /** Selects a tool, then resets the emission counters, so only the calls that follow are counted. */
  function useTool(id: string): void {
    store.selectTool(tid(id));
    symbolEmits = 0;
    pathEmits = 0;
    labelEmits = 0;
  }

  function placeSymbolAt(x: number, y: number): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol(pt(x, y));
  }

  function drawPath(...points: Point[]): void {
    store.selectTool(tid('draw-path'));
    for (const p of points) paths.addPathPoint(p);
    paths.finishPath();
  }

  function placeLabelAt(x: number, y: number): void {
    store.selectTool(tid('add-label'));
    labels.placeLabel(pt(x, y));
  }

  describe('Symbols locked', () => {
    beforeEach(() => {
      placeSymbolAt(500, 500);
      placeSymbolAt(700, 300);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(500, 500));
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(0);
      lock('symbols');
    });

    it('places, selects, drags, erases and deletes nothing on a locked Symbols layer, adds no step and emits nothing', () => {
      const before = json(store.project.symbols);
      useTool('place-symbol');
      store.placeSymbol(pt(100, 100));
      expect(symbolEmits).toBe(0);
      useTool('select-symbol');
      store.selectSymbolAt(pt(500, 500));
      store.dragSymbol(pt(600, 600));
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.deleteSelectedSymbol()).toBe(false);
      expect(symbolEmits).toBe(0);
      useTool('erase-symbol');
      store.eraseSymbolAt(pt(500, 500));
      store.eraseSymbolAt(pt(700, 300));
      expect(json(store.project.symbols)).toBe(before);
      expect(symbolEmits).toBe(0);
      expect(undoDepth()).toBe(2);
    });

    it('changes only the next-placement defaults through the palette and the scale control', () => {
      const before = json(store.project.symbols);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolKind('castle');
      store.setSymbolScale(2);
      expect(store.activeSymbolKind()).toBe('castle');
      expect(store.symbolScale()).toBe(2);
      expect(json(store.project.symbols)).toBe(before);
    });

    it('works again after the unlock and uses the defaults chosen while locked', () => {
      store.selectSymbolKind('castle');
      store.setSymbolScale(2);
      unlock('symbols');
      store.selectTool(tid('place-symbol'));
      store.placeSymbol(pt(100, 100));
      expect(store.project.symbols.length).toBe(3);
      expect(store.project.symbols[2].kind).toBe('castle');
      expect(store.project.symbols[2].scale).toBe(2);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(500, 500));
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol(pt(540, 520));
      store.endSymbolDrag();
      expect(store.project.symbols[0].x).toBe(540);
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(store.project.symbols.length).toBe(2);
      store.selectTool(tid('erase-symbol'));
      store.eraseSymbolAt(pt(700, 300));
      expect(store.project.symbols.length).toBe(1);
    });
  });

  describe('Paths locked', () => {
    beforeEach(() => {
      drawPath(pt(100, 100), pt(400, 100));
      drawPath(pt(100, 300), pt(400, 300));
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
      lock('paths');
    });

    it('starts no draft, adds no path, and selects, drags, erases and deletes nothing', () => {
      const before = json(store.project.paths);
      useTool('draw-path');
      paths.addPathPoint(pt(100, 500));
      paths.addPathPoint(pt(300, 500));
      expect(paths.draftPath()).toBeNull();
      paths.finishPath();
      expect(() => paths.cancelPath()).not.toThrow();
      expect(pathEmits).toBe(0);
      useTool('select-path');
      paths.selectPathAt(pt(250, 100));
      paths.selectPathAt(pt(100, 100));
      paths.dragPath(pt(250, 200));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(-1);
      expect(paths.deleteSelectedPath()).toBe(false);
      expect(pathEmits).toBe(0);
      useTool('erase-path');
      paths.erasePathAt(pt(250, 100));
      paths.erasePathAt(pt(250, 300));
      expect(json(store.project.paths)).toBe(before);
      expect(pathEmits).toBe(0);
      expect(undoDepth()).toBe(2);
    });

    it('changes only the next-path defaults through the kind and width controls', () => {
      const before = json(store.project.paths);
      store.selectTool(tid('select-path'));
      paths.selectPathKind('road');
      paths.setPathWidth(10);
      expect(paths.activePathKind()).toBe('road');
      expect(paths.pathWidth()).toBe(10);
      expect(json(store.project.paths)).toBe(before);
    });

    it('works again after the unlock: draws, selects, restyles, drags, erases and deletes', () => {
      unlock('paths');
      store.selectTool(tid('draw-path'));
      paths.addPathPoint(pt(100, 500));
      paths.addPathPoint(pt(300, 500));
      expect(paths.draftPath()?.length).toBe(2);
      paths.finishPath();
      expect(store.project.paths.length).toBe(3);
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      expect(paths.selectedPathIndex()).toBe(0);
      paths.selectPathKind('road');
      expect(store.project.paths[0].kind).toBe('road');
      // Restyling ended the press-time drag, so the path is pressed again before it is dragged.
      paths.selectPathAt(pt(250, 100));
      paths.dragPath(pt(250, 150));
      paths.endPathDrag();
      expect(store.project.paths[0].points[0].y).toBe(150);
      expect(paths.deleteSelectedPath()).toBe(true);
      expect(store.project.paths.length).toBe(2);
      store.selectTool(tid('erase-path'));
      paths.erasePathAt(pt(250, 300));
      expect(store.project.paths.length).toBe(1);
    });
  });

  describe('Labels locked', () => {
    beforeEach(() => {
      placeLabelAt(500, 500);
      placeLabelAt(200, 200);
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(0);
      lock('labels');
    });

    it('places, selects, drags, erases and deletes nothing on a locked Labels layer, adds no step and emits nothing', () => {
      const before = json(store.project.labels);
      useTool('add-label');
      labels.placeLabel(pt(700, 300));
      expect(labels.labelMessage()).toBe('');
      expect(labelEmits).toBe(0);
      useTool('select-label');
      labels.selectLabelAt(pt(500, 500));
      labels.dragLabel(pt(600, 600));
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(-1);
      expect(labels.deleteSelectedLabel()).toBe(false);
      expect(labelEmits).toBe(0);
      useTool('erase-label');
      labels.eraseLabelAt(pt(500, 500));
      labels.eraseLabelAt(pt(200, 200));
      expect(json(store.project.labels)).toBe(before);
      expect(labelEmits).toBe(0);
      expect(undoDepth()).toBe(2);
    });

    it('sets no message when an unusable text would have blocked a placement', () => {
      store.selectTool(tid('add-label'));
      labels.setLabelText('');
      expect(labels.labelText()).toBe('');
      labels.placeLabel(pt(700, 300));
      expect(labels.labelMessage()).toBe('');
      expect(store.project.labels.length).toBe(2);
    });

    it('changes only the next-label defaults through every Properties setter', () => {
      const before = json(store.project.labels);
      store.selectTool(tid('select-label'));
      labels.setLabelText('Harbour');
      labels.setLabelSize(40);
      labels.setLabelFont('sans');
      labels.setLabelBold(true);
      labels.setLabelItalic(true);
      labels.setLabelColor('red');
      labels.setLabelHalo(false);
      labels.setLabelLetterSpacing(3);
      curve.setLabelCurve(45);
      expect(labels.labelText()).toBe('Harbour');
      expect(labels.labelSize()).toBe(40);
      expect(labels.labelFont()).toBe('sans');
      expect(labels.labelBold()).toBe(true);
      expect(labels.labelItalic()).toBe(true);
      expect(labels.labelColor()).toBe('red');
      expect(labels.labelHalo()).toBe(false);
      expect(labels.labelLetterSpacing()).toBe(3);
      expect(curve.labelCurve()).toBe(45);
      expect(json(store.project.labels)).toBe(before);
      expect(undoDepth()).toBe(2);
    });

    it('works again after the unlock and places with the defaults chosen while locked', () => {
      store.selectTool(tid('select-label'));
      labels.setLabelText('Harbour');
      labels.setLabelSize(40);
      unlock('labels');
      store.selectTool(tid('add-label'));
      labels.placeLabel(pt(700, 300));
      expect(store.project.labels.length).toBe(3);
      expect(store.project.labels[2].text).toBe('Harbour');
      expect(store.project.labels[2].size).toBe(40);
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      expect(labels.selectedLabelIndex()).toBe(0);
      labels.setLabelSize(50);
      expect(store.project.labels[0].size).toBe(50);
      // The edit ended the press-time drag, so the label is pressed again before it is dragged.
      labels.selectLabelAt(pt(500, 500));
      labels.dragLabel(pt(540, 520));
      labels.endLabelDrag();
      expect(store.project.labels[0].x).toBe(540);
      expect(labels.deleteSelectedLabel()).toBe(true);
      expect(store.project.labels.length).toBe(2);
      store.selectTool(tid('erase-label'));
      labels.eraseLabelAt(pt(200, 200));
      expect(store.project.labels.length).toBe(1);
    });
  });

  describe('undo and redo ignore every lock', () => {
    const landCount = (): number => store.project.terrain.reduce((n: number, t: number) => n + (t === TerrainCode.Land ? 1 : 0), 0);

    const combos: Array<[string, MapLayer[]]> = [
      ...MAP_LAYERS.map((id: MapLayer): [string, MapLayer[]] => [id, [id]]),
      ['all layers', [...MAP_LAYERS]],
    ];

    for (const [name, locked] of combos) {
      it(`applies and reverts steps on every layer while ${name} locked, and keeps the locks`, () => {
        store.selectTool(tid('land'));
        store.beginStroke(pt(300, 300));
        store.endStroke();
        placeSymbolAt(500, 500);
        drawPath(pt(100, 100), pt(400, 100));
        placeLabelAt(500, 500);
        const land = landCount();
        const terrain = store.project.terrain.slice();
        const content = json([store.project.symbols, store.project.paths, store.project.labels]);
        expect(land).toBeGreaterThan(0);
        for (const id of locked) lock(id);

        for (let i = 0; i < 4; i++) store.undo();
        expect(store.canUndo()).toBe(false);
        expect(landCount()).toBe(0);
        expect(store.project.symbols.length).toBe(0);
        expect(store.project.paths.length).toBe(0);
        expect(store.project.labels.length).toBe(0);
        for (let i = 0; i < 4; i++) store.redo();
        expect(store.canRedo()).toBe(false);
        expect(landCount()).toBe(land);
        expect(store.project.terrain.every((t: number, i: number) => t === terrain[i])).toBe(true);
        expect(json([store.project.symbols, store.project.paths, store.project.labels])).toBe(content);
        expect([...locks.lockedLayers()]).toEqual([...locked]);
      });
    }
  });
});
