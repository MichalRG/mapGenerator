import { createMapProject } from '../map/map-project';
import type { MapLayer } from '../map/layers';
import type { PlacedLabel } from '../map/labels';
import type { PlacedPath } from '../map/paths';
import type { PlacedSymbol } from '../map/symbols';
import {
  EditorStore,
  type GenerateDialogState,
  type GenerateKeepChoice,
  type LayerLocking,
  type MapGeneration,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';

/**
 * Generate and layer locks (P1 LAYERS L2, AC16 to AC18). A request is blocked while a layer that it
 * would change is locked: Land and Water always; Symbols when the request adds decorations or clears
 * items; Paths and Labels only when it clears items (a dialog request with keepExisting exactly false).
 * A blocked request sends nothing to the client, changes nothing and resolves 'locked' with the message
 * of AC18. A lock set while a request is pending discards its result when it arrives. The outcome is
 * compared through `as unknown as string`, because 'locked' is not yet part of GenerationOutcome at base.
 */

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };
const OPTS_PLAIN = { ...OPTS, decorate: false };

const SYMBOL: PlacedSymbol = { kind: 'castle', x: 32, y: 24, scale: 1 };
const PATH: PlacedPath = {
  kind: 'road',
  width: 4,
  points: [
    { x: 10, y: 24 },
    { x: 50, y: 24 },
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

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** A request shape for the table: the entry point, the decorate option and the keep argument. */
interface RequestShape {
  entry: 'generateMap' | 'dialog';
  decorate: boolean;
  keep?: boolean;
}

describe('EditorStore Generate with locked layers', () => {
  let store: EditorStore;
  let locks: LayerLocking;
  let gen: MapGeneration;
  let dlg: GenerateDialogState;
  let keepChoice: GenerateKeepChoice;
  let client: FakeClient;

  /** A fresh store on a 64 x 48 map with a fake client, so one test can start over for each table row. */
  function setup(): void {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    locks = store as unknown as LayerLocking;
    gen = store as unknown as MapGeneration;
    dlg = store as unknown as GenerateDialogState;
    keepChoice = store as unknown as GenerateKeepChoice;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
  }

  beforeEach(() => setup());

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function lock(...ids: MapLayer[]): void {
    for (const id of ids) {
      expect(locks.setLayerLocked(id, true), `lock ${id}`).toBe(true);
      expect(locks.isLayerLocked(id), `${id} is locked`).toBe(true);
    }
  }

  function resultOf(flip: number[] = [0], symbols: PlacedSymbol[] = []): Record<string, unknown> {
    const p = store.project;
    const terrain = p.terrain.slice();
    const biome = p.biome.slice();
    for (const i of flip) {
      terrain[i] = (terrain[i] + 1) % 3;
      biome[i] = 0;
    }
    return { columns: p.columns, rows: p.rows, terrain, biome, symbols: symbols.map((s) => ({ ...s })) };
  }

  function run(shape: RequestShape): Promise<string> {
    const options = { ...OPTS, decorate: shape.decorate };
    const promise =
      shape.entry === 'generateMap'
        ? gen.generateMap(options)
        : keepChoice.generateMapFromDialog(options, shape.keep);
    return promise as unknown as Promise<string>;
  }

  function addItems(): void {
    store.project.symbols.push({ ...SYMBOL });
    store.project.paths.push(JSON.parse(JSON.stringify(PATH)) as PlacedPath);
    store.project.labels.push({ ...LABEL });
  }

  /** Runs a request that must be blocked, and checks everything that AC16 says stays unchanged. */
  async function expectBlocked(shape: RequestShape, message: string, label: string): Promise<void> {
    const terrain = store.project.terrain.slice();
    const biome = store.project.biome.slice();
    const items = JSON.stringify([store.project.symbols, store.project.paths, store.project.labels]);
    const canUndo = store.canUndo();
    const onTop = dlg.dialogGenerationOnTop();
    const clearedOnTop = keepChoice.dialogGenerationClearedOnTop();
    const calls = client.calls.length;
    const outcome = await run(shape);
    expect(outcome, `${label}: outcome`).toBe('locked');
    expect(client.calls.length, `${label}: no client request`).toBe(calls);
    expect(client.generate).toHaveBeenCalledTimes(calls);
    expect(gen.generating(), `${label}: generating`).toBe(false);
    expect(gen.generationMessage(), `${label}: message`).toBe(message);
    expect(bytesEqual(store.project.terrain, terrain), `${label}: terrain`).toBe(true);
    expect(bytesEqual(store.project.biome, biome), `${label}: biome`).toBe(true);
    expect(JSON.stringify([store.project.symbols, store.project.paths, store.project.labels]), `${label}: items`).toBe(items);
    expect(store.canUndo(), `${label}: history`).toBe(canUndo);
    expect(dlg.dialogGenerationOnTop(), `${label}: on-top marker`).toBe(onTop);
    expect(keepChoice.dialogGenerationClearedOnTop(), `${label}: cleared marker`).toBe(clearedOnTop);
  }

  /** Runs a request that must go through: the client gets it, and its result is applied. */
  async function expectRuns(shape: RequestShape, label: string): Promise<void> {
    const before = client.calls.length;
    const promise = run(shape);
    await tick();
    expect(client.calls.length, `${label}: the client got the request`).toBe(before + 1);
    expect(gen.generating(), `${label}: generating`).toBe(true);
    client.calls[before].resolve(resultOf([before % 5]));
    expect(await promise, `${label}: outcome`).toBe('applied');
  }

  describe('the blocking table', () => {
    interface Row {
      locked: MapLayer[];
      shape: RequestShape;
      /** The exact message of the blocked request, or null when the request must run. */
      message: string | null;
    }

    const LAND = 'Map not generated: the Land layer is locked.';
    const WATER = 'Map not generated: the Water layer is locked.';
    const SYMBOLS = 'Map not generated: the Symbols layer is locked.';
    const PATHS = 'Map not generated: the Paths layer is locked.';
    const LABELS = 'Map not generated: the Labels layer is locked.';
    const rows: Row[] = [
      { locked: ['land'], shape: { entry: 'generateMap', decorate: false }, message: LAND },
      { locked: ['land'], shape: { entry: 'generateMap', decorate: true }, message: LAND },
      { locked: ['land'], shape: { entry: 'dialog', decorate: false, keep: true }, message: LAND },
      { locked: ['water'], shape: { entry: 'generateMap', decorate: false }, message: WATER },
      { locked: ['water'], shape: { entry: 'dialog', decorate: true, keep: false }, message: WATER },
      { locked: ['symbols'], shape: { entry: 'generateMap', decorate: true }, message: SYMBOLS },
      { locked: ['symbols'], shape: { entry: 'dialog', decorate: true }, message: SYMBOLS },
      { locked: ['symbols'], shape: { entry: 'dialog', decorate: true, keep: true }, message: SYMBOLS },
      { locked: ['symbols'], shape: { entry: 'dialog', decorate: false, keep: false }, message: SYMBOLS },
      { locked: ['symbols'], shape: { entry: 'generateMap', decorate: false }, message: null },
      { locked: ['symbols'], shape: { entry: 'dialog', decorate: false, keep: true }, message: null },
      { locked: ['symbols'], shape: { entry: 'dialog', decorate: false }, message: null },
      { locked: ['paths'], shape: { entry: 'dialog', decorate: true, keep: false }, message: PATHS },
      { locked: ['paths'], shape: { entry: 'dialog', decorate: true, keep: true }, message: null },
      { locked: ['paths'], shape: { entry: 'dialog', decorate: true }, message: null },
      { locked: ['paths'], shape: { entry: 'generateMap', decorate: true }, message: null },
      { locked: ['labels'], shape: { entry: 'dialog', decorate: false, keep: false }, message: LABELS },
      { locked: ['labels'], shape: { entry: 'dialog', decorate: false, keep: true }, message: null },
      { locked: ['labels'], shape: { entry: 'generateMap', decorate: false }, message: null },
    ];

    const describeRow = (row: Row): string =>
      `${row.locked.join('+')} locked, ${row.shape.entry}, decorate ${String(row.shape.decorate)}, keep ${String(row.shape.keep)}`;

    it('blocks exactly the requests that would change a locked layer, on an empty map', async () => {
      for (const row of rows) {
        setup();
        lock(...row.locked);
        if (row.message === null) await expectRuns(row.shape, describeRow(row));
        else await expectBlocked(row.shape, row.message, describeRow(row));
      }
    });

    it('blocks a clearing request whether or not items exist, and still runs a keeping one', async () => {
      addItems();
      lock('paths');
      await expectBlocked({ entry: 'dialog', decorate: false, keep: false }, PATHS, 'items present');
      await expectRuns({ entry: 'dialog', decorate: false, keep: true }, 'keep on with items');
      expect(store.project.paths.length).toBe(1);
    });
  });

  describe('the message', () => {
    it('names one blocking layer in the singular', async () => {
      lock('land');
      await expectBlocked({ entry: 'generateMap', decorate: false }, 'Map not generated: the Land layer is locked.', 'one');
    });

    it('joins two blocking layers with and, in the order of the Layers list', async () => {
      lock('water', 'symbols');
      await expectBlocked({ entry: 'generateMap', decorate: true }, 'Map not generated: the Symbols and Water layers are locked.', 'two');
    });

    it('joins three with a comma and and', async () => {
      lock('labels', 'symbols', 'paths');
      await expectBlocked(
        { entry: 'dialog', decorate: false, keep: false },
        'Map not generated: the Labels, Symbols and Paths layers are locked.',
        'three',
      );
    });

    it('joins four the same way', async () => {
      lock('land', 'labels', 'paths', 'symbols');
      await expectBlocked(
        { entry: 'dialog', decorate: true, keep: false },
        'Map not generated: the Labels, Symbols, Paths and Land layers are locked.',
        'four',
      );
    });

    it('does not name a locked layer that does not block the request', async () => {
      lock('paths', 'labels', 'land');
      await expectBlocked({ entry: 'dialog', decorate: false, keep: true }, 'Map not generated: the Land layer is locked.', 'keep on');
    });
  });

  describe('order of the checks and what stays unchanged', () => {
    it('answers busy before locked while a request is pending, and then discards that result', async () => {
      const first = gen.generateMap(OPTS_PLAIN) as unknown as Promise<string>;
      await tick();
      lock('land');
      expect(await (gen.generateMap(OPTS_PLAIN) as unknown as Promise<string>), 'second request').toBe('busy');
      expect(client.calls.length).toBe(1);
      client.calls[0].resolve(resultOf());
      expect(await first).toBe('locked');
    });

    it('answers invalid before locked, with the options reason and not the lock message', async () => {
      lock('land');
      const outcome = (await gen.generateMap({ seed: 'x', style: 'nowhere' })) as unknown as string;
      expect(outcome).toBe('invalid');
      expect(gen.generationMessage()).toMatch(/^Map not generated: /);
      expect(gen.generationMessage()).not.toContain('locked');
      expect(client.calls.length).toBe(0);
    });

    it('leaves the dialog markers of an earlier dialog generation as they were', async () => {
      const done = keepChoice.generateMapFromDialog(OPTS, false);
      await tick();
      client.calls[0].resolve(resultOf());
      expect(await done).toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keepChoice.dialogGenerationClearedOnTop()).toBe(true);
      lock('water');
      // A lock toggle changes no marker, and a blocked request changes none either.
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keepChoice.dialogGenerationClearedOnTop()).toBe(true);
      await expectBlocked({ entry: 'dialog', decorate: true, keep: false }, 'Map not generated: the Water layer is locked.', 'markers');
      expect(locks.setLayerLocked('water', false)).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('runs again after the unlock', async () => {
      lock('land');
      await expectBlocked({ entry: 'generateMap', decorate: false }, 'Map not generated: the Land layer is locked.', 'locked');
      expect(locks.setLayerLocked('land', false)).toBe(true);
      await expectRuns({ entry: 'generateMap', decorate: false }, 'unlocked');
      expect(gen.generationMessage()).toBe('');
      expect(store.canUndo()).toBe(true);
    });
  });

  describe('a lock set while the request is pending', () => {
    /** Starts a request and waits until the client holds it. The promise is wrapped so that await does not flatten it. */
    async function pendingRequest(shape: RequestShape): Promise<{ promise: Promise<string> }> {
      const promise = run(shape);
      await tick();
      expect(client.calls.length).toBe(1);
      expect(gen.generating()).toBe(true);
      return { promise };
    }

    async function expectDiscarded(promise: Promise<string>, message: string): Promise<void> {
      const terrain = store.project.terrain.slice();
      const symbols = JSON.stringify(store.project.symbols);
      client.calls[0].resolve(resultOf([0, 1, 2], [{ kind: 'mountain', x: 10, y: 10, scale: 1 }]));
      expect(await promise).toBe('locked');
      expect(bytesEqual(store.project.terrain, terrain)).toBe(true);
      expect(JSON.stringify(store.project.symbols)).toBe(symbols);
      expect(store.canUndo()).toBe(false);
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe(message);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    }

    it('discards the result when Land is locked meanwhile', async () => {
      const { promise } = await pendingRequest({ entry: 'generateMap', decorate: false });
      lock('land');
      await expectDiscarded(promise, 'Map not generated: the Land layer is locked.');
    });

    it('discards the result when Symbols is locked and the request carries decorations', async () => {
      const { promise } = await pendingRequest({ entry: 'generateMap', decorate: true });
      lock('symbols');
      await expectDiscarded(promise, 'Map not generated: the Symbols layer is locked.');
    });

    it('discards a clearing request when Paths and Labels are locked meanwhile', async () => {
      const { promise } = await pendingRequest({ entry: 'dialog', decorate: false, keep: false });
      lock('paths', 'labels');
      await expectDiscarded(promise, 'Map not generated: the Labels and Paths layers are locked.');
    });

    it('applies the result when the lock does not concern the request', async () => {
      const { promise } = await pendingRequest({ entry: 'dialog', decorate: false, keep: true });
      lock('symbols', 'paths', 'labels');
      client.calls[0].resolve(resultOf());
      expect(await promise).toBe('applied');
      expect(store.canUndo()).toBe(true);
      expect(gen.generationMessage()).toBe('');
    });

    it('applies the result when the lock was released again before it arrived', async () => {
      const { promise } = await pendingRequest({ entry: 'generateMap', decorate: false });
      lock('land');
      expect(locks.setLayerLocked('land', false)).toBe(true);
      client.calls[0].resolve(resultOf());
      expect(await promise).toBe('applied');
    });
  });
});
