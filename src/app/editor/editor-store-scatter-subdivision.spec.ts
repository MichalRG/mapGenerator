import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { createMapProject, type MapProject } from '../map/map-project';
import { createPrng } from '../map/prng';
import { serializeProject } from '../map/project-file';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';

const first: Point = { x: 80.125, y: 80.25 };
const last: Point = { x: 4.562506249999956, y: 473.04805185143323 };
const split = (t: number): Point => ({
  x: first.x + (last.x - first.x) * t,
  y: first.y + (last.y - first.y) * t,
});

function land(): MapProject {
  const project = createMapProject({ width: 512, height: 512 });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  return project;
}

function saved(store: EditorStore): PlacedSymbol[] {
  return JSON.parse(serializeProject(store.project)).symbols;
}

function editor(randomise = false, project = land()): EditorStore {
  const store = TestBed.runInInjectionContext(() => new EditorStore());
  store.loadProject(project);
  store.selectTool('place-symbol');
  store.selectSymbolKind('conifer');
  store.setSymbolScale(0.25);
  store.setSymbolPlacementMode('scatter');
  store.setScatterRadius(32);
  store.setScatterDensity(4);
  store.setScatterOnlyOnLand(true);
  const preferences = store as EditorStore & {
    setSymbolRandomisation(effect: 'size' | 'rotation' | 'mirror' | 'variant', enabled: boolean): void;
  };
  expect(typeof preferences.setSymbolRandomisation).toBe('function');
  for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
    preferences.setSymbolRandomisation(effect, randomise);
  return store;
}

function stroke(store: EditorStore, points: readonly Point[]): PlacedSymbol[] {
  expect(store.beginScatterStroke(points[0])).toBe(true);
  for (const point of points.slice(1)) store.extendScatterStroke(point);
  const live = saved(store);
  const revision = store.documentRevision();
  store.endScatterStroke();
  expect(saved(store), 'release commits the preview without rerolling').toEqual(
    live,
  );
  expect(store.documentRevision()).toBe(revision);
  return saved(store);
}

