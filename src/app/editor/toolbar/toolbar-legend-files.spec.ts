import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  LABEL_FONTS,
  MAX_LABEL_TEXT_LENGTH,
  type LabelFont,
} from '../../map/labels';
import { createMapProject, type MapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { SymbolKind } from '../../map/symbols';
import { symbolEntry } from '../../map/symbols';
import { DesktopBridge } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

interface LegendRecord {
  visible: boolean;
  style: 'aged' | 'torn' | 'double-frame';
  title: string;
  titleFont: LabelFont;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: { kind: SymbolKind; label: string }[];
}
function record(visible = true): LegendRecord {
  return {
    visible,
    style: 'double-frame',
    title: 'Ports & cities',
    titleFont: 'almendra',
    x: 40.5,
    y: 25.5,
    width: 380,
    height: 210,
    entries: [
      { kind: 'city', label: 'Cities' },
      { kind: 'conifer', label: 'Forests' },
    ],
  };
}
function current(store: EditorStore): LegendRecord | undefined {
  return (store.project as MapProject & { legend?: LegendRecord }).legend;
}
function blob(text: string): Blob {
  const file = new Blob([text], { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => text });
  return file;
}
function textOf(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read saved project'));
    reader.readAsText(file);
  });
}

describe('LG1 public toolbar controls and file routes', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  let downloads: Blob[];
  let desktop: boolean;
  let desktopIncoming: Blob;
  let desktopSaved: Blob | undefined;
  const bridge = {
    get available() {
      return desktop;
    },
    onMenuCommand: () => () => undefined,
    onCloseRequest: () => () => undefined,
    openProject: async () => ({
      status: 'opened' as const,
      file: 'legend-file',
      blob: desktopIncoming,
    }),
    writeProject: async (file: Blob) => {
      desktopSaved = file;
      return { status: 'saved' as const, file: 'legend-file' };
    },
    releaseFile: () => undefined,
  };
  beforeEach(async () => {
    desktop = false;
    downloads = [];
    desktopSaved = undefined;
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        {
          provide: FileDownload,
          useValue: { download: (file: Blob) => downloads.push(file) },
        },
        { provide: DesktopBridge, useValue: bridge },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 256 }));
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
  function checkbox(): HTMLInputElement {
    const control = root.querySelector<HTMLInputElement>(
      'nav.menu-bar #map-legend',
    );
    expect(control, 'Legend is a map decoration control').not.toBeNull();
    expect(
      root.querySelector<HTMLLabelElement>('label[for=map-legend]')?.control,
    ).toBe(control);
    return control!;
  }
  function button(
    pattern: RegExp,
    scope: ParentNode = root,
  ): HTMLButtonElement {
    const found = [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
      (item) =>
        pattern.test(
          item.getAttribute('aria-label') ?? item.textContent?.trim() ?? '',
        ) && !item.disabled,
    );
    expect(found, `available action ${pattern}`).toBeDefined();
    return found!;
  }
  function labelled<T extends HTMLInputElement | HTMLSelectElement>(
    pattern: RegExp,
  ): T {
    const properties = root.querySelector('[aria-label="Properties"]');
    expect(properties, 'Properties is available').not.toBeNull();
    const found = [
      ...properties!.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
        'input,select',
      ),
    ].find((item) =>
      pattern.test(
        item.getAttribute('aria-label') ??
          item.labels?.[0]?.textContent?.trim() ??
          '',
      ),
    );
    expect(found, `accessible field ${pattern}`).toBeDefined();
    return found as T;
  }
  async function chooseCity(): Promise<void> {
    const properties = root.querySelector('[aria-label="Properties"]');
    expect(properties).not.toBeNull();
    const select = [
      ...properties!.querySelectorAll<HTMLSelectElement>('select'),
    ].find((control) =>
      [...control.options].some((option) => option.value === 'city'),
    );
    if (select) {
      select.value = 'city';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      button(/^Settlements$/i, properties!).click();
      await settle();
      button(
        new RegExp(`^${symbolEntry('city')!.label}$`, 'i'),
        properties!,
      ).click();
    }
    await settle();
  }

  it('LG1 toolbar creates default visible legend with properties and restores hidden content', async () => {
    expect(current(store)).toBeUndefined();
    expect(checkbox().checked).toBe(false);
    checkbox().click();
    await settle();
    expect(current(store)).toMatchObject({
      visible: true,
      style: 'aged',
      title: 'Legend',
      titleFont: 'serif',
      entries: [],
    });
    const title = labelled<HTMLInputElement>(/^(?:legend )?title$/i);
    expect(title.value).toBe('Legend');
    const font = labelled<HTMLSelectElement>(/^(?:legend )?(?:title )?font$/i);
    expect([...font.options].map((option) => option.value)).toEqual(
      expect.arrayContaining([...LABEL_FONTS]),
    );
    const style = labelled<HTMLSelectElement>(
      /^(?:legend )?(?:background )?style$/i,
    );
    expect([...style.options].map((option) => option.value)).toEqual(
      expect.arrayContaining(['aged', 'torn', 'double-frame']),
    );
    title.focus();
    title.value = 'Northern ports';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    title.dispatchEvent(new Event('change', { bubbles: true }));
    title.blur();
    await settle();
    expect(current(store)!.title).toBe('Northern ports');
    const placement = {
      tool: store.activeToolId(),
      kind: store.activeSymbolKind(),
      scale: store.symbolScale(),
    };
    for (const text of ['Cities', 'Ancient cities']) {
      await chooseCity();
      const label = labelled<HTMLInputElement>(
        /^(?:(?:new|entry|row|legend entry) )?(?:label|text)$/i,
      );
      label.focus();
      label.value = text;
      label.dispatchEvent(new Event('input', { bubbles: true }));
      const properties = root.querySelector('[aria-label="Properties"]')!;
      button(/^Add(?: (?:legend )?(?:entry|row))?$/i, properties).click();
      await settle();
    }
    expect(current(store)!.entries).toEqual([
      { kind: 'city', label: 'Cities' },
      { kind: 'city', label: 'Ancient cities' },
    ]);
    expect(store.project.symbols).toEqual([]);
    expect({
      tool: store.activeToolId(),
      kind: store.activeSymbolKind(),
      scale: store.symbolScale(),
    }).toEqual(placement);
    const before = structuredClone(current(store)!);
    checkbox().click();
    await settle();
    expect(current(store)).toEqual({ ...before, visible: false });
    checkbox().click();
    await settle();
    expect(current(store)).toEqual(before);
    expect(labelled<HTMLInputElement>(/^(?:legend )?title$/i).value).toBe(
      before.title,
    );
  });

  it('LG1 invalid title drafts show feedback without committing or changing history', async () => {
    checkbox().click();
    await settle();
    for (const value of [
      '',
      '   ',
      'line\nbreak',
      '\u0000',
      'x'.repeat(MAX_LABEL_TEXT_LENGTH + 1),
    ]) {
      const before = serializeProject(store.project);
      const revision = store.documentRevision();
      const title = labelled<HTMLInputElement>(/^(?:legend )?title$/i);
      title.focus();
      if (value.includes('\n')) {
        const paste = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(paste, 'clipboardData', {
          value: { getData: () => value },
        });
        title.dispatchEvent(paste);
      } else {
        title.value = value;
        title.dispatchEvent(new Event('input', { bubbles: true }));
        title.dispatchEvent(new Event('change', { bubbles: true }));
      }
      title.blur();
      await settle();
      expect(serializeProject(store.project)).toBe(before);
      expect(store.documentRevision()).toBe(revision);
      const feedback = root.querySelector(
        '[aria-label="Properties"] [role="alert"], [aria-label="Properties"] [aria-live]',
      );
      expect(
        feedback,
        'invalid drafts have accessible feedback',
      ).not.toBeNull();
      expect(feedback!.textContent?.trim().length).toBeGreaterThan(0);
    }
  });

  it('LG1 web and desktop Save Open round-trip shown and hidden legends and old files clear editing', async () => {
    for (const visible of [true, false])
      for (const route of ['web', 'desktop']) {
        const map: MapProject & { legend?: LegendRecord } = createMapProject({
          width: 512,
          height: 256,
        });
        map.legend = record(visible);
        store.loadProject(map);
        await settle();
        desktop = route === 'desktop';
        if (desktop)
          expect(await fixture.componentInstance.saveDesktop()).toBe('saved');
        else fixture.componentInstance.save();
        await settle();
        const saved = desktop ? desktopSaved : downloads.at(-1);
        expect(saved, `${route} saves a project`).toBeDefined();
        const text = await textOf(saved!);
        expect(JSON.parse(text).legend).toEqual(record(visible));
        store.newProject({ width: 512, height: 256 });
        if (desktop) {
          desktopIncoming = blob(text);
          fixture.componentInstance.openPicker();
          await settle();
        } else await fixture.componentInstance.openFile(blob(text));
        await settle();
        expect(current(store)).toEqual(record(visible));
        const editing = store as EditorStore & {
          setLegendEditing?: (active: boolean) => void;
          legendEditing?: () => boolean;
        };
        expect(editing.setLegendEditing).toBeTypeOf('function');
        editing.setLegendEditing!(true);
        desktop = false;
        await fixture.componentInstance.openFile(
          blob(serializeProject(createMapProject({ width: 64, height: 64 }))),
        );
        await settle();
        expect(current(store)).toBeUndefined();
        expect(editing.legendEditing!()).toBe(false);
        expect(checkbox().checked).toBe(false);
      }
  });

  it('LG1 failed Open reports nested legend errors and preserves document dirty state and both history directions', async () => {
    store.setMapTitle('Unsaved active map');
    store.setMapDescription('Retained description');
    store.undo();
    const active = store.project;
    const before = serializeProject(active);
    const revision = store.documentRevision();
    expect(store.documentDirty()).toBe(true);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const invalid = [
      { value: { ...record(), title: 'two\nlines' }, field: 'legend.title' },
      { value: { ...record(), width: 0 }, field: 'legend.width' },
      {
        value: { ...record(), entries: [{ kind: 'custom', label: 'Custom' }] },
        field: 'legend.entries[0].kind',
      },
    ];
    for (const { value, field } of invalid) {
      const incoming = JSON.parse(
        serializeProject(createMapProject({ width: 64, height: 48 })),
      );
      incoming.legend = value;
      await fixture.componentInstance.openFile(blob(JSON.stringify(incoming)));
      await settle();
      const alert = root.querySelector('[role=alert]');
      expect(alert).not.toBeNull();
      expect(alert!.textContent).toContain(field);
      expect(store.project).toBe(active);
      expect(serializeProject(active)).toBe(before);
      expect(store.documentRevision()).toBe(revision);
      expect(store.documentDirty()).toBe(true);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(true);
    }
    store.redo();
    expect(store.mapDescription()).toBe('Retained description');
    store.undo();
    store.undo();
    expect(store.mapTitle()).not.toBe('Unsaved active map');
  });

  it('LG1 legend-only edits protect New and resized Generate until discard is accepted', async () => {
    checkbox().click();
    await settle();
    expect(store.documentDirty()).toBe(true);
    const active = store.project;
    const before = serializeProject(active);
    fixture.componentInstance.newMap();
    await settle();
    const sizeDialog = root.querySelector('[role=dialog]');
    expect(sizeDialog).not.toBeNull();
    button(/^(?:Create|New)(?: (?:new )?map)?$/i, sizeDialog!).click();
    await settle();
    const confirm = root.querySelector('[role=dialog]');
    expect(confirm).not.toBeNull();
    expect(confirm!.textContent).toMatch(/discard|unsaved/i);
    button(/cancel|keep|back/i, confirm!).click();
    await settle();
    expect(store.project).toBe(active);
    expect(serializeProject(active)).toBe(before);
    for (const [id, value] of [
      ['map-width', '128'],
      ['map-height', '128'],
    ]) {
      const input = root.querySelector<HTMLInputElement>(`#${id}`)!;
      expect(input).not.toBeNull();
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    button(/^Create map$/i).click();
    await settle();
    button(/^Discard changes$/i).click();
    await settle();
    expect(store.project).not.toBe(active);
    expect(current(store)).toBeUndefined();
    checkbox().click();
    await settle();
    const source = store.project;
    const legendBytes = serializeProject(source);
    const generate = vi.fn(
      async (request: { width: number; height: number }) => {
        const map = createMapProject(request);
        map.terrain.fill(1);
        return {
          columns: map.columns,
          rows: map.rows,
          terrain: map.terrain,
          biome: map.biome,
          symbols: [],
        };
      },
    );
    store.setGenerationClient({ generate, dispose: () => undefined });
    store.openGenerateDialog();
    await settle();
    const width = root.querySelector<HTMLInputElement>(
      '[role=dialog] #map-width',
    );
    expect(width).not.toBeNull();
    width!.value = '256';
    width!.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    button(/^Generate$/i).click();
    await settle();
    const confirmation = root.querySelector('[role=dialog]');
    expect(confirmation).not.toBeNull();
    expect(confirmation!.textContent).toMatch(/discard|unsaved/i);
    expect(generate).not.toHaveBeenCalled();
    button(/^Back$/i, confirmation!).click();
    await settle();
    expect(store.project).toBe(source);
    expect(serializeProject(source)).toBe(legendBytes);
    button(/^Generate$/i).click();
    await settle();
    button(/^Discard changes$/i).click();
    await settle();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(store.project).not.toBe(source);
    expect(current(store)).toBeUndefined();
  });
});
