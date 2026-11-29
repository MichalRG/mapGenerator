import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import {
  MAX_LABELS,
  MAX_LABEL_TEXT_LENGTH,
  type PlacedLabel,
} from '../map/labels';
import type { MapLayer } from '../map/layers';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../map/map-project';
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_PATH_WIDTH,
  type PlacedPath,
} from '../map/paths';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import {
  createWorkerGenerationClient,
  type GenerationWorker,
} from './generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from './generation-protocol';
import { checkGenerationResult } from './generation-result';

const size = { width: 256, height: 256 };
const larger = { width: 384, height: 256 };
const world = {
  seed: 42,
  generator: 'world',
  style: 'continents',
  landAmount: 0.4,
  decorate: false,
  rivers: 'none',
};
function accepted(change: object = {}) {
  const result = validateGenerationOptions({ ...world, ...change });
  expect(result.ok, result.ok ? '' : result.reason).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return result.options;
}
function land(dimensions = size): MapProject {
  const project = createMapProject(dimensions);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  project.terrain.fill(TerrainCode.Sea, (project.rows - 1) * project.columns);
  project.biome.fill(BiomeCode.None, (project.rows - 1) * project.columns);
  return project;
}
function label(text: string, x: number, y = 86): PlacedLabel {
  return {
    text,
    x,
    y,
    size: 16,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  };
}
function road(a: number, b: number, lineStyle?: 'dashed'): PlacedPath {
  return {
    kind: 'road',
    geometry: 'linear',
    width: lineStyle ? 2 : 3,
    points: [
      { x: a, y: 66 },
      { x: b, y: 66 },
    ],
    ...(lineStyle ? { lineStyle } : {}),
  };
}
interface Payload {
  columns: number;
  rows: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths?: PlacedPath[];
  labels?: PlacedLabel[];
  settlementCount?: number;
  roadSpanCounts?: number[];
}
function generated(dimensions = size): Payload {
  const project = land(dimensions);
  return {
    columns: project.columns,
    rows: project.rows,
    terrain: project.terrain,
    biome: project.biome,
    symbols: [
      { kind: 'star-circle', x: 34, y: 66, scale: 1.5 },
      { kind: 'big-dot', x: 130, y: 66, scale: 1 },
      { kind: 'dot', x: 226, y: 66, scale: 0.75 },
    ],
    settlementCount: 3,
    paths: [road(34, 130), road(130, 226, 'dashed')],
    labels: [
      label('Aeloria', 34),
      label('Dunmere', 130),
      label('Thalwyn', 226),
    ],
  };
}
function legacy(dimensions = size): Payload {
  const project = land(dimensions);
  return {
    columns: project.columns,
    rows: project.rows,
    terrain: project.terrain,
    biome: project.biome,
    symbols: [],
  };
}
// Wire messages are intentionally unchecked until the public result boundary rebuilds them.
function wire(value: unknown): GenerationResult {
  return value as GenerationResult;
}
function source(): MapProject {
  const project = land();
  project.symbols.push(
    { kind: 'star-circle', x: 26, y: 26, scale: 2 },
    { kind: 'conifer', x: 34, y: 66, scale: 1 },
  );
  project.paths.push({
    kind: 'road',
    width: 2,
    points: [
      { x: 10, y: 20 },
      { x: 40, y: 20 },
    ],
  });
  project.labels.push(label('Old capital', 26, 46));
  return project;
}
function riverPaths(): PlacedPath[] {
  return [
    {
      kind: 'river',
      geometry: 'linear',
      width: 6,
      points: [
        { x: 18, y: 34 },
        { x: 18, y: 130 },
        { x: 18, y: 254 },
      ],
    },
    {
      kind: 'river',
      geometry: 'linear',
      width: 3,
      points: [
        { x: 58, y: 34 },
        { x: 18, y: 130 },
      ],
    },
  ];
}
function assertOrdinaryFixture(payload: Payload): void {
  const project = land({
    width: payload.columns * CELL_SIZE,
    height: payload.rows * CELL_SIZE,
  });
  project.terrain.set(payload.terrain);
  project.biome.set(payload.biome);
  project.symbols = structuredClone(payload.symbols);
  project.paths = structuredClone(payload.paths ?? []);
  project.labels = structuredClone(payload.labels ?? []);
  const parsed = parseProjectFile(serializeProject(project));
  expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
}

