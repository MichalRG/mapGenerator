import { type InjectionToken } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { SYMBOL_CATEGORIES } from '../map/symbol-categories';
import { drawSymbols } from '../map/symbol-render';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import * as storeModule from './editor-store';
import { EditorStore } from './editor-store';
import type { GenerationClient } from './generation-client';
import { PngEncoder } from './png-export';

interface PlacementPreferences {
  symbolRandomisation(): Readonly<{ size: boolean; rotation: boolean; mirror: boolean; variant: boolean }>;
  setSymbolRandomisation(effect: 'size' | 'rotation' | 'mirror' | 'variant', enabled: boolean): void;
}
type OrientedSymbol = PlacedSymbol & { rotation?: number; mirror?: boolean };
const SEED = 918273;
const point = { x: 64, y: 64 };
const iconData =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
  );

function preferences(store: EditorStore): PlacementPreferences {
  const result = store as unknown as PlacementPreferences;
  expect(typeof result.setSymbolRandomisation, 'R2 exposes independent editor-only preferences').toBe(
    'function',
  );
  expect(typeof result.symbolRandomisation, 'R2 exposes its preference snapshot').toBe(
    'function',
  );
  return result;
}

function setTransforms(pref: PlacementPreferences, enabled: boolean): void {
  for (const effect of ['size', 'rotation', 'mirror'] as const)
    pref.setSymbolRandomisation(effect, enabled);
}

function seededEditors(): [EditorStore, EditorStore] {
  const token: unknown = Reflect.get(storeModule, 'SYMBOL_PLACEMENT_SEED_SOURCE');
  expect(token, 'R1 exposes an independent injectable placement seed provider').toBeDefined();
  TestBed.configureTestingModule({
    providers: [{ provide: token as InjectionToken<() => number>, useValue: () => SEED }],
  });
  return [0, 1].map(() => {
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.selectTool('place-symbol');
    return store;
  }) as [EditorStore, EditorStore];
}

function generate(store: EditorStore, width: number, height: number): Promise<unknown> {
  const client: GenerationClient = {
    generate: async () => {
      const map = createMapProject({ width, height });
      return {
        columns: map.columns,
        rows: map.rows,
        terrain: map.terrain,
        biome: map.biome,
        symbols: [],
      };
    },
    dispose: () => undefined,
  };
  store.setGenerationClient(client);
  return store.generateMapFromDialog(
    { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
    true,
    { width, height },
  );
}

function installCanvasDouble(): CanvasRenderingContext2D {
  const context = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'createImageData')
          return (width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          });
        if (key === 'measureText') return () => ({ width: 8 });
        return () => undefined;
      },
      set: () => true,
    },
  ) as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
    callback(new Blob(['R1'])),
  );
  return context;
}

