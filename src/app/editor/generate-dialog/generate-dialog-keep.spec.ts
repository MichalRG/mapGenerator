import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import type { PlacedLabel } from '../../map/labels';
import { createMapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import type { PlacedSymbol } from '../../map/symbols';
import {
  EditorStore,
  type GenerateDialogState,
  type GenerateKeepChoice,
  type MapGeneration,
} from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { SeedSource } from '../seed-source';
import type { ToolId } from '../tools';
import { GenerateDialog } from './generate-dialog';

/**
 * S5d, the Generate dialog component mounted alone: the 'Keep existing symbols, paths and labels'
 * checkbox, the value captured at the Generate press, and the confirmation rules for both settings.
 * TestBed puts the component on a plain <div> host, so nothing asserts ancestors. New store members
 * are reached only through GenerateKeepChoice; the checkbox is read through the DOM.
 */

const KEEP_LABEL = 'Keep existing symbols, paths, labels and regions';
const FIRST_SENTENCE = 'Replace the terrain and biomes of this map?';
const REMOVE_TEXT =
  'Replace the terrain and biomes of this map? Symbols, paths, labels and regions are removed too. Undo restores the previous map.';
const KEEP_TEXT =
  'Replace the terrain and biomes of this map? Symbols, paths, labels and regions are kept. Undo restores the previous terrain.';
const PLAIN_OPTS = { seed: 9, style: 'islands', landAmount: 0.4, decorate: true };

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

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

describe('GenerateDialog keep existing', () => {
  let fixture: ComponentFixture<GenerateDialog>;
  let store: EditorStore;
  let dlg: GenerateDialogState;
  let gen: MapGeneration;
  let keep: GenerateKeepChoice;
  let client: FakeClient;
  let seedCalls = 0;

  beforeEach(async () => {
    seedCalls = 0;
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [EditorStore, { provide: SeedSource, useValue: { next: () => 5000 + ++seedCalls } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    dlg = store as unknown as GenerateDialogState;
    gen = store as unknown as MapGeneration;
    keep = store as unknown as GenerateKeepChoice;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mount(): Promise<ComponentFixture<GenerateDialog>> {
    dlg.openGenerateDialog();
    fixture = TestBed.createComponent(GenerateDialog);
    await settle(fixture);
    await settle(fixture);
    return fixture;
  }

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function dialog(): HTMLElement {
    const el = root().querySelector<HTMLElement>('[role="dialog"]');
    if (!el) throw new Error('the dialog is not rendered');
    return el;
  }

  function controlFor(text: string): HTMLInputElement {
    const label = Array.from(dialog().querySelectorAll('label')).find((l) => (l.textContent ?? '').trim() === text);
    if (!label) throw new Error(`no label ${text}`);
    const forId = label.getAttribute('for');
    const control = forId ? dialog().querySelector<HTMLInputElement>(`[id="${forId}"]`) : null;
    if (!control) throw new Error(`label ${text} controls nothing`);
    return control;
  }

  const keepBox = (): HTMLInputElement => controlFor(KEEP_LABEL);
  const decorations = (): HTMLInputElement => controlFor('Decorations');
  const styleSelect = (): HTMLInputElement => controlFor('Style');

  function maybeButton(text: string): HTMLButtonElement | null {
    return Array.from(dialog().querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === text) ?? null;
  }

  function button(text: string): HTMLButtonElement {
    const found = maybeButton(text);
    if (!found) throw new Error(`no button ${text}`);
    return found;
  }

  const generateButton = (): HTMLButtonElement => {
    const b = maybeButton('Generate') ?? maybeButton('Generating…');
    if (!b) throw new Error('no Generate button');
    return b;
  };

  const dialogText = (): string => (dialog().textContent ?? '').replace(/\s+/g, ' ');

  function occurrences(haystack: string, needle: string): number {
    return haystack.split(needle).length - 1;
  }

  function enabledFocusables(): HTMLElement[] {
    return Array.from(dialog().querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]')).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('tabindex') !== '-1',
    );
  }

  async function press(el: HTMLElement): Promise<void> {
    el.click();
    await settle(fixture);
    await settle(fixture);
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

  async function finish(index: number, value: unknown): Promise<void> {
    client.calls[index].resolve(value);
    await tick();
    await settle(fixture);
    await settle(fixture);
  }

  function paintTerrain(): void {
    store.project.terrain[10] = TerrainCode.Land;
  }

  function addItems(): void {
    store.project.symbols.push({ ...CASTLE });
    store.project.paths.push(clone(ROAD));
    store.project.labels.push({ ...LABEL });
  }

  function strokeAtCentre(): void {
    store.selectTool(tid('land'));
    store.beginStroke({ x: 32, y: 24 });
    store.endStroke();
  }

  function expectItemsUntouched(): void {
    expect(store.project.symbols).toEqual([CASTLE]);
    expect(store.project.paths).toEqual([ROAD]);
    expect(store.project.labels).toEqual([LABEL]);
  }

  function expectAsked(text: string): void {
    expect(maybeButton('Replace terrain')).not.toBeNull();
    expect(dialogText()).toContain(text);
    expect(occurrences(dialogText(), FIRST_SENTENCE)).toBe(1);
  }

  /** Keep off, items present: Generate, Replace terrain, then a result with decorations. */
  async function firstClearedGeneration(symbols: PlacedSymbol[] = [D1]): Promise<void> {
    addItems();
    await press(generateButton());
    await press(button('Replace terrain'));
    await finish(0, resultOf([0], symbols));
  }

  describe('checkbox', () => {
    beforeEach(async () => {
      await mount();
    });

    it('renders exactly one input with the id generate-keep and the type checkbox inside the dialog', () => {
      const boxes = dialog().querySelectorAll('#generate-keep');
      expect(boxes.length).toBe(1);
      expect(boxes[0].tagName).toBe('INPUT');
      expect((boxes[0] as HTMLInputElement).type).toBe('checkbox');
    });

    it('is labelled by a label element for generate-keep with the exact text', () => {
      const label = dialog().querySelector('label[for="generate-keep"]');
      expect(label).not.toBeNull();
      expect((label?.textContent ?? '').trim()).toBe(KEEP_LABEL);
    });

    it('is unchecked by default', () => {
      expect(keepBox().checked).toBe(false);
    });

    it('shows as checked after setGenerationKeepExisting(true) and a reopen', async () => {
      keep.setGenerationKeepExisting(true);
      await mount();
      expect(keepBox().checked).toBe(true);
    });

    it('stays unchecked after a reopen when it was never ticked', async () => {
      await mount();
      expect(keepBox().checked).toBe(false);
    });

    it('commits a click to the store as true and a second click as false', async () => {
      await press(keepBox());
      expect(keep.generationKeepExisting()).toBe(true);
      expect(keepBox().checked).toBe(true);
      await press(keepBox());
      expect(keep.generationKeepExisting()).toBe(false);
      expect(keepBox().checked).toBe(false);
    });

    it('puts the box back to the store value when the store did not take the new value', async () => {
      const setter = vi.spyOn(keep, 'setGenerationKeepExisting').mockImplementation(() => undefined);
      await press(keepBox());
      expect(setter).toHaveBeenCalledTimes(1);
      expect(setter).toHaveBeenCalledWith(true);
      expect(keep.generationKeepExisting()).toBe(false);
      expect(keepBox().checked).toBe(false);
    });

    it('follows a store change made outside the dialog', async () => {
      keep.setGenerationKeepExisting(true);
      await settle(fixture);
      expect(keepBox().checked).toBe(true);
    });

    it('is enabled when the dialog is idle', () => {
      expect(keepBox().disabled).toBe(false);
    });

    it('is disabled while a request runs and enabled again after the result', async () => {
      await press(generateButton());
      expect(gen.generating()).toBe(true);
      expect(keepBox().disabled).toBe(true);
      await finish(0, resultOf([0]));
      expect(keepBox().disabled).toBe(false);
    });

    it('is disabled while the confirmation is shown and enabled again after Back', async () => {
      paintTerrain();
      await press(generateButton());
      expect(maybeButton('Replace terrain')).not.toBeNull();
      expect(keepBox().disabled).toBe(true);
      await press(button('Back'));
      expect(keepBox().disabled).toBe(false);
    });

    it('sits after the Decorations field and its hint while Style stays the first control', () => {
      const hint = dialog().querySelector('#generate-decorate-hint');
      expect(hint).not.toBeNull();
      const following = Node.DOCUMENT_POSITION_FOLLOWING;
      expect(decorations().compareDocumentPosition(keepBox()) & following).toBeTruthy();
      expect((hint as Element).compareDocumentPosition(keepBox()) & following).toBeTruthy();
      expect(enabledFocusables()[0]).toBe(styleSelect());
    });
  });

  describe('value captured at the press', () => {
    beforeEach(async () => {
      await mount();
    });

    it('passes the boolean false explicitly when the box is off and nothing needs confirming', async () => {
      const spy = vi.spyOn(keep, 'generateMapFromDialog');
      await press(generateButton());
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1]).toBe(false);
      expect(client.generate).toHaveBeenCalledTimes(1);
    });

    it('passes the boolean true explicitly when the box is on', async () => {
      keep.setGenerationKeepExisting(true);
      await settle(fixture);
      const spy = vi.spyOn(keep, 'generateMapFromDialog');
      await press(generateButton());
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1]).toBe(true);
    });

    it('passes the options it shows together with the keep value', async () => {
      const spy = vi.spyOn(keep, 'generateMapFromDialog');
      await press(generateButton());
      expect(spy.mock.calls[0][0]).toEqual({ seed: 5001, style: 'continents', landAmount: 0.4, decorate: true, mountainStyle: 'blended', terrainRelief: true, mirrorDecorations: true, generator: 'world', mountains: 'normal', mountainPasses: 'some', coastline: 'mixed', cliffs: 'some', wilds: 'light', seaCreatures: true, resources: 'some', crests: 'cities' });
    });

    it('removes the items through the dialog when the box is off', async () => {
      addItems();
      await press(generateButton());
      await press(button('Replace terrain'));
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([D1]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
    });

    it('keeps the items through the dialog when the box is on', async () => {
      keep.setGenerationKeepExisting(true);
      addItems();
      await press(generateButton());
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([CASTLE, D1]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('still removes the items when the store value is ticked while a keep-off request is pending', async () => {
      addItems();
      await press(generateButton());
      await press(button('Replace terrain'));
      keep.setGenerationKeepExisting(true);
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([D1]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
    });

    it('still keeps the items when the store value is unticked while a keep-on request is pending', async () => {
      keep.setGenerationKeepExisting(true);
      addItems();
      await press(generateButton());
      keep.setGenerationKeepExisting(false);
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([CASTLE, D1]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('does not change the shown text when the store value changes while a keep-off confirmation is shown', async () => {
      addItems();
      paintTerrain();
      await press(generateButton());
      expectAsked(REMOVE_TEXT);
      keep.setGenerationKeepExisting(true);
      await settle(fixture);
      expectAsked(REMOVE_TEXT);
      expect(dialogText()).not.toContain('are kept');
    });

    it('uses the keep-off value captured at the press for Replace terrain after a later store change', async () => {
      addItems();
      paintTerrain();
      const spy = vi.spyOn(keep, 'generateMapFromDialog');
      await press(generateButton());
      keep.setGenerationKeepExisting(true);
      await settle(fixture);
      await press(button('Replace terrain'));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][1]).toBe(false);
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([D1]);
      expect(store.project.paths).toEqual([]);
    });

    it('does not change the shown text when the store value changes while a keep-on confirmation is shown', async () => {
      keep.setGenerationKeepExisting(true);
      addItems();
      paintTerrain();
      await press(generateButton());
      expectAsked(KEEP_TEXT);
      keep.setGenerationKeepExisting(false);
      await settle(fixture);
      expectAsked(KEEP_TEXT);
    });

    it('uses the keep-on value captured at the press for Replace terrain after a later store change', async () => {
      keep.setGenerationKeepExisting(true);
      addItems();
      paintTerrain();
      const spy = vi.spyOn(keep, 'generateMapFromDialog');
      await press(generateButton());
      keep.setGenerationKeepExisting(false);
      await settle(fixture);
      await press(button('Replace terrain'));
      expect(spy.mock.calls[0][1]).toBe(true);
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([CASTLE, D1]);
    });
  });

  describe('confirmation with the box off', () => {
    beforeEach(async () => {
      await mount();
    });

    it('asks instead of generating on an all-Sea map that has only one symbol', async () => {
      store.project.symbols.push({ ...CASTLE });
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expectAsked(REMOVE_TEXT);
    });

    it('asks instead of generating on an all-Sea map that has only one path', async () => {
      store.project.paths.push(clone(ROAD));
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expectAsked(REMOVE_TEXT);
    });

    it('asks instead of generating on an all-Sea map that has only one label', async () => {
      store.project.labels.push({ ...LABEL });
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expectAsked(REMOVE_TEXT);
    });

    it('asks with the removal text on painted terrain without items', async () => {
      paintTerrain();
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expectAsked(REMOVE_TEXT);
      expect(dialogText()).not.toContain('are kept');
    });

    it('asks with the removal text on painted terrain with items', async () => {
      paintTerrain();
      addItems();
      await press(generateButton());
      expectAsked(REMOVE_TEXT);
    });

    it('generates with removal after Replace terrain and hides the confirmation', async () => {
      addItems();
      await press(generateButton());
      await press(button('Replace terrain'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeButton('Replace terrain')).toBeNull();
      await finish(0, resultOf([0], [D1, D2]));
      expect(store.project.symbols).toEqual([D1, D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
    });

    it('changes nothing on Back and focuses Generate', async () => {
      addItems();
      const terrain = store.project.terrain.slice();
      await press(generateButton());
      await press(button('Back'));
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(client.generate).not.toHaveBeenCalled();
      expectItemsUntouched();
      expect(bytesEqual(terrain, store.project.terrain)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(document.activeElement).toBe(generateButton());
    });

    it('generates at once on an empty all-Sea map with no confirmation', async () => {
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(dialogText()).not.toContain(FIRST_SENTENCE);
      expect(keep.generationKeepExisting()).toBe(false);
    });
  });

  describe('skip rule with the box off', () => {
    beforeEach(async () => {
      await mount();
    });

    it('skips the confirmation for a second keep-off Generate after a keep-off dialog generation with decorations', async () => {
      await firstClearedGeneration([D1]);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(maybeButton('Replace terrain')).toBeNull();
    });

    it('skips the confirmation for a second keep-off Generate after a keep-off dialog generation without decorations', async () => {
      await firstClearedGeneration([]);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(maybeButton('Replace terrain')).toBeNull();
    });

    it('asks a keep-off Generate after a keep-on dialog generation on a painted map', async () => {
      keep.setGenerationKeepExisting(true);
      addItems();
      await press(generateButton());
      await finish(0, resultOf([0], [D1]));
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      keep.setGenerationKeepExisting(false);
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('keep off asks again after an undo of the keep-off generation', async () => {
      await firstClearedGeneration();
      store.undo();
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('keep off asks again after an undo and a redo of the keep-off generation', async () => {
      await firstClearedGeneration();
      store.undo();
      store.redo();
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('keep off asks again after a stroke that follows a keep-off generation', async () => {
      await firstClearedGeneration();
      strokeAtCentre();
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('keep off asks again after a symbol is placed following a keep-off generation', async () => {
      await firstClearedGeneration();
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 20 });
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('keep off asks again after a generateMap call that follows a keep-off dialog generation', async () => {
      await firstClearedGeneration();
      const plain = gen.generateMap(PLAIN_OPTS);
      client.calls[1].resolve(resultOf([1]));
      await plain;
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expectAsked(REMOVE_TEXT);
    });

    it('asks again after an opened project that is painted', async () => {
      await firstClearedGeneration();
      const opened = createMapProject({ width: 64, height: 48 });
      opened.terrain[4] = TerrainCode.Land;
      store.loadProject(opened);
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('asks again after an opened project that only has a label', async () => {
      await firstClearedGeneration();
      const opened = createMapProject({ width: 64, height: 48 });
      opened.labels.push({ ...LABEL });
      store.loadProject(opened);
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(REMOVE_TEXT);
    });

    it('generates at once after New because the new map has nothing to lose', async () => {
      await firstClearedGeneration();
      store.newProject();
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(maybeButton('Replace terrain')).toBeNull();
    });
  });

  describe('confirmation with the box on', () => {
    beforeEach(async () => {
      await mount();
      keep.setGenerationKeepExisting(true);
      await settle(fixture);
    });

    it('generates at once on an all-Sea map that only has items and keeps them', async () => {
      addItems();
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeButton('Replace terrain')).toBeNull();
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([CASTLE, D1]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('asks with the keep text on painted terrain', async () => {
      paintTerrain();
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expectAsked(KEEP_TEXT);
      expect(dialogText()).not.toContain('removed too');
    });

    it('asks with the keep text on painted terrain that also has items, and keeps them after Replace terrain', async () => {
      paintTerrain();
      addItems();
      await press(generateButton());
      expectAsked(KEEP_TEXT);
      await press(button('Replace terrain'));
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([CASTLE, D1]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('skips the confirmation after a keep-on dialog generation', async () => {
      paintTerrain();
      await press(generateButton());
      await press(button('Replace terrain'));
      await finish(0, resultOf([0]));
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(maybeButton('Replace terrain')).toBeNull();
    });

    it('also skips the confirmation after a keep-off dialog generation', async () => {
      keep.setGenerationKeepExisting(false);
      await settle(fixture);
      await firstClearedGeneration();
      expect(dlg.dialogGenerationOnTop()).toBe(true);
      keep.setGenerationKeepExisting(true);
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(maybeButton('Replace terrain')).toBeNull();
    });

    it('asks again after a stroke that follows a keep-off dialog generation', async () => {
      keep.setGenerationKeepExisting(false);
      await settle(fixture);
      await firstClearedGeneration();
      keep.setGenerationKeepExisting(true);
      strokeAtCentre();
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expectAsked(KEEP_TEXT);
    });
  });

  describe('repeated tries with the box off', () => {
    beforeEach(async () => {
      await mount();
    });

    it('leaves only the newest decorations and one undo restores the previous attempt', async () => {
      await firstClearedGeneration([D1]);
      expect(store.project.symbols).toEqual([D1]);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      await finish(1, resultOf([1], [D2]));
      expect(store.project.symbols).toEqual([D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
      store.undo();
      expect(store.project.symbols).toEqual([D1]);
    });
  });
});
