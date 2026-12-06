import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { mapToCellIndex } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { randomisePlacedSymbol } from '../map/symbol-placement';
import {
  isSymbolKind,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  SYMBOL_DESIGN_SIZE,
  type PlacedSymbol,
} from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';

const creatures = [
  'deer',
  'wolf',
  'brown-bear',
  'polar-bear',
  'camel',
  'horse',
  'horse-herd',
  'sheep',
  'cow',
  'beaver',
  'flying-dragon',
  'griffin',
  'eagle',
  'sea-serpent',
  'sea-snake',
];
const off = { size: false, rotation: false, mirror: false, variant: false };
function creature(kind: string, x = 128, y = 128): PlacedSymbol {
  expect(isSymbolKind(kind), `Creatures registers ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Unregistered creature ${kind}`);
  return { kind, x, y, scale: 1.35 };
}
function editor(
  kind = 'deer',
  mode: 'single' | 'scatter' = 'single',
  terrain: TerrainCode = TerrainCode.Land,
) {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  const project = createMapProject({ width: 2048, height: 2048 });
  project.terrain.fill(terrain);
  store.loadProject(project);
  store.selectTool('place-symbol');
  store.selectSymbolKind(kind);
  store.setSymbolScale(1.35);
  store.setSymbolPlacementMode(mode);
  for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
    store.setSymbolRandomisation(effect, false);
  return store;
}
function press(store: EditorStore, index: number) {
  const point = {
    x: 64 + (index % 12) * 144,
    y: 64 + Math.floor(index / 12) * 144,
  };
  if (store.symbolPlacementMode() === 'single') store.placeSymbol(point);
  else {
    expect(store.beginScatterStroke(point)).toBe(true);
    store.endScatterStroke();
  }
}
const copy = (store: EditorStore) =>
  store.project.symbols.map((item) => ({ ...item }));

