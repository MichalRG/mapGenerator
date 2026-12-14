import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { TerrainCode } from '../../map/catalog';
import { LANDMASS_STYLE_CATALOG } from '../../map/generation-options';
import type { PlacedLabel } from '../../map/labels';
import { createMapProject, type MapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import { MAX_SYMBOLS, type PlacedSymbol } from '../../map/symbols';
import { EditorStore, type GenerateDialogState, type MapGeneration } from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { SeedSource } from '../seed-source';
import type { ToolId } from '../tools';
import { GenerateDialog } from './generate-dialog';

/**
 * The Generate dialog component mounted alone: TestBed puts it on a plain <div> host, so nothing here
 * asserts ancestors. The dialog is opened in the store first (the Toolbar renders it only while open).
 * Generation runs through a fake client whose requests stay pending until the spec settles them; the
 * seed comes from a SeedSource double. Requests are observed through that client, not through spies.
 */

const LIMIT_MESSAGE = 'Map generated without some decorations: the map already has 10000 symbols.';
const FAILED_MESSAGE = 'Map not generated: the generator failed.';
const INVALID_RESULT_MESSAGE = 'Map not generated: the generator returned an invalid result.';
// The first sentence is shared by the keep and remove variants of the confirmation.
const CONFIRM_TEXT = 'Replace the terrain and biomes of this map?';
const PLAIN_OPTS = { seed: 9, style: 'islands', landAmount: 0.4, decorate: true };
const D1: PlacedSymbol = { kind: 'mountain', x: 20, y: 20, scale: 1 };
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

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function keydown(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('GenerateDialog', () => {
  let fixture: ComponentFixture<GenerateDialog>;
  let store: EditorStore;
  let dlg: GenerateDialogState;
  let gen: MapGeneration;
  let client: FakeClient;
  let seedCalls = 0;
  let seedNext: Mock<() => number>;
  const outside: HTMLElement[] = [];

  beforeEach(async () => {
    seedCalls = 0;
    seedNext = vi.fn<() => number>(() => 5000 + ++seedCalls);
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [EditorStore, { provide: SeedSource, useValue: { next: seedNext } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    dlg = store as unknown as GenerateDialogState;
    gen = store as unknown as MapGeneration;
    client = new FakeClient();
    gen.setGenerationClient(client as unknown as GenerationClient);
  });

  afterEach(() => {
    for (const el of outside.splice(0)) el.remove();
    vi.restoreAllMocks();
  });

  /** Opens the dialog in the store and mounts the component, like the Toolbar does. */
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

  function controlFor(text: string): HTMLElement {
    const label = Array.from(dialog().querySelectorAll('label')).find((l) => (l.textContent ?? '').trim() === text);
    if (!label) throw new Error(`no label ${text}`);
    const forId = label.getAttribute('for');
    const control = forId
      ? dialog().querySelector<HTMLElement>(`[id="${forId}"]`)
      : label.querySelector<HTMLElement>('input, select');
    if (!control) throw new Error(`label ${text} controls nothing`);
    return control;
  }

  const styleSelect = (): HTMLSelectElement => controlFor('Style') as HTMLSelectElement;
  const slider = (): HTMLInputElement => controlFor('Land amount') as HTMLInputElement;
  const seedInput = (): HTMLInputElement => controlFor('Seed') as HTMLInputElement;
  const decorations = (): HTMLInputElement => controlFor('Decorations') as HTMLInputElement;

  function landBox(): HTMLInputElement {
    const boxes = Array.from(dialog().querySelectorAll<HTMLInputElement>('input[type="number"]')).filter(
      (el) => el !== seedInput(),
    );
    if (boxes.length !== 1) throw new Error(`expected one land amount number box, found ${String(boxes.length)}`);
    return boxes[0];
  }

  function maybeButton(text: string): HTMLButtonElement | null {
    const found = Array.from(dialog().querySelectorAll('button')).find((b) => (b.textContent ?? '').trim() === text);
    return found ?? null;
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

  const statusText = (): string => (dialog().querySelector('[role="status"]')?.textContent ?? '').trim();
  const dialogText = (): string => (dialog().textContent ?? '').replace(/\s+/g, ' ');

  function enabledFocusables(): HTMLElement[] {
    return Array.from(dialog().querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]')).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('tabindex') !== '-1',
    );
  }

  function commit(input: HTMLInputElement, value: string, type: 'change' | 'input' = 'change'): void {
    input.value = value;
    input.dispatchEvent(new Event(type, { bubbles: true }));
  }

  async function press(el: HTMLElement): Promise<void> {
    el.click();
    await settle(fixture);
    await settle(fixture);
  }

  /** A result for the current project with the given cells changed, plus optional decorations. */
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

  async function fail(index: number): Promise<void> {
    client.calls[index].reject(new Error('worker crashed'));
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

  describe('structure', () => {
    beforeEach(async () => {
      await mount();
    });

    it('renders one dialog with aria-modal true', () => {
      expect(root().querySelectorAll('[role="dialog"]').length).toBe(1);
      expect(dialog().getAttribute('aria-modal')).toBe('true');
    });

    it('labels the dialog through aria-labelledby with the heading Generate map', () => {
      const id = dialog().getAttribute('aria-labelledby');
      expect(id).toBeTruthy();
      const heading = root().querySelector(`[id="${String(id)}"]`);
      expect(heading).not.toBeNull();
      expect((heading?.textContent ?? '').trim()).toBe('Generate map');
    });

    it('renders a backdrop element', () => {
      const backdrop = root().querySelector('[data-testid="generate-backdrop"]');
      expect(backdrop).not.toBeNull();
      expect(backdrop?.closest('app-map-canvas')).toBeNull();
    });

    it('keeps the dialog open when the backdrop is clicked', async () => {
      const backdrop = root().querySelector<HTMLElement>('[data-testid="generate-backdrop"]');
      backdrop?.click();
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(true);
      expect(root().querySelectorAll('[role="dialog"]').length).toBe(1);
    });

    it('has a Style select with the visible label Style', () => {
      expect(styleSelect().tagName).toBe('SELECT');
    });

    it('has a range input with the visible label Land amount', () => {
      expect(slider().tagName).toBe('INPUT');
      expect(slider().type).toBe('range');
    });

    it('has a land amount number box with its own accessible name', () => {
      const box = landBox();
      expect(box.type).toBe('number');
      expect((box.getAttribute('aria-label') ?? '').toLowerCase()).toContain('land amount');
      expect(box).not.toBe(slider());
    });

    it('has a Seed number input with the visible label Seed', () => {
      expect(seedInput().type).toBe('number');
    });

    it('has a New seed button', () => {
      expect(button('New seed')).toBeTruthy();
    });

    it('G1 Decorations describes biome decorations and sparse open seas through its linked hint', () => {
      expect(decorations().type).toBe('checkbox');
      const hintId = decorations().getAttribute('aria-describedby');
      expect(hintId).toBeTruthy();
      const hint = fixture.nativeElement.querySelector(`[id="${hintId}"]`) as HTMLElement | null;
      expect(hint).not.toBeNull();
      expect(hint!.textContent).toMatch(/biome|land|mountain|tree|forest|snow|hill|rock/i);
      expect(hint!.textContent).toMatch(
        /(?:few|sparse|handful|occasional|rare).*(?:sea|ocean)|(?:sea|ocean).*(?:few|sparse|handful|occasional|rare)/is,
      );
    });

    it('has a Generate button and a Close button', () => {
      expect(button('Generate')).toBeTruthy();
      expect(button('Close')).toBeTruthy();
    });

    it('uses pressed state only for the generation mode buttons', () => {
      const buttons = Array.from(dialog().querySelectorAll('button'));
      expect(buttons.length).toBeGreaterThanOrEqual(4);
      for (const button of buttons) {
        expect(button.getAttribute('type')).toBe('button');
        expect(button.hasAttribute('aria-pressed')).toBe(button.closest('.generation-mode') !== null);
      }
    });

    it('uses no aria-label or data-testid that mentions layers or visibility', () => {
      for (const el of Array.from(root().querySelectorAll('[aria-label], [data-testid]'))) {
        const text = `${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('data-testid') ?? ''}`;
        expect(/layer|visib/i.test(text)).toBe(false);
      }
    });

    it('has exactly one role status element and no role alert element', () => {
      expect(dialog().querySelectorAll('[role="status"]').length).toBe(1);
      expect(root().querySelectorAll('[role="alert"]').length).toBe(0);
    });

    it('uses no dialog element', () => {
      expect(root().querySelector('dialog')).toBeNull();
    });

    it('shows no confirmation and an empty status line at first', () => {
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(maybeButton('Back')).toBeNull();
      expect(dialogText()).not.toContain('Replace the terrain');
      expect(statusText()).toBe('');
    });
  });

  describe('Style select', () => {
    beforeEach(async () => {
      await mount();
    });

    it('has exactly the four catalog styles in catalog order with catalog ids as values', () => {
      const options = Array.from(styleSelect().options);
      expect(options.map((o) => o.value)).toEqual(LANDMASS_STYLE_CATALOG.map((e) => e.id));
      expect(options.map((o) => (o.textContent ?? '').trim())).toEqual([
        'Continents',
        'Islands',
        'Archipelago',
        'Pangaea',
      ]);
    });

    it('selects continents in a new editor', () => {
      expect(styleSelect().value).toBe('continents');
    });

    it('commits a changed style to the store', async () => {
      styleSelect().value = 'islands';
      styleSelect().dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);
      expect(dlg.generationStyle()).toBe('islands');
      expect(styleSelect().value).toBe('islands');
    });

    it('shows a remembered style when mounted again', async () => {
      dlg.setGenerationStyle('pangaea');
      await mount();
      expect(styleSelect().value).toBe('pangaea');
    });
  });

  describe('Land amount', () => {
    beforeEach(async () => {
      await mount();
    });

    it('gives both inputs min 0.1, max 0.7 and step 0.05', () => {
      for (const input of [slider(), landBox()]) {
        expect(Number(input.min)).toBe(0.1);
        expect(Number(input.max)).toBe(0.7);
        expect(Number(input.step)).toBe(0.05);
      }
    });

    it('shows 0.4 in both inputs in a new editor', () => {
      expect(Number(slider().value)).toBeCloseTo(0.4, 5);
      expect(landBox().value).toBe('0.4');
    });

    it('shows a remembered land amount in both inputs when mounted again', async () => {
      dlg.setGenerationLandAmount(0.25);
      await mount();
      expect(Number(slider().value)).toBeCloseTo(0.25, 5);
      expect(landBox().value).toBe('0.25');
    });

    it('commits a slider input event and shows String(value) in both inputs', async () => {
      commit(slider(), '0.45', 'input');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.45);
      expect(Number(slider().value)).toBeCloseTo(0.45, 5);
      expect(landBox().value).toBe('0.45');
    });

    it('commits a number box change event and shows the value in both inputs', async () => {
      commit(landBox(), '0.55');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.55);
      expect(Number(slider().value)).toBeCloseTo(0.55, 5);
      expect(landBox().value).toBe('0.55');
    });

    it('clamps 5 to 0.7 in both inputs', async () => {
      commit(landBox(), '5');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.7);
      expect(Number(slider().value)).toBeCloseTo(0.7, 5);
      expect(landBox().value).toBe('0.7');
    });

    it('clamps -1 to 0.1 in both inputs', async () => {
      commit(landBox(), '-1');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.1);
      expect(Number(slider().value)).toBeCloseTo(0.1, 5);
      expect(landBox().value).toBe('0.1');
    });

    it('snaps 0.33 to 0.35 in both inputs', async () => {
      commit(landBox(), '0.33');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.35);
      expect(Number(slider().value)).toBeCloseTo(0.35, 5);
      expect(landBox().value).toBe('0.35');
    });

    it('reverts both inputs to the previous value for a blank number box', async () => {
      commit(landBox(), '0.55');
      commit(landBox(), '');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.55);
      expect(Number(slider().value)).toBeCloseTo(0.55, 5);
      expect(landBox().value).toBe('0.55');
    });

    it('reverts both inputs to the previous value for non-numeric text in the number box', async () => {
      commit(landBox(), '0.55');
      commit(landBox(), 'abc');
      await settle(fixture);
      expect(dlg.generationLandAmount()).toBe(0.55);
      expect(Number(slider().value)).toBeCloseTo(0.55, 5);
      expect(landBox().value).toBe('0.55');
    });
  });

  describe('Seed', () => {
    beforeEach(async () => {
      await mount();
    });

    it('gives the seed input min 0, max 4294967295 and step 1', () => {
      expect(Number(seedInput().min)).toBe(0);
      expect(Number(seedInput().max)).toBe(4294967295);
      expect(Number(seedInput().step)).toBe(1);
    });

    it('shows the seed from the seed source', () => {
      expect(seedInput().value).toBe('5001');
    });

    it('rounds 12.6 to 13', async () => {
      commit(seedInput(), '12.6');
      await settle(fixture);
      expect(seedInput().value).toBe('13');
    });

    it('clamps -5 to 0', async () => {
      commit(seedInput(), '-5');
      await settle(fixture);
      expect(seedInput().value).toBe('0');
    });

    it('clamps 99999999999 to 4294967295', async () => {
      commit(seedInput(), '99999999999');
      await settle(fixture);
      expect(seedInput().value).toBe('4294967295');
    });

    it('reverts a blank seed to the previous seed', async () => {
      commit(seedInput(), '321');
      commit(seedInput(), '');
      await settle(fixture);
      expect(seedInput().value).toBe('321');
    });

    it('reverts a non-numeric seed to the previous seed', async () => {
      commit(seedInput(), '321');
      commit(seedInput(), 'abc');
      await settle(fixture);
      expect(seedInput().value).toBe('321');
    });

    it('asks the seed source exactly once when it opens', () => {
      expect(seedNext).toHaveBeenCalledTimes(1);
    });

    it('asks the source again and shows the result when New seed is pressed', async () => {
      seedNext.mockReturnValueOnce(777);
      await press(button('New seed'));
      expect(seedNext).toHaveBeenCalledTimes(2);
      expect(seedInput().value).toBe('777');
    });

    it('shows a fresh seed when the dialog is opened again', async () => {
      await mount();
      expect(seedNext).toHaveBeenCalledTimes(2);
      expect(seedInput().value).toBe('5002');
    });

    it('shows a fresh seed when it is opened again while a generation is pending', async () => {
      void dlg.generateMapFromDialog(PLAIN_OPTS);
      await mount();
      expect(seedNext).toHaveBeenCalledTimes(2);
      expect(seedInput().value).toBe('5002');
    });

    it('shows a source seed above the maximum as 4294967295', async () => {
      seedNext.mockReturnValueOnce(1.5e10);
      await mount();
      expect(seedInput().value).toBe('4294967295');
    });

    it('shows a negative source seed as 0', async () => {
      seedNext.mockReturnValueOnce(-7);
      await mount();
      expect(seedInput().value).toBe('0');
    });

    it('shows a fractional source seed as an integer', async () => {
      seedNext.mockReturnValueOnce(12.6);
      await mount();
      expect(seedInput().value).toBe('13');
    });

    it('shows a normalized source seed after New seed', async () => {
      seedNext.mockReturnValueOnce(-3);
      await press(button('New seed'));
      expect(seedInput().value).toBe('0');
    });
  });

  describe('Decorations', () => {
    beforeEach(async () => {
      await mount();
    });

    it('is checked in a new editor', () => {
      expect(decorations().checked).toBe(true);
    });

    it('commits an unchecked box to the store', async () => {
      await press(decorations());
      expect(decorations().checked).toBe(false);
      expect(dlg.generationDecorate()).toBe(false);
    });

    it('shows the remembered choice when mounted again', async () => {
      await press(decorations());
      await mount();
      expect(decorations().checked).toBe(false);
    });

    it('keeps style, land amount and decorations when mounted again', async () => {
      styleSelect().value = 'archipelago';
      styleSelect().dispatchEvent(new Event('change', { bubbles: true }));
      commit(landBox(), '0.6');
      await press(decorations());
      await mount();
      expect(styleSelect().value).toBe('archipelago');
      expect(landBox().value).toBe('0.6');
      expect(Number(slider().value)).toBeCloseTo(0.6, 5);
      expect(decorations().checked).toBe(false);
    });
  });

  describe('Generate request', () => {
    it('sends an optional lake amount for either generator', async () => {
      const lakes = root().querySelector<HTMLSelectElement>('#generate-lakes')!;
      expect(lakes.value).toBe('natural');
      lakes.value = 'many';
      lakes.dispatchEvent(new Event('change', { bubbles: true }));
      store.setGenerationGenerator('classic');
      await press(generateButton());
      expect(client.calls[0].request.options).toMatchObject({ lakes: 'many' });
      expect(store.generationLakes()).toBe('many');
    });
    beforeEach(async () => {
      await mount();
    });

    it('calls the client once with the options the dialog shows', async () => {
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(client.calls[0].request).toEqual({
        options: { seed: 5001, style: 'continents', landAmount: 0.4, decorate: true, mountainStyle: 'blended', terrainRelief: true, mirrorDecorations: true, generator: 'world', mountains: 'normal', mountainPasses: 'some', coastline: 'mixed', cliffs: 'some', wilds: 'light', seaCreatures: true, resources: 'some', crests: 'cities' },
        width: 64,
        height: 48,
      });
    });

    it('can turn off horizontal mirroring while keeping decorations on', async () => {
      const mirror = controlFor('Mirror decorations') as HTMLInputElement;
      expect(mirror.checked).toBe(true);
      await press(mirror);
      await press(generateButton());
      expect(client.calls[0].request.options.decorate).toBe(true);
      expect(client.calls[0].request.options.mirrorDecorations).toBeUndefined();
    });

    it('sends the changed style, land amount, seed and decorations', async () => {
      styleSelect().value = 'islands';
      styleSelect().dispatchEvent(new Event('change', { bubbles: true }));
      commit(landBox(), '0.55');
      commit(seedInput(), '42');
      await press(decorations());
      await press(generateButton());
      expect(client.calls[0].request.options).toEqual({
        seed: 42,
        style: 'islands',
        landAmount: 0.55,
        decorate: false,
        mountainStyle: 'blended',
        terrainRelief: true,
        generator: 'world',
        mountains: 'normal',
        mountainPasses: 'some',
        coastline: 'mixed',
        cliffs: 'some',
        wilds: 'light',
        seaCreatures: true,
        resources: 'some',
        crests: 'cities',
      });
    });

    it('commits typed seed and land amount values that had no change event at the press', async () => {
      seedInput().value = '99999999999';
      landBox().value = '5';
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(client.calls[0].request.options.seed).toBe(4294967295);
      expect(client.calls[0].request.options.landAmount).toBe(0.7);
      expect(seedInput().value).toBe('4294967295');
      expect(landBox().value).toBe('0.7');
    });

    it('asks no confirmation on an all-Sea map', async () => {
      await press(generateButton());
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(dialogText()).not.toContain('Replace the terrain');
      expect(client.generate).toHaveBeenCalledTimes(1);
    });

    it('generates without confirmation when only symbols, paths and labels exist', async () => {
      (dlg as unknown as { setGenerationKeepExisting?: (v: boolean) => void }).setGenerationKeepExisting?.(true);
      store.project.symbols.push({ kind: 'castle', x: 32, y: 24, scale: 1 });
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      store.project.labels.push({ ...LABEL });
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(maybeButton('Replace terrain')).toBeNull();
    });
  });

  describe('confirmation', () => {
    beforeEach(async () => {
      await mount();
    });

    it('is asked instead of generating when a terrain cell is Land', async () => {
      paintTerrain();
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expect(dialogText()).toContain(CONFIRM_TEXT);
      expect(maybeButton('Replace terrain')).not.toBeNull();
      expect(maybeButton('Back')).not.toBeNull();
    });

    it('is asked when a terrain cell is Water', async () => {
      store.project.terrain[10] = TerrainCode.Water;
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('is asked when only a biome cell is not None', async () => {
      store.project.biome[10] = 1;
      await press(generateButton());
      expect(client.generate).not.toHaveBeenCalled();
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('cannot start a request through Generate while it is shown', async () => {
      paintTerrain();
      await press(generateButton());
      const again = maybeButton('Generate');
      if (again) await press(again);
      expect(client.generate).not.toHaveBeenCalled();
    });

    it('uses neither window.confirm nor window.alert and renders no role alert', async () => {
      const confirm = vi.spyOn(window, 'confirm').mockImplementation(() => true);
      const alert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
      paintTerrain();
      await press(generateButton());
      expect(confirm).not.toHaveBeenCalled();
      expect(alert).not.toHaveBeenCalled();
      expect(root().querySelectorAll('[role="alert"]').length).toBe(0);
    });

    it('keeps focus inside the dialog when it appears', async () => {
      paintTerrain();
      generateButton().focus();
      await press(generateButton());
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('generates once with the values shown at the press after Replace terrain, and hides it', async () => {
      paintTerrain();
      commit(seedInput(), '77');
      styleSelect().value = 'islands';
      styleSelect().dispatchEvent(new Event('change', { bubbles: true }));
      await press(generateButton());
      dlg.setGenerationStyle('archipelago');
      await settle(fixture);
      await press(button('Replace terrain'));
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(client.calls[0].request.options).toEqual({
        seed: 77,
        style: 'islands',
        landAmount: 0.4,
        decorate: true,
        mountainStyle: 'blended',
        terrainRelief: true,
        mirrorDecorations: true,
        generator: 'world',
        mountains: 'normal',
        mountainPasses: 'some',
        coastline: 'mixed',
        cliffs: 'some',
        wilds: 'light',
        seaCreatures: true,
        resources: 'some',
        crests: 'cities',
      });
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(dialogText()).not.toContain('Replace the terrain');
    });

    it('hides it on Back, calls nothing, keeps the project and history, and focuses Generate', async () => {
      paintTerrain();
      const before = store.project.terrain.slice();
      await press(generateButton());
      await press(button('Back'));
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(maybeButton('Back')).toBeNull();
      expect(client.generate).not.toHaveBeenCalled();
      expect(bytesEqual(before, store.project.terrain)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(document.activeElement).toBe(generateButton());
    });

    it('closes the dialog without generating when Escape is pressed while it is shown', async () => {
      paintTerrain();
      await press(generateButton());
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(client.generate).not.toHaveBeenCalled();
    });

    it('is not shown in a dialog that is opened again', async () => {
      paintTerrain();
      await press(generateButton());
      await mount();
      expect(maybeButton('Replace terrain')).toBeNull();
      expect(dialogText()).not.toContain('Replace the terrain');
    });
  });

  describe('repeated tries', () => {
    beforeEach(async () => {
      await mount();
      paintTerrain();
      await press(generateButton());
      await press(button('Replace terrain'));
      await finish(0, resultOf([0]));
    });

    it('generates again at once with a new seed after a confirmed generation was applied', async () => {
      expect(gen.generating()).toBe(false);
      await press(button('New seed'));
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(dialogText()).not.toContain('Replace the terrain');
      expect(client.calls[1].request.options.seed).toBe(5002);
    });

    it('asks again after a stroke', async () => {
      strokeAtCentre();
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after an undo', async () => {
      store.undo();
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after an undo and a redo', async () => {
      store.undo();
      store.redo();
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after a symbol is placed', async () => {
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 20 });
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('dialog: asks again after a generateMap call that did not come from the dialog', async () => {
      const plain = gen.generateMap(PLAIN_OPTS);
      client.calls[1].resolve(resultOf([1]));
      await plain;
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });

    it('asks again after an opened project that is not all Sea', async () => {
      const opened: MapProject = createMapProject({ width: 64, height: 48 });
      opened.terrain[4] = TerrainCode.Land;
      store.loadProject(opened);
      await settle(fixture);
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(1);
      expect(dialogText()).toContain(CONFIRM_TEXT);
    });
  });

  describe('running state', () => {
    beforeEach(async () => {
      await mount();
      await press(generateButton());
    });

    it('disables Generate and shows Generating… while generating', () => {
      expect(gen.generating()).toBe(true);
      expect(maybeButton('Generate')).toBeNull();
      const running = button('Generating…');
      expect(running.disabled).toBe(true);
    });

    it('disables Style, both Land amount inputs, Seed, New seed and Decorations', () => {
      expect(styleSelect().disabled).toBe(true);
      expect(slider().disabled).toBe(true);
      expect(landBox().disabled).toBe(true);
      expect(seedInput().disabled).toBe(true);
      expect(button('New seed').disabled).toBe(true);
      expect(decorations().disabled).toBe(true);
    });

    it('keeps Close enabled', () => {
      expect(button('Close').disabled).toBe(false);
    });

    it('starts no second request when the disabled Generate button is clicked', async () => {
      await press(button('Generating…'));
      await press(button('Generating…'));
      expect(client.generate).toHaveBeenCalledTimes(1);
    });

    it('enables the controls and reads Generate again after an applied result', async () => {
      await finish(0, resultOf([0]));
      expect(button('Generate').disabled).toBe(false);
      expect(styleSelect().disabled).toBe(false);
      expect(slider().disabled).toBe(false);
      expect(landBox().disabled).toBe(false);
      expect(seedInput().disabled).toBe(false);
      expect(button('New seed').disabled).toBe(false);
      expect(decorations().disabled).toBe(false);
    });

    it('enables the controls and reads Generate again after a failed request', async () => {
      await fail(0);
      expect(button('Generate').disabled).toBe(false);
      expect(styleSelect().disabled).toBe(false);
      expect(seedInput().disabled).toBe(false);
    });

    it('enables the controls and reads Generate again after an invalid result', async () => {
      await finish(0, 'nonsense');
      expect(button('Generate').disabled).toBe(false);
      expect(decorations().disabled).toBe(false);
    });
  });

  describe('status line', () => {
    beforeEach(async () => {
      await mount();
    });

    it('shows the failure message after a rejected request', async () => {
      await press(generateButton());
      await fail(0);
      expect(statusText()).toBe(FAILED_MESSAGE);
      expect(root().querySelectorAll('[role="alert"]').length).toBe(0);
    });

    it('shows the invalid result message after a malformed result', async () => {
      await press(generateButton());
      await finish(0, { columns: 1, rows: 1, terrain: new Uint8Array(1), biome: new Uint8Array(1), symbols: [] });
      expect(statusText()).toBe(INVALID_RESULT_MESSAGE);
    });

    it('shows the symbol limit message instead of the success note', async () => {
      (dlg as unknown as { setGenerationKeepExisting?: (v: boolean) => void }).setGenerationKeepExisting?.(true);
      for (let i = 0; i < MAX_SYMBOLS; i++) store.project.symbols.push({ kind: 'tower', x: 5, y: 5, scale: 1 });
      await press(generateButton());
      await finish(0, resultOf([0], [D1]));
      expect(statusText()).toBe(LIMIT_MESSAGE);
    });

    it('shows Map generated. after an applied result with no message', async () => {
      await press(generateButton());
      await finish(0, resultOf([0]));
      expect(gen.generationMessage()).toBe('');
      expect(statusText()).toBe('Map generated.');
    });

    it('shows Map generated. after an identical result that changes nothing', async () => {
      await press(generateButton());
      await finish(0, resultOf([]));
      expect(store.canUndo()).toBe(false);
      expect(statusText()).toBe('Map generated.');
    });

    it('clears the success note when a new request starts', async () => {
      await press(generateButton());
      await finish(0, resultOf([0]));
      expect(statusText()).toBe('Map generated.');
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(statusText()).toBe('');
    });

    it('clears the success note after newProject', async () => {
      await press(generateButton());
      await finish(0, resultOf([0]));
      store.newProject();
      await settle(fixture);
      expect(statusText()).toBe('');
    });

    it('clears the success note after loadProject', async () => {
      await press(generateButton());
      await finish(0, resultOf([0]));
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      await settle(fixture);
      expect(statusText()).toBe('');
    });

    it('does not show the success note in a dialog that is opened again', async () => {
      await press(generateButton());
      await finish(0, resultOf([0]));
      await mount();
      expect(statusText()).toBe('');
    });

    it('keeps exactly one status element in every state', async () => {
      await press(generateButton());
      expect(dialog().querySelectorAll('[role="status"]').length).toBe(1);
      await fail(0);
      expect(dialog().querySelectorAll('[role="status"]').length).toBe(1);
    });
  });

  describe('after a successful generation', () => {
    beforeEach(async () => {
      await mount();
      await press(generateButton());
      await finish(0, resultOf([0], [D1]));
    });

    it('stays open with the success note', () => {
      expect(dlg.generateDialogOpen()).toBe(true);
      expect(root().querySelectorAll('[role="dialog"]').length).toBe(1);
      expect(statusText()).toBe('Map generated.');
    });

    it('re-enables the controls and keeps the seed that was used', () => {
      expect(button('Generate').disabled).toBe(false);
      expect(styleSelect().disabled).toBe(false);
      expect(seedInput().disabled).toBe(false);
      expect(seedInput().value).toBe('5001');
    });
  });

  describe('Close and Escape', () => {
    beforeEach(async () => {
      await mount();
    });

    it('closes the dialog in the store when Close is pressed', async () => {
      await press(button('Close'));
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('closes the dialog when Escape is dispatched on document.body', async () => {
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('closes the dialog when Escape is dispatched on a dialog button', async () => {
      const close = button('Close');
      close.focus();
      keydown(close, { key: 'Escape' });
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('closes the dialog when Escape is dispatched on a dialog input', async () => {
      seedInput().focus();
      keydown(seedInput(), { key: 'Escape' });
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('closes the dialog when Escape is dispatched on the Style select', async () => {
      styleSelect().focus();
      keydown(styleSelect(), { key: 'Escape' });
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(false);
    });

    it('closes while generating and the pending result is still applied as one undo step', async () => {
      const original = store.project.terrain.slice();
      await press(generateButton());
      await press(button('Close'));
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(gen.generating()).toBe(true);
      expect(client.generate).toHaveBeenCalledTimes(1);
      await finish(0, resultOf([0, 1]));
      expect(store.canUndo()).toBe(true);
      expect(store.project.terrain[0]).not.toBe(original[0]);
      store.undo();
      expect(bytesEqual(original, store.project.terrain)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('dialog: closes on Escape while generating and keeps the request running', async () => {
      await press(generateButton());
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(gen.generating()).toBe(true);
    });

    it('shows the disabled Generating… state when it is opened again while a request is pending', async () => {
      await press(generateButton());
      await press(button('Close'));
      await mount();
      expect(button('Generating…').disabled).toBe(true);
      expect(styleSelect().disabled).toBe(true);
      expect(button('Close').disabled).toBe(false);
    });
  });

  describe('focus and Tab', () => {
    beforeEach(async () => {
      await mount();
    });

    it('moves focus to the Style select when it opens', () => {
      expect(document.activeElement).toBe(styleSelect());
    });

    it('moves focus to an enabled element inside the dialog when it opens while a request is pending', async () => {
      void dlg.generateMapFromDialog(PLAIN_OPTS);
      await mount();
      const active = document.activeElement as HTMLElement;
      expect(dialog().contains(active)).toBe(true);
      expect((active as HTMLButtonElement).disabled).toBeFalsy();
    });

    it('wraps Tab on the last focusable element to the first and prevents the default', () => {
      const items = enabledFocusables();
      expect(items.length).toBeGreaterThan(2);
      const last = items[items.length - 1];
      last.focus();
      const event = keydown(last, { key: 'Tab' });
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
    });

    it('wraps Shift+Tab on the first focusable element to the last and prevents the default', () => {
      const items = enabledFocusables();
      const first = items[0];
      first.focus();
      const event = keydown(first, { key: 'Tab', shiftKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[items.length - 1]);
    });

    it('moves focus into the dialog on Tab while focus is outside it', () => {
      const stray = document.createElement('button');
      document.body.appendChild(stray);
      outside.push(stray);
      stray.focus();
      expect(dialog().contains(document.activeElement)).toBe(false);
      keydown(stray, { key: 'Tab' });
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('moves focus into the dialog on Shift+Tab while focus is outside it', () => {
      const stray = document.createElement('button');
      document.body.appendChild(stray);
      outside.push(stray);
      stray.focus();
      keydown(stray, { key: 'Tab', shiftKey: true });
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('skips disabled controls while generating and keeps focus on Close', async () => {
      await press(generateButton());
      const items = enabledFocusables();
      expect(items).toContain(button('Close'));
      for (const item of items) expect((item as HTMLButtonElement).disabled).toBeFalsy();
      const last = items[items.length - 1];
      last.focus();
      const event = keydown(last, { key: 'Tab' });
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('wraps between enabled elements only while the confirmation is shown', async () => {
      paintTerrain();
      await press(generateButton());
      const items = enabledFocusables();
      expect(items).toContain(button('Back'));
      expect(items).toContain(button('Replace terrain'));
      const last = items[items.length - 1];
      last.focus();
      keydown(last, { key: 'Tab' });
      expect(document.activeElement).toBe(items[0]);
      keydown(items[0], { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(last);
    });

    it('keeps focus inside the dialog when a request ends', async () => {
      generateButton().focus();
      await press(generateButton());
      await finish(0, resultOf([0]));
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('moves focus back into the dialog when it was lost while the request ran', async () => {
      generateButton().focus();
      await press(generateButton());
      (document.activeElement as HTMLElement | null)?.blur();
      expect(dialog().contains(document.activeElement)).toBe(false);
      await finish(0, resultOf([0]));
      expect(dialog().contains(document.activeElement)).toBe(true);
    });

    it('moves focus back into the dialog when a failed request ends and focus was lost', async () => {
      generateButton().focus();
      await press(generateButton());
      (document.activeElement as HTMLElement | null)?.blur();
      await fail(0);
      expect(dialog().contains(document.activeElement)).toBe(true);
    });
  });

  describe('New and Open while a dialog request is pending', () => {
    beforeEach(async () => {
      await mount();
      await press(generateButton());
    });

    it('turns generating false and enables the controls at once', async () => {
      store.newProject();
      await settle(fixture);
      expect(gen.generating()).toBe(false);
      expect(button('Generate').disabled).toBe(false);
      expect(styleSelect().disabled).toBe(false);
      expect(seedInput().disabled).toBe(false);
    });

    it('keeps the dialog open and shows an empty status line after the stale result arrives', async () => {
      store.newProject();
      await finish(0, resultOf([0]));
      expect(dlg.generateDialogOpen()).toBe(true);
      expect(root().querySelectorAll('[role="dialog"]').length).toBe(1);
      expect(statusText()).toBe('');
      expect(gen.generationMessage()).toBe('');
      expect(store.canUndo()).toBe(false);
    });

    it('does the same after loadProject', async () => {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      await finish(0, resultOf([0]));
      expect(dlg.generateDialogOpen()).toBe(true);
      expect(statusText()).toBe('');
      expect(button('Generate').disabled).toBe(false);
    });

    it('asks no confirmation for the next Generate on the new all-Sea map', async () => {
      store.newProject();
      await finish(0, resultOf([0]));
      await press(generateButton());
      expect(client.generate).toHaveBeenCalledTimes(2);
      expect(dialogText()).not.toContain('Replace the terrain');
    });
  });
});
