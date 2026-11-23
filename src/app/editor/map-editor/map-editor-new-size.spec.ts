import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { fitView } from '../../map/coordinates';
import {
  createMapProject, DEFAULT_MAP_HEIGHT, DEFAULT_MAP_WIDTH, MAX_MAP_DIMENSION,
} from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { type DesktopApi, type DesktopMenuCommand } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import type { GenerationClientRequest } from '../generation-client';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

describe('Z1 New map size acceptance', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let toolbar: Toolbar;
  let root: HTMLElement;
  let nativeMenu: Set<(command: DesktopMenuCommand) => void>;
  let api: ReturnType<typeof makeApi>;
  let requests: Array<{ request: GenerationClientRequest; resolve(value: unknown): void }>;

  function makeApi() {
    return {
      openProject: vi.fn<() => Promise<unknown>>(async () => ({ status: 'cancelled' })),
      writeProject: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ status: 'saved', file: 'source-file' })),
      writeExport: vi.fn(async () => ({ status: 'saved' })),
      releaseFile: vi.fn(),
      onMenuCommand: vi.fn((listener: (command: DesktopMenuCommand) => void) => {
        nativeMenu.add(listener);
        return () => { nativeMenu.delete(listener); };
      }),
      onCloseRequest: vi.fn(() => () => undefined),
      editText: vi.fn(), setDocumentState: vi.fn(), ready: vi.fn(),
      requestCloseDecision: vi.fn(async () => 'cancel'), completeClose: vi.fn(),
    };
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function until(predicate: () => boolean): Promise<void> {
    for (let i = 0; i < 80; i++) {
      await settle();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('Z1 expected editor state did not arrive');
  }

  function name(element: HTMLElement): string {
    const ids = element.getAttribute('aria-labelledby')?.split(/\s+/);
    if (ids) return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    return element.getAttribute('aria-label') ??
      (element instanceof HTMLInputElement || element instanceof HTMLSelectElement
        ? Array.from(element.labels ?? []).map((label) => label.textContent).join(' ').trim()
        : element.textContent?.trim() ?? '');
  }

  function button(scope: HTMLElement, label: RegExp): HTMLButtonElement {
    const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
      .filter((control) => label.test(name(control)) && !control.disabled);
    expect(found.length, `enabled action ${label}`).toBe(1);
    return found[0];
  }

  function launcher(): HTMLButtonElement {
    return button(root.querySelector<HTMLElement>('[aria-label="Menu bar"]')!, /^New$/);
  }

  function dialog(): HTMLElement {
    const found = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(found, 'New or Generate must display its size picker').not.toBeNull();
    expect(name(found!)).toMatch(/(?:New|Generate).*map/i);
    return found!;
  }

  function dimension(field: 'width' | 'height'): HTMLInputElement {
    const found = Array.from(dialog().querySelectorAll<HTMLInputElement>('input'))
      .filter((input) => new RegExp(`\\b${field}\\b`, 'i').test(name(input)));
    expect(found.length, `accessible ${field} input`).toBe(1);
    return found[0];
  }

  function edit(field: 'width' | 'height', value: string): void {
    const input = dimension(field);
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function submit(mode: 'New' | 'Generate' = 'New'): HTMLButtonElement {
    const control = button(dialog(), mode === 'New' ? /^(?:Create|New)(?: (?:new )?map)?$/i : /^Generate$/i);
    control.click();
    return control;
  }

  function confirmation(): HTMLButtonElement {
    return button(dialog(), /^(?:Discard|Replace)\b/i);
  }

  async function open(mode: 'New' | 'Generate' = 'New'): Promise<void> {
    if (mode === 'New') launcher().click();
    else store.openGenerateDialog();
    await settle();
    dialog();
  }

  async function cancel(mode: 'New' | 'Generate' = 'New'): Promise<void> {
    button(dialog(), mode === 'New' ? /^Cancel$/i : /^Close$/i).click();
    await settle();
  }

  async function saveSource(): Promise<void> {
    expect(await toolbar.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
    expect(store.documentDirty()).toBe(false);
    api.writeProject.mockClear();
    api.releaseFile.mockClear();
  }

  function snapshot() {
    return {
      project: store.project, text: serializeProject(store.project),
      undo: store.canUndo(), redo: store.canRedo(),
      dirty: store.documentDirty(), revision: store.documentRevision(), view: { ...store.view() },
    };
  }

  function unchanged(before: ReturnType<typeof snapshot>): void {
    expect(store.project).toBe(before.project);
    expect(serializeProject(store.project)).toBe(before.text);
    expect(store.canUndo()).toBe(before.undo);
    expect(store.canRedo()).toBe(before.redo);
    expect(store.documentDirty()).toBe(before.dirty);
    expect(store.documentRevision()).toBe(before.revision);
    expect(store.view()).toEqual(before.view);
  }

  beforeEach(async () => {
    nativeMenu = new Set();
    requests = [];
    api = makeApi();
    const OriginalBlob = Blob;
    class Z1ReadableBlob extends OriginalBlob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('Z1 Blob read failed'));
          reader.readAsArrayBuffer(this);
        });
      }
    }
    vi.stubGlobal('Blob', Z1ReadableBlob);
    vi.stubGlobal('mapGeneratorDesktop', api as unknown as DesktopApi);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle();
    store = fixture.componentInstance.store;
    toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    root = fixture.nativeElement as HTMLElement;
    store.loadProject(createMapProject({ width: 1001, height: 603 }));
    store.setViewportSize(800, 600);
    store.setGenerationClient({
      generate: (request) => new Promise((resolve) => { requests.push({ request, resolve }); }),
      dispose: vi.fn(),
    });
    await until(() => nativeMenu.size > 0);
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('Z1 toolbar and native New reopen at the default without replacing a custom map', async () => {
    const before = snapshot();
    for (const source of ['toolbar', 'native', 'toolbar'] as const) {
      if (source === 'toolbar') launcher().click();
      else for (const listener of nativeMenu) listener('new');
      await settle();
      dialog();
      expect(dimension('width').value).toBe(String(DEFAULT_MAP_WIDTH));
      expect(dimension('height').value).toBe(String(DEFAULT_MAP_HEIGHT));
      unchanged(before);
      edit('width', '123');
      edit('height', '456');
      await cancel();
      unchanged(before);
    }
  });

  it('Z1 browser New opens the same default size flow without a desktop API', async () => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.stubGlobal('mapGeneratorDesktop', undefined);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle();
    store = fixture.componentInstance.store;
    root = fixture.nativeElement as HTMLElement;
    store.loadProject(createMapProject({ width: 1001, height: 603 }));
    const source = snapshot();
    await open();
    expect(dimension('width').value).toBe(String(DEFAULT_MAP_WIDTH));
    expect(dimension('height').value).toBe(String(DEFAULT_MAP_HEIGHT));
    unchanged(source);
    await cancel();
    unchanged(source);
  });

  it('Z1 both size pickers offer all presets and independent custom dimensions without dispatch', async () => {
    const presets = [[1024, 1024], [2048, 2048], [4096, 4096], [4096, 2048]];
    for (const mode of ['New', 'Generate'] as const) {
      const before = snapshot();
      await open(mode);
      for (const [width, height] of presets) {
        const matcher = new RegExp(`${width}\\s*(?:x|\\u00d7)\\s*${height}`);
        const choices = Array.from(dialog().querySelectorAll<HTMLElement>('button, option, input[type="radio"]'))
          .filter((choice) => matcher.test(name(choice)));
        expect(choices.length, `available ${width} x ${height} preset`).toBe(1);
        const choice = choices[0];
        if (choice instanceof HTMLOptionElement) {
          const select = choice.parentElement as HTMLSelectElement;
          select.value = choice.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        } else {
          choice.click();
        }
        await settle();
        expect(dimension('width').value).toBe(String(width));
        expect(dimension('height').value).toBe(String(height));
        expect(requests).toHaveLength(0);
        unchanged(before);
      }
      edit('width', '1001');
      await settle();
      expect(dimension('height').value).toBe('2048');
      edit('height', '603');
      await settle();
      expect(dimension('width').value).toBe('1001');
      await cancel(mode);
    }
  });

  it('Z1 both submissions reject live invalid size text before discard or dispatch', async () => {
    store.setMapTitle('Unsaved source');
    const create = vi.spyOn(store, 'newProject');
    const invalid = ['', '  ', 'words', 'NaN', 'Infinity', '-Infinity', '1e999', '1.5', '-1', '0',
      String(MAX_MAP_DIMENSION + 1)];
    for (const mode of ['New', 'Generate'] as const) {
      await open(mode);
      const before = snapshot();
      for (const field of ['width', 'height'] as const) {
        for (const value of invalid) {
          edit('width', '1001');
          edit('height', '603');
          edit(field, value);
          expect(document.activeElement).toBe(dimension(field));
          submit(mode);
          await settle();
          const input = dimension(field);
          expect(input.value, `${mode} retains invalid ${field}`).toBe(value);
          expect(input.getAttribute('aria-invalid')).toBe('true');
          const errorIds = input.getAttribute('aria-describedby')?.split(/\s+/) ?? [];
          expect(errorIds.map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim())
            .not.toBe('');
          expect(Array.from(dialog().querySelectorAll('button')).some((b) => /^(?:Discard|Replace)\b/i.test(name(b))))
            .toBe(false);
          expect(create).not.toHaveBeenCalled();
          expect(requests).toHaveLength(0);
          unchanged(before);
        }
      }
      await cancel(mode);
    }
  });

  it('Z1 both submissions accept exact minimum and maximum dimensions without normalization', async () => {
    for (const mode of ['New', 'Generate'] as const) {
      for (const size of [{ width: 1, height: MAX_MAP_DIMENSION }, { width: MAX_MAP_DIMENSION, height: 1 }]) {
        store.loadProject(createMapProject({ width: 64, height: 48 }));
        await open(mode);
        edit('width', String(size.width));
        edit('height', String(size.height));
        submit(mode);
        await settle();
        if (mode === 'Generate') {
          const call = requests.at(-1)!;
          expect(call.request).toMatchObject(size);
          const result = createMapProject(size);
          call.resolve({ columns: result.columns, rows: result.rows,
            terrain: result.terrain, biome: result.biome, symbols: [] });
          await until(() => !store.generating());
        }
        expect({ width: store.project.width, height: store.project.height }).toEqual(size);
        if (root.querySelector('[role="dialog"]')) await cancel(mode);
      }
    }
  });

  it('Z1 New traps focus blocks editor shortcuts and excludes other modals until dismissal', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 100, y: 100 });
    const before = snapshot();
    for (const dismissal of ['Escape', 'Cancel']) {
      await open();
      expect(store.modalDialogOpen()).toBe(true);
      store.openGenerateDialog();
      store.openExportDialog();
      store.openMapDetails();
      store.openDetailDialog();
      await settle();
      expect(name(dialog())).toMatch(/New.*map/i);
      expect(root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
      const focusables = Array.from(dialog().querySelectorAll<HTMLElement>('button,input,select,[tabindex]'))
        .filter((el) => !(el as HTMLButtonElement).disabled && el.tabIndex >= 0);
      expect(focusables.length).toBeGreaterThan(0);
      const first = focusables[0], last = focusables[focusables.length - 1];
      last.focus();
      last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(first);
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(last);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
      unchanged(before);
      if (dismissal === 'Escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else button(dialog(), /^Cancel$/i).click();
      await settle();
      expect(root.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(launcher());
      unchanged(before);
    }
  });

  it('Z1 cancelling New does not supersede pending Open or generation work', async () => {
    const source = store.project;
    let finishRead!: (text: string) => void;
    const file = new Blob(['pending']);
    Object.defineProperty(file, 'text', { value: () => new Promise<string>((resolve) => { finishRead = resolve; }) });
    const reading = toolbar.openFile(file);
    await open();
    await cancel();
    expect(store.project).toBe(source);
    const opened = createMapProject({ width: 301, height: 203 });
    opened.settings.name = 'Read after Cancel';
    finishRead(serializeProject(opened));
    await reading;
    expect(store.project.settings.name).toBe(opened.settings.name);
    const pending = store.generateMap({ seed: 4, decorate: false });
    await open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    const result = createMapProject({ width: opened.width, height: opened.height });
    result.terrain[0] = TerrainCode.Land;
    requests.at(-1)!.resolve({ columns: result.columns, rows: result.rows,
      terrain: result.terrain, biome: result.biome, symbols: [] });
    expect(await pending).toBe('applied');
    expect(store.project.terrain[0]).toBe(TerrainCode.Land);
  });

  it('Z1 New sees a focused place edit and declining discard preserves history and desktop target', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 100, y: 100 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 100 });
    await saveSource();
    await until(() => !!root.querySelector('#place-name'));
    const field = root.querySelector<HTMLInputElement>('#place-name')!;
    field.focus();
    field.value = 'Uncommitted village';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(store.project.symbols[0].name).not.toBe(field.value);
    launcher().focus();
    launcher().click();
    await settle();
    edit('width', '701');
    edit('height', '503');
    submit();
    await settle();
    confirmation();
    expect(store.project.symbols[0].name).toBe('Uncommitted village');
    expect(store.documentDirty()).toBe(true);
    const before = snapshot();
    const back = Array.from(dialog().querySelectorAll<HTMLButtonElement>('button'))
      .find((control) => /^Back$/i.test(name(control)));
    (back ?? button(dialog(), /^Cancel$/i)).click();
    await settle();
    unchanged(before);
    if (root.querySelector('[role="dialog"]')) await cancel();
    expect(api.releaseFile).not.toHaveBeenCalled();
    expect(await toolbar.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe('source-file');
  });

  it('Z1 authorized New installs an exact blank fitted document and releases the previous save target', async () => {
    store.setTheme('parchment');
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 100, y: 100 });
    store.placeSymbol({ x: 200, y: 100 });
    store.undo();
    await saveSource();
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const old = store.project;
    await open();
    edit('width', '1001');
    edit('height', '603');
    submit();
    await settle();
    expect(store.project).not.toBe(old);
    expect(store.project.settings).toEqual(createMapProject().settings);
    expect(store.project.width).toBe(1001);
    expect(store.project.height).toBe(603);
    expect(store.project.terrain.every((cell) => cell === TerrainCode.Sea)).toBe(true);
    expect(store.project.biome.every((cell) => cell === BiomeCode.None)).toBe(true);
    expect(store.project.symbols).toEqual([]);
    expect(store.project.paths).toEqual([]);
    expect(store.project.labels).toEqual([]);
    expect(store.project.regions).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.view()).toEqual(fitView(1001, 603, 800, 600));
    expect(await toolbar.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
  });

  it('Z1 failed authorized New reports an error preserves the source and supersedes pending Open', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 100, y: 100 });
    await saveSource();
    store.setMapTitle('Dirty source');
    const before = snapshot();
    let finishRead!: (text: string) => void;
    const file = new Blob(['pending']);
    Object.defineProperty(file, 'text', { value: () => new Promise<string>((resolve) => { finishRead = resolve; }) });
    const reading = toolbar.openFile(file);
    vi.spyOn(store, 'newProject').mockImplementation(() => { throw new Error('allocation failed'); });
    await open();
    edit('width', '1001');
    edit('height', '603');
    submit();
    await settle();
    confirmation().click();
    await settle();
    expect(toolbar.message()).toMatch(/Could not start a new map:.*allocation failed/i);
    unchanged(before);
    finishRead(serializeProject(createMapProject({ width: 321, height: 201 })));
    await reading;
    unchanged(before);
    expect(api.releaseFile).not.toHaveBeenCalled();
    expect(await toolbar.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe('source-file');
  });

  it('Z1 an obsolete New discard confirmation cannot authorize loss of newer edits', async () => {
    store.setMapTitle('Dirty source');
    await open();
    edit('width', '701');
    edit('height', '503');
    submit();
    await settle();
    const discard = confirmation();
    store.setMapDescription('Edited after the confirmation appeared');
    const before = snapshot();
    discard.click();
    await settle();
    unchanged(before);
  });
});