describe('S9 creature placement', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    }),
  );
  afterEach(() => TestBed.resetTestingModule());

  it('S9 Single places exactly the chosen creature at its anchor and scale with R2 off', () => {
    for (const kind of creatures) {
      const store = editor(kind);
      store.placeSymbol({ x: 128, y: 128 });
      expect(store.project.symbols).toEqual([creature(kind)]);
    }
  });

  it('S9 independent size rotation and mirror randomisation preserves other fields and clamps scale', () => {
    for (const kind of creatures) {
      const base = creature(kind);
      expect(
        randomisePlacedSymbol(base, { ...off, size: true }, () => 0.25),
      ).toEqual({ ...base, scale: base.scale * (0.85 + 0.25 * 0.3) });
      expect(
        randomisePlacedSymbol(base, { ...off, rotation: true }, () => 0.75),
      ).toEqual({ ...base, rotation: 4 });
      expect(
        randomisePlacedSymbol(base, { ...off, mirror: true }, () => 0.25),
      ).toEqual({ ...base, mirror: true });
      expect(
        randomisePlacedSymbol(base, { ...off, mirror: true }, () => 0.75),
      ).toEqual(base);
      for (const [scale, draw, limit] of [
        [MIN_SYMBOL_SCALE, 0, MIN_SYMBOL_SCALE],
        [MAX_SYMBOL_SCALE, 1 - Number.EPSILON, MAX_SYMBOL_SCALE],
      ]) {
        expect(
          randomisePlacedSymbol(
            { ...base, scale },
            { ...off, size: true },
            () => draw,
          ),
        ).toEqual({ ...base, scale: limit });
      }
    }
  });

  it('S9 Random variant reaches the entire Creatures pool in Single and sea Scatter', () => {
    for (const selected of creatures) {
      for (const [index, kind] of creatures.entries())
        expect(
          randomisePlacedSymbol(
            creature(selected),
            { ...off, variant: true },
            () => (index + 0.5) / creatures.length,
          ).kind,
        ).toBe(kind);
    }
    for (const mode of ['single', 'scatter'] as const) {
      const store = editor('deer', mode, TerrainCode.Sea);
      store.setScatterOnlyOnLand(false);
      store.setScatterRadius(4);
      store.setScatterDensity(1);
      store.setSymbolRandomisation('variant', true);
      for (let i = 0; i < 120; i++) press(store, i);
      expect(store.project.symbols).toHaveLength(120);
      expect(new Set(store.project.symbols.map((item) => item.kind))).toEqual(
        new Set(creatures),
      );
      expect(store.scatterOnlyOnLand()).toBe(false);
    }
  });

  it('S9 Scatter respects swept radius density spacing and explicit Sea and Water filtering', () => {
    creature('deer');
    const stroke = (store: EditorStore) => {
      store.setScatterRadius(64);
      store.setScatterDensity(1);
      expect(store.beginScatterStroke({ x: 200, y: 256 })).toBe(true);
      store.extendScatterStroke({ x: 1000, y: 256 });
      store.endScatterStroke();
    };
    const store = editor('beaver', 'scatter');
    stroke(store);
    const sparse = copy(store);
    expect(sparse.length).toBeGreaterThan(1);
    for (const symbol of sparse) {
      expect(symbol.kind).toBe('beaver');
      expect(
        Math.hypot(
          symbol.x - Math.min(1000, Math.max(200, symbol.x)),
          symbol.y - 256,
        ),
      ).toBeLessThanOrEqual(store.scatterRadius());
      expect(
        store.project.terrain[
          mapToCellIndex(store.project, symbol.x, symbol.y)
        ],
      ).toBe(TerrainCode.Land);
    }
    for (let i = 0; i < sparse.length; i++)
      for (const other of sparse.slice(i + 1))
        expect(
          Math.hypot(sparse[i].x - other.x, sparse[i].y - other.y),
        ).toBeGreaterThanOrEqual(
          (SYMBOL_DESIGN_SIZE / 8) * (sparse[i].scale + other.scale),
        );
    const dense = editor('beaver', 'scatter');
    dense.setScatterRadius(64);
    dense.setScatterDensity(16);
    expect(dense.beginScatterStroke({ x: 200, y: 256 })).toBe(true);
    dense.extendScatterStroke({ x: 1000, y: 256 });
    dense.endScatterStroke();
    expect(dense.project.symbols.length).toBeGreaterThan(sparse.length);
    for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
      for (const kind of creatures) {
        const filtered = editor(kind, 'scatter', terrain);
        stroke(filtered);
        expect(filtered.project.symbols).toEqual([]);
        expect(filtered.canUndo()).toBe(false);
        expect(filtered.scatterOnlyOnLand()).toBe(true);
      }
    }
    for (const kind of ['sea-serpent', 'flying-dragon', 'griffin', 'eagle']) {
      const water = editor(kind, 'scatter', TerrainCode.Sea);
      water.setScatterOnlyOnLand(false);
      water.selectSymbolKind(kind);
      expect(water.scatterOnlyOnLand()).toBe(false);
      stroke(water);
      expect(water.project.symbols.length).toBeGreaterThan(1);
      expect(water.project.symbols.every((item) => item.kind === kind)).toBe(
        true,
      );
    }
  });

  it('S9 Single and captured Scatter are single undo actions and Redo never rerolls records', () => {
    creature('flying-dragon');
    for (const mode of ['single', 'scatter'] as const) {
      const store = editor('flying-dragon', mode),
        twin = editor('flying-dragon', mode);
      for (const target of [store, twin]) {
        target.setScatterRadius(64);
        for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
          target.setSymbolRandomisation(effect, true);
        target.setSymbolShadePreference('darkest', -0.7);
        target.setSymbolShadePreference('lightest', 0.7);
        target.setRandomSymbolShade(true);
      }
      if (mode === 'single') {
        for (const target of [store, twin])
          target.placeSymbol({ x: 200, y: 256 });
      } else {
        for (const target of [store, twin])
          expect(target.beginScatterStroke({ x: 200, y: 256 })).toBe(true);
        store.selectSymbolKind('camel');
        store.setSymbolScale(3);
        store.setScatterRadius(4);
        store.setScatterDensity(16);
        store.setScatterOnlyOnLand(false);
        store.setRandomSymbolShade(false);
        store.setSymbolShadePreference('fixed', 1);
        for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
          store.setSymbolRandomisation(effect, false);
        for (const target of [store, twin]) {
          target.extendScatterStroke({ x: 1000, y: 256 });
          target.endScatterStroke();
        }
      }
      const saved = copy(store);
      expect(saved.length).toBeGreaterThan(0);
      expect(saved).toEqual(twin.project.symbols);
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(store.project.symbols).toEqual(saved);
    }
  });

  it('S9 fixed and sampled shade survive later placement preference changes in both modes', () => {
    creature('polar-bear');
    for (const mode of ['single', 'scatter'] as const) {
      for (const random of [false, true]) {
        const store = editor('polar-bear', mode);
        store.setScatterRadius(4);
        store.setScatterDensity(1);
        store.setSymbolShadePreference('fixed', -0.375);
        store.setSymbolShadePreference('darkest', -0.7);
        store.setSymbolShadePreference('lightest', 0.7);
        store.setRandomSymbolShade(random);
        for (let i = 0; i < 6; i++) press(store, i);
        const saved = copy(store);
        expect(saved).toHaveLength(6);
        for (const record of saved) {
          if (!random) expect(record.shade).toBe(-0.375);
          else {
            expect(record.shade).toBeGreaterThanOrEqual(-0.7);
            expect(record.shade).toBeLessThanOrEqual(0.7);
          }
        }
        if (random)
          expect(
            new Set(saved.map((record) => record.shade)).size,
          ).toBeGreaterThan(1);
        store.setRandomSymbolShade(!random);
        store.setSymbolShadePreference('fixed', 1);
        expect(store.project.symbols).toEqual(saved);
      }
    }
  });

  it('S9 Select shade edits only the selected creature with undo and unchanged placement preferences', () => {
    creature('deer');
    const store = editor();
    store.setSymbolShadePreference('fixed', -0.375);
    press(store, 0);
    press(store, 1);
    const saved = copy(store),
      preferences = { ...store.symbolShadePreferences() };
    store.selectTool('select-symbol');
    store.selectSymbolAt(saved[0]);
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    expect(store.setSelectedSymbolShade(0.6)).toBe(true);
    expect(store.project.symbols).toEqual([
      { ...saved[0], shade: 0.6 },
      saved[1],
    ]);
    expect(store.symbolShadePreferences()).toEqual(preferences);
    store.undo();
    expect(store.project.symbols).toEqual(saved);
    store.redo();
    expect(store.project.symbols).toEqual([
      { ...saved[0], shade: 0.6 },
      saved[1],
    ]);
    expect(store.symbolShadePreferences()).toEqual(preferences);
  });

  it('S9 Select and Erase use transformed design boxes and ordinary y x placement depth for flight', () => {
    const dragon = { ...creature('flying-dragon'), rotation: 45, mirror: true };
    const deer = creature('deer');
    const castle: PlacedSymbol = { kind: 'castle', x: 128, y: 128, scale: 1 };
    for (const [symbols, index] of [
      [[{ ...dragon, y: 129 }, deer, castle], 0],
      [[dragon, { ...deer, x: 129 }, castle], 1],
      [[deer, castle, dragon], 2],
      [[dragon, deer, castle], 2],
    ] as [PlacedSymbol[], number][]) {
      const store = editor();
      const project = createMapProject({ width: 512, height: 512 });
      project.symbols = symbols.map((record) => ({ ...record }));
      store.loadProject(project);
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 128, y: 128 });
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(index);
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 128, y: 128 });
      expect(store.project.symbols).toEqual(
        symbols.filter((_item, i) => i !== index),
      );
      store.undo();
      expect(store.project.symbols).toEqual(symbols);
    }
    const store = editor();
    store.project.symbols = [dragon];
    store.selectTool('select-symbol');
    const half = (SYMBOL_DESIGN_SIZE * dragon.scale) / 2;
    store.selectSymbolAt({ x: dragon.x + half * 1.2, y: dragon.y });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: dragon.x + half * 1.2, y: dragon.y });
    expect(store.project.symbols).toEqual([]);
    store.undo();
    expect(store.project.symbols).toEqual([dragon]);
    store.selectTool('select-symbol');
    store.selectSymbolAt({
      x: dragon.x + half * Math.SQRT2 + 0.01,
      y: dragon.y,
    });
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.setLayerVisible('symbols', false);
    store.selectTool('erase-symbol');
    store.eraseSymbolAt(dragon);
    expect(store.project.symbols).toEqual([dragon]);
  });
});
