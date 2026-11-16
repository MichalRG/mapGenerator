import type { Subscription } from 'rxjs';
import { TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import { createMapProject, type CellRect } from '../map/map-project';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore, type GenerationOutcome, type MapGeneration } from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';

const OPTS = { seed: 1, style: 'islands', landAmount: 0.4, decorate: true };
const LIMIT_MESSAGE = 'Map generated without some decorations: the map already has 10000 symbols.';
// 64 x 48 map units give a 16 x 12 cell grid (192 cells).
const FULL_RECT: CellRect = { minCol: 0, minRow: 0, maxCol: 15, maxRow: 11 };

const D1: PlacedSymbol = { kind: 'mountain', x: 20, y: 20, scale: 1 };
const D2: PlacedSymbol = { kind: 'conifer', x: 40, y: 30, scale: 0.75 };
const D3: PlacedSymbol = { kind: 'deciduous', x: 50, y: 10, scale: 1.25 };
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

function asClient(c: FakeClient): GenerationClient {
  return c as unknown as GenerationClient;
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

describe('EditorStore map generation', () => {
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

  /** A result for the current project: its rasters with the given cells set to a different terrain, plus symbols. */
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

  function fillSymbols(count: number): void {
    for (let i = 0; i < count; i++) store.project.symbols.push({ kind: 'tower', x: 5, y: 5, scale: 1 });
  }

  describe('interface', () => {
    it('keeps a zero-argument constructor', () => {
      expect(EditorStore.length).toBe(0);
    });

    it('starts with generating false and an empty generation message', () => {
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
    });

    it('does not call Worker when the store is constructed', () => {
      const worker = vi.fn(function () {
        throw new Error('Worker must not be constructed');
      });
      vi.stubGlobal('Worker', worker);
      const fresh = new EditorStore();
      expect(fresh).toBeInstanceOf(EditorStore);
      expect(worker).not.toHaveBeenCalled();
    });

    it('never rejects, whatever the options are', async () => {
      for (const options of [undefined, null, 5, 'x', [], {}, { seed: -1 }, { seed: 1, style: 'volcano' }]) {
        const outcome: GenerationOutcome = await gen.generateMap(options);
        expect(outcome).toBe('invalid');
      }
      expect(client.generate).not.toHaveBeenCalled();
    });
  });

  describe('invalid options', () => {
    it('resolves invalid without calling the client for options without a seed', async () => {
      await expect(gen.generateMap({ style: 'islands' })).resolves.toBe('invalid');
      await flush();
      expect(client.generate).not.toHaveBeenCalled();
    });

    it('resolves invalid for the style volcano', async () => {
      await expect(gen.generateMap({ seed: 1, style: 'volcano' })).resolves.toBe('invalid');
      expect(client.generate).not.toHaveBeenCalled();
    });

    it('sets the generation message to Map not generated followed by the validator reason', async () => {
      const bad = { seed: 1, style: 'volcano' };
      const verdict = validateGenerationOptions(bad);
      if (verdict.ok) throw new Error('the spec options must be invalid');
      await gen.generateMap(bad);
      expect(gen.generationMessage()).toBe('Map not generated: ' + verdict.reason);
      expect(verdict.reason.length).toBeGreaterThan(0);
    });

    it('keeps generating false at every observable point', async () => {
      const p = gen.generateMap({ seed: 'x' });
      expect(gen.generating()).toBe(false);
      await p;
      expect(gen.generating()).toBe(false);
    });

    it('leaves terrain, biome, symbols, paths, labels and history unchanged and fires no stream', async () => {
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      seedSymbols(A);
      store.selectTool('draw-path');
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      store.finishPath();
      store.selectTool('add-label');
      store.placeLabel({ x: 30, y: 30 });
      store.selectTool('land');
      const terrain = store.project.terrain.slice();
      const biome = store.project.biome.slice();
      const symbols = JSON.stringify(store.project.symbols);
      const paths = JSON.stringify(store.project.paths);
      const labels = JSON.stringify(store.project.labels);
      const canUndo = store.canUndo();
      const canRedo = store.canRedo();
      const w = watch();

      await expect(gen.generateMap({ seed: 1.5 })).resolves.toBe('invalid');

      expect(bytesEqual(store.project.terrain, terrain)).toBe(true);
      expect(bytesEqual(store.project.biome, biome)).toBe(true);
      expect(JSON.stringify(store.project.symbols)).toBe(symbols);
      expect(JSON.stringify(store.project.paths)).toBe(paths);
      expect(JSON.stringify(store.project.labels)).toBe(labels);
      expect(store.canUndo()).toBe(canUndo);
      expect(store.canRedo()).toBe(canRedo);
      expect(w.regions).toEqual([]);
      expect([w.symbols, w.paths, w.labels]).toEqual([0, 0, 0]);
    });
  });

  describe('start and busy', () => {
    it('sets generating to true and clears the message before generateMap returns', async () => {
      await gen.generateMap({});
      expect(gen.generationMessage()).not.toBe('');
      const p = gen.generateMap(OPTS);
      expect(gen.generating()).toBe(true);
      expect(gen.generationMessage()).toBe('');
      await flush();
      client.calls[0].resolve(resultOf());
      await p;
    });

    it('calls the client exactly once with the validated options and the project size', async () => {
      const p = gen.generateMap({ seed: 7 });
      await flush();
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(client.calls[0].request).toEqual({
        options: { seed: 7, style: 'continents', landAmount: 0.4, decorate: true },
        width: 64,
        height: 48,
      });
      client.calls[0].resolve(resultOf());
      await p;
    });

    it('uses the default project size of 2048 x 2048 when no project was loaded', async () => {
      const fresh = new EditorStore();
      const freshGen = fresh as unknown as MapGeneration;
      const own = new FakeClient();
      freshGen.setGenerationClient(asClient(own));
      const p = freshGen.generateMap(OPTS);
      await flush();
      expect(own.calls[0].request.width).toBe(2048);
      expect(own.calls[0].request.height).toBe(2048);
      own.calls[0].reject(new Error('stop'));
      await p;
    });

    it('resolves busy for a second call with valid options and changes nothing', async () => {
      const first = gen.generateMap(OPTS);
      await flush();
      const w = watch();
      const terrain = store.project.terrain.slice();
      await expect(gen.generateMap({ seed: 2 })).resolves.toBe('busy');
      await flush();
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(gen.generating()).toBe(true);
      expect(gen.generationMessage()).toBe('');
      expect(bytesEqual(store.project.terrain, terrain)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect([w.regions.length, w.symbols, w.paths, w.labels]).toEqual([0, 0, 0, 0]);
      client.calls[0].resolve(resultOf([5]));
      await first;
    });

    it('resolves busy for a second call with invalid options without changing the message', async () => {
      const first = gen.generateMap(OPTS);
      await flush();
      await expect(gen.generateMap({ seed: 'bad' })).resolves.toBe('busy');
      expect(gen.generationMessage()).toBe('');
      expect(gen.generating()).toBe(true);
      expect(client.generate).toHaveBeenCalledTimes(1);
      client.calls[0].resolve(resultOf([5]));
      await first;
    });

    it('completes the first request normally after a busy second call', async () => {
      const first = gen.generateMap(OPTS);
      await flush();
      await gen.generateMap(OPTS);
      client.calls[0].resolve(resultOf([5, 6]));
      await expect(first).resolves.toBe('applied');
      expect(gen.generating()).toBe(false);
      expect(store.canUndo()).toBe(true);
    });

    it('accepts a new generation once the previous one has completed', async () => {
      const first = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([5]));
      await first;
      const second = gen.generateMap(OPTS);
      await flush();
      expect(client.generate).toHaveBeenCalledTimes(2);
      client.calls[1].resolve(resultOf([6]));
      await expect(second).resolves.toBe('applied');
    });
  });

  describe('apply', () => {
    it('writes terrain and biome into the existing project arrays in place', async () => {
      const terrainRef = store.project.terrain;
      const biomeRef = store.project.biome;
      const result = resultOf([10, 11, 12]);
      (result['terrain'] as Uint8Array)[20] = TerrainCode.Land;
      (result['biome'] as Uint8Array)[20] = 4;
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(result);
      await expect(p).resolves.toBe('applied');
      expect(store.project.terrain).toBe(terrainRef);
      expect(store.project.biome).toBe(biomeRef);
      expect(bytesEqual(store.project.terrain, result['terrain'] as Uint8Array)).toBe(true);
      expect(bytesEqual(store.project.biome, result['biome'] as Uint8Array)).toBe(true);
    });

    it('appends the decorations after the existing symbols, which keep their order and values', async () => {
      seedSymbols(A, B);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10], [D1, D2]));
      await expect(p).resolves.toBe('applied');
      expect(store.project.symbols).toEqual([A, B, D1, D2]);
    });

    it('appends fresh copies, so changing the clients result later changes nothing', async () => {
      const result = resultOf([10], [D1, D2]);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(result);
      await p;
      const decorations = result['symbols'] as PlacedSymbol[];
      expect(store.project.symbols[0]).not.toBe(decorations[0]);
      decorations[0].x = -77;
      decorations.push({ ...D3 });
      (result['terrain'] as Uint8Array)[10] = 99;
      expect(store.project.symbols).toEqual([D1, D2]);
      expect(store.project.terrain[10]).not.toBe(99);
    });

    it('leaves paths and labels untouched', async () => {
      store.selectTool('draw-path');
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      store.finishPath();
      store.selectTool('add-label');
      store.placeLabel({ x: 30, y: 30 });
      store.selectTool('land');
      const paths = JSON.stringify(store.project.paths);
      const labels = JSON.stringify(store.project.labels);
      const pathRef = store.project.paths[0];
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10], [D1]));
      await p;
      expect(JSON.stringify(store.project.paths)).toBe(paths);
      expect(JSON.stringify(store.project.labels)).toBe(labels);
      expect(store.project.paths[0]).toBe(pathRef);
    });

    it('pushes exactly one history entry and clears the redo stack', async () => {
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      store.undo();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10, 11], [D1, D2]));
      await p;
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
      store.undo();
      expect(store.canUndo()).toBe(false);
    });

    it('fires regionChanged once with the full-map rect', async () => {
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10, 11], [D1]));
      await p;
      expect(w.regions).toEqual([FULL_RECT]);
    });

    it('fires symbolsChanged once when at least one decoration was added', async () => {
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10], [D1, D2, D3]));
      await p;
      expect(w.symbols).toBe(1);
    });

    it('does not fire symbolsChanged when no decoration was added', async () => {
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10], []));
      await p;
      expect(w.symbols).toBe(0);
      expect(w.regions).toHaveLength(1);
    });

    it('does not fire pathsChanged or labelsChanged', async () => {
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10], [D1]));
      await p;
      expect(w.paths).toBe(0);
      expect(w.labels).toBe(0);
    });

    it('sets generating to false, keeps the message empty and resolves applied', async () => {
      const p = gen.generateMap(OPTS);
      await flush();
      expect(gen.generating()).toBe(true);
      client.calls[0].resolve(resultOf([10], [D1]));
      await expect(p).resolves.toBe('applied');
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
    });

    it('finishes an open path draft as its own path step before applying', async () => {
      store.selectTool('draw-path');
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      expect(store.draftPath()).not.toBeNull();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10]));
      await expect(p).resolves.toBe('applied');
      expect(store.draftPath()).toBeNull();
      expect(store.project.paths).toHaveLength(1);
      const generated = store.project.terrain.slice();
      store.undo();
      expect(store.project.paths).toHaveLength(1);
      expect(bytesEqual(store.project.terrain, generated)).toBe(false);
      store.undo();
      expect(store.project.paths).toHaveLength(0);
    });

    it('ends an open stroke as its own stroke step before applying', async () => {
      store.beginStroke({ x: 32, y: 24 });
      const afterStroke = store.project.terrain.slice();
      expect(afterStroke.some((v) => v === TerrainCode.Land)).toBe(true);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([104]));
      await expect(p).resolves.toBe('applied');
      store.extendStroke({ x: 2, y: 2 });
      expect(store.project.terrain[0]).toBe(TerrainCode.Sea);
      store.undo();
      expect(bytesEqual(store.project.terrain, afterStroke)).toBe(true);
      store.undo();
      expect(store.project.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
      expect(store.canUndo()).toBe(false);
    });

    it('ends a symbol drag and clears the symbol selection before applying', async () => {
      seedSymbols(A);
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 32, y: 24 });
      expect(store.selectedSymbolIndex()).toBe(0);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10]));
      await p;
      expect(store.selectedSymbolIndex()).toBe(-1);
      store.dragSymbol({ x: 50, y: 40 });
      expect(store.project.symbols[0]).toEqual(A);
    });

    it('ends a path drag and clears the path selection before applying', async () => {
      store.selectTool('draw-path');
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      store.finishPath();
      store.selectTool('select-path');
      store.selectPathAt({ x: 30, y: 10 });
      expect(store.selectedPathIndex()).toBe(0);
      const before = JSON.stringify(store.project.paths);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10]));
      await p;
      expect(store.selectedPathIndex()).toBe(-1);
      store.dragPath({ x: 30, y: 30 });
      expect(JSON.stringify(store.project.paths)).toBe(before);
    });

    it('ends a label drag and clears the label selection before applying', async () => {
      store.selectTool('add-label');
      store.placeLabel({ x: 32, y: 24 });
      store.selectTool('select-label');
      store.selectLabelAt({ x: 32, y: 24 });
      expect(store.selectedLabelIndex()).toBe(0);
      const before = JSON.stringify(store.project.labels);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10]));
      await p;
      expect(store.selectedLabelIndex()).toBe(-1);
      store.dragLabel({ x: 10, y: 10 });
      expect(JSON.stringify(store.project.labels)).toBe(before);
    });
  });

  describe('symbol limit', () => {
    it('appends only the first decorations that fit and sets the limit message', async () => {
      fillSymbols(MAX_SYMBOLS - 2);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10, 11], [D1, D2, D3]));
      await expect(p).resolves.toBe('applied');
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(store.project.symbols[MAX_SYMBOLS - 2]).toEqual(D1);
      expect(store.project.symbols[MAX_SYMBOLS - 1]).toEqual(D2);
      expect(gen.generationMessage()).toBe(LIMIT_MESSAGE);
    });

    it('still applies the rasters as one history step when decorations are cut', async () => {
      fillSymbols(MAX_SYMBOLS - 2);
      const p = gen.generateMap(OPTS);
      await flush();
      const result = resultOf([10, 11], [D1, D2, D3]);
      client.calls[0].resolve(result);
      await p;
      expect(bytesEqual(store.project.terrain, result['terrain'] as Uint8Array)).toBe(true);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS - 2);
      expect(store.project.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
    });

    it('adds no symbol and fires no symbolsChanged when the map already holds the maximum', async () => {
      fillSymbols(MAX_SYMBOLS);
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10, 11], [D1, D2]));
      await expect(p).resolves.toBe('applied');
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(w.symbols).toBe(0);
      expect(w.regions).toEqual([FULL_RECT]);
      expect(gen.generationMessage()).toBe(LIMIT_MESSAGE);
    });

    it('keeps the message empty when every decoration exactly fits', async () => {
      fillSymbols(MAX_SYMBOLS - 2);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([10], [D1, D2]));
      await p;
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(gen.generationMessage()).toBe('');
    });

    it('uses the room available when the result is applied, not when it was requested', async () => {
      fillSymbols(MAX_SYMBOLS - 2);
      const p = gen.generateMap(OPTS);
      await flush();
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 8, y: 8 });
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS - 1);
      client.calls[0].resolve(resultOf([10], [D1, D2]));
      await p;
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(store.project.symbols[MAX_SYMBOLS - 1]).toEqual(D1);
      expect(gen.generationMessage()).toBe(LIMIT_MESSAGE);
    });
  });

  describe('no-op result', () => {
    it('pushes no history entry and fires nothing for identical rasters and no decorations', async () => {
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf());
      await expect(p).resolves.toBe('applied');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(w.regions).toEqual([]);
      expect(w.symbols).toBe(0);
      expect(gen.generating()).toBe(false);
    });

    it('keeps canUndo and canRedo as they were', async () => {
      store.beginStroke({ x: 10, y: 10 });
      store.endStroke();
      store.beginStroke({ x: 50, y: 40 });
      store.endStroke();
      store.undo();
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(true);
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf());
      await expect(p).resolves.toBe('applied');
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(true);
    });

    it('pushes no history entry when identical rasters come with decorations but no room', async () => {
      fillSymbols(MAX_SYMBOLS);
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([], [D1]));
      await expect(p).resolves.toBe('applied');
      expect(store.canUndo()).toBe(false);
      expect(w.regions).toEqual([]);
      expect(w.symbols).toBe(0);
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
    });

    it('is not a no-op when identical rasters come with a decoration that fits', async () => {
      const w = watch();
      const p = gen.generateMap(OPTS);
      await flush();
      client.calls[0].resolve(resultOf([], [D1]));
      await expect(p).resolves.toBe('applied');
      expect(store.project.symbols).toEqual([D1]);
      expect(store.canUndo()).toBe(true);
      expect(w.symbols).toBe(1);
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });
  });
});
