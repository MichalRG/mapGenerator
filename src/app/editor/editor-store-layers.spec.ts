import type { Subscription } from 'rxjs';
import type { Point } from '../map/coordinates';
import { MAP_LAYERS, MAP_LAYER_CATALOG, projectHiddenLayers, setProjectLayerHidden, type MapLayer } from '../map/layers';
import { projectBorderFrame, projectCompassRose } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { projectTheme } from '../map/themes';
import {
  EditorStore,
  type LabelEditing,
  type LayerVisibility,
  type MapGeneration,
  type PathEditing,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import type { ToolId } from './tools';

/**
 * The store contract of layer visibility (P1 LAYERS L1, AC6 to AC16): the LayerVisibility interface
 * (hiddenLayers signal, isLayerHidden, setLayerVisible, layersChanged), that a toggle is not an undo
 * step, that New and Open follow the project, that a hidden layer's items cannot be selected, dragged,
 * erased or deleted while the tools that create items and the terrain brushes keep working, and the
 * status-line note. New members are reached through `store as unknown as LayerVisibility`. State is
 * read from signals and project fields. Undo and redo are used only where no draft, drag or edit is
 * open (owner rule 7): undoDepth() is called last in a test, with an empty redo stack.
 */

/** The shape of a layer catalog entry that these specs read. */
interface CatalogShape {
  id: string;
  label: string;
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };

class FakeClient {
  readonly calls: Array<{ request: GenerationClientRequest; resolve(value: unknown): void }> = [];
  readonly generate = vi.fn((request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve) => {
      this.calls.push({ request, resolve });
    });
  });
  readonly dispose = vi.fn();
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe('EditorStore layer visibility', () => {
  let store: EditorStore;
  let vis: LayerVisibility;
  let paths: PathEditing;
  let labels: LabelEditing;
  let emissions: number;
  let subscriptions: Subscription[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 1024, height: 768 }));
    vis = store as unknown as LayerVisibility;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
    emissions = 0;
    subscriptions = [vis.layersChanged.subscribe(() => emissions++)];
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

  function placeSymbolAt(x: number, y: number): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol(pt(x, y));
  }

  function drawPathThrough(...points: Point[]): void {
    store.selectTool(tid('draw-path'));
    for (const p of points) paths.addPathPoint(p);
    paths.finishPath();
  }

  function placeLabelAt(x: number, y: number): void {
    store.selectTool(tid('add-label'));
    labels.placeLabel(pt(x, y));
  }

  function hide(id: MapLayer): void {
    expect(vis.setLayerVisible(id, false), `hide ${id}`).toBe(true);
  }

  function show(id: MapLayer): void {
    expect(vis.setLayerVisible(id, true), `show ${id}`).toBe(true);
  }

  describe('the setter', () => {
    it('starts with every layer visible and no hiddenLayers in the settings', () => {
      expect([...vis.hiddenLayers()]).toEqual([]);
      for (const id of MAP_LAYERS) expect(vis.isLayerHidden(id), id).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emissions).toBe(0);
    });

    it('hides a layer: updates the project and the signal, emits once and returns true', () => {
      const seen: Array<{ signal: MapLayer[]; stored: MapLayer[]; query: boolean }> = [];
      subscriptions.push(
        vis.layersChanged.subscribe(() => {
          // Captured at emission time: the state must already reflect the change.
          seen.push({ signal: [...vis.hiddenLayers()], stored: projectHiddenLayers(store.project) as MapLayer[], query: vis.isLayerHidden('symbols') });
        }),
      );
      expect(vis.setLayerVisible('symbols', false)).toBe(true);
      expect([...vis.hiddenLayers()]).toEqual(['symbols']);
      expect(vis.isLayerHidden('symbols')).toBe(true);
      expect(projectHiddenLayers(store.project)).toEqual(['symbols']);
      expect(emissions).toBe(1);
      expect(seen).toEqual([{ signal: ['symbols'], stored: ['symbols'], query: true }]);
    });

    it('shows a hidden layer again: removes it from the project and emits once', () => {
      hide('paths');
      emissions = 0;
      expect(vis.setLayerVisible('paths', true)).toBe(true);
      expect(vis.isLayerHidden('paths')).toBe(false);
      expect([...vis.hiddenLayers()]).toEqual([]);
      expect(projectHiddenLayers(store.project)).toEqual([]);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emissions).toBe(1);
    });

    it('keeps each layer independent and the hidden list in the canonical order', () => {
      hide('water');
      hide('labels');
      hide('paths');
      expect([...vis.hiddenLayers()]).toEqual(['labels', 'paths', 'water']);
      for (const id of MAP_LAYERS) expect(vis.isLayerHidden(id), id).toBe(id === 'labels' || id === 'paths' || id === 'water');
      show('paths');
      expect([...vis.hiddenLayers()]).toEqual(['labels', 'water']);
      expect(emissions).toBe(4);
    });

    it('rejects an unknown layer id without change or emission, and never throws', () => {
      const ids: unknown[] = [
        '__proto__',
        'toString',
        'constructor',
        'hasOwnProperty',
        '',
        'Land',
        'overlay',
        'unknown-layer',
        0,
        1,
        null,
        undefined,
        true,
        {},
        [],
        ['land'],
        { id: 'land' },
        new Proxy({}, { get: () => { throw new Error('hostile'); } }),
      ];
      for (const id of ids) {
        expect(() => vis.setLayerVisible(id, false), String(typeof id)).not.toThrow();
        expect(vis.setLayerVisible(id, false), String(typeof id)).toBe(false);
        expect(vis.setLayerVisible(id, true), String(typeof id)).toBe(false);
        expect(vis.isLayerHidden(id), String(typeof id)).toBe(false);
      }
      expect([...vis.hiddenLayers()]).toEqual([]);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emissions).toBe(0);
    });

    it('rejects a visibility that is not a boolean without change or emission', () => {
      const values: unknown[] = ['true', 'false', '', 'hide', 1, 0, null, undefined, {}, [], [false], { visible: false }];
      for (const value of values) {
        expect(() => vis.setLayerVisible('land', value), JSON.stringify(value)).not.toThrow();
        expect(vis.setLayerVisible('land', value), JSON.stringify(value)).toBe(false);
      }
      expect([...vis.hiddenLayers()]).toEqual([]);
      expect(emissions).toBe(0);
    });

    it('treats the current state as a no-op without emission', () => {
      expect(vis.setLayerVisible('labels', true)).toBe(false);
      expect(vis.setLayerVisible('labels', false)).toBe(true);
      expect(vis.setLayerVisible('labels', false)).toBe(false);
      expect(vis.isLayerHidden('labels')).toBe(true);
      expect(emissions).toBe(1);
    });

    it('names a hidden-layer state only for the ids of the layer catalog', () => {
      expect(MAP_LAYER_CATALOG.map((e: CatalogShape) => e.id)).toEqual([...MAP_LAYERS]);
      for (const entry of MAP_LAYER_CATALOG) expect(vis.isLayerHidden(entry.id)).toBe(false);
    });
  });

  describe('a toggle is not an undo step', () => {
    it('adds no undo step to a fresh map', () => {
      hide('land');
      hide('symbols');
      show('land');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('keeps the undo and redo stacks, and undo and redo leave the visibility alone', () => {
      placeSymbolAt(300, 300);
      hide('labels');
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);

      // The one undo step is the symbol, not the toggle.
      store.undo();
      expect(store.project.symbols.length).toBe(0);
      expect([...vis.hiddenLayers()]).toEqual(['labels']);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);

      // A toggle leaves the redo stack alone.
      hide('water');
      expect(store.canRedo()).toBe(true);
      store.redo();
      expect(store.project.symbols.length).toBe(1);
      expect([...vis.hiddenLayers()]).toEqual(['labels', 'water']);
      expect(projectHiddenLayers(store.project)).toEqual(['labels', 'water']);
    });

    it('leaves the theme, decorations, view, tool, controls and dialog markers unchanged', async () => {
      store.setTheme('parchment');
      store.setBorderFrame(true);
      store.setCompassRose(true);
      store.selectTool(tid('forest'));
      store.setBrushRadius(80);
      store.setViewportSize(800, 600);
      store.zoomIn();
      const client = new FakeClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      const outcome = (store as unknown as { generateMapFromDialog(o: unknown, keep?: boolean): Promise<string> }).generateMapFromDialog(OPTS, true);
      await flush();
      // One flipped cell, so the generation is a real change and one undo step.
      const generated = store.project.terrain.slice();
      generated[5] = 2;
      client.calls[0].resolve({
        columns: store.project.columns,
        rows: store.project.rows,
        terrain: generated,
        biome: store.project.biome.slice(),
        symbols: [],
      });
      expect(await outcome).toBe('applied');
      expect(store.dialogGenerationOnTop()).toBe(true);
      store.selectTool(tid('forest'));
      const view = { ...store.view() };

      for (const id of MAP_LAYERS) hide(id);
      for (const id of MAP_LAYERS) show(id);

      expect(projectTheme(store.project)).toBe('parchment');
      expect(store.theme()).toBe('parchment');
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
      expect(store.activeToolId()).toBe('forest');
      expect(store.brushRadius()).toBe(80);
      expect({ ...store.view() }).toEqual(view);
      expect(store.dialogGenerationOnTop()).toBe(true);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
    });
  });

  describe('New and Open', () => {
    it('shows every layer after New', () => {
      hide('symbols');
      hide('water');
      store.newProject();
      expect([...vis.hiddenLayers()]).toEqual([]);
      for (const id of MAP_LAYERS) expect(vis.isLayerHidden(id), id).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('shows every layer after Open of a file without hidden layers', () => {
      hide('labels');
      const result = parseProjectFile(serializeProject(createMapProject({ width: 64, height: 48 })));
      if (!result.ok) throw new Error(result.error);
      store.loadProject(result.project);
      expect([...vis.hiddenLayers()]).toEqual([]);
      expect(vis.isLayerHidden('labels')).toBe(false);
    });

    it('hides exactly the layers that an opened file hides', () => {
      const source: MapProject = createMapProject({ width: 64, height: 48 });
      setProjectLayerHidden(source, 'water', true);
      setProjectLayerHidden(source, 'symbols', true);
      const result = parseProjectFile(serializeProject(source));
      if (!result.ok) throw new Error(result.error);
      store.loadProject(result.project);
      expect([...vis.hiddenLayers()]).toEqual(['symbols', 'water']);
      for (const id of MAP_LAYERS) expect(vis.isLayerHidden(id), id).toBe(id === 'symbols' || id === 'water');
      // The visibility follows the new project, so the next change is written into it.
      show('water');
      expect(projectHiddenLayers(store.project)).toEqual(['symbols']);
    });

    it('still emits projectReplaced for New and Open', () => {
      let replaced = 0;
      subscriptions.push(store.projectReplaced.subscribe(() => replaced++));
      hide('paths');
      store.newProject();
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(replaced).toBe(2);
    });
  });

  describe('Symbols hidden', () => {
    beforeEach(() => {
      placeSymbolAt(300, 300);
    });

    it('selects, drags and erases nothing, and adds no history step', () => {
      hide('symbols');
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(300, 300));
      expect(store.selectedSymbolIndex()).toBe(-1);
      store.dragSymbol(pt(380, 340));
      store.endSymbolDrag();
      expect(store.project.symbols[0].x).toBe(300);
      expect(store.project.symbols[0].y).toBe(300);
      store.selectTool(tid('erase-symbol'));
      store.eraseSymbolAt(pt(300, 300));
      expect(store.project.symbols.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });

    it('still places a symbol as one undo step', () => {
      hide('symbols');
      placeSymbolAt(600, 500);
      expect(store.project.symbols.length).toBe(2);
      expect(undoDepth()).toBe(2);
    });

    it('selects and erases again once the layer is shown, and showing selects nothing', () => {
      hide('symbols');
      show('symbols');
      expect(store.selectedSymbolIndex()).toBe(-1);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(300, 300));
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(0);
      store.selectTool(tid('erase-symbol'));
      store.eraseSymbolAt(pt(300, 300));
      expect(store.project.symbols.length).toBe(0);
      expect(undoDepth()).toBe(2);
    });

    it('clears the symbol selection when the layer is hidden, so Delete finds nothing', () => {
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(300, 300));
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(0);
      hide('symbols');
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.deleteSelectedSymbol()).toBe(false);
      expect(store.project.symbols.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });

    it('ends an open drag like a release: one move step when it moved, none when it did not', () => {
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(300, 300));
      store.dragSymbol(pt(340, 320));
      hide('symbols');
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.project.symbols[0].x).toBe(340);
      expect(store.project.symbols[0].y).toBe(320);
      // The drag is closed, so later movement changes nothing.
      store.dragSymbol(pt(700, 700));
      store.endSymbolDrag();
      expect(store.project.symbols[0].x).toBe(340);
      expect(undoDepth()).toBe(2);

      show('symbols');
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(340, 320));
      hide('symbols');
      expect(undoDepth()).toBe(2);
    });

    it('does not change the selection of paths or labels', () => {
      drawPathThrough(pt(100, 100), pt(400, 100));
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
      hide('symbols');
      hide('labels');
      expect(paths.selectedPathIndex()).toBe(0);
    });
  });

  describe('Paths hidden', () => {
    beforeEach(() => {
      drawPathThrough(pt(100, 100), pt(400, 100));
    });

    it('selects, drags and erases nothing, even at a former handle position, and adds no history step', () => {
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
      hide('paths');
      expect(paths.selectedPathIndex()).toBe(-1);

      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(100, 100));
      expect(paths.selectedPathIndex()).toBe(-1);
      paths.selectPathAt(pt(250, 100));
      expect(paths.selectedPathIndex()).toBe(-1);
      paths.dragPath(pt(250, 200));
      paths.endPathDrag();
      expect(store.project.paths[0].points).toEqual([pt(100, 100), pt(400, 100)]);

      store.selectTool(tid('erase-path'));
      paths.erasePathAt(pt(250, 100));
      expect(store.project.paths.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });

    it('still draws a path as one undo step', () => {
      hide('paths');
      drawPathThrough(pt(100, 300), pt(500, 300));
      expect(store.project.paths.length).toBe(2);
      expect(undoDepth()).toBe(2);
    });

    it('selects and erases again once the layer is shown, and showing selects nothing', () => {
      hide('paths');
      show('paths');
      expect(paths.selectedPathIndex()).toBe(-1);
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
      store.selectTool(tid('erase-path'));
      paths.erasePathAt(pt(250, 100));
      expect(store.project.paths.length).toBe(0);
      expect(undoDepth()).toBe(2);
    });

    it('clears the path selection when the layer is hidden, so Delete finds nothing', () => {
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
      hide('paths');
      expect(paths.selectedPathIndex()).toBe(-1);
      expect(paths.deleteSelectedPath()).toBe(false);
      expect(store.project.paths.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });

    it('ends an open drag like a release', () => {
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.dragPath(pt(250, 160));
      hide('paths');
      expect(paths.selectedPathIndex()).toBe(-1);
      expect(store.project.paths[0].points).toEqual([pt(100, 160), pt(400, 160)]);
      paths.dragPath(pt(250, 400));
      paths.endPathDrag();
      expect(store.project.paths[0].points).toEqual([pt(100, 160), pt(400, 160)]);
      expect(undoDepth()).toBe(2);
    });

    it('neither finishes nor cancels an open path draft', () => {
      store.selectTool(tid('draw-path'));
      paths.addPathPoint(pt(100, 500));
      paths.addPathPoint(pt(300, 500));
      const draft = paths.draftPath();
      expect(draft).not.toBeNull();
      hide('paths');
      expect(paths.draftPath()).toEqual(draft);
      expect(store.project.paths.length).toBe(1);
      expect(paths.finishPath()).toBe(true);
      expect(store.project.paths.length).toBe(2);
      expect(undoDepth()).toBe(2);
    });
  });

  describe('Labels hidden', () => {
    beforeEach(() => {
      placeLabelAt(500, 500);
    });

    it('selects, drags and erases nothing, keeps the controls, and adds no history step', () => {
      labels.setLabelText('Control');
      labels.setLabelSize(50);
      hide('labels');
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      expect(labels.selectedLabelIndex()).toBe(-1);
      expect(labels.labelText()).toBe('Control');
      expect(labels.labelSize()).toBe(50);
      labels.dragLabel(pt(560, 540));
      labels.endLabelDrag();
      expect(store.project.labels[0].x).toBe(500);
      expect(store.project.labels[0].y).toBe(500);
      store.selectTool(tid('erase-label'));
      labels.eraseLabelAt(pt(500, 500));
      expect(store.project.labels.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });

    it('still adds a label as one undo step', () => {
      hide('labels');
      placeLabelAt(200, 200);
      expect(store.project.labels.length).toBe(2);
      expect(undoDepth()).toBe(2);
    });

    it('selects and erases again once the layer is shown, and showing selects nothing', () => {
      hide('labels');
      show('labels');
      expect(labels.selectedLabelIndex()).toBe(-1);
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(0);
      store.selectTool(tid('erase-label'));
      labels.eraseLabelAt(pt(500, 500));
      expect(store.project.labels.length).toBe(0);
      expect(undoDepth()).toBe(2);
    });

    it('clears the label selection when the layer is hidden, so Delete finds nothing', () => {
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(0);
      hide('labels');
      expect(labels.selectedLabelIndex()).toBe(-1);
      expect(labels.deleteSelectedLabel()).toBe(false);
      expect(store.project.labels.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });

    it('ends an open drag like a release', () => {
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      labels.dragLabel(pt(540, 520));
      hide('labels');
      expect(labels.selectedLabelIndex()).toBe(-1);
      expect(store.project.labels[0].x).toBe(540);
      expect(store.project.labels[0].y).toBe(520);
      labels.dragLabel(pt(900, 700));
      labels.endLabelDrag();
      expect(store.project.labels[0].x).toBe(540);
      expect(undoDepth()).toBe(2);
    });
  });

  describe('Land and Water hidden', () => {
    it('still paints with the terrain and biome brushes as one undo step each', () => {
      hide('land');
      hide('water');
      store.selectTool(tid('land'));
      store.beginStroke(pt(512, 384));
      store.endStroke();
      expect(store.project.terrain.some((v) => v !== 0)).toBe(true);
      store.selectTool(tid('forest'));
      store.beginStroke(pt(512, 384));
      store.endStroke();
      expect(store.project.biome.some((v) => v !== 0)).toBe(true);
      expect(undoDepth()).toBe(2);
    });

    it('applies a generation result and appends its decorations even while Symbols is hidden', async () => {
      const client = new FakeClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      hide('land');
      hide('symbols');
      const outcome = (store as unknown as MapGeneration).generateMap(OPTS);
      await flush();
      expect(client.calls.length).toBe(1);
      const terrain = store.project.terrain.slice();
      terrain[100] = 2;
      client.calls[0].resolve({
        columns: store.project.columns,
        rows: store.project.rows,
        terrain,
        biome: store.project.biome.slice(),
        symbols: [{ kind: 'mountain', x: 20, y: 20, scale: 1 }],
      });
      expect(await outcome).toBe('applied');
      expect(store.project.terrain[100]).toBe(2);
      expect(store.project.symbols.length).toBe(1);
      expect(undoDepth()).toBe(1);
    });
  });

  describe('the status line', () => {
    const LAYER_OF: Record<string, MapLayer | null> = {
      pan: null,
      land: 'land',
      water: 'water',
      sea: 'water',
      grass: 'land',
      sand: 'land',
      rocks: 'land',
      forest: 'land',
      snow: 'land',
      swamp: 'land',
      hills: 'land',
      'place-symbol': 'symbols',
      'select-symbol': 'symbols',
      'erase-symbol': 'symbols',
      'draw-path': 'paths',
      'select-path': 'paths',
      'erase-path': 'paths',
      'add-label': 'labels',
      'select-label': 'labels',
      'erase-label': 'labels',
    };
    const labelOf = (id: MapLayer): string => MAP_LAYER_CATALOG.find((e: CatalogShape) => e.id === id)?.label as string;

    it('appends the hidden layer of the active tool and is exactly the base text otherwise', () => {
      for (const toolId of Object.keys(LAYER_OF)) {
        store.selectTool(tid(toolId));
        const base = store.statusText();
        expect(base, toolId).not.toContain('hidden');
        for (const id of MAP_LAYERS) {
          hide(id);
          const expected = LAYER_OF[toolId] === id ? `${base} · ${labelOf(id)} layer hidden` : base;
          expect(store.statusText(), `${toolId} with ${id} hidden`).toBe(expected);
          show(id);
          expect(store.statusText(), `${toolId} with ${id} shown again`).toBe(base);
        }
      }
    });

    it('spells the notes of the owner examples', () => {
      store.selectTool(tid('select-symbol'));
      hide('symbols');
      expect(store.statusText()).toBe('Select symbol · Symbols layer hidden');
      show('symbols');
      store.selectTool(tid('land'));
      hide('land');
      expect(store.statusText()).toBe('Terrain brush: Land · Size 32 · Land layer hidden');
    });

    it('follows the tool while a layer stays hidden, and names only the layer of the active tool', () => {
      hide('symbols');
      hide('water');
      store.selectTool(tid('place-symbol'));
      expect(store.statusText().endsWith(' · Symbols layer hidden')).toBe(true);
      store.selectTool(tid('pan'));
      expect(store.statusText()).toBe('Pan');
      store.selectTool(tid('sea'));
      expect(store.statusText()).toBe('Terrain brush: Sea · Size 32 · Water layer hidden');
      store.selectTool(tid('land'));
      expect(store.statusText()).toBe('Terrain brush: Land · Size 32');
    });
  });
});
