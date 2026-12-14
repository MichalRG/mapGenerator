import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { createPrng } from '../map/prng';
import { SYMBOL_CATEGORIES } from '../map/symbol-categories';
import {
  randomisePlacedSymbol,
  type SymbolRandomisation,
} from '../map/symbol-placement';
import { SymbolScatterStroke } from '../map/symbol-scatter';
import {
  isSymbolKind,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  type PlacedSymbol,
} from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';

const sea = ['ship', 'sailing-ship', 'pirate-ship', 'big-fish', 'whirlpool', 'iso-ship', 'iso-sailing-ship'];
const off: SymbolRandomisation = {
  size: false,
  rotation: false,
  mirror: false,
  variant: false,
};

function symbol(kind: string, scale = 1.35): PlacedSymbol {
  expect(isSymbolKind(kind), `registered Sea kind ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing Sea kind ${kind}`);
  return { kind, x: 128, y: 128, scale };
}

function editor(kind: string, mode: 'single' | 'scatter'): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  store.loadProject(createMapProject({ width: 512, height: 512 }));
  store.selectTool('place-symbol');
  store.selectSymbolKind(symbol(kind).kind);
  store.setSymbolScale(1.35);
  store.setSymbolPlacementMode(mode);
  store.setScatterOnlyOnLand(false);
  store.setScatterRadius(4);
  store.setScatterDensity(1);
  return store;
}

