import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { generateLandmass } from '../map/landmass';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { EditorStore } from './editor-store';
import {
  createWorkerGenerationClient,
  GENERATION_TIMEOUT_MS,
  type GenerationClient,
  type GenerationClientRequest,
  type GenerationWorker,
} from './generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from './generation-protocol';

const size = { width: 321, height: 249 };
const base = { seed: 42, style: 'continents', landAmount: 0.4, decorate: true };
const world = {
  ...base,
  generator: 'world',
  mountains: 'normal',
  mountainPasses: 'some',
  coastline: 'normal',
};

function accepted(input: unknown) {
  const checked = validateGenerationOptions(input);
  expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
  if (!checked.ok) throw new Error(checked.reason);
  return checked.options;
}

function source() {
  const project = createMapProject(size);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  project.symbols = [{ kind: 'castle', x: 40, y: 40, scale: 1 }];
  project.paths = [
    {
      kind: 'road',
      width: 4,
      points: [
        { x: 20, y: 30 },
        { x: 100, y: 80 },
      ],
    },
  ];
  project.labels = [
    {
      text: 'Keep me',
      x: 80,
      y: 90,
      size: 24,
      font: 'serif',
      bold: false,
      italic: false,
      color: 'ink',
      halo: true,
      letterSpacing: 0,
    },
  ];
  project.regions = [
    {
      kind: 'kingdom',
      color: 'violet',
      borderStyle: 'solid',
      points: [
        { x: 20, y: 20 },
        { x: 100, y: 20 },
        { x: 60, y: 100 },
      ],
    },
  ];
  project.settings.softCoast = true;
  project.settings.biomeLooks = {
    [BiomeCode.Grass]: { mode: 'manual', color: '#123456' },
  };
  return project;
}

