import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { randomisePlacedSymbol } from '../map/symbol-placement';
import { hitTestSymbol, isSymbolKind, MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, type PlacedSymbol } from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';
import { GazetteerIndex } from './places-panel/gazetteer';
import { PICTOGRAM_MARKER_KINDS } from '../map/symbol-categories';

const kinds = ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'];
// Random variant samples the whole Markers category, pictograms included.
const pool = [...kinds, ...PICTOGRAM_MARKER_KINDS];
const effects = ['size', 'rotation', 'mirror', 'variant'] as const;
const off = { size: false, rotation: false, mirror: false, variant: false };
const anchor = { x: 128, y: 128 };

function marker(kind: string, scale = 1): PlacedSymbol {
  expect(isSymbolKind(kind), `registered settlement marker ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing marker ${kind}`);
  return { kind, ...anchor, scale };
}

function editor(kind: string): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  const project = createMapProject({ width: 512, height: 512 });
  project.terrain.fill(TerrainCode.Land);
  store.loadProject(project);
  store.selectTool('place-symbol');
  store.selectSymbolKind(marker(kind).kind);
  store.setSymbolScale(1.35);
  store.setScatterRadius(16);
  store.setScatterDensity(1);
  for (const effect of effects) store.setSymbolRandomisation(effect, false);
  return store;
}

function place(store: EditorStore, mode: 'single' | 'scatter'): PlacedSymbol[] {
  store.setSymbolPlacementMode(mode);
  if (mode === 'single') store.placeSymbol(anchor);
  else {
    expect(store.beginScatterStroke(anchor)).toBe(true);
    store.endScatterStroke();
  }
  return store.project.symbols.map((symbol) => ({ ...symbol }));
}