describe('GN4 worker and document boundaries', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN4 worker client accepts legacy and land roads without rivers and rejects malformed or disabled additions atomically at both sizes', async () => {
    assertOrdinaryFixture(generated());
    assertOrdinaryFixture(generated(larger));
    let output: unknown = generated();
    const listeners = new Map<string, (event: unknown) => void>();
    const worker: GenerationWorker = {
      postMessage: (request) =>
        listeners.get('message')?.({
          data: handleGenerationRequest(request, () => wire(output)),
        }),
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      terminate: vi.fn(),
    };
    const client = createWorkerGenerationClient(() => worker);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.setGenerationClient(client);
    try {
      const options = accepted({ roads: 'all', settlementStyle: 'markers' });
      const transported = await client.generate({ options, ...size });
      expect(
        Reflect.get(transported, 'labels'),
        'ordinary labels survive both transport hops',
      ).toEqual(generated().labels);
      expect(Reflect.get(transported, 'settlementCount')).toBe(3);
      const checked = checkGenerationResult(transported, land());
      expect(checked).not.toBeNull();
      expect(checked!.paths).toEqual(generated().paths);
      expect(Reflect.get(checked!, 'labels')).toEqual(generated().labels);
      for (const dimensions of [size, larger]) {
        store.loadProject(source());
        output = generated(dimensions);
        expect(
          await store.generateMapFromDialog(options, true, dimensions),
        ).toBe('applied');
        expect(store.project.labels.slice(-3)).toEqual(
          generated(dimensions).labels,
        );
        expect(store.project.paths.slice(-2)).toEqual(
          generated(dimensions).paths,
        );
        output = legacy(dimensions);
        store.loadProject(land());
        expect(
          await store.generateMapFromDialog(options, true, dimensions),
        ).toBe('applied');

        const valid = generated(dimensions),
          first = valid.paths![0];
        const corner = generated(dimensions);
        const cornerCell = 17 * corner.columns + 20;
        corner.terrain[cornerCell] = TerrainCode.Sea;
        corner.biome[cornerCell] = BiomeCode.None;
        corner.paths = [road(34, 130)];
        corner.paths[0].points = [
          { x: 34, y: 66 },
          { x: 130, y: 70 },
          { x: 130, y: 66 },
        ];
        // The diagonal touches a water corner even though its endpoints are dry.
        corner.terrain[16 * corner.columns + 20] = TerrainCode.Water;
        corner.biome[16 * corner.columns + 20] = BiomeCode.None;
        const dryRiver: PlacedPath = {
          kind: 'river',
          geometry: 'linear',
          width: 3,
          points: [
            { x: 58, y: 34 },
            { x: 130, y: 66 },
          ],
        };
        const invalid: unknown[] = [
          { ...valid, labels: undefined },
          { ...valid, labels: null },
          { ...valid, labels: {} },
          { ...valid, labels: [] },
          { ...valid, labels: [label(' ', 34), ...valid.labels!.slice(1)] },
          {
            ...valid,
            labels: [
              {
                ...valid.labels![0],
                text: 'x'.repeat(MAX_LABEL_TEXT_LENGTH + 1),
              },
              ...valid.labels!.slice(1),
            ],
          },
          {
            ...valid,
            labels: [
              { ...valid.labels![0], x: NaN },
              ...valid.labels!.slice(1),
            ],
          },
          {
            ...valid,
            labels: [
              { ...valid.labels![0], size: 0 },
              ...valid.labels!.slice(1),
            ],
          },
          {
            ...valid,
            labels: [
              { ...valid.labels![0], font: 'unknown' },
              ...valid.labels!.slice(1),
            ],
          },
          { ...valid, settlementCount: null },
          { ...valid, settlementCount: 4 },
          {
            ...valid,
            symbols: [
              { ...valid.symbols[0], kind: 'conifer' },
              ...valid.symbols.slice(1),
            ],
          },
          { ...valid, paths: undefined },
          { ...valid, paths: null },
          { ...valid, paths: [{ ...first, width: MAX_PATH_WIDTH + 1 }] },
          { ...valid, paths: [{ ...first, lineStyle: 'unknown' }] },
          { ...valid, paths: [{ ...first, geometry: 'smooth' }] },
          {
            ...valid,
            paths: [
              {
                ...first,
                points: [
                  { x: -1, y: 66 },
                  { x: 130, y: 66 },
                ],
              },
            ],
          },
          {
            ...valid,
            paths: [
              {
                ...first,
                points: Array.from({ length: MAX_PATH_POINTS + 1 }, () => ({
                  x: 34,
                  y: 66,
                })),
              },
            ],
          },
          corner,
        ];
        for (const bad of invalid) {
          const project = source();
          store.loadProject(project);
          const before = serializeProject(project),
            revision = store.documentRevision();
          output = bad;
          const received = await client.generate({ options, ...dimensions });
          expect(checkGenerationResult(received, land(dimensions))).toBeNull();
          expect(
            await store.generateMapFromDialog(options, false, dimensions),
          ).toBe('failed');
          expect(store.project).toBe(project);
          expect(serializeProject(project)).toBe(before);
          expect(store.documentRevision()).toBe(revision);
          expect(store.canUndo()).toBe(false);
          expect(store.generationMessage()).toMatch(
            /invalid|failed|not generated/i,
          );
        }
        const riverOptions = accepted({
          rivers: 'some',
          roads: 'all',
          settlementStyle: 'markers',
        });
        const receiver = riverPaths()[0];
        const connectedFixture: Payload = {
          ...valid,
          paths: [
            receiver,
            {
              ...dryRiver,
              points: [dryRiver.points[0], receiver.points[1]],
            },
            first,
          ],
        };
        assertOrdinaryFixture(connectedFixture);
        output = connectedFixture;
        store.loadProject(source());
        const connected = await client.generate({
          options: riverOptions,
          ...dimensions,
        });
        expect(
          checkGenerationResult(connected, land(dimensions)),
          'an exact earlier river vertex permits a dry tributary endpoint',
        ).not.toBeNull();
        expect(
          await store.generateMapFromDialog(riverOptions, false, dimensions),
        ).toBe('applied');

        const roadOnlyFixture: Payload = {
          ...valid,
          paths: [receiver, dryRiver, first],
        };
        assertOrdinaryFixture(roadOnlyFixture);
        output = roadOnlyFixture;
        const project = source();
        store.loadProject(project);
        const before = serializeProject(project),
          revision = store.documentRevision();
        const roadOnlyJoin = await client.generate({
          options: riverOptions,
          ...dimensions,
        });
        expect(
          checkGenerationResult(roadOnlyJoin, land(dimensions)),
          'a road vertex cannot substitute for an earlier river vertex',
        ).toBeNull();
        expect(
          await store.generateMapFromDialog(riverOptions, false, dimensions),
        ).toBe('failed');
        expect(store.project).toBe(project);
        expect(serializeProject(project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
        expect(store.generationMessage()).toMatch(
          /invalid|failed|not generated/i,
        );

        for (const change of [
          { settlements: 'none' },
          { roads: 'none' },
          { roads: 'main' },
          { nameSettlements: false },
        ]) {
          store.loadProject(source());
          const before = serializeProject(store.project);
          output = valid;
          expect(
            await store.generateMapFromDialog(
              accepted(change),
              false,
              dimensions,
            ),
          ).toBe('failed');
          expect(serializeProject(store.project)).toBe(before);
          expect(store.canUndo()).toBe(false);
        }
      }
    } finally {
      store.setGenerationClient(null);
      client.dispose();
    }
  }, 120000);

  it('GN4 generated items preserve Keep history resize locks and capacity dependencies with settlement river and main-road priority', async () => {
    const splitFixture = generated();
    splitFixture.paths = [
      ...riverPaths(),
      road(34, 82),
      road(82, 130),
      road(130, 226, 'dashed'),
    ];
    assertOrdinaryFixture(splitFixture);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    const options = accepted({ roads: 'all', settlementStyle: 'markers' });
    let output = generated();
    store.setGenerationClient({
      generate: async () => wire(output),
      dispose: () => undefined,
    });
    try {
      for (const keep of [true, false]) {
        store.loadProject(source());
        const old = source(),
          before = serializeProject(store.project);
        output = generated();
        const symbolRefresh = vi.fn(),
          pathRefresh = vi.fn(),
          labelRefresh = vi.fn();
        const subscriptions = [
          store.symbolsChanged.subscribe(symbolRefresh),
          store.pathsChanged.subscribe(pathRefresh),
          store.labelsChanged.subscribe(labelRefresh),
        ];
        try {
          expect(await store.generateMapFromDialog(options, keep)).toBe(
            'applied',
          );
          expect(store.project.symbols).toEqual([
            ...(keep ? old.symbols : []),
            ...output.symbols,
          ]);
          expect(store.project.paths).toEqual([
            ...(keep ? old.paths : []),
            ...output.paths!,
          ]);
          expect(store.project.labels).toEqual([
            ...(keep ? old.labels : []),
            ...output.labels!,
          ]);
          const after = serializeProject(store.project);
          expect(store.canUndo()).toBe(true);
          for (const notify of [symbolRefresh, pathRefresh, labelRefresh])
            expect(notify).toHaveBeenCalled();
          output.labels![0].text = 'Mutated worker copy';
          output.paths![0].points[0].x += 1;
          for (const notify of [symbolRefresh, pathRefresh, labelRefresh])
            notify.mockClear();
          store.undo();
          expect(serializeProject(store.project)).toBe(before);
          expect(store.canUndo()).toBe(false);
          for (const notify of [symbolRefresh, pathRefresh, labelRefresh])
            expect(notify).toHaveBeenCalled();
          for (const notify of [symbolRefresh, pathRefresh, labelRefresh])
            notify.mockClear();
          store.redo();
          expect(serializeProject(store.project)).toBe(after);
          for (const notify of [symbolRefresh, pathRefresh, labelRefresh])
            expect(notify).toHaveBeenCalled();
        } finally {
          for (const subscription of subscriptions) subscription.unsubscribe();
        }
      }
      for (const layer of ['symbols', 'paths', 'labels'] as MapLayer[]) {
        store.loadProject(source());
        store.setLayerLocked(layer, true);
        const before = serializeProject(store.project),
          revision = store.documentRevision();
        const dispatch = vi.fn(async () => wire(generated()));
        store.setGenerationClient({
          generate: dispatch,
          dispose: () => undefined,
        });
        expect(await store.generateMapFromDialog(options, true)).toBe('locked');
        expect(dispatch).not.toHaveBeenCalled();
        expect(store.generationMessage().toLowerCase()).toContain(layer);
        expect(serializeProject(store.project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
        store.loadProject(source());
        let complete: (result: GenerationResult) => void = () => {
          throw new Error('Not dispatched');
        };
        store.setGenerationClient({
          generate: () =>
            new Promise((resolve) => {
              complete = resolve;
            }),
          dispose: () => undefined,
        });
        const pending = store.generateMapFromDialog(options, true);
        store.setLayerLocked(layer, true);
        const locked = serializeProject(store.project);
        complete(wire(generated()));
        expect(await pending).toBe('locked');
        expect(store.generationMessage().toLowerCase()).toContain(layer);
        expect(serializeProject(store.project)).toBe(locked);
        expect(store.canUndo()).toBe(false);
      }
      for (const [layer, inactive] of [
        ['symbols', { settlements: 'none' }],
        ['paths', { roads: 'none' }],
        ['labels', { nameSettlements: false }],
      ] as const) {
        store.loadProject(land());
        store.setLayerLocked(layer, true);
        store.setGenerationClient({
          generate: async () => wire(legacy()),
          dispose: () => undefined,
        });
        expect(
          await store.generateMapFromDialog(accepted(inactive), true),
        ).toBe('applied');
      }
      for (const outcome of ['success', 'failure', 'stale']) {
        store.loadProject(source());
        store.setMapTitle('Unsaved source');
        const project = store.project,
          before = serializeProject(project),
          couldUndo = store.canUndo(),
          couldRedo = store.canRedo();
        let complete: (value: GenerationResult) => void = () => {
          throw new Error('Not dispatched');
        };
        let fail: (reason: Error) => void = () => {
          throw new Error('Not dispatched');
        };
        store.setGenerationClient({
          generate: () =>
            new Promise((resolve, reject) => {
              complete = resolve;
              fail = reject;
            }),
          dispose: () => undefined,
        });
        const pending = store.generateMapFromDialog(options, false, larger);
        expect(serializeProject(project)).toBe(before);
        if (outcome === 'stale') store.newProject(size);
        const current = store.project,
          unchanged = serializeProject(current);
        if (outcome === 'failure') fail(new Error('GN4 worker failure'));
        else complete(wire(generated(larger)));
        expect(await pending).toBe(
          outcome === 'success'
            ? 'applied'
            : outcome === 'stale'
              ? 'stale'
              : 'failed',
        );
        if (outcome === 'success') {
          expect(store.project).not.toBe(project);
          expect(store.project.width).toBe(larger.width);
          expect(store.project.symbols).toEqual(generated(larger).symbols);
          expect(store.project.paths).toEqual(generated(larger).paths);
          expect(store.project.labels).toEqual(generated(larger).labels);
        } else {
          expect(store.project).toBe(current);
          expect(serializeProject(current)).toBe(unchanged);
        }
        expect(store.canUndo()).toBe(outcome === 'failure' ? couldUndo : false);
        expect(store.canRedo()).toBe(outcome === 'failure' ? couldRedo : false);
      }

      for (const room of [0, 1, 2, 3]) {
        const project = land();
        project.symbols = Array.from({ length: MAX_SYMBOLS - room }, () => ({
          kind: 'conifer',
          x: 10,
          y: 10,
          scale: 1,
        }));
        const retained = project.symbols.slice();
        store.loadProject(project);
        output = generated();
        output.symbols.push({ kind: 'conifer', x: 42, y: 194, scale: 1 });
        store.setGenerationClient({
          generate: async () => wire(output),
          dispose: () => undefined,
        });
        expect(await store.generateMapFromDialog(options, true)).toBe(
          'applied',
        );
        expect(project.symbols.slice(0, retained.length)).toEqual(retained);
        expect(project.symbols.slice(retained.length)).toEqual(
          output.symbols.slice(0, room),
        );
        expect(project.labels).toEqual(output.labels!.slice(0, room));
        expect(project.paths).toEqual(
          room < 2 ? [] : room === 2 ? output.paths!.slice(0, 1) : output.paths,
        );
        expect(store.generationMessage()).toMatch(/symbol|settlement/i);
        expect(store.generationMessage()).toMatch(
          /limit|capacity|omit|fit|full/i,
        );
      }
      for (const room of [0, 1, 4, 5]) {
        const project = land();
        project.paths = Array.from({ length: MAX_PATHS - room }, () =>
          road(10, 26),
        );
        project.labels = Array.from({ length: MAX_LABELS }, () =>
          label('Retained', 10, 20),
        );
        const retainedPaths = structuredClone(project.paths),
          retainedLabels = structuredClone(project.labels);
        store.loadProject(project);
        output = generated();
        output.paths = [
          ...riverPaths(),
          road(34, 82),
          road(82, 130),
          road(130, 226, 'dashed'),
        ];
        output.roadSpanCounts = [2, 1];
        store.setGenerationClient({
          generate: async () => wire(output),
          dispose: () => undefined,
        });
        expect(
          await store.generateMapFromDialog(
            accepted({ roads: 'all', rivers: 'some' }),
            true,
          ),
        ).toBe('applied');
        expect(project.symbols).toEqual(output.symbols);
        expect(project.labels).toEqual(retainedLabels);
        expect(project.paths.slice(0, retainedPaths.length)).toEqual(
          retainedPaths,
        );
        const appended = project.paths.slice(retainedPaths.length);
        expect(appended).toEqual(output.paths.slice(0, room));
        expect(project.paths.length).toBeLessThanOrEqual(MAX_PATHS);
        expect(store.generationMessage()).toMatch(/label/i);
        if (room < output.paths.length)
          expect(store.generationMessage()).toMatch(/path|road|river/i);
      }
      const oneLabel = land();
      oneLabel.labels = Array.from({ length: MAX_LABELS - 1 }, () =>
        label('Retained', 10, 20),
      );
      const retainedLabels = structuredClone(oneLabel.labels);
      store.loadProject(oneLabel);
      output = generated();
      store.setGenerationClient({
        generate: async () => wire(output),
        dispose: () => undefined,
      });
      expect(await store.generateMapFromDialog(options, true)).toBe('applied');
      expect(oneLabel.symbols).toEqual(output.symbols);
      expect(oneLabel.paths).toEqual(output.paths);
      expect(oneLabel.labels).toEqual([...retainedLabels, output.labels![0]]);
      expect(store.generationMessage()).toMatch(/label/i);
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);
});
