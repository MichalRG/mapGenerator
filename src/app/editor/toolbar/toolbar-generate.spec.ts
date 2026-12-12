import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { Subscription } from 'rxjs';
import { App } from '../../app';
import { TerrainCode } from '../../map/catalog';
import type { PlacedLabel } from '../../map/labels';
import { createMapProject, type CellRect } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import type { PlacedSymbol } from '../../map/symbols';
import {
  EditorStore,
  type GenerateDialogState,
  type MapGeneration,
  type PathEditing,
} from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { SeedSource } from '../seed-source';
import type { ToolId } from '../tools';

/**
 * The Generate… menu button and the dialog it opens, through the whole App. The dialog is opened by
 * clicking the menu button. Generation runs through a fake client whose requests stay pending until
 * the spec settles them; the seed comes from a SeedSource double. New and Open are driven through the
 * store, because the backdrop makes the menu bar unreachable by pointer while the dialog is open.
 * Nothing here calls undo or redo to inspect state while a draft, drag or request is open.
 */

const GENERATE = 'Generate…';
// The first sentence is shared by the keep and remove variants of the confirmation.
const CONFIRM_TEXT = 'Replace the terrain and biomes of this map?';
const OPTS = { seed: 9, style: 'islands', landAmount: 0.4, decorate: true };
// 64 x 48 map units give a 16 x 12 cell grid.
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

