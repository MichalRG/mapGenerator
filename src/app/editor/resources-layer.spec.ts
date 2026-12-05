import { TerrainCode } from '../map/catalog';
import { setProjectLayerOrder } from '../map/layer-order';
import { setProjectLayerHidden, setProjectLayerLocked } from '../map/layers';
import { compassLayout, setProjectCompassRose } from '../map/map-decorations';
import { drawCompassRose } from '../map/map-decorations-render';
import { legendValidationError } from '../map/map-legend';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { drawPaths } from '../map/path-render';
import { drawSymbols } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { EditorStore, type LayerLocking, type LayerOrdering, type LayerVisibility } from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import { handleGenerationRequest, type GenerationResult } from './generation-protocol';
import { buildMapLayers, drawMapLayers, type MapLayersContext } from './png-export';

/**
 * The Resources layer (spec-mapgen-resources-layer): resource badges stored in project.symbols, placed
 * with the Resource tool, drawn, hidden, locked and ordered with their own layer in the canvas and
 * every export (all of which draw through drawMapLayers), and saved without a format change.
 */

const SIZE = { width: 512, height: 384 };
const gold = (x = 200, y = 200): PlacedSymbol => ({ kind: 'resource-gold', x, y, scale: 1 });
const castle = (x = 200, y = 200): PlacedSymbol => ({ kind: 'castle', x, y, scale: 1 });

type Op = [string, ...unknown[]];

/** A recording 2D context: every call and property write is logged in order. */
function recorder(): { ctx: MapLayersContext; log: Op[] } {
  const log: Op[] = [];
  let alpha = 1;
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      if (name === 'globalAlpha') return alpha;
      if (name === 'createLinearGradient' || name === 'createRadialGradient' || name === 'createPattern') {
        return (...args: unknown[]) => {
          log.push([name, ...args]);
          return { addColorStop: (...stop: unknown[]) => log.push(['addColorStop', ...stop]) };
        };
      }
      return (...args: unknown[]) => {
        log.push([name, ...args]);
      };
    },
    set(_target, key, value): boolean {
      if (key === 'globalAlpha') alpha = Number(value);
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { ctx: ctx as unknown as MapLayersContext, log };
}

function exportOps(project: MapProject): Op[] {
  const { geometry, look } = buildMapLayers(project, 'coloured');
  const { ctx, log } = recorder();
  drawMapLayers(ctx, { project, theme: 'coloured', visibility: null, lookup: null, loaded: null, geometry, look });
  return log;
}

function ops(draw: (ctx: MapLayersContext) => void): Op[] {
  const { ctx, log } = recorder();
  draw(ctx);
  return log;
}

function indexOfRun(log: readonly Op[], run: readonly Op[]): number {
  const text = run.map((op) => JSON.stringify(op));
  return log.findIndex((_op, at) => text.every((op, k) => JSON.stringify(log[at + k]) === op));
}

