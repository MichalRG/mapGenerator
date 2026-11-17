import type { Subscription } from 'rxjs';
import {
  DEFAULT_DECORATE,
  DEFAULT_LAND_AMOUNT,
  DEFAULT_LANDMASS_STYLE,
} from '../map/generation-options';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type CellRect } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import type { PlacedSymbol } from '../map/symbols';
import {
  EditorStore,
  type GenerationOutcome,
  type GenerateDialogState,
  type LabelEditing,
  type MapGeneration,
  type PathEditing,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import type { ToolId } from './tools';

/**
 * Store-level contract of the Generate dialog (S5b): the dialog-open flag, the remembered controls,
 * the "last undo step is a dialog generation" marker and the success flag. New members are reached
 * only through GenerateDialogState. Nothing here calls undo or redo to inspect state (owner rule 7).
 */

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };
// 64 x 48 map units give a 16 x 12 cell grid (192 cells).
const FULL_RECT: CellRect = { minCol: 0, minRow: 0, maxCol: 15, maxRow: 11 };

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

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function bytesAllEqual(a: Uint8Array, value: number): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== value) return false;
  }
  return true;
}

describe('EditorStore Generate dialog state', () => {
  let store: EditorStore;
  let dlg: GenerateDialogState;
  let gen: MapGeneration;
  let client: FakeClient;
  let nextCell = 0;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    dlg = store as unknown as GenerateDialogState;
    gen = store as unknown as MapGeneration;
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

  function lastCall(): Call {
    return client.calls[client.calls.length - 1];
  }

  /** Starts a dialog request and resolves it with a result that really changes one new cell. */
  async function dialogApplied(symbols: PlacedSymbol[] = []): Promise<GenerationOutcome> {
    const pending = dlg.generateMapFromDialog(OPTS);
    lastCall().resolve(resultOf([nextCell++], symbols));
    return pending;
  }

  /** The same, started through the ordinary generateMap call (not from the dialog). */
  async function plainApplied(): Promise<GenerationOutcome> {
    const pending = gen.generateMap(OPTS);
    lastCall().resolve(resultOf([nextCell++]));
    return pending;
  }

  function paintLandAtCentre(): void {
    store.selectTool(tid('land'));
    store.beginStroke({ x: 32, y: 24 });
    store.endStroke();
  }

  describe('dialog open flag', () => {
    it('starts with the dialog closed', () => {
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('opens with openGenerateDialog and closes with closeGenerateDialog', () => {
      dlg.openGenerateDialog();
      expect(dlg.generateDialogOpen()).toBe(true);
      dlg.closeGenerateDialog();
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('stays open after a second openGenerateDialog call', () => {
      dlg.openGenerateDialog();
      dlg.openGenerateDialog();
      expect(dlg.generateDialogOpen()).toBe(true);
    });

    it('stays closed after closeGenerateDialog on a closed dialog', () => {
      dlg.closeGenerateDialog();
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('keeps the dialog open across newProject', () => {
      dlg.openGenerateDialog();
      store.newProject();
      expect(dlg.generateDialogOpen()).toBe(true);
    });

    it('keeps the dialog open across loadProject', () => {
      dlg.openGenerateDialog();
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(dlg.generateDialogOpen()).toBe(true);
    });
  });

  describe('remembered controls', () => {
    it('starts with the default style', () => {
      expect(dlg.generationStyle()).toBe(DEFAULT_LANDMASS_STYLE);
      expect(dlg.generationStyle()).toBe('continents');
    });

    it('starts with the default land amount 0.4', () => {
      expect(dlg.generationLandAmount()).toBe(DEFAULT_LAND_AMOUNT);
      expect(dlg.generationLandAmount()).toBe(0.4);
    });

    it('starts with decorations on', () => {
      expect(dlg.generationDecorate()).toBe(DEFAULT_DECORATE);
      expect(dlg.generationDecorate()).toBe(true);
    });

    it('accepts a catalog style', () => {
      dlg.setGenerationStyle('archipelago');
      expect(dlg.generationStyle()).toBe('archipelago');
    });

    it('ignores the unknown style volcano', () => {
      dlg.setGenerationStyle('islands');
      dlg.setGenerationStyle('volcano');
      expect(dlg.generationStyle()).toBe('islands');
    });

    it('ignores the prototype name toString as a style', () => {
      dlg.setGenerationStyle('toString');
      expect(dlg.generationStyle()).toBe('continents');
    });

    it('ignores a non-string style', () => {
      dlg.setGenerationStyle('pangaea');
      dlg.setGenerationStyle(5);
      dlg.setGenerationStyle(null);
      dlg.setGenerationStyle(undefined);
      expect(dlg.generationStyle()).toBe('pangaea');
    });

    it('commits a land amount on the step', () => {
      dlg.setGenerationLandAmount('0.45');
      expect(dlg.generationLandAmount()).toBe(0.45);
    });

    it('commits a numeric land amount', () => {
      dlg.setGenerationLandAmount(0.55);
      expect(dlg.generationLandAmount()).toBe(0.55);
    });

    it('clamps a land amount above the maximum to 0.7', () => {
      dlg.setGenerationLandAmount('5');
      expect(dlg.generationLandAmount()).toBe(0.7);
    });

    it('clamps a land amount below the minimum to 0.1', () => {
      dlg.setGenerationLandAmount('-1');
      expect(dlg.generationLandAmount()).toBe(0.1);
    });

    it('snaps an off-step land amount 0.33 to 0.35', () => {
      dlg.setGenerationLandAmount('0.33');
      expect(dlg.generationLandAmount()).toBe(0.35);
    });

    it('keeps the previous land amount for a blank value', () => {
      dlg.setGenerationLandAmount('0.55');
      dlg.setGenerationLandAmount('');
      expect(dlg.generationLandAmount()).toBe(0.55);
    });

    it('keeps the previous land amount for a non-numeric value', () => {
      dlg.setGenerationLandAmount('0.55');
      dlg.setGenerationLandAmount('abc');
      expect(dlg.generationLandAmount()).toBe(0.55);
    });

    it('turns decorations off and on again', () => {
      dlg.setGenerationDecorate(false);
      expect(dlg.generationDecorate()).toBe(false);
      dlg.setGenerationDecorate(true);
      expect(dlg.generationDecorate()).toBe(true);
    });

    it('ignores a non-boolean decorations value', () => {
      dlg.setGenerationDecorate(false);
      dlg.setGenerationDecorate('true');
      dlg.setGenerationDecorate(1);
      dlg.setGenerationDecorate(null);
      expect(dlg.generationDecorate()).toBe(false);
    });

    it('keeps the three controls across newProject', () => {
      dlg.setGenerationStyle('pangaea');
      dlg.setGenerationLandAmount(0.25);
      dlg.setGenerationDecorate(false);
      store.newProject();
      expect(dlg.generationStyle()).toBe('pangaea');
      expect(dlg.generationLandAmount()).toBe(0.25);
      expect(dlg.generationDecorate()).toBe(false);
    });

    it('keeps the three controls across loadProject', () => {
      dlg.setGenerationStyle('archipelago');
      dlg.setGenerationLandAmount(0.65);
      dlg.setGenerationDecorate(false);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(dlg.generationStyle()).toBe('archipelago');
      expect(dlg.generationLandAmount()).toBe(0.65);
      expect(dlg.generationDecorate()).toBe(false);
    });

    it('keeps the three controls across closing and reopening the dialog', () => {
      dlg.openGenerateDialog();
      dlg.setGenerationStyle('islands');
      dlg.setGenerationLandAmount(0.15);
      dlg.setGenerationDecorate(false);
      dlg.closeGenerateDialog();
      dlg.openGenerateDialog();
      expect(dlg.generationStyle()).toBe('islands');
      expect(dlg.generationLandAmount()).toBe(0.15);
      expect(dlg.generationDecorate()).toBe(false);
    });
  });

  describe('dialog generation marker', () => {
    it('is false in a new store', () => {
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('stays false while a dialog request is pending', () => {
      void dlg.generateMapFromDialog(OPTS);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(gen.generating()).toBe(true);
    });

    it('becomes true when a dialog request resolves applied and pushes an entry', async () => {
      await expect(dialogApplied()).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(store.canUndo()).toBe(true);
    });

    it('calls the client once with the validated options and the map size', async () => {
      await dialogApplied();
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(client.calls[0].request).toEqual({ options: OPTS, width: 64, height: 48 });
    });

    it('becomes true when the dialog was closed while the request ran', async () => {
      dlg.openGenerateDialog();
      const pending = dlg.generateMapFromDialog(OPTS);
      dlg.closeGenerateDialog();
      lastCall().resolve(resultOf([0]));
      await expect(pending).resolves.toBe('applied');
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(store.canUndo()).toBe(true);
    });

    it('becomes true when strokes were made while waiting, because the generation is then the top step', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      paintLandAtCentre();
      expect(store.canUndo()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      lastCall().resolve(resultOf([0]));
      await expect(pending).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('becomes true when decorations were added', async () => {
      await expect(dialogApplied([D1, D2])).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(store.project.symbols.length).toBe(2);
    });

    it('is cleared when a stroke is pushed', async () => {
      await dialogApplied();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      paintLandAtCentre();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a symbol is added', async () => {
      await dialogApplied();
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 20 });
      expect(store.project.symbols.length).toBe(1);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a symbol is moved', async () => {
      store.project.symbols.push({ ...CASTLE });
      await dialogApplied();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt({ x: 32, y: 24 });
      store.dragSymbol({ x: 40, y: 30 });
      store.endSymbolDrag();
      expect(store.project.symbols[0].x).toBe(40);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a symbol is deleted', async () => {
      store.project.symbols.push({ ...CASTLE });
      await dialogApplied();
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt({ x: 32, y: 24 });
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a path is finished', async () => {
      await dialogApplied();
      store.selectTool(tid('draw-path'));
      const paths = store as unknown as PathEditing;
      paths.addPathPoint({ x: 10, y: 10 });
      paths.addPathPoint({ x: 50, y: 10 });
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(paths.finishPath()).toBe(true);
      expect(store.project.paths.length).toBe(1);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a path is edited', async () => {
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      await dialogApplied();
      const paths = store as unknown as PathEditing;
      store.selectTool(tid('select-path'));
      paths.selectPathAt({ x: 30, y: 24 });
      expect(paths.selectedPathIndex()).toBe(0);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      paths.selectPathKind('river');
      expect(store.project.paths[0].kind).toBe('river');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a path is deleted', async () => {
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      await dialogApplied();
      const paths = store as unknown as PathEditing;
      store.selectTool(tid('select-path'));
      paths.selectPathAt({ x: 30, y: 24 });
      expect(paths.deleteSelectedPath()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a label is added', async () => {
      await dialogApplied();
      store.selectTool(tid('add-label'));
      store.placeLabel({ x: 20, y: 20 });
      expect(store.project.labels.length).toBe(1);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a label is edited', async () => {
      store.project.labels.push({ ...LABEL });
      await dialogApplied();
      const labels = store as unknown as LabelEditing;
      store.selectTool(tid('select-label'));
      labels.selectLabelAt({ x: 32, y: 24 });
      expect(labels.selectedLabelIndex()).toBe(0);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      labels.setLabelText('Harbour');
      expect(store.project.labels[0].text).toBe('Harbour');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a label is deleted', async () => {
      store.project.labels.push({ ...LABEL });
      await dialogApplied();
      const labels = store as unknown as LabelEditing;
      store.selectTool(tid('select-label'));
      labels.selectLabelAt({ x: 32, y: 24 });
      expect(labels.deleteSelectedLabel()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared when a generateMap call that did not come from the dialog applies a result', async () => {
      await dialogApplied();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      await expect(plainApplied()).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is never set by a generateMap call that did not come from the dialog', async () => {
      await expect(plainApplied()).resolves.toBe('applied');
      expect(store.canUndo()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared by undo', async () => {
      await dialogApplied();
      store.undo();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('stays false after redo, although the generation is the top step again', async () => {
      await dialogApplied();
      store.undo();
      store.redo();
      expect(store.canUndo()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is cleared by newProject', async () => {
      await dialogApplied();
      store.newProject();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(store.canUndo()).toBe(false);
    });

    it('is cleared by loadProject', async () => {
      await dialogApplied();
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('is set again by a second dialog generation after an edit', async () => {
      await dialogApplied();
      paintLandAtCentre();
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      await expect(dialogApplied()).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true across two dialog generations in a row', async () => {
      await dialogApplied();
      await expect(dialogApplied()).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true after a no-op dialog result that pushes no entry', async () => {
      await dialogApplied();
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve(resultOf());
      await expect(pending).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays false after a no-op dialog result that pushes no entry', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve(resultOf());
      await expect(pending).resolves.toBe('applied');
      expect(store.canUndo()).toBe(false);
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('stays false after a no-op dialog result that follows an edit', async () => {
      await dialogApplied();
      paintLandAtCentre();
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve(resultOf());
      await expect(pending).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('stays true after an invalid dialog call', async () => {
      await dialogApplied();
      await expect(dlg.generateMapFromDialog({ seed: -1 })).resolves.toBe('invalid');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays false after an invalid dialog call', async () => {
      await expect(dlg.generateMapFromDialog({ style: 'volcano' })).resolves.toBe('invalid');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(client.generate).not.toHaveBeenCalled();
    });

    it('stays true after a busy dialog call while a plain request is pending', async () => {
      await dialogApplied();
      const plain = gen.generateMap(OPTS);
      await expect(dlg.generateMapFromDialog(OPTS)).resolves.toBe('busy');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(client.generate).toHaveBeenCalledTimes(2);
      lastCall().resolve(resultOf([nextCell++]));
      await expect(plain).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('stays false after a busy dialog call and then becomes true when the first dialog request applies', async () => {
      const first = dlg.generateMapFromDialog(OPTS);
      await expect(dlg.generateMapFromDialog(OPTS)).resolves.toBe('busy');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(client.generate).toHaveBeenCalledTimes(1);
      lastCall().resolve(resultOf([0]));
      await expect(first).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true after a failed dialog request', async () => {
      await dialogApplied();
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().reject(new Error('worker crashed'));
      await expect(pending).resolves.toBe('failed');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      expect(gen.generationMessage()).toBe('Map not generated: the generator failed.');
    });

    it('stays false after a failed dialog request', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().reject(new Error('worker crashed'));
      await expect(pending).resolves.toBe('failed');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
    });

    it('stays unchanged after a malformed dialog result', async () => {
      await dialogApplied();
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve({ columns: 1, rows: 1, terrain: new Uint8Array(1), biome: new Uint8Array(1), symbols: [] });
      await expect(pending).resolves.toBe('failed');
      expect(gen.generationMessage()).toBe('Map not generated: the generator returned an invalid result.');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays false after a stale dialog result', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      store.newProject();
      lastCall().resolve(resultOf([0]));
      await expect(pending).resolves.toBe('stale');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      expect(store.canUndo()).toBe(false);
    });

    it('stays true when a symbol is only selected', async () => {
      store.project.symbols.push({ ...CASTLE });
      await dialogApplied();
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt({ x: 32, y: 24 });
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true when only the tool changes', async () => {
      await dialogApplied();
      store.selectTool(tid('rocks'));
      store.selectTool(tid('place-symbol'));
      store.selectTool(tid('draw-path'));
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true when a stroke changes nothing', async () => {
      await dialogApplied();
      store.selectTool(tid('sea'));
      store.beginStroke({ x: 48, y: 36 });
      store.endStroke();
      expect(store.canUndo()).toBe(true);
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true when a label edit changes nothing', async () => {
      store.project.labels.push({ ...LABEL });
      await dialogApplied();
      const labels = store as unknown as LabelEditing;
      store.selectTool(tid('select-label'));
      labels.selectLabelAt({ x: 32, y: 24 });
      labels.setLabelText('Anchor');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });

    it('stays true when the dialog opens and closes', async () => {
      await dialogApplied();
      dlg.openGenerateDialog();
      dlg.closeGenerateDialog();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });
  });

  describe('success flag', () => {
    it('starts false', () => {
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('becomes true when a dialog request resolves applied', async () => {
      await dialogApplied();
      expect(dlg.dialogGenerationApplied()).toBe(true);
    });

    it('becomes true after a no-op dialog result that pushes no entry', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve(resultOf());
      await expect(pending).resolves.toBe('applied');
      expect(store.canUndo()).toBe(false);
      expect(dlg.dialogGenerationApplied()).toBe(true);
    });

    it('stays false while the request is pending', () => {
      void dlg.generateMapFromDialog(OPTS);
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('is cleared when a new dialog request starts', async () => {
      await dialogApplied();
      void dlg.generateMapFromDialog(OPTS);
      expect(gen.generating()).toBe(true);
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('is cleared when a plain generateMap request starts', async () => {
      await dialogApplied();
      void gen.generateMap(OPTS);
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('is not set by a plain generateMap that applies', async () => {
      await plainApplied();
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('leaves the success flag false after a failed dialog request', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().reject(new Error('worker crashed'));
      await expect(pending).resolves.toBe('failed');
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('stays false after a malformed dialog result', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve('nonsense');
      await expect(pending).resolves.toBe('failed');
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('is cleared when the dialog opens', async () => {
      await dialogApplied();
      dlg.openGenerateDialog();
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('clears the success flag on newProject', async () => {
      await dialogApplied();
      store.newProject();
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('clears the success flag on loadProject', async () => {
      await dialogApplied();
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('stays set after an edit that follows the generation', async () => {
      await dialogApplied();
      paintLandAtCentre();
      expect(dlg.dialogGenerationApplied()).toBe(true);
    });
  });

  describe('New and Open while a dialog request is pending', () => {
    it('resolves stale after newProject and leaves the new project untouched', async () => {
      dlg.openGenerateDialog();
      const pending = dlg.generateMapFromDialog(OPTS);
      store.newProject();
      const fresh = store.project;
      lastCall().resolve({
        columns: fresh.columns,
        rows: fresh.rows,
        terrain: new Uint8Array(fresh.columns * fresh.rows).fill(2),
        biome: new Uint8Array(fresh.columns * fresh.rows),
        symbols: [{ ...D1 }],
      });
      await expect(pending).resolves.toBe('stale');
      expect(store.project).toBe(fresh);
      expect(bytesAllEqual(fresh.terrain, 0)).toBe(true);
      expect(fresh.symbols.length).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('resolves stale after loadProject', async () => {
      const pending = dlg.generateMapFromDialog(OPTS);
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      lastCall().resolve(resultOf([0]));
      await expect(pending).resolves.toBe('stale');
      expect(store.canUndo()).toBe(false);
    });

    it('turns generating false at once, with an empty message and no success flag', async () => {
      dlg.openGenerateDialog();
      const pending = dlg.generateMapFromDialog(OPTS);
      expect(gen.generating()).toBe(true);
      store.newProject();
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
      expect(dlg.dialogGenerationApplied()).toBe(false);
      lastCall().resolve(resultOf([0]));
      await pending;
      expect(gen.generating()).toBe(false);
      expect(gen.generationMessage()).toBe('');
      expect(dlg.dialogGenerationApplied()).toBe(false);
    });

    it('keeps the dialog open and the controls through newProject', async () => {
      dlg.openGenerateDialog();
      dlg.setGenerationStyle('islands');
      const pending = dlg.generateMapFromDialog(OPTS);
      store.newProject();
      lastCall().resolve(resultOf([0]));
      await pending;
      expect(dlg.generateDialogOpen()).toBe(true);
      expect(dlg.generationStyle()).toBe('islands');
    });

    it('lets the next dialog request run on the new project and set the marker', async () => {
      const stale = dlg.generateMapFromDialog(OPTS);
      store.newProject();
      lastCall().resolve(resultOf([0]));
      await expect(stale).resolves.toBe('stale');
      expect(dlg.dialogGenerationOnTop()).toBe(false);
      const next = dlg.generateMapFromDialog(OPTS);
      expect(client.generate).toHaveBeenCalledTimes(2);
      lastCall().resolve(resultOf([3]));
      await expect(next).resolves.toBe('applied');
      expect(dlg.dialogGenerationOnTop()).toBe(true);
    });
  });

  describe('canvas streams for a dialog generation', () => {
    it('store: fires regionChanged once with the full-map rect and no symbolsChanged without decorations', async () => {
      const regions: CellRect[] = [];
      let symbols = 0;
      subscriptions.push(
        store.regionChanged.subscribe((r) => regions.push(r)),
        store.symbolsChanged.subscribe(() => symbols++),
      );
      await dialogApplied();
      expect(regions).toEqual([FULL_RECT]);
      expect(symbols).toBe(0);
    });

    it('store: fires symbolsChanged once when decorations were added', async () => {
      const regions: CellRect[] = [];
      let symbols = 0;
      subscriptions.push(
        store.regionChanged.subscribe((r) => regions.push(r)),
        store.symbolsChanged.subscribe(() => symbols++),
      );
      await dialogApplied([D1, D2]);
      expect(regions).toEqual([FULL_RECT]);
      expect(symbols).toBe(1);
    });

    it('fires no stream at all for a no-op result', async () => {
      const regions: CellRect[] = [];
      let symbols = 0;
      subscriptions.push(
        store.regionChanged.subscribe((r) => regions.push(r)),
        store.symbolsChanged.subscribe(() => symbols++),
      );
      const pending = dlg.generateMapFromDialog(OPTS);
      lastCall().resolve(resultOf());
      await pending;
      await flush();
      expect(regions).toEqual([]);
      expect(symbols).toBe(0);
    });

    it('store: keeps the symbols, paths and labels placed before the generation', async () => {
      store.project.symbols.push({ ...CASTLE });
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      store.project.labels.push({ ...LABEL });
      await dialogApplied([D1, D2]);
      expect(store.project.symbols).toEqual([CASTLE, D1, D2]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });
  });
});
