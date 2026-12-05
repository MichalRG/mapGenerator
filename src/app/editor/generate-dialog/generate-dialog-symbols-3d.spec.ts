import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAP_GENERATOR_VERSION } from '../../map/generation-provenance';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import type { GenerationClient, GenerationClientRequest } from '../generation-client';
import { GENERATION_PRESETS_KEY } from '../generation-presets';
import { handleGenerationRequest } from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

/** The Generate dialog's Symbols 2D / 3D switch (spec-mapgen-generate-3d-switch). */

const SIZE = { width: 1024, height: 768 };

describe('GenerateDialog Symbols 2D / 3D', () => {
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

  const select = (label: string): HTMLSelectElement => control<HTMLSelectElement>(label);
  const styleControls = ['Mountain style', 'Tree style', 'Settlement style'];

  it('shows Symbols first in Extras at 2D, with the style controls enabled', async () => {
    store.setGenerationGenerator('world');
    await mount();
    const first = root().querySelector('fieldset.extras select, fieldset.extras input');
    expect(first?.id).toBe('generate-symbols-3d');
    expect([...select('Symbols').options].map((o) => [o.value, o.textContent?.trim()])).toEqual([['2d', '2D'], ['3d', '3D']]);
    expect(select('Symbols').value).toBe('2d');
    for (const label of styleControls) expect(select(label).disabled, label).toBe(false);
    expect(root().textContent).not.toContain('Set by Symbols: 3D');
  });

  it('disables the style controls with a hint while 3D and restores their values on 2D', async () => {
    store.setGenerationGenerator('world');
    await mount();
    await set('Mountain style', 'sketched');
    await set('Tree style', 'flat');
    await set('Settlement style', 'markers');
    await set('Symbols', '3d');
    for (const label of styleControls) {
      const element = select(label);
      expect(element.disabled, label).toBe(true);
      const hint = root().querySelector('#' + element.getAttribute('aria-describedby'));
      expect(hint?.textContent?.trim(), label).toBe('Set by Symbols: 3D');
    }
    await set('Symbols', '2d');
    for (const label of styleControls) expect(select(label).disabled, label).toBe(false);
    expect([select('Mountain style').value, select('Tree style').value, select('Settlement style').value]).toEqual(['sketched', 'flat', 'markers']);
    expect(root().textContent).not.toContain('Set by Symbols: 3D');
  });

  it('sends symbols3d only for 3D, generates 3D symbols and records it in the provenance', async () => {
    store.setGenerationGenerator('world');
    await mount();
    await click('Generate');
    expect(Object.hasOwn(requests[0].options as object, 'symbols3d')).toBe(false);
    expect(store.project.symbols.some((s) => s.kind.startsWith('iso-'))).toBe(false);

    await set('Symbols', '3d');
    await click('Generate');
    expect(requests.at(-1)!.options).toEqual(expect.objectContaining({ symbols3d: true }));
    const kinds = store.project.symbols.map((s) => s.kind);
    expect(kinds.some((kind) => /^iso-(hamlet|village|town|city|port)$/.test(kind))).toBe(true);
    expect(kinds.some((kind) => kind === 'iso-peak' || kind === 'iso-hill')).toBe(true);
    expect(kinds.some((kind) => ['mountain', 'hill', 'conifer', 'deciduous', 'town', 'village', 'hamlet'].includes(kind))).toBe(false);
    expect(store.project.settings.generation?.options).toEqual(expect.objectContaining({ symbols3d: true }));
  });

  it('remembers 3D across a remount, saves it in a preset and loads older presets as 2D', async () => {
    localStorage.setItem(GENERATION_PRESETS_KEY, JSON.stringify([
      { name: 'Old', generatorVersion: MAP_GENERATOR_VERSION, options: { seed: 5, style: 'islands', landAmount: 0.4, decorate: true } },
    ]));
    await mount();
    await set('Symbols', '3d');
    await mount();
    expect(select('Symbols').value).toBe('3d');
    await click('Save as…');
    await set('Preset name', 'Solid');
    await click('Save');
    const saved = JSON.parse(localStorage.getItem(GENERATION_PRESETS_KEY) ?? '[]') as { name: string; options: object }[];
    expect(saved.find((p) => p.name === 'Solid')?.options).toEqual(expect.objectContaining({ symbols3d: true }));
    await set('Presets', 'Old');
    await click('Apply');
    expect(select('Symbols').value).toBe('2d');
    expect(store.generationSymbols3d()).toBe(false);
    await set('Presets', 'Solid');
    await click('Apply');
    expect(select('Symbols').value).toBe('3d');
    expect(store.generationSymbols3d()).toBe(true);
  });
});
