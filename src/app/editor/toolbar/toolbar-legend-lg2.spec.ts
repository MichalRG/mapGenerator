import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { MapLegend } from '../../map/map-legend';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { DesktopBridge } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

type Lg2Legend = MapLegend & {
  columns?: 'auto' | 1 | 2 | 3 | 4;
  titleSize?: number;
  entrySize?: number;
};
function legacy(): Lg2Legend {
  return {
    visible: true,
    style: 'aged',
    title: 'Key',
    titleFont: 'serif',
    x: 24,
    y: 24,
    width: 300,
    height: 160,
    entries: [
      { kind: 'conifer', label: 'Forests' },
      { kind: 'dot', label: 'Sites' },
    ],
  };
}

describe('LG2 public mounted Properties and Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: { download: () => undefined } },
        {
          provide: DesktopBridge,
          useValue: {
            available: false,
            onMenuCommand: () => () => undefined,
            onCloseRequest: () => () => undefined,
          },
        },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    const project = createMapProject({ width: 512, height: 256 });
    project.legend = legacy();
    store.loadProject(project);
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    await fixture.whenStable();
  }
  function field<T extends HTMLInputElement | HTMLSelectElement>(
    name: string,
  ): T {
    const panel = root.querySelector('[aria-label="Legend properties"]');
    expect(panel, 'visible Legend properties exists').not.toBeNull();
    const control = [
      ...panel!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input,select',
      ),
    ].find(
      (item) =>
        (item.getAttribute('aria-label') ??
          item.labels?.[0]?.textContent?.trim()) === name,
    );
    expect(control, `accessible ${name} control`).toBeDefined();
    return control as T;
  }
  async function choose(value: string): Promise<void> {
    const control = field<HTMLSelectElement>('Columns');
    control.value = value;
    expect(control.value).toBe(value);
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  async function number(name: string, value: string): Promise<void> {
    const control = field<HTMLInputElement>(name);
    expect(control.type).toBe('number');
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    control.dispatchEvent(new Event('change', { bubbles: true }));
    control.dispatchEvent(new Event('blur'));
    await settle();
  }
  function checkpoint(): unknown {
    return {
      file: serializeProject(store.project),
      revision: store.documentRevision(),
      dirty: store.documentDirty(),
      undo: store.canUndo(),
      redo: store.canRedo(),
    };
  }
  async function open(value: unknown): Promise<void> {
    const text = JSON.stringify({
      ...JSON.parse(
        serializeProject(createMapProject({ width: 512, height: 256 })),
      ),
      legend: value,
    });
    const file = new File([text], 'legend.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    const picker = root.querySelector<HTMLInputElement>(
      'input[type="file"][accept*=".json"]',
    );
    expect(picker, 'real toolbar project picker exists').not.toBeNull();
    Object.defineProperty(picker!, 'files', {
      configurable: true,
      value: [file],
    });
    picker!.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }
  function controls(
    columns: string,
    titleSize: number,
    entrySize: number,
  ): void {
    expect(field<HTMLSelectElement>('Columns').value).toBe(columns);
    expect(field<HTMLInputElement>('Title size').valueAsNumber).toBe(titleSize);
    expect(field<HTMLInputElement>('Entry size').valueAsNumber).toBe(entrySize);
  }

  it('LG2 new legends select Auto and Open reflects saved or legacy layout defaults', async () => {
    store.loadProject(createMapProject({ width: 512, height: 256 }));
    await settle();
    const toggle = root.querySelector<HTMLInputElement>('#map-legend');
    expect(toggle).not.toBeNull();
    toggle!.click();
    await settle();
    const selector = field<HTMLSelectElement>('Columns');
    expect(
      [...selector.options].map((option) => option.textContent?.trim()),
    ).toEqual(['Auto', '1', '2', '3', '4']);
    controls('auto', 30, 22);
    expect((store.project.legend as Lg2Legend).columns).toBe('auto');
    await open({ ...legacy(), columns: 3, titleSize: 41.5, entrySize: 18.25 });
    controls('3', 41.5, 18.25);
    expect(store.canUndo()).toBe(false);
    await open(legacy());
    controls('1', 30, 22);
    const saved = JSON.parse(serializeProject(store.project)).legend;
    for (const key of ['columns', 'titleSize', 'entrySize'])
      expect(saved).not.toHaveProperty(key);
  });

  it('LG2 column and fractional lettering commits each undo in one step and restore controls', async () => {
    const initial = structuredClone(store.project.legend!);
    const changes = [
      {
        apply: () => choose('2'),
        expected: { ...initial, columns: 2 },
        display: ['2', 30, 22] as const,
      },
      {
        apply: () => number('Title size', '48.5'),
        expected: { ...initial, titleSize: 48.5 },
        display: ['1', 48.5, 22] as const,
      },
      {
        apply: () => number('Entry size', '33.25'),
        expected: { ...initial, entrySize: 33.25 },
        display: ['1', 30, 33.25] as const,
      },
    ];
    for (const change of changes) {
      const map = createMapProject({ width: 512, height: 256 });
      map.legend = structuredClone(initial);
      store.loadProject(map);
      await settle();
      await change.apply();
      expect(store.project.legend).toEqual(change.expected);
      controls(change.display[0], change.display[1], change.display[2]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      await settle();
      expect(store.project.legend).toEqual(initial);
      controls('1', 30, 22);
      expect(
        store.canUndo(),
        'exactly one edit including change plus blur',
      ).toBe(false);
      store.redo();
      await settle();
      expect(store.project.legend).toEqual(change.expected);
      controls(change.display[0], change.display[1], change.display[2]);
      expect(store.canRedo()).toBe(false);
    }
  });

  it('LG2 unchanged effective legacy settings preserve missing fields revision and Redo', async () => {
    store.applyLegendEdit({ type: 'title', title: 'Changed key' });
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    await settle();
    const before = checkpoint();
    await choose('1');
    await number('Title size', '30');
    await number('Entry size', '22');
    expect(checkpoint()).toEqual(before);
    controls('1', 30, 22);
    store.redo();
    expect(store.project.legend!.title).toBe('Changed key');
  });

  it('LG2 rejected numeric drafts identify the field restore display and preserve Redo', async () => {
    store.applyLegendEdit({ type: 'title', title: 'Changed key' });
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    await settle();
    const before = checkpoint();
    for (const [label, key, committed] of [
      ['Title size', 'titleSize', 30],
      ['Entry size', 'entrySize', 22],
    ] as const) {
      for (const invalid of ['', '7.99', '96.01']) {
        await number(label, invalid);
        const panel = root.querySelector('[aria-label="Legend properties"]')!;
        const feedback = panel.querySelector('[role="alert"]');
        expect(feedback, 'rejection is announced').not.toBeNull();
        expect(feedback!.textContent).toMatch(
          new RegExp(`legend\\.${key}|${label}`, 'i'),
        );
        expect(field<HTMLInputElement>(label).valueAsNumber).toBe(committed);
        expect(checkpoint()).toEqual(before);
      }
    }
    store.redo();
    expect(store.project.legend!.title).toBe('Changed key');
  });

  it('LG2 rejected Open reports the offending field without replacing dirty document or history', async () => {
    store.applyLegendEdit({ type: 'title', title: 'Keep this dirty title' });
    store.applyLegendEdit({ type: 'style', style: 'torn' });
    store.undo();
    expect(store.documentDirty()).toBe(true);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const identity = store.project;
    const before = checkpoint();
    for (const [key, value] of [
      ['columns', 2.5],
      ['titleSize', null],
      ['entrySize', '22'],
    ] as const) {
      await open({ ...legacy(), [key]: value });
      expect(root.textContent).toContain(`legend.${key}`);
      expect(store.project).toBe(identity);
      expect(checkpoint()).toEqual(before);
    }
    store.undo();
    expect(store.project.legend!.title).toBe(legacy().title);
    store.redo();
    expect(store.project.legend!.title).toBe('Keep this dirty title');
    store.redo();
    expect(store.project.legend!.style).toBe('torn');
  });
});
