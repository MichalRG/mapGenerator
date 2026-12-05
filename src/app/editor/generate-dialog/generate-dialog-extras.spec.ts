import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { MAP_GENERATOR_VERSION } from '../../map/generation-provenance';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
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

  it('offers 3D trees and 3D settlements, sends them and records them in the provenance', async () => {
    await mount();
    expect([...control<HTMLSelectElement>('Tree style').options].map((o) => [o.value, o.textContent?.trim()]))
      .toEqual([['classic', 'Classic'], ['flat', 'Flat'], ['3d', '3D']]);
    await set('Tree style', '3d');
    await set('Settlement style', '3d');
    await click('Generate');
    expect(requests.at(-1)!.options).toEqual(expect.objectContaining({ treeStyle: '3d', settlementStyle: '3d' }));
    const kinds = store.project.symbols.map((s) => s.kind);
    expect(kinds.some((kind) => kind === 'iso-conifer' || kind === 'iso-deciduous')).toBe(true);
    expect(kinds.some((kind) => /^iso-(hamlet|village|town|city|castle|port)$/.test(kind))).toBe(true);
    expect(kinds.some((kind) => kind === 'conifer' || kind === 'deciduous' || kind === 'town' || kind === 'village')).toBe(false);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ treeStyle: '3d', settlementStyle: '3d' }));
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

  it('shows Crests at Cities, sends it, omits Off, remembers it and restores it from presets', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    store.setGenerationGenerator('world');
    await mount();
    const crests = (): string => control<HTMLSelectElement>('Crests').value;
    expect(crests()).toBe('cities');
    expect(root().querySelector('#generate-crests-hint')?.textContent).toContain('World generator with settlements only');
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ crests: 'cities' }));
    const placed = store.project.symbols.filter((s) => s.kind.startsWith('crest-'));
    expect(placed.length).toBeGreaterThanOrEqual(3);
    expect(placed.length).toBeLessThanOrEqual(6);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ crests: 'cities' }));

    await set('Crests', 'off');
    await click('Generate');
    expect(Object.hasOwn(requests[requests.length - 1].options as object, 'crests')).toBe(false);
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
    await set('Crests', 'cities');
    await mount();
    expect(crests()).toBe('cities');

    await set('Presets', 'Old');
    await click('Apply');
    expect(crests()).toBe('off');
  });

  it('remembers Crests Off across a remount and restores it from a saved preset after an older one', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    await mount();
    const crests = (): string => control<HTMLSelectElement>('Crests').value;
    await set('Crests', 'off');
    expect(crests()).toBe('off');
    await mount();
    expect(crests()).toBe('off');
    await set('Crests', 'cities');
    await click('Save as…');
    await set('Preset name', 'Heraldry');
    await click('Save');
    const saved = JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY) ?? '[]') as { name: string; options: object }[];
    expect(saved.find((p) => p.name === 'Heraldry')?.options).toEqual(expect.objectContaining({ crests: 'cities' }));
    await set('Presets', 'Old');
    await click('Apply');
    expect(crests()).toBe('off');
    await set('Presets', 'Heraldry');
    await click('Apply');
    expect(crests()).toBe('cities');
    expect(store.generationCrests()).toBe('cities');
  });

  it('sends Crests with the Classic generator too, which places no crest and reports no error', async () => {
    store.setGenerationGenerator('classic');
    await mount();
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ crests: 'cities' }));
    expect(store.generationMessage()).not.toMatch(/crest|not generated|failed/i);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ crests: 'cities' }));
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(false);
  });

  it('offers Crests Off / Cities / Regions and places region crests on the landmasses without regions', async () => {
    store.setGenerationGenerator('classic');
    await mount();
    expect([...control<HTMLSelectElement>('Crests').options].map((o) => o.textContent?.trim())).toEqual(['Off', 'Cities', 'Regions']);
    await set('Crests', 'regions');
    expect(root().querySelector('#generate-crests-hint')?.textContent).toContain('per kept region');
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ crests: 'regions' }));
    expect(store.project.symbols.some((s) => s.kind.startsWith('crest-'))).toBe(true);
    await mount();
    expect(control<HTMLSelectElement>('Crests').value).toBe('regions');
  });

  it('shows Resource placement at Whole map, disabled while Resources is None, and sends Near settlements only with resources', async () => {
    store.setGenerationGenerator('world');
    await mount();
    const placement = (): HTMLSelectElement => control<HTMLSelectElement>('Resource placement');
    expect(placement().value).toBe('map');
    expect([...placement().options].map((o) => o.textContent?.trim())).toEqual(['Whole map', 'Near settlements']);
    expect(placement().disabled).toBe(false);
    await click('Generate');
    expect(Object.hasOwn(requests[0].options as object, 'resourcePlacement')).toBe(false);

    await set('Resource placement', 'settlements');
    expect(root().querySelector('#generate-resource-placement-hint')?.textContent).toContain('Around each generated settlement');
    await click('Generate');
    expect(requests[1].options).toEqual(expect.objectContaining({ resources: 'some', resourcePlacement: 'settlements' }));
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ resourcePlacement: 'settlements' }));
    expect(store.project.symbols.some((s) => s.kind.startsWith('resource-'))).toBe(true);

    await set('Resources', 'none');
    expect(placement().disabled).toBe(true);
    await click('Generate');
    expect(Object.hasOwn(requests[2].options as object, 'resourcePlacement')).toBe(false);
    await set('Resources', 'some');
    await mount();
    expect(placement().value).toBe('settlements');
  });

  it('hints that Near settlements needs the World generator with settlements, and places no resources without them', async () => {
    store.setGenerationGenerator('classic');
    store.setGenerationResourcePlacement('settlements');
    await mount();
    expect(root().querySelector('#generate-resource-placement-hint')?.textContent).toBe('Needs the World generator with settlements');
    await click('Generate');
    expect(requests[0].options).toEqual(expect.objectContaining({ resourcePlacement: 'settlements' }));
    expect(store.project.symbols.some((s) => s.kind.startsWith('resource-'))).toBe(false);
    expect(store.generationMessage()).not.toMatch(/not generated|failed/i);
    store.setGenerationGenerator('world');
    store.setGenerationSettlements('none');
    await settle();
    expect(root().querySelector('#generate-resource-placement-hint')?.textContent).toBe('Needs the World generator with settlements');
  });

  it('saves Regions and Near settlements in a preset and restores them', async () => {
    await mount();
    await set('Crests', 'regions');
    await set('Resource placement', 'settlements');
    await click('Save as…');
    await set('Preset name', 'Realms');
    await click('Save');
    const saved = JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY) ?? '[]') as { name: string; options: object }[];
    expect(saved.find((p) => p.name === 'Realms')?.options).toEqual(expect.objectContaining({ crests: 'regions', resourcePlacement: 'settlements' }));
    await set('Crests', 'off');
    await set('Resource placement', 'map');
    await set('Presets', 'Realms');
    await click('Apply');
    expect(control<HTMLSelectElement>('Crests').value).toBe('regions');
    expect(control<HTMLSelectElement>('Resource placement').value).toBe('settlements');
  });
  it('applies a stored preset with legacy crests true as Cities', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Legacy', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true, crests: true } },
    ]));
    store.setGenerationCrests('off');
    await mount();
    await set('Presets', 'Legacy');
    await click('Apply');
    expect(control<HTMLSelectElement>('Crests').value).toBe('cities');
    expect(store.generationCrests()).toBe('cities');
  });

  it('reads a saved map whose generation options have legacy crests true as Cities', async () => {
    const saved = createMapProject(SIZE);
    saved.settings.generation = { generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true, crests: true } };
    const file = serializeProject(saved);
    expect(file).toContain('"crests":true');
    const parsed = parseProjectFile(file);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.settings.generation?.options.crests).toBe('cities');
    store.loadProject(parsed.project);
    store.setGenerationCrests('off');
    await mount();
    await click("Use this map's settings");
    expect(control<HTMLSelectElement>('Crests').value).toBe('cities');
  });
});
