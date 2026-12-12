/// <reference types="node" />
import { createHash } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { generateLandmass } from '../map/landmass';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { randomisePlacedSymbol } from '../map/symbol-placement';
import {
  isSymbolKind,
  MIN_SYMBOL_SCALE,
  type PlacedSymbol,
} from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';
import type { GenerationClient } from './generation-client';

const kinds = [
  'walled-town',
  'castle-town',
  'cathedral-city',
  'market-town',
  'manor',
  'harbour-town',
  'stone-cottages',
  'round-walled-town',
];
const settlementSources = ['city', 'village', 'camp', 'port', 'hamlet', 'town', ...kinds];
const isoSettlements = ['iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port'];
const settlements = [
  ...settlementSources,
  ...[...settlementSources, ...isoSettlements].map((kind) => `${kind}-monochrome`),
  ...isoSettlements,
];
const off = { size: false, rotation: false, mirror: false, variant: false };
type Mode = 'single' | 'scatter';

function placed(kind: string, index = 0): PlacedSymbol {
  expect(isSymbolKind(kind), `registered S6 kind ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing S6 kind ${kind}`);
  return { kind, x: 64 + index * 64, y: 128, scale: 1.35 };
}
function editor(kind: string, mode: Mode): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  const project = createMapProject({ width: 512, height: 512 });
  project.terrain.fill(TerrainCode.Land);
  store.loadProject(project);
  store.selectTool('place-symbol');
  store.selectSymbolKind(placed(kind).kind);
  store.setSymbolPlacementMode(mode);
  store.setSymbolScale(MIN_SYMBOL_SCALE);
  store.setScatterRadius(16);
  store.setScatterDensity(2);
  store.setScatterOnlyOnLand(true);
  return store;
}
function records(store: EditorStore): PlacedSymbol[] {
  return store.project.symbols.map((symbol) => ({ ...symbol }));
}
function paint(store: EditorStore, mode: Mode): void {
  if (mode === 'single') {
    for (const x of [64, 192, 320]) store.placeSymbol({ x, y: 128 });
  } else {
    expect(store.beginScatterStroke({ x: 64, y: 128 })).toBe(true);
    store.extendScatterStroke({ x: 320, y: 128 });
    store.endScatterStroke();
  }
  expect(store.project.symbols.length).toBeGreaterThan(1);
}
function replay(store: EditorStore, mode: Mode): void {
  const saved = records(store);
  const steps = mode === 'single' ? saved.length : 1;
  for (let i = 0; i < steps; i++) store.undo();
  expect(store.project.symbols).toEqual([]);
  store.selectSymbolKind('mountain');
  store.setSymbolScale(3);
  store.setRandomSymbolShade(false);
  store.setSymbolShadePreference('fixed', 1);
  for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
    store.setSymbolRandomisation(effect, false);
  for (let i = 0; i < steps; i++) store.redo();
  expect(store.project.symbols).toEqual(saved);
  const file = parseSaved(store);
  for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
    store.setSymbolRandomisation(effect, true);
  store.setRandomSymbolShade(true);
  store.loadProject(file);
  expect(store.project.symbols).toEqual(saved);
}
function parseSaved(store: EditorStore) {
  const result = parseProjectFile(serializeProject(store.project));
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('S6 placement sampling shade history and generation', () => {
  beforeEach(() =>
    TestBed.configureTestingModule({
      providers: [
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    }),
  );
  afterEach(() => TestBed.resetTestingModule());

  it('S6 Single and Scatter retain selected kinds fixed or seeded random shade and exact replay including shade edits', () => {
    for (const kind of ['town', ...kinds]) {
      for (const mode of ['single', 'scatter'] as const) {
        for (const random of [false, true]) {
          const store = editor(kind, mode),
            twin = editor(kind, mode);
          for (const target of [store, twin]) {
            target.setSymbolShadePreference('fixed', -0.375);
            target.setSymbolShadePreference('darkest', 0.2);
            target.setSymbolShadePreference('lightest', 0.7);
            target.setRandomSymbolShade(random);
            paint(target, mode);
          }
          const saved = records(store);
          expect(saved).toEqual(records(twin));
          for (const symbol of saved) {
            expect(symbol.kind).toBe(kind);
            expect(symbol.scale).toBe(MIN_SYMBOL_SCALE);
            expect(symbol.rotation ?? 0).toBe(0);
            expect(symbol.mirror ?? false).toBe(false);
            if (random) {
              expect(symbol.shade).toBeGreaterThanOrEqual(0.2);
              expect(symbol.shade).toBeLessThanOrEqual(0.7);
            } else expect(symbol.shade).toBe(-0.375);
          }
          if (random)
            expect(
              new Set(saved.map((symbol) => symbol.shade)).size,
            ).toBeGreaterThan(1);
          if (mode === 'single') {
            store.selectTool('select-symbol');
            store.selectSymbolAt(saved[0]);
            store.endSymbolDrag();
            expect(store.selectedSymbolIndex()).toBe(0);
            expect(store.setSelectedSymbolShade(0.6123456789)).toBe(true);
            const after = [
              { ...saved[0], shade: 0.6123456789 },
              ...saved.slice(1),
            ];
            expect(store.project.symbols).toEqual(after);
            store.undo();
            expect(store.project.symbols).toEqual(saved);
            store.redo();
            expect(store.project.symbols).toEqual(after);
            store.undo();
          }
          replay(store, mode);
        }
      }
    }
    for (const mode of ['single', 'scatter'] as const) {
      const store = editor('manor', mode);
      for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
        store.setSymbolRandomisation(effect, true);
      paint(store, mode);
      for (const symbol of store.project.symbols)
        expect(settlements).toContain(symbol.kind);
      replay(store, mode);
    }
  });

  it('S6 controlled variant draws cover every Settlements interval and preserve independent size rotation and mirror draws', () => {
    const base: PlacedSymbol = { kind: 'city', x: 12.5, y: 28.75, scale: 1.35 };
    for (const [index, kind] of settlements.entries()) {
      for (const draw of [
        index / settlements.length,
        (index + 0.5) / settlements.length,
        index === settlements.length - 1
          ? 1 - Number.EPSILON
          : (index + 0.9) / settlements.length,
      ]) {
        expect(
          randomisePlacedSymbol(base, { ...off, variant: true }, () => draw),
        ).toEqual({ ...base, kind });
        for (const options of [
          { ...off, size: true },
          { ...off, rotation: true },
          { ...off, mirror: true },
          { size: true, rotation: true, mirror: true, variant: false },
        ]) {
          const draws = [0.125, 0.75, 0.25];
          let cursor = 0;
          const control = randomisePlacedSymbol(
            base,
            options,
            () => draws[cursor++],
          );
          const effectCount = cursor;
          cursor = 0;
          const actual = randomisePlacedSymbol(
            base,
            { ...options, variant: true },
            () => (cursor < effectCount ? draws[cursor++] : (cursor++, draw)),
          );
          expect(actual).toEqual({ ...control, kind });
          expect(cursor).toBe(effectCount + 1);
        }
      }
    }
    for (const selected of settlements) {
      const chosen = placed(selected);
      expect(
        randomisePlacedSymbol(chosen, off, () => {
          throw new Error('Random variant is off');
        }),
      ).toEqual(chosen);
      for (const [index, kind] of settlements.entries())
        expect(
          randomisePlacedSymbol(
            chosen,
            { ...off, variant: true },
            () => (index + 0.5) / settlements.length,
          ).kind,
        ).toBe(kind);
    }
  });

  it('S6 Generate keeps pinned output unchanged and carries manual settlements only for same-size Keep existing', async () => {
    const options = {
      seed: 42,
      style: 'continents' as const,
      landAmount: 0.4,
      decorate: true,
    };
    const size = { width: 2048, height: 1536 };
    const generated = generateLandmass(options, size);
    const hash = (value: Uint8Array | string) =>
      createHash('sha256').update(value).digest('hex');
    expect(hash(generated.terrain)).toBe(
      'fe61db18565836d11831121b8fe38e412c0e7bf647382c69ea7424bf1e6e6f74',
    );
    expect(hash(generated.biome)).toBe(
      'ea0ce7bfa1e938ecbb0a661d14066fafeec08c296d70e6858ec9870f932a0d0d',
    );
    expect(hash(JSON.stringify(generated.symbols))).toBe(
      'e8bc9223793953d6dfe11a849a5575445c0fb505d794d634b2f31a8ea4c46d09',
    );
    expect(
      generated.symbols.every((symbol) => !kinds.includes(symbol.kind)),
    ).toBe(true);
    const target = { width: 640, height: 384 };
    const resized = generateLandmass(options, target);
    expect(
      resized.symbols.every((symbol) => !kinds.includes(symbol.kind)),
    ).toBe(true);
    const manual = kinds.map((kind, i) => ({
      ...placed(kind, i),
      rotation: i % 2 ? -17 : 32,
      mirror: i % 2 === 0,
      shade: -0.37 + i * 0.1,
      name: `Manual ${kind}`,
      description: 'Preserve exactly',
    }));
    for (const mode of ['keep', 'replace', 'resize'] as const) {
      const store = TestBed.runInInjectionContext(() => new EditorStore());
      const project = createMapProject(size);
      project.symbols = manual.map((symbol) => ({ ...symbol }));
      store.loadProject(project);
      const before = serializeProject(project);
      const client: GenerationClient = {
        generate: async (request) => generateLandmass(request.options, request),
        dispose: () => undefined,
      };
      store.setGenerationClient(client);
      try {
        expect(
          await store.generateMapFromDialog(
            options,
            mode !== 'replace',
            mode === 'resize' ? target : size,
          ),
        ).toBe('applied');
        const wanted =
          mode === 'keep'
            ? [...manual, ...generated.symbols]
            : mode === 'resize'
              ? resized.symbols
              : generated.symbols;
        expect(store.project.symbols).toEqual(wanted);
        expect([store.project.width, store.project.height]).toEqual(
          mode === 'resize'
            ? [target.width, target.height]
            : [size.width, size.height],
        );
        if (mode !== 'resize') {
          store.undo();
          expect(serializeProject(store.project)).toBe(before);
          store.redo();
          expect(store.project.symbols).toEqual(wanted);
        }
      } finally {
        store.setGenerationClient(null);
      }
    }
  });
});
