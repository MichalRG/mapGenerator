import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { MAX_PATHS, type PlacedPath } from '../map/paths';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore, type LayerLocking } from './editor-store';
import {
  createWorkerGenerationClient,
  type GenerationClient,
  type GenerationClientRequest,
  type GenerationTimers,
  type GenerationWorker,
} from './generation-client';
import { handleGenerationRequest, type GenerationResult } from './generation-protocol';
import { admitGenerationItems, checkGenerationResult, generationResultMatchesRequest } from './generation-result';

/**
 * Generator extras through the worker protocol, the result check and the store
 * (spec-mapgen-generator-extras): the optional Wilds raster and cliffs, path capacity and locks.
 */

const SIZE = { width: 1024, height: 768 };
const OPTIONS = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world', cliffs: 'some', wilds: 'light', seaCreatures: true };

function generated(options: object = OPTIONS, size = SIZE): Record<string, unknown> {
  const response = handleGenerationRequest({ id: 3, options, ...size });
  if (!response.ok) throw new Error(response.error);
  const { id: _id, ok: _ok, ...result } = response;
  return result;
}

const realClient: GenerationClient = {
  generate: (request: GenerationClientRequest) =>
    Promise.resolve(generated(request.options as object, request) as unknown as GenerationResult),
  dispose: () => undefined,
};

describe('generator extras: protocol and result check', () => {
  const project = createMapProject(SIZE);
  const base = generated();

  it('carries the cliffs and the Wilds raster through the protocol and the check', () => {
    expect(Array.isArray(base['cliffs'])).toBe(true);
    expect(base['wilds']).toBeInstanceOf(Uint8Array);
    const checked = checkGenerationResult(base, project);
    expect(checked?.cliffs).toEqual(base['cliffs']);
    expect(checked?.wilds).toBe(base['wilds']);
    expect(generationResultMatchesRequest(checked!, OPTIONS as never)).toBe(true);
    expect(generationResultMatchesRequest(checked!, { ...OPTIONS, cliffs: undefined } as never)).toBe(false);
    expect(generationResultMatchesRequest(checked!, { ...OPTIONS, wilds: undefined } as never)).toBe(false);
  });

  it('passes the cliffs and the Wilds raster from the worker to the store', async () => {
    let listener: ((event: unknown) => void) | undefined;
    const worker: GenerationWorker = {
      // Answers like generation.worker.ts: the response is the message event's data.
      postMessage: (message) => listener?.({ data: handleGenerationRequest(message) }),
      addEventListener: (type, handler) => {
        if (type === 'message') listener = handler;
      },
      terminate: () => undefined,
    };
    const timers: GenerationTimers = { setTimeout: () => 0, clearTimeout: () => undefined };
    const result = (await createWorkerGenerationClient(() => worker, timers).generate({ options: OPTIONS as never, ...SIZE })) as unknown as Record<string, unknown>;
    expect(result['cliffs']).toEqual(base['cliffs']);
    expect(result['wilds']).toEqual(base['wilds']);
  });

  it('carries neither key without the extras', () => {
    const plain = generated({ ...OPTIONS, cliffs: 'none', wilds: 'none' });
    expect(Object.hasOwn(plain, 'cliffs')).toBe(false);
    expect(Object.hasOwn(plain, 'wilds')).toBe(false);
  });

  it.each([
    ['a short raster', (w: Uint8Array) => w.slice(1)],
    ['an unknown code', (w: Uint8Array) => w.map((v, i) => (i === w.indexOf(1) ? 4 : v))],
    ['Wilds on Sea', (w: Uint8Array) => w.map((v, i) => (i === 0 ? 1 : v))],
    ['an all-zero raster', (w: Uint8Array) => new Uint8Array(w.length)],
    ['a plain array', (w: Uint8Array) => [...w]],
  ])('rejects a result with %s', (_, change) => {
    const wilds = change((base['wilds'] as Uint8Array).slice());
    expect(checkGenerationResult({ ...base, wilds }, project)).toBeNull();
  });

  it.each([
    ['a river kind', { kind: 'river' }],
    ['a geometry key', { geometry: 'linear' }],
    ['a right cliffSide', { cliffSide: 'right' }],
    ['a point outside the map', { points: [{ x: -1, y: 5 }, { x: 10, y: 10 }, { x: 20, y: 20 }] }],
    ['a zero width', { width: 0 }],
  ])('rejects a cliff with %s', (_, change) => {
    const cliffs = (base['cliffs'] as PlacedPath[]).map((c, k) => (k === 0 ? { ...c, ...change } : c));
    expect(checkGenerationResult({ ...base, cliffs }, project)).toBeNull();
  });

  it('rejects a result with more cliffs than the path capacity left after its rivers and roads', () => {
    const paths = (base['paths'] as unknown[] | undefined)?.length ?? 0;
    const cliff = (base['cliffs'] as PlacedPath[])[0];
    expect(checkGenerationResult({ ...base, cliffs: Array(MAX_PATHS - paths).fill(cliff) }, project)).not.toBeNull();
    expect(checkGenerationResult({ ...base, cliffs: Array(MAX_PATHS - paths + 1).fill(cliff) }, project)).toBeNull();
  });

  it('admits cliffs only into the path capacity left after the retained paths, rivers and roads', () => {
    const checked = checkGenerationResult(base, project)!;
    const cliffs = checked.cliffs!.length;
    const others = checked.paths.length;
    const path: PlacedPath = { kind: 'road', width: 4, points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] };
    const all = admitGenerationItems(checked, { symbols: [], paths: [], labels: [] });
    expect(all.paths.filter((p) => p.kind === 'cliff').length).toBe(cliffs);
    const one = admitGenerationItems(checked, { symbols: [], paths: Array(MAX_PATHS - others - 1).fill(path), labels: [] });
    expect(one.paths.filter((p) => p.kind === 'cliff').length).toBe(1);
    expect(one.message).toContain('Some generated cliffs were omitted');
    const full = admitGenerationItems(checked, { symbols: [], paths: Array(MAX_PATHS - others).fill(path), labels: [] });
    expect(full.paths.some((p) => p.kind === 'cliff')).toBe(false);
  });
});

