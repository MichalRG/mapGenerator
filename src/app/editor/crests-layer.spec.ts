import { TerrainCode } from '../map/catalog';
import { CREST_KINDS } from '../map/crests';
import { setProjectLayerOrder } from '../map/layer-order';
import { setProjectLayerHidden, setProjectLayerLocked } from '../map/layers';
import { legendValidationError } from '../map/map-legend';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { drawSymbol, drawSymbols, type SymbolIconLookup } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { EditorStore, type LayerLocking, type LayerOrdering, type LayerVisibility } from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import { handleGenerationRequest, type GenerationResult } from './generation-protocol';
import { buildMapLayers, drawMapLayers, exportNeedsIcons, type MapLayersContext } from './png-export';

/**
 * The Crests layer (spec-mapgen-crests-layer): ten built-in heraldic crests and imported crests stored in
 * project.symbols, placed with the Crest tool at a size and an opacity, drawn, hidden, locked and ordered
 * with their own layer in the canvas and every export (all of which draw through drawMapLayers), and
 * saved with the optional crest and opacity fields.
 */

const SIZE = { width: 512, height: 384 };
const PNG = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7));
const lion = (x = 200, y = 200, extra: Partial<PlacedSymbol> = {}): PlacedSymbol => ({ kind: 'crest-lion', x, y, scale: 1, ...extra });
const castle = (x = 200, y = 200): PlacedSymbol => ({ kind: 'castle', x, y, scale: 1 });
const gold = (x = 200, y = 200): PlacedSymbol => ({ kind: 'resource-gold', x, y, scale: 1 });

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

