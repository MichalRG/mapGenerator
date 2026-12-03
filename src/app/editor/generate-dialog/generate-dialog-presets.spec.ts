import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAP_GENERATOR_VERSION } from '../../map/generation-provenance';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { TerrainCode } from '../../map/catalog';
import { EditorStore } from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { GENERATION_PRESETS_KEY } from '../generation-presets';
import { handleGenerationRequest } from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

const SIZE = { width: 96, height: 72 };
const WORLD = {
  seed: 777, style: 'archipelago', landAmount: 0.3, decorate: false, mountainStyle: 'blended',
  generator: 'world', mountains: 'few', mountainPasses: 'many', coastline: 'rugged', rivers: 'none',
  climatePreset: 'arid', desertAreas: 'many',
} as const;

/** Runs the real generator in-process, as the worker would. */
const realClient: GenerationClient = {
  generate: (request: GenerationClientRequest) => {
    const response = handleGenerationRequest({ id: 1, ...request });
    if (!response.ok) return Promise.reject(new Error(response.error));
    const { id: _id, ok: _ok, ...result } = response;
    return Promise.resolve(result);
  },
  dispose: () => undefined,
};

function preset(name: string, generatorVersion = MAP_GENERATOR_VERSION, options: object = WORLD) {
  return { name, generatorVersion, options };
}

