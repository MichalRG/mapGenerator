import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { generateLandmass } from '../../map/landmass';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import type {
  GenerationClient,
  GenerationClientRequest,
} from '../generation-client';
import type { GenerationResult } from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

describe('S7 remembered Generate Mountain style', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;
  let store: EditorStore;
  const calls: {
    request: GenerationClientRequest;
    resolve(value: GenerationResult): void;
  }[] = [];
  beforeEach(async () => {
    calls.length = 0;
    await TestBed.configureTestingModule({
      imports: [GenerateDialog],
      providers: [
        EditorStore,
        { provide: SeedSource, useValue: { next: () => 42 } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    const client: GenerationClient = {
      generate: (request) =>
        new Promise((resolve) => calls.push({ request, resolve })),
      dispose: () => undefined,
    };
    store.setGenerationClient(client);
  });
  afterEach(() => {
    store.setGenerationClient(null);
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
  });
  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
  }
  async function mount() {
    fixture?.destroy();
    store.openGenerateDialog();
    fixture = TestBed.createComponent(GenerateDialog);
    await settle();
  }
  function control(label: string): HTMLInputElement | HTMLSelectElement {
    const root: HTMLElement = fixture!.nativeElement;
    const element = Array.from(root.querySelectorAll('label')).find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    expect(element, `labelled ${label}`).toBeDefined();
    const target = element?.control;
    expect(target, `native control for ${label}`).toBeTruthy();
    if (!(
      target instanceof HTMLInputElement || target instanceof HTMLSelectElement
    ))
      throw new Error(`Missing ${label} control`);
    return target;
  }
  function mountain(): HTMLSelectElement {
    const target = control('Mountain style');
    expect(target.tagName).toBe('SELECT');
    if (!(target instanceof HTMLSelectElement))
      throw new Error('Mountain style is not a native select');
    return target;
  }
  async function select(value: string) {
    mountain().value = value;
    mountain().dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  async function click(label: string) {
    const root: HTMLElement = fixture!.nativeElement;
    const button = Array.from(root.querySelectorAll('button')).find(
      (candidate) => candidate.textContent?.trim() === label,
    );
    expect(button, label).toBeDefined();
    button!.click();
    await settle();
  }
  async function finish(index: number) {
    const call = calls[index];
    const result = generateLandmass(call.request.options, call.request);
    call.resolve(result);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
    expect(store.generating()).toBe(false);
    expect(mountain().disabled).toBe(false);
    return result;
  }

  it('Sketched Mountain style is sent with the generation request and remembered', async () => {
    await mount();
    expect(mountain().value).toBe('blended');
    expect(document.querySelector<HTMLInputElement>('#generate-terrain-relief')?.checked).toBe(true);
    await select('sketched');
    expect(store.generationMountainStyle()).toBe('sketched');
    const index = calls.length;
    await click('Generate');
    expect(calls).toHaveLength(index + 1);
    expect(calls[index].request.options).toHaveProperty('mountainStyle', 'sketched');
    expect(calls[index].request.options).toHaveProperty('terrainRelief', true);
    const result = await finish(index);
    // Generated resources and crests (the Extras defaults) follow the symbols.
    expect(store.project.symbols).toEqual([...result.symbols, ...(result.resources ?? []), ...(result.crests ?? [])]);
    expect(store.project.settings.generation?.options).toHaveProperty('mountainStyle', 'sketched');
    await mount();
    expect(mountain().value).toBe('sketched');
  });

  it('S7 Mountain style is remembered without edits and snapshots through locked confirmation same-size history and resized replacement', async () => {
    await mount();
    expect(
      Array.from(mountain().options).map((option) => [
        option.value,
        option.textContent?.trim(),
      ]),
    ).toEqual([
      ['classic', 'Classic'],
      ['blended', 'Blended'],
      ['sketched', 'Sketched'],
      ['3d', '3D'],
      ['3d-outlined', '3D outlined'],
    ]);
    expect(mountain().value).toBe('blended');
    const before = serializeProject(store.project),
      revision = store.documentRevision();
    await select('blended');
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    expect(store.documentDirty()).toBe(false);
    store.closeGenerateDialog();
    await mount();
    expect(mountain().value).toBe('blended');
    store.newProject({ width: 512, height: 512 });
    await settle();
    expect(mountain().value).toBe('blended');
    const opened = parseProjectFile(before);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    await mount();
    expect(mountain().value).toBe('blended');
    for (const keep of [true, false]) {
      const project = createMapProject({ width: 512, height: 512 });
      project.terrain.fill(TerrainCode.Land);
      project.symbols = [
        { kind: 'mountain', x: 80, y: 80, scale: 1, shade: -0.3 },
      ];
      store.loadProject(project);
      store.setGenerationKeepExisting(keep);
      await mount();
      await select('blended');
      const original = serializeProject(project);
      const index = calls.length;
      await click('Generate');
      expect(mountain().disabled).toBe(true);
      expect(calls).toHaveLength(index);
      const setStyle = Reflect.get(store, 'setGenerationMountainStyle');
      expect(typeof setStyle).toBe('function');
      setStyle.call(store, 'classic');
      await click('Replace terrain');
      expect(calls).toHaveLength(index + 1);
      expect(calls[index].request.options).toEqual({
        seed: 42,
        style: 'continents',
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
      expect(mountain().disabled).toBe(true);
      const result = await finish(index);
      expect(store.project).toBe(project);
      expect(project.symbols).toEqual(
        keep
          ? [
              { kind: 'mountain', x: 80, y: 80, scale: 1, shade: -0.3 },
              ...result.symbols,
              ...(result.resources ?? []),
              ...(result.crests ?? []),
            ]
          : [...result.symbols, ...(result.resources ?? []), ...(result.crests ?? [])],
      );
      const generated = serializeProject(project);
      store.undo();
      expect(serializeProject(project)).toBe(original);
      store.redo();
      expect(serializeProject(project)).toBe(generated);
    }
    store.newProject({ width: 512, height: 512 });
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 100, y: 100 });
    expect(store.documentDirty()).toBe(true);
    await mount();
    await select('blended');
    for (const [label, value] of [
      ['Width', '640'],
      ['Height', '384'],
    ]) {
      const input = control(label);
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await settle();
    const old = store.project,
      index = calls.length;
    await click('Generate');
    expect(mountain().disabled).toBe(true);
    expect(calls).toHaveLength(index);
    await click('Discard changes');
    expect(calls[index].request.width).toBe(640);
    expect(calls[index].request.height).toBe(384);
    expect(calls[index].request.options).toHaveProperty(
      'mountainStyle',
      'blended',
    );
    expect(mountain().disabled).toBe(true);
    const result = await finish(index);
    expect(store.project).not.toBe(old);
    expect([store.project.width, store.project.height]).toEqual([640, 384]);
    // Generated resources and crests (the Extras defaults) follow the symbols.
    expect(store.project.symbols).toEqual([...result.symbols, ...(result.resources ?? []), ...(result.crests ?? [])]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    store.newProject({ width: 512, height: 512 });
    await mount();
    await select('classic');
    const classicIndex = calls.length;
    await click('Generate');
    expect(calls).toHaveLength(classicIndex + 1);
    expect(
      Object.hasOwn(calls[classicIndex].request.options, 'mountainStyle'),
    ).toBe(false);
    await finish(classicIndex);
  });
});
