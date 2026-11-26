import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { SYMBOL_CATEGORIES } from '../map/symbol-categories';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';

interface ScatterEditor {
  setSymbolRandomisation(effect: 'size' | 'rotation' | 'mirror' | 'variant', enabled: boolean): void;
  symbolPlacementMode(): 'single' | 'scatter';
  scatterRadius(): number;
  scatterDensity(): number;
  scatterOnlyOnLand(): boolean;
  scatterStrokeActive(): boolean;
  effectiveScatterRadius(): number;
  setSymbolPlacementMode(mode: 'single' | 'scatter'): void;
  setScatterRadius(value: number | string): void;
  setScatterDensity(value: number | string): void;
  setScatterOnlyOnLand(value: boolean): void;
  beginScatterStroke(point: Point): boolean;
  extendScatterStroke(point: Point): void;
  endScatterStroke(): void;
}

function setTransforms(store: EditorStore, enabled: boolean): void {
  for (const effect of ['size', 'rotation', 'mirror'] as const)
    scatter(store).setSymbolRandomisation(effect, enabled);
}

function scatter(store: EditorStore): ScatterEditor {
  const api = store as unknown as ScatterEditor;
  expect(
    typeof api.setSymbolPlacementMode,
    'P1 exposes Scatter as an editor placement preference',
  ).toBe('function');
  return api;
}

function openLand(): MapProject {
  const map = createMapProject({ width: 512, height: 512 });
  map.terrain.fill(TerrainCode.Land);
  map.biome.fill(BiomeCode.Forest);
  return map;
}

function editor(map = openLand()): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  store.loadProject(map);
  store.selectTool('place-symbol');
  store.selectSymbolKind('conifer');
  store.setSymbolScale(0.5);
  return store;
}

function enabled(store: EditorStore): ScatterEditor {
  const api = scatter(store);
  api.setSymbolPlacementMode('scatter');
  return api;
}

function stroke(store: EditorStore, points: readonly Point[]): PlacedSymbol[] {
  const api = enabled(store);
  api.beginScatterStroke(points[0]);
  for (const point of points.slice(1)) api.extendScatterStroke(point);
  api.endScatterStroke();
  return store.project.symbols.map((symbol) => ({ ...symbol }));
}

const start = { x: 128, y: 128 };
const finish = { x: 384, y: 256 };
const iconData =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
  );

