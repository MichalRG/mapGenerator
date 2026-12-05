import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import type { GenerationClientRequest } from '../generation-client';
import type { GenerationResult } from '../generation-protocol';
import { SeedSource } from '../seed-source';
import { GenerateDialog } from './generate-dialog';

const size = { width: 321, height: 249 };
const controls = [
  'Settlements',
  'Settlement style',
  'Roads',
  'Name settlements',
];

describe('GN4 Generate controls', () => {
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
  function labelled(title: string): HTMLLabelElement | undefined {
    return [...root().querySelectorAll('label')].find(
      (label) => label.textContent?.trim() === title,
    );
  }
  function control(title: string): HTMLSelectElement | HTMLInputElement {
    const element = labelled(title)?.control;
    expect(element, `native labelled ${title} control`).toBeDefined();
    if (!(
      element instanceof HTMLSelectElement ||
      element instanceof HTMLInputElement
    ))
      throw new Error(`Missing native ${title} control`);
    return element;
  }
  async function choose(title: string, value: string | boolean): Promise<void> {
    const element = control(title);
    if (typeof value === 'boolean' && element instanceof HTMLInputElement)
      element.checked = value;
    else element.value = String(value);
    element.dispatchEvent(
      new Event(
        element instanceof HTMLSelectElement || typeof value === 'boolean'
          ? 'change'
          : 'input',
        { bubbles: true },
      ),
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
    const request = calls[index].request,
      project = createMapProject(request);
    calls[index].resolve({
      columns: project.columns,
      rows: project.rows,
      terrain: project.terrain,
      biome: project.biome,
      symbols: [],
    });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await settle();
  }

  it('GN4 native World controls remember choices without edits and capture disabled confirmation and generation submissions', async () => {
    await mount();
    const selects = [
      [
        'Settlements',
        [
          ['none', 'None'],
          ['few', 'Few'],
          ['some', 'Some'],
          ['many', 'Many'],
        ],
        'some',
      ],
      [
        'Settlement style',
        [
          ['illustrated', 'Illustrated'],
          ['markers', 'Markers'],
          ['3d', '3D'],
        ],
        'illustrated',
      ],
      [
        'Roads',
        [
          ['none', 'None'],
          ['main', 'Main'],
          ['all', 'All'],
        ],
        'main',
      ],
    ] as const;
    for (const [title, choices, defaultValue] of selects) {
      const select = control(title);
      expect(select).toBeInstanceOf(HTMLSelectElement);
      if (!(select instanceof HTMLSelectElement))
        throw new Error('Expected native select');
      expect(
        [...select.options].map((option) => [
          option.value,
          option.textContent?.trim(),
        ]),
      ).toEqual(choices);
      expect(select.value).toBe(defaultValue);
    }
    expect(control('Name settlements')).toBeInstanceOf(HTMLInputElement);
    expect((control('Name settlements') as HTMLInputElement).type).toBe(
      'checkbox',
    );
    expect((control('Name settlements') as HTMLInputElement).checked).toBe(
      true,
    );
    await click('Generate');
    expect(calls).toHaveLength(1);
    for (const key of [
      'settlements',
      'settlementStyle',
      'roads',
      'nameSettlements',
    ])
      expect(Object.hasOwn(calls[0].request.options, key)).toBe(false);
    for (const title of controls) expect(control(title).disabled).toBe(true);
    await finish(0);
    const before = serializeProject(store.project),
      revision = store.documentRevision();
    const undo = store.canUndo(),
      dirty = store.documentDirty();
    await choose('Settlements', 'many');
    await choose('Settlement style', 'markers');
    await choose('Roads', 'all');
    await choose('Name settlements', false);
    await choose('Generator', 'classic');
    expect(control('Generator').value).toBe('classic');
    for (const title of controls) expect(labelled(title)).toBeUndefined();
    await click('Generate');
    expect(calls.at(-1)!.request.options.generator ?? 'classic').toBe(
      'classic',
    );
    for (const key of [
      'settlements',
      'settlementStyle',
      'roads',
      'nameSettlements',
    ])
      expect(Object.hasOwn(calls.at(-1)!.request.options, key)).toBe(false);
    await finish(calls.length - 1);
    await choose('Generator', 'world');
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(undo);
    expect(store.documentDirty()).toBe(dirty);
    for (const reset of ['reopen', 'new', 'open']) {
      if (reset === 'new') store.newProject(size);
      if (reset === 'open') {
        const parsed = parseProjectFile(before);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) throw new Error(parsed.error);
        store.loadProject(parsed.project);
      }
      await mount();
      expect(control('Settlements').value).toBe('many');
      expect(control('Settlement style').value).toBe('markers');
      expect(control('Roads').value).toBe('all');
      expect((control('Name settlements') as HTMLInputElement).checked).toBe(
        false,
      );
    }
    for (const resized of [false, true]) {
      const project = createMapProject(size);
      project.labels.push({
        text: 'Retained',
        x: 50,
        y: 50,
        size: 16,
        font: 'serif',
        bold: false,
        italic: false,
        color: 'ink',
        halo: true,
        letterSpacing: 0,
      });
      store.loadProject(project);
      store.setGenerationKeepExisting(false);
      if (resized) store.setMapTitle('Unsaved');
      await mount();
      await choose('Width', resized ? '513' : String(size.width));
      await choose('Height', resized ? '385' : String(size.height));
      const original = serializeProject(project),
        count = calls.length;
      await click('Generate');
      expect(calls).toHaveLength(count);
      for (const title of controls) expect(control(title).disabled).toBe(true);
      await click('Back');
      expect(serializeProject(project)).toBe(original);
      expect(calls).toHaveLength(count);
      await click('Generate');
      for (const [method, value] of [
        ['setGenerationSettlements', 'none'],
        ['setGenerationSettlementStyle', 'illustrated'],
        ['setGenerationRoads', 'none'],
        ['setGenerationNameSettlements', true],
      ] as const) {
        const setter: unknown = Reflect.get(store, method);
        expect(setter).toBeTypeOf('function');
        if (typeof setter !== 'function') throw new Error(`Missing ${method}`);
        Reflect.apply(setter, store, [value]);
      }
      await click(resized ? 'Discard changes' : 'Replace terrain');
      expect(calls).toHaveLength(count + 1);
      expect(calls[count].request.options).toMatchObject({
        generator: 'world',
        settlements: 'many',
        settlementStyle: 'markers',
        roads: 'all',
        nameSettlements: false,
      });
      for (const title of controls) expect(control(title).disabled).toBe(true);
      expect(serializeProject(project)).toBe(original);
      await finish(count);
      for (const title of controls) expect(control(title).disabled).toBe(false);
      await choose('Settlements', 'many');
      await choose('Settlement style', 'markers');
      await choose('Roads', 'all');
      await choose('Name settlements', false);
    }
  }, 120000);
});