function exportOps(project: MapProject, lookup: SymbolIconLookup | null = null): Op[] {
  const { geometry, look } = buildMapLayers(project, 'coloured');
  const { ctx, log } = recorder();
  drawMapLayers(ctx, { project, theme: 'coloured', visibility: null, lookup, loaded: null, geometry, look });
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

describe('Crests layer: the Crest tool, opacity and selection', () => {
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

  function placeLion(x = 200, y = 200): void {
    store.selectTool('crest');
    store.selectCrestKind('crest-lion');
    store.placeCrest({ x, y });
  }

  it('places the chosen crest at its size and opacity as one undo step and names it in the status line', () => {
    store.selectTool('crest');
    store.selectCrestKind('crest-lion');
    store.setCrestScale('1.5');
    store.setCrestOpacity(0.6);
    expect(store.statusText()).toBe('Crest: Lion · Scale 1.5 · Opacity 60%');
    store.placeCrest({ x: 120, y: 80 });
    expect(store.project.symbols).toEqual([{ kind: 'crest-lion', x: 120, y: 80, scale: 1.5, opacity: 0.6 }]);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    store.redo();
    expect(store.project.symbols).toEqual([{ kind: 'crest-lion', x: 120, y: 80, scale: 1.5, opacity: 0.6 }]);
    // Full opacity is not stored; only crest kinds are accepted, and only by the Crest tool.
    store.setCrestOpacity('100');
    expect(store.crestOpacity()).toBe(1);
    store.selectCrestKind('castle');
    store.selectCrestKind('resource-gold');
    expect(store.activeCrestKind()).toBe('crest-lion');
    store.placeCrest({ x: 300, y: 80 });
    expect(store.project.symbols[1]).toEqual({ kind: 'crest-lion', x: 300, y: 80, scale: 1.5 });
    store.selectTool('place-symbol');
    store.placeCrest({ x: 300, y: 200 });
    expect(store.project.symbols.length).toBe(2);
  });

  it('snaps and clamps the opacity of the next crest to 0.1 to 1 in steps of 0.05', () => {
    for (const [input, expected] of [[0.42, 0.4], [0.43, 0.45], [0.01, 0.1], [7, 1], ['0.75', 0.75]] as const) {
      store.setCrestOpacity(input);
      expect(store.crestOpacity(), String(input)).toBe(expected);
    }
    store.setCrestOpacity('');
    store.setCrestOpacity('abc');
    store.setCrestOpacity(Number.NaN);
    expect(store.crestOpacity()).toBe(0.75);
  });

  it('places every built-in crest kind', () => {
    store.selectTool('crest');
    CREST_KINDS.forEach((kind, i) => {
      store.selectCrestKind(kind);
      store.placeCrest({ x: 40 + i * 40, y: 100 });
    });
    expect(store.project.symbols.map((s) => s.kind)).toEqual([...CREST_KINDS]);
  });

  it('edits the opacity of a selected crest as one undo step, and offers it for crests only', () => {
    store.project.symbols.push(castle(400, 300), lion());
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 400, y: 300 });
    expect(store.selectedCrestOpacity()).toBeNull();
    expect(store.setSelectedCrestOpacity(0.4)).toBe(false);
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedCrestOpacity()).toBe(1);
    expect(store.setSelectedCrestOpacity(0.4)).toBe(true);
    expect(store.project.symbols[1]).toEqual(lion(200, 200, { opacity: 0.4 }));
    expect(store.selectedCrestOpacity()).toBe(0.4);
    expect(store.setSelectedCrestOpacity('0.4')).toBe(false);
    expect(store.setSelectedCrestOpacity(1)).toBe(true);
    expect(store.project.symbols[1]).toEqual(lion());
    store.undo();
    expect(store.project.symbols[1]).toEqual(lion(200, 200, { opacity: 0.4 }));
    store.undo();
    expect(store.project.symbols[1]).toEqual(lion());
    store.redo();
    expect(store.project.symbols[1]).toEqual(lion(200, 200, { opacity: 0.4 }));
    expect(store.project.symbols[0]).toEqual(castle(400, 300));
  });

  it('imports a crest: it joins the project icons, becomes the Crest choice and is placed marked as a crest', () => {
    store.selectTool('crest');
    store.setCrestOpacity(0.5);
    const added = store.addIcons(store.project, [{ name: 'House Mine', data: PNG }], 'crest');
    expect(added.length).toBe(1);
    expect(store.icons().map((icon) => icon.name)).toEqual(['House Mine']);
    expect(store.activeCrestIconId()).toBe(added[0].id);
    // The Symbols palette choice is left alone.
    expect(store.activeIconId()).toBeNull();
    expect(store.statusText()).toBe('Crest: House Mine · Scale 1 · Opacity 50%');
    store.placeCrest({ x: 100, y: 100 });
    expect(store.project.symbols).toEqual([{ kind: 'custom', asset: added[0].id, x: 100, y: 100, scale: 1, crest: true, opacity: 0.5 }]);
    expect(store.isIconInUse(added[0].id)).toBe(true);
    // Choosing a built-in crest again places that one.
    store.selectCrestKind('crest-rose');
    expect(store.activeCrestIconId()).toBeNull();
    store.placeCrest({ x: 300, y: 100 });
    expect(store.project.symbols[1].kind).toBe('crest-rose');
    store.selectCrestIcon(added[0].id);
    expect(store.activeCrestIconId()).toBe(added[0].id);
    store.selectCrestIcon('icon-404');
    expect(store.activeCrestIconId()).toBe(added[0].id);
  });

  it('places nothing while the Crests layer is locked or hidden, and says so in the status line', () => {
    locks.setLayerLocked('crests', true);
    placeLion();
    expect(store.project.symbols).toEqual([]);
    expect(store.statusText()).toContain(' · Crests layer locked');
    locks.setLayerLocked('crests', false);
    vis.setLayerVisible('crests', false);
    placeLion();
    expect(store.project.symbols).toEqual([]);
    expect(store.statusText()).toContain(' · Crests layer hidden');
    vis.setLayerVisible('crests', true);
    placeLion();
    expect(store.project.symbols.length).toBe(1);
  });

  it('neither selects, erases nor edits a crest while the Crests layer is hidden or locked', () => {
    store.project.symbols.push(lion(), { kind: 'custom', asset: 'icon-1', x: 400, y: 300, scale: 1, crest: true });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    vis.setLayerVisible('crests', false);
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectSymbolAt({ x: 200, y: 200 });
    store.selectSymbolAt({ x: 400, y: 300 });
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols.length).toBe(2);
    vis.setLayerVisible('crests', true);
    locks.setLayerLocked('crests', true);
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 200, y: 200 });
    expect(store.selectedSymbolIndex()).toBe(-1);
    expect(store.selectedCrestOpacity()).toBeNull();
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 400, y: 300 });
    expect(store.project.symbols.length).toBe(2);
    locks.setLayerLocked('crests', false);
    store.eraseSymbolAt({ x: 400, y: 300 });
    expect(store.project.symbols).toEqual([lion()]);
  });

  it('keeps crests editable while the Symbols and Resources layers are locked or hidden', () => {
    store.project.symbols.push(lion(100, 100), castle(300, 300), gold(300, 100));
    locks.setLayerLocked('symbols', true);
    vis.setLayerVisible('resources', false);
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 300, y: 300 });
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectSymbolAt({ x: 100, y: 100 });
    expect(store.selectedSymbolIndex()).toBe(0);
    store.dragSymbol({ x: 130, y: 120 });
    store.endSymbolDrag();
    expect(store.project.symbols[0]).toEqual(lion(130, 120));
  });

  it('picks the item of the layer drawn in front where a crest, a resource and a castle overlap, in every order', () => {
    store.project.symbols.push(castle(), gold(), lion());
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols).toEqual([castle(), gold()]);
    store.undo();
    expect(ord.moveLayer('crests', 'down')).toBe(true);
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols).toEqual([castle(), lion()]);
    store.undo();
    expect(ord.moveLayer('crests', 'down')).toBe(true);
    expect(ord.moveLayer('crests', 'down')).toBe(true);
    expect(ord.moveLayer('resources', 'down')).toBe(true);
    // Order now: Labels, Symbols, Resources, Paths, Crests, Regions.
    store.eraseSymbolAt({ x: 200, y: 200 });
    expect(store.project.symbols).toEqual([gold(), lion()]);
  });

  it('hit-tests a built-in crest by its shield, not the whole symbol box', () => {
    store.project.symbols.push(lion());
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 218, y: 222 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    store.selectSymbolAt({ x: 226, y: 200 });
    expect(store.selectedSymbolIndex()).toBe(-1);
  });
});

