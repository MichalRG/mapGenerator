import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { generateLandmass } from '../map/landmass';
import { createMapProject, type MapProject } from '../map/map-project';
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_PATH_WIDTH,
  MIN_PATH_POINTS,
  copyPlacedPath,
  type PlacedPath,
} from '../map/paths';
import { parseProjectFile, serializeProject } from '../map/project-file';
import {
  historyEntryBytes,
  packCells,
  ProjectHistory,
} from '../map/project-history';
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

const size = { width: 64, height: 48 };
const base = {
  seed: 42,
  style: 'continents',
  landAmount: 0.4,
  decorate: false,
};
const world = { ...base, generator: 'world' };
function accepted(input: unknown) {
  const checked = validateGenerationOptions(input);
  expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
  if (!checked.ok) throw new Error(checked.reason);
  return checked.options;
}
function rivers(): PlacedPath[] {
  return [
    {
      kind: 'river',
      geometry: 'linear',
      width: 6,
      points: [
        { x: 18, y: 10 },
        { x: 18, y: 26 },
        { x: 18, y: 46 },
      ],
    },
    {
      kind: 'river',
      geometry: 'linear',
      width: 3,
      points: [
        { x: 34, y: 10 },
        { x: 18, y: 26 },
      ],
    },
  ];
}
function source(count = 0): MapProject {
  const project = createMapProject(size);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  for (
    let i = (project.rows - 1) * project.columns;
    i < project.terrain.length;
    i++
  ) {
    project.terrain[i] = TerrainCode.Sea;
    project.biome[i] = BiomeCode.None;
  }
  project.paths = Array.from({ length: count }, (_, i) => ({
    kind: 'road',
    width: 2 + (i % 3),
    points: [
      { x: 2, y: 2 },
      { x: 10 + (i % 20), y: 20 },
    ],
  }));
  return project;
}
function result(project: MapProject, paths?: unknown): GenerationResult {
  return {
    columns: project.columns,
    rows: project.rows,
    terrain: project.terrain.slice(),
    biome: project.biome.slice(),
    symbols: [],
    ...(paths === undefined ? {} : { paths }),
  } as unknown as GenerationResult;
}