describe('P1 scatter editor transactions', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('P1 stroke captures kind asset scale variation radius density and land preference at press', () => {
    for (const custom of [false, true]) {
      for (const randomise of [false, true]) {
        for (const vary of [false, true]) {
          const control = editor();
          const changed = editor();
          for (const store of [control, changed]) {
            const map = store.project;
            for (let row = 0; row < map.rows; row++) {
              for (
                let col = Math.floor(map.columns / 2);
                col < map.columns;
                col++
              ) {
                const index = row * map.columns + col;
                map.terrain[index] = TerrainCode.Sea;
                map.biome[index] = BiomeCode.None;
              }
            }
            if (custom)
              store.addIcons(store.project, [
                { name: 'Arrow', data: iconData },
              ]);
            setTransforms(store, randomise);
            scatter(store).setSymbolRandomisation('variant', vary);
            enabled(store).beginScatterStroke(start);
          }
          const asset = changed.activeIconId();
          changed.selectSymbolKind('tower');
          changed.setSymbolScale(3);
          setTransforms(changed, !randomise);
          scatter(changed).setSymbolRandomisation('variant', !vary);
          const api = scatter(changed);
          api.setScatterRadius(4);
          api.setScatterDensity(16);
          api.setScatterOnlyOnLand(false);
          for (const store of [control, changed]) {
            scatter(store).extendScatterStroke(finish);
            scatter(store).endScatterStroke();
          }
          const records = changed.project.symbols;
          expect(records.length).toBeGreaterThan(1);
          expect(records).toEqual(control.project.symbols);
          const treeKinds = SYMBOL_CATEGORIES.find(
            (category) => category.id === 'trees',
          )!.kinds;
          for (const record of records) {
            if (custom) expect(record).toMatchObject({ kind: 'custom', asset });
            else if (!vary) expect(record.kind).toBe('conifer');
            else expect(treeKinds).toContain(record.kind);
            if (!randomise) {
              expect(record.scale).toBe(0.5);
              expect(record.rotation ?? 0).toBe(0);
              expect(record.mirror ?? false).toBe(false);
            } else {
              expect(record.scale).toBeGreaterThanOrEqual(0.5 * 0.85);
              expect(record.scale).toBeLessThanOrEqual(0.5 * 1.15);
              expect(Math.abs(record.rotation ?? 0)).toBeLessThanOrEqual(8);
            }
          }
          if (randomise) {
            expect(
              new Set(records.map((record) => record.scale)).size,
            ).toBeGreaterThan(1);
            expect(records.some((record) => (record.rotation ?? 0) !== 0)).toBe(
              true,
            );
            expect(records.some((record) => record.mirror === true)).toBe(true);
            expect(records.some((record) => record.mirror !== true)).toBe(true);
          }
          if (!custom && vary)
            expect(
              new Set(records.map((record) => record.kind)).size,
            ).toBeGreaterThan(1);
        }
      }
    }
  });

  it('P1 seeded fractional diagonal strokes are identical for sparse and subdivided moves', () => {
    const first = { x: 80.125, y: 80.25 };
    const last = { x: 400.425, y: 320.475 };
    const divided = [0, 0.1, 0.333333333333, 0.499999999999, 0.5, 0.75, 1].map(
      (t) => ({
        x: first.x + (last.x - first.x) * t,
        y: first.y + (last.y - first.y) * t,
      }),
    );
    for (const randomise of [false, true]) {
      const sparse = editor();
      const dense = editor();
      setTransforms(sparse, randomise);
      setTransforms(dense, randomise);
      scatter(sparse).setSymbolRandomisation('variant', randomise);
      scatter(dense).setSymbolRandomisation('variant', randomise);
      const expected = stroke(sparse, [first, last]);
      expect(expected.length).toBeGreaterThan(1);
      expect(stroke(dense, divided)).toEqual(expected);
    }
  });

  it('P1 Symbols lock blocks and terminates scatter while visibility does not lock it', () => {
    const store = editor();
    const api = enabled(store);
    store.setLayerLocked('symbols', true);
    expect(api.beginScatterStroke(start)).toBe(false);
    expect(store.project.symbols).toEqual([]);
    store.setLayerLocked('symbols', false);
    store.setLayerVisible('symbols', false);
    expect(api.beginScatterStroke(start)).toBe(true);
    expect(store.project.symbols.length).toBeGreaterThan(0);
    const prefix = store.project.symbols.map((symbol) => ({ ...symbol }));
    store.setLayerLocked('symbols', true);
    expect(api.scatterStrokeActive()).toBe(false);
    store.setLayerLocked('symbols', false);
    api.extendScatterStroke(finish);
    api.endScatterStroke();
    expect(store.project.symbols).toEqual(prefix);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.symbols).toEqual(prefix);
  });

  it('P1 full and nearly full maps stop at the cap and identify the per-map limit', () => {
    for (const count of [MAX_SYMBOLS - 1, MAX_SYMBOLS]) {
      const map = openLand();
      map.symbols = Array.from({ length: count }, (): PlacedSymbol => ({
        kind: 'tower',
        x: 0,
        y: 0,
        scale: 0.25,
      }));
      const store = editor(map);
      const api = enabled(store);
      api.beginScatterStroke(start);
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(store.canvasMessage().replace(/[,\s]/g, '')).toContain(
        String(MAX_SYMBOLS),
      );
      expect(store.canvasMessage()).toMatch(/limit|maximum|per.map|at most/i);
      const full = store.project.symbols.map((symbol) => ({ ...symbol }));
      api.extendScatterStroke(finish);
      api.endScatterStroke();
      expect(store.project.symbols).toEqual(full);
      if (count < MAX_SYMBOLS) {
        store.undo();
        expect(store.project.symbols).toHaveLength(count);
        expect(store.canUndo()).toBe(false);
        store.redo();
        expect(store.project.symbols).toEqual(full);
      } else {
        expect(store.canUndo()).toBe(false);
        expect(store.documentDirty()).toBe(false);
      }
    }
  });

  it('P1 live batches track revision and one history step restores exact custom records', () => {
    const store = editor();
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    const asset = store.activeIconId()!;
    setTransforms(store, true);
    scatter(store).setSymbolRandomisation('variant', true);
    store.project.symbols.push({ kind: 'ship', x: 5, y: 5, scale: 1 });
    const before = store.project.symbols.map((symbol) => ({ ...symbol }));
    store.markDocumentSaved(store.documentRevision());
    const revision = store.documentRevision();
    const api = enabled(store);
    let notifications = 0;
    const subscription = store.symbolsChanged.subscribe(() => notifications++);
    api.beginScatterStroke(start);
    expect(store.documentDirty()).toBe(true);
    const firstRevision = store.documentRevision();
    expect(firstRevision).toBeGreaterThan(revision);
    expect(notifications).toBe(1);
    const firstCount = store.project.symbols.length;
    api.extendScatterStroke(finish);
    expect(store.project.symbols.length).toBeGreaterThan(firstCount);
    expect(store.documentRevision()).toBeGreaterThan(firstRevision);
    expect(notifications).toBe(2);
    const after = store.project.symbols.map((symbol) => ({ ...symbol }));
    const liveRevision = store.documentRevision();
    api.endScatterStroke();
    api.endScatterStroke();
    expect(store.documentRevision()).toBe(liveRevision);
    store.undo();
    expect(store.project.symbols).toEqual(before);
    expect(store.canUndo()).toBe(false);
    expect(store.isIconInUse(asset)).toBe(true);
    expect(store.removeIcon(asset)).toBe(false);
    store.redo();
    expect(store.project.symbols).toEqual(after);
    subscription.unsubscribe();
  });

  it('P1 empty strokes preserve revision saved state and redo and protect an in-flight icon', () => {
    const store = editor(createMapProject({ width: 512, height: 512 }));
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    const asset = store.activeIconId()!;
    store.selectSymbolKind('conifer');
    store.placeSymbol(start);
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    const before = serializeProject(store.project);
    const revision = store.documentRevision();
    store.selectIcon(asset);
    const api = enabled(store);
    api.beginScatterStroke(start);
    store.selectSymbolKind('tower');
    expect(store.isIconInUse(asset)).toBe(true);
    expect(store.removeIcon(asset)).toBe(false);
    api.extendScatterStroke(finish);
    api.endScatterStroke();
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    expect(store.isIconInUse(asset)).toBe(false);
    store.redo();
    expect(store.project.symbols).toEqual([
      { kind: 'conifer', ...start, scale: 0.5 },
    ]);
  });

  it('P1 tool mode modal and history interruptions finalize once and replacement rejects stale continuation', () => {
    for (const interruption of [
      'tool',
      'mode',
      'new-modal',
      'generate-modal',
      'export-modal',
      'undo',
      'redo',
      'replace',
    ]) {
      const store = editor();
      const api = enabled(store);
      api.beginScatterStroke(start);
      const prefix = store.project.symbols.map((symbol) => ({ ...symbol }));
      expect(prefix.length).toBeGreaterThan(0);
      switch (interruption) {
        case 'tool':
          store.selectTool('land');
          store.selectTool('place-symbol');
          break;
        case 'mode':
          api.setSymbolPlacementMode('single');
          api.setSymbolPlacementMode('scatter');
          break;
        case 'new-modal':
          store.openNewDialog();
          store.closeNewDialog();
          break;
        case 'generate-modal':
          store.openGenerateDialog();
          store.closeGenerateDialog();
          break;
        case 'export-modal':
          store.openExportDialog();
          store.closeExportDialog();
          break;
        case 'undo':
          store.undo();
          break;
        case 'redo':
          store.redo();
          break;
        case 'replace':
          store.loadProject(openLand());
          break;
      }
      expect(api.scatterStrokeActive(), interruption).toBe(false);
      api.extendScatterStroke(finish);
      api.endScatterStroke();
      api.endScatterStroke();
      if (interruption === 'replace') {
        expect(store.project.symbols).toEqual([]);
        expect(store.canUndo()).toBe(false);
      } else if (interruption === 'undo') {
        expect(store.project.symbols).toEqual([]);
        store.redo();
        expect(store.project.symbols).toEqual(prefix);
        store.undo();
        expect(store.canUndo()).toBe(false);
      } else {
        expect(store.project.symbols).toEqual(prefix);
        store.undo();
        expect(store.project.symbols).toEqual([]);
        expect(store.canUndo()).toBe(false);
      }
    }
  });

  it('P1 preferences remain editor-only across replacement and ordinary records round-trip without migration', () => {
    const store = editor();
    const api = scatter(store);
    expect(api.symbolPlacementMode()).toBe('single');
    expect(api.scatterRadius()).toBe(32);
    expect(api.scatterDensity()).toBe(4);
    expect(api.scatterOnlyOnLand()).toBe(true);
    store.placeSymbol(start);
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    const before = serializeProject(store.project);
    const revision = store.documentRevision();
    api.setSymbolPlacementMode('scatter');
    api.setScatterRadius(48);
    api.setScatterDensity(8);
    api.setScatterOnlyOnLand(false);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    store.selectTool('land');
    store.newProject({ width: 512, height: 512 });
    store.selectTool('place-symbol');
    const legacy = JSON.parse(serializeProject(store.project));
    legacy.version = 1;
    delete legacy.regions;
    const old = parseProjectFile(JSON.stringify(legacy));
    expect(old.ok).toBe(true);
    if (!old.ok) throw new Error(old.error);
    store.loadProject(old.project);
    expect(api.symbolPlacementMode()).toBe('scatter');
    expect(api.scatterRadius()).toBe(48);
    expect(api.scatterDensity()).toBe(8);
    expect(api.scatterOnlyOnLand()).toBe(false);
    setTransforms(store, true);
    scatter(store).setSymbolRandomisation('variant', true);
    stroke(store, [start, finish]);
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    stroke(store, [
      { x: 128, y: 384 },
      { x: 384, y: 384 },
    ]);
    const symbols = store.project.symbols.map((symbol) => ({ ...symbol }));
    expect(symbols.some((symbol) => symbol.kind === 'custom')).toBe(true);
    expect(symbols.some((symbol) => symbol.kind !== 'custom')).toBe(true);
    const saved = serializeProject(store.project);
    expect(JSON.parse(saved).version).toBe(JSON.parse(before).version);
    const opened = parseProjectFile(saved);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    expect(store.project.symbols).toEqual(symbols);
    expect(serializeProject(store.project)).toBe(saved);
  });
});