describe('Crests layer: drawing and export', () => {
  function project(): MapProject {
    const p = createMapProject(SIZE);
    for (let i = 0; i < p.terrain.length; i++) p.terrain[i] = TerrainCode.Land;
    p.symbols.push(castle(100, 100), gold(300, 200), lion(250, 150, { opacity: 0.6 }));
    return p;
  }
  const crestOps = ops((ctx) => drawSymbols(ctx, [lion(250, 150, { opacity: 0.6 })], 'coloured'));
  const resourceOps = ops((ctx) => drawSymbols(ctx, [gold(300, 200)], 'coloured'));

  it('draws a crest at its opacity, multiplying every paint and restoring the alpha afterwards', () => {
    expect(crestOps).toContainEqual(['set:globalAlpha', 0.6]);
    expect(crestOps.at(-2)).toEqual(['set:globalAlpha', 1]);
    expect(crestOps.at(-1)).toEqual(['restore']);
    const opaque = ops((ctx) => drawSymbols(ctx, [lion(250, 150)], 'coloured'));
    expect(opaque.some((op) => op[0] === 'set:globalAlpha')).toBe(false);
  });

  it('draws the crests in their own step above the resources, and leaves them out when hidden', () => {
    const shown = exportOps(project());
    const crestsAt = indexOfRun(shown, crestOps);
    expect(crestsAt).toBeGreaterThan(indexOfRun(shown, resourceOps));
    const hidden = project();
    setProjectLayerHidden(hidden, 'crests', true);
    const without = project();
    without.symbols.pop();
    const hiddenOps = exportOps(hidden);
    expect(indexOfRun(hiddenOps, crestOps)).toBe(-1);
    expect(hiddenOps).toEqual(exportOps(without));
  });

  it('draws the crests below the resources once Crests is moved under Resources', () => {
    const moved = project();
    setProjectLayerOrder(moved, ['labels', 'resources', 'crests', 'symbols', 'paths', 'regions']);
    const log = exportOps(moved);
    expect(indexOfRun(log, crestOps)).toBeGreaterThanOrEqual(0);
    expect(indexOfRun(log, crestOps)).toBeLessThan(indexOfRun(log, resourceOps));
  });

  const ICON = { image: { stub: 'imported crest' } as unknown as CanvasImageSource, width: 40, height: 48 };
  const imported = (): PlacedSymbol => ({ kind: 'custom', asset: 'icon-1', x: 150, y: 250, scale: 1, crest: true, opacity: 0.5 });

  it('draws an imported crest at its opacity: alpha set before drawImage and restored after', () => {
    const log = ops((ctx) => drawSymbols(ctx, [imported()], 'coloured', () => ICON));
    const alpha = log.findIndex((op) => op[0] === 'set:globalAlpha' && op[1] === 0.5);
    const image = log.findIndex((op) => op[0] === 'drawImage');
    expect(alpha).toBeGreaterThan(0);
    expect(image).toBeGreaterThan(alpha);
    expect(log[image][1]).toBe(ICON.image);
    expect(log.slice(image + 1)).toEqual([['set:globalAlpha', 1], ['restore']]);
  });

  it('draws an imported crest in the Crests step: left out with Crests hidden, kept with Symbols hidden', () => {
    const withIcon = (): MapProject => {
      const p = project();
      p.assets = [{ id: 'icon-1', name: 'Mine', data: PNG }];
      return p;
    };
    const lookup = (): typeof ICON => ICON;
    const hasImage = (log: Op[]): boolean => log.some((op) => op[0] === 'drawImage' && op[1] === ICON.image);
    const hidden = withIcon();
    hidden.symbols.push(imported());
    setProjectLayerHidden(hidden, 'crests', true);
    const without = withIcon();
    setProjectLayerHidden(without, 'crests', true);
    expect(exportOps(hidden, lookup)).toEqual(exportOps(without, lookup));
    const symbolsHidden = withIcon();
    symbolsHidden.symbols.push(imported());
    setProjectLayerHidden(symbolsHidden, 'symbols', true);
    expect(hasImage(exportOps(symbolsHidden, lookup))).toBe(true);
  });

  it('draws every crest in greys in Monochrome, with at least three tones each', () => {
    for (const kind of CREST_KINDS) {
      const colours = new Set<string>();
      for (const op of ops((ctx) => drawSymbol(ctx, { kind, x: 32, y: 32, scale: 1 }, 'monochrome'))) {
        if (op[0] !== 'set:fillStyle' && op[0] !== 'set:strokeStyle') continue;
        const value = String(op[1]).toLowerCase();
        const channels = value.startsWith('#')
          ? [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16))
          : value.replace(/[^\d,.]/g, '').split(',').slice(0, 3).map(Number);
        expect(channels.length, `${kind} ${value}`).toBe(3);
        expect(channels[0] === channels[1] && channels[1] === channels[2], `${kind} ${value} is grey`).toBe(true);
        colours.add(channels.join());
      }
      expect(colours.size, kind).toBeGreaterThanOrEqual(3);
    }
  });

  it('loads imported icons for an imported crest on a shown layer, even with Symbols hidden', () => {
    const p = createMapProject(SIZE);
    p.assets = [{ id: 'icon-1', name: 'Mine', data: PNG }];
    p.symbols.push({ kind: 'custom', asset: 'icon-1', x: 10, y: 10, scale: 1, crest: true });
    setProjectLayerHidden(p, 'symbols', true);
    expect(exportNeedsIcons(p)).toBe(true);
    setProjectLayerHidden(p, 'crests', true);
    expect(exportNeedsIcons(p)).toBe(false);
    p.symbols[0] = { kind: 'custom', asset: 'icon-1', x: 10, y: 10, scale: 1 };
    expect(exportNeedsIcons(p)).toBe(false);
    setProjectLayerHidden(p, 'symbols', false);
    expect(exportNeedsIcons(p)).toBe(true);
  });
});

