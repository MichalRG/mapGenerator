import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import type { PlacedLabel } from '../../map/labels';
import type { MapLayer } from '../../map/layers';
import { createMapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import type { PlacedSymbol } from '../../map/symbols';
import {
  EditorStore,
  type GenerateDialogState,
  type GenerateKeepChoice,
  type LayerLocking,
  type MapGeneration,
} from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

/**
 * The Generate dialog with locked layers (P1 LAYERS L2, AC19): when a layer that the request would
 * change is locked, pressing Generate opens no confirmation, shows the store's message in the dialog's
 * role=status line, never shows 'Generating…' and leaves the map as it was. After the unlock the S5b and
 * S5d confirmation rules apply again. The component is mounted alone (TestBed puts it on a plain div),
 * so nothing asserts ancestors. New store members are reached through `store as unknown as <Interface>`.
 */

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

describe('GenerateDialog with locked layers', () => {
  let fixture: ComponentFixture<GenerateDialog>;
  let store: EditorStore;
  let dlg: GenerateDialogState;
  let gen: MapGeneration;
  let keep: GenerateKeepChoice;
  let locks: LayerLocking;
  let client: FakeClient;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [EditorStore, { provide: SeedSource, useValue: { next: () => 4242 } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    dlg = store as unknown as GenerateDialogState;
    gen = store as unknown as MapGeneration;
    keep = store as unknown as GenerateKeepChoice;
    locks = store as unknown as LayerLocking;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mount(): Promise<void> {
    dlg.openGenerateDialog();
    fixture = TestBed.createComponent(GenerateDialog);
    await settle(fixture);
    await settle(fixture);
  }

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function dialog(): HTMLElement {
    const el = root().querySelector<HTMLElement>('[role="dialog"]');
    if (!el) throw new Error('the dialog is not rendered');
    return el;
  }

  function maybeButton(text: string): HTMLButtonElement | null {
    return Array.from(dialog().querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === text) ?? null;
  }

  function button(text: string): HTMLButtonElement {
    const found = maybeButton(text);
    if (!found) throw new Error(`no button ${text}`);
    return found;
  }

  /** The text of the dialog's status line. */
  function status(): string {
    const el = dialog().querySelector('[role="status"]');
    if (!el) throw new Error('the dialog has no status line');
    return (el.textContent ?? '').trim();
  }

  async function press(el: HTMLElement): Promise<void> {
    el.click();
    await settle(fixture);
    await settle(fixture);
  }

  function lock(...ids: MapLayer[]): void {
    for (const id of ids) {
      expect(locks.setLayerLocked(id, true), `lock ${id}`).toBe(true);
      expect(locks.isLayerLocked(id), `${id} is locked`).toBe(true);
    }
  }

  function paintTerrain(): void {
    store.project.terrain[10] = TerrainCode.Land;
  }

  function addItems(): void {
    store.project.symbols.push({ ...SYMBOL });
    store.project.paths.push(JSON.parse(JSON.stringify(PATH)) as PlacedPath);
    store.project.labels.push({ ...LABEL });
  }

  function resultOf(flip: number[] = [0]): Record<string, unknown> {
    const p = store.project;
    const terrain = p.terrain.slice();
    const biome = p.biome.slice();
    for (const i of flip) {
      terrain[i] = (terrain[i] + 1) % 3;
      biome[i] = 0;
    }
    return { columns: p.columns, rows: p.rows, terrain, biome, symbols: [] };
  }

  /** Presses Generate and checks that nothing was asked, started or changed, and that the status says why. */
  async function expectMessage(message: string): Promise<void> {
    const terrain = store.project.terrain.slice();
    const items = JSON.stringify([store.project.symbols, store.project.paths, store.project.labels]);
    await press(button('Generate'));
    expect(maybeButton('Replace terrain'), 'no confirmation').toBeNull();
    expect(maybeButton('Generating…'), 'no running state').toBeNull();
    expect(status()).toBe(message);
    expect(client.calls.length, 'no request').toBe(0);
    expect(gen.generating()).toBe(false);
    expect(bytesEqual(store.project.terrain, terrain), 'terrain unchanged').toBe(true);
    expect(JSON.stringify([store.project.symbols, store.project.paths, store.project.labels]), 'items unchanged').toBe(items);
    expect(store.canUndo()).toBe(false);
  }

  it('shows the Land lock message and no confirmation on a painted map with keep on', async () => {
    paintTerrain();
    keep.setGenerationKeepExisting(true);
    lock('land');
    await mount();
    await expectMessage('Map not generated: the Land layer is locked.');
  });

  it('shows the Land lock message and no confirmation with keep off while items exist', async () => {
    paintTerrain();
    addItems();
    expect(keep.generationKeepExisting()).toBe(false);
    lock('land');
    await mount();
    await expectMessage('Map not generated: the Land layer is locked.');
  });

  it('shows the Labels lock message with keep off, where the request would clear the labels', async () => {
    addItems();
    lock('labels');
    await mount();
    await expectMessage('Map not generated: the Labels layer is locked.');
  });

  it('names every blocking layer, in the order of the Layers list', async () => {
    addItems();
    lock('water', 'paths', 'labels');
    await mount();
    await expectMessage('Map not generated: the Labels, Paths and Water layers are locked.');
  });

  it('still asks for the confirmation with keep on when only Labels is locked', async () => {
    paintTerrain();
    keep.setGenerationKeepExisting(true);
    lock('labels');
    (store as EditorStore & { setGenerationNameSettlements(input: unknown): void }).setGenerationNameSettlements(false);
    await mount();
    await press(button('Generate'));
    expect(maybeButton('Replace terrain')).not.toBeNull();
    expect(client.calls.length).toBe(0);
    expect(status()).not.toContain('locked');
  });

  it('works as before once the layer is unlocked: it asks, then generates', async () => {
    paintTerrain();
    keep.setGenerationKeepExisting(true);
    lock('land');
    await mount();
    await press(button('Generate'));
    expect(status()).toBe('Map not generated: the Land layer is locked.');
    expect(maybeButton('Replace terrain')).toBeNull();

    expect(locks.setLayerLocked('land', false)).toBe(true);
    await settle(fixture);
    await press(button('Generate'));
    expect(maybeButton('Replace terrain')).not.toBeNull();
    expect(client.calls.length).toBe(0);
    await press(button('Replace terrain'));
    expect(client.calls.length).toBe(1);
    client.calls[0].resolve(resultOf([0]));
    await tick();
    await settle(fixture);
    await settle(fixture);
    expect(status()).toBe('Map generated.');
    expect(store.canUndo()).toBe(true);
  });

  it('applies nothing when a lock appears while the confirmation is open', async () => {
    paintTerrain();
    keep.setGenerationKeepExisting(true);
    await mount();
    await press(button('Generate'));
    expect(maybeButton('Replace terrain')).not.toBeNull();
    const terrain = store.project.terrain.slice();
    lock('water');
    await press(button('Replace terrain'));
    expect(client.calls.length).toBe(0);
    expect(gen.generating()).toBe(false);
    expect(status()).toBe('Map not generated: the Water layer is locked.');
    expect(bytesEqual(store.project.terrain, terrain)).toBe(true);
    expect(store.canUndo()).toBe(false);
  });
});
