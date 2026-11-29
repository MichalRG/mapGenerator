import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { MAX_LABELS, type PlacedLabel } from '../map/labels';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../map/map-project';
import { MAX_PATHS, type GeneratedPath } from '../map/paths';
import { serializeProject } from '../map/project-file';
import { MAX_SYMBOLS } from '../map/symbols';
import { EditorStore } from './editor-store';
import {
  createWorkerGenerationClient,
  type GenerationWorker,
} from './generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from './generation-protocol';
import {
  admitGenerationItems,
  checkGenerationResult,
} from './generation-result';

interface Leg {
  pathIndex: number;
  startVertex: number;
  endVertex: number;
}
interface Link {
  fromSettlement: number;
  toSettlement: number;
  mode: 'main' | 'track';
  legs: Leg[];
}
interface Network extends GenerationResult {
  paths: GeneratedPath[];
  labels: PlacedLabel[];
  roadLinks: Link[];
}
const size = { width: 512, height: 512 };
const larger = { width: 768, height: 512 };

function project(dimensions = size): MapProject {
  const p = createMapProject(dimensions);
  p.terrain.fill(TerrainCode.Land);
  p.biome.fill(BiomeCode.Grass);
  p.terrain.fill(TerrainCode.Sea, (p.rows - 1) * p.columns);
  p.biome.fill(BiomeCode.None, (p.rows - 1) * p.columns);
  return p;
}

function label(text: string, x: number, y: number): PlacedLabel {
  return {
    text,
    x,
    y,
    size: 14,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  };
}

function network(dimensions = size): Network {
  const p = project(dimensions);
  return {
    columns: p.columns,
    rows: p.rows,
    terrain: p.terrain,
    biome: p.biome,
    symbols: [
      { kind: 'star-circle', x: 66, y: 258, scale: 1.6 },
      { kind: 'ringed-dot', x: 450, y: 194, scale: 1.3 },
      { kind: 'big-dot', x: 450, y: 322, scale: 1 },
      { kind: 'dot', x: 418, y: 386, scale: 0.75 },
    ],
    settlementCount: 4,
    paths: [
      {
        kind: 'road',
        geometry: 'linear',
        width: 3,
        points: [
          { x: 66, y: 258 },
          { x: 162, y: 242 },
          { x: 258, y: 258 },
        ],
      },
      {
        kind: 'road',
        geometry: 'linear',
        width: 3,
        points: [
          { x: 258, y: 258 },
          { x: 354, y: 210 },
          { x: 450, y: 194 },
        ],
      },
      {
        kind: 'road',
        geometry: 'linear',
        width: 3,
        points: [
          { x: 258, y: 258 },
          { x: 354, y: 306 },
          { x: 450, y: 322 },
        ],
      },
      {
        kind: 'road',
        geometry: 'linear',
        width: 2,
        lineStyle: 'dashed',
        points: [
          { x: 418, y: 386 },
          { x: 450, y: 322 },
        ],
      },
    ],
    labels: [
      label('Aelwick', 80, 322),
      label('Dunmere', 450, 138),
      label('Thalwyn', 450, 366),
      label('Oakfen', 418, 426),
    ],
    roadLinks: [
      {
        fromSettlement: 0,
        toSettlement: 1,
        mode: 'main',
        legs: [
          { pathIndex: 0, startVertex: 0, endVertex: 2 },
          { pathIndex: 1, startVertex: 0, endVertex: 2 },
        ],
      },
      {
        fromSettlement: 0,
        toSettlement: 2,
        mode: 'main',
        legs: [
          { pathIndex: 0, startVertex: 0, endVertex: 2 },
          { pathIndex: 2, startVertex: 0, endVertex: 2 },
        ],
      },
      {
        fromSettlement: 3,
        toSettlement: 2,
        mode: 'track',
        legs: [{ pathIndex: 3, startVertex: 0, endVertex: 1 }],
      },
    ],
  };
}

function options(change: object = {}) {
  const validated = validateGenerationOptions({
    seed: 42,
    generator: 'world',
    style: 'pangaea',
    landAmount: 0.7,
    decorate: false,
    rivers: 'none',
    roads: 'all',
    settlements: 'some',
    settlementStyle: 'markers',
    ...change,
  });
  if (!validated.ok) throw new Error(validated.reason);
  return validated.options;
}

