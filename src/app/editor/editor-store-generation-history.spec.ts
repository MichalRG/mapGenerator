import type { Subscription } from 'rxjs';
import { TerrainCode } from '../map/catalog';
import { MAX_HISTORY } from '../map/history';
import { createMapProject, type CellRect } from '../map/map-project';
import type { PlacedSymbol } from '../map/symbols';
import { EditorStore, type GenerationOutcome, type MapGeneration } from './editor-store';
import {
  createWorkerGenerationClient,
  type GenerationClient,
  type GenerationClientRequest,
  type GenerationTimers,
  type GenerationWorker,
} from './generation-client';

const OPTS = { seed: 1, style: 'islands', landAmount: 0.4, decorate: true };
const FAILED_MESSAGE = 'Map not generated: the generator failed.';
const INVALID_RESULT_MESSAGE = 'Map not generated: the generator returned an invalid result.';
// 64 x 48 map units give a 16 x 12 cell grid (192 cells).
const FULL_RECT: CellRect = { minCol: 0, minRow: 0, maxCol: 15, maxRow: 11 };
const SLOW = 60000;

const D1: PlacedSymbol = { kind: 'mountain', x: 20, y: 20, scale: 1 };
const D2: PlacedSymbol = { kind: 'conifer', x: 40, y: 30, scale: 0.75 };
const A: PlacedSymbol = { kind: 'castle', x: 32, y: 24, scale: 1 };
const B: PlacedSymbol = { kind: 'tower', x: 10, y: 40, scale: 1 };

interface Call {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

/** A client double whose requests stay pending until the spec settles them. */
class FakeClient {
  readonly calls: Call[] = [];
  readonly generate = vi.fn((request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve, reject) => {
      this.calls.push({ request, resolve, reject });
    });
  });
  readonly dispose = vi.fn();
}

function asClient(c: unknown): GenerationClient {
  return c as GenerationClient;
}

/** A worker double for the real client: records messages and lets the spec emit events. */
class FakeWorker {
  posted: unknown[] = [];
  readonly listeners = new Map<string, ((event: unknown) => void)[]>();
  readonly terminate = vi.fn();
  postMessage = vi.fn((message: unknown): void => {
    this.posted.push(message);
  });

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(): void {
    // Not needed.
  }

  respond(data: unknown): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data });
    const handler = (this as unknown as Record<string, unknown>)['onmessage'];
    if (typeof handler === 'function') (handler as (e: unknown) => void)({ data });
  }
}

class FakeTimers {
  readonly records: { callback: () => void; ms: number; cleared: boolean }[] = [];

  setTimeout(callback: () => void, ms: number): unknown {
    this.records.push({ callback, ms, cleared: false });
    return this.records.length - 1;
  }

  clearTimeout(handle: unknown): void {
    const record = this.records[handle as number];
    if (record) record.cleared = true;
  }