describe('Resources layer: the Resource tool and selection', () => {
  let store: EditorStore;
  let vis: LayerVisibility;
  let locks: LayerLocking;
  let ord: LayerOrdering;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject(SIZE));
    vis = store as unknown as LayerVisibility;
    locks = store as unknown as LayerLocking;
    ord = store as unknown as LayerOrdering;
  });

  function placeGold(x = 200, y = 200): void {
    store.selectTool('resource');
    store.selectResourceKind('resource-gold');
    store.placeResource({ x, y });
  }

  it('places the chosen resource at its size as one undo step and names it in the status line', () => {
    store.selectTool('resource');
    store.selectResourceKind('resource-gold');
    store.setResourceScale('1.5');
    expect(store.statusText()).toBe('Resource: Gold · Scale 1.5');
    store.placeResource({ x: 120, y: 80 });
    expect(store.project.symbols).toEqual([{ kind: 'resource-gold', x: 120, y: 80, scale: 1.5 }]);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    store.redo();
    expect(store.project.symbols.length).toBe(1);
    // Only resource kinds are accepted, and only by the Resource tool.
    store.selectResourceKind('castle');
    expect(store.activeResourceKind()).toBe('resource-gold');
    store.selectTool('place-symbol');
    store.placeResource({ x: 300, y: 80 });
    expect(store.project.symbols.length).toBe(1);
  });

  it('places nothing while the Resources layer is locked or hidden, and says so in the status line', () => {
    locks.setLayerLocked('resources', true);
    placeGold();
    expect(store.project.symbols).toEqual([]);
    expect(store.statusText()).toContain(' · Resources layer locked');
    locks.setLayerLocked('resources', false);
    vis.setLayerVisible('resources', false);
    placeGold();
    expect(store.project.symbols).toEqual([]);
    expect(store.statusText()).toContain(' · Resources layer hidden');
    vis.setLayerVisible('resources', true);
    placeGold();
    expect(store.project.symbols.length).toBe(1);
  });

  it('lets Select symbol pick the resource drawn in front, and the symbol once Resources is under Symbols', () => {
    store.project.symbols.push(castle(), gold());
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(1);
    expect(ord.moveLayer('resources', 'down')).toBe(true);
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
  });

  it('neither selects nor erases a resource while the Resources layer is hidden', () => {
    store.project.symbols.push(gold());
    vis.setLayerVisible('resources', false);
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 200, y: 200 });
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols).toEqual([gold()]);
  });

  it('erases the item of the layer drawn in front where a castle and a resource overlap, in both orders', () => {
    store.project.symbols.push(castle(), gold());
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols).toEqual([castle()]);
    store.undo();
    expect(ord.moveLayer('resources', 'down')).toBe(true);
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols).toEqual([gold()]);
  });

  it('hit-tests a resource by its round badge, not the whole symbol box', () => {
    store.project.symbols.push(gold());
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 208, y: 207 });
    expect(store.selectedSymbolIndex()).toBe(0);
    store.selectSymbolAt({ x: 225, y: 225 });
    expect(store.selectedSymbolIndex()).toBe(-1);
  });

  it('cannot select, move or delete a locked resource, while the symbols stay editable', () => {
    store.project.symbols.push(gold(100, 100), castle(300, 300));
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 100 });
    expect(locks.setLayerLocked('resources', true)).toBe(true);
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectSymbolAt({ x: 100, y: 100 });
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.dragSymbol({ x: 150, y: 150 });
    expect(store.project.symbols[0]).toEqual(gold(100, 100));
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 100, y: 100 });
    expect(store.project.symbols.length).toBe(2);

    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 300, y: 300 });
    expect(store.selectedSymbolIndex()).toBe(1);
    store.dragSymbol({ x: 320, y: 310 });
    store.endSymbolDrag();
    expect(store.project.symbols[1]).toEqual(castle(320, 310));
    expect(store.deleteSelectedSymbol()).toBe(true);
    expect(store.project.symbols).toEqual([gold(100, 100)]);
  });

  it('keeps resources editable while the Symbols layer is locked or hidden', () => {
    store.project.symbols.push(gold(100, 100), castle(300, 300));
    locks.setLayerLocked('symbols', true);
    vis.setLayerVisible('symbols', false);
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 300, y: 300 });
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectSymbolAt({ x: 100, y: 100 });
    expect(store.selectedSymbolIndex()).toBe(0);
    store.dragSymbol({ x: 130, y: 120 });
    store.endSymbolDrag();
    expect(store.project.symbols[0]).toEqual(gold(130, 120));
    store.undo();
    expect(store.project.symbols[0]).toEqual(gold(100, 100));
  });
});

describe('Resources layer: drawing and export', () => {
  function project(): MapProject {
    const p = createMapProject(SIZE);
    for (let i = 0; i < p.terrain.length; i++) p.terrain[i] = TerrainCode.Land;
    p.symbols.push(castle(100, 100), gold(300, 200));
    p.paths.push({ kind: 'road', width: 4, points: [{ x: 280, y: 150 }, { x: 320, y: 260 }] });
    return p;
  }
  const resourceOps = ops((ctx) => drawSymbols(ctx, [gold(300, 200)], 'coloured'));
  const symbolOps = ops((ctx) => drawSymbols(ctx, [castle(100, 100)], 'coloured'));

  it('draws the resources in their own step above the symbols, and leaves them out when hidden', () => {
    const shown = exportOps(project());
    const symbolsAt = indexOfRun(shown, symbolOps);
    const resourcesAt = indexOfRun(shown, resourceOps);
    expect(symbolsAt).toBeGreaterThan(0);
    expect(resourcesAt).toBeGreaterThan(symbolsAt);

    const hidden = project();
    setProjectLayerHidden(hidden, 'resources', true);
    const without = project();
    without.symbols.pop();
    const hiddenOps = exportOps(hidden);
    expect(indexOfRun(hiddenOps, resourceOps)).toBe(-1);
    expect(indexOfRun(hiddenOps, symbolOps)).toBeGreaterThan(0);
    expect(hiddenOps).toEqual(exportOps(without));
  });

  it('draws the resources below the paths once Resources is moved under Paths', () => {
    const moved = project();
    setProjectLayerOrder(moved, ['labels', 'symbols', 'paths', 'resources', 'regions']);
    const pathOps = ops((ctx) => drawPaths(ctx, moved.paths, 'coloured', moved));
    const log = exportOps(moved);
    expect(indexOfRun(log, resourceOps)).toBeGreaterThanOrEqual(0);
    expect(indexOfRun(log, resourceOps)).toBeLessThan(indexOfRun(log, pathOps));
    const unmoved = exportOps(project());
    expect(indexOfRun(unmoved, resourceOps)).toBeGreaterThan(indexOfRun(unmoved, pathOps));
  });

  it('keeps the compass directly under the topmost other layer, so maps without resources draw as before', () => {
    const plain = project();
    plain.symbols.pop();
    setProjectCompassRose(plain, true);
    // An order from before the Resources layer, with Symbols on top: the compass stays under the symbols.
    setProjectLayerOrder(plain, ['symbols', 'labels', 'paths', 'regions']);
    const compass = ops((ctx) => drawCompassRose(ctx, compassLayout(plain, false)!, 'coloured'));
    const log = exportOps(plain);
    expect(indexOfRun(log, compass)).toBeGreaterThan(0);
    expect(indexOfRun(log, compass)).toBeLessThan(indexOfRun(log, symbolOps));
    expect(plain.settings.layerOrder).toEqual(['symbols', 'labels', 'paths', 'regions']);
  });
});

