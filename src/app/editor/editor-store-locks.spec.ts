import type { Subscription } from 'rxjs';
import { TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { MAP_LAYERS, MAP_LAYER_CATALOG, projectHiddenLayers, projectLockedLayers, setProjectLayerLocked, type MapLayer } from '../map/layers';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import {
  EditorStore,
  type LabelEditing,
  type LayerLocking,
  type LayerVisibility,
  type MapDecorationsChoice,
  type PathEditing,
  type ThemeChoice,
} from './editor-store';
import { ALL_TOOLS, type ToolId } from './tools';

/**
 * The store contract of layer locks (P1 LAYERS L2, AC4 to AC8, AC20, AC22, AC26): the LayerLocking
 * interface (lockedLayers, isLayerLocked, setLayerLocked, locksChanged), that a toggle is not an undo
 * step and touches no other state, what locking ends (drags, path drafts, terrain strokes), the
 * status-line note, independence from hiding, and New and Open. New members are reached through
 * `store as unknown as LayerLocking`. Undo and redo are used only where no draft, drag or stroke is
 * open (owner rule 7): undoDepth() is called last in a test, with an empty redo stack.
 */

/** The shape of a layer catalog entry that this spec reads. */
interface CatalogShape {
  id: string;
  label: string;
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });
const nameOf = (layer: MapLayer): string => MAP_LAYER_CATALOG.find((e: CatalogShape) => e.id === layer)?.label as string;

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