describe('R1 editor placement transactions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('R1 preferences do not edit documents and survive tools New Generate and Open', async () => {
    const store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.selectTool('place-symbol');
    store.placeSymbol(point);
    store.markDocumentSaved(store.documentRevision());
    const pref = preferences(store);
    expect(pref.symbolRandomisation()).toEqual({ size: false, rotation: false, mirror: false, variant: false });
    const before = serializeProject(store.project);
    const plain = createMapProject({ width: 128, height: 128 });
    plain.symbols.push({ ...store.project.symbols[0] });
    expect(before).toBe(serializeProject(plain));
    const revision = store.documentRevision();
    setTransforms(pref, true);
    pref.setSymbolRandomisation('variant', false);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentDirty()).toBe(false);
    expect(store.documentRevision()).toBe(revision);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    const undone = {
      file: serializeProject(store.project),
      revision: store.documentRevision(),
      dirty: store.documentDirty(),
    };
    setTransforms(pref, false);
    setTransforms(pref, true);
    pref.setSymbolRandomisation('variant', true);
    pref.setSymbolRandomisation('variant', false);
    expect(store.canRedo()).toBe(true);
    expect(store.canUndo()).toBe(false);
    expect({
      file: serializeProject(store.project),
      revision: store.documentRevision(),
      dirty: store.documentDirty(),
    }).toEqual(undone);
    const check = () => {
      expect(pref.symbolRandomisation()).toEqual({ size: true, rotation: true, mirror: true, variant: false });
    };
    store.selectTool('land');
    store.selectTool('place-symbol');
    check();
    store.newProject({ width: 128, height: 128 });
    check();
    expect(await generate(store, 128, 128)).toBe('applied');
    check();
    expect(await generate(store, 256, 128)).toBe('applied');
    check();
    const open = parseProjectFile(before);
    if (!open.ok) throw new Error(open.error);
    store.loadProject(open.project);
    check();
    expect(serializeProject(store.project)).toBe(before);
  });

  it('R1 unchecked effects preserve exact built-in and custom legacy placement records', () => {
    const store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.selectTool('place-symbol');
    store.selectSymbolKind('dead-tree');
    store.setSymbolScale(1.35);
    store.placeSymbol(point);
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    const asset = store.activeIconId();
    expect(asset).not.toBeNull();
    store.placeSymbol({ x: 80.5, y: 90.25 });
    expect(store.project.symbols).toEqual([
      { kind: 'dead-tree', x: point.x, y: point.y, scale: 1.35 },
      { kind: 'custom', asset, x: 80.5, y: 90.25, scale: 1.35 },
    ]);
    expect(JSON.parse(serializeProject(store.project)).symbols).toEqual([
      { kind: 'dead-tree', x: point.x, y: point.y, scale: 1.35 },
      { asset, x: 80.5, y: 90.25, scale: 1.35 },
    ]);
  });

  it('R1 custom placement retains its asset with either remembered variant preference', () => {
    const [store] = seededEditors();
    const pref = preferences(store);
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    const asset = store.activeIconId();
    setTransforms(pref, true);
    store.setSymbolScale(1.35);
    const results: OrientedSymbol[] = [];
    for (const vary of [true, false]) {
      pref.setSymbolRandomisation('variant', vary);
      for (let i = 0; i < 12; i++) {
        store.placeSymbol(point);
        results.push({ ...store.project.symbols.at(-1)! });
      }
    }
    for (const result of results) {
      expect(result).toMatchObject({ kind: 'custom', asset, ...point });
      expect(result.scale).toBeGreaterThanOrEqual(1.35 * 0.85);
      expect(result.scale).toBeLessThanOrEqual(1.35 * 1.15);
      expect(Math.abs(result.rotation ?? 0)).toBeLessThanOrEqual(8);
    }
    expect(new Set(results.map((result) => result.scale)).size).toBeGreaterThan(1);
    expect(results.some((result) => result.mirror === true)).toBe(true);
    expect(results.some((result) => result.mirror !== true)).toBe(true);
    expect(store.activeIconId()).toBe(asset);
    expect(store.symbolScale()).toBe(1.35);
  });

  it('R1 seeded placement ignores rejected off drawing export history and replacement actions', async () => {
    const [control, noisy] = seededEditors();
    for (const store of [control, noisy]) {
      setTransforms(preferences(store), true);
      preferences(store).setSymbolRandomisation('variant', true);
      store.selectSymbolKind('conifer');
      store.setSymbolScale(1.35);
    }
    const context = installCanvasDouble();
    for (let i = 0; i < 8; i++) {
      if (i === 0) {
        noisy.selectTool('land');
        noisy.placeSymbol(point);
        noisy.selectTool('place-symbol');
        for (const invalid of [
          { x: NaN, y: 1 },
          { x: 1, y: Infinity },
          { x: -1, y: 1 },
          { x: 129, y: 1 },
        ])
          noisy.placeSymbol(invalid);
        noisy.setLayerLocked('symbols', true);
        noisy.placeSymbol(point);
        noisy.setLayerLocked('symbols', false);
        const symbols = noisy.project.symbols;
        noisy.project.symbols = Array.from({ length: MAX_SYMBOLS }, () => ({
          kind: 'tower',
          ...point,
          scale: 1,
        }));
        noisy.placeSymbol(point);
        expect(noisy.project.symbols).toHaveLength(MAX_SYMBOLS);
        noisy.project.symbols = symbols;
        setTransforms(preferences(noisy), false);
        preferences(noisy).setSymbolRandomisation('variant', false);
        noisy.placeSymbol(point);
        setTransforms(preferences(noisy), true);
        preferences(noisy).setSymbolRandomisation('variant', true);
      }
      if (i === 1) {
        drawSymbols(context, noisy.project.symbols);
        await TestBed.inject(PngEncoder).encode(noisy.project);
        noisy.undo();
        noisy.redo();
      }
      if (i === 2) noisy.newProject({ width: 128, height: 128 });
      if (i === 3) expect(await generate(noisy, 128, 128)).toBe('applied');
      if (i === 4) expect(await generate(noisy, 256, 128)).toBe('applied');
      if (i === 5) {
        const opened = parseProjectFile(
          serializeProject(createMapProject({ width: 128, height: 128 })),
        );
        if (!opened.ok) throw new Error(opened.error);
        noisy.loadProject(opened.project);
      }
      for (const store of [control, noisy]) {
        store.selectTool('place-symbol');
        store.placeSymbol(point);
      }
      expect(noisy.project.symbols.at(-1)).toEqual(control.project.symbols.at(-1));
    }
  });

  it('R1 placement guards leave history unchanged even when randomisation is enabled', () => {
    const [store] = seededEditors();
    setTransforms(preferences(store), true);
    preferences(store).setSymbolRandomisation('variant', true);
    const reject = (attempt: () => void) => {
      const before = serializeProject(store.project);
      const undo = store.canUndo(),
        redo = store.canRedo(),
        revision = store.documentRevision();
      attempt();
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(undo);
      expect(store.canRedo()).toBe(redo);
      expect(store.documentRevision()).toBe(revision);
    };
    for (const invalid of [
      { x: NaN, y: 1 },
      { x: Infinity, y: 1 },
      { x: -0.01, y: 1 },
      { x: 128.01, y: 1 },
    ]) {
      reject(() => store.placeSymbol(invalid));
    }
    store.selectTool('land');
    reject(() => store.placeSymbol(point));
    store.selectTool('place-symbol');
    store.setLayerLocked('symbols', true);
    reject(() => store.placeSymbol(point));
    store.setLayerLocked('symbols', false);
    store.project.symbols = Array.from({ length: MAX_SYMBOLS }, () => ({
      kind: 'tower',
      ...point,
      scale: 1,
    }));
    reject(() => store.placeSymbol(point));
  });

  it('R1 undo redo deletion and movement retain the originally sampled record', () => {
    const [store] = seededEditors();
    const pref = preferences(store);
    setTransforms(pref, true);
    pref.setSymbolRandomisation('variant', true);
    store.project.symbols.push({ kind: 'ship', x: 5, y: 5, scale: 1 });
    store.placeSymbol(point);
    const original = { ...store.project.symbols[1] };
    store.undo();
    expect(store.project.symbols).toHaveLength(1);
    expect(store.canUndo()).toBe(false);
    setTransforms(pref, false);
    pref.setSymbolRandomisation('variant', false);
    store.selectSymbolKind('tower');
    store.setSymbolScale(3);
    store.redo();
    expect(store.project.symbols[1]).toEqual(original);
    store.project.symbols.push({ kind: 'castle', x: 120, y: 120, scale: 1 });
    store.selectTool('erase-symbol');
    store.eraseSymbolAt(point);
    expect(store.project.symbols.map((symbol) => symbol.kind)).toEqual(['ship', 'castle']);
    store.undo();
    expect(store.project.symbols[1]).toEqual(original);
    store.selectTool('select-symbol');
    store.selectSymbolAt(point);
    store.dragSymbol({ x: point.x + 10, y: point.y + 12 });
    store.endSymbolDrag();
    expect(store.project.symbols[1]).toEqual({ ...original, x: point.x + 10, y: point.y + 12 });
    store.undo();
    expect(store.project.symbols[1]).toEqual(original);
    store.redo();
    expect(store.project.symbols[1]).toEqual({ ...original, x: point.x + 10, y: point.y + 12 });
  });

  it('R1 variant opt-out retains the selected kind and Sea variants reach the expanded roster', () => {
    const [store] = seededEditors();
    const pref = preferences(store);
    setTransforms(pref, true);
    for (const [kind, vary] of [
      ['ship', true],
      ['dead-tree', false],
    ] as const) {
      store.selectSymbolKind(kind);
      pref.setSymbolRandomisation('variant', vary);
      for (let i = 0; i < 32; i++) store.placeSymbol(point);
      const results = store.project.symbols.splice(0) as OrientedSymbol[];
      if (vary) {
        expect([...new Set(results.map((symbol) => symbol.kind))].sort()).toEqual(
          ['ship', 'sailing-ship', 'pirate-ship', 'big-fish', 'whirlpool', 'iso-ship', 'iso-sailing-ship'].sort(),
        );
      } else {
        expect(results.every((symbol) => symbol.kind === kind)).toBe(true);
      }
      expect(results.some((symbol) => symbol.scale !== store.symbolScale())).toBe(true);
      expect(results.some((symbol) => (symbol.rotation ?? 0) !== 0)).toBe(true);
    }
    store.selectSymbolKind('conifer');
    pref.setSymbolRandomisation('variant', true);
    for (let i = 0; i < 160; i++) store.placeSymbol(point);
    const treeKinds = SYMBOL_CATEGORIES.find((category) => category.id === 'trees')!.kinds;
    expect([...new Set(store.project.symbols.map((symbol) => symbol.kind))].sort()).toEqual(
      [...treeKinds].sort(),
    );
    expect(store.activeSymbolKind()).toBe('conifer');
  });
});
