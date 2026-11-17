import type { Subscription } from 'rxjs';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type CellRect } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import { ProjectHistory } from '../map/project-history';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import {
  EditorStore,
  type GenerateKeepChoice,
  type GenerationOutcome,
  type MapGeneration,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import type { ToolId } from './tools';

/**
 * S5d store contract, clear side: a dialog generation started with keepExisting === false removes
 * every symbol, path and label, appends the decorations, and is exactly one undo step with the
 * terrain and biome change. New members are reached only through GenerateKeepChoice. Rasters are
 * compared with byte loops, and no spec reads state through undo or redo while a draft or drag is open.
 */

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };
const FAILED_MESSAGE = 'Map not generated: the generator failed.';
const LIMIT_MESSAGE = 'Map generated without some decorations: the map already has 10000 symbols.';
// 64 x 48 map units give a 16 x 12 cell grid (192 cells).
const FULL_RECT: CellRect = { minCol: 0, minRow: 0, maxCol: 15, maxRow: 11 };

const D1: PlacedSymbol = { kind: 'mountain', x: 20, y: 20, scale: 1 };
const D2: PlacedSymbol = { kind: 'conifer', x: 40, y: 30, scale: 0.75 };
const CASTLE: PlacedSymbol = { kind: 'castle', x: 32, y: 24, scale: 1 };
const TOWER: PlacedSymbol = { kind: 'tower', x: 12, y: 36, scale: 1.25 };
const ROAD: PlacedPath = {
  kind: 'road',
  width: 4,
  points: [
    { x: 10, y: 24 },
    { x: 50, y: 24 },
  ],
};
const RIVER: PlacedPath = {
  kind: 'river',
  width: 6,
  points: [
    { x: 8, y: 6 },
    { x: 24, y: 14 },
    { x: 40, y: 8 },
  ],
};
const LABEL: PlacedLabel = {
  text: 'Anchor',
  x: 32,
  y: 24,
  size: 32,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
};
const LABEL2: PlacedLabel = { ...LABEL, text: 'Bay', x: 12, y: 40, italic: true, color: 'sepia' };

const tid = (id: string): ToolId => id as unknown as ToolId;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

interface Call {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

class FakeClient {
  readonly calls: Call[] = [];
  readonly generate = vi.fn((request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve, reject) => {
      this.calls.push({ request, resolve, reject });
    });
  });
  readonly dispose = vi.fn();
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface Snapshot {
  terrain: Uint8Array;
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths: PlacedPath[];
  labels: PlacedLabel[];
}

interface Counts {
  regions: CellRect[];
  symbols: number;
  paths: number;
  labels: number;
}