describe('EditorStore layer locks', () => {
  let store: EditorStore;
  let locks: LayerLocking;
  let vis: LayerVisibility;
  let paths: PathEditing;
  let labels: LabelEditing;
  let emissions: number;
  let subscriptions: Subscription[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 1024, height: 768 }));
    locks = store as unknown as LayerLocking;
    vis = store as unknown as LayerVisibility;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
    emissions = 0;
    subscriptions = [locks.locksChanged.subscribe(() => emissions++)];
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  /** How many undo steps exist. Call last: it undoes and redoes, which clears selections and ends drags. */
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

  function placeSymbolAt(x: number, y: number): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol(pt(x, y));
  }

  function placeLabelAt(x: number, y: number): void {
    store.selectTool(tid('add-label'));
    labels.placeLabel(pt(x, y));
  }

  describe('the setter', () => {
    it('starts with every layer unlocked and no lockedLayers in the settings', () => {
      expect([...locks.lockedLayers()]).toEqual([]);
      for (const id of MAP_LAYERS) expect(locks.isLayerLocked(id), id).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emissions).toBe(0);
    });

    it('locks a layer: updates the project and the signal, emits once and returns true', () => {
      const seen: Array<{ signal: MapLayer[]; stored: MapLayer[]; query: boolean }> = [];
      subscriptions.push(
        locks.locksChanged.subscribe(() => {
          seen.push({
            signal: [...locks.lockedLayers()],
            stored: projectLockedLayers(store.project),
            query: locks.isLayerLocked('symbols'),
          });
        }),
      );
      expect(locks.setLayerLocked('symbols', true)).toBe(true);
      expect(emissions).toBe(1);
      expect([...locks.lockedLayers()]).toEqual(['symbols']);
      expect(projectLockedLayers(store.project)).toEqual(['symbols']);
      // The state already reflects the change when the stream emits.
      expect(seen).toEqual([{ signal: ['symbols'], stored: ['symbols'], query: true }]);
    });

    it('unlocks a layer and removes the key again', () => {
      lock('paths');
      expect(locks.setLayerLocked('paths', false)).toBe(true);
      expect(emissions).toBe(2);
      expect([...locks.lockedLayers()]).toEqual([]);
      expect(locks.isLayerLocked('paths')).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('locks each of the five layers on its own and several at once, listed in the canonical order', () => {
      for (const id of MAP_LAYERS) {
        lock(id);
        for (const other of MAP_LAYERS) expect(locks.isLayerLocked(other), `${id} locked, ${other}`).toBe(other === id);
        unlock(id);
      }
      lock('water');
      lock('labels');
      lock('land');
      expect([...locks.lockedLayers()]).toEqual(['labels', 'land', 'water']);
      unlock('land');
      expect([...locks.lockedLayers()]).toEqual(['labels', 'water']);
    });

    it('returns false without change or emission when the layer already has the requested state', () => {
      lock('land');
      emissions = 0;
      expect(locks.setLayerLocked('land', true)).toBe(false);
      expect(locks.setLayerLocked('water', false)).toBe(false);
      expect(emissions).toBe(0);
      expect([...locks.lockedLayers()]).toEqual(['land']);
    });

    it('rejects an unknown layer or a non-boolean value without change, emission or throw', () => {
      lock('symbols');
      emissions = 0;
      const layers: unknown[] = ['__proto__', 'toString', 'constructor', '', 'Symbols', 'moon', 7, null, undefined, {}, ['symbols'], true];
      for (const layer of layers) {
        expect(() => locks.setLayerLocked(layer, true), String(layer)).not.toThrow();
        expect(locks.setLayerLocked(layer, true), String(layer)).toBe(false);
        expect(locks.isLayerLocked(layer), String(layer)).toBe(false);
      }
      const values: unknown[] = ['true', 'false', 1, 0, null, undefined, {}, []];
      for (const value of values) {
        expect(locks.setLayerLocked('paths', value), String(value)).toBe(false);
      }
      expect(emissions).toBe(0);
      expect([...locks.lockedLayers()]).toEqual(['symbols']);
      expect(projectLockedLayers(store.project)).toEqual(['symbols']);
    });
  });

  describe('no undo step and no other state', () => {
    function snapshot(): Record<string, unknown> {
      const theme = store as unknown as ThemeChoice;
      const decorations = store as unknown as MapDecorationsChoice;
      return {
        canUndo: store.canUndo(),
        canRedo: store.canRedo(),
        theme: theme.theme(),
        frame: decorations.borderFrame(),
        compass: decorations.compassRose(),
        hidden: [...vis.hiddenLayers()],
        view: store.view(),
        tool: store.activeToolId(),
        scale: store.symbolScale(),
        brush: store.brushRadius(),
        kind: store.activeSymbolKind(),
        labelText: labels.labelText(),
        labelSize: labels.labelSize(),
        pathKind: paths.activePathKind(),
        pathWidth: paths.pathWidth(),
        symbols: JSON.stringify(store.project.symbols),
        labelsJson: JSON.stringify(store.project.labels),
        status: store.statusText().split(' · ')[0],
      };
    }

    it('adds no undo step and changes nothing else, and keeps an existing redo step', () => {
      placeSymbolAt(100, 100);
      placeSymbolAt(300, 300);
      store.undo();
      (store as unknown as ThemeChoice).setTheme('parchment');
      (store as unknown as MapDecorationsChoice).setBorderFrame(true);
      vis.setLayerVisible('paths', false);
      store.setBrushRadius(48);
      store.selectTool(tid('select-symbol'));
      store.panBy(10, 5);
      store.zoomIn();
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(true);
      const before = snapshot();
      for (const id of MAP_LAYERS) {
        lock(id);
        expect(snapshot(), `after locking ${id}`).toEqual(before);
      }
      for (const id of MAP_LAYERS) {
        unlock(id);
        expect(snapshot(), `after unlocking ${id}`).toEqual(before);
      }
      // The redo step survived every toggle.
      store.redo();
      expect(store.project.symbols.length).toBe(2);
    });

    it('never records the toggle itself: the history stays empty on a fresh project', () => {
      for (const id of MAP_LAYERS) lock(id);
      for (const id of MAP_LAYERS) unlock(id);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });
  });

  describe('locking Symbols', () => {
    function selectAndDrag(to: Point): void {
      placeSymbolAt(500, 500);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(500, 500));
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol(to);
    }

    it('ends an open drag like a release with one move step, and clears the selection', () => {
      selectAndDrag(pt(600, 550));
      lock('symbols');
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.project.symbols[0].x).toBe(600);
      expect(store.project.symbols[0].y).toBe(550);
      // The drag is over: later drag calls move nothing.
      store.dragSymbol(pt(900, 700));
      expect(store.project.symbols[0].x).toBe(600);
      expect(store.project.symbols[0].y).toBe(550);
      expect(undoDepth()).toBe(2);
    });

    it('adds no step when the symbol never moved', () => {
      selectAndDrag(pt(500, 500));
      lock('symbols');
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(undoDepth()).toBe(1);
    });
  });

  describe('locking Labels', () => {
    function selectAndDrag(to: Point): void {
      placeLabelAt(500, 500);
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      expect(labels.selectedLabelIndex()).toBe(0);
      labels.dragLabel(to);
    }

    it('ends an open drag like a release with one edit step, and clears the selection', () => {
      selectAndDrag(pt(620, 540));
      lock('labels');
      expect(labels.selectedLabelIndex()).toBe(-1);
      expect(store.project.labels[0].x).toBe(620);
      expect(store.project.labels[0].y).toBe(540);
      labels.dragLabel(pt(900, 700));
      expect(store.project.labels[0].x).toBe(620);
      expect(undoDepth()).toBe(2);
    });

    it('adds no step when the label never moved', () => {
      selectAndDrag(pt(500, 500));
      lock('labels');
      expect(labels.selectedLabelIndex()).toBe(-1);
      expect(undoDepth()).toBe(1);
    });
  });

  describe('locking Paths', () => {
    function drawDraft(...points: Point[]): void {
      store.selectTool(tid('draw-path'));
      for (const p of points) paths.addPathPoint(p);
    }

    it('finishes an open draft of at least two points as one path step', () => {
      drawDraft(pt(100, 100), pt(400, 100), pt(400, 300));
      expect(paths.draftPath()?.length).toBe(3);
      lock('paths');
      expect(paths.draftPath()).toBeNull();
      expect(store.project.paths.length).toBe(1);
      expect(store.project.paths[0].points.length).toBe(3);
      expect(undoDepth()).toBe(1);
    });

    it('drops a draft of one point without a step', () => {
      drawDraft(pt(100, 100));
      expect(paths.draftPath()?.length).toBe(1);
      lock('paths');
      expect(paths.draftPath()).toBeNull();
      expect(store.project.paths.length).toBe(0);
      expect(undoDepth()).toBe(0);
    });

    it('ends an open path drag like a release with one edit step, and clears the selection', () => {
      drawDraft(pt(100, 100), pt(400, 100));
      paths.finishPath();
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      expect(paths.selectedPathIndex()).toBe(0);
      paths.dragPath(pt(250, 200));
      lock('paths');
      expect(paths.selectedPathIndex()).toBe(-1);
      const moved = JSON.stringify(store.project.paths[0].points);
      expect(store.project.paths[0].points[0].y).toBe(200);
      paths.dragPath(pt(250, 400));
      expect(JSON.stringify(store.project.paths[0].points)).toBe(moved);
      expect(undoDepth()).toBe(2);
    });
  });

  describe('locking one kind leaves the interactions of the other kinds alone', () => {
    it('keeps a symbol drag and selection while Labels, Paths, Land and Water are locked', () => {
      placeSymbolAt(500, 500);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(500, 500));
      for (const id of ['labels', 'paths', 'land', 'water'] as MapLayer[]) lock(id);
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol(pt(560, 540));
      expect(store.project.symbols[0].x).toBe(560);
      expect(store.project.symbols[0].y).toBe(540);
    });

    it('keeps an open path draft while Symbols, Labels, Land and Water are locked', () => {
      store.selectTool(tid('draw-path'));
      paths.addPathPoint(pt(100, 100));
      paths.addPathPoint(pt(400, 100));
      for (const id of ['symbols', 'labels', 'land', 'water'] as MapLayer[]) lock(id);
      expect(paths.draftPath()?.length).toBe(2);
      expect(store.project.paths.length).toBe(0);
    });

    it('keeps a label drag and selection while Symbols and Paths are locked', () => {
      placeLabelAt(500, 500);
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      labels.dragLabel(pt(540, 520));
      lock('symbols');
      lock('paths');
      expect(labels.selectedLabelIndex()).toBe(0);
      labels.dragLabel(pt(560, 530));
      expect(store.project.labels[0].x).toBe(560);
    });
  });

  describe('unlocking ends nothing', () => {
    it('keeps an open symbol drag, a path draft and a selection while other layers are unlocked', () => {
      lock('land');
      placeSymbolAt(500, 500);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(500, 500));
      store.dragSymbol(pt(540, 520));
      unlock('land');
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol(pt(580, 560));
      expect(store.project.symbols[0].x).toBe(580);

      lock('water');
      store.selectTool(tid('draw-path'));
      paths.addPathPoint(pt(100, 100));
      paths.addPathPoint(pt(400, 100));
      unlock('water');
      expect(paths.draftPath()?.length).toBe(2);
    });
  });

  describe('locking Land or Water ends an open terrain stroke', () => {
    const landCells = (): number => store.project.terrain.reduce((n: number, t: number) => n + (t === TerrainCode.Land ? 1 : 0), 0);

    for (const layer of ['land', 'water'] as MapLayer[]) {
      it(`forms one step from the cells painted so far when ${layer} is locked, and ignores later extensions`, () => {
        store.selectTool(tid('land'));
        store.beginStroke(pt(100, 100));
        const painted = landCells();
        expect(painted).toBeGreaterThan(0);
        lock(layer);
        unlock(layer);
        const afterTerrain = store.project.terrain.slice();
        store.extendStroke(pt(500, 100));
        store.extendStroke(pt(500, 400));
        expect(bytesEqual(store.project.terrain, afterTerrain)).toBe(true);
        store.endStroke();
        expect(landCells()).toBe(painted);
        // One step: undo restores the all-Sea map.
        expect(store.canUndo()).toBe(true);
        store.undo();
        expect(landCells()).toBe(0);
        expect(store.canUndo()).toBe(false);
      });
    }

    it('adds no step when the stroke had changed nothing', () => {
      store.selectTool(tid('sea'));
      store.beginStroke(pt(100, 100));
      lock('water');
      unlock('water');
      store.extendStroke(pt(300, 100));
      store.endStroke();
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('the status line', () => {
    const NOTE = (layer: MapLayer): string => ` · ${nameOf(layer)} layer locked`;

    /** The note of each tool when every layer is locked, as the owner described them. */
    const expected = (toolId: string): MapLayer[] => {
      if (toolId === 'pan' || toolId === 'measure') return [];
      if (toolId === 'land' || toolId === 'water' || toolId === 'sea') return ['land', 'water'];
      if (['grass', 'sand', 'rocks', 'forest', 'snow', 'swamp', 'hills', 'wilds'].includes(toolId)) return ['land'];
      if (toolId.endsWith('symbol')) return ['symbols'];
      if (toolId.endsWith('path')) return ['paths'];
      if (toolId === 'draw-region' || toolId === 'select-region') return ['regions' as unknown as MapLayer];
      if (toolId === 'resource') return ['resources'];
      if (toolId === 'crest') return ['crests'];
      return ['labels'];
    };

    it('is exactly the unlocked text while nothing is locked, and adds one note per locked layer of the tool', () => {
      for (const tool of ALL_TOOLS) {
        store.selectTool(tool.id);
        const plain = store.statusText();
        expect(plain, tool.id).not.toContain('locked');
        for (const id of MAP_LAYERS) lock(id);
        const suffix = expected(tool.id).map(NOTE).join('');
        if (tool.id === 'pan' || tool.id === 'measure') expect(suffix).toBe('');
        else expect(suffix, tool.id).not.toBe('');
        expect(store.statusText(), tool.id).toBe(plain + suffix);
        for (const id of MAP_LAYERS) unlock(id);
        expect(store.statusText(), `${tool.id} unlocked again`).toBe(plain);
      }
    });

    it('names a terrain tool Land first and Water second, each only while it is locked', () => {
      store.selectTool(tid('water'));
      const plain = store.statusText();
      lock('water');
      expect(store.statusText()).toBe(plain + NOTE('water'));
      lock('land');
      expect(store.statusText()).toBe(plain + NOTE('land') + NOTE('water'));
      unlock('water');
      expect(store.statusText()).toBe(plain + NOTE('land'));
    });

    it('does not name a terrain layer that a biome tool cannot change', () => {
      store.selectTool(tid('forest'));
      const plain = store.statusText();
      lock('water');
      expect(store.statusText()).toBe(plain);
      lock('land');
      expect(store.statusText()).toBe(plain + NOTE('land'));
    });

    it('puts the hidden note before the locked note of the active tool', () => {
      store.selectTool(tid('select-symbol'));
      lock('symbols');
      expect(store.statusText()).toBe('Select symbol · Symbols layer locked');
      vis.setLayerVisible('symbols', false);
      expect(store.statusText()).toBe('Select symbol · Symbols layer hidden · Symbols layer locked');
      vis.setLayerVisible('symbols', true);
      expect(store.statusText()).toBe('Select symbol · Symbols layer locked');
    });

    it('follows a lock set while the tool stays the same', () => {
      store.selectTool(tid('erase-label'));
      expect(store.statusText()).toBe('Erase label');
      lock('labels');
      expect(store.statusText()).toBe('Erase label · Labels layer locked');
      unlock('labels');
      expect(store.statusText()).toBe('Erase label');
    });
  });

  describe('independence from hiding', () => {
    it('keeps a locked layer locked when it is hidden, and a hidden layer hidden when it is locked', () => {
      lock('symbols');
      expect(vis.setLayerVisible('symbols', false)).toBe(true);
      expect(locks.isLayerLocked('symbols')).toBe(true);
      expect(vis.setLayerVisible('symbols', true)).toBe(true);
      expect(locks.isLayerLocked('symbols')).toBe(true);

      vis.setLayerVisible('land', false);
      lock('land');
      expect(vis.isLayerHidden('land')).toBe(true);
      unlock('land');
      expect(vis.isLayerHidden('land')).toBe(true);
      expect(projectHiddenLayers(store.project)).toEqual(['land']);
      expect(projectLockedLayers(store.project)).toEqual(['symbols']);
    });
  });

  describe('New and Open', () => {
    it('gives no locked layer after New, even while every layer was locked', () => {
      for (const id of MAP_LAYERS) lock(id);
      store.newProject();
      expect([...locks.lockedLayers()]).toEqual([]);
      for (const id of MAP_LAYERS) expect(locks.isLayerLocked(id), id).toBe(false);
      expect(projectLockedLayers(store.project)).toEqual([]);
    });

    it('opens exactly the locks of a file, in every query', () => {
      const source = createMapProject({ width: 64, height: 48 });
      setProjectLayerLocked(source, 'labels', true);
      setProjectLayerLocked(source, 'land', true);
      const result = parseProjectFile(serializeProject(source));
      if (!result.ok) throw new Error(result.error);
      lock('symbols');
      store.loadProject(result.project);
      expect([...locks.lockedLayers()]).toEqual(['labels', 'land']);
      for (const id of MAP_LAYERS) expect(locks.isLayerLocked(id), id).toBe(id === 'labels' || id === 'land');
      // Opening a file with no lock clears them again.
      const plain = parseProjectFile(serializeProject(createMapProject({ width: 64, height: 48 })));
      if (!plain.ok) throw new Error(plain.error);
      store.loadProject(plain.project);
      expect([...locks.lockedLayers()]).toEqual([]);
    });

    it('is not blocked by locks and starts an empty history', () => {
      placeSymbolAt(300, 300);
      for (const id of MAP_LAYERS) lock(id);
      const replaced: unknown[] = [];
      subscriptions.push(store.projectReplaced.subscribe((p) => replaced.push(p)));
      store.newProject();
      expect(replaced.length).toBe(1);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canUndo()).toBe(false);
    });
  });
});
