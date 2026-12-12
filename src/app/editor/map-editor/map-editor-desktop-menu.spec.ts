import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  type DesktopApi, type DesktopDocumentState, type DesktopMenuCommand,
} from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';

interface Dk1MenuPending {
  promise: Promise<unknown>;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

function holdWrite(): Dk1MenuPending {
  let resolve!: (value: unknown) => void, reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe('DK1 native menus title and close coordination', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let state: DesktopDocumentState;
  let api: ReturnType<typeof makeApi>;
  let menuListeners: Set<(command: DesktopMenuCommand) => void>;
  let closeListeners: Set<(id: string) => void>;
  let destroyed: boolean;

  function makeApi() {
    return {
      openProject: vi.fn<() => Promise<unknown>>(async () => ({ status: 'cancelled' })),
      writeProject: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ status: 'saved', file: 'native-map' })),
      writeExport: vi.fn(async () => ({ status: 'saved' })),
      releaseFile: vi.fn(),
      onMenuCommand: vi.fn((listener: (command: DesktopMenuCommand) => void) => {
        menuListeners.add(listener);
        return () => { menuListeners.delete(listener); };
      }),
      onCloseRequest: vi.fn((listener: (id: string) => void) => {
        closeListeners.add(listener);
        return () => { closeListeners.delete(listener); };
      }),
      editText: vi.fn(),
      setDocumentState: vi.fn<(...args: unknown[]) => void>(),
      ready: vi.fn(),
      requestCloseDecision: vi.fn<(id: string, dirty: boolean) => Promise<'save' | 'discard' | 'cancel'>>(
        async (_id, dirty) => dirty ? 'cancel' : 'discard'),
      completeClose: vi.fn<(id: string, allow: boolean) => void>(),
    };
  }

  async function until(predicate: () => boolean): Promise<void> {
    const deadline = performance.now() + 3000;
    while (performance.now() < deadline) {
      fixture.detectChanges();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('DK1 expected native command result did not arrive');
  }

  async function flush(): Promise<void> {
    for (let i = 0; i < 30; i++) await Promise.resolve();
    fixture.detectChanges();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  function menu(command: DesktopMenuCommand): void {
    expect(menuListeners.size).toBeGreaterThan(0);
    for (const listener of menuListeners) listener(command);
  }

  function close(id: string): void {
    expect(closeListeners.size).toBeGreaterThan(0);
    for (const listener of closeListeners) listener(id);
  }

  function titleState(): { title: string; dirty: boolean } {
    const value = api.setDocumentState.mock.calls.at(-1)?.[0];
    if (!value || typeof value !== 'object') throw new Error('DK1 native title state was not published');
    return value as { title: string; dirty: boolean };
  }

  beforeEach(async () => {
    destroyed = false;
    menuListeners = new Set();
    closeListeners = new Set();
    const NativeBlob = Blob;
    class Dk1MenuBlob extends NativeBlob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('DK1 menu Blob read failed'));
          reader.readAsArrayBuffer(this);
        });
      }
      override async text(): Promise<string> {
        return new TextDecoder().decode(await this.arrayBuffer());
      }
    }
    vi.stubGlobal('Blob', Dk1MenuBlob);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    api = makeApi();
    vi.stubGlobal('mapGeneratorDesktop', api as unknown as DesktopApi);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    store = fixture.componentInstance.store;
    state = store as unknown as DesktopDocumentState;
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture.detectChanges();
    await flush();
  });

  afterEach(() => {
    if (!destroyed) fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('DK1 native File commands dispatch once and preserve the editor menu suffix', async () => {
    expect(api.ready).toHaveBeenCalledTimes(1);
    const before = state.documentRevision();
    menu('new');
    const root = fixture.nativeElement as HTMLElement;
    for (let i = 0; i < 80 && !root.querySelector('[role="dialog"]'); i++) await flush();
    expect(state.documentRevision()).toBe(before);
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog, 'native New opens the size picker').not.toBeNull();
    expect(root.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(b.textContent?.trim() ?? ''));
    expect(create).toBeDefined();
    create!.click();
    await until(() => state.documentRevision() > before);
    const project = createMapProject({ width: 128, height: 128 });
    project.settings.name = 'Native North';
    api.openProject.mockResolvedValueOnce({ status: 'opened', file: 'picked-map',
      bytes: new TextEncoder().encode(serializeProject(project)).buffer });
    menu('open');
    await until(() => store.project.settings.name === 'Native North');
    expect(api.openProject).toHaveBeenCalledTimes(1);
    menu('save');
    await until(() => api.writeProject.mock.calls.length === 1);
    await flush();
    expect(api.writeProject.mock.calls[0][2]).toBe('picked-map');
    menu('save-as');
    await until(() => api.writeProject.mock.calls.length === 2);
    expect(api.writeProject.mock.calls[1][2]).toBeUndefined();
    await flush();
    menu('export');
    await until(() => store.exportDialogOpen());
    const bar = root.querySelector('[aria-label="Menu bar"]');
    expect(bar).not.toBeNull();
    const names = Array.from(bar!.querySelectorAll('button')).map((button) => button.textContent?.trim());
    expect(names.slice(-6)).toEqual(['Undo', 'Redo', 'Move compass', 'Zoom out', 'Zoom in', 'Reset view']);
    fixture.destroy();
    destroyed = true;
    expect(menuListeners.size).toBe(0);
    expect(closeListeners.size).toBe(0);
  });

  it('DK1 native Undo Redo owns Cmd chords once and preserves text editing and modal guards', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 32, y: 32 });
    store.placeSymbol({ x: 96, y: 96 });
    const key = (shiftKey: boolean): void => {
      document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'z', metaKey: true, shiftKey, bubbles: true, cancelable: true,
      }));
    };
    key(false);
    expect(store.project.symbols).toHaveLength(2);
    menu('undo');
    await until(() => store.project.symbols.length === 1);
    key(true);
    expect(store.project.symbols).toHaveLength(1);
    menu('redo');
    await until(() => store.project.symbols.length === 2);
    store.openMapDetails();
    await until(() => !!fixture.nativeElement.querySelector('#map-title'));
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#map-title')!;
    input.focus();
    const before = serializeProject(store.project);
    menu('undo');
    menu('redo');
    await flush();
    expect(api.editText.mock.calls).toEqual([['undo'], ['redo']]);
    expect(serializeProject(store.project)).toBe(before);
    input.blur();
    menu('undo');
    await flush();
    expect(serializeProject(store.project)).toBe(before);
    store.closeMapDetails();
    await flush();
    menu('undo');
    await until(() => store.project.symbols.length === 1);
  });

  it('DK1 Save flushes focused fields and titles follow the active name and dirty checkpoint', async () => {
    expect(titleState().dirty).toBe(false);
    store.openMapDetails();
    await until(() => !!fixture.nativeElement.querySelector('#map-title'));
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#map-title')!;
    input.focus();
    input.value = 'Pending North';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(store.mapTitle()).not.toBe('Pending North');
    menu('save');
    await until(() => api.writeProject.mock.calls.length === 1);
    const bytes = api.writeProject.mock.calls[0][0] as ArrayBuffer;
    expect(JSON.parse(new TextDecoder().decode(bytes)).settings.name).toBe('Pending North');
    await until(() => !state.documentDirty());
    await flush();
    expect(titleState()).toEqual({ title: 'Pending North', dirty: false });
    store.closeMapDetails();
    store.selectTool('land');
    store.beginStroke({ x: 32, y: 32 });
    await flush();
    expect(titleState()).toEqual({ title: 'Pending North', dirty: true });
    menu('save');
    await until(() => api.writeProject.mock.calls.length === 2);
    await until(() => !state.documentDirty());
    store.endStroke();
    expect(state.documentDirty()).toBe(false);
    store.selectTool('draw-path');
    store.addPathPoint({ x: 16, y: 16 });
    store.addPathPoint({ x: 100, y: 100 });
    const draft = store.draftPath();
    expect(draft).not.toBeNull();
    menu('save');
    await until(() => api.writeProject.mock.calls.length === 3);
    expect(store.project.paths).toHaveLength(0);
    expect(store.draftPath()).toEqual(draft);
    await flush();
    store.cancelPath();
    store.selectTool('draw-region');
    store.addRegionPoint({ x: 16, y: 16 });
    store.addRegionPoint({ x: 100, y: 16 });
    store.addRegionPoint({ x: 50, y: 100 });
    store.finishRegion();
    state.markDocumentSaved(state.documentRevision());
    store.selectTool('select-region');
    store.selectRegionAt({ x: 50, y: 50 });
    store.selectRegionAt({ x: 16, y: 16 });
    store.dragRegionPoint({ x: 24, y: 24 });
    expect(store.regionDragPreview()).not.toBeNull();
    menu('save');
    await until(() => api.writeProject.mock.calls.length === 4);
    const previewSave = JSON.parse(new TextDecoder().decode(api.writeProject.mock.calls[3][0] as ArrayBuffer));
    expect(previewSave.regions[0].points[0]).toEqual({ x: 16, y: 16 });
    expect(store.project.regions[0].points[0]).toEqual({ x: 16, y: 16 });
  });

  it('DK1 clean close is approved and dirty close honours Cancel and Dont Save without writing', async () => {
    close('clean');
    await until(() => api.completeClose.mock.calls.some(([id, allow]) => id === 'clean' && allow));
    expect(api.requestCloseDecision.mock.calls.every(([, dirty]) => !dirty)).toBe(true);
    store.setTheme('parchment');
    api.requestCloseDecision.mockResolvedValueOnce('cancel');
    close('cancel');
    await until(() => api.completeClose.mock.calls.some(([id]) => id === 'cancel'));
    expect(api.completeClose).toHaveBeenCalledWith('cancel', false);
    expect(state.documentDirty()).toBe(true);
    api.requestCloseDecision.mockResolvedValueOnce('discard');
    close('discard');
    await until(() => api.completeClose.mock.calls.some(([id, allow]) => id === 'discard' && allow));
    expect(api.requestCloseDecision).toHaveBeenLastCalledWith('discard', true);
    expect(api.writeProject).not.toHaveBeenCalled();
  });

  it('DK1 close Save waits for a current write and refuses cancelled failed or superseded checkpoints', async () => {
    for (const outcome of ['cancelled', 'failed', 'new-edit', 'saved'] as const) {
      store.setTheme(store.theme() === 'parchment' ? 'monochrome' : 'parchment');
      api.requestCloseDecision.mockResolvedValueOnce('save');
      const write = holdWrite(), count = api.writeProject.mock.calls.length;
      api.writeProject.mockReturnValueOnce(write.promise);
      close(outcome);
      await until(() => api.writeProject.mock.calls.length === count + 1);
      expect(api.completeClose.mock.calls.some(([id, allow]) => id === outcome && allow)).toBe(false);
      if (outcome === 'new-edit') store.setMapDescription('Edited during close Save');
      if (outcome === 'failed') write.reject(new Error('disk full'));
      else write.resolve(outcome === 'cancelled' ? { status: 'cancelled' } : { status: 'saved', file: 'native-map' });
      await until(() => api.completeClose.mock.calls.some(([id]) => id === outcome));
      expect(api.completeClose).toHaveBeenLastCalledWith(outcome, outcome === 'saved');
      expect(state.documentDirty()).toBe(outcome !== 'saved');
    }
  });

  it('DK1 close flushes a focused field and sees live edits without creating a draft item', async () => {
    store.openMapDetails();
    await until(() => !!fixture.nativeElement.querySelector('#map-title'));
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#map-title')!;
    input.focus();
    input.value = 'Uncommitted title';
    close('field');
    await until(() => api.requestCloseDecision.mock.calls.some(([id]) => id === 'field'));
    expect(store.mapTitle()).toBe('Uncommitted title');
    expect(api.requestCloseDecision).toHaveBeenLastCalledWith('field', true);
    await until(() => api.completeClose.mock.calls.some(([id]) => id === 'field'));
    store.closeMapDetails();
    store.selectTool('draw-region');
    store.addRegionPoint({ x: 16, y: 16 });
    store.addRegionPoint({ x: 100, y: 16 });
    store.addRegionPoint({ x: 50, y: 100 });
    const draft = store.draftRegion();
    expect(draft).not.toBeNull();
    state.markDocumentSaved(state.documentRevision());
    close('draft');
    await until(() => api.completeClose.mock.calls.some(([id]) => id === 'draft'));
    expect(store.project.regions).toHaveLength(0);
    expect(store.draftRegion()).toEqual(draft);
    store.cancelRegion();
    store.selectTool('land');
    store.beginStroke({ x: 32, y: 32 });
    close('stroke');
    await until(() => api.requestCloseDecision.mock.calls.some(([id]) => id === 'stroke'));
    expect(api.requestCloseDecision).toHaveBeenLastCalledWith('stroke', true);
  });
});