describe('EditorStore keep-off dialog generation', () => {
  let store: EditorStore;
  let keep: GenerateKeepChoice;
  let gen: MapGeneration;
  let client: FakeClient;
  let nextCell = 0;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    keep = store as unknown as GenerateKeepChoice;
    gen = store as unknown as MapGeneration;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
    nextCell = 0;
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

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

  const lastCall = (): Call => client.calls[client.calls.length - 1];

  /** A keep-off dialog request resolved with the given result. */
  function cleared(result: Record<string, unknown>): Promise<GenerationOutcome> {
    const pending = keep.generateMapFromDialog(OPTS, false);
    lastCall().resolve(result);
    return pending;
  }

  /** A keep-off request that changes one new cell and carries the given decorations. */
  function clearedApplied(symbols: PlacedSymbol[] = []): Promise<GenerationOutcome> {
    return cleared(resultOf([nextCell++], symbols));
  }

  function addSymbols(): void {
    store.project.symbols.push({ ...CASTLE }, { ...TOWER });
  }

  function addPaths(): void {
    store.project.paths.push(clone(ROAD), clone(RIVER));
  }

  function addLabels(): void {
    store.project.labels.push({ ...LABEL }, { ...LABEL2 });
  }

  function addAllItems(): void {
    addSymbols();
    addPaths();
    addLabels();
  }

  /** Some painted terrain, so undo has something visible to restore. */
  function paintDirectly(): void {
    store.project.terrain[10] = TerrainCode.Land;
    store.project.biome[10] = BiomeCode.Grass;
    store.project.terrain[40] = TerrainCode.Water;
  }

  function snapshot(): Snapshot {
    const p = store.project;
    return {
      terrain: p.terrain.slice(),
      biome: p.biome.slice(),
      symbols: clone(p.symbols),
      paths: clone(p.paths),
      labels: clone(p.labels),
    };
  }

  function expectMatches(snap: Snapshot): void {
    const p = store.project;
    expect(bytesEqual(p.terrain, snap.terrain)).toBe(true);
    expect(bytesEqual(p.biome, snap.biome)).toBe(true);
    expect(p.symbols).toEqual(snap.symbols);
    expect(p.paths).toEqual(snap.paths);
    expect(p.labels).toEqual(snap.labels);
  }

  function watch(): Counts {
    const counts: Counts = { regions: [], symbols: 0, paths: 0, labels: 0 };
    subscriptions.push(
      store.regionChanged.subscribe((r) => counts.regions.push(r)),
      store.symbolsChanged.subscribe(() => counts.symbols++),
      store.pathsChanged.subscribe(() => counts.paths++),
      store.labelsChanged.subscribe(() => counts.labels++),
    );
    return counts;
  }

  describe('removal', () => {
    it('removes every symbol, path and label and keeps the decorations in result order', async () => {
      addAllItems();
      const result = resultOf([0, 5], [D1, D2]);
      expect(await cleared(result)).toBe('applied');
      expect(store.project.symbols).toEqual([D1, D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
      expect(bytesEqual(store.project.terrain, result['terrain'] as Uint8Array)).toBe(true);
      expect(bytesEqual(store.project.biome, result['biome'] as Uint8Array)).toBe(true);
    });

    it('leaves no symbols when the result carries no decorations', async () => {
      addAllItems();
      expect(await clearedApplied([])).toBe('applied');
      expect(store.project.symbols).toEqual([]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
    });

    it('works on a map that has only symbols', async () => {
      addSymbols();
      await clearedApplied([D1]);
      expect(store.project.symbols).toEqual([D1]);
    });

    it('sets both markers and keeps the message empty', async () => {
      addAllItems();
      await clearedApplied([D1]);
      expect(gen.generationMessage()).toBe('');
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
    });
  });

  describe('one undo step', () => {
    it('restores terrain, biomes, symbols, paths and labels exactly with a single undo', async () => {
      paintDirectly();
      addAllItems();
      const before = snapshot();
      expect(store.canUndo()).toBe(false);
      await clearedApplied([D1, D2]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expectMatches(before);
      expect(store.canUndo()).toBe(false);
    });

    it('adds no extra history steps for the removal', async () => {
      addAllItems();
      await clearedApplied([D1]);
      store.undo();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('restores the removed values in their original order', async () => {
      addAllItems();
      await clearedApplied([D1]);
      store.undo();
      expect(store.project.symbols.map((s) => s.kind)).toEqual(['castle', 'tower']);
      expect(store.project.paths.map((p) => p.kind)).toEqual(['road', 'river']);
      expect(store.project.labels.map((l) => l.text)).toEqual(['Anchor', 'Bay']);
    });

    it('re-applies the generation and the removal on redo', async () => {
      paintDirectly();
      addAllItems();
      const result = resultOf([0], [D1, D2]);
      await cleared(result);
      const after = snapshot();
      store.undo();
      store.redo();
      expectMatches(after);
      expect(store.project.symbols).toEqual([D1, D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
    });

    it('gives the same map states on repeated undo and redo of a keep-off generation, each compared with its own snapshot', async () => {
      paintDirectly();
      addAllItems();
      const before = snapshot();
      await clearedApplied([D1, D2]);
      const after = snapshot();
      for (let round = 0; round < 3; round++) {
        store.undo();
        expectMatches(before);
        store.redo();
        expectMatches(after);
      }
    });
  });

  describe('deep copies', () => {
    it('restores equal values that are not the removed object references', async () => {
      const castle = { ...CASTLE };
      const road = clone(ROAD);
      const label = { ...LABEL };
      store.project.symbols.push(castle);
      store.project.paths.push(road);
      store.project.labels.push(label);
      await clearedApplied([D1]);
      store.undo();
      expect(store.project.symbols[0]).toEqual(CASTLE);
      expect(store.project.symbols[0]).not.toBe(castle);
      expect(store.project.paths[0]).toEqual(ROAD);
      expect(store.project.paths[0]).not.toBe(road);
      expect(store.project.paths[0].points).not.toBe(road.points);
      expect(store.project.labels[0]).toEqual(LABEL);
      expect(store.project.labels[0]).not.toBe(label);
    });

    it('is not affected by mutating a removed object held by the caller after the generation', async () => {
      const castle = { ...CASTLE };
      const road = clone(ROAD);
      const label = { ...LABEL };
      store.project.symbols.push(castle);
      store.project.paths.push(road);
      store.project.labels.push(label);
      await clearedApplied([D1]);
      castle.x = 999;
      road.points[0].x = 5;
      road.points.push({ x: 1, y: 1 });
      label.text = 'changed';
      store.undo();
      expect(store.project.symbols).toEqual([CASTLE]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('is not affected by mutating restored items before redo and a second undo', async () => {
      addAllItems();
      const before = snapshot();
      await clearedApplied([D1]);
      store.undo();
      store.project.paths[0].points[0].x = 999;
      store.project.labels[0].text = 'mutated';
      store.project.symbols[0].x = 777;
      store.redo();
      store.undo();
      expectMatches(before);
    });
  });

  describe('symbol limit room', () => {
    it('accepts all 3000 decorations when MAX_SYMBOLS symbols were present, with an empty message', async () => {
      for (let i = 0; i < MAX_SYMBOLS; i++) store.project.symbols.push({ kind: 'tower', x: 5, y: 5, scale: 1 });
      const decorations: PlacedSymbol[] = [];
      for (let i = 0; i < 3000; i++) {
        decorations.push({ kind: 'conifer', x: 1 + (i % 60), y: 1 + (Math.floor(i / 60) % 40), scale: 1 });
      }
      expect(await clearedApplied(decorations)).toBe('applied');
      expect(gen.generationMessage()).toBe('');
      expect(gen.generationMessage()).not.toBe(LIMIT_MESSAGE);
      expect(store.project.symbols).toHaveLength(3000);
      expect(store.project.symbols[0]).toEqual(decorations[0]);
      expect(store.project.symbols[2999]).toEqual(decorations[2999]);
      store.undo();
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(store.project.symbols[0]).toEqual({ kind: 'tower', x: 5, y: 5, scale: 1 });
    }, 60000);
  });

  describe('no-op rule', () => {
    it('removes a lone symbol as one undo step when the result changes nothing and has no decorations', async () => {
      store.project.symbols.push({ ...CASTLE });
      expect(await cleared(resultOf([]))).toBe('applied');
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.symbols).toEqual([CASTLE]);
      expect(store.canUndo()).toBe(false);
    });

    it('removes a lone path as one undo step when the result changes nothing and has no decorations', async () => {
      store.project.paths.push(clone(ROAD));
      expect(await cleared(resultOf([]))).toBe('applied');
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.canUndo()).toBe(false);
    });

    it('removes a lone label as one undo step when the result changes nothing and has no decorations', async () => {
      store.project.labels.push({ ...LABEL });
      expect(await cleared(resultOf([]))).toBe('applied');
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.labels).toEqual([LABEL]);
      expect(store.canUndo()).toBe(false);
    });

    it('is a plain no-op with no items and an identical result without decorations', async () => {
      expect(await cleared(resultOf([]))).toBe('applied');
      expect(store.canUndo()).toBe(false);
      expect(gen.generationMessage()).toBe('');
      expect(store.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });
  });

  describe('canvas streams on apply', () => {
    it('fires each stream once when symbols, paths, labels and decorations are involved', async () => {
      addAllItems();
      const w = watch();
      await cleared(resultOf([0], [D1, D2]));
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols).toBe(1);
      expect(w.paths).toBe(1);
      expect(w.labels).toBe(1);
    });

    it('fires only pathsChanged with only paths present and no decorations', async () => {
      addPaths();
      const w = watch();
      await cleared(resultOf([0]));
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.paths).toBe(1);
      expect(w.symbols).toBe(0);
      expect(w.labels).toBe(0);
    });

    it('fires only labelsChanged with only labels present and no decorations', async () => {
      addLabels();
      const w = watch();
      await cleared(resultOf([0]));
      expect(w.labels).toBe(1);
      expect(w.symbols).toBe(0);
      expect(w.paths).toBe(0);
    });

    it('fires only symbolsChanged with only symbols present and no decorations', async () => {
      addSymbols();
      const w = watch();
      await cleared(resultOf([0]));
      expect(w.symbols).toBe(1);
      expect(w.paths).toBe(0);
      expect(w.labels).toBe(0);
    });

    it('fires symbolsChanged once for decorations alone on a map without items', async () => {
      const w = watch();
      await cleared(resultOf([0], [D1]));
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols).toBe(1);
      expect(w.paths).toBe(0);
      expect(w.labels).toBe(0);
    });

    it('fires only regionChanged on a map without items and without decorations', async () => {
      const w = watch();
      await cleared(resultOf([0]));
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols).toBe(0);
      expect(w.paths).toBe(0);
      expect(w.labels).toBe(0);
    });
  });

  describe('canvas streams on undo and redo', () => {
    it('fires each stream once on undo and once on redo when all slots changed', async () => {
      addAllItems();
      await cleared(resultOf([0], [D1]));
      const w = watch();
      store.undo();
      expect(w.regions).toEqual([FULL_RECT]);
      expect([w.symbols, w.paths, w.labels]).toEqual([1, 1, 1]);
      store.redo();
      expect(w.regions).toEqual([FULL_RECT, FULL_RECT]);
      expect([w.symbols, w.paths, w.labels]).toEqual([2, 2, 2]);
    });

    it('fires only pathsChanged besides the region when only paths were removed', async () => {
      addPaths();
      await cleared(resultOf([0]));
      const w = watch();
      store.undo();
      expect([w.symbols, w.paths, w.labels]).toEqual([0, 1, 0]);
      store.redo();
      expect([w.symbols, w.paths, w.labels]).toEqual([0, 2, 0]);
      expect(w.regions).toEqual([FULL_RECT, FULL_RECT]);
    });

    it('fires only labelsChanged besides the region when only labels were removed', async () => {
      addLabels();
      await cleared(resultOf([0]));
      const w = watch();
      store.undo();
      store.redo();
      expect([w.symbols, w.paths, w.labels]).toEqual([0, 0, 2]);
    });

    it('fires symbolsChanged on undo and redo when only decorations were added to a map without items', async () => {
      await cleared(resultOf([0], [D1]));
      const w = watch();
      store.undo();
      store.redo();
      expect([w.symbols, w.paths, w.labels]).toEqual([2, 0, 0]);
    });
  });

  describe('interaction cleanup', () => {
    it('clears a selected symbol and removes the items', async () => {
      addAllItems();
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt({ x: 32, y: 24 });
      expect(store.selectedSymbolIndex()).toBeGreaterThanOrEqual(0);
      await clearedApplied([D1]);
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.selectedPathIndex()).toBe(-1);
      expect(store.selectedLabelIndex()).toBe(-1);
      expect(store.project.symbols).toEqual([D1]);
    });

    it('clears a selected path and removes the items', async () => {
      addAllItems();
      store.selectTool(tid('select-path'));
      store.selectPathAt({ x: 30, y: 24 });
      expect(store.selectedPathIndex()).toBeGreaterThanOrEqual(0);
      await clearedApplied([D1]);
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.selectedPathIndex()).toBe(-1);
      expect(store.selectedLabelIndex()).toBe(-1);
      expect(store.project.paths).toEqual([]);
    });

    it('clears a selected label and removes the items', async () => {
      addAllItems();
      store.selectTool(tid('select-label'));
      store.selectLabelAt({ x: 32, y: 24 });
      expect(store.selectedLabelIndex()).toBeGreaterThanOrEqual(0);
      await clearedApplied([D1]);
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(store.selectedPathIndex()).toBe(-1);
      expect(store.selectedLabelIndex()).toBe(-1);
      expect(store.project.labels).toEqual([]);
    });

    it('finishes an open 2-point path draft first and then removes it with the other items', async () => {
      store.project.paths.push(clone(ROAD));
      store.selectTool(tid('draw-path'));
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 50, y: 10 });
      expect(store.draftPath()).not.toBeNull();
      await clearedApplied([D1]);
      expect(store.draftPath()).toBeNull();
      expect(store.project.paths).toEqual([]);
      store.undo();
      expect(store.project.paths).toHaveLength(2);
      expect(store.project.paths[0]).toEqual(ROAD);
      expect(store.project.paths[1].points.map((p) => p.x)).toEqual([10, 50]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('state at apply time', () => {
    it('removes symbols and labels added while the request was pending, and undo restores them', async () => {
      addSymbols();
      addLabels();
      const pending = keep.generateMapFromDialog(OPTS, false);
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 20 });
      store.selectTool(tid('add-label'));
      store.placeLabel({ x: 20, y: 10 });
      expect(store.project.symbols).toHaveLength(3);
      expect(store.project.labels).toHaveLength(3);
      lastCall().resolve(resultOf([0], [D1]));
      expect(await pending).toBe('applied');
      expect(store.project.symbols).toEqual([D1]);
      expect(store.project.labels).toEqual([]);
      store.undo();
      expect(store.project.symbols).toHaveLength(3);
      expect(store.project.symbols[2].x).toBe(30);
      expect(store.project.labels).toHaveLength(3);
      expect(store.project.labels[2].text).toBe('New label');
      store.undo();
      expect(store.project.labels).toHaveLength(2);
      store.undo();
      expect(store.project.symbols).toEqual([CASTLE, TOWER]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('rollback', () => {
    it('reports a failure and restores terrain, biomes and every item when the history push throws once', async () => {
      paintDirectly();
      addAllItems();
      const before = snapshot();
      const spy = vi.spyOn(ProjectHistory.prototype, 'push').mockImplementationOnce(() => {
        throw new Error('forced push failure');
      });
      const pending = keep.generateMapFromDialog(OPTS, false);
      lastCall().resolve(resultOf([0, 5], [D1, D2]));
      expect(await pending).toBe('failed');
      spy.mockRestore();
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expect(gen.generating()).toBe(false);
      expectMatches(before);
      expect(store.canUndo()).toBe(false);
      expect(store.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('can generate with removal again after the forced failure was restored', async () => {
      addAllItems();
      const spy = vi.spyOn(ProjectHistory.prototype, 'push').mockImplementationOnce(() => {
        throw new Error('forced push failure');
      });
      const first = keep.generateMapFromDialog(OPTS, false);
      lastCall().resolve(resultOf([0], [D1]));
      expect(await first).toBe('failed');
      spy.mockRestore();
      expect(await clearedApplied([D2])).toBe('applied');
      expect(store.project.symbols).toEqual([D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
      expect(gen.generationMessage()).toBe('');
    });
  });

  describe('repeated tries', () => {
    it('leaves only the newest decorations and one undo restores the previous attempt exactly', async () => {
      addAllItems();
      const original = snapshot();
      await clearedApplied([D1]);
      const first = snapshot();
      await clearedApplied([D2]);
      expect(store.project.symbols).toEqual([D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
      store.undo();
      expectMatches(first);
      expect(store.project.symbols).toEqual([D1]);
      store.undo();
      expectMatches(original);
      expect(store.canUndo()).toBe(false);
    });

    it('does not pile up decorations over three tries', async () => {
      await clearedApplied([D1, D2]);
      await clearedApplied([D2]);
      await clearedApplied([D1]);
      expect(store.project.symbols).toEqual([D1]);
    });
  });
});