describe('GN1 generation boundaries and application', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN1 World defaults and own fields normalize deterministically through the worker and saved project contract', async () => {
    expect(accepted({ ...base, generator: 'world' })).toEqual(world);
    expect(accepted(accepted(world))).toEqual(world);
    expect(accepted({ ...base, generator: 'classic' })).toEqual(base);
    expect(
      accepted(
        Object.assign(
          Object.create({
            generator: 'world',
            mountains: 'many',
            mountainPasses: 'many',
            coastline: 'rugged',
          }),
          base,
        ),
      ),
    ).toEqual(base);
    expect(
      accepted(
        Object.assign(
          Object.create({
            mountains: 'many',
            mountainPasses: 'many',
            coastline: 'rugged',
          }),
          { ...base, generator: 'world' },
        ),
      ),
    ).toEqual(world);
    const hidden = Object.defineProperty({ ...base }, 'generator', {
      value: 'world',
    });
    expect(accepted(hidden)).toEqual(world);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject(size));
    const dispatched: GenerationClientRequest[] = [];
    store.setGenerationClient({
      generate: async (request) => {
        dispatched.push(request);
        const response = handleGenerationRequest({ ...request, id: 3 });
        if (!response.ok) throw new Error(response.error);
        return response;
      },
      dispose: () => undefined,
    });
    try {
      expect(
        await store.generateMapFromDialog(
          { ...base, generator: 'world' },
          false,
        ),
      ).toBe('applied');
      expect(dispatched).toEqual([{ options: world, ...size }]);
      const defaults = generateLandmass(accepted(world), size);
      expect(store.project.terrain).toEqual(defaults.terrain);
      expect(store.project.biome).toEqual(defaults.biome);
      expect(store.project.symbols).toEqual(defaults.symbols);
    } finally {
      store.setGenerationClient(null);
    }
    const input = { ...world, coastline: 'rugged', mountainStyle: 'blended' };
    const options = accepted(input);
    const direct = generateLandmass(options, size);
    expect(generateLandmass(accepted(input), size)).toEqual(direct);
    const listeners = new Map<string, (event: unknown) => void>();
    const worker: GenerationWorker = {
      postMessage: (request) =>
        listeners.get('message')?.({ data: handleGenerationRequest(request) }),
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      terminate: vi.fn(),
    };
    const client = createWorkerGenerationClient(() => worker);
    try {
      for (let repeat = 0; repeat < 2; repeat++) {
        expect(await client.generate({ options, ...size })).toEqual(direct);
      }
    } finally {
      client.dispose();
    }
    const project = source();
    project.terrain.set(direct.terrain);
    project.biome.set(direct.biome);
    project.symbols.push(...direct.symbols);
    const text = serializeProject(project);
    const opened = parseProjectFile(text);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    expect(opened.project).toEqual(project);
    const raw: Record<string, unknown> = JSON.parse(text);
    for (const key of [
      'generator',
      'mountains',
      'mountainPasses',
      'coastline',
      'relief',
      'passes',
    ]) {
      expect(Object.hasOwn(raw, key)).toBe(false);
      expect(Object.hasOwn(opened.project.settings, key)).toBe(false);
    }
    const old = parseProjectFile(serializeProject(createMapProject(size)));
    expect(old.ok).toBe(true);
  }, 120000);

  it('GN1 invalid requests never dispatch and World application preserves Keep undo coast and resized failure safety', async () => {
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    const dispatch = vi.fn<GenerationClient['generate']>();
    store.loadProject(source());
    store.setGenerationClient({ generate: dispatch, dispose: () => undefined });
    const original = serializeProject(store.project),
      revision = store.documentRevision();
    const invalid: object[] = [
      { ...world, extra: true },
      ...['generator', 'mountains', 'mountainPasses', 'coastline'].flatMap(
        (key) =>
          [undefined, null, '', 'INVALID', 1, true, [], {}].map((value) => ({
            ...world,
            [key]: value,
          })),
      ),
      ...['mountains', 'mountainPasses', 'coastline'].flatMap((key) => [
        { ...base, [key]: 'normal' },
        { ...base, generator: 'classic', [key]: 'normal' },
        Object.assign(Object.create({ generator: 'world' }), {
          ...base,
          [key]: 'normal',
        }),
        Object.defineProperty({ ...base }, key, { value: undefined }),
      ]),
    ];
    try {
      for (const input of invalid) {
        const checked = validateGenerationOptions(input);
        expect(checked.ok).toBe(false);
        if (checked.ok) throw new Error('Invalid request accepted');
        expect(checked.reason.length).toBeGreaterThan(0);
        expect(() =>
          Reflect.apply(generateLandmass, undefined, [input, size]),
        ).toThrow(RangeError);
        const generator = vi.fn(() => ({
          columns: 0,
          rows: 0,
          terrain: new Uint8Array(),
          biome: new Uint8Array(),
          symbols: [],
        }));
        const response = handleGenerationRequest(
          { id: 9, options: input, ...size },
          generator,
        );
        expect(response.ok).toBe(false);
        if (response.ok) throw new Error('Worker accepted invalid input');
        expect(response.error).toContain(checked.reason);
        expect(generator).not.toHaveBeenCalled();
        expect(await store.generateMapFromDialog(input, false)).toBe('invalid');
        expect(store.generationMessage()).toContain(checked.reason);
        expect(dispatch).not.toHaveBeenCalled();
        expect(serializeProject(store.project)).toBe(original);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
      }
      const options = accepted({ ...world, coastline: 'rugged', settlements: 'none' });
      const generated = generateLandmass(options, size);
      for (const keep of [true, false]) {
        const project = source();
        const before = serializeProject(project);
        const items = {
          symbols: project.symbols.slice(),
          paths: project.paths.slice(),
          labels: project.labels.slice(),
          regions: project.regions.slice(),
        };
        store.loadProject(project);
        store.setGenerationClient({
          generate: async () => generated,
          dispose: () => undefined,
        });
        expect(await store.generateMapFromDialog(options, keep)).toBe(
          'applied',
        );
        expect(store.project).toBe(project);
        expect(project.terrain).toEqual(generated.terrain);
        expect(project.biome).toEqual(generated.biome);
        expect(project.symbols).toEqual([
          ...(keep ? items.symbols : []),
          ...generated.symbols,
        ]);
        expect(project.paths).toEqual([
          ...(keep ? items.paths : []),
          ...((generated as { paths?: import('../map/paths').PlacedPath[] }).paths ?? []),
        ]);
        expect(project.labels).toEqual(keep ? items.labels : []);
        expect(project.regions).toEqual(keep ? items.regions : []);
        expect(project.settings.softCoast).toBe(true);
        expect(project.settings.biomeLooks).toBeUndefined();
        const after = serializeProject(project);
        expect(store.canUndo()).toBe(true);
        store.undo();
        expect(serializeProject(project)).toBe(before);
        expect(store.canUndo()).toBe(false);
        store.redo();
        expect(serializeProject(project)).toBe(after);
      }
      const larger = { width: 513, height: 385 };
      const result = generateLandmass(options, larger);
      for (const outcome of ['success', 'error', 'invalid', 'stale']) {
        const project = source(),
          before = serializeProject(project);
        store.loadProject(project);
        let resolveResult: (value: GenerationResult) => void = () => {
          throw new Error('No pending request');
        };
        let rejectResult: (error: Error) => void = () => {
          throw new Error('No pending request');
        };
        const calls: GenerationClientRequest[] = [];
        store.setGenerationClient({
          generate: (request) => {
            calls.push(request);
            return new Promise((resolve, reject) => {
              resolveResult = resolve;
              rejectResult = reject;
            });
          },
          dispose: () => undefined,
        });
        const pending = store.generateMapFromDialog(options, false, larger);
        expect(calls).toEqual([{ options, ...larger }]);
        expect(store.project).toBe(project);
        expect(serializeProject(project)).toBe(before);
        expect(store.canUndo()).toBe(false);
        if (outcome === 'stale') store.newProject(size);
        const current = store.project,
          currentText = serializeProject(current);
        if (outcome === 'error') rejectResult(new Error('worker failed'));
        else
          resolveResult(
            outcome === 'invalid'
              ? { ...result, biome: new Uint8Array(1) }
              : result,
          );
        expect(await pending).toBe(
          outcome === 'success'
            ? 'applied'
            : outcome === 'stale'
              ? 'stale'
              : 'failed',
        );
        if (outcome === 'success') {
          expect(store.project).not.toBe(project);
          expect([store.project.width, store.project.height]).toEqual([
            larger.width,
            larger.height,
          ]);
          expect(store.project.terrain).toEqual(result.terrain);
          expect(store.project.biome).toEqual(result.biome);
          expect(store.project.symbols).toEqual(result.symbols);
          expect(store.project.paths).toEqual(
            (result as { paths?: import('../map/paths').PlacedPath[] }).paths ?? [],
          );
          expect(store.project.settings.softCoast).toBeUndefined();
        } else {
          expect(store.project).toBe(current);
          expect(serializeProject(current)).toBe(currentText);
          if (outcome !== 'stale')
            expect(store.generationMessage()).toMatch(/not generated|failed/i);
        }
        expect(store.canUndo()).toBe(false);
      }
      store.loadProject(source());
      const beforeTimeout = serializeProject(store.project);
      const deadlines: { callback: () => void; ms: number }[] = [];
      const worker: GenerationWorker = {
        postMessage: () => undefined,
        addEventListener: () => undefined,
        terminate: vi.fn(),
      };
      const timeoutClient = createWorkerGenerationClient(() => worker, {
        setTimeout: (callback, ms) => {
          deadlines.push({ callback, ms });
          return deadlines.length;
        },
        clearTimeout: () => undefined,
      });
      store.setGenerationClient(timeoutClient);
      const pending = store.generateMapFromDialog(options, false, larger);
      expect(deadlines).toHaveLength(1);
      expect(deadlines[0].ms).toBe(GENERATION_TIMEOUT_MS);
      deadlines[0].callback();
      expect(await pending).toBe('failed');
      expect(serializeProject(store.project)).toBe(beforeTimeout);
      expect(store.canUndo()).toBe(false);
      expect(store.generationMessage()).toMatch(/not generated|failed/i);
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);
});