describe('S5 ordinary editor symbol contracts', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [{ provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 }],
  }));
  afterEach(() => TestBed.resetTestingModule());

  it('S5 Single and Scatter respect locks bounds land filters spacing density and exact stroke history', () => {
    for (const kind of kinds) {
      for (const scale of [MIN_SYMBOL_SCALE, 1, MAX_SYMBOL_SCALE]) {
        const store = editor(kind);
        store.setSymbolScale(scale);
        const base = marker(kind, scale);
        store.setLayerLocked('symbols', true);
        store.placeSymbol(anchor);
        store.setSymbolPlacementMode('scatter');
        expect(store.beginScatterStroke(anchor)).toBe(false);
        expect(store.project.symbols).toEqual([]);
        expect(store.canUndo()).toBe(false);
        store.setLayerLocked('symbols', false);
        store.setSymbolPlacementMode('single');
        for (const point of [{ x: -0.01, y: 128 }, { x: 128, y: 512.01 }, { x: NaN, y: 128 }])
          store.placeSymbol(point);
        expect(store.project.symbols).toEqual([]);
        store.placeSymbol(anchor);
        expect(store.project.symbols).toEqual([base]);
        store.undo();
        expect(store.project.symbols).toEqual([]);
        expect(store.canUndo()).toBe(false);
        store.selectSymbolKind('mountain');
        store.setSymbolScale(3);
        store.redo();
        expect(store.project.symbols).toEqual([base]);
      }
      for (const terrain of [TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land]) {
        for (const onlyOnLand of [false, true]) {
          const store = editor(kind);
          store.project.terrain.fill(terrain);
          store.setSymbolPlacementMode('scatter');
          store.setScatterOnlyOnLand(onlyOnLand);
          store.setSymbolScale(MIN_SYMBOL_SCALE);
          expect(store.beginScatterStroke({ x: 0, y: 128 })).toBe(true);
          store.extendScatterStroke({ x: 512, y: 128 });
          const live = store.project.symbols.map((symbol) => ({ ...symbol }));
          store.endScatterStroke();
          expect(store.project.symbols).toEqual(live);
          if (onlyOnLand && terrain !== TerrainCode.Land) {
            expect(live).toEqual([]);
            expect(store.canUndo()).toBe(false);
          } else {
            expect(live.length).toBeGreaterThan(1);
            for (const symbol of live) {
              expect(symbol.kind).toBe(kind);
              expect(symbol.scale).toBe(MIN_SYMBOL_SCALE);
              expect(symbol.rotation).toBeUndefined();
              expect(symbol.mirror).toBeUndefined();
              expect(symbol.x).toBeGreaterThanOrEqual(0);
              expect(symbol.x).toBeLessThanOrEqual(store.project.width);
              expect(Math.abs(symbol.y - 128)).toBeLessThanOrEqual(store.scatterRadius());
            }
            for (let i = 0; i < live.length; i++) {
              for (let j = 0; j < i; j++) {
                expect(Math.hypot(live[i].x - live[j].x, live[i].y - live[j].y) + 1e-8)
                  .toBeGreaterThanOrEqual(8 * (live[i].scale + live[j].scale));
              }
            }
            store.undo();
            expect(store.project.symbols).toEqual([]);
            expect(store.canUndo()).toBe(false);
            for (const effect of effects) store.setSymbolRandomisation(effect, true);
            store.selectSymbolKind('mountain');
            store.redo();
            expect(store.project.symbols).toEqual(live);
          }
        }
      }
    }
    const counts = [1, 16].map((density) => {
      const store = editor('dot');
      store.setSymbolScale(MIN_SYMBOL_SCALE);
      store.setScatterRadius(32);
      store.setScatterDensity(density);
      const symbols = place(store, 'scatter');
      expect(symbols.length).toBeGreaterThan(0);
      for (const symbol of symbols)
        expect(Math.hypot(symbol.x - anchor.x, symbol.y - anchor.y)).toBeLessThanOrEqual(store.scatterRadius());
      return symbols.length;
    });
    expect(counts[1]).toBeGreaterThan(counts[0]);
  });

  it('S5 independent R2 effects retain marker anchors and marker-only variants in Single and Scatter', () => {
    for (const kind of kinds) {
      const base = marker(kind, 1.35);
      for (const [index, variant] of pool.entries()) {
        const draw = (index + 0.5) / pool.length;
        expect(randomisePlacedSymbol(base, { ...off, variant: true }, () => draw)).toEqual({ ...base, kind: variant });
      }
      for (const scale of [MIN_SYMBOL_SCALE, 1.35, MAX_SYMBOL_SCALE]) {
        for (let mask = 0; mask < 16; mask++) {
          const options = { size: !!(mask & 1), rotation: !!(mask & 2), mirror: !!(mask & 4), variant: !!(mask & 8) };
          for (const draw of [0, 0.5, 1 - Number.EPSILON]) {
            const expected = { ...base, scale };
            if (options.size) expected.scale = Math.min(MAX_SYMBOL_SCALE, Math.max(MIN_SYMBOL_SCALE, scale * (0.85 + draw * 0.3)));
            if (options.rotation && draw !== 0.5) expected.rotation = -8 + draw * 16;
            if (options.mirror && draw < 0.5) expected.mirror = true;
            if (options.variant) {
              const chosen = pool[Math.floor(draw * pool.length)];
              if (!isSymbolKind(chosen)) throw new Error(`Missing marker ${chosen}`);
              expected.kind = chosen;
            }
            expect(randomisePlacedSymbol({ ...base, scale }, options, () => draw)).toEqual(expected);
          }
        }
      }
      for (const mode of ['single', 'scatter'] as const) {
        const control = place(editor(kind), mode);
        expect(control).toHaveLength(1);
        for (let mask = 1; mask < 16; mask++) {
          const store = editor(kind);
          const options = { size: !!(mask & 1), rotation: !!(mask & 2), mirror: !!(mask & 4), variant: !!(mask & 8) };
          for (const effect of effects) store.setSymbolRandomisation(effect, options[effect]);
          const records = place(store, mode);
          expect(records).toHaveLength(1);
          const actual = records[0], original = control[0];
          expect([actual.x, actual.y]).toEqual([original.x, original.y]);
          if (options.size) {
            expect(actual.scale).toBeGreaterThanOrEqual(original.scale * 0.85);
            expect(actual.scale).toBeLessThanOrEqual(original.scale * 1.15);
          } else expect(actual.scale).toBe(original.scale);
          if (options.rotation) {
            expect(actual.rotation ?? 0).toBeGreaterThanOrEqual(-8);
            expect(actual.rotation ?? 0).toBeLessThan(8);
          } else expect(actual.rotation).toBeUndefined();
          if (!options.mirror) expect(actual.mirror).toBeUndefined();
          else expect([undefined, true]).toContain(actual.mirror);
          if (options.variant) expect(pool).toContain(actual.kind);
          else expect(actual.kind).toBe(kind);
          store.undo();
          expect(store.project.symbols).toEqual([]);
          for (const effect of effects) store.setSymbolRandomisation(effect, false);
          store.redo();
          expect(store.project.symbols).toEqual(records);
        }
      }
    }
  });

  it('S5 depth resolves painted front hits through hollow markers and Places navigates named Double rings', () => {
    const store = editor('double-ring');
    const ring = marker('double-ring');
    const behind: PlacedSymbol = { kind: 'castle', x: ring.x, y: ring.y - 1, scale: 1, name: 'Behind' };
    const cases: { records: PlacedSymbol[]; point: { x: number; y: number }; winner: number }[] = [
      { records: [ring, behind], point: anchor, winner: 1 },
      { records: [ring, behind], point: { x: ring.x + 5, y: ring.y }, winner: 0 },
      { records: [{ ...marker('big-dot'), y: 129 }, marker('big-dot')], point: anchor, winner: 0 },
      { records: [{ ...marker('big-dot'), x: 129 }, marker('big-dot')], point: anchor, winner: 0 },
      { records: [marker('dot'), marker('big-dot')], point: anchor, winner: 1 },
    ];
    for (const { records, point, winner } of cases) {
      const project = createMapProject({ width: 512, height: 512 });
      project.symbols = records.map((symbol) => ({ ...symbol }));
      store.loadProject(project);
      const before = project.symbols.map((symbol) => ({ ...symbol }));
      store.selectTool('select-symbol');
      store.selectSymbolAt(point);
      expect(store.selectedSymbolIndex()).toBe(winner);
      store.endSymbolDrag();
      expect(project.symbols).toEqual(before);
      store.selectTool('erase-symbol');
      store.eraseSymbolAt(point);
      expect(project.symbols).toEqual(before.filter((_symbol, index) => index !== winner));
      store.undo();
      expect(project.symbols).toEqual(before);
    }
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols = [ring];
    store.loadProject(project);
    expect(hitTestSymbol(project.symbols, anchor)).toBe(-1);
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: ring.x + 5, y: ring.y });
    store.endSymbolDrag();
    store.setSelectedItemName('Harbour Keep');
    store.setSelectedItemDescription('Port town\nFortified harbour');
    const rows = new GazetteerIndex().rows(project);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Harbour Keep', description: 'Port town\nFortified harbour', kindLabel: 'Double ring' });
    store.selectSymbolAt({ x: 400, y: 400 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(-1);
    expect(store.goToPlace(rows[0].target)).toBe('selected');
    expect(store.selectedSymbolIndex()).toBe(0);
    expect(store.selectedItemNotes()).toEqual({ name: rows[0].name, description: rows[0].description });
    const opened = parseProjectFile(serializeProject(project));
    expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    expect(opened.project.symbols).toEqual(project.symbols);
  });
});
