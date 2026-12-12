import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { randomisePlacedSymbol } from '../map/symbol-placement';
import { isSymbolKind, type PlacedSymbol } from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';

const additions = ['blended-peak', 'blended-range', 'foothills', 'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge', 'hill-pair', 'hill-range', 'desert-hill', 'dune', 'dune-pair', 'dune-field', 'mountain-hills', 'mountain-dunes', 'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak', 'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined', 'iso-hill', 'iso-hill-outlined', 'iso-foothills', 'iso-foothills-outlined'];
const mountains = [
  'mountain',
  'mountain-range',
  'mountain-trio',
  'snowy-peak',
  'ice-mountains',
  'rock-mountains',
  'hill',
  ...additions,
];
const off = { size: false, rotation: false, mirror: false, variant: false };
function symbol(kind: string): PlacedSymbol {
  expect(isSymbolKind(kind), `registered mountain ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing mountain ${kind}`);
  return { kind, x: 128, y: 128, scale: 1.35 };
}
function editor(kind: string, mode: 'single' | 'scatter'): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  const project = createMapProject({ width: 2048, height: 2048 });
  project.terrain.fill(TerrainCode.Land);
  store.loadProject(project);
  store.selectTool('place-symbol');
  store.selectSymbolKind(symbol(kind).kind);
  store.setSymbolScale(1.35);
  store.setSymbolPlacementMode(mode);
  store.setScatterRadius(4);
  store.setScatterDensity(1);
  return store;
}
function dab(store: EditorStore, index: number) {
  const point = {
    x: 64 + (index % 20) * 96,
    y: 64 + Math.floor(index / 20) * 96,
  };
  if (store.symbolPlacementMode() === 'single') store.placeSymbol(point);
  else {
    expect(store.beginScatterStroke(point)).toBe(true);
    store.endScatterStroke();
  }
}

describe('S7 Single and Scatter mountain contracts', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    }),
  );
  afterEach(() => TestBed.resetTestingModule());

  it('S7 Single and Scatter preserve selected kinds independent transforms shade and the full Mountains variant pool', () => {
    for (const kind of ['mountain', ...additions]) {
      const base = symbol(kind);
      expect(
        randomisePlacedSymbol(base, { ...off, size: true }, () => 0.25),
      ).toEqual({ ...base, scale: base.scale * (0.85 + 0.25 * 0.3) });
      expect(
        randomisePlacedSymbol(base, { ...off, rotation: true }, () => 0.75),
      ).toEqual({ ...base, rotation: 4 });
      expect(
        randomisePlacedSymbol(base, { ...off, mirror: true }, () => 0.25),
      ).toEqual({ ...base, mirror: true });
      let cursor = 0;
      const draws = [0.25, 0.75, 0.25, 0.5];
      expect(
        randomisePlacedSymbol(
          base,
          { ...off, size: true, rotation: true, mirror: true },
          () => draws[cursor++],
          {
            mode: 'random',
            darkest: 0.2,
            lightest: 0.7,
          },
        ),
      ).toEqual({
        ...base,
        scale: 1.35 * (0.85 + 0.25 * 0.3),
        rotation: 4,
        mirror: true,
        shade: 0.2 + 0.5 * (0.7 - 0.2),
      });
      for (const mode of ['single', 'scatter'] as const) {
        for (const random of [false, true]) {
          const store = editor(kind, mode),
            twin = editor(kind, mode);
          for (const target of [store, twin]) {
            for (const effect of ['size', 'rotation', 'mirror'] as const)
              target.setSymbolRandomisation(effect, random);
            target.setSymbolRandomisation('variant', false);
            target.setSymbolShadePreference('fixed', -0.375);
            target.setSymbolShadePreference('darkest', 0.2);
            target.setSymbolShadePreference('lightest', 0.7);
            target.setRandomSymbolShade(random);
            for (let i = 0; i < 6; i++) dab(target, i);
          }
          const saved = store.project.symbols.map((record) => ({ ...record }));
          expect(saved).toHaveLength(6);
          expect(saved).toEqual(twin.project.symbols);
          for (const record of saved) {
            expect(record.kind).toBe(kind);
            if (random) {
              expect(record.scale).toBeGreaterThanOrEqual(1.35 * 0.85);
              expect(record.scale).toBeLessThanOrEqual(1.35 * 1.15);
              expect(record.rotation ?? 0).toBeGreaterThanOrEqual(-8);
              expect(record.rotation ?? 0).toBeLessThanOrEqual(8);
              expect(record.shade).toBeGreaterThanOrEqual(0.2);
              expect(record.shade).toBeLessThanOrEqual(0.7);
            } else {
              expect(record.scale).toBe(1.35);
              expect(record.rotation ?? 0).toBe(0);
              expect(record.mirror ?? false).toBe(false);
              expect(record.shade).toBe(-0.375);
            }
          }
          if (random) {
            expect(
              new Set(saved.map((record) => record.scale)).size,
            ).toBeGreaterThan(1);
            expect(
              new Set(saved.map((record) => record.rotation)).size,
            ).toBeGreaterThan(1);
            expect(
              new Set(saved.map((record) => record.mirror ?? false)),
            ).toEqual(new Set([false, true]));
            expect(
              new Set(saved.map((record) => record.shade)).size,
            ).toBeGreaterThan(1);
          }
          store.undo();
          expect(store.project.symbols).toHaveLength(saved.length - 1);
          store.redo();
          expect(store.project.symbols).toEqual(saved);
        }
      }
    }
    for (const selected of mountains) {
      for (const [index, kind] of mountains.entries()) {
        expect(
          randomisePlacedSymbol(
            symbol(selected),
            { ...off, variant: true },
            () => (index + 0.5) / mountains.length,
          ).kind,
        ).toBe(kind);
      }
    }
    for (const mode of ['single', 'scatter'] as const) {
      for (const selected of ['mountain', 'blended-range']) {
        const samples: string[][] = [];
        for (const preference of ['classic', 'blended']) {
          const store = editor(selected, mode);
          const setStyle = Reflect.get(store, 'setGenerationMountainStyle');
          expect(typeof setStyle).toBe('function');
          setStyle.call(store, preference);
          store.setSymbolRandomisation('variant', true);
          for (let i = 0; i < 400; i++) dab(store, i);
          expect(
            new Set(store.project.symbols.map((record) => record.kind)),
          ).toEqual(new Set(mountains));
          samples.push(store.project.symbols.map((record) => record.kind));
        }
        expect(samples[0]).toEqual(samples[1]);
      }
    }
  });
});
