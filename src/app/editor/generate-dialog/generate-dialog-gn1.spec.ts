import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import type { GenerationClientRequest } from '../generation-client';
import type { GenerationResult } from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

const keepLabel = 'Keep existing symbols, paths, labels and regions';
const worldLabels = ['Generator', 'Mountains', 'Mountain passes', 'Coastline'];
const size = { width: 321, height: 249 };

describe('GN1 Generate dialog acceptance', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;
  let store: EditorStore;
  let calls: {
    request: GenerationClientRequest;
    resolve(result: GenerationResult): void;
    reject(error: Error): void;
  }[];

  beforeEach(async () => {
    calls = [];
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [
        EditorStore,
        { provide: SeedSource, useValue: { next: () => 42 } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject(size));
    store.setGenerationClient({
      generate: (request) =>
        new Promise((resolve, reject) => {
          calls.push({ request, resolve, reject });
        }),
      dispose: () => undefined,
    });
  });
  afterEach(() => {
    store.setGenerationClient(null);
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
  });

  function root(): HTMLElement {
    return fixture!.nativeElement;
  }
  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
  }
  async function mount(): Promise<void> {
    fixture?.destroy();
    store.openGenerateDialog();
    fixture = TestBed.createComponent(GenerateDialog);
    await settle();
  }
  function control(label: string): HTMLSelectElement | HTMLInputElement {
    const node = [...root().querySelectorAll('label')].find(
      (entry) => entry.textContent?.trim() === label,
    );
    expect(node, `label ${label}`).toBeDefined();
    const target = node?.control;
    if (!(
      target instanceof HTMLInputElement || target instanceof HTMLSelectElement
    )) {
      throw new Error(`Missing native ${label} control`);
    }
    return target;
  }
  function select(label: string): HTMLSelectElement {
    const target = control(label);
    expect(target).toBeInstanceOf(HTMLSelectElement);
    if (!(target instanceof HTMLSelectElement))
      throw new Error(`Not a select: ${label}`);
    return target;
  }
  async function choose(label: string, value: string): Promise<void> {
    const target = control(label);
    target.value = value;
    target.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  async function click(label: string): Promise<void> {
    const button = [...root().querySelectorAll('button')].find(
      (entry) => entry.textContent?.trim() === label,
    );
    expect(button, label).toBeDefined();
    button!.click();
    await settle();
  }
  async function chooseWorld(): Promise<void> {
    await choose('Generator', 'world');
    await choose('Mountains', 'many');
    await choose('Mountain passes', 'many');
    await choose('Coastline', 'rugged');
    await choose('Mountain style', 'blended');
  }
  function locked(): void {
    for (const label of [
      ...worldLabels,
      'Style',
      'Mountain style',
      'Width',
      'Height',
      'Land amount',
      'Seed',
      'Decorations',
      keepLabel,
    ]) {
      expect(control(label).disabled, label).toBe(true);
    }
  }
  function generated(dimensions: {
    width: number;
    height: number;
  }): GenerationResult {
    const project = createMapProject(dimensions);
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(BiomeCode.Forest);
    return {
      columns: project.columns,
      rows: project.rows,
      terrain: project.terrain,
      biome: project.biome,
      symbols: [{ kind: 'conifer', x: 20, y: 30, scale: 1 }],
    };
  }
  async function finish(index: number): Promise<void> {
    calls[index].resolve(generated(calls[index].request));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
  }

  it('GN1 fresh World native choices retain Style focus and session preferences while Classic submits only shared options', async () => {
    await mount();
    expect(document.activeElement).toBe(select('Style'));
    const choices: Record<string, [string, string][]> = {
      Generator: [
        ['world', 'World'],
        ['classic', 'Classic'],
      ],
      Mountains: [
        ['none', 'None'],
        ['few', 'Few'],
        ['normal', 'Normal'],
        ['many', 'Many'],
      ],
      'Mountain passes': [
        ['none', 'None'],
        ['some', 'Some'],
        ['many', 'Many'],
      ],
      Coastline: [
        ['mixed', 'Mixed'],
        ['smooth', 'Smooth'],
        ['normal', 'Normal'],
        ['rugged', 'Rugged'],
      ],
    };
    for (const label of worldLabels) {
      expect(
        [...select(label).options]
          .map((o) => [o.value, o.textContent?.trim()])
          .sort(),
      ).toEqual(choices[label].slice().sort());
    }
    expect(select('Generator').value).toBe('world');
    expect(select('Mountains').value).toBe('normal');
    expect(select('Mountain passes').value).toBe('some');
    expect(select('Coastline').value).toBe('mixed');
    for (const label of [
      'Mountain style',
      'Width',
      'Height',
      'Land amount',
      'Seed',
      'Decorations',
      keepLabel,
    ]) {
      expect(control(label).disabled).toBe(false);
    }
    const original = serializeProject(store.project),
      revision = store.documentRevision();
    await chooseWorld();
    expect(serializeProject(store.project)).toBe(original);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    await choose('Generator', 'classic');
    expect(select('Generator').value).toBe('classic');
    expect(select('Style').value).toBe('continents');
    for (const label of worldLabels.slice(1)) {
      expect(
        [...root().querySelectorAll('label')].some(
          (entry) => entry.textContent?.trim() === label,
        ),
      ).toBe(false);
    }
    await click('Generate');
    expect(calls).toHaveLength(1);
    expect(calls[0].request.options).toEqual({
      seed: 42,
      style: 'continents',
      landAmount: 0.4,
      decorate: true,
      mountainStyle: 'blended',
      terrainRelief: true,
      mirrorDecorations: true,
      cliffs: 'some',
      wilds: 'light',
      seaCreatures: true,
      resources: 'some',
      crests: 'cities',
    });
    await finish(0);
    await choose('Generator', 'world');
    const remembered = () => {
      expect(select('Generator').value).toBe('world');
      expect(select('Mountains').value).toBe('many');
      expect(select('Mountain passes').value).toBe('many');
      expect(select('Coastline').value).toBe('rugged');
    };
    remembered();
    store.closeGenerateDialog();
    await mount();
    remembered();
    store.newProject(size);
    await mount();
    remembered();
    const opened = parseProjectFile(original);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    await mount();
    remembered();
  });

  it('GN1 confirmation captures World controls Keep and dimensions locks new selects and Back never dispatches', async () => {
    for (const resized of [false, true]) {
      const project = createMapProject(size);
      project.terrain.fill(TerrainCode.Land);
      store.loadProject(project);
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 80, y: 80 });
      const retained = project.symbols.slice();
      store.setGenerationKeepExisting(true);
      await mount();
      await chooseWorld();
      const target = resized ? { width: 513, height: 385 } : size;
      for (const [label, value] of [
        ['Width', String(target.width)],
        ['Height', String(target.height)],
      ]) {
        const input = control(label);
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await settle();
      expect(control(keepLabel).disabled).toBe(resized);
      const before = serializeProject(project),
        index = calls.length;
      await click('Generate');
      locked();
      expect(calls).toHaveLength(index);
      await click('Back');
      expect(calls).toHaveLength(index);
      expect(serializeProject(project)).toBe(before);
      expect(select('Generator').disabled).toBe(false);
      await click('Generate');
      locked();
      for (const [method, value] of [
        ['setGenerationGenerator', 'classic'],
        ['setGenerationMountains', 'none'],
        ['setGenerationMountainPasses', 'none'],
        ['setGenerationCoastline', 'smooth'],
      ]) {
        const setter: unknown = Reflect.get(store, method);
        expect(typeof setter, method).toBe('function');
        if (typeof setter !== 'function')
          throw new Error(`Missing public preference setter ${method}`);
        setter.call(store, value);
      }
      store.setGenerationKeepExisting(false);
      await click(resized ? 'Discard changes' : 'Replace terrain');
      expect(calls).toHaveLength(index + 1);
      expect(calls[index].request).toEqual({
        options: {
          seed: 42,
          style: 'continents',
          landAmount: 0.4,
          decorate: true,
          mountainStyle: 'blended',
          terrainRelief: true,
          mirrorDecorations: true,
          generator: 'world',
          mountains: 'many',
          mountainPasses: 'many',
          coastline: 'rugged',
          cliffs: 'some',
          wilds: 'light',
          seaCreatures: true,
          resources: 'some',
          crests: 'cities',
        },
        ...target,
      });
      expect(select('Generator').disabled).toBe(true);
      expect(store.project).toBe(project);
      expect(serializeProject(project)).toBe(before);
      await finish(index);
      expect(root().querySelector('[role="status"]')?.textContent).toMatch(
        /generated/i,
      );
      expect(select('Generator').disabled).toBe(false);
      if (resized) {
        expect(store.project).not.toBe(project);
        expect([store.project.width, store.project.height]).toEqual([
          target.width,
          target.height,
        ]);
        expect(store.project.symbols).toEqual(generated(target).symbols);
        expect(store.canUndo()).toBe(false);
      } else {
        expect(project.symbols).toEqual([
          ...retained,
          ...generated(target).symbols,
        ]);
        store.undo();
        expect(serializeProject(project)).toBe(before);
      }
    }
    store.newProject(size);
    await mount();
    await chooseWorld();
    const original = store.project,
      before = serializeProject(original),
      index = calls.length;
    await click('Generate');
    expect(select('Mountains').disabled).toBe(true);
    calls[index].reject(new Error('worker failed'));
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
    expect(store.project).toBe(original);
    expect(serializeProject(original)).toBe(before);
    expect(store.canUndo()).toBe(false);
    expect(root().querySelector('[role="status"]')?.textContent).toMatch(
      /not generated|failed/i,
    );
    expect(select('Mountains').disabled).toBe(false);
  });
});