describe('S3 Sea placement and sampling', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('S3 controlled Sea draws reach every variant with independent effects and unchanged Single Scatter draw order', () => {
    const map = createMapProject({ width: 512, height: 512 });
    for (const selected of sea) {
      const base = symbol(selected);
      for (const effect of ['size', 'rotation', 'mirror'] as const) {
        for (const draw of [0, 0.5 - Number.EPSILON, 0.5, 1 - Number.EPSILON]) {
          const options = { ...off, [effect]: true };
          const expected = { ...base };
          if (effect === 'size') expected.scale *= 0.85 + draw * 0.3;
          if (effect === 'rotation' && draw !== 0.5)
            expected.rotation = -8 + draw * 16;
          if (effect === 'mirror' && draw < 0.5) expected.mirror = true;
          expect(randomisePlacedSymbol(base, options, () => draw)).toEqual(
            expected,
          );
          let cursor = 0;
          const draws = [0, 0, draw];
          const next = vi.fn(() => draws[cursor++]);
          const stroke = new SymbolScatterStroke(
            map,
            [],
            { ...base, ...options, radius: 4, density: 1, onlyOnLand: false },
            next,
          );
          expect(stroke.sampleTo(base)).toEqual([expected]);
          expect(next).toHaveBeenCalledTimes(draws.length);
        }
        for (const mode of ['single', 'scatter'] as const) {
          const store = editor(selected, mode);
          store.setSymbolRandomisation(effect, true);
          if (mode === 'single') store.placeSymbol(base);
          else {
            expect(store.beginScatterStroke(base)).toBe(true);
            store.endScatterStroke();
          }
          expect(store.project.symbols).toHaveLength(1);
          const record = store.project.symbols[0];
          expect(record.kind).toBe(selected);
          if (effect === 'size') {
            expect(record.scale).not.toBe(base.scale);
            expect(record.scale).toBeGreaterThanOrEqual(base.scale * 0.85);
            expect(record.scale).toBeLessThanOrEqual(base.scale * 1.15);
          } else expect(record.scale).toBe(base.scale);
          if (effect === 'rotation') {
            expect(Math.abs(record.rotation ?? 0)).toBeGreaterThan(0);
            expect(Math.abs(record.rotation ?? 0)).toBeLessThanOrEqual(8);
          } else expect(record).not.toHaveProperty('rotation');
          if (effect !== 'mirror') expect(record).not.toHaveProperty('mirror');
          else {
            const next = createPrng(
              mode === 'single' ? 918273 : 918273 ^ 0x73636174,
            ).next;
            if (mode === 'scatter') {
              next();
              next();
            }
            expect(record.mirror ?? false).toBe(next() < 0.5);
          }
        }
      }
      expect(
        randomisePlacedSymbol(
          { ...base, scale: MIN_SYMBOL_SCALE },
          { ...off, size: true },
          () => 0,
        ).scale,
      ).toBe(MIN_SYMBOL_SCALE);
      expect(
        randomisePlacedSymbol(
          { ...base, scale: MAX_SYMBOL_SCALE },
          { ...off, size: true },
          () => 1 - Number.EPSILON,
        ).scale,
      ).toBe(MAX_SYMBOL_SCALE);
      for (const [index, expectedKind] of sea.entries()) {
        const variantDraw = (index + 0.5) / sea.length;
        for (const options of [
          off,
          { ...off, variant: true },
          { size: true, rotation: true, mirror: true, variant: true },
        ]) {
          const variation = options.size
            ? [0.25, 0.75, 0.125, variantDraw]
            : options.variant
              ? [variantDraw]
              : [];
          const expected = {
            ...base,
            kind: options.variant ? expectedKind : selected,
            ...(options.size
              ? {
                  scale: base.scale * (0.85 + 0.25 * 0.3),
                  rotation: 4,
                  mirror: true,
                }
              : {}),
          };
          for (const scatter of [false, true]) {
            const draws = [...(scatter ? [0, 0] : []), ...variation];
            let consumed = 0;
            const next = vi.fn(() => {
              expect(
                consumed,
                'no extra position or variation draws',
              ).toBeLessThan(draws.length);
              return draws[consumed++];
            });
            const actual = scatter
              ? new SymbolScatterStroke(
                  map,
                  [],
                  {
                    ...base,
                    ...options,
                    radius: 4,
                    density: 1,
                    onlyOnLand: false,
                  },
                  next,
                ).sampleTo(base)
              : [randomisePlacedSymbol(base, options, next)];
            expect(actual, `${selected} -> ${expectedKind}`).toEqual([
              expected,
            ]);
            expect(next).toHaveBeenCalledTimes(draws.length);
          }
        }
      }
    }
    for (const category of SYMBOL_CATEGORIES.filter(
      (entry) => entry.id !== 'sea',
    )) {
      const base = symbol(category.kinds[0]);
      for (const [index, kind] of category.kinds.entries())
        expect(
          randomisePlacedSymbol(
            base,
            { ...off, variant: true },
            () => (index + 0.5) / category.kinds.length,
          ).kind,
        ).toBe(kind);
    }
  });

  it('S3 Sea Scatter honors the explicit land filter and replays one complete stroke without rerolling', () => {
    for (const kind of sea) {
      for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
        const blocked = editor(kind, 'scatter');
        blocked.project.terrain.fill(terrain);
        blocked.setScatterOnlyOnLand(true);
        blocked.selectSymbolKind(symbol(kind).kind);
        expect(blocked.scatterOnlyOnLand()).toBe(true);
        expect(blocked.beginScatterStroke({ x: 128, y: 128 })).toBe(true);
        blocked.extendScatterStroke({ x: 384, y: 128 });
        blocked.endScatterStroke();
        expect(blocked.project.symbols).toEqual([]);
        expect(blocked.canUndo()).toBe(false);
      }
      for (const random of [false, true]) {
        const store = editor(kind, 'scatter');
        store.project.symbols.push({ kind: 'ship', x: 5, y: 5, scale: 1 });
        const prefix = store.project.symbols.map((record) => ({ ...record }));
        store.setSymbolScale(MIN_SYMBOL_SCALE);
        store.setScatterRadius(16);
        for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
          store.setSymbolRandomisation(effect, random);
        store.selectSymbolKind(symbol(kind).kind);
        expect(store.scatterOnlyOnLand()).toBe(false);
        expect(store.beginScatterStroke({ x: 128, y: 128 })).toBe(true);
        store.extendScatterStroke({ x: 384, y: 128 });
        store.endScatterStroke();
        const after = store.project.symbols.map((record) => ({ ...record }));
        expect(after.length).toBeGreaterThan(prefix.length);
        for (const record of after.slice(prefix.length)) {
          if (random) expect(sea).toContain(record.kind);
          else expect(record).toMatchObject({ kind, scale: MIN_SYMBOL_SCALE });
        }
        store.undo();
        expect(store.project.symbols).toEqual(prefix);
        expect(store.canUndo()).toBe(false);
        store.selectSymbolKind('mountain');
        store.setSymbolScale(3);
        store.setScatterOnlyOnLand(true);
        for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
          store.setSymbolRandomisation(effect, !random);
        store.redo();
        expect(store.project.symbols).toEqual(after);
      }
    }
  });
});