describe('generated resources: result check', () => {
  const project = createMapProject(SIZE);
  const options = { ...OPTIONS, resources: 'some' };
  const base = generated(options);
  const resources = base['resources'] as PlacedSymbol[];
  const symbols = base['symbols'] as PlacedSymbol[];

  it('rejects a resource kind inside the generated symbols', () => {
    expect(checkGenerationResult(base, project)?.resources).toEqual(resources);
    expect(checkGenerationResult({ ...base, symbols: [...symbols, resources[0]] }, project)).toBeNull();
  });

  it('rejects a non-resource kind inside the resources', () => {
    expect(checkGenerationResult({ ...base, resources: [...resources, { kind: 'castle', x: 10, y: 10, scale: 1 }] }, project)).toBeNull();
  });

  it('rejects resources the request did not ask for', () => {
    const checked = checkGenerationResult(base, project)!;
    expect(generationResultMatchesRequest(checked, options as never)).toBe(true);
    expect(generationResultMatchesRequest(checked, { ...options, resources: undefined } as never)).toBe(false);
    expect(generationResultMatchesRequest(checked, { ...options, resources: 'none' } as never)).toBe(false);
  });

  it('admits resources only into the symbol capacity left, and says so', () => {
    const checked = checkGenerationResult(base, project)!;
    const room = 2;
    const retained = Array.from({ length: MAX_SYMBOLS - checked.symbols.length - room }, () => ({ kind: 'castle', x: 1, y: 1, scale: 1 }) as PlacedSymbol);
    const admitted = admitGenerationItems(checked, { symbols: retained, paths: [], labels: [] });
    expect(admitted.symbols).toEqual([...checked.symbols, ...resources.slice(0, room)]);
    expect(admitted.message).toContain(`Some generated resources were omitted because of the ${MAX_SYMBOLS} symbol limit.`);
    expect(admitGenerationItems(checked, { symbols: [], paths: [], labels: [] }).message).not.toContain('resources were omitted');
  });
});

