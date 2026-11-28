import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import type { GenerationClientRequest } from '../generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

const size = { width: 321, height: 249 };

describe('GN3 Rivers dialog contracts', () => {
  let fixture: ComponentFixture<GenerateDialog> | undefined;
  let store: EditorStore;
  let calls: {
    request: GenerationClientRequest;
    resolve(value: GenerationResult): void;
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
        new Promise((resolve) => calls.push({ request, resolve })),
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
  function labelled(label: string): HTMLLabelElement | undefined {
    return [...root().querySelectorAll('label')].find(
      (node) => node.textContent?.trim() === label,
    );
  }
  function control(label: string): HTMLSelectElement | HTMLInputElement {
    const target = labelled(label)?.control;
    expect(target, `labelled ${label} control`).toBeDefined();
    if (!(
      target instanceof HTMLSelectElement || target instanceof HTMLInputElement
    ))
      throw new Error(`Missing native ${label} control`);
    return target;
  }
  async function choose(label: string, value: string): Promise<void> {
    const target = control(label);
    target.value = value;
    target.dispatchEvent(
      new Event(target instanceof HTMLSelectElement ? 'change' : 'input', {
        bubbles: true,
      }),
    );
    await settle();
  }
  async function click(title: string): Promise<void> {
    const button = [...root().querySelectorAll('button')].find(
      (node) => node.textContent?.trim() === title,
    );
    expect(button, title).toBeDefined();
    button!.click();
    await settle();
  }
  async function finish(index: number): Promise<void> {
    const response = handleGenerationRequest({
      id: index + 1,
      ...calls[index].request,
    });
    expect(response.ok, response.ok ? '' : response.error).toBe(true);
    if (!response.ok) throw new Error(response.error);
    calls[index].resolve(response);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
  }

  it('GN3 World Rivers defaults persist through reopen Classic New and Open without project edits', async () => {
    await mount();
    const rivers = control('Rivers');
    expect(rivers).toBeInstanceOf(HTMLSelectElement);
    if (!(rivers instanceof HTMLSelectElement))
      throw new Error('Rivers must be a select');
    expect(
      [...rivers.options].map((option) => [
        option.value,
        option.textContent?.trim(),
      ]),
    ).toEqual([
      ['none', 'None'],
      ['few', 'Few'],
      ['some', 'Some'],
      ['many', 'Many'],
    ]);
    expect(rivers.value).toBe('some');
    const original = serializeProject(store.project),
      revision = store.documentRevision();
    await choose('Rivers', 'many');
    await choose('Generator', 'classic');
    expect(control('Generator').value).toBe('classic');
    expect(labelled('Rivers')).toBeUndefined();
    await choose('Generator', 'world');
    expect(control('Rivers').value).toBe('many');
    store.closeGenerateDialog();
    await mount();
    expect(control('Rivers').value).toBe('many');
    expect(serializeProject(store.project)).toBe(original);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    expect(store.documentDirty()).toBe(false);
    store.newProject(size);
    await mount();
    expect(control('Rivers').value).toBe('many');
    const opened = parseProjectFile(original);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    await mount();
    expect(control('Rivers').value).toBe('many');
    expect(store.canUndo()).toBe(false);
    expect(store.documentDirty()).toBe(false);
    await choose('Rivers', 'some');
    await click('Generate');
    expect(calls).toHaveLength(1);
    expect(Object.hasOwn(calls[0].request.options, 'rivers')).toBe(false);
    await finish(0);
  }, 120000);

  it('GN3 Rivers submissions capture confirmation intent disable controls and count river-only replacement content', async () => {
    const preferences = store as EditorStore & {
      setGenerationRivers(input: unknown): void;
      generationRivers(): 'none' | 'few' | 'some' | 'many';
    };
    await mount();
    expect(control('Rivers').value).toBe('some');
    for (const resized of [false, true]) {
      const project = createMapProject(size);
      project.paths.push({
        kind: 'river',
        geometry: 'linear',
        width: 4,
        points: [
          { x: 50, y: 50 },
          { x: 100, y: 100 },
        ],
      });
      store.loadProject(project);
      if (resized) {
        store.setMapTitle('Unsaved river map');
        expect(store.documentDirty()).toBe(true);
      }
      store.setGenerationKeepExisting(false);
      await mount();
      await choose('Rivers', 'many');
      const target = resized ? { width: 513, height: 385 } : size;
      await choose('Width', String(target.width));
      await choose('Height', String(target.height));
      expect(project.terrain.every((cell) => cell === TerrainCode.Sea)).toBe(true);
      expect(project.paths).toHaveLength(1);
      expect(project.paths[0].kind).toBe('river');
      expect(project.symbols).toEqual([]);
      expect(project.labels).toEqual([]);
      expect(project.regions).toEqual([]);
      const original = serializeProject(project),
        count = calls.length;
      await click('Generate');
      expect(control('Rivers').disabled).toBe(true);
      expect(calls).toHaveLength(count);
      await click('Back');
      expect(calls).toHaveLength(count);
      expect(serializeProject(project)).toBe(original);
      expect(control('Rivers').disabled).toBe(false);
      await click('Generate');
      expect(control('Rivers').disabled).toBe(true);
      preferences.setGenerationRivers('none');
      await settle();
      expect(preferences.generationRivers()).toBe('none');
      expect(control('Rivers').value).toBe('none');
      store.setGenerationGenerator('classic');
      await click(resized ? 'Discard changes' : 'Replace terrain');
      expect(calls).toHaveLength(count + 1);
      expect(calls[count].request.width).toBe(target.width);
      expect(calls[count].request.height).toBe(target.height);
      expect(calls[count].request.options).toMatchObject({
        generator: 'world',
        rivers: 'many',
      });
      store.setGenerationGenerator('world');
      await settle();
      expect(control('Rivers').disabled).toBe(true);
      expect(serializeProject(project)).toBe(original);
      await finish(count);
      expect(control('Rivers').disabled).toBe(false);
      expect(root().querySelector('[role="status"]')?.textContent).toMatch(
        /generated/i,
      );
      if (!resized) {
        const repeat = calls.length;
        await click('Generate');
        expect(calls).toHaveLength(repeat + 1);
        await finish(repeat);
      }
    }
  }, 120000);
});
