import type { Subscription } from 'rxjs';
import { TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { setProjectLayerOrder } from '../map/layer-order';
import { MAP_LAYERS, projectHiddenLayers, projectLockedLayers, type MapLayer } from '../map/layers';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import {
  EditorStore,
  type LabelEditing,
  type LayerLocking,
  type LayerOrdering,
  type LayerVisibility,
  type PathEditing,
} from './editor-store';
import type { ToolId } from './tools';

/**
 * The store contract of the item layer order (P1 LAYERS L3, AC8 to AC15): the LayerOrdering interface
 * (layerOrder signal, moveLayer, layerOrderChanged), accepted and rejected moves, that a move is not an
 * undo step and ends or changes nothing else, that hidden and locked states follow their layer, New and
 * Open, and that hit-testing and deleting never depend on the order. New members are reached through
 * `store as unknown as LayerOrdering`. State is read only through signals and project arrays (owner
 * rule 7); every step of a sequence reaches a distinct order, compared with its own expectation (rule 6).
 */

type Id = string;

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

const DEFAULT: Id[] = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions'];

/** A legacy order as it is read: Regions appended when missing and Resources directly above Symbols. */
function full(order: readonly Id[]): Id[] {
  const next = order.includes('regions') ? [...order] : [...order, 'regions'];
  if (!next.includes('resources')) next.splice(next.indexOf('symbols'), 0, 'resources');
  if (!next.includes('crests')) next.splice(next.indexOf('resources'), 0, 'crests');
  return next;
}

/** The stored form of an order: Resources is left out while it sits directly above Symbols. */
function compact(order: readonly Id[]): Id[] {
  const next = full(order);
  const dropCrests = next[next.indexOf('crests') + 1] === 'resources';
  const dropResources = next[next.indexOf('resources') + 1] === 'symbols';
  return next.filter((id) => !(id === 'crests' && dropCrests) && !(id === 'resources' && dropResources));
}

const LEGACY_PERMUTATIONS: Id[][] = [
  ['labels', 'symbols', 'paths', 'regions'],
  ['labels', 'paths', 'symbols', 'regions'],
  ['symbols', 'labels', 'paths', 'regions'],
  ['symbols', 'paths', 'labels', 'regions'],
  ['paths', 'labels', 'symbols', 'regions'],
  ['paths', 'symbols', 'labels', 'regions'],
  ['labels', 'symbols', 'regions', 'paths'],
  ['labels', 'paths', 'regions', 'symbols'],
  ['labels', 'regions', 'symbols', 'paths'],
  ['labels', 'regions', 'paths', 'symbols'],
  ['symbols', 'labels', 'regions', 'paths'],
  ['symbols', 'paths', 'regions', 'labels'],
  ['symbols', 'regions', 'labels', 'paths'],
  ['symbols', 'regions', 'paths', 'labels'],
  ['paths', 'labels', 'regions', 'symbols'],
  ['paths', 'symbols', 'regions', 'labels'],
  ['paths', 'regions', 'labels', 'symbols'],
  ['paths', 'regions', 'symbols', 'labels'],
  ['regions', 'labels', 'symbols', 'paths'],
  ['regions', 'labels', 'paths', 'symbols'],
  ['regions', 'symbols', 'labels', 'paths'],
  ['regions', 'symbols', 'paths', 'labels'],
  ['regions', 'paths', 'labels', 'symbols'],
  ['regions', 'paths', 'symbols', 'labels'],
];
/** The 24 orders of the four earlier layers, each with Resources directly above Symbols. */
const PERMUTATIONS: Id[][] = LEGACY_PERMUTATIONS.map(full);

const setStoredOrder = setProjectLayerOrder as unknown as (project: MapProject, order: readonly string[]) => void;

function storedOrder(project: MapProject): unknown {
  return (project.settings as unknown as Record<string, unknown>)['layerOrder'];
}

function hasStoredOrder(project: MapProject): boolean {
  return Object.prototype.hasOwnProperty.call(project.settings, 'layerOrder');
}

describe('EditorStore layer order', () => {
  let store: EditorStore;
  let ord: LayerOrdering;
  let vis: LayerVisibility;
  let locks: LayerLocking;
  let paths: PathEditing;
  let labels: LabelEditing;
  let emissions: number;
  let subscriptions: Subscription[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 1024, height: 768 }));
    ord = store as unknown as LayerOrdering;
    vis = store as unknown as LayerVisibility;
    locks = store as unknown as LayerLocking;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
    emissions = 0;
    subscriptions = [ord.layerOrderChanged.subscribe(() => emissions++)];
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  function placeSymbolAt(x: number, y: number): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol(pt(x, y));
  }

  function placeLabelAt(x: number, y: number): void {
    store.selectTool(tid('add-label'));
    labels.placeLabel(pt(x, y));
  }

  function drawPath(from: Point, to: Point): void {
    store.selectTool(tid('draw-path'));
    paths.addPathPoint(from);
    paths.addPathPoint(to);
    expect(paths.finishPath()).toBe(true);
  }

  describe('the interface and the setter', () => {
    it('starts with the default order, Labels, Symbols, Paths, Regions, and no layerOrder in the settings', () => {
      expect([...ord.layerOrder()]).toEqual(DEFAULT);
      expect(hasStoredOrder(store.project)).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emissions).toBe(0);
      // Anchor: a move does store the field and does emit.
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(hasStoredOrder(store.project)).toBe(true);
      expect(emissions).toBe(1);
    });

    it('moves Symbols up: updates the project and the signal, emits once after the signal shows the new order, and returns true', () => {
      const seen: Array<{ signal: Id[]; stored: unknown }> = [];
      subscriptions.push(
        ord.layerOrderChanged.subscribe(() => {
          seen.push({ signal: [...ord.layerOrder()], stored: storedOrder(store.project) });
        }),
      );
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(emissions).toBe(1);
      expect(seen.length).toBe(1);
      expect(seen[0].signal).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
      expect(seen[0].stored).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
      expect(storedOrder(store.project)).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
    });

    it('moves back to the default: returns true, emits once and deletes settings.layerOrder', () => {
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(hasStoredOrder(store.project)).toBe(true);
      expect(ord.moveLayer('symbols', 'down')).toBe(true);
      expect(emissions).toBe(2);
      expect([...ord.layerOrder()]).toEqual(DEFAULT);
      expect(hasStoredOrder(store.project)).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('walks through the six former orders with Regions at the bottom by single moves, each step matching its own expectation, and returns to the default', () => {
      // Crests and Resources sit directly above Symbols in each former order, so some former orders take
      // several moves.
      const steps: Array<[Id, 'up' | 'down', Id[]]> = [
        ['labels', 'down', ['crests', 'labels', 'resources', 'symbols', 'paths', 'regions']],
        ['labels', 'down', ['crests', 'resources', 'labels', 'symbols', 'paths', 'regions']],
        ['labels', 'down', full(['symbols', 'labels', 'paths', 'regions'])],
        ['labels', 'down', full(['symbols', 'paths', 'labels', 'regions'])],
        ['paths', 'up', ['crests', 'resources', 'paths', 'symbols', 'labels', 'regions']],
        ['paths', 'up', ['crests', 'paths', 'resources', 'symbols', 'labels', 'regions']],
        ['paths', 'up', full(['paths', 'symbols', 'labels', 'regions'])],
        ['labels', 'up', ['paths', 'crests', 'resources', 'labels', 'symbols', 'regions']],
        ['labels', 'up', ['paths', 'crests', 'labels', 'resources', 'symbols', 'regions']],
        ['labels', 'up', full(['paths', 'labels', 'symbols', 'regions'])],
        ['labels', 'up', full(['labels', 'paths', 'symbols', 'regions'])],
        ['paths', 'down', ['labels', 'crests', 'paths', 'resources', 'symbols', 'regions']],
        ['paths', 'down', ['labels', 'crests', 'resources', 'paths', 'symbols', 'regions']],
        ['paths', 'down', full(['labels', 'symbols', 'paths', 'regions'])],
      ];
      const visited = new Set<string>([DEFAULT.join()]);
      let count = 0;
      for (const [layer, direction, expected] of steps) {
        expect(ord.moveLayer(layer, direction), `${layer} ${direction}`).toBe(true);
        count++;
        expect([...ord.layerOrder()], `${layer} ${direction} signal`).toEqual(expected);
        if (expected.join() === DEFAULT.join()) expect(hasStoredOrder(store.project)).toBe(false);
        else expect(storedOrder(store.project), `${layer} ${direction} file field`).toEqual(compact(expected));
        visited.add(expected.join());
        expect(emissions).toBe(count);
      }
      expect(visited.size).toBe(14);
    });

    it('keeps the signal value separate from the stored array', () => {
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      const signalValue: unknown = ord.layerOrder();
      expect(signalValue).not.toBe(storedOrder(store.project));
      expect(storedOrder(store.project)).toEqual(['labels', 'resources', 'paths', 'symbols', 'regions']);
    });
  });

  describe('rejected moves', () => {
    it('returns false, changes nothing and emits nothing for Land, Water, unknown ids and non-strings', () => {
      // Anchor: a valid move works on this store, and is undone before the rejected ones.
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(ord.moveLayer('symbols', 'down')).toBe(true);
      const before = emissions;
      const layers: unknown[] = ['land', 'water', 'moon', 'Symbols', '', '__proto__', 'toString', 3, null, undefined, {}, ['symbols'], true];
      for (const layer of layers) {
        for (const direction of ['up', 'down']) {
          expect(() => ord.moveLayer(layer, direction), `${String(layer)} ${direction}`).not.toThrow();
          expect(ord.moveLayer(layer, direction), `${String(layer)} ${direction}`).toBe(false);
        }
      }
      expect([...ord.layerOrder()]).toEqual(DEFAULT);
      expect(hasStoredOrder(store.project)).toBe(false);
      expect(emissions).toBe(before);
    });

    it('returns false for an unknown or non-string direction', () => {
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(ord.moveLayer('symbols', 'down')).toBe(true);
      const before = emissions;
      const directions: unknown[] = ['sideways', 'UP', 'Down', '', 0, 1, true, null, undefined, {}, ['up']];
      for (const direction of directions) {
        expect(() => ord.moveLayer('symbols', direction), String(direction)).not.toThrow();
        expect(ord.moveLayer('symbols', direction), String(direction)).toBe(false);
      }
      expect([...ord.layerOrder()]).toEqual(DEFAULT);
      expect(emissions).toBe(before);
    });

    it('returns false for up on the topmost and down on the bottommost layer, in every order', () => {
      for (const order of PERMUTATIONS) {
        const project = createMapProject({ width: 256, height: 256 });
        setStoredOrder(project, order);
        store.loadProject(project);
        expect([...ord.layerOrder()], order.join()).toEqual(order);
        const before = emissions;
        expect(ord.moveLayer(order[0], 'up'), `${order.join()} top up`).toBe(false);
        expect(ord.moveLayer(order[order.length - 1], 'down'), `${order.join()} bottom down`).toBe(false);
        expect([...ord.layerOrder()], order.join()).toEqual(order);
        expect(emissions, order.join()).toBe(before);
        // Anchor: the opposite directions at the same ends do move.
        expect(ord.moveLayer(order[0], 'down'), `${order.join()} top down`).toBe(true);
        expect(emissions, order.join()).toBe(before + 1);
      }
    });
  });

  describe('not an undo step', () => {
    it('adds no history entry: canUndo and canRedo keep their values', () => {
      expect(store.canUndo()).toBe(false);
      expect(ord.moveLayer('labels', 'down')).toBe(true);
      expect([...ord.layerOrder()]).toEqual(['crests', 'labels', 'resources', 'symbols', 'paths', 'regions']);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);

      placeSymbolAt(100, 100);
      expect(store.canUndo()).toBe(true);
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
    });

    it('leaves the order alone on undo and redo of another edit, and undo reverses that edit and not the move', () => {
      placeSymbolAt(100, 100);
      expect(store.project.symbols.length).toBe(1);
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions']);
      store.undo();
      expect(store.project.symbols.length).toBe(0);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions']);
      expect(storedOrder(store.project)).toEqual(['labels', 'resources', 'paths', 'symbols', 'regions']);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(store.project.symbols.length).toBe(1);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions']);
      expect(emissions).toBe(1);
    });
  });

  describe('no interaction side effects', () => {
    it('keeps the active tool, the status text and every other setting', () => {
      store.selectTool(tid('select-label'));
      locks.setLayerLocked('water', true);
      vis.setLayerVisible('land', false);
      const status = store.statusText();
      const tool = store.activeToolId();
      const otherSettings = JSON.stringify({ ...store.project.settings, layerOrder: undefined });
      expect(ord.moveLayer('labels', 'down')).toBe(true);
      expect([...ord.layerOrder()]).toEqual(['crests', 'labels', 'resources', 'symbols', 'paths', 'regions']);
      expect(store.activeToolId()).toBe(tool);
      expect(store.statusText()).toBe(status);
      expect(JSON.stringify({ ...store.project.settings, layerOrder: undefined })).toBe(otherSettings);
    });

    it('lets an open symbol drag continue after a move, on the same symbol and with the selection kept', () => {
      placeSymbolAt(200, 200);
      placeSymbolAt(600, 500);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(200, 200));
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol(pt(240, 230));
      expect(store.project.symbols[0].x).toBe(240);
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(store.activeToolId()).toBe('select-symbol');
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol(pt(300, 280));
      expect(store.project.symbols[0].x).toBe(300);
      expect(store.project.symbols[0].y).toBe(280);
      expect(store.project.symbols[1].x).toBe(600);
    });

    it('lets an open path drag continue after a move and keeps the path selection', () => {
      drawPath(pt(100, 200), pt(300, 200));
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(200, 200));
      expect(paths.selectedPathIndex()).toBe(0);
      paths.dragPath(pt(240, 230));
      expect(store.project.paths[0].points[0]).toEqual(pt(140, 230));
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect(paths.selectedPathIndex()).toBe(0);
      expect(store.activeToolId()).toBe('select-path');
      paths.dragPath(pt(260, 250));
      expect(store.project.paths[0].points[0]).toEqual(pt(160, 250));
      expect(store.project.paths[0].points[1]).toEqual(pt(360, 250));
    });

    it('lets an open label drag continue after a move and keeps the label selection', () => {
      placeLabelAt(200, 200);
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(200, 200));
      expect(labels.selectedLabelIndex()).toBe(0);
      labels.dragLabel(pt(240, 230));
      expect(store.project.labels[0].x).toBe(240);
      expect(ord.moveLayer('labels', 'down')).toBe(true);
      expect(labels.selectedLabelIndex()).toBe(0);
      expect(store.activeToolId()).toBe('select-label');
      labels.dragLabel(pt(300, 280));
      expect(store.project.labels[0].x).toBe(300);
      expect(store.project.labels[0].y).toBe(280);
    });

    it('keeps an open path draft and lets it be finished afterwards', () => {
      store.selectTool(tid('draw-path'));
      paths.addPathPoint(pt(100, 100));
      paths.addPathPoint(pt(300, 150));
      const draft = paths.draftPath();
      expect(draft?.length).toBe(2);
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect(paths.draftPath()).toEqual(draft);
      expect(store.project.paths.length).toBe(0);
      expect(paths.finishPath()).toBe(true);
      expect(store.project.paths.length).toBe(1);
    });

    it('keeps an open terrain stroke going and records it as one step', () => {
      store.selectTool(tid('land'));
      store.beginStroke(pt(200, 200));
      const cell = (p: Point): number =>
        store.project.terrain[Math.floor(p.y / store.project.cellSize) * store.project.columns + Math.floor(p.x / store.project.cellSize)];
      expect(cell(pt(200, 200))).toBe(TerrainCode.Land);
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      store.extendStroke(pt(400, 200));
      store.endStroke();
      expect(cell(pt(400, 200))).toBe(TerrainCode.Land);
      expect(store.canUndo()).toBe(true);
      expect(emissions).toBe(1);
    });
  });

  describe('hidden and locked states move with their layer', () => {
    it('keeps each item layer hidden and locked while it moves, and every other layer unchanged', () => {
      for (const layer of ['labels', 'symbols', 'paths', 'regions']) {
        const fresh = createMapProject({ width: 256, height: 256 });
        store.loadProject(fresh);
        const id = layer as unknown as MapLayer;
        expect(vis.setLayerVisible(id, false)).toBe(true);
        expect(locks.setLayerLocked(id, true)).toBe(true);
        const direction = layer === 'labels' ? 'down' : 'up';
        expect(ord.moveLayer(layer, direction), `${layer} ${direction}`).toBe(true);
        for (const other of MAP_LAYERS) {
          expect(vis.isLayerHidden(other), `${layer} moved, ${other} hidden`).toBe(other === id);
          expect(locks.isLayerLocked(other), `${layer} moved, ${other} locked`).toBe(other === id);
        }
        expect([...vis.hiddenLayers()]).toEqual([id]);
        expect([...locks.lockedLayers()]).toEqual([id]);
      }
    });

    it('allows moving a hidden layer and a locked layer, and keeps the stored lists in the canonical order', () => {
      vis.setLayerVisible('paths', false);
      vis.setLayerVisible('labels', false);
      locks.setLayerLocked('symbols', true);
      locks.setLayerLocked('paths', true);
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'paths', 'symbols', 'resources', 'regions']);
      expect([...vis.hiddenLayers()]).toEqual(['labels', 'paths']);
      expect(projectHiddenLayers(store.project)).toEqual(['labels', 'paths']);
      expect([...locks.lockedLayers()]).toEqual(['symbols', 'paths']);
      expect(projectLockedLayers(store.project)).toEqual(['symbols', 'paths']);
    });
  });

  describe('New and Open', () => {
    it('gives the default order on New, silently, with projectReplaced emitting once', () => {
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'paths', 'resources', 'symbols', 'regions']);
      const before = emissions;
      const replaced: Id[][] = [];
      subscriptions.push(store.projectReplaced.subscribe(() => replaced.push([...ord.layerOrder()])));
      store.newProject();
      expect([...ord.layerOrder()]).toEqual(DEFAULT);
      expect(replaced).toEqual([DEFAULT]);
      expect(emissions).toBe(before);
      expect(hasStoredOrder(store.project)).toBe(false);
    });

    it('takes the order of an opened file silently and shows it already when projectReplaced emits', () => {
      const source = createMapProject({ width: 512, height: 384 });
      setStoredOrder(source, ['symbols', 'paths', 'labels']);
      const result = parseProjectFile(serializeProject(source));
      if (!result.ok) throw new Error(result.error);
      const replaced: Id[][] = [];
      subscriptions.push(store.projectReplaced.subscribe(() => replaced.push([...ord.layerOrder()])));
      store.loadProject(result.project);
      expect([...ord.layerOrder()]).toEqual(full(['symbols', 'paths', 'labels', 'regions']));
      expect(replaced).toEqual([full(['symbols', 'paths', 'labels', 'regions'])]);
      expect(emissions).toBe(0);
    });

    it('gives the default for an opened file without an order', () => {
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      store.loadProject(createMapProject({ width: 512, height: 384 }));
      expect([...ord.layerOrder()]).toEqual(DEFAULT);
    });

    it('works on the settings of the new project after a replacement, not on the old one', () => {
      const old = store.project;
      const next = createMapProject({ width: 512, height: 384 });
      setStoredOrder(next, ['paths', 'symbols', 'labels']);
      store.loadProject(next);
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(storedOrder(next)).toEqual(['paths', 'crests', 'symbols', 'resources', 'labels', 'regions']);
      expect(hasStoredOrder(old)).toBe(false);
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(ord.moveLayer('symbols', 'up')).toBe(true);
      expect(ord.moveLayer('symbols', 'up')).toBe(false);
      expect([...ord.layerOrder()]).toEqual(['symbols', 'paths', 'crests', 'resources', 'labels', 'regions']);
      expect(hasStoredOrder(old)).toBe(false);
    });
  });

  describe('hit-testing and deleting do not depend on the order', () => {
    /**
     * Two symbols, two paths and two labels: index 0 is far away, index 1 overlaps the others at (200, 200),
     * so the topmost hit of every kind is index 1 whatever the drawing order.
     */
    function overlapping(order: Id[]): void {
      const project = createMapProject({ width: 1024, height: 768 });
      setStoredOrder(project, order);
      store.loadProject(project);
      expect([...ord.layerOrder()], order.join()).toEqual(order);
      placeSymbolAt(800, 600);
      placeSymbolAt(200, 200);
      drawPath(pt(500, 650), pt(700, 650));
      drawPath(pt(100, 200), pt(300, 200));
      placeLabelAt(800, 100);
      placeLabelAt(200, 200);
      expect(store.project.symbols.length).toBe(2);
      expect(store.project.paths.length).toBe(2);
      expect(store.project.labels.length).toBe(2);
    }

    it('selects only a symbol with Select symbol, a path with Select path and a label with Select label, in all 24 orders', () => {
      for (const order of PERMUTATIONS) {
        overlapping(order);
        store.selectTool(tid('select-symbol'));
        store.selectSymbolAt(pt(200, 200));
        expect(store.selectedSymbolIndex(), `${order.join()} symbol`).toBe(1);
        expect(paths.selectedPathIndex(), `${order.join()} symbol tool, path`).toBe(-1);
        expect(labels.selectedLabelIndex(), `${order.join()} symbol tool, label`).toBe(-1);

        store.selectTool(tid('select-path'));
        paths.selectPathAt(pt(200, 200));
        expect(paths.selectedPathIndex(), `${order.join()} path`).toBe(1);
        expect(store.selectedSymbolIndex(), `${order.join()} path tool, symbol`).toBe(-1);
        expect(labels.selectedLabelIndex(), `${order.join()} path tool, label`).toBe(-1);

        store.selectTool(tid('select-label'));
        labels.selectLabelAt(pt(200, 200));
        expect(labels.selectedLabelIndex(), `${order.join()} label`).toBe(1);
        expect(store.selectedSymbolIndex(), `${order.join()} label tool, symbol`).toBe(-1);
        expect(paths.selectedPathIndex(), `${order.join()} label tool, path`).toBe(-1);
      }
    });

    it('erases only a symbol with Erase symbol, a path with Erase path and a label with Erase label, in all 24 orders', () => {
      for (const order of PERMUTATIONS) {
        overlapping(order);
        store.selectTool(tid('erase-symbol'));
        store.eraseSymbolAt(pt(200, 200));
        expect([store.project.symbols.length, store.project.paths.length, store.project.labels.length], `${order.join()} symbol`).toEqual([1, 2, 2]);
        expect(store.project.symbols[0].x, `${order.join()} kept symbol`).toBe(800);

        store.selectTool(tid('erase-path'));
        paths.erasePathAt(pt(200, 200));
        expect([store.project.symbols.length, store.project.paths.length, store.project.labels.length], `${order.join()} path`).toEqual([1, 1, 2]);
        expect(store.project.paths[0].points[0].x, `${order.join()} kept path`).toBe(500);

        store.selectTool(tid('erase-label'));
        labels.eraseLabelAt(pt(200, 200));
        expect([store.project.symbols.length, store.project.paths.length, store.project.labels.length], `${order.join()} label`).toEqual([1, 1, 1]);
        expect(store.project.labels[0].x, `${order.join()} kept label`).toBe(800);
      }
    });

    it('deletes the selected symbol, path or label of the active Select tool only, in all 24 orders', () => {
      for (const order of PERMUTATIONS) {
        overlapping(order);
        store.selectTool(tid('select-symbol'));
        store.selectSymbolAt(pt(200, 200));
        store.endSymbolDrag();
        expect(store.deleteSelectedSymbol(), `${order.join()} symbol`).toBe(true);
        expect([store.project.symbols.length, store.project.paths.length, store.project.labels.length], `${order.join()} symbol`).toEqual([1, 2, 2]);

        store.selectTool(tid('select-path'));
        paths.selectPathAt(pt(200, 200));
        paths.endPathDrag();
        expect(paths.deleteSelectedPath(), `${order.join()} path`).toBe(true);
        expect([store.project.symbols.length, store.project.paths.length, store.project.labels.length], `${order.join()} path`).toEqual([1, 1, 2]);

        store.selectTool(tid('select-label'));
        labels.selectLabelAt(pt(200, 200));
        labels.endLabelDrag();
        expect(labels.deleteSelectedLabel(), `${order.join()} label`).toBe(true);
        expect([store.project.symbols.length, store.project.paths.length, store.project.labels.length], `${order.join()} label`).toEqual([1, 1, 1]);
      }
    });
  });
});