function bytesAllEqual(a: Uint8Array, value: number): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== value) return false;
  }
  return true;
}

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('Generate… menu button and dialog', () => {
  let fixture: ComponentFixture<App>;
  let root: HTMLElement;
  let store: EditorStore;
  let dlg: GenerateDialogState;
  let gen: MapGeneration;
  let paths: PathEditing;
  let client: FakeClient;
  let seedCalls = 0;
  let seedNext: Mock<() => number>;
  const subscriptions: Subscription[] = [];

  beforeEach(async () => {
    seedCalls = 0;
    seedNext = vi.fn<() => number>(() => 5000 + ++seedCalls);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: SeedSource, useValue: { next: seedNext } }],
    }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    dlg = store as unknown as GenerateDialogState;
    gen = store as unknown as MapGeneration;
    paths = store as unknown as PathEditing;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
    await settle(fixture);
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  const text = (el: Element | null | undefined): string => (el?.textContent ?? '').trim();
  const all = <T extends Element = HTMLElement>(selector: string): T[] =>
    Array.from(root.querySelectorAll<T>(selector));

  const menuButtons = (): HTMLButtonElement[] => all<HTMLButtonElement>('nav.menu-bar .menu-actions button');
  const dialogs = (): HTMLElement[] => all('[role="dialog"]');
  const backdrops = (): HTMLElement[] => all('[data-testid="generate-backdrop"]');

  /** With the dialog closed, only the named map-setting checkboxes of the menu bar are allowed. */
  function expectOnlyMenuBarSettingBoxes(): void {
    for (const box of all<HTMLInputElement>('input[type="checkbox"]')) {
      if (box.closest('[aria-label="Properties"]') &&
          (box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent?.trim()) === 'Randomise texture') continue;
      // The Soft coast checkbox sits in the Coast fieldset of the Properties panel.
      if (box.matches('[aria-label="Properties"] fieldset.coast #map-soft-coast')) continue;
      expect(['map-frame', 'map-compass', 'map-legend', 'map-scale-bar'], `unexpected checkbox #${box.id}`).toContain(box.id);
      expect(box.closest('nav.menu-bar'), `#${box.id} must sit in the menu bar`).not.toBeNull();
    }
  }

  function generateMenuButton(): HTMLButtonElement {
    const found = menuButtons().find((b) => text(b) === GENERATE);
    if (!found) throw new Error('no Generate… menu button');
    return found;
  }

  function dialog(): HTMLElement {
    const el = dialogs()[0];
    if (!el) throw new Error('the dialog is not rendered');
    return el;
  }

  function dialogButton(label: string): HTMLButtonElement {
    const found = Array.from(dialog().querySelectorAll('button')).find((b) => text(b) === label);
    if (!found) throw new Error(`no dialog button ${label}`);
    return found;
  }

  const maybeDialogButton = (label: string): HTMLButtonElement | undefined =>
    dialogs().length === 0
      ? undefined
      : Array.from(dialog().querySelectorAll('button')).find((b) => text(b) === label);

  function dialogControl(label: string): HTMLInputElement {
    const l = Array.from(dialog().querySelectorAll('label')).find((el) => text(el) === label);
    if (!l) throw new Error(`no label ${label}`);
    const control = dialog().querySelector(`[id="${String(l.getAttribute('for'))}"]`);
    if (!control) throw new Error(`label ${label} controls nothing`);
    return control as HTMLInputElement;
  }

  const dialogText = (): string => (dialog().textContent ?? '').replace(/\s+/g, ' ');
  const statusText = (): string => text(dialog().querySelector('[role="status"]'));

  async function open(): Promise<void> {
    generateMenuButton().click();
    await settle(fixture);
    await settle(fixture);
  }

  async function press(el: HTMLElement): Promise<void> {
    el.click();
    await settle(fixture);
    await settle(fixture);
  }

  async function close(): Promise<void> {
    await press(dialogButton('Close'));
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

  function strokeAtCentre(): void {
    store.selectTool(tid('land'));
    store.beginStroke({ x: 32, y: 24 });
    store.endStroke();
  }

  describe('menu button', () => {
    it('comes after Export PNG and before Undo in .menu-actions, with at most Export… between them', () => {
      const labels = menuButtons().map((b) => text(b));
      expect(labels.slice(0, 4)).toEqual(['New', 'Open', 'Save', 'Export PNG']);
      const generateAt = labels.indexOf(GENERATE);
      expect(generateAt).toBeGreaterThan(3);
      expect(generateAt).toBeLessThan(labels.indexOf('Undo'));
      const between = labels.slice(4, generateAt);
      expect(between.length).toBeLessThanOrEqual(1);
      for (const label of between) expect(label).toBe('Export…');
    });

    it('appears exactly once in the menu bar', () => {
      expect(all('nav.menu-bar button').filter((b) => text(b) === GENERATE).length).toBe(1);
    });

    it('is a plain button without aria-pressed', () => {
      const button = generateMenuButton();
      expect(button.getAttribute('type')).toBe('button');
      expect(button.hasAttribute('aria-pressed')).toBe(false);
    });

    it('is enabled in a new editor', () => {
      expect(generateMenuButton().disabled).toBe(false);
    });

    it('stays enabled while a generation is running', async () => {
      void gen.generateMap(OPTS);
      await settle(fixture);
      expect(gen.generating()).toBe(true);
      expect(generateMenuButton().disabled).toBe(false);
    });

    it('keeps New, Open, Save and Export PNG as the first four buttons and adds no Menu, Import, Theme, Assets or Help button', () => {
      expect(menuButtons().slice(0, 4).map((b) => text(b))).toEqual(['New', 'Open', 'Save', 'Export PNG']);
      const labels = all('button').map((b) => text(b));
      for (const forbidden of ['Menu', 'Import', 'Theme', 'Assets', 'Help']) {
        expect(labels).not.toContain(forbidden);
      }
    });
  });

  describe('closed state', () => {
    it('renders no dialog and no backdrop', () => {
      expect(dialogs().length).toBe(0);
      expect(backdrops().length).toBe(0);
    });

    it('renders no checkbox', () => {
      expectOnlyMenuBarSettingBoxes();
    });

    it('renders no Generate, New seed, Close, Replace terrain or Back button', () => {
      const labels = all('button').map((b) => text(b));
      for (const absent of ['Generate', 'New seed', 'Close', 'Replace terrain', 'Back']) {
        expect(labels).not.toContain(absent);
      }
    });

    it('renders no dialog again after Close', async () => {
      await open();
      await close();
      expect(dialogs().length).toBe(0);
      expect(backdrops().length).toBe(0);
      expectOnlyMenuBarSettingBoxes();
    });

    it('renders no dialog again after Escape', async () => {
      await open();
      key(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(dialogs().length).toBe(0);
      expect(backdrops().length).toBe(0);
    });
  });

  describe('opening', () => {
    it('renders exactly one modal dialog', async () => {
      await open();
      expect(dialogs().length).toBe(1);
      expect(dialog().getAttribute('aria-modal')).toBe('true');
    });

    it('labels the dialog by a heading whose text is Generate map', async () => {
      await open();
      const id = dialog().getAttribute('aria-labelledby');
      expect(id).toBeTruthy();
      expect(text(root.querySelector(`[id="${String(id)}"]`))).toBe('Generate map');
    });

    it('renders the dialog outside aside.tools, aside.properties, nav.menu-bar and app-map-canvas', async () => {
      await open();
      for (const container of ['aside.tools', 'aside.properties', 'nav.menu-bar', 'app-map-canvas']) {
        expect(dialog().closest(container)).toBeNull();
      }
    });

    it('renders a backdrop outside app-map-canvas', async () => {
      await open();
      expect(backdrops().length).toBe(1);
      const backdrop = backdrops()[0];
      expect(backdrop.closest('app-map-canvas')).toBeNull();
      expect(root.querySelector('app-map-canvas')?.contains(backdrop)).toBe(false);
    });

    it('does not close when the backdrop is clicked', async () => {
      await open();
      await press(backdrops()[0]);
      expect(dialogs().length).toBe(1);
      expect(dlg.generateDialogOpen()).toBe(true);
    });

    it('does not create a second dialog when Generate… is clicked again', async () => {
      await open();
      await press(generateMenuButton());
      expect(dialogs().length).toBe(1);
      expect(backdrops().length).toBe(1);
    });

    it('moves focus into the dialog', async () => {
      await open();
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('moves focus to the Style select', async () => {
      await open();
      expect(document.activeElement).toBe(dialogControl('Style'));
    });

    it('has one role status element and no role alert element in the dialog', async () => {
      await open();
      expect(dialog().querySelectorAll('[role="status"]').length).toBe(1);
      expect(dialog().querySelectorAll('[role="alert"]').length).toBe(0);
    });

    it('keeps at most one role alert in the whole document', async () => {
      await open();
      expect(all('[role="alert"]').length).toBeLessThanOrEqual(1);
    });

    it('keeps the Properties panel free of buttons and the Tools strip free of dialog controls', async () => {
      await open();
      expect(all('aside.properties button').filter((b) => !b.matches('fieldset.coast button.coast-color-reset')).length).toBe(0);
      for (const box of all<HTMLInputElement>('aside.properties input[type="checkbox"]'))
        expect(box.matches('fieldset.coast #map-soft-coast') ||
          (box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent?.trim()) === 'Randomise texture', `unexpected checkbox #${box.id}`).toBe(true);
      expect(all('aside.tools input').length).toBe(0);
    });

    it('shows the fresh seed from the seed source', async () => {
      await open();
      expect(dialogControl('Seed').value).toBe('5001');
      expect(seedNext).toHaveBeenCalledTimes(1);
    });
  });

  describe('closing', () => {
    it('Close closes the dialog and returns focus to the Generate… button', async () => {
      await open();
      await close();
      expect(dialogs().length).toBe(0);
      expect(document.activeElement).toBe(generateMenuButton());
    });

    it('Escape dispatched on document.body closes it and returns focus to Generate…', async () => {
      await open();
      key(document.body, { key: 'Escape' });
      await settle(fixture);
      await settle(fixture);
      expect(dialogs().length).toBe(0);
      expect(document.activeElement).toBe(generateMenuButton());
    });

    it('Escape dispatched on a dialog button closes it and returns focus to Generate…', async () => {
      await open();
      const closeButton = dialogButton('Close');
      closeButton.focus();
      key(closeButton, { key: 'Escape' });
      await settle(fixture);
      await settle(fixture);
      expect(dialogs().length).toBe(0);
      expect(document.activeElement).toBe(generateMenuButton());
    });

    it('Escape dispatched on a dialog input closes it and returns focus to Generate…', async () => {
      await open();
      const seed = dialogControl('Seed');
      seed.focus();
      key(seed, { key: 'Escape' });
      await settle(fixture);
      await settle(fixture);
      expect(dialogs().length).toBe(0);
      expect(document.activeElement).toBe(generateMenuButton());
    });

    it('shows another seed when it is closed and opened again', async () => {
      await open();
      expect(dialogControl('Seed').value).toBe('5001');
      await close();
      await open();
      expect(dialogControl('Seed').value).toBe('5002');
      expect(seedNext).toHaveBeenCalledTimes(2);
    });

    it('asks the seed source again and shows the result when New seed is pressed', async () => {
      await open();
      seedNext.mockReturnValueOnce(31337);
      await press(dialogButton('New seed'));
      expect(dialogControl('Seed').value).toBe('31337');
      expect(seedNext).toHaveBeenCalledTimes(2);
    });

    it('keeps style, land amount and decorations across closing and opening', async () => {
      await open();
      const style = dialogControl('Style');
      style.value = 'archipelago';
      style.dispatchEvent(new Event('change', { bubbles: true }));
      const box = Array.from(dialog().querySelectorAll<HTMLInputElement>('input[type="number"]')).find(
        (el) => el !== dialogControl('Seed'),
      );
      if (!box) throw new Error('no land amount number box');
      box.value = '0.6';
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await press(dialogControl('Decorations'));
      await close();
      await open();
      expect(dialogControl('Style').value).toBe('archipelago');
      expect(Number(dialogControl('Land amount').value)).toBeCloseTo(0.6, 5);
      expect(dialogControl('Decorations').checked).toBe(false);
    });

    it('keeps the remembered controls across New', async () => {
      await open();
      const style = dialogControl('Style');
      style.value = 'pangaea';
      style.dispatchEvent(new Event('change', { bubbles: true }));
      await close();
      store.newProject();
      await settle(fixture);
      await open();
      expect(dialogControl('Style').value).toBe('pangaea');
    });
  });

  describe('closing while generating', () => {
    it('applies the pending result as exactly one undo step after Close, and shows Generating… when reopened', async () => {
      await open();
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      await close();
      expect(dialogs().length).toBe(0);
      expect(gen.generating()).toBe(true);
      expect(document.activeElement).toBe(generateMenuButton());

      await open();
      expect(dialogButton('Generating…').disabled).toBe(true);
      expect(dialogControl('Style').disabled).toBe(true);
      expect(dialogControl('Seed').value).toBe('5002');
      expect(dialogButton('Close').disabled).toBe(false);

      await finish(0, resultOf([0, 1]));
      expect(gen.generating()).toBe(false);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(bytesAllEqual(store.project.terrain, 0)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('closes on Escape while generating and keeps the request running', async () => {
      await open();
      await press(dialogButton('Generate'));
      key(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(dialogs().length).toBe(0);
      expect(gen.generating()).toBe(true);
      await finish(0, resultOf([0]));
      expect(store.canUndo()).toBe(true);
    });
  });

  describe('shortcuts while the dialog is open', () => {
    function placeOneSymbol(): void {
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 20 });
    }

    it('ignores Ctrl+Z on document.body', async () => {
      placeOneSymbol();
      await open();
      key(document.body, { key: 'z', ctrlKey: true });
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);
    });

    it('ignores Ctrl+Z on a dialog button', async () => {
      placeOneSymbol();
      await open();
      const button = dialogButton('New seed');
      button.focus();
      key(button, { key: 'z', ctrlKey: true });
      expect(store.project.symbols.length).toBe(1);
    });

    it('ignores Ctrl+Z on a dialog field', async () => {
      placeOneSymbol();
      await open();
      const seed = dialogControl('Seed');
      seed.focus();
      key(seed, { key: 'z', ctrlKey: true });
      expect(store.project.symbols.length).toBe(1);
    });

    it('ignores Ctrl+Y on document.body', async () => {
      placeOneSymbol();
      store.undo();
      await open();
      key(document.body, { key: 'y', ctrlKey: true });
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
    });

    it('keeps the selected symbol when Delete is pressed on a dialog button', async () => {
      store.project.symbols.push({ ...CASTLE });
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt({ x: 32, y: 24 });
      await open();
      const button = dialogButton('New seed');
      button.focus();
      key(button, { key: 'Delete' });
      key(document.body, { key: 'Backspace' });
      expect(store.project.symbols.length).toBe(1);
    });

    it('keeps an open path draft when Enter is pressed on document.body', async () => {
      store.selectTool(tid('draw-path'));
      paths.addPathPoint({ x: 10, y: 10 });
      paths.addPathPoint({ x: 50, y: 10 });
      await open();
      key(document.body, { key: 'Enter' });
      expect(paths.draftPath()).not.toBeNull();
      expect(store.project.paths.length).toBe(0);
    });

    it('closes the dialog on Escape and keeps an open path draft', async () => {
      store.selectTool(tid('draw-path'));
      paths.addPathPoint({ x: 10, y: 10 });
      paths.addPathPoint({ x: 50, y: 10 });
      await open();
      key(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(dialogs().length).toBe(0);
      expect(paths.draftPath()).not.toBeNull();
    });

    it('works again after the dialog closes', async () => {
      placeOneSymbol();
      await open();
      await close();
      key(document.body, { key: 'z', ctrlKey: true });
      expect(store.project.symbols.length).toBe(0);
    });
  });

  describe('confirmation and repeated tries', () => {
    it('generates without asking on an all-Sea map', async () => {
      await open();
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeDialogButton('Replace terrain')).toBeUndefined();
    });

    it('shows the confirmation text with Replace terrain and Back on a painted map', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      expect(client.generate).not.toHaveBeenCalled();
      expect(dialogText()).toContain(CONFIRM_TEXT);
      expect(maybeDialogButton('Replace terrain')).toBeDefined();
      expect(maybeDialogButton('Back')).toBeDefined();
    });

    it('moves focus to Generate when Back is pressed', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Back'));
      expect(maybeDialogButton('Replace terrain')).toBeUndefined();
      expect(document.activeElement).toBe(dialogButton('Generate'));
      expect(client.generate).not.toHaveBeenCalled();
    });

    it('does not show a leftover confirmation when the dialog is opened again', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      key(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(client.generate).not.toHaveBeenCalled();
      await open();
      expect(maybeDialogButton('Replace terrain')).toBeUndefined();
      expect(dialogText()).not.toContain('Replace the terrain');
    });

    it('asks only once when several seeds are tried in a row', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      await finish(0, resultOf([0]));
      await press(dialogButton('New seed'));
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(dialogText()).not.toContain('Replace the terrain');
      await finish(1, resultOf([1]));
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(3);
    });

    it('asks again after a stroke that follows a dialog generation', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0]));
      strokeAtCentre();
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after an undo that follows a dialog generation', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0]));
      store.undo();
      await settle(fixture);
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after a redo that follows a dialog generation', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0]));
      store.undo();
      store.redo();
      await settle(fixture);
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after a generateMap call that did not come from the dialog', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0]));
      const plain = gen.generateMap(OPTS);
      client.calls[1].resolve(resultOf([1]));
      await plain;
      await settle(fixture);
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after New when the new map has been painted', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0]));
      store.newProject();
      store.project.terrain[10] = TerrainCode.Land;
      await settle(fixture);
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after Open of a project that is not all Sea', async () => {
      paintTerrain();
      await open();
      await press(dialogButton('Generate'));
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0]));
      const opened = createMapProject({ width: 64, height: 48 });
      opened.terrain[4] = TerrainCode.Water;
      store.loadProject(opened);
      await settle(fixture);
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });
  });

  describe('New and Open while the dialog is open', () => {
    it('resolves the pending request stale after New, keeps the dialog open and shows no status', async () => {
      await open();
      await press(dialogButton('Generate'));
      store.newProject();
      const fresh = store.project;
      await finish(0, {
        columns: fresh.columns,
        rows: fresh.rows,
        terrain: new Uint8Array(fresh.columns * fresh.rows).fill(2),
        biome: new Uint8Array(fresh.columns * fresh.rows),
        symbols: [{ ...D1 }],
      });
      expect(dialogs().length).toBe(1);
      expect(gen.generating()).toBe(false);
      expect(statusText()).toBe('');
      expect(bytesAllEqual(fresh.terrain, 0)).toBe(true);
      expect(fresh.symbols.length).toBe(0);
      expect(store.canUndo()).toBe(false);
      expect(dialogButton('Generate').disabled).toBe(false);
      expect(dialogControl('Style').disabled).toBe(false);
    });

    it('resolves the pending request stale after Open and asks no confirmation for the next Generate', async () => {
      await open();
      await press(dialogButton('Generate'));
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      await finish(0, resultOf([0]));
      expect(dialogs().length).toBe(1);
      expect(statusText()).toBe('');
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(dialogText()).not.toContain('Replace the terrain');
    });
  });

  describe('result and messages', () => {
    it('shows Map generated. and stays open after an applied generation', async () => {
      await open();
      await press(dialogButton('Generate'));
      await finish(0, resultOf([0]));
      expect(dialogs().length).toBe(1);
      expect(statusText()).toBe('Map generated.');
      expect(dialogControl('Seed').value).toBe('5001');
      expect(dialogButton('Generate').disabled).toBe(false);
    });

    it('shows the failure message in the dialog and keeps the menu bar free of role alert', async () => {
      await open();
      await press(dialogButton('Generate'));
      client.calls[0].reject(new Error('worker crashed'));
      await tick();
      await settle(fixture);
      expect(statusText()).toBe('Map not generated: the generator failed.');
      expect(all('[role="alert"]').length).toBe(0);
      expect(all('nav.menu-bar [role="alert"]').length).toBe(0);
    });
  });

  describe('canvas streams', () => {
    function watch(): { regions: CellRect[]; symbols: () => number } {
      const regions: CellRect[] = [];
      let symbols = 0;
      subscriptions.push(
        store.regionChanged.subscribe((r) => regions.push(r)),
        store.symbolsChanged.subscribe(() => symbols++),
      );
      return { regions, symbols: () => symbols };
    }

    it('fires regionChanged once with the full-map rect and no symbolsChanged without decorations', async () => {
      const w = watch();
      await open();
      await press(dialogButton('Generate'));
      await finish(0, resultOf([0]));
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols()).toBe(0);
    });

    it('fires symbolsChanged once when decorations were added', async () => {
      const w = watch();
      await open();
      await press(dialogButton('Generate'));
      await finish(0, resultOf([0], [D1, D2]));
      expect(w.regions).toEqual([FULL_RECT]);
      expect(w.symbols()).toBe(1);
      expect(store.project.symbols.length).toBe(2);
    });

    it('keeps the symbols, paths and labels placed before the generation', async () => {
      (dlg as unknown as { setGenerationKeepExisting?: (v: boolean) => void }).setGenerationKeepExisting?.(true);
      store.project.symbols.push({ ...CASTLE });
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      store.project.labels.push({ ...LABEL });
      await open();
      await press(dialogButton('Generate'));
      await finish(0, resultOf([0], [D1, D2]));
      expect(store.project.symbols).toEqual([CASTLE, D1, D2]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('sends the dialog values to the client with the map size', async () => {
      await open();
      await press(dialogButton('Generate'));
      expect(client.calls[0].request).toEqual({
        options: { seed: 5001, style: 'continents', landAmount: 0.4, decorate: true, mountainStyle: 'blended', terrainRelief: true, mirrorDecorations: true, generator: 'world', mountains: 'normal', mountainPasses: 'some', coastline: 'mixed', cliffs: 'some', wilds: 'light', seaCreatures: true, resources: 'some', crests: 'cities' },
        width: 64,
        height: 48,
      });
    });
  });
});
