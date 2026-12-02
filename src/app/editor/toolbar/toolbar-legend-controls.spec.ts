import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAX_LABEL_TEXT_LENGTH } from '../../map/labels';
import type { LegendEntry, MapLegend } from '../../map/map-legend';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { DesktopBridge } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

function savedLegend(): MapLegend {
  return {
    visible: true,
    style: 'double-frame',
    title: 'Northern realms',
    titleFont: 'almendra',
    x: 24,
    y: 24,
    width: 380,
    height: 240,
    entries: [
      { kind: 'conifer', label: 'Forests' },
      { kind: 'dot', label: 'Waypoints' },
      { kind: 'village', label: 'Villages' },
    ],
  };
}

describe('LG1b mounted legend controls', () => {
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
    project.legend = savedLegend();
    store.loadProject(project);
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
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
    const properties = root.querySelector('[aria-label="Properties"]');
    expect(properties, 'the mounted Properties panel exists').not.toBeNull();
    const control = [
      ...properties!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input,select',
      ),
    ].find(
      (item) =>
        (item.getAttribute('aria-label') ??
          item.labels?.[0]?.textContent?.trim()) === name,
    );
    expect(control, `accessible field ${name}`).toBeDefined();
    return control as T;
  }

  function action(name: string, scope: ParentNode = root): HTMLButtonElement {
    const control = [
      ...scope.querySelectorAll<HTMLButtonElement>('button'),
    ].find(
      (item) =>
        (item.getAttribute('aria-label') ?? item.textContent?.trim()) === name,
    );
    expect(control, `action ${name}`).toBeDefined();
    return control!;
  }

  function rowAction(index: number, name: string): HTMLButtonElement {
    const label = field<HTMLInputElement>(`Entry ${index + 1} label`);
    let row = label.parentElement;
    while (
      row &&
      ![...row.querySelectorAll('button')].some(
        (button) => button.textContent?.trim() === 'Save entry',
      )
    ) {
      row = row.parentElement;
    }
    expect(row, 'the current row contains its editing controls').not.toBeNull();
    return action(name, row!);
  }

  async function click(name: string, index?: number): Promise<void> {
    const control = index === undefined ? action(name) : rowAction(index, name);
    expect(control.disabled, `${name} is enabled`).toBe(false);
    control.click();
    await settle();
  }

  async function choose(name: string, value: string): Promise<void> {
    const control = field<HTMLSelectElement>(name);
    expect([...control.options].some((option) => option.value === value)).toBe(
      true,
    );
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  async function input(name: string, value: string): Promise<void> {
    const control = field<HTMLInputElement>(name);
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  }

  function expectRows(entries: readonly LegendEntry[]): void {
    expect(store.project.legend!.entries).toEqual(entries);
    const properties = root.querySelector('[aria-label="Properties"]');
    expect(properties).not.toBeNull();
    const labels = [
      ...properties!.querySelectorAll<HTMLInputElement>('input'),
    ].filter((control) =>
      /^Entry \d+ label$/.test(control.getAttribute('aria-label') ?? ''),
    );
    expect(labels.map((control) => control.value)).toEqual(
      entries.map((entry) => entry.label),
    );
    entries.forEach((entry, index) => {
      expect
        .soft(
          field<HTMLSelectElement>(`Entry ${index + 1} symbol`).value,
          `row ${index + 1} selected kind`,
        )
        .toBe(entry.kind);
    });
  }

  function expectRestored(legend: MapLegend): void {
    expect(store.project.legend).toEqual(legend);
    expect
      .soft(field<HTMLSelectElement>('Legend style').value)
      .toBe(legend.style);
    expect
      .soft(field<HTMLSelectElement>('Legend title font').value)
      .toBe(legend.titleFont);
    expectRows(legend.entries);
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

  function alert(): HTMLElement {
    const feedback = root.querySelector<HTMLElement>(
      '[aria-label="Properties"] [role="alert"]',
    );
    expect(feedback, 'validation has an accessible alert').not.toBeNull();
    return feedback!;
  }

  it('LG1b saved selectors display non-first values and style and font changes commit immediately', async () => {
    expectRestored(savedLegend());
    await choose('Legend style', 'torn');
    expect(store.project.legend!.style).toBe('torn');
    expect(field<HTMLSelectElement>('Legend style').value).toBe('torn');
    await choose('Legend title font', 'pirata-one');
    expect(store.project.legend!.titleFont).toBe('pirata-one');
    expect(field<HTMLSelectElement>('Legend title font').value).toBe(
      'pirata-one',
    );
  });

  it('LG1b a fresh panel selects City and adding Conifer retains the local selection and committed row kind', async () => {
    store.loadProject(createMapProject({ width: 512, height: 256 }));
    await settle();
    const checkbox = root.querySelector<HTMLInputElement>('#map-legend');
    expect(checkbox).not.toBeNull();
    checkbox!.click();
    await settle();
    expect
      .soft(field<HTMLSelectElement>('New entry symbol').value)
      .toBe('city');
    await choose('New entry symbol', 'conifer');
    await input('Entry label', 'Pine woods');
    await click('Add entry');
    expectRows([{ kind: 'conifer', label: 'Pine woods' }]);
    expect(field<HTMLSelectElement>('New entry symbol').value).toBe('conifer');
    expect(JSON.parse(serializeProject(store.project)).legend.entries).toEqual([
      { kind: 'conifer', label: 'Pine woods' },
    ]);
    expect(store.project.symbols).toEqual([]);
  });

  it('LG1b Save entry commits only the clicked draft pair as one undoable edit', async () => {
    const before = savedLegend().entries;
    const state = checkpoint();
    await choose('Entry 2 symbol', 'deciduous');
    await input('Entry 2 label', 'Broadleaf woods');
    expect(field<HTMLSelectElement>('Entry 2 symbol').value).toBe('deciduous');
    expect(field<HTMLInputElement>('Entry 2 label').value).toBe(
      'Broadleaf woods',
    );
    expect(checkpoint()).toEqual(state);
    await click('Save entry', 1);
    expectRows([
      before[0],
      { kind: 'deciduous', label: 'Broadleaf woods' },
      before[2],
    ]);
    await click('Undo');
    expectRows(before);
    expect(store.canUndo(), 'one Undo consumes the only committed edit').toBe(
      false,
    );
    await click('Redo');
    expectRows([
      before[0],
      { kind: 'deciduous', label: 'Broadleaf woods' },
      before[2],
    ]);
  });

  it('LG1b Earlier and Later move the clicked pair one slot and keep boundary controls disabled', async () => {
    const [forest, waypoint, village] = savedLegend().entries;
    expect(rowAction(0, 'Earlier').disabled).toBe(true);
    expect(rowAction(2, 'Later').disabled).toBe(true);
    await click('Earlier', 1);
    expectRows([waypoint, forest, village]);
    expect(rowAction(0, 'Earlier').disabled).toBe(true);
    expect(rowAction(2, 'Later').disabled).toBe(true);
    await click('Later', 1);
    expectRows([waypoint, village, forest]);
    expect(rowAction(0, 'Earlier').disabled).toBe(true);
    expect(rowAction(2, 'Later').disabled).toBe(true);
  });

  it('LG1b Remove entry deletes only the middle pair and realigns remaining controls', async () => {
    const before = savedLegend().entries;
    await click('Remove entry', 1);
    expectRows([before[0], before[2]]);
    expect(rowAction(0, 'Earlier').disabled).toBe(true);
    expect(rowAction(1, 'Later').disabled).toBe(true);
  });

  it('LG1b toolbar Undo and Redo restore all selectors discard row drafts and retain the local new kind', async () => {
    await choose('New entry symbol', 'big-dot');
    const states = [structuredClone(store.project.legend!)];
    await choose('Entry 2 symbol', 'deciduous');
    await input('Entry 2 label', 'Green woods');
    await click('Save entry', 1);
    states.push(structuredClone(store.project.legend!));
    await choose('Legend style', 'torn');
    states.push(structuredClone(store.project.legend!));
    await choose('Legend title font', 'pirata-one');
    states.push(structuredClone(store.project.legend!));
    for (const state of states.slice(0, -1).reverse()) {
      await choose('Entry 1 symbol', 'castle');
      await input('Entry 1 label', 'Uncommitted draft');
      await click('Undo');
      expectRestored(state);
      expect(field<HTMLSelectElement>('New entry symbol').value).toBe(
        'big-dot',
      );
    }
    for (const state of states.slice(1)) {
      await choose('Entry 1 symbol', 'castle');
      await input('Entry 1 label', 'Another draft');
      await click('Redo');
      expectRestored(state);
      expect(field<HTMLSelectElement>('New entry symbol').value).toBe(
        'big-dot',
      );
    }
  });

  it('LG1b toolbar file input Open displays incoming selectors and new kind resets only on remount', async () => {
    await choose('New entry symbol', 'big-dot');
    await choose('Entry 1 symbol', 'castle');
    await input('Entry 1 label', 'Discard this draft');
    const incoming = createMapProject({ width: 512, height: 256 });
    incoming.legend = {
      ...savedLegend(),
      style: 'torn',
      titleFont: 'pirata-one',
      title: 'Southern realms',
      entries: [
        { kind: 'port', label: 'Harbours' },
        { kind: 'deciduous', label: 'Groves' },
      ],
    };
    const text = serializeProject(incoming);
    const file = new File([text], 'southern-map.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', { value: async () => text });
    const picker = root.querySelector<HTMLInputElement>(
      'input[type="file"][accept*=".json"]',
    );
    expect(picker, 'toolbar Open uses a project file input').not.toBeNull();
    await click('Open');
    Object.defineProperty(picker!, 'files', {
      configurable: true,
      value: [file],
    });
    picker!.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expectRestored(incoming.legend);
    expect(field<HTMLSelectElement>('New entry symbol').value).toBe('big-dot');
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    const checkbox = root.querySelector<HTMLInputElement>('#map-legend')!;
    checkbox.click();
    await settle();
    checkbox.click();
    await settle();
    expectRestored(incoming.legend);
    expect(field<HTMLSelectElement>('New entry symbol').value).toBe('city');
  });

  it('LG1b rejected blank and over-limit row saves announce the UTF-16 rule without consuming Redo', async () => {
    const original = savedLegend().entries;
    await input('Entry 2 label', 'Changed waypoint');
    await click('Save entry', 1);
    await click('Undo');
    expect(store.canRedo()).toBe(true);
    expect(store.markDocumentSaved(store.documentRevision())).toBe(true);
    const before = checkpoint();
    for (const draft of [
      '',
      '   ',
      'x'.repeat(MAX_LABEL_TEXT_LENGTH + 1),
      '\u{1f332}'.repeat(Math.floor(MAX_LABEL_TEXT_LENGTH / 2) + 1),
    ]) {
      await input('Entry 2 label', draft);
      await click('Save entry', 1);
      expect(store.project.legend!.entries).toEqual(original);
      expect(checkpoint()).toEqual(before);
      expect(alert().textContent).toMatch(/nonblank/i);
      expect(alert().textContent).toMatch(/single.line/i);
      expect(alert().textContent).toContain(String(MAX_LABEL_TEXT_LENGTH));
      expect.soft(alert().textContent).toMatch(/UTF-16 code units/i);
      expect(field<HTMLInputElement>('Entry 2 label').value).toBe(draft);
    }
    await click('Redo');
    expectRows([
      original[0],
      { ...original[1], label: 'Changed waypoint' },
      original[2],
    ]);
  });

  it('LG1b correcting a rejected row to exactly 100 UTF-16 code units commits and clears feedback', async () => {
    await input('Entry 2 label', '');
    await click('Save entry', 1);
    expect(alert().textContent?.trim().length).toBeGreaterThan(0);
    const valid =
      '\u{1f332}'.repeat(Math.floor(MAX_LABEL_TEXT_LENGTH / 2)) +
      'x'.repeat(MAX_LABEL_TEXT_LENGTH % 2);
    await input('Entry 2 label', valid);
    await click('Save entry', 1);
    const before = savedLegend().entries;
    expectRows([before[0], { ...before[1], label: valid }, before[2]]);
    expect(alert().textContent?.trim()).toBe('');
    await click('Undo');
    expectRows(before);
  });
});