describe('GenerateDialog presets and provenance', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;
  let store: EditorStore;

  beforeEach(async () => {
    localStorage.removeItem(GENERATION_PRESETS_KEY);
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [EditorStore, { provide: SeedSource, useValue: { next: () => 1234 } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject(SIZE));
    store.setGenerationClient(realClient);
  });

  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    vi.restoreAllMocks();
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
  const text = (): string => (root().textContent ?? '').replace(/\s+/g, ' ');

  function control<T extends HTMLElement = HTMLInputElement>(label: string): T {
    const found = [...root().querySelectorAll('label')].find((l) => l.textContent?.trim() === label)?.control;
    if (!found) throw new Error(`no control ${label}`);
    return found as unknown as T;
  }

  function button(label: string): HTMLButtonElement | undefined {
    return [...root().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  }

  async function click(label: string): Promise<void> {
    const found = button(label);
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await settle();
  }

  async function set(label: string, value: string): Promise<void> {
    const element = control<HTMLInputElement | HTMLSelectElement>(label);
    element.value = value;
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement || element.type === 'number' ? 'change' : 'input'));
    await settle();
  }

  async function saveAs(name: string): Promise<void> {
    await click('Save as…');
    await set('Preset name', name);
    await click('Save');
  }

  function shownValues(): Record<string, string> {
    const values: Record<string, string> = {};
    for (const label of ['Style', 'Generator', 'Mountains', 'Mountain passes', 'Coastline', 'Rivers',
      'Climate preset', 'Desert areas', 'Swamp areas', 'Mountain style', 'Seed', 'Land amount']) {
      values[label] = control<HTMLInputElement | HTMLSelectElement>(label).value;
    }
    values['Decorations'] = String(control('Decorations').checked);
    return values;
  }

  const WORLD_SHOWN = {
    Style: 'archipelago', Generator: 'world', Mountains: 'few', 'Mountain passes': 'many', Coastline: 'rugged',
    Rivers: 'none', 'Climate preset': 'arid', 'Desert areas': 'many', 'Swamp areas': 'some',
    'Mountain style': 'blended', Seed: '777', 'Land amount': '0.3', Decorations: 'false',
  };

  it('saves a named preset with the current controls and seed and lists it', async () => {
    await mount();
    await set('Style', 'islands');
    await set('Mountains', 'many');
    await set('Seed', '4321');
    await saveAs('  Isles ');
    const saved = JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY)!) as ReturnType<typeof preset>[];
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ name: 'Isles', generatorVersion: MAP_GENERATOR_VERSION,
      options: { seed: 4321, style: 'islands', generator: 'world', mountains: 'many' } });
    const select = control<HTMLSelectElement>('Presets');
    expect([...select.options].map((o) => o.textContent?.trim())).toEqual(['Choose a preset…', 'Isles']);
    expect(select.value).toBe('Isles');
    expect(text()).toContain('Preset "Isles" saved.');
  });

  it('applies a preset to every control and the Seed field without changing the map size', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([preset('Dry isles')]));
    await mount();
    await set('Width', '200');
    await set('Presets', 'Dry isles');
    await click('Apply');
    expect(shownValues()).toEqual(WORLD_SHOWN);
    expect(control('Width').value).toBe('200');
    expect(text()).not.toContain('generator version');
  });

  it('notes a preset made with another generator version', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([preset('Old', MAP_GENERATOR_VERSION + 1)]));
    await mount();
    await set('Presets', 'Old');
    await click('Apply');
    expect(text()).toContain(`Made with generator version ${MAP_GENERATOR_VERSION + 1}; the result may differ.`);
  });

  it('ignores corrupt stored presets and loads the others', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      preset('Broken', 1, { ...WORLD, seed: -1 }), 'junk', preset('Fine'),
    ]));
    await mount();
    expect([...control<HTMLSelectElement>('Presets').options].map((o) => o.value)).toEqual(['', 'Fine']);
  });

  it('opens with no presets when the stored value is malformed JSON', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, '[{');
    await mount();
    expect(control<HTMLSelectElement>('Presets').options).toHaveLength(1);
  });

  it('disables Save for a 21st preset with a hint, but allows replacing one', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY,
      JSON.stringify(Array.from({ length: 20 }, (_, i) => preset(`P${i}`))));
    await mount();
    await click('Save as…');
    await set('Preset name', 'New one');
    expect(button('Save')!.disabled).toBe(true);
    expect(text()).toContain('Delete a preset first (20 max).');
    await set('Preset name', 'P4');
    expect(button('Save')!.disabled).toBe(false);
    expect(text()).not.toContain('Delete a preset first');
  });

  it('keeps a preset for the session when storage cannot be written', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    await mount();
    await saveAs('Isles');
    expect(text()).toContain('Preset kept for this session only.');
    expect([...control<HTMLSelectElement>('Presets').options].map((o) => o.value)).toEqual(['', 'Isles']);
  });

  it('disables Save for a blank name and cancels with Escape without closing the dialog', async () => {
    await mount();
    await click('Save as…');
    await set('Preset name', '   ');
    expect(button('Save')!.disabled).toBe(true);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    control('Preset name').dispatchEvent(event);
    await settle();
    expect(store.generateDialogOpen()).toBe(true);
    expect(button('Save')).toBeUndefined();
  });

  it('deletes the selected preset', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([preset('A'), preset('B')]));
    await mount();
    await set('Presets', 'A');
    await click('Delete');
    expect([...control<HTMLSelectElement>('Presets').options].map((o) => o.value)).toEqual(['', 'B']);
    expect(JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY)!)).toEqual([preset('B')]);
  });

  it('shows Use this map\'s settings only when the map has provenance and applies it', async () => {
    await mount();
    expect(button('Use this map\'s settings')).toBeUndefined();
    store.loadProject(Object.assign(createMapProject(SIZE), {
      settings: { name: 'Generated', generation: { generatorVersion: MAP_GENERATOR_VERSION, options: WORLD } },
    }));
    await settle();
    await click('Use this map\'s settings');
    expect(shownValues()).toEqual(WORLD_SHOWN);
  });

  it('reproduces the saved terrain after reopening the file and using this map\'s settings', async () => {
    await mount();
    store.applyGenerationOptions(WORLD);
    await set('Seed', '777');
    await click('Generate');
    await settle();
    expect(store.generationProvenance()?.options.seed).toBe(777);
    const original = store.project.terrain.slice();
    expect(original.some((code) => code !== TerrainCode.Sea)).toBe(true);
    const parsed = parseProjectFile(serializeProject(store.project));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.symbols.length + parsed.project.paths.length + parsed.project.labels.length).toBe(0);
    expect(store.generationKeepExisting()).toBe(false);
    parsed.project.terrain.fill(TerrainCode.Sea);
    parsed.project.biome.fill(0);

    store.closeGenerateDialog();
    store.applyGenerationOptions({ seed: 1, style: 'pangaea', landAmount: 0.7, decorate: true });
    store.loadProject(parsed.project);
    await mount();
    await click('Use this map\'s settings');
    await click('Generate');
    // The reopened map has no painted terrain and no items, so Generate runs without asking.
    expect(button('Replace terrain')).toBeUndefined();
    await settle();
    expect(store.project.terrain).toEqual(original);
  });
});