describe('generated crests: result check', () => {
  const project = createMapProject(SIZE);
  const options = { ...OPTIONS, crests: true };
  const base = generated(options);
  const crests = base['crests'] as PlacedSymbol[];
  const symbols = base['symbols'] as PlacedSymbol[];

  it('rejects a crest kind inside the generated symbols or the resources', () => {
    expect(crests.length).toBeGreaterThanOrEqual(3);
    expect(checkGenerationResult(base, project)?.crests).toEqual(crests);
    expect(checkGenerationResult({ ...base, symbols: [...symbols, crests[0]] }, project)).toBeNull();
    expect(checkGenerationResult({ ...base, resources: [crests[0]] }, project)).toBeNull();
  });

  it('rejects a non-crest kind, an imported image or a malformed list inside the crests', () => {
    expect(checkGenerationResult({ ...base, crests: [...crests, { kind: 'castle', x: 10, y: 10, scale: 1 }] }, project)).toBeNull();
    expect(checkGenerationResult({ ...base, crests: [{ kind: 'custom', asset: 'icon-1', x: 10, y: 10, scale: 1, crest: true }] }, project)).toBeNull();
    expect(checkGenerationResult({ ...base, crests: 'crest-lion' }, project)).toBeNull();
    expect(checkGenerationResult({ ...base, crests: [{ ...crests[0], x: SIZE.width + 1 }] }, project)).toBeNull();
  });

  it('rejects crests the request did not ask for, or a request without World settlements', () => {
    const checked = checkGenerationResult(base, project)!;
    expect(generationResultMatchesRequest(checked, options as never)).toBe(true);
    expect(generationResultMatchesRequest(checked, { ...options, crests: undefined } as never)).toBe(false);
    expect(generationResultMatchesRequest(checked, { ...options, settlements: 'none' } as never)).toBe(false);
  });

  it('admits crests only into the symbol capacity left, after the resources, and says so', () => {
    const checked = checkGenerationResult(base, project)!;
    const room = 2;
    const retained = Array.from({ length: MAX_SYMBOLS - checked.symbols.length - room }, () => ({ kind: 'castle', x: 1, y: 1, scale: 1 }) as PlacedSymbol);
    const admitted = admitGenerationItems(checked, { symbols: retained, paths: [], labels: [] });
    expect(admitted.symbols).toEqual([...checked.symbols, ...crests.slice(0, room)]);
    expect(admitted.message).toContain(`Some generated crests were omitted because of the ${MAX_SYMBOLS} symbol limit.`);
    const all = admitGenerationItems(checked, { symbols: [], paths: [], labels: [] });
    expect(all.symbols).toEqual([...checked.symbols, ...crests]);
    expect(all.message).not.toContain('crests were omitted');
  });
});

describe('generator extras: store', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject(SIZE));
    store.setGenerationClient(realClient);
  });

  it('applies Wilds and cliffs as one undo step', async () => {
    expect(await store.generateMapFromDialog(OPTIONS, true)).toBe('applied');
    expect(store.project.wilds).toBeInstanceOf(Uint8Array);
    const cliffs = store.project.paths.filter((p) => p.kind === 'cliff');
    expect(cliffs.length).toBeGreaterThan(0);
    store.undo();
    expect(store.project.wilds).toBeUndefined();
    expect(store.project.paths).toEqual([]);
    expect(store.project.terrain.includes(TerrainCode.Land)).toBe(false);
  });

  it('replaces the old Wilds with the generated ones', async () => {
    const old = new Uint8Array(store.project.columns * store.project.rows);
    await store.generateMapFromDialog({ ...OPTIONS, wilds: 'none', cliffs: 'none' }, true);
    const land = store.project.terrain.indexOf(TerrainCode.Land);
    old[land] = 3;
    store.project.wilds = old;
    await store.generateMapFromDialog({ ...OPTIONS, seed: 77 }, true);
    expect(store.project.wilds).toEqual(generated({ ...OPTIONS, seed: 77 })['wilds']);
  });

  it('appends the cliffs after the kept paths when Keep existing is on and Paths is unlocked', async () => {
    const road: PlacedPath = { kind: 'road', width: 4, points: [{ x: 10, y: 10 }, { x: 40, y: 40 }] };
    store.project.paths.push(road);
    const options = { ...OPTIONS, rivers: 'none', settlements: 'none' };
    expect(await store.generateMapFromDialog(options, true)).toBe('applied');
    const cliffs = generated(options)['cliffs'] as PlacedPath[];
    expect(cliffs.length).toBeGreaterThan(0);
    expect(store.project.paths).toEqual([road, ...cliffs]);
    expect(store.generationMessage()).not.toContain('not generated');
  });

  it('skips cliffs and keeps the existing paths while the Paths layer is locked', async () => {
    const road: PlacedPath = { kind: 'road', width: 4, points: [{ x: 10, y: 10 }, { x: 40, y: 40 }] };
    store.project.paths.push(road);
    expect((store as unknown as LayerLocking).setLayerLocked('paths', true)).toBe(true);
    const options = { ...OPTIONS, rivers: 'none', settlements: 'none' };
    expect(await store.generateMapFromDialog(options, true)).toBe('applied');
    expect(store.project.paths).toEqual([road]);
    expect(store.project.wilds).toBeInstanceOf(Uint8Array);
    expect(store.generationMessage()).toContain('Cliffs were not generated: the Paths layer is locked.');
  });

  it('carries the Wilds into a generation at a new map size', async () => {
    expect(await store.generateMapFromDialog(OPTIONS, true, { width: 800, height: 600 })).toBe('applied');
    expect(store.project.width).toBe(800);
    expect(store.project.wilds).toEqual(generated(OPTIONS, { width: 800, height: 600 })['wilds']);
    expect(store.project.paths.some((p) => p.kind === 'cliff')).toBe(true);
  });
});