describe('Crests layer: the project file', () => {
  function withIcon(): MapProject {
    const project = createMapProject(SIZE);
    project.assets = [{ id: 'icon-1', name: 'Mine', data: PNG }];
    return project;
  }

  it('round-trips crests, imported crests and opacity with the layer hidden, locked and moved, and a second save is identical', () => {
    const project = withIcon();
    project.symbols.push(
      lion(200, 200, { opacity: 0.35, name: 'House Leo' }),
      { kind: 'crest-anchor', x: 40, y: 60, scale: 0.75, rotation: 15, mirror: true },
      { kind: 'custom', asset: 'icon-1', x: 300, y: 100, scale: 1.2, crest: true, opacity: 0.8 },
      { kind: 'custom', asset: 'icon-1', x: 320, y: 120, scale: 1 },
    );
    setProjectLayerHidden(project, 'crests', true);
    setProjectLayerLocked(project, 'crests', true);
    setProjectLayerOrder(project, ['labels', 'resources', 'symbols', 'crests', 'paths', 'regions']);
    const text = serializeProject(project);
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.symbols).toEqual(project.symbols);
    expect(parsed.project.settings.hiddenLayers).toEqual(['crests']);
    expect(parsed.project.settings.lockedLayers).toEqual(['crests']);
    // Stored compact: Resources still sits directly above Symbols.
    expect(parsed.project.settings.layerOrder).toEqual(['labels', 'symbols', 'crests', 'paths', 'regions']);
    expect(serializeProject(parsed.project)).toBe(text);
  });

  it('reads an order without Crests with Crests directly above Resources, and writes it back unchanged', () => {
    for (const stored of [['paths', 'symbols', 'labels', 'regions'], ['resources', 'paths', 'symbols', 'labels', 'regions']]) {
      const project = createMapProject(SIZE);
      setProjectLayerOrder(project, stored);
      const text = serializeProject(project);
      expect(JSON.parse(text).settings.layerOrder).toEqual(stored);
      const parsed = parseProjectFile(text);
      if (!parsed.ok) throw new Error(parsed.error);
      const store = new EditorStore();
      store.loadProject(parsed.project);
      const order = [...(store as unknown as LayerOrdering).layerOrder()];
      expect(order[order.indexOf('crests') + 1]).toBe('resources');
      expect(order[order.indexOf('resources') + 1]).toBe(stored.includes('resources') ? 'paths' : 'symbols');
      expect(serializeProject(parsed.project)).toBe(text);
    }
  });

  it('rejects an out-of-range or off-step opacity, an opacity on a non-crest, and a misplaced crest field', () => {
    // File records: an imported image is written with asset and without kind.
    const cases: [object, string][] = [
      [lion(200, 200, { opacity: 1.5 }), 'symbols[0].opacity must be a number from 0.1 to 1'],
      [lion(200, 200, { opacity: 0.05 }), 'symbols[0].opacity must be a number from 0.1 to 1'],
      [lion(200, 200, { opacity: 0.33 }), 'symbols[0].opacity must be a number from 0.1 to 1'],
      [{ kind: 'mountain', x: 10, y: 10, scale: 1, opacity: 0.5 }, 'symbols[0].opacity is valid only on a crest'],
      [{ asset: 'icon-1', x: 10, y: 10, scale: 1, opacity: 0.5 }, 'symbols[0].opacity is valid only on a crest'],
      [lion(200, 200, { crest: true }), 'symbols[0].crest is valid only on an imported image'],
      [{ asset: 'icon-1', x: 10, y: 10, scale: 1, crest: false }, 'symbols[0].crest must be true'],
    ];
    for (const [symbol, error] of cases) {
      const project = withIcon();
      const text = serializeProject(project).replace('"symbols":[]', `"symbols":[${JSON.stringify(symbol)}]`);
      expect(text).toContain(JSON.stringify(symbol));
      const parsed = parseProjectFile(text);
      expect(parsed.ok, error).toBe(false);
      if (!parsed.ok) expect(parsed.error).toContain(error);
    }
    // Anchor: a valid crest in the same position is accepted, and an explicit opacity of 1 is dropped.
    const crests = [lion(200, 200, { opacity: 1 }), { asset: 'icon-1', x: 10, y: 10, scale: 1, crest: true, opacity: 0.25 }];
    const text = serializeProject(withIcon()).replace('"symbols":[]', `"symbols":${JSON.stringify(crests)}`);
    const parsed = parseProjectFile(text);
    expect(parsed.ok && parsed.project.symbols).toEqual([lion(), { kind: 'custom', asset: 'icon-1', x: 10, y: 10, scale: 1, crest: true, opacity: 0.25 }]);
  });

  it('rejects a version 2 file that names the Crests layer, like Regions and Resources', () => {
    for (const key of ['hiddenLayers', 'lockedLayers', 'layerOrder'] as const) {
      const file = {
        format: 'fantasy-map-generator/project', version: 2,
        width: 4, height: 4, cellSize: 4, columns: 1, rows: 1, terrain: 'AA==', biome: 'AA==',
        symbols: [], paths: [], labels: [],
        settings: { name: 'Old Realm', [key]: key === 'layerOrder' ? ['crests', 'paths', 'symbols', 'labels'] : ['crests'] },
      };
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok, key).toBe(false);
      if (!result.ok) expect(result.error).toContain(`settings.${key}[0] must be one of labels, symbols, paths`);
    }
  });

  it('lets a legend list a crest kind', () => {
    const legend = (kind: string): unknown => ({
      visible: true, style: 'aged', title: 'Legend', titleFont: 'serif', x: 20, y: 30, width: 200, height: 120,
      entries: [{ kind, label: 'House Leo' }],
    });
    expect(legendValidationError(legend('crest-lion'), SIZE) ?? '').not.toContain('kind');
    expect(legendValidationError(legend('crest-unicorn'), SIZE)).toContain('kind');
  });
});