describe('GN3 generation transport and application', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN3 Rivers validation omits defaults ignores inherited options and rejects invalid requests before dispatch', async () => {
    expect(accepted({ ...world, rivers: 'some' })).toEqual(accepted(world));
    expect(
      Object.hasOwn(accepted({ ...world, rivers: 'some' }), 'rivers'),
    ).toBe(false);
    expect(
      accepted(Object.assign(Object.create({ rivers: 'many' }), world)),
    ).toEqual(accepted(world));
    for (const rivers of ['none', 'few', 'many']) {
      expect(accepted({ ...world, rivers })).toMatchObject({ rivers });
      expect(accepted(accepted({ ...world, rivers }))).toEqual(
        accepted({ ...world, rivers }),
      );
    }
    expect(
      generateLandmass(accepted(world), { width: 513, height: 385 }),
    ).toEqual(
      generateLandmass(accepted({ ...world, rivers: 'some' }), {
        width: 513,
        height: 385,
      }),
    );
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(source());
    const before = serializeProject(store.project),
      revision = store.documentRevision();
    const dispatch = vi.fn(async () => result(source()));
    store.setGenerationClient({ generate: dispatch, dispose: () => undefined });
    try {
      const invalid = [
        ...[undefined, null, '', 'SOME', 1, true, [], {}].map((rivers) => ({
          ...world,
          rivers,
        })),
        { ...base, rivers: 'some' },
        { ...base, generator: 'classic', rivers: 'none' },
        Object.assign(Object.create({ generator: 'world' }), {
          ...base,
          rivers: 'many',
        }),
        Object.defineProperty({ ...base }, 'rivers', { value: 'few' }),
      ];
      for (const input of invalid) {
        const checked = validateGenerationOptions(input);
        expect(checked.ok).toBe(false);
        if (checked.ok) throw new Error('Invalid Rivers request accepted');
        expect(checked.reason.length).toBeGreaterThan(0);
        expect(() =>
          Reflect.apply(generateLandmass, undefined, [input, size]),
        ).toThrow(RangeError);
        const generator = vi.fn(() => result(source()));
        const response = handleGenerationRequest(
          { id: 1, options: input, ...size },
          generator,
        );
        expect(response.ok).toBe(false);
        if (response.ok) throw new Error('Invalid worker request accepted');
        expect(response.error).toContain(checked.reason);
        expect(generator).not.toHaveBeenCalled();
        expect(await store.generateMapFromDialog(input, true)).toBe('invalid');
        expect(store.generationMessage()).toContain(checked.reason);
        expect(dispatch).not.toHaveBeenCalled();
        expect(serializeProject(store.project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
      }
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);

  it('GN3 transported rivers apply atomically with retained capacity history locks resize and file compatibility', async () => {
    const paths = rivers(),
      project = source(2),
      generated = result(project, paths);
    let workerResult = generated;
    const listeners = new Map<string, (event: unknown) => void>();
    const worker: GenerationWorker = {
      postMessage: (request) =>
        listeners.get('message')?.({
          data: handleGenerationRequest(request, () => workerResult),
        }),
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      terminate: vi.fn(),
    };
    const client = createWorkerGenerationClient(() => worker);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    const options = accepted(world);
    const pushed = vi.spyOn(ProjectHistory.prototype, 'push');
    store.setGenerationClient(client);
    try {
      const transported = await client.generate({ options, ...size });
      expect(transported).toEqual(generated);
      for (const keep of [true, false]) {
        const current = source(2),
          retained = current.paths.map(copyPlacedPath);
        current.symbols.push({ kind: 'castle', x: 18, y: 10, scale: 1 });
        store.loadProject(current);
        const before = serializeProject(current);
        const refresh = vi.fn(),
          subscription = store.pathsChanged.subscribe(refresh);
        try {
          expect(await store.generateMapFromDialog(options, keep)).toBe(
            'applied',
          );
          expect(current.paths).toEqual([...(keep ? retained : []), ...paths]);
          if (keep)
            expect(current.symbols).toEqual([
              { kind: 'castle', x: 18, y: 10, scale: 1 },
            ]);
          expect(store.canUndo()).toBe(true);
          if (keep) {
            const entry = pushed.mock.calls[pushed.mock.calls.length - 1][0];
            const packed = packCells(current.terrain, current.biome);
            expect(historyEntryBytes(entry)).toBeGreaterThan(
              historyEntryBytes({
                type: 'generate',
                before: packed,
                after: packed,
                insertIndex: 0,
                symbols: [],
              }),
            );
          }
          const after = serializeProject(current);
          expect(refresh).toHaveBeenCalled();
          refresh.mockClear();
          store.undo();
          expect(serializeProject(current)).toBe(before);
          expect(store.canUndo()).toBe(false);
          expect(refresh).toHaveBeenCalled();
          refresh.mockClear();
          store.redo();
          expect(serializeProject(current)).toBe(after);
          expect(refresh).toHaveBeenCalled();
          const opened = parseProjectFile(after);
          expect(opened.ok).toBe(true);
          if (!opened.ok) throw new Error(opened.error);
          expect(opened.project.paths).toEqual(current.paths);
          const malformed: Record<string, unknown> = JSON.parse(after);
          malformed['paths'] = [{ ...paths[0], width: MAX_PATH_WIDTH + 1 }];
          expect(parseProjectFile(JSON.stringify(malformed)).ok).toBe(false);
          expect(
            parseProjectFile(serializeProject(createMapProject(size))).ok,
          ).toBe(true);
        } finally {
          subscription.unsubscribe();
        }
      }
      const storedBytes: number[] = [];
      for (const points of [MIN_PATH_POINTS, MAX_PATH_POINTS]) {
        const current = source();
        const start = paths[0].points[0];
        const end = paths[0].points[paths[0].points.length - 1];
        const longer = {
          ...paths[0],
          points: Array.from({ length: points }, (_, i) => ({
            x: start.x,
            y: start.y + ((end.y - start.y) * i) / (points - 1),
          })),
        };
        workerResult = result(current, [longer]);
        store.loadProject(current);
        expect(await store.generateMapFromDialog(options, true)).toBe(
          'applied',
        );
        storedBytes.push(
          historyEntryBytes(pushed.mock.calls[pushed.mock.calls.length - 1][0]),
        );
        const after = serializeProject(current);
        longer.points[0].x = 30;
        store.undo();
        store.redo();
        expect(serializeProject(current)).toBe(after);
      }
      expect(storedBytes[1]).toBeGreaterThan(storedBytes[0]);
      workerResult = generated;
      for (const free of [1, 0]) {
        const current = source(MAX_PATHS - free),
          retained = current.paths.map(copyPlacedPath);
        store.loadProject(current);
        expect(await store.generateMapFromDialog(options, true)).toBe(
          'applied',
        );
        expect(current.paths).toEqual([...retained, ...paths.slice(0, free)]);
        expect(current.paths.length).toBeLessThanOrEqual(MAX_PATHS);
        expect(store.generationMessage()).toMatch(/path|river/i);
        expect(store.generationMessage()).toMatch(
          /limit|full|capacity|omit|fit/i,
        );
        const first = current.paths.map(copyPlacedPath);
        store.loadProject(source(MAX_PATHS - free));
        expect(await store.generateMapFromDialog(options, true)).toBe(
          'applied',
        );
        expect(store.project.paths).toEqual(first);
      }
      const invalid = [
        null,
        {},
        'rivers',
        [{ ...paths[0], kind: 'road' }],
        [{ ...paths[0], geometry: undefined }],
        [{ ...paths[0], width: 0 }],
        [{ ...paths[0], width: NaN }],
        [{ ...paths[0], width: Infinity }],
        [{ ...paths[0], width: MAX_PATH_WIDTH + 1 }],
        [
          {
            ...paths[0],
            points: [
              { x: NaN, y: 2 },
              { x: 2, y: 3 },
            ],
          },
        ],
        [
          {
            ...paths[0],
            points: [
              { x: -1, y: 2 },
              { x: 2, y: 3 },
            ],
          },
        ],
        [
          {
            ...paths[0],
            points: [
              { x: size.width + 1, y: 2 },
              { x: 2, y: 3 },
            ],
          },
        ],
        [{ ...paths[0], points: [{ x: 2, y: 3 }] }],
        [
          {
            ...paths[0],
            points: Array.from({ length: MAX_PATH_POINTS + 1 }, () => ({
              x: 2,
              y: 3,
            })),
          },
        ],
        Array.from({ length: MAX_PATHS + 1 }, () => paths[0]),
        [paths[1], paths[0]],
        [
          {
            ...paths[0],
            points: [
              { x: 18, y: 10 },
              { x: 18, y: 26 },
            ],
          },
        ],
      ];
      const invalidResults = [
        ...invalid.map((bad) => result(source(), bad)),
        {
          ...result(source()),
          paths: undefined,
        } as unknown as GenerationResult,
      ];
      for (const value of invalidResults) {
        const current = source(2),
          before = serializeProject(current);
        store.loadProject(current);
        const revision = store.documentRevision();
        expect(checkGenerationResult(value, current)).toBeNull();
        workerResult = value;
        const transportedInvalid = await client.generate({ options, ...size });
        expect(Object.hasOwn(transportedInvalid, 'paths')).toBe(true);
        expect(Reflect.get(transportedInvalid, 'paths')).toEqual(
          Reflect.get(value, 'paths'),
        );
        store.setGenerationClient(client);
        expect(await store.generateMapFromDialog(options, false)).toBe(
          'failed',
        );
        expect(serializeProject(current)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
      }
      const legacy = source(1);
      store.loadProject(legacy);
      store.setGenerationClient({
        generate: async () => result(legacy),
        dispose: () => undefined,
      });
      const retained = legacy.paths.map(copyPlacedPath);
      expect(await store.generateMapFromDialog(options, true)).toBe('applied');
      expect(legacy.paths).toEqual(retained);
      expect(store.canUndo()).toBe(false);
      const locked = source();
      store.loadProject(locked);
      store.setLayerLocked('paths', true);
      const dispatch = vi.fn(async () => result(locked, paths));
      store.setGenerationClient({
        generate: dispatch,
        dispose: () => undefined,
      });
      expect(await store.generateMapFromDialog(options, true)).toBe('locked');
      expect(dispatch).not.toHaveBeenCalled();
      expect(store.generationMessage()).toMatch(/path/i);
      store.setGenerationClient({
        generate: async () => result(locked),
        dispose: () => undefined,
      });
      expect(
        await store.generateMapFromDialog(
          accepted({ ...world, rivers: 'none', roads: 'none' }),
          true,
        ),
      ).toBe('applied');
      store.loadProject(source());
      let complete: (value: GenerationResult) => void = () => {
        throw new Error('No pending generation');
      };
      store.setGenerationClient({
        generate: () =>
          new Promise((resolve) => {
            complete = resolve;
          }),
        dispose: () => undefined,
      });
      const pending = store.generateMapFromDialog(options, true);
      store.setLayerLocked('paths', true);
      const lockedBefore = serializeProject(store.project),
        undoBefore = store.canUndo();
      complete(generated);
      expect(await pending).toBe('locked');
      expect(serializeProject(store.project)).toBe(lockedBefore);
      expect(store.canUndo()).toBe(undoBefore);
      expect(store.generationMessage()).toMatch(/path/i);
      const larger = { width: 96, height: 64 };
      for (const stale of [false, true]) {
        const current = source(2),
          before = serializeProject(current);
        store.loadProject(current);
        const target = createMapProject(larger);
        target.terrain.fill(TerrainCode.Land);
        target.biome.fill(BiomeCode.Grass);
        for (
          let i = (target.rows - 1) * target.columns;
          i < target.terrain.length;
          i++
        ) {
          target.terrain[i] = TerrainCode.Sea;
          target.biome[i] = BiomeCode.None;
        }
        const targetPaths = [
          {
            ...paths[0],
            points: [
              { x: 18, y: 10 },
              { x: 18, y: 62 },
            ],
          },
        ];
        const task = store.generateMapFromDialog(options, false, larger);
        expect(serializeProject(current)).toBe(before);
        if (stale) store.newProject(size);
        const fresh = store.project,
          freshBefore = serializeProject(fresh);
        complete(result(target, targetPaths));
        expect(await task).toBe(stale ? 'stale' : 'applied');
        if (stale) {
          expect(store.project).toBe(fresh);
          expect(serializeProject(fresh)).toBe(freshBefore);
        } else {
          expect(store.project.paths).toEqual(targetPaths);
          expect(store.project.width).toBe(larger.width);
          expect(store.project.height).toBe(larger.height);
          expect(store.canUndo()).toBe(false);
        }
      }
    } finally {
      store.setGenerationClient(null);
      client.dispose();
      pushed.mockRestore();
    }
  }, 120000);
});
