import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { App } from '../../app';
import type { PlacedLabel } from '../../map/labels';
import { createMapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import type { PlacedSymbol } from '../../map/symbols';
import { EditorStore, type GenerateKeepChoice, type MapGeneration } from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { SeedSource } from '../seed-source';

/**
 * S5d through the whole App: the keep checkbox exists only inside the open Generate dialog, and a
 * Generate with the box off removes the items and is undone by one store undo. The canvas is not
 * exercised (getContext returns null under jsdom); New members are reached through GenerateKeepChoice.
 */

const GENERATE = 'Generate…';
const KEEP_LABEL = 'Keep existing symbols, paths, labels and regions';
const REMOVE_TEXT =
  'Replace the terrain and biomes of this map? Symbols, paths, labels and regions are removed too. Undo restores the previous map.';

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

describe('Generate dialog keep existing through the App', () => {
  let fixture: ComponentFixture<App>;
  let root: HTMLElement;
  let store: EditorStore;
  let keep: GenerateKeepChoice;
  let gen: MapGeneration;
  let client: FakeClient;
  let seedCalls = 0;

  beforeEach(async () => {
    seedCalls = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: SeedSource, useValue: { next: () => 5000 + ++seedCalls } }],
    }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    keep = store as unknown as GenerateKeepChoice;
    gen = store as unknown as MapGeneration;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element | null | undefined): string => (el?.textContent ?? '').trim();
  const all = <T extends Element = HTMLElement>(selector: string): T[] =>
    Array.from(root.querySelectorAll<T>(selector));

  const generateMenuButton = (): HTMLButtonElement => {
    const found = all<HTMLButtonElement>('nav.menu-bar .menu-actions button').find((b) => text(b) === GENERATE);
    if (!found) throw new Error('no Generate… menu button');
    return found;
  };

  function dialog(): HTMLElement {
    const el = all('[role="dialog"]')[0];
    if (!el) throw new Error('the dialog is not rendered');
    return el;
  }

  function dialogButton(label: string): HTMLButtonElement {
    const found = Array.from(dialog().querySelectorAll('button')).find((b) => text(b) === label);
    if (!found) throw new Error(`no dialog button ${label}`);
    return found;
  }

  const maybeDialogButton = (label: string): HTMLButtonElement | undefined =>
    all('[role="dialog"]').length === 0
      ? undefined
      : Array.from(dialog().querySelectorAll('button')).find((b) => text(b) === label);

  const keepBox = (): HTMLInputElement => {
    const box = dialog().querySelector<HTMLInputElement>('#generate-keep');
    if (!box) throw new Error('no keep checkbox');
    return box;
  };

  const dialogText = (): string => (dialog().textContent ?? '').replace(/\s+/g, ' ');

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

  function addItems(): void {
    store.project.symbols.push({ ...CASTLE });
    store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
    store.project.labels.push({ ...LABEL });
  }

  describe('checkbox placement', () => {
    it('is not rendered while the dialog is closed', () => {
      expect(all('#generate-keep').length).toBe(0);
    });

    it('is rendered once inside the open dialog and not inside the menu bar, Tools strip or Properties panel', async () => {
      await open();
      const boxes = all('#generate-keep');
      expect(boxes.length).toBe(1);
      expect(boxes[0].closest('[role="dialog"]')).not.toBeNull();
      expect(boxes[0].closest('nav.menu-bar')).toBeNull();
      expect(boxes[0].closest('aside.tools')).toBeNull();
      expect(boxes[0].closest('aside.properties')).toBeNull();
      expect(all('aside.properties #generate-keep').length).toBe(0);
      for (const box of all<HTMLInputElement>('aside.properties input[type="checkbox"]'))
        expect(box.matches('fieldset.coast #map-soft-coast') ||
          (box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent?.trim()) === 'Randomise texture', `unexpected checkbox #${box.id}`).toBe(true);
      expect(all('aside.tools input[type="checkbox"]').length).toBe(0);
    });

    it('is labelled with the exact text through its label element', async () => {
      await open();
      expect(text(dialog().querySelector('label[for="generate-keep"]'))).toBe(KEEP_LABEL);
    });

    it('is gone again after Close', async () => {
      await open();
      await press(dialogButton('Close'));
      expect(all('#generate-keep').length).toBe(0);
    });

    it('is unchecked in a new editor and checked again after a tick, Close and reopen', async () => {
      await open();
      expect(keepBox().checked).toBe(false);
      await press(keepBox());
      expect(keep.generationKeepExisting()).toBe(true);
      await press(dialogButton('Close'));
      await open();
      expect(keepBox().checked).toBe(true);
    });
  });

  describe('generating through the dialog', () => {
    it('removes the items with the box off, shows the removal text first, and one store undo restores them', async () => {
      addItems();
      await open();
      await press(dialogButton('Generate'));
      expect(client.generate).not.toHaveBeenCalled();
      expect(dialogText()).toContain(REMOVE_TEXT);
      await press(dialogButton('Replace terrain'));
      await finish(0, resultOf([0], [D1, D2]));
      expect(store.project.symbols).toEqual([D1, D2]);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels).toEqual([]);
      store.undo();
      expect(store.project.symbols).toEqual([CASTLE]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
      expect(store.canUndo()).toBe(false);
    });

    it('keeps the items with the box ticked and asks nothing on an all-Sea map', async () => {
      addItems();
      await open();
      await press(keepBox());
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeDialogButton('Replace terrain')).toBeUndefined();
      await finish(0, resultOf([0], [D1]));
      expect(store.project.symbols).toEqual([CASTLE, D1]);
      expect(store.project.paths).toEqual([ROAD]);
      expect(store.project.labels).toEqual([LABEL]);
    });

    it('generates at once with the box off on an empty all-Sea map', async () => {
      await open();
      await press(dialogButton('Generate'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeDialogButton('Replace terrain')).toBeUndefined();
    });

    it('leaves the box disabled while a request runs', async () => {
      await open();
      await press(dialogButton('Generate'));
      expect(gen.generating()).toBe(true);
      expect(keepBox().disabled).toBe(true);
      await finish(0, resultOf([0]));
      expect(keepBox().disabled).toBe(false);
    });
  });
});