  fire(index: number): void {
    const record = this.records[index];
    if (record && !record.cleared) record.callback();
  }
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface Watch {
  regions: CellRect[];
  symbols: number;
  paths: number;
  labels: number;
}

describe('EditorStore map generation history, failures and clients', () => {
  let store: EditorStore;
  let gen: MapGeneration;
  let client: FakeClient;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    gen = store as unknown as MapGeneration;
    client = new FakeClient();
    gen.setGenerationClient(asClient(client));
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function watch(): Watch {
    const w: Watch = { regions: [], symbols: 0, paths: 0, labels: 0 };
    subscriptions.push(
      store.regionChanged.subscribe((rect) => w.regions.push(rect)),
      store.symbolsChanged.subscribe(() => w.symbols++),
      store.pathsChanged.subscribe(() => w.paths++),
      store.labelsChanged.subscribe(() => w.labels++),
    );
    return w;
  }

  function resultOf(flip: number[] = [], symbols: PlacedSymbol[] = []): Record<string, unknown> {
    const p = store.project;
    const terrain = p.terrain.slice();
    const biome = p.biome.slice();
    for (const i of flip) {
      terrain[i] = (terrain[i] + 1) % 3;
      biome[i] = 0;
    }
    return { columns: p.columns, rows: p.rows, terrain, biome, symbols: symbols.map((s) => ({ ...s })) };
  }

  function seedSymbols(...symbols: PlacedSymbol[]): void {
    store.project.symbols.push(...symbols.map((s) => ({ ...s })));
  }

  /** Runs one complete generation through the pending-request client. */
  async function generateWith(flip: number[], symbols: PlacedSymbol[] = []): Promise<GenerationOutcome> {
    const p = gen.generateMap(OPTS);
    await flush();
    client.calls[client.calls.length - 1].resolve(resultOf(flip, symbols));
    return p;
  }

  interface Snapshot {
    terrain: Uint8Array;
    biome: Uint8Array;
    symbols: string;
    paths: string;
    labels: string;
    canUndo: boolean;
    canRedo: boolean;
  }

  function snapshot(): Snapshot {
    return {
      terrain: store.project.terrain.slice(),
      biome: store.project.biome.slice(),
      symbols: JSON.stringify(store.project.symbols),
      paths: JSON.stringify(store.project.paths),
      labels: JSON.stringify(store.project.labels),
      canUndo: store.canUndo(),
      canRedo: store.canRedo(),
    };
  }

  function expectSame(before: Snapshot): void {
    const now = snapshot();
    expect(bytesEqual(now.terrain, before.terrain)).toBe(true);
    expect(bytesEqual(now.biome, before.biome)).toBe(true);
    expect(now.symbols).toBe(before.symbols);
    expect(now.paths).toBe(before.paths);
    expect(now.labels).toBe(before.labels);
    expect(now.canUndo).toBe(before.canUndo);
    expect(now.canRedo).toBe(before.canRedo);
  }

  function expectNoStreams(w: Watch): void {
    expect(w.regions).toEqual([]);
    expect([w.symbols, w.paths, w.labels]).toEqual([0, 0, 0]);
  }

  describe('undo and redo', () => {
    it('undo restores terrain and biome as they were at apply time, written in place', async () => {
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      const terrainRef = store.project.terrain;
      const biomeRef = store.project.biome;
      const beforeTerrain = store.project.terrain.slice();
      const beforeBiome = store.project.biome.slice();
      await generateWith([10, 11, 12]);
      expect(bytesEqual(store.project.terrain, beforeTerrain)).toBe(false);
      store.undo();
      expect(store.project.terrain).toBe(terrainRef);
      expect(store.project.biome).toBe(biomeRef);
      expect(bytesEqual(store.project.terrain, beforeTerrain)).toBe(true);
      expect(bytesEqual(store.project.biome, beforeBiome)).toBe(true);
    });

    it('undo restores the symbol list as it was before the decorations were appended', async () => {
      seedSymbols(A, B);
      await generateWith([10], [D1, D2]);
      expect(store.project.symbols).toEqual([A, B, D1, D2]);
      store.undo();
      expect(store.project.symbols).toEqual([A, B]);
    });

    it('undo fires regionChanged once with the full-map rect and symbolsChanged once', async () => {
      await generateWith([10], [D1, D2]);
      const w = watch();
      store.undo();
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols).toBe(1);
      expect([w.paths, w.labels]).toEqual([0, 0]);
    });

    it('undo does not fire symbolsChanged when no decoration was added', async () => {
      await generateWith([10], []);
      const w = watch();
      store.undo();
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols).toBe(0);
    });

    it('redo re-applies the generated bytes and re-inserts equal decorations at the same indices', async () => {
      seedSymbols(A, B);
      await generateWith([10, 11], [D1, D2]);
      const generated = store.project.terrain.slice();
      const terrainRef = store.project.terrain;
      store.undo();
      const w = watch();
      store.redo();
      expect(store.project.terrain).toBe(terrainRef);
      expect(bytesEqual(store.project.terrain, generated)).toBe(true);
      expect(store.project.symbols).toEqual([A, B, D1, D2]);
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols).toBe(1);
    });

    it('keeps strokes and symbol edits made before the generation as separate undo steps', async () => {
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      const afterStroke = store.project.terrain.slice();
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 8, y: 8 });
      await generateWith([10, 11], [D1]);

      store.undo();
      expect(store.project.symbols).toHaveLength(1);
      expect(bytesEqual(store.project.terrain, afterStroke)).toBe(true);
      expect(store.canUndo()).toBe(true);

      store.undo();
      expect(store.project.symbols).toHaveLength(0);
      expect(bytesEqual(store.project.terrain, afterStroke)).toBe(true);
      expect(store.canUndo()).toBe(true);

      store.undo();
      expect(store.project.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
      expect(store.canUndo()).toBe(false);
    });

