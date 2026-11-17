import type { Subscription } from 'rxjs';
import { createMapProject } from '../map/map-project';
import type { PlacedLabel } from '../map/labels';
import type { PlacedPath } from '../map/paths';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import {
  EditorStore,
  type GenerateDialogState,
  type GenerateKeepChoice,
  type GenerationOutcome,
  type LabelEditing,
  type MapGeneration,
  type PathEditing,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import type { ToolId } from './tools';

/**
 * S5d store contract, keep side: the remembered keep choice (GenerateKeepChoice), the store default of
 * generateMapFromDialog (an argument that is not exactly false keeps everything), generateMap, the
 * non-applied outcomes and the dialogGenerationClearedOnTop marker. New members are reached only
 * through GenerateKeepChoice. Nothing here inspects state through undo or redo while a draft or drag
 * is open.
 */

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };
const LIMIT_MESSAGE = 'Map generated without some decorations: the map already has 10000 symbols.';
const FAILED_MESSAGE = 'Map not generated: the generator failed.';

const D1: PlacedSymbol = { kind: 'mountain', x: 20, y: 20, scale: 1 };
const D2: PlacedSymbol = { kind: 'conifer', x: 40, y: 30, scale: 0.75 };
const CASTLE: PlacedSymbol = { kind: 'castle', x: 32, y: 24, scale: 1 };
const ROAD: PlacedPath = {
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

const tid = (id: string): ToolId => id as unknown as ToolId;

/** The dialog call with an argument typed loosely, to pass values the interface rejects. */
interface LooseDialogCall {
  generateMapFromDialog(options: unknown, keepExisting?: unknown): Promise<GenerationOutcome>;
}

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

describe('EditorStore keep choice and dialog generation default', () => {
  let store: EditorStore;
  let keep: GenerateKeepChoice;
  let loose: LooseDialogCall;
  let dlg: GenerateDialogState;
  let gen: MapGeneration;
  let paths: PathEditing;
  let labels: LabelEditing;
  let client: FakeClient;
  let nextCell = 0;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    keep = store as unknown as GenerateKeepChoice;
    loose = store as unknown as LooseDialogCall;
    dlg = store as unknown as GenerateDialogState;
    gen = store as unknown as MapGeneration;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
    nextCell = 0;
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  /** A result for the current project with the given cells changed, plus optional decorations. */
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

  /** A dialog request with the given keep argument, resolved with a result that changes one new cell. */
  async function dialogApplied(keepArg: unknown, symbols: PlacedSymbol[] = []): Promise<GenerationOutcome> {
    const pending = loose.generateMapFromDialog(OPTS, keepArg);
    lastCall().resolve(resultOf([nextCell++], symbols));
    return pending;
  }

  /** The same with the keep argument left out of the call altogether. */
  async function dialogOmitted(symbols: PlacedSymbol[] = []): Promise<GenerationOutcome> {
    const pending = loose.generateMapFromDialog(OPTS);
    lastCall().resolve(resultOf([nextCell++], symbols));
    return pending;
  }

  async function plainApplied(): Promise<GenerationOutcome> {
    const pending = gen.generateMap(OPTS);
    lastCall().resolve(resultOf([nextCell++]));
    return pending;
  }

  function pushItems(): void {
    store.project.symbols.push({ ...CASTLE });
    store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
    store.project.labels.push({ ...LABEL });
  }

  function expectKeptWith(decorations: PlacedSymbol[]): void {
    expect(store.project.symbols).toEqual([CASTLE, ...decorations]);
    expect(store.project.paths).toEqual([ROAD]);
    expect(store.project.labels).toEqual([LABEL]);
  }

  function strokeAtCentre(): void {
    store.selectTool(tid('land'));
    store.beginStroke({ x: 32, y: 24 });
    store.endStroke();
  }

  describe('generationKeepExisting', () => {
    it('is false in a freshly constructed store', () => {
      expect((new EditorStore() as unknown as GenerateKeepChoice).generationKeepExisting()).toBe(false);
      expect(keep.generationKeepExisting()).toBe(false);
    });

    it('is set to true by setGenerationKeepExisting(true)', () => {
      keep.setGenerationKeepExisting(true);
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('is set back to false by setGenerationKeepExisting(false)', () => {
      keep.setGenerationKeepExisting(true);
      keep.setGenerationKeepExisting(false);
      expect(keep.generationKeepExisting()).toBe(false);
    });

    it('ignores every non-boolean input while the value is true', () => {
      keep.setGenerationKeepExisting(true);
      for (const input of ['true', 'false', 1, 0, null, undefined, {}, Number.NaN]) {
        keep.setGenerationKeepExisting(input);
        expect(keep.generationKeepExisting()).toBe(true);
      }
    });

    it('ignores every non-boolean input while the value is false', () => {
      keep.setGenerationKeepExisting(false);
      for (const input of ['true', 'false', 1, 0, null, undefined, {}, Number.NaN]) {
        keep.setGenerationKeepExisting(input);
        expect(keep.generationKeepExisting()).toBe(false);
      }
    });

    it('is exposed as a read-only signal without a set method', () => {
      expect(typeof keep.generationKeepExisting).toBe('function');
      expect((keep.generationKeepExisting as unknown as { set?: unknown }).set).toBeUndefined();
    });
  });

  describe('remembering the keep choice', () => {
    it('keeps true across newProject', () => {
      keep.setGenerationKeepExisting(true);
      store.newProject();
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true across loadProject', () => {
      keep.setGenerationKeepExisting(true);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true across openGenerateDialog and closeGenerateDialog', () => {
      keep.setGenerationKeepExisting(true);
      dlg.openGenerateDialog();
      expect(keep.generationKeepExisting()).toBe(true);
      dlg.closeGenerateDialog();
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true across undo and redo', () => {
      keep.setGenerationKeepExisting(true);
      strokeAtCentre();
      store.undo();
      expect(keep.generationKeepExisting()).toBe(true);
      store.redo();
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true after an applied dialog generation', async () => {
      keep.setGenerationKeepExisting(true);
      expect(await dialogApplied(true)).toBe('applied');
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true after a dialog generation whose client rejects', async () => {
      keep.setGenerationKeepExisting(true);
      const pending = loose.generateMapFromDialog(OPTS, true);
      lastCall().reject(new Error('worker crashed'));
      expect(await pending).toBe('failed');
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true after an invalid options outcome and after a busy outcome', async () => {
      keep.setGenerationKeepExisting(true);
      expect(await loose.generateMapFromDialog({ seed: -1 }, true)).toBe('invalid');
      expect(keep.generationKeepExisting()).toBe(true);
      const first = loose.generateMapFromDialog(OPTS, true);
      expect(await loose.generateMapFromDialog(OPTS, false)).toBe('busy');
      expect(keep.generationKeepExisting()).toBe(true);
      lastCall().resolve(resultOf([0]));
      await first;
      expect(keep.generationKeepExisting()).toBe(true);
    });

    it('keeps true after a request that became stale through loadProject', async () => {
      keep.setGenerationKeepExisting(true);
      const pending = loose.generateMapFromDialog(OPTS, true);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      lastCall().resolve(resultOf([0]));
      expect(await pending).toBe('stale');
      expect(keep.generationKeepExisting()).toBe(true);
    });
  });

  describe('the store default keeps everything', () => {
    it('keeps symbols, paths and labels when the keep argument is omitted, with the signal false', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      expect(await dialogOmitted([D1, D2])).toBe('applied');
      expectKeptWith([D1, D2]);
    });

    it('keeps symbols, paths and labels when the keep argument is true, with the signal false', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      expect(await dialogApplied(true, [D1, D2])).toBe('applied');
      expectKeptWith([D1, D2]);
    });

    it('keeps everything when the keep argument is the string false', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      expect(await dialogApplied('false', [D1])).toBe('applied');
      expectKeptWith([D1]);
    });

    it('keeps everything when the keep argument is the number 0', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      expect(await dialogApplied(0, [D1])).toBe('applied');
      expectKeptWith([D1]);
    });

    it('keeps everything when the keep argument is null', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      expect(await dialogApplied(null, [D1])).toBe('applied');
      expectKeptWith([D1]);
    });

    it('keeps everything when the keep argument is undefined passed explicitly', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      expect(await dialogApplied(undefined, [D1])).toBe('applied');
      expectKeptWith([D1]);
    });

    it('keeps everything with the signal true and the argument omitted', async () => {
      keep.setGenerationKeepExisting(true);
      pushItems();
      expect(await dialogOmitted([D1])).toBe('applied');
      expectKeptWith([D1]);
    });

    it('does not consult the signal: argument true keeps items even when the signal is false', async () => {
      pushItems();
      expect(keep.generationKeepExisting()).toBe(false);
      await dialogApplied(true, [D1]);
      expect(store.project.paths).toEqual([ROAD]);
    });

    it('records a kept dialog generation as one undo step that removes only the decorations', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      await dialogOmitted([D1, D2]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.canUndo()).toBe(false);
      expectKeptWith([]);
    });

    it('still reports the symbol limit message with keep on and MAX_SYMBOLS symbols present', async () => {
      for (let i = 0; i < MAX_SYMBOLS; i++) store.project.symbols.push({ kind: 'tower', x: 5, y: 5, scale: 1 });
      expect(await dialogApplied(true, [D1])).toBe('applied');
      expect(gen.generationMessage()).toBe(LIMIT_MESSAGE);
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
    });

    it('keep-on streams: fires no pathsChanged and no labelsChanged on apply, undo and redo', async () => {
      pushItems();
      let pathEvents = 0;
      let labelEvents = 0;
      subscriptions.push(
        paths.pathsChanged.subscribe(() => pathEvents++),
        labels.labelsChanged.subscribe(() => labelEvents++),
      );
      await dialogApplied(true, [D1]);
      store.undo();
      store.redo();
      expect(pathEvents).toBe(0);
      expect(labelEvents).toBe(0);
    });
  });

  describe('generateMap outside the dialog', () => {
    it('keeps symbols, paths and labels and appends decorations with the signal false', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      const pending = gen.generateMap(OPTS);
      lastCall().resolve(resultOf([0], [D1, D2]));
      expect(await pending).toBe('applied');
      expectKeptWith([D1, D2]);
    });

    it('keeps symbols, paths and labels and appends decorations with the signal true', async () => {
      keep.setGenerationKeepExisting(true);
      pushItems();
      const pending = gen.generateMap(OPTS);
      lastCall().resolve(resultOf([0], [D1]));
      expect(await pending).toBe('applied');
      expectKeptWith([D1]);
    });

    it('appends decorations up to MAX_SYMBOLS whatever the signal is', async () => {
      keep.setGenerationKeepExisting(false);
      for (let i = 0; i < MAX_SYMBOLS - 1; i++) store.project.symbols.push({ kind: 'tower', x: 5, y: 5, scale: 1 });
      const pending = gen.generateMap(OPTS);
      lastCall().resolve(resultOf([0], [D1, D2]));
      expect(await pending).toBe('applied');
      expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
      expect(gen.generationMessage()).toBe(LIMIT_MESSAGE);
    });

    it('sets neither dialogGenerationOnTop nor dialogGenerationClearedOnTop', async () => {
      keep.setGenerationKeepExisting(false);
      pushItems();
      await plainApplied();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('clears both markers after a cleared dialog generation', async () => {
      await dialogApplied(false);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
      await plainApplied();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });
  });

  describe('dialogGenerationClearedOnTop', () => {
    it('dialogGenerationClearedOnTop is false in a new store', () => {
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is true together with dialogGenerationOnTop after a keep-off dialog generation', async () => {
      expect(await dialogApplied(false)).toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
    });

    it('is false while dialogGenerationOnTop is true after a keep-on dialog generation', async () => {
      await dialogApplied(true);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is false while dialogGenerationOnTop is true after a dialog generation with the argument omitted', async () => {
      await dialogOmitted();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is false after a keep-on generation that follows a keep-off one', async () => {
      await dialogApplied(false);
      await dialogApplied(true);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is cleared together with dialogGenerationOnTop by undo', async () => {
      await dialogApplied(false);
      store.undo();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is cleared by redo of a keep-off dialog generation', async () => {
      await dialogApplied(false);
      store.undo();
      store.redo();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('dialogGenerationClearedOnTop is cleared by newProject', async () => {
      await dialogApplied(false);
      store.newProject();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('dialogGenerationClearedOnTop is cleared by loadProject', async () => {
      await dialogApplied(false);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is cleared by another history push such as a stroke', async () => {
      await dialogApplied(false);
      strokeAtCentre();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('is cleared by a placed symbol', async () => {
      await dialogApplied(false);
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 20 });
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });

    it('stays set when a keep-off request with no changes is a no-op', async () => {
      await dialogApplied(false);
      const sizeBefore = store.canUndo();
      const pending = loose.generateMapFromDialog(OPTS, false);
      lastCall().resolve(resultOf([]));
      expect(await pending).toBe('applied');
      expect(sizeBefore).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
      store.undo();
      expect(store.canUndo()).toBe(false);
    });

    it('stays false for a keep-off no-op on a fresh map with no items', async () => {
      const pending = loose.generateMapFromDialog(OPTS, false);
      lastCall().resolve(resultOf([]));
      expect(await pending).toBe('applied');
      expect(store.canUndo()).toBe(false);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(keep.dialogGenerationClearedOnTop()).toBe(false);
    });
  });

  describe('outcomes that change nothing', () => {
    /** Primes both markers with a cleared dialog generation, then adds items without a history push. */
    async function primed(): Promise<void> {
      await dialogApplied(false);
      pushItems();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
    }

    function expectUntouched(): void {
      expect(store.project.symbols).toEqual([CASTLE]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
    }

    it('keeps items, history and markers for a stale keep-off request', async () => {
      await primed();
      const pending = loose.generateMapFromDialog(OPTS, false);
      const replacement = createMapProject({ width: 64, height: 48 });
      replacement.symbols.push({ ...CASTLE });
      replacement.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      replacement.labels.push({ ...LABEL });
      store.loadProject(replacement);
      lastCall().resolve(resultOf([nextCell++]));
      expect(await pending).toBe('stale');
      expect(store.project.symbols).toEqual([CASTLE]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
      expect(store.canUndo()).toBe(false);
    });

    it('keeps items, history and markers for a busy keep-off request', async () => {
      await primed();
      const first = loose.generateMapFromDialog(OPTS, true);
      expect(await loose.generateMapFromDialog(OPTS, false)).toBe('busy');
      expectUntouched();
      expect(client.generate).toHaveBeenCalledTimes(2);
      lastCall().resolve(resultOf([nextCell++]));
      expect(await first).toBe('applied');
    });

    it('keeps items, history and markers for an invalid keep-off request', async () => {
      await primed();
      expect(await loose.generateMapFromDialog({ seed: -5, style: 'islands' }, false)).toBe('invalid');
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectUntouched();
    });

    it('keeps items, history and markers when the client rejects a keep-off request', async () => {
      await primed();
      const pending = loose.generateMapFromDialog(OPTS, false);
      lastCall().reject(new Error('worker crashed'));
      expect(await pending).toBe('failed');
      expect(gen.generationMessage()).toBe(FAILED_MESSAGE);
      expectUntouched();
    });

    it('keeps items, history and markers when a keep-off request returns an invalid result', async () => {
      await primed();
      const pending = loose.generateMapFromDialog(OPTS, false);
      lastCall().resolve('nonsense');
      expect(await pending).toBe('failed');
      expectUntouched();
    });
  });
});