describe('Crests layer: generation', () => {
  const client: GenerationClient = {
    generate: (request: GenerationClientRequest) => {
      const response = handleGenerationRequest({ id: 1, ...request });
      if (!response.ok) return Promise.reject(new Error(response.error));
      const { id: _id, ok: _ok, ...result } = response;
      return Promise.resolve(result as GenerationResult);
    },
    dispose: () => undefined,
  };
  const OPTIONS = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world', crests: true };
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 1024, height: 768 }));
    store.setGenerationClient(client);
  });

  it('adds 3 to 6 crests by the largest settlements to the project symbols in the same undo step', async () => {
    expect(await store.generateMapFromDialog(OPTIONS, true)).toBe('applied');
    const crests = store.project.symbols.filter((s) => s.kind.startsWith('crest-'));
    expect(crests.length).toBeGreaterThanOrEqual(3);
    expect(crests.length).toBeLessThanOrEqual(6);
    expect(new Set(crests.map((c) => c.kind)).size).toBe(crests.length);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ crests: 'cities' }));
    store.undo();
    expect(store.project.symbols).toEqual([]);
  });

  it('is blocked by a locked Crests layer only when it adds crests', async () => {
    (store as unknown as LayerLocking).setLayerLocked('crests', true);
    expect(await store.generateMapFromDialog(OPTIONS, true)).toBe('locked');
    expect(store.generationMessage()).toBe('Map not generated: the Crests layer is locked.');
    expect(await store.generateMapFromDialog({ ...OPTIONS, crests: false }, true)).toBe('applied');
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
  });

  it('places no crest with the Classic generator or without settlements, and reports no error', async () => {
    expect(await store.generateMapFromDialog({ ...OPTIONS, generator: 'classic' }, true)).toBe('applied');
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
    expect(await store.generateMapFromDialog({ ...OPTIONS, settlements: 'none' }, true)).toBe('applied');
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
  });
});
