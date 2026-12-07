import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { randomisePlacedSymbol } from '../map/symbol-placement';
import { isSymbolKind, MIN_SYMBOL_SCALE, type PlacedSymbol } from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';

const kinds = ['jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'oasis', 'fog', 'cloud'];
const pools = [
  ['conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'fruit-tree', 'fruit-trees', 'flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group', 'iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'],
  ['ruins', 'temple', 'cave', 'mine', 'volcano', 'bridge', 'oasis', 'crater', 'iso-ruins', 'iso-temple', 'iso-cave', 'iso-cave-outlined', 'iso-mine', 'iso-mine-outlined', 'iso-bridge', 'iso-oasis'],
  ['fog', 'cloud', 'storm-cloud', 'tornado', 'sea-waves', 'iso-cloud'],
];
const off = { size: false, rotation: false, mirror: false, variant: false };
function placed(kind: string): PlacedSymbol {
  expect(isSymbolKind(kind), `registered S4 placement ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing S4 kind ${kind}`);
  return { kind, x: 128, y: 128, scale: 1.35 };
}
function editor(kind: string): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  store.loadProject(createMapProject({ width: 512, height: 512 }));
  store.selectTool('place-symbol');
  store.selectSymbolKind(placed(kind).kind);
  store.setSymbolScale(1.35);
  store.setScatterRadius(16);
  store.setScatterDensity(1);
  return store;
}

describe('S4 placement contracts', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [{ provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 }],
  }));
  afterEach(() => TestBed.resetTestingModule());

  it('S4 Single and Scatter preserve category randomisation land filtering locks and exact stroke history', () => {
    for (const kind of kinds) {
      const base = placed(kind);
      const store = editor(kind);
      store.setLayerLocked('symbols', true);
      store.placeSymbol(base);
      store.setSymbolPlacementMode('scatter');
      expect(store.beginScatterStroke(base)).toBe(false);
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      store.setLayerLocked('symbols', false);
      store.setSymbolPlacementMode('single');
      store.placeSymbol(base);
      expect(store.project.symbols).toEqual([base]);
      store.undo();
      expect(store.project.symbols).toEqual([]);
      store.selectSymbolKind('mountain');
      store.setSymbolScale(3);
      store.redo();
      expect(store.project.symbols).toEqual([base]);
    }
    for (const pool of pools) {
      for (const selected of pool) {
        const base = placed(selected);
        expect(randomisePlacedSymbol(base, off, () => { throw new Error('randomisation is off'); })).toEqual(base);
        for (const [index, kind] of pool.entries()) {
          const sample = (index + 0.5) / pool.length;
          expect(randomisePlacedSymbol(base, { ...off, variant: true }, () => sample)).toEqual({ ...base, kind });
          for (const effect of ['size', 'rotation', 'mirror'] as const) {
            const options = { ...off, [effect]: true };
            const control = randomisePlacedSymbol(base, options, () => 0.25);
            let cursor = 0;
            const draws = [0.25, sample];
            const actual = randomisePlacedSymbol(base, { ...options, variant: true }, () => {
              if (cursor >= draws.length) throw new Error('Unexpected extra random draw');
              return draws[cursor++];
            });
            expect(actual).toEqual({ ...control, kind });
            expect(cursor).toBe(draws.length);
          }
        }
      }
    }
    for (const kind of ['bush', 'jungle-tree', 'fog', 'cloud']) {
      for (const terrain of [TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land]) {
        for (const onlyOnLand of [false, true]) {
          const store = editor(kind);
          store.project.terrain.fill(terrain);
          store.setSymbolPlacementMode('scatter');
          store.setSymbolScale(MIN_SYMBOL_SCALE);
          store.setScatterOnlyOnLand(onlyOnLand);
          store.selectSymbolKind(placed(kind).kind);
          expect(store.scatterOnlyOnLand()).toBe(onlyOnLand);
          for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
            store.setSymbolRandomisation(effect, true);
          expect(store.beginScatterStroke({ x: 128, y: 128 })).toBe(true);
          store.extendScatterStroke({ x: 384, y: 128 });
          store.endScatterStroke();
          const accepted = store.project.symbols.map((symbol) => ({ ...symbol }));
          if (onlyOnLand && terrain !== TerrainCode.Land) {
            expect(accepted).toEqual([]);
            expect(store.canUndo()).toBe(false);
          } else {
            expect(accepted.length).toBeGreaterThan(1);
            const pool = pools.find((entries) => entries.includes(kind))!;
            for (const symbol of accepted) expect(pool).toContain(symbol.kind);
            store.undo();
            expect(store.project.symbols).toEqual([]);
            expect(store.canUndo()).toBe(false);
            store.selectSymbolKind('mountain');
            for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
              store.setSymbolRandomisation(effect, false);
            store.redo();
            expect(store.project.symbols).toEqual(accepted);
          }
        }
      }
      const selected = editor(kind);
      selected.setSymbolPlacementMode('scatter');
      selected.setScatterOnlyOnLand(false);
      selected.setSymbolScale(MIN_SYMBOL_SCALE);
      expect(selected.beginScatterStroke({ x: 128, y: 128 })).toBe(true);
      selected.extendScatterStroke({ x: 384, y: 128 });
      selected.endScatterStroke();
      expect(selected.project.symbols.length).toBeGreaterThan(1);
      expect(selected.project.symbols.every((symbol) => symbol.kind === kind)).toBe(true);
    }
  });
});