function checked(value: Network) {
  const result = checkGenerationResult(
    value,
    project({
      width: value.columns * CELL_SIZE,
      height: value.rows * CELL_SIZE,
    }),
  );
  expect(
    result,
    'complete shared junction network is a legal generation result',
  ).not.toBeNull();
  if (!result) throw new Error('Shared network was rejected');
  return result;
}

describe('GN4b worker network boundary', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN4b shared junctions survive worker transport at both sizes and malformed measurements or networks fail atomically', async () => {
    let output: Network = network();
    const listeners = new Map<string, (event: unknown) => void>();
    const worker: GenerationWorker = {
      postMessage: (request) =>
        listeners.get('message')?.({
          data: handleGenerationRequest(request, () => output),
        }),
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      terminate: () => undefined,
    };
    const client = createWorkerGenerationClient(() => worker);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.setGenerationClient(client);
    try {
      for (const dimensions of [size, larger]) {
        output = network(dimensions);
        const delivered = await client.generate({
          options: options(),
          ...dimensions,
        });
        store.loadProject(project());
        expect(
          await store.generateMapFromDialog(options(), false, dimensions),
        ).toBe('applied');
        expect(store.project.paths).toEqual(output.paths);
        expect(store.project.labels).toEqual(output.labels);
        const transported = checkGenerationResult(
          delivered,
          project(dimensions),
        );
        expect(
          transported,
          'transported shared geometry remains valid at the worker trust boundary',
        ).not.toBeNull();
        expect(transported!.paths).toEqual(output.paths);
        const invalid: Network[] = [];
        function malformed(edit: (p: Network) => void): void {
          const p = network(dimensions);
          edit(p);
          invalid.push(p);
        }
        malformed((p) => {
          p.roadLinks[0].legs[0].pathIndex = p.paths.length;
        });
        malformed((p) => {
          Reflect.deleteProperty(p, 'roadLinks');
        });
        malformed((p) => {
          p.roadLinks[0].fromSettlement = p.symbols.length;
        });
        malformed((p) => {
          p.roadLinks[0].legs[1].startVertex = 1;
        });
        malformed((p) => {
          p.paths[1].points[0].y += 0.25;
        });
        malformed((p) => {
          p.roadLinks.push(structuredClone(p.roadLinks[0]));
        });
        malformed((p) => {
          p.roadLinks[0].legs.push(structuredClone(p.roadLinks[0].legs[0]));
        });
        malformed((p) => {
          p.roadLinks[0].legs[0].endVertex = 0;
        });
        malformed((p) => {
          p.paths.push({
            kind: 'road',
            geometry: 'linear',
            width: 3,
            points: [
              { x: 18, y: 18 },
              { x: 42, y: 18 },
            ],
          });
        });
        malformed((p) => {
          p.paths[0].lineStyle = 'dashed';
          p.paths[0].width = 2;
        });
        malformed((p) => {
          const cell =
            Math.floor(p.paths[0].points[1].y / CELL_SIZE) * p.columns +
            Math.floor(p.paths[0].points[1].x / CELL_SIZE);
          p.terrain[cell] = TerrainCode.Water;
          p.biome[cell] = BiomeCode.None;
        });
        for (const forged of invalid) {
          store.loadProject(project());
          const before = serializeProject(store.project);
          output = forged;
          expect(
            await store.generateMapFromDialog(options(), false, dimensions),
          ).toBe('failed');
          expect(
            serializeProject(store.project),
            'invalid result applies no fragment',
          ).toBe(before);
          expect(store.canUndo()).toBe(false);
        }
      }
    } finally {
      store.setGenerationClient(null);
      client.dispose();
    }
  }, 120000);

  it('GN4b capacity counts shared trunks once and admits complete priority links without orphan tails or labels', () => {
    const output = network();
    const validated = checked(output);
    const retained = project();
    retained.paths = Array.from({ length: MAX_PATHS - 3 }, () => ({
      kind: 'road',
      width: 2,
      points: [
        { x: 18, y: 18 },
        { x: 42, y: 18 },
      ],
    }));
    retained.symbols = Array.from({ length: MAX_SYMBOLS - 3 }, () => ({
      kind: 'conifer',
      x: 18,
      y: 18,
      scale: 1,
    }));
    const before = serializeProject(retained);
    const admitted = admitGenerationItems(validated, retained);
    expect(admitted.symbols).toEqual(output.symbols.slice(0, 3));
    expect(
      admitted.paths,
      'two main links need three paths, not four duplicate trunks',
    ).toEqual(output.paths.slice(0, 3));
    expect(admitted.labels).toEqual(output.labels.slice(0, 3));
    expect(admitted.message.length).toBeGreaterThan(0);
    expect(serializeProject(retained)).toBe(before);

    retained.paths.push(structuredClone(retained.paths[0]));
    const oneLess = admitGenerationItems(validated, retained);
    expect(
      oneLess.paths,
      'only the complete first main connection fits',
    ).toEqual(output.paths.slice(0, 2));
    expect(oneLess.symbols).toEqual(admitted.symbols);
    expect(oneLess.message.length).toBeGreaterThan(0);
    retained.paths.push(structuredClone(retained.paths[0]));
    expect(
      admitGenerationItems(validated, retained).paths,
      'one path cannot admit half a two-span link',
    ).toEqual([]);

    const ranged = network();
    ranged.paths[0].points = [
      { x: 66, y: 258 },
      { x: 162, y: 242 },
      { x: 258, y: 258 },
      { x: 354, y: 210 },
      { x: 450, y: 194 },
    ];
    ranged.paths.splice(1, 1);
    ranged.roadLinks[0].legs = [{ pathIndex: 0, startVertex: 0, endVertex: 4 }];
    ranged.roadLinks[1].legs = [
      { pathIndex: 0, startVertex: 0, endVertex: 2 },
      { pathIndex: 1, startVertex: 0, endVertex: 2 },
    ];
    ranged.roadLinks[2].legs[0].pathIndex = 2;
    // Reorder the terminal list so only the capital and lower branch survive symbol capacity.
    [ranged.symbols[1], ranged.symbols[2]] = [
      ranged.symbols[2],
      ranged.symbols[1],
    ];
    [ranged.labels[1], ranged.labels[2]] = [ranged.labels[2], ranged.labels[1]];
    ranged.roadLinks[0].toSettlement = 2;
    ranged.roadLinks[1].toSettlement = 1;
    ranged.roadLinks[2].toSettlement = 1;
    const rangedRetained = project();
    rangedRetained.symbols = Array.from({ length: MAX_SYMBOLS - 2 }, () => ({
      kind: 'conifer',
      x: 18,
      y: 18,
      scale: 1,
    }));
    const trimmed = admitGenerationItems(checked(ranged), rangedRetained);
    expect(trimmed.paths).toHaveLength(2);
    expect(trimmed.paths[0].points).toEqual(ranged.paths[0].points.slice(0, 3));
    expect(trimmed.paths[1]).toEqual(ranged.paths[1]);
    expect(trimmed.labels).toEqual(ranged.labels.slice(0, 2));

    const withRiver = network();
    withRiver.paths.unshift({
      kind: 'river',
      geometry: 'linear',
      width: 4,
      points: [
        { x: 18, y: 18 },
        { x: 18, y: 510 },
      ],
    });
    const riverRetained = project();
    riverRetained.paths = Array.from({ length: MAX_PATHS - 1 }, () =>
      structuredClone(retained.paths[0]),
    );
    expect(
      admitGenerationItems(checked(withRiver), riverRetained).paths,
    ).toEqual(withRiver.paths.slice(0, 1));
    const full = project();
    full.paths = Array.from({ length: MAX_PATHS }, () =>
      structuredClone(retained.paths[0]),
    );
    full.labels = Array.from({ length: MAX_LABELS }, () =>
      label('Retained', 18, 18),
    );
    const fullBefore = serializeProject(full);
    const clipped = admitGenerationItems(validated, full);
    expect(clipped.paths).toEqual([]);
    expect(clipped.labels).toEqual([]);
    expect(clipped.symbols).toEqual(output.symbols);
    expect(clipped.message.length).toBeGreaterThan(0);
    expect(serializeProject(full)).toBe(fullBefore);
  }, 120000);
});