describe('Resources layer: the project file', () => {
  it('round-trips resources with the layer hidden, locked and moved, and a second save is identical', () => {
    const project = createMapProject(SIZE);
    project.symbols.push(gold(), { kind: 'resource-fish', x: 40, y: 60, scale: 0.75, rotation: 15, name: 'Shoals' });
    setProjectLayerHidden(project, 'resources', true);
    setProjectLayerLocked(project, 'resources', true);
    setProjectLayerOrder(project, ['labels', 'symbols', 'resources', 'paths', 'regions']);
    const text = serializeProject(project);
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.symbols).toEqual(project.symbols);
    expect(parsed.project.settings.hiddenLayers).toEqual(['resources']);
    expect(parsed.project.settings.lockedLayers).toEqual(['resources']);
    expect(parsed.project.settings.layerOrder).toEqual(['labels', 'symbols', 'resources', 'paths', 'regions']);
    expect(serializeProject(parsed.project)).toBe(text);
  });

  it('reads an order without Resources with Resources directly above Symbols, and writes it back unchanged', () => {
    const project = createMapProject(SIZE);
    setProjectLayerOrder(project, ['paths', 'symbols', 'labels', 'regions']);
    const text = serializeProject(project);
    expect(JSON.parse(text).settings.layerOrder).toEqual(['paths', 'symbols', 'labels', 'regions']);
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error);
    const store = new EditorStore();
    store.loadProject(parsed.project);
    expect([...(store as unknown as LayerOrdering).layerOrder()]).toEqual(['paths', 'crests', 'resources', 'symbols', 'labels', 'regions']);
    expect(serializeProject(parsed.project)).toBe(text);
  });

  it('rejects an unknown resource kind like any unknown kind', () => {
    const project = createMapProject(SIZE);
    project.symbols.push(gold());
    const text = serializeProject(project).replace('"resource-gold"', '"resource-unobtanium"');
    const parsed = parseProjectFile(text);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('symbols[0].kind must be a known symbol kind');
  });

  it('lets a legend list a resource kind', () => {
    const legend = (kind: string): unknown => ({
      visible: true, style: 'aged', title: 'Legend', titleFont: 'serif', x: 20, y: 30, width: 200, height: 120,
      entries: [{ kind, label: 'Gold' }],
    });
    expect(legendValidationError(legend('resource-gold'), SIZE) ?? '').not.toContain('kind');
    expect(legendValidationError(legend('resource-unobtanium'), SIZE)).toContain('kind');
  });
});

describe('Resources layer: generation', () => {
  const client: GenerationClient = {
    generate: (request: GenerationClientRequest) => {
      const response = handleGenerationRequest({ id: 1, ...request });
      if (!response.ok) return Promise.reject(new Error(response.error));
      const { id: _id, ok: _ok, ...result } = response;
      return Promise.resolve(result as GenerationResult);
    },
    dispose: () => undefined,
  };
  const OPTIONS = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world', resources: 'some' };
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 1024, height: 768 }));
    store.setGenerationClient(client);
  });

  it('adds the generated resources to the project symbols in the same undo step', async () => {
    expect(await store.generateMapFromDialog(OPTIONS, true)).toBe('applied');
    const resources = store.project.symbols.filter((s) => s.kind.startsWith('resource-'));
    expect(resources.length).toBeGreaterThanOrEqual(8);
    expect(resources.length).toBeLessThanOrEqual(14);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ resources: 'some' }));
    store.undo();
    expect(store.project.symbols).toEqual([]);
  });

  it('is blocked by a locked Resources layer only when it adds resources, like decorations by Symbols', async () => {
    (store as unknown as LayerLocking).setLayerLocked('resources', true);
    expect(await store.generateMapFromDialog(OPTIONS, true)).toBe('locked');
    expect(store.generationMessage()).toBe('Map not generated: the Resources layer is locked.');
    expect(await store.generateMapFromDialog({ ...OPTIONS, resources: 'none' }, true)).toBe('applied');
    expect(store.project.symbols.some((s) => s.kind.startsWith('resource-'))).toBe(false);
  });
});
