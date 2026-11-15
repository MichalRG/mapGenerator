import type { Subscription } from 'rxjs';
import { createMapProject, type CellRect, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import {
  DEFAULT_SYMBOL_KIND,
  MAX_SYMBOLS,
  SYMBOL_CATALOG,
  normalizeSymbolScale,
  type PlacedSymbol,
} from '../map/symbols';
import { EditorStore } from './editor-store';
import { SYMBOL_TOOLS, TOOLS, type ToolId } from './tools';

/** Symbols are centred; every box is 64 map units at scale 1, so these are far apart. */
const A: PlacedSymbol = { kind: 'castle', x: 500, y: 500, scale: 1 };
const B: PlacedSymbol = { kind: 'tower', x: 1000, y: 1000, scale: 1 };
const C: PlacedSymbol = { kind: 'village', x: 1500, y: 1500, scale: 1 };

interface Snapshot {
  symbols: PlacedSymbol[];
  selected: number;
}

interface Watch {
  /** One snapshot per symbolsChanged emission, taken inside the subscriber. */
  symbols: Snapshot[];
  regions: CellRect[];
  replaced: number;
}

describe('EditorStore symbol editing', () => {
  let store: EditorStore;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  function watch(): Watch {
    const w: Watch = { symbols: [], regions: [], replaced: 0 };
    subscriptions.push(
      store.symbolsChanged.subscribe(() =>
        w.symbols.push({
          symbols: store.project.symbols.map((s) => ({ ...s })),
          selected: store.selectedSymbolIndex(),
        }),
      ),
      store.regionChanged.subscribe((rect) => w.regions.push(rect)),
      store.projectReplaced.subscribe(() => w.replaced++),
    );
    return w;
  }

  function seed(...symbols: PlacedSymbol[]): void {
    store.project.symbols.push(...symbols.map((s) => ({ ...s })));
  }

  function listed(): PlacedSymbol[] {
    return store.project.symbols.map((s) => ({ ...s }));
  }

  /** Selects the symbol under p with the Select symbol tool. */
  function select(p: { x: number; y: number }): void {
    store.selectTool('select-symbol');
    store.selectSymbolAt(p);
  }

  function paint(x: number, y: number): void {
    store.selectTool('land');
    store.beginStroke({ x, y });
    store.endStroke();
  }

  function rasters(): { terrain: Uint8Array; biome: Uint8Array } {
    return { terrain: store.project.terrain.slice(), biome: store.project.biome.slice() };
  }

  function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  function expectRasters(expected: { terrain: Uint8Array; biome: Uint8Array }): void {
    expect(sameBytes(store.project.terrain, expected.terrain), 'terrain raster').toBe(true);
    expect(sameBytes(store.project.biome, expected.biome), 'biome raster').toBe(true);
  }

  function undoAll(): void {
    while (store.canUndo()) store.undo();
  }

  describe('tool selection', () => {
    it('selects every symbol tool and exposes the same SYMBOL_TOOLS object as activeTool', () => {
      for (const tool of SYMBOL_TOOLS) {
        store.selectTool(tool.id);
        expect(store.activeToolId()).toBe(tool.id);
        expect(store.activeTool()).toBe(tool);
      }
    });

    it('still selects every TOOLS entry after a symbol tool was active', () => {
      store.selectTool('erase-symbol');
      for (const tool of TOOLS) {
        store.selectTool(tool.id);
        expect(store.activeToolId()).toBe(tool.id);
        expect(store.activeTool()).toBe(tool);
      }
    });

    it('ignores ids that are in neither tool list and changes nothing', () => {
      seed(A);
      select({ x: 500, y: 500 });
      const w = watch();
      for (const bad of ['bogus', '', 'toString', '__proto__', 'constructor', undefined, null, 5, {}]) {
        expect(() => store.selectTool(bad as unknown as ToolId)).not.toThrow();
      }
      expect(store.activeToolId()).toBe('select-symbol');
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(w.symbols.length).toBe(0);
      expect(listed()).toEqual([A]);
    });

    it('leaves rasters, symbols and history unchanged when any tool is selected with no drag active', () => {
      paint(1000, 1000);
      store.undo();
      seed(A, B);
      const before = rasters();
      const w = watch();
      for (const tool of [...TOOLS, ...SYMBOL_TOOLS]) {
        store.selectTool(tool.id);
        expectRasters(before);
        expect(listed()).toEqual([A, B]);
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(true);
      }
      expect(w.regions.length).toBe(0);
      expect(w.symbols.length).toBe(0);
    });
  });

  describe('status text', () => {
    it('reads Place symbol with the default kind label and scale', () => {
      store.selectTool('place-symbol');
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 1');
    });

    it('formats the snapped scale with String()', () => {
      store.selectTool('place-symbol');
      store.setSymbolScale(0.1);
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 0.25');
      store.setSymbolScale(1.37);
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 1.35');
      store.setSymbolScale(2);
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 2');
      store.setSymbolScale(9);
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 4');
    });

    it('shows the label of the active catalog kind for every kind', () => {
      store.selectTool('place-symbol');
      for (const entry of SYMBOL_CATALOG) {
        store.selectSymbolKind(entry.kind);
        expect(store.statusText()).toBe(`Place symbol: ${entry.label} · Scale 1`);
      }
    });

    it('uses a single space, U+00B7 and a single space as the separator', () => {
      store.selectTool('place-symbol');
      expect(store.statusText()).toContain(' · Scale ');
    });

    it('reads Select symbol and Erase symbol for those tools', () => {
      store.selectTool('select-symbol');
      expect(store.statusText()).toBe('Select symbol');
      store.selectTool('erase-symbol');
      expect(store.statusText()).toBe('Erase symbol');
    });

    it('keeps the Pan, terrain and biome status texts', () => {
      expect(store.statusText()).toBe('Terrain brush: Land · Size 32');
      store.selectTool('pan');
      expect(store.statusText()).toBe('Pan');
      store.selectTool('forest');
      expect(store.statusText()).toBe('Biome brush: Forest · Size 32');
      store.selectTool('water');
      expect(store.statusText()).toBe('Terrain brush: Water · Size 32');
    });
  });

  describe('symbol settings', () => {
    it('defaults the kind to the first catalog kind, mountain', () => {
      expect(store.activeSymbolKind()).toBe('mountain');
      expect(store.activeSymbolKind()).toBe(SYMBOL_CATALOG[0].kind);
      expect(store.activeSymbolKind()).toBe(DEFAULT_SYMBOL_KIND);
    });

    it('selects every catalog kind', () => {
      for (const entry of SYMBOL_CATALOG) {
        store.selectSymbolKind(entry.kind);
        expect(store.activeSymbolKind()).toBe(entry.kind);
      }
    });

    it('ignores unknown kinds without throwing', () => {
      store.selectSymbolKind('castle');
      for (const bad of ['dragon', '', 'toString', '__proto__', 'constructor', null, undefined, 3, {}]) {
        expect(() => store.selectSymbolKind(bad)).not.toThrow();
        expect(store.activeSymbolKind()).toBe('castle');
      }
    });

    it('defaults the scale to 1', () => {
      expect(store.symbolScale()).toBe(1);
    });

    it('snaps scales to 0.05 and clamps them to 0.25 to 4 without float noise', () => {
      const cases: [unknown, number][] = [
        [1.37, 1.35],
        ['2.02', 2],
        [0.1, 0.25],
        [9, 4],
        [0.25, 0.25],
        [4, 4],
        ['3.3', 3.3],
        [-5, 0.25],
        [0.3, 0.3],
        [1.05, 1.05],
        [0.7, 0.7],
      ];
      for (const [input, expected] of cases) {
        const fresh = new EditorStore();
        fresh.setSymbolScale(input);
        expect(fresh.symbolScale(), String(input)).toBe(expected);
      }
    });

    it('rounds an exact half step the way normalizeSymbolScale does', () => {
      store.setSymbolScale(1.375);
      expect(store.symbolScale()).toBe(normalizeSymbolScale(1.375, 1));
      expect([1.35, 1.4]).toContain(store.symbolScale());
    });

    it('keeps the previous scale for blank, non-numeric and non-finite input', () => {
      store.setSymbolScale(2);
      const rejected: unknown[] = [
        '',
        '   ',
        null,
        undefined,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        'abc',
        {},
        [],
        true,
        false,
      ];
      for (const bad of rejected) {
        expect(() => store.setSymbolScale(bad)).not.toThrow();
        expect(store.symbolScale()).toBe(2);
      }
    });

    it('creates no history entry and emits nothing for kind and scale changes', () => {
      const w = watch();
      store.selectSymbolKind('camp');
      store.setSymbolScale(3);
      store.setSymbolScale('');
      store.selectSymbolKind('dragon');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(w.symbols.length).toBe(0);
      expect(w.regions.length).toBe(0);
    });

    it('does not put the kind or the scale into the serialized project', () => {
      const before = serializeProject(store.project);
      store.selectSymbolKind('ruins');
      store.setSymbolScale(3.5);
      expect(serializeProject(store.project)).toBe(before);
    });

    it('keeps the kind and the scale across newProject', () => {
      store.selectSymbolKind('tower');
      store.setSymbolScale(2.5);
      store.newProject();
      expect(store.activeSymbolKind()).toBe('tower');
      expect(store.symbolScale()).toBe(2.5);
    });

    it('keeps the kind and the scale across a successful loadProject', () => {
      store.selectSymbolKind('port');
      store.setSymbolScale(0.5);
      store.loadProject(createMapProject({ width: 800, height: 600 }));
      expect(store.activeSymbolKind()).toBe('port');
      expect(store.symbolScale()).toBe(0.5);
    });
  });

  describe('placing', () => {
    it('appends exactly {kind, x, y, scale} with the active kind and scale', () => {
      store.selectSymbolKind('city');
      store.setSymbolScale(1.5);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300.5, y: 400.25 });
      expect(store.project.symbols).toEqual([{ kind: 'city', x: 300.5, y: 400.25, scale: 1.5 }]);
      expect(Object.keys(store.project.symbols[0]).sort()).toEqual(['kind', 'scale', 'x', 'y']);
    });

    it('pushes one undo entry and keeps stacking placements in order', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 100, y: 100 });
      store.selectSymbolKind('camp');
      store.placeSymbol({ x: 900, y: 900 });
      expect(store.canUndo()).toBe(true);
      expect(listed().map((s) => s.kind)).toEqual(['mountain', 'camp']);

      store.undo();
      expect(listed()).toEqual([{ kind: 'mountain', x: 100, y: 100, scale: 1 }]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('clears the redo history', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 100, y: 100 });
      store.undo();
      expect(store.canRedo()).toBe(true);
      store.placeSymbol({ x: 200, y: 200 });
      expect(store.canRedo()).toBe(false);
    });

    it('emits symbolsChanged once, after the symbol is already in project.symbols', () => {
      store.selectTool('place-symbol');
      const w = watch();
      store.placeSymbol({ x: 120, y: 340 });
      expect(w.symbols.length).toBe(1);
      expect(w.symbols[0].symbols).toEqual([{ kind: 'mountain', x: 120, y: 340, scale: 1 }]);
    });

    it('accepts points on the map edges', () => {
      store.selectTool('place-symbol');
      const { width, height } = store.project;
      for (const p of [
        { x: 0, y: 0 },
        { x: width, y: height },
        { x: width, y: 0 },
        { x: 0, y: height },
      ]) {
        store.placeSymbol(p);
      }
      expect(store.project.symbols.length).toBe(4);
    });

    it('ignores points outside the map', () => {
      store.selectTool('place-symbol');
      const { width, height } = store.project;
      const w = watch();
      for (const p of [
        { x: -1, y: 10 },
        { x: 10, y: -0.5 },
        { x: width + 1, y: 10 },
        { x: 10, y: height + 0.5 },
      ]) {
        store.placeSymbol(p);
      }
      expect(store.project.symbols.length).toBe(0);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('ignores non-finite points', () => {
      store.selectTool('place-symbol');
      const w = watch();
      for (const p of [
        { x: Number.NaN, y: 10 },
        { x: 10, y: Number.NaN },
        { x: Number.POSITIVE_INFINITY, y: 10 },
        { x: 10, y: Number.NEGATIVE_INFINITY },
      ]) {
        expect(() => store.placeSymbol(p)).not.toThrow();
      }
      expect(store.project.symbols.length).toBe(0);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('places nothing once the project holds MAX_SYMBOLS symbols', () => {
      expect(MAX_SYMBOLS).toBe(10000);
      for (let i = 0; i < MAX_SYMBOLS; i++) store.project.symbols.push({ kind: 'mountain', x: 1, y: 1, scale: 1 });
      store.selectTool('place-symbol');
      const w = watch();
      store.placeSymbol({ x: 500, y: 500 });
      expect(store.project.symbols.length).toBe(MAX_SYMBOLS);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('still places the last symbol that fits under MAX_SYMBOLS', () => {
      for (let i = 0; i < MAX_SYMBOLS - 1; i++) store.project.symbols.push({ kind: 'mountain', x: 1, y: 1, scale: 1 });
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 500, y: 500 });
      expect(store.project.symbols.length).toBe(MAX_SYMBOLS);
      expect(store.canUndo()).toBe(true);
    });

    it('does nothing unless Place symbol is the active tool', () => {
      const w = watch();
      for (const id of ['land', 'pan', 'forest', 'select-symbol', 'erase-symbol'] as const) {
        store.selectTool(id);
        store.placeSymbol({ x: 500, y: 500 });
      }
      expect(store.project.symbols.length).toBe(0);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('never changes the rasters and never emits regionChanged', () => {
      paint(1000, 1000);
      const before = rasters();
      store.selectTool('place-symbol');
      const w = watch();
      store.placeSymbol({ x: 1000, y: 1000 });
      expectRasters(before);
      expect(w.regions.length).toBe(0);
    });

    it('does not move anything when dragSymbol follows a placement', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 500, y: 500 });
      const w = watch();
      store.dragSymbol({ x: 700, y: 700 });
      store.endSymbolDrag();
      expect(listed()).toEqual([{ kind: 'mountain', x: 500, y: 500, scale: 1 }]);
      expect(w.symbols.length).toBe(0);
      store.undo();
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('selecting and moving', () => {
    it('selects the topmost symbol under the pointer', () => {
      seed({ ...A }, { ...A, x: 510, y: 510, kind: 'tower' });
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 505, y: 505 });
      expect(store.selectedSymbolIndex()).toBe(1);
      store.selectSymbolAt({ x: 470, y: 470 });
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('deselects on empty map and starts with no selection', () => {
      seed(A);
      expect(store.selectedSymbolIndex()).toBe(-1);
      select({ x: 500, y: 500 });
      expect(store.selectedSymbolIndex()).toBe(0);
      store.selectSymbolAt({ x: 1800, y: 100 });
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('emits symbolsChanged only when the selection changes', () => {
      seed(A, B);
      store.selectTool('select-symbol');
      const w = watch();
      store.selectSymbolAt({ x: 500, y: 500 });
      expect(w.symbols.length).toBe(1);
      expect(w.symbols[0].selected).toBe(0);
      store.selectSymbolAt({ x: 505, y: 495 });
      expect(w.symbols.length).toBe(1);
      store.selectSymbolAt({ x: 1000, y: 1000 });
      expect(w.symbols.length).toBe(2);
      expect(w.symbols[1].selected).toBe(1);
      store.selectSymbolAt({ x: 1800, y: 100 });
      expect(w.symbols.length).toBe(3);
      expect(w.symbols[2].selected).toBe(-1);
      store.selectSymbolAt({ x: 1700, y: 100 });
      expect(w.symbols.length).toBe(3);
    });

    it('does nothing with any other tool active', () => {
      seed(A);
      const w = watch();
      for (const id of ['land', 'pan', 'place-symbol', 'erase-symbol'] as const) {
        store.selectTool(id);
        store.selectSymbolAt({ x: 500, y: 500 });
        store.dragSymbol({ x: 600, y: 600 });
        store.endSymbolDrag();
      }
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('moves the symbol by the pointer delta and keeps the grab offset', () => {
      seed(A);
      select({ x: 510, y: 520 });
      store.dragSymbol({ x: 610, y: 620 });
      expect(listed()).toEqual([{ ...A, x: 600, y: 600 }]);
      // Each call is measured from the press, not from the previous call.
      store.dragSymbol({ x: 530, y: 500 });
      expect(listed()).toEqual([{ ...A, x: 520, y: 480 }]);
      store.dragSymbol({ x: 510, y: 520 });
      expect(listed()).toEqual([A]);
    });

    it('emits symbolsChanged for every drag step with project.symbols already updated', () => {
      seed(A);
      select({ x: 500, y: 500 });
      const w = watch();
      store.dragSymbol({ x: 510, y: 500 });
      store.dragSymbol({ x: 520, y: 500 });
      store.dragSymbol({ x: 530, y: 500 });
      expect(w.symbols.map((s) => s.symbols[0].x)).toEqual([510, 520, 530]);
      expect(w.symbols.every((s) => s.selected === 0)).toBe(true);
    });

    it('clamps the centre to the map bounds', () => {
      seed(A);
      select({ x: 500, y: 500 });
      const { width, height } = store.project;
      store.dragSymbol({ x: -5000, y: 99999 });
      expect(listed()).toEqual([{ ...A, x: 0, y: height }]);
      store.dragSymbol({ x: 99999, y: -5000 });
      expect(listed()).toEqual([{ ...A, x: width, y: 0 }]);
      store.dragSymbol({ x: 500, y: 500 });
      expect(listed()).toEqual([A]);
    });

    it('moves nothing and emits nothing when no drag is active', () => {
      seed(A);
      store.selectTool('select-symbol');
      const w = watch();
      store.dragSymbol({ x: 700, y: 700 });
      store.endSymbolDrag();
      // A press on empty map starts no drag either.
      store.selectSymbolAt({ x: 1800, y: 100 });
      const count = w.symbols.length;
      store.dragSymbol({ x: 700, y: 700 });
      store.endSymbolDrag();
      expect(w.symbols.length).toBe(count);
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores a non-finite drag point', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 600 });
      expect(() => store.dragSymbol({ x: Number.NaN, y: 10 })).not.toThrow();
      expect(listed()).toEqual([{ ...A, x: 600, y: 600 }]);
    });

    it('pushes exactly one move entry on release, and undo and redo restore the positions', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 550, y: 520 });
      store.dragSymbol({ x: 600, y: 650 });
      expect(store.canUndo()).toBe(false);
      store.endSymbolDrag();
      expect(store.canUndo()).toBe(true);
      expect(listed()).toEqual([{ ...A, x: 600, y: 650 }]);

      store.undo();
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);

      store.redo();
      expect(listed()).toEqual([{ ...A, x: 600, y: 650 }]);
      expect(store.canRedo()).toBe(false);
    });

    it('ends a drag only once', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 600 });
      store.endSymbolDrag();
      store.endSymbolDrag();
      store.undo();
      expect(store.canUndo()).toBe(false);
      expect(listed()).toEqual([A]);
    });

    it('adds no history for a click without movement', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.endSymbolDrag();
      expect(store.canUndo()).toBe(false);
    });

    it('adds no history when the drag returns to the start', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 900, y: 900 });
      store.dragSymbol({ x: 500, y: 500 });
      store.endSymbolDrag();
      expect(store.canUndo()).toBe(false);
      expect(listed()).toEqual([A]);
    });

    it('moves only the topmost symbol under an overlap', () => {
      seed(A, { ...A, kind: 'tower' });
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 600 });
      store.endSymbolDrag();
      expect(listed()).toEqual([A, { ...A, kind: 'tower', x: 600, y: 600 }]);
    });

    it('ends a moved drag like a release when another tool is selected', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 650 });
      store.selectTool('pan');
      expect(store.canUndo()).toBe(true);
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(listed()).toEqual([{ ...A, x: 600, y: 650 }]);
      store.undo();
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
    });

    it('ends a moved drag when undo runs, so the undo reverts that move', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 650 });
      store.undo();
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      expect(store.selectedSymbolIndex()).toBe(-1);
      store.redo();
      expect(listed()).toEqual([{ ...A, x: 600, y: 650 }]);
    });

    it('ends a moved drag when redo runs, committing the move', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 650 });
      store.redo();
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
      expect(listed()).toEqual([{ ...A, x: 600, y: 650 }]);
      store.undo();
      expect(listed()).toEqual([A]);
    });

    it('discards a drag on newProject: nothing reaches the new history', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 650 });
      store.newProject();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      const w = watch();
      store.dragSymbol({ x: 700, y: 700 });
      store.endSymbolDrag();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('discards a drag on loadProject: the loaded symbol stays where it was loaded', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 650 });
      const loaded = createMapProject({ width: 1000, height: 1000 });
      loaded.symbols.push({ ...C, x: 300, y: 300 });
      store.loadProject(loaded);
      expect(store.canUndo()).toBe(false);
      store.dragSymbol({ x: 800, y: 800 });
      store.endSymbolDrag();
      expect(listed()).toEqual([{ ...C, x: 300, y: 300 }]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('erasing', () => {
    it('removes the topmost symbol under the pointer as one undo entry', () => {
      seed(A, { ...A, kind: 'tower' });
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 505, y: 505 });
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(listed()).toEqual([A, { ...A, kind: 'tower' }]);
      expect(store.canUndo()).toBe(false);
    });

    it('emits symbolsChanged once, after the symbol is gone', () => {
      seed(A, B);
      store.selectTool('erase-symbol');
      const w = watch();
      store.eraseSymbolAt({ x: 1000, y: 1000 });
      expect(w.symbols.length).toBe(1);
      expect(w.symbols[0].symbols).toEqual([A]);
    });

    it('removes nothing on empty map, for a non-finite point or with another tool', () => {
      seed(A);
      store.selectTool('erase-symbol');
      const w = watch();
      store.eraseSymbolAt({ x: 1800, y: 100 });
      store.eraseSymbolAt({ x: Number.NaN, y: 500 });
      store.eraseSymbolAt({ x: 500, y: Number.POSITIVE_INFINITY });
      for (const id of ['land', 'pan', 'place-symbol', 'select-symbol'] as const) {
        store.selectTool(id);
        store.eraseSymbolAt({ x: 500, y: 500 });
      }
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('reinserts the erased symbol at its index on undo and removes it again on redo', () => {
      seed(A, B, C);
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 1000, y: 1000 });
      expect(listed()).toEqual([A, C]);
      store.undo();
      expect(listed()).toEqual([A, B, C]);
      store.redo();
      expect(listed()).toEqual([A, C]);
      store.undo();
      expect(listed()).toEqual([A, B, C]);
    });

    it('is not affected by later mutations of the erased object', () => {
      seed(A, B, C);
      const erased = store.project.symbols[1];
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 1000, y: 1000 });
      erased.x = 9;
      erased.y = 9;
      erased.kind = 'camp';
      erased.scale = 4;
      store.undo();
      expect(listed()).toEqual([A, B, C]);
    });

    it('erases nothing further when dragSymbol follows the erase', () => {
      seed(A, B);
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 500, y: 500 });
      store.dragSymbol({ x: 1000, y: 1000 });
      store.endSymbolDrag();
      expect(listed()).toEqual([B]);
    });
  });

  describe('deleting the selected symbol', () => {
    it('returns false and changes nothing without Select symbol or without a selection', () => {
      seed(A);
      const w = watch();
      store.selectTool('select-symbol');
      expect(store.deleteSelectedSymbol()).toBe(false);
      for (const id of ['land', 'pan', 'place-symbol', 'erase-symbol'] as const) {
        store.selectTool(id);
        expect(store.deleteSelectedSymbol()).toBe(false);
      }
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
      expect(w.symbols.length).toBe(0);
    });

    it('removes the selected symbol as one undo entry and clears the selection', () => {
      seed(A, B, C);
      select({ x: 1000, y: 1000 });
      expect(store.selectedSymbolIndex()).toBe(1);
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(listed()).toEqual([A, C]);
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.canUndo()).toBe(true);

      store.undo();
      expect(listed()).toEqual([A, B, C]);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(listed()).toEqual([A, C]);
    });

    it('emits symbolsChanged once with the symbol gone and the selection cleared', () => {
      seed(A, B);
      select({ x: 500, y: 500 });
      const w = watch();
      store.deleteSelectedSymbol();
      expect(w.symbols.length).toBe(1);
      expect(w.symbols[0]).toEqual({ symbols: [B], selected: -1 });
    });

    it('deletes nothing a second time', () => {
      seed(A, B);
      select({ x: 500, y: 500 });
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(store.deleteSelectedSymbol()).toBe(false);
      expect(listed()).toEqual([B]);
    });

    it('ends a moved drag first, so undo reverts the delete and then the move', () => {
      seed(A, B);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 650 });
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(listed()).toEqual([B]);

      store.undo();
      expect(listed()).toEqual([{ ...A, x: 600, y: 650 }, B]);
      store.undo();
      expect(listed()).toEqual([A, B]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('one shared history', () => {
    it('undoes and redoes strokes and symbol entries in strict order', () => {
      const start = rasters();
      paint(1000, 1000);
      const afterA = rasters();
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      const placed: PlacedSymbol = { kind: 'mountain', x: 300, y: 300, scale: 1 };
      paint(200, 200);
      const afterB = rasters();

      store.undo();
      expectRasters(afterA);
      expect(listed()).toEqual([placed]);
      store.undo();
      expectRasters(afterA);
      expect(listed()).toEqual([]);
      store.undo();
      expectRasters(start);
      expect(listed()).toEqual([]);
      expect(store.canUndo()).toBe(false);

      store.redo();
      expectRasters(afterA);
      expect(listed()).toEqual([]);
      store.redo();
      expectRasters(afterA);
      expect(listed()).toEqual([placed]);
      store.redo();
      expectRasters(afterB);
      expect(listed()).toEqual([placed]);
      expect(store.canRedo()).toBe(false);
    });

    it('clears the redo history when any edit follows an undo', () => {
      paint(1000, 1000);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      store.undo();
      expect(store.canRedo()).toBe(true);
      paint(200, 200);
      expect(store.canRedo()).toBe(false);

      store.undo();
      expect(store.canRedo()).toBe(true);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 800, y: 800 });
      expect(store.canRedo()).toBe(false);
    });

    it('caps strokes and symbol entries together at 100 and drops the oldest', () => {
      store.setBrushRadius(8);
      paint(100, 100);
      const firstStroke = rasters();
      store.selectTool('place-symbol');
      for (let i = 0; i < 100; i++) store.placeSymbol({ x: i * 10 + 5, y: 1000 });
      expect(store.project.symbols.length).toBe(100);

      let undos = 0;
      while (store.canUndo()) {
        store.undo();
        undos++;
      }
      expect(undos).toBe(100);
      expect(store.project.symbols.length).toBe(0);
      // The stroke was the oldest of 101 entries and was dropped, so it can no longer be undone.
      expectRasters(firstStroke);
    });

    it('emits regionChanged, not symbolsChanged, when a stroke is undone and redone', () => {
      paint(1000, 1000);
      const w = watch();
      store.undo();
      expect(w.regions.length).toBe(1);
      expect(w.symbols.length).toBe(0);
      store.redo();
      expect(w.regions.length).toBe(2);
      expect(w.regions[1]).toEqual(w.regions[0]);
      expect(w.symbols.length).toBe(0);
    });

    it('emits symbolsChanged, not regionChanged, when a symbol entry is undone and redone', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      const w = watch();
      store.undo();
      expect(w.symbols.length).toBe(1);
      expect(w.symbols[0].symbols).toEqual([]);
      store.redo();
      expect(w.symbols.length).toBe(2);
      expect(w.symbols[1].symbols).toEqual([{ kind: 'mountain', x: 300, y: 300, scale: 1 }]);
      expect(w.regions.length).toBe(0);
    });

    it('emits symbolsChanged at least once, ending in the final state, when a selected symbol is undone', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      select({ x: 300, y: 300 });
      expect(store.selectedSymbolIndex()).toBe(0);
      const w = watch();
      store.undo();
      expect(w.symbols.length).toBeGreaterThanOrEqual(1);
      expect(w.symbols[w.symbols.length - 1]).toEqual({ symbols: [], selected: -1 });
      expect(w.regions.length).toBe(0);
    });

    it('emits regionChanged and clears a selection when a stroke is undone with a symbol selected', () => {
      paint(1000, 1000);
      seed(A);
      select({ x: 500, y: 500 });
      const w = watch();
      store.undo();
      expect(w.regions.length).toBe(1);
      expect(w.symbols.length).toBeGreaterThanOrEqual(1);
      expect(w.symbols[w.symbols.length - 1].selected).toBe(-1);
      expect(listed()).toEqual([A]);
    });

    it('starts an empty history for newProject and loadProject', () => {
      paint(1000, 1000);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      store.undo();
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(true);
      store.newProject();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);

      store.placeSymbol({ x: 300, y: 300 });
      store.undo();
      store.placeSymbol({ x: 400, y: 400 });
      store.loadProject(createMapProject());
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });
  });

  describe('selection lifetime', () => {
    function selectA(): void {
      seed(A, B);
      select({ x: 500, y: 500 });
      expect(store.selectedSymbolIndex()).toBe(0);
    }

    it('is cleared by switching to any tool other than Select symbol', () => {
      for (const tool of [...TOOLS, ...SYMBOL_TOOLS]) {
        if (tool.id === 'select-symbol') continue;
        const fresh = new EditorStore();
        fresh.project.symbols.push({ ...A });
        fresh.selectTool('select-symbol');
        fresh.selectSymbolAt({ x: 500, y: 500 });
        expect(fresh.selectedSymbolIndex()).toBe(0);
        fresh.selectTool(tool.id);
        expect(fresh.selectedSymbolIndex(), tool.id).toBe(-1);
      }
    });

    it('is kept when Select symbol is selected again', () => {
      selectA();
      store.selectTool('select-symbol');
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('is cleared by deleting the selected symbol', () => {
      selectA();
      store.deleteSelectedSymbol();
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('is cleared by undo', () => {
      paint(1000, 1000);
      selectA();
      store.undo();
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('is cleared by redo', () => {
      paint(1000, 1000);
      store.undo();
      selectA();
      store.redo();
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('is cleared by newProject', () => {
      selectA();
      store.newProject();
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('is cleared by a successful loadProject', () => {
      selectA();
      store.loadProject(createMapProject({ width: 800, height: 800 }));
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('never points past the end of project.symbols, including after undoing the last placement', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      select({ x: 300, y: 300 });
      expect(store.selectedSymbolIndex()).toBe(0);
      store.undo();
      expect(store.project.symbols.length).toBe(0);
      expect(store.selectedSymbolIndex()).toBe(-1);

      seed(A, B);
      select({ x: 1000, y: 1000 });
      expect(store.selectedSymbolIndex()).toBeLessThan(store.project.symbols.length);
      store.deleteSelectedSymbol();
      expect(store.selectedSymbolIndex()).toBe(-1);
    });
  });

  describe('symbolsChanged notifications', () => {
    it('does not emit for tool, setting, brush, view or stroke changes', () => {
      const w = watch();
      store.selectTool('pan');
      store.selectTool('forest');
      store.selectTool('place-symbol');
      store.selectTool('erase-symbol');
      store.selectTool('select-symbol');
      store.selectTool('select-symbol');
      store.selectSymbolKind('castle');
      store.setSymbolScale(2);
      store.setBrushRadius(60);
      store.setViewportSize(800, 600);
      store.resetView();
      store.zoomIn();
      store.zoomOut();
      store.panBy(10, 10);
      store.setPointer({ x: 5, y: 5 });
      paint(1000, 1000);
      store.beginStroke({ x: 1200, y: 1200 });
      store.extendStroke({ x: 1300, y: 1300 });
      store.endStroke();
      expect(w.symbols.length).toBe(0);
    });

    it('emits once when a tool switch clears a selected symbol', () => {
      seed(A);
      select({ x: 500, y: 500 });
      const w = watch();
      store.selectTool('place-symbol');
      expect(w.symbols.length).toBe(1);
      expect(w.symbols[0].selected).toBe(-1);
    });

    it('does not emit for a tool switch when nothing is selected', () => {
      seed(A);
      store.selectTool('select-symbol');
      const w = watch();
      store.selectTool('land');
      store.selectTool('select-symbol');
      store.selectTool('erase-symbol');
      expect(w.symbols.length).toBe(0);
    });

    it('does not emit when Select symbol is selected again with a selection set', () => {
      seed(A);
      select({ x: 500, y: 500 });
      const w = watch();
      store.selectTool('select-symbol');
      expect(w.symbols.length).toBe(0);
    });

    it('emits projectReplaced, not symbolsChanged, for newProject even with a selection and a drag', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 600 });
      const w = watch();
      store.newProject();
      expect(w.replaced).toBe(1);
      expect(w.symbols.length).toBe(0);
    });

    it('emits projectReplaced, not symbolsChanged, for loadProject even with a selection and a drag', () => {
      seed(A);
      select({ x: 500, y: 500 });
      store.dragSymbol({ x: 600, y: 600 });
      const w = watch();
      store.loadProject(createMapProject({ width: 640, height: 480 }));
      expect(w.replaced).toBe(1);
      expect(w.symbols.length).toBe(0);
    });
  });

  describe('Open with symbols', () => {
    function projectWithSymbols(): MapProject {
      const project = createMapProject({ width: 1000, height: 800 });
      project.symbols.push({ kind: 'castle', x: 100, y: 200, scale: 1.5 }, { kind: 'ship', x: 900, y: 700, scale: 0.5 });
      project.settings.name = 'With symbols';
      return project;
    }

    it('installs the symbols of a valid file, clears the selection and starts an empty history', () => {
      seed(A);
      paint(1000, 1000);
      select({ x: 500, y: 500 });
      expect(store.selectedSymbolIndex()).toBe(0);
      const parsed = parseProjectFile(serializeProject(projectWithSymbols()));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const w = watch();
      store.loadProject(parsed.project);
      expect(listed()).toEqual([
        { kind: 'castle', x: 100, y: 200, scale: 1.5 },
        { kind: 'ship', x: 900, y: 700, scale: 0.5 },
      ]);
      expect(w.replaced).toBe(1);
      expect(w.symbols.length).toBe(0);
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('lets a loaded symbol be selected, moved and undone like a placed one', () => {
      const parsed = parseProjectFile(serializeProject(projectWithSymbols()));
      if (!parsed.ok) throw new Error(parsed.error);
      store.loadProject(parsed.project);
      select({ x: 100, y: 200 });
      store.dragSymbol({ x: 150, y: 260 });
      store.endSymbolDrag();
      expect(store.project.symbols[0]).toEqual({ kind: 'castle', x: 150, y: 260, scale: 1.5 });
      store.undo();
      expect(store.project.symbols[0]).toEqual({ kind: 'castle', x: 100, y: 200, scale: 1.5 });
    });

    it('serializes placed symbols into a file that parses back to the same symbols', () => {
      store.selectSymbolKind('bridge');
      store.setSymbolScale(2.25);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 640, y: 480 });
      const parsed = parseProjectFile(serializeProject(store.project));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.project.symbols).toEqual([{ kind: 'bridge', x: 640, y: 480, scale: 2.25 }]);
      }
    });
  });
});