    it('clears the redo stack when another generation is applied after an undo', async () => {
      await generateWith([10]);
      store.undo();
      expect(store.canRedo()).toBe(true);
      await generateWith([11]);
      expect(store.canRedo()).toBe(false);
      expect(store.canUndo()).toBe(true);
    });

    it(
      'keeps exactly 100 undo steps after 101 generations with distinct results',
      async () => {
        let next = 0;
        const auto = {
          generate: vi.fn((): Promise<unknown> => Promise.resolve(resultOf([next++]))),
          dispose: vi.fn(),
        };
        gen.setGenerationClient(asClient(auto));
        for (let i = 0; i < MAX_HISTORY + 1; i++) {
          await expect(gen.generateMap(OPTS)).resolves.toBe('applied');
        }
        expect(auto.generate).toHaveBeenCalledTimes(MAX_HISTORY + 1);
        let undone = 0;
        while (store.canUndo()) {
          expect(undone).toBeLessThan(MAX_HISTORY + 1);
          store.undo();
          undone++;
        }
        expect(undone).toBe(MAX_HISTORY);
        // The oldest generation fell off the history, so its change is still in place.
        expect(store.project.terrain[0]).toBe(TerrainCode.Water);
        expect(store.project.terrain[1]).toBe(TerrainCode.Sea);
      },
      SLOW,
    );
  });

  describe('failure', () => {
    it('resolves failed with the failed message when the client rejects', async () => {
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      seedSymbols(A);
      const before = snapshot();
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      expect(gen.generating()).toBe(true);
      client.calls[0].reject(new Error('worker died'));
      await expect(p).resolves.toBe('failed');
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expect(gen.generating()).toBe(false);
      expectSame(before);
      expectNoStreams(w);
    });

    it('resolves failed when generate throws synchronously', async () => {
      seedSymbols(A);
      const before = snapshot();
      const w = watch();
      client.generate.mockImplementationOnce(() => {
        throw new Error('sync failure');
      });
      await expect(gen.generateMap(OPTS)).resolves.toBe('failed');
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expect(gen.generating()).toBe(false);
      expectSame(before);
      expectNoStreams(w);
    });

    it('resolves failed when the real worker client times out', async () => {
      const worker = new FakeWorker();
      const timers = new FakeTimers();
      gen.setGenerationClient(createWorkerGenerationClient(
          () => worker as unknown as GenerationWorker,
          timers as unknown as GenerationTimers,
        ));
      const before = snapshot();
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      expect(worker.posted).toHaveLength(1);
      expect(timers.records).toHaveLength(1);
      expect(gen.generating()).toBe(true);
      timers.fire(0);
      await expect(p).resolves.toBe('failed');
      expect(worker.terminate).toHaveBeenCalledTimes(1);
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expect(gen.generating()).toBe(false);
      expectSame(before);
      expectNoStreams(w);
    });

    it('keeps an open stroke open when the generator fails', async () => {
      store.beginStroke({ x: 10, y: 10 });
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].reject(new Error('nope'));
      await expect(p).resolves.toBe('failed');
      expect(store.canUndo()).toBe(false);
      const painted = store.project.terrain.slice();
      store.extendStroke({ x: 60, y: 44 });
      expect(bytesEqual(store.project.terrain, painted)).toBe(false);
      store.endStroke();
      expect(store.canUndo()).toBe(true);
    });

    it('keeps an open path draft open when the generator fails', async () => {
      store.selectTool('draw-path');
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].reject(new Error('nope'));
      await expect(p).resolves.toBe('failed');
      expect(store.draftPath()).toHaveLength(2);
      expect(store.project.paths).toHaveLength(0);
      store.addPathPoint({ x: 50, y: 40 });
      expect(store.draftPath()).toHaveLength(3);
    });

    it('keeps an open symbol drag open when the generator fails', async () => {
      seedSymbols(A);
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 32, y: 24 });
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].reject(new Error('nope'));
      await expect(p).resolves.toBe('failed');
      expect(store.selectedSymbolIndex()).toBe(0);
      store.dragSymbol({ x: 40, y: 30 });
      expect(store.project.symbols[0].x).toBe(40);
      expect(store.project.symbols[0].y).toBe(30);
    });
  });

  describe('invalid result', () => {
    /** Opens a stroke, fails a generation with a bad result and checks nothing was prepared or changed. */
    async function expectInvalidResult(make: (valid: Record<string, unknown>) => unknown): Promise<void> {
      store.beginStroke({ x: 10, y: 10 });
      seedSymbols(A);
      const before = snapshot();
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(make(resultOf([60], [D1])));
      await expect(p).resolves.toBe('failed');
      expect(gen.generationMessage()).toBe(INVALID_RESULT_MESSAGE);
      expect(gen.generating()).toBe(false);
      expectSame(before);
      expectNoStreams(w);
      // No undo preparation ran, so the stroke is still open and commits only now.
      store.endStroke();
      expect(store.canUndo()).toBe(true);
    }

    it('fails for a result that is not an object', async () => {
      await expectInvalidResult(() => 42);
    });

    it('fails for a null result', async () => {
      await expectInvalidResult(() => null);
    });

    it('fails for columns that differ from the project', async () => {
      await expectInvalidResult((r) => ({ ...r, columns: 17 }));
    });

    it('fails for rows that differ from the project', async () => {
      await expectInvalidResult((r) => ({ ...r, rows: 13 }));
    });

    it('fails for a terrain that is a plain array', async () => {
      await expectInvalidResult((r) => ({ ...r, terrain: Array.from(r['terrain'] as Uint8Array) }));
    });

    it('fails for a terrain of the wrong length', async () => {
      await expectInvalidResult((r) => ({ ...r, terrain: new Uint8Array(191) }));
    });

    it('fails for a biome of the wrong length', async () => {
      await expectInvalidResult((r) => ({ ...r, biome: new Uint8Array(193) }));
    });

    it('fails for an unknown terrain code', async () => {
      await expectInvalidResult((r) => {
        const terrain = (r['terrain'] as Uint8Array).slice();
        terrain[3] = 3;
        return { ...r, terrain };
      });
    });

    it('fails for an unknown biome code', async () => {
      await expectInvalidResult((r) => {
        const terrain = (r['terrain'] as Uint8Array).slice();
        const biome = (r['biome'] as Uint8Array).slice();
        terrain[3] = TerrainCode.Land;
        biome[3] = 8;
        return { ...r, terrain, biome };
      });
    });

    it('fails for a biome other than None on a cell that is not Land', async () => {
      await expectInvalidResult((r) => {
        const terrain = (r['terrain'] as Uint8Array).slice();
        const biome = (r['biome'] as Uint8Array).slice();
        terrain[3] = TerrainCode.Sea;
        biome[3] = 1;
        return { ...r, terrain, biome };
      });
    });

    it('fails for symbols that are not an array', async () => {
      await expectInvalidResult((r) => ({ ...r, symbols: { length: 1 } }));
    });

    it('fails for a symbol with an unknown kind', async () => {
      await expectInvalidResult((r) => ({ ...r, symbols: [{ kind: 'dragon', x: 5, y: 5, scale: 1 }] }));
    });

    it('fails for a symbol outside the map', async () => {
      await expectInvalidResult((r) => ({ ...r, symbols: [{ kind: 'mountain', x: 65, y: 5, scale: 1 }] }));
    });

    it('fails for a symbol with a coordinate that is not finite', async () => {
      await expectInvalidResult((r) => ({ ...r, symbols: [{ kind: 'mountain', x: 5, y: NaN, scale: 1 }] }));
    });

    it('fails for a symbol with a scale out of range', async () => {
      await expectInvalidResult((r) => ({ ...r, symbols: [{ kind: 'mountain', x: 5, y: 5, scale: 9 }] }));
    });
  });

  describe('stale results', () => {
    it('newProject while pending resets generating and the message synchronously without change streams', async () => {
      const p = gen.generateMap(OPTS);
      await flush();
      expect(gen.generating()).toBe(true);
      const w = watch();
      store.newProject();
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
      expectNoStreams(w);
      client.calls[0].reject(new Error('late'));
      await p;
    });

    it('loadProject while pending resets generating and the message synchronously without change streams', async () => {
      const p = gen.generateMap(OPTS);
      await flush();
      const w = watch();
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
      expectNoStreams(w);
      client.calls[0].reject(new Error('late'));
      await p;
    });

    it('resolves stale when the old request later resolves with a valid result and leaves the new project alone', async () => {
      const p = gen.generateMap(OPTS);
      await flush();
      const old = resultOf([10, 11], [D1]);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      const w = watch();
      client.calls[0].resolve(old);
      await expect(p).resolves.toBe('stale');
      expect(store.project.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
      expectNoStreams(w);
    });

    it('resolves stale when the old request later rejects and sets no failed message', async () => {
      const p = gen.generateMap(OPTS);
      await flush();
      store.newProject();
      client.calls[0].reject(new Error('late failure'));
      await expect(p).resolves.toBe('stale');
      expect(gen.generationMessage()).toBe('');
      expect(gen.generating()).toBe(false);
    });

    it('resolves stale for an old result whose size no longer matches the new project', async () => {
      const p = gen.generateMap(OPTS);
      await flush();
      const old = resultOf([10]);
      store.newProject();
      client.calls[0].resolve(old);
      await expect(p).resolves.toBe('stale');
      expect(gen.generationMessage()).toBe('');
    });

    it('starts a new generation after New without busy and never lets the old result affect it', async () => {
      const first = gen.generateMap(OPTS);
      await flush();
      const old = resultOf([5], [D1]);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      const second = gen.generateMap(OPTS);
      await flush();
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(gen.generating()).toBe(true);

      client.calls[0].resolve(old);
      await expect(first).resolves.toBe('stale');
      expect(gen.generating()).toBe(true);
      expect(gen.generationMessage()).toBe('');
      expect(store.project.terrain[5]).toBe(TerrainCode.Sea);
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);

      client.calls[1].resolve(resultOf([7]));
      await expect(second).resolves.toBe('applied');
      expect(store.project.terrain[7]).not.toBe(TerrainCode.Sea);
      expect(store.project.terrain[5]).toBe(TerrainCode.Sea);
      expect(store.project.symbols).toEqual([]);
      expect(gen.generating()).toBe(false);
    });
  });

  describe('edits while waiting', () => {
    it('does not block strokes, symbol, path and label edits, undo or redo', async () => {
      const p = gen.generateMap(OPTS);
      await flush();

      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      expect(store.canUndo()).toBe(true);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 8, y: 8 });
      expect(store.project.symbols).toHaveLength(1);
      store.selectTool('draw-path');
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      store.finishPath();
      expect(store.project.paths).toHaveLength(1);
      store.selectTool('add-label');
      store.placeLabel({ x: 30, y: 30 });
      expect(store.project.labels).toHaveLength(1);
      store.undo();
      expect(store.project.labels).toHaveLength(0);
      store.redo();
      expect(store.project.labels).toHaveLength(1);
      expect(gen.generating()).toBe(true);

      client.calls[0].resolve(resultOf([100]));
      await expect(p).resolves.toBe('applied');
    });

    it('applies the result on top of the state at apply time', async () => {
      seedSymbols(A);
      const p = gen.generateMap(OPTS);
      await flush();
      const result = resultOf([10], [D1]);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 8, y: 8 });
      client.calls[0].resolve(result);
      await expect(p).resolves.toBe('applied');
      expect(store.project.symbols).toHaveLength(3);
      expect(store.project.symbols[0]).toEqual(A);
      expect(store.project.symbols[1]).toMatchObject({ x: 8, y: 8 });
      expect(store.project.symbols[2]).toEqual(D1);
      expect(bytesEqual(store.project.terrain, result['terrain'] as Uint8Array)).toBe(true);
    });

    it('restores the apply-time rasters and symbols on undo, not the request-time ones', async () => {
      seedSymbols(A);
      const p = gen.generateMap(OPTS);
      await flush();
      const requestTime = store.project.terrain.slice();
      const result = resultOf([10], [D1]);
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 8, y: 8 });
      const applyTime = store.project.terrain.slice();
      expect(bytesEqual(applyTime, requestTime)).toBe(false);
      client.calls[0].resolve(result);
      await p;

      store.undo();
      expect(bytesEqual(store.project.terrain, applyTime)).toBe(true);
      expect(bytesEqual(store.project.terrain, requestTime)).toBe(false);
      expect(store.project.symbols).toHaveLength(2);
      expect(store.project.symbols[0]).toEqual(A);
      expect(store.project.symbols[1]).toMatchObject({ x: 8, y: 8 });
    });
  });

  describe('client seam', () => {
    it('uses the client passed to setGenerationClient for later calls', async () => {
      const first = new FakeClient();
      const second = new FakeClient();
      gen.setGenerationClient(asClient(first));
      let p = gen.generateMap(OPTS);
      await flush();
      first.calls[0].resolve(resultOf([5]));
      await p;
      gen.setGenerationClient(asClient(second));
      p = gen.generateMap(OPTS);
      await flush();
      expect(second.generate).toHaveBeenCalledTimes(1);
      expect(first.generate).toHaveBeenCalledTimes(1);
      expect(client.generate).not.toHaveBeenCalled();
      second.calls[0].resolve(resultOf([6]));
      await expect(p).resolves.toBe('applied');
    });

    it('lets a pending request finish from the original client after the client is replaced', async () => {
      const replacement = new FakeClient();
      const p = gen.generateMap(OPTS);
      await flush();
      gen.setGenerationClient(asClient(replacement));
      client.calls[0].resolve(resultOf([5], [D1]));
      await expect(p).resolves.toBe('applied');
      expect(store.project.symbols).toEqual([D1]);
      expect(replacement.generate).not.toHaveBeenCalled();
    });

    it('lets a pending request fail from the original client after the client is replaced', async () => {
      const replacement = new FakeClient();
      const p = gen.generateMap(OPTS);
      await flush();
      gen.setGenerationClient(asClient(replacement));
      client.calls[0].reject(new Error('original failed'));
      await expect(p).resolves.toBe('failed');
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
    });

    it('restores the default worker client when the client is set to null', async () => {
      vi.useFakeTimers();
      const worker = vi.fn(function () {
        throw new ReferenceError('Worker is not defined');
      });
      vi.stubGlobal('Worker', worker);
      gen.setGenerationClient(null);
      await expect(gen.generateMap(OPTS)).resolves.toBe('failed');
      expect(client.generate).not.toHaveBeenCalled();
      expect(worker).toHaveBeenCalledTimes(1);
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expect(gen.generating()).toBe(false);
    });

    it('resolves failed, neither rejecting nor hanging, when the default client finds no Worker', async () => {
      vi.useFakeTimers();
      vi.stubGlobal('Worker', undefined);
      gen.setGenerationClient(null);
      const before = snapshot();
      await expect(gen.generateMap(OPTS)).resolves.toBe('failed');
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expect(gen.generating()).toBe(false);
      expectSame(before);
    });

    it('creates no worker by construction, for invalid options or for a busy call', async () => {
      vi.useFakeTimers();
      const fakeWorker = new FakeWorker();
      const ctor = vi.fn(function () {
        return fakeWorker;
      });
      vi.stubGlobal('Worker', ctor);
      const fresh = new EditorStore();
      fresh.loadProject(createMapProject({ width: 64, height: 48 }));
      const freshGen = fresh as unknown as MapGeneration;
      expect(ctor).not.toHaveBeenCalled();

      await expect(freshGen.generateMap({ seed: 'bad' })).resolves.toBe('invalid');
      expect(ctor).not.toHaveBeenCalled();

      const pending = freshGen.generateMap(OPTS);
      await flush();
      expect(ctor).toHaveBeenCalledTimes(1);

      await expect(freshGen.generateMap(OPTS)).resolves.toBe('busy');
      await flush();
      expect(ctor).toHaveBeenCalledTimes(1);
      expect(fakeWorker.posted).toHaveLength(1);

      // Nobody answers, so the client's own 30 s timeout settles the request as failed.
      vi.advanceTimersByTime(30000);
      await expect(pending).resolves.toBe('failed');
      expect(fakeWorker.terminate).toHaveBeenCalledTimes(1);
    });

    it('creates the default worker client once per store and reuses its worker', async () => {
      vi.useFakeTimers();
      const fresh = new EditorStore();
      fresh.loadProject(createMapProject({ width: 64, height: 48 }));
      const freshGen = fresh as unknown as MapGeneration;
      let flipped = 0;
      const fakeWorker = new FakeWorker();
      fakeWorker.postMessage = vi.fn((message: unknown): void => {
        fakeWorker.posted.push(message);
        const request = message as { id: number };
        const p = fresh.project;
        const terrain = p.terrain.slice();
        terrain[flipped++] = TerrainCode.Water;
        queueMicrotask(() =>
          fakeWorker.respond({
            id: request.id,
            ok: true,
            columns: p.columns,
            rows: p.rows,
            terrain,
            biome: p.biome.slice(),
            symbols: [],
          }),
        );
      });
      const ctor = vi.fn(function () {
        return fakeWorker;
      });
      vi.stubGlobal('Worker', ctor);

      await expect(freshGen.generateMap({ seed: 3, style: 'pangaea' })).resolves.toBe('applied');
      await expect(freshGen.generateMap({ seed: 4 })).resolves.toBe('applied');

      expect(ctor).toHaveBeenCalledTimes(1);
      expect(fakeWorker.posted).toHaveLength(2);
      const first = fakeWorker.posted[0] as Record<string, unknown>;
      expect(first['options']).toEqual({ seed: 3, style: 'pangaea', landAmount: 0.4, decorate: true });
      expect(first['width']).toBe(64);
      expect(first['height']).toBe(48);
      expect(fresh.project.terrain[0]).toBe(TerrainCode.Water);
      expect(fresh.project.terrain[1]).toBe(TerrainCode.Water);
      expect(freshGen.generating()).toBe(false);
    });
  });
});