describe('CL1 saved Scatter subdivision invariance', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SYMBOL_PLACEMENT_SEED_SOURCE,
          useValue: () => 7123 ^ 0x73636174,
        },
      ],
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('CL1 saves identical whole records for the reported straight run with all effects off', () => {
    const expected = stroke(editor(), [first, last]);
    expect(expected.length).toBeGreaterThan(0);
    for (const points of [
      [first, split(0.3), last],
      [first, split(0.1), split(0.3), split(0.6), split(0.9), last],
    ])
      expect.soft(stroke(editor(), points)).toEqual(expected);
  });

  it('CL1 saves identical whole records for the reported straight run with all effects on', () => {
    const expected = stroke(editor(true), [first, last]);
    expect(expected.length).toBeGreaterThan(0);
    expect(
      new Set(expected.map((symbol) => symbol.scale)).size,
    ).toBeGreaterThan(1);
    for (const points of [
      [first, split(0.3), last],
      [first, split(0.1), split(0.3), split(0.6), split(0.9), last],
    ])
      expect.soft(stroke(editor(true), points)).toEqual(expected);
  });

  it('CL1 carries radius cadence through turns reversal off-map travel and stationary input with exact history', () => {
    const store = editor();
    store.setScatterDensity(1);
    const radius = store.scatterRadius();
    // At density 1 and radius 32, each of these well-separated dabs accepts its first candidate.
    // Expected positions use the public PRNG and area-uniform circle rule, not the sampler.
    const next = createPrng(7123).next;
    const centres: Point[] = [
      { x: 128, y: 128 },
      { x: 128 + radius, y: 128 },
      { x: 128 + radius * 1.5, y: 128 + radius * 0.5 },
      { x: 128 + radius * 1.5, y: 128 + radius * 1.5 },
    ];
    const expected = centres.map((centre): PlacedSymbol => {
      const r = Math.sqrt(next()) * radius;
      const angle = next() * 2 * Math.PI;
      return {
        kind: 'conifer',
        scale: store.symbolScale(),
        x: centre.x + Math.cos(angle) * r,
        y: centre.y + Math.sin(angle) * r,
      };
    });
    expect(store.beginScatterStroke(centres[0])).toBe(true);
    expect(saved(store)).toEqual(expected.slice(0, 1));
    const stationary = saved(store);
    store.extendScatterStroke(centres[0]);
    expect(saved(store)).toEqual(stationary);
    store.extendScatterStroke({ x: 128 + radius * 1.5, y: 128 });
    expect(saved(store)).toEqual(expected.slice(0, 2));
    store.extendScatterStroke({ x: 128 + radius * 1.5, y: 128 + radius * 1.5 });
    expect(saved(store)).toEqual(expected);
    const path = [
      { x: 128 + radius * 1.5, y: 128 },
      { x: -radius * 3 - 5, y: 128 },
      { x: 256, y: 128 },
    ];
    store.extendScatterStroke(path[0]);
    const reversed = saved(store).slice(expected.length);
    expect(
      reversed.length,
      'reversal still emits the next radius-spaced dab',
    ).toBeGreaterThan(0);
    for (const record of reversed)
      expect(
        Math.hypot(record.x - centres[2].x, record.y - centres[2].y),
      ).toBeLessThanOrEqual(radius);
    for (const point of path.slice(1)) store.extendScatterStroke(point);
    const final = saved(store);
    expect(final.length).toBeGreaterThan(expected.length);
    store.extendScatterStroke(path[path.length - 1]);
    expect(saved(store)).toEqual(final);
    store.endScatterStroke();
    store.undo();
    expect(saved(store)).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(saved(store)).toEqual(final);

    const divided = editor();
    divided.setScatterDensity(1);
    stroke(divided, [
      centres[0],
      { x: 128 + radius * 1.5, y: 128 },
      { x: 128 + radius * 1.5, y: 128 + radius * 1.5 },
      path[0],
      { x: 0, y: 128 },
      path[1],
      { x: -radius, y: 128 },
      { x: radius, y: 128 },
      path[2],
    ]);
    expect(saved(divided)).toEqual(final);
  });

  it('CL1 preserves acceptance and subsequent seeded strokes after subdivisions near map bounds and the symbol cap', () => {
    for (const count of [0, MAX_SYMBOLS - 17]) {
      const source = (): MapProject => {
        const map = land();
        map.symbols = Array.from({ length: count }, () => ({
          kind: 'tower',
          x: map.width - 0.123456789,
          y: 0.123456789,
          scale: 0.25,
        }));
        return map;
      };
      for (const randomise of [false, true]) {
        const sparse = editor(randomise, source());
        const dense = editor(randomise, source());
        const expected = stroke(sparse, [first, last]);
        const actual = stroke(dense, [first, split(0.3), split(0.7), last]);
        expect(expected.length).toBeGreaterThan(count);
        expect.soft(actual).toEqual(expected);
        expect(actual.slice(0, count)).toEqual(source().symbols);
        expect(actual.length).toBeLessThanOrEqual(MAX_SYMBOLS);
        if (count) {
          expect(actual).toHaveLength(MAX_SYMBOLS);
          for (const store of [sparse, dense]) {
            store.undo();
            expect(saved(store)).toHaveLength(count);
          }
        }
        const followUp = [
          { x: 400, y: 80 },
          { x: 400, y: 400 },
        ];
        const denseStart = saved(dense).length,
          sparseStart = saved(sparse).length;
        const denseNext = stroke(dense, followUp).slice(denseStart);
        const sparseNext = stroke(sparse, followUp).slice(sparseStart);
        expect(denseNext.length).toBeGreaterThan(0);
        expect.soft(denseNext).toEqual(sparseNext);
      }
    }
  });
});
