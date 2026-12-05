import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { MAP_GENERATOR_VERSION } from '../../map/generation-provenance';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { GENERATION_PRESETS_KEY } from '../generation-presets';
import { handleGenerationRequest } from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

/**
 * The Generate dialog's Extras section (spec-mapgen-generator-extras): Cliffs, Wilds, Tree style and
 * Sea creatures, their fresh-editor defaults, remembered values, the options sent and presets.
 */

const SIZE = { width: 1024, height: 768 };

describe('GenerateDialog Extras', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;
  let store: EditorStore;
  let requests: GenerationClientRequest[];

  /** Records each request and runs the real generator in-process, as the worker would. */
  const client: GenerationClient = {
    generate: (request: GenerationClientRequest) => {
      requests.push(request);
      const response = handleGenerationRequest({ id: 1, ...request });
      if (!response.ok) return Promise.reject(new Error(response.error));
      const { id: _id, ok: _ok, ...result } = response;
      return Promise.resolve(result);
    },
    dispose: () => undefined,
  };

  beforeEach(async () => {
    requests = [];
    localStorage.removeItem(GENERATION_PRESETS_KEY);
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [EditorStore, { provide: SeedSource, useValue: { next: () => 1234 } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject(SIZE));
    store.setGenerationClient(client);
  });

  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    store.setGenerationClient(null);
    localStorage.removeItem(GENERATION_PRESETS_KEY);
    TestBed.resetTestingModule();
  });

  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    fixture!.detectChanges();
  }

  async function mount(): Promise<void> {
    fixture?.destroy();
    store.openGenerateDialog();
    fixture = TestBed.createComponent(GenerateDialog);
    await settle();
  }

  const root = (): HTMLElement => fixture!.nativeElement as HTMLElement;

  function control<T extends HTMLElement = HTMLInputElement>(label: string): T {
    const found = [...root().querySelectorAll('label')].find((l) => l.textContent?.trim() === label)?.control;
    if (!found) throw new Error(`no control ${label}`);
    return found as unknown as T;
  }

  async function click(label: string): Promise<void> {
    const found = [...root().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await settle();
  }

  async function set(label: string, value: string): Promise<void> {
    const element = control<HTMLInputElement | HTMLSelectElement>(label);
    element.value = value;
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input'));
    await settle();
  }

  async function toggle(label: string): Promise<void> {
    control(label).click();
    await settle();
  }

  function extras(): Record<string, string | boolean> {
    return {
      cliffs: control<HTMLSelectElement>('Cliffs').value,
      wilds: control<HTMLSelectElement>('Wilds').value,
      treeStyle: control<HTMLSelectElement>('Tree style').value,
      seaCreatures: control('Sea creatures').checked,
    };
  }

  it('shows an Extras section after the decoration and mountain controls with the fresh-editor defaults', async () => {
    await mount();
    const legend = root().querySelector('fieldset.extras legend');
    expect(legend?.textContent?.trim()).toBe('Extras');
    const order = [...root().querySelectorAll('select, input')].map((e) => e.id);
    expect(order.indexOf('generate-cliffs')).toBeGreaterThan(order.indexOf('generate-decorate'));
    expect(order.indexOf('generate-cliffs')).toBeGreaterThan(order.indexOf('generate-mountain-style'));
    expect(extras()).toEqual({ cliffs: 'some', wilds: 'light', treeStyle: 'classic', seaCreatures: true });
  });

  it('sends the default extras and generates cliffs, Wilds and sea creatures', async () => {
    await mount();
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ cliffs: 'some', wilds: 'light', seaCreatures: true }));
    expect(Object.hasOwn(requests[0].options as object, 'treeStyle')).toBe(false);
    const project = store.project;
    expect(project.paths.filter((p) => p.kind === 'cliff').length).toBeGreaterThan(0);
    expect(project.wilds).toBeInstanceOf(Uint8Array);
    expect(project.symbols.some((s) => s.kind === 'sea-serpent' || s.kind === 'sea-snake')).toBe(true);
    expect(project.settings.generation?.options).toEqual(expect.objectContaining({ cliffs: 'some', wilds: 'light', seaCreatures: true }));
  });

  it('omits the extras at their absent values and sends the changed ones', async () => {
    await mount();
    await set('Cliffs', 'none');
    await set('Wilds', 'none');
    await toggle('Sea creatures');
    await click('Generate');
    for (const key of ['cliffs', 'wilds', 'treeStyle', 'seaCreatures']) {
      expect(Object.hasOwn(requests[0].options as object, key), key).toBe(false);
    }
    expect(store.project.wilds).toBeUndefined();
    expect(store.project.paths.some((p) => p.kind === 'cliff')).toBe(false);

    await set('Cliffs', 'many');
    await set('Wilds', 'heavy');
    await set('Tree style', 'flat');
    await toggle('Sea creatures');
    await click('Generate');
    const last = requests[requests.length - 1].options;
    expect(last).toEqual(expect.objectContaining({ cliffs: 'many', wilds: 'heavy', treeStyle: 'flat', seaCreatures: true }));
  });

  it('remembers the last used values when the dialog is reopened', async () => {
    await mount();
    await set('Cliffs', 'few');
    await set('Wilds', 'heavy');
    await set('Tree style', 'flat');
    await toggle('Sea creatures');
    await mount();
    expect(extras()).toEqual({ cliffs: 'few', wilds: 'heavy', treeStyle: 'flat', seaCreatures: false });
    expect(store.generationCliffs()).toBe('few');
  });

  it('restores the extras from a saved preset and sets them to the absent values for an older preset', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    await mount();
    await set('Cliffs', 'many');
    await set('Wilds', 'heavy');
    await set('Tree style', 'flat');
    await click('Save as…');
    await set('Preset name', 'Extras');
    await click('Save');
    const saved = JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY) ?? '[]') as { name: string; options: object }[];
    expect(saved.find((p) => p.name === 'Extras')?.options).toEqual(
      expect.objectContaining({ cliffs: 'many', wilds: 'heavy', treeStyle: 'flat', seaCreatures: true }));

    await set('Presets', 'Old');
    await click('Apply');
    expect(extras()).toEqual({ cliffs: 'none', wilds: 'none', treeStyle: 'classic', seaCreatures: false });

    await set('Presets', 'Extras');
    await click('Apply');
    expect(extras()).toEqual({ cliffs: 'many', wilds: 'heavy', treeStyle: 'flat', seaCreatures: true });
  });

  it('shows Resources at Some, sends it, omits None, remembers it and restores it from presets', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    await mount();
    const resources = (): string => control<HTMLSelectElement>('Resources').value;
    expect(resources()).toBe('some');
    expect([...control<HTMLSelectElement>('Resources').options].map((o) => o.textContent?.trim())).toEqual(['None', 'Few', 'Some', 'Many']);
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ resources: 'some' }));
    const placed = store.project.symbols.filter((s) => s.kind.startsWith('resource-'));
    expect(placed.length).toBeGreaterThanOrEqual(8);
    expect(placed.length).toBeLessThanOrEqual(14);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ resources: 'some' }));

    await set('Resources', 'none');
    await click('Generate');
    expect(Object.hasOwn(requests[requests.length - 1].options as object, 'resources')).toBe(false);
    await set('Resources', 'many');
    await mount();
    expect(resources()).toBe('many');

    await set('Presets', 'Old');
    await click('Apply');
    expect(resources()).toBe('none');
  });

  it('replaces the Wilds with the generated ones in one undo step', async () => {
    await mount();
    await click('Generate');
    expect(store.project.terrain.includes(TerrainCode.Land)).toBe(true);
    const generated = store.project.wilds!.slice();
    const paths = store.project.paths.length;
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.project.wilds).toBeUndefined();
    expect(store.project.paths.length).toBe(0);
    store.redo();
    expect(store.project.wilds).toEqual(generated);
    expect(store.project.paths.length).toBe(paths);
  });

  it('shows Crests checked, sends it, omits it unchecked, remembers it and restores it from presets', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    store.setGenerationGenerator('world');
    await mount();
    expect(control('Crests').checked).toBe(true);
    expect(root().querySelector('#generate-crests-hint')?.textContent).toContain('World generator with settlements only');
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ crests: true }));
    const placed = store.project.symbols.filter((s) => s.kind.startsWith('crest-'));
    expect(placed.length).toBeGreaterThanOrEqual(3);
    expect(placed.length).toBeLessThanOrEqual(6);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ crests: true }));

    await toggle('Crests');
    await click('Generate');
    expect(Object.hasOwn(requests[requests.length - 1].options as object, 'crests')).toBe(false);
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
    await toggle('Crests');
    await mount();
    expect(control('Crests').checked).toBe(true);

    await set('Presets', 'Old');
    await click('Apply');
    expect(control('Crests').checked).toBe(false);
  });

  it('remembers Crests unchecked across a remount and restores it from a saved preset after an older one', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    await mount();
    await toggle('Crests');
    expect(control('Crests').checked).toBe(false);
    await mount();
    expect(control('Crests').checked).toBe(false);
    await toggle('Crests');
    await click('Save as…');
    await set('Preset name', 'Heraldry');
    await click('Save');
    const saved = JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY) ?? '[]') as { name: string; options: object }[];
    expect(saved.find((p) => p.name === 'Heraldry')?.options).toEqual(expect.objectContaining({ crests: true }));
    await set('Presets', 'Old');
    await click('Apply');
    expect(control('Crests').checked).toBe(false);
    await set('Presets', 'Heraldry');
    await click('Apply');
    expect(control('Crests').checked).toBe(true);
    expect(store.generationCrests()).toBe(true);
  });

  it('sends Crests with the Classic generator too, which places no crest and reports no error', async () => {
    store.setGenerationGenerator('classic');
    await mount();
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ crests: true }));
    expect(store.generationMessage()).not.toMatch(/crest|not generated|failed/i);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ crests: true }));
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
  });
});
