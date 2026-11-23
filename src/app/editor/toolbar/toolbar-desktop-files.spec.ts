import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DesktopBridge, type DesktopApi, type DesktopDocumentState, type DesktopFileRef } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { IconImages } from '../icon-images';
import { createMapProject } from '../../map/map-project';
import { serializeProject, projectFileName, MAX_PROJECT_FILE_BYTES } from '../../map/project-file';
import { TerrainCode } from '../../map/catalog';
import { type SymbolIcon } from '../../map/symbol-render';
import { Toolbar } from './toolbar';

interface Dk1Pending<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function pending<T>(): Dk1Pending<T> {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

interface Dk1ToolbarSaving {
  saveDesktop(saveAs?: boolean): Promise<'saved' | 'cancelled' | 'failed' | 'stale'>;
}

async function completeNew(fixture: ComponentFixture<unknown>, dirty: boolean): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
  expect(dialog, 'New size picker').not.toBeNull();
  const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
    .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(b.textContent?.trim() ?? '') && !b.disabled);
  expect(create).toBeDefined();
  create!.click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  if (dirty) {
    const discard = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => /^(?:Discard|Replace)\b/i.test(b.textContent?.trim() ?? '') && !b.disabled);
    expect(discard).toBeDefined();
    discard!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
}

describe('DK1 native toolbar project files', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let saving: Dk1ToolbarSaving;
  let store: EditorStore;
  let state: DesktopDocumentState;
  const first = 'picked-world' as DesktopFileRef;
  const second = 'saved-world' as DesktopFileRef;
  let api: ReturnType<typeof makeApi>;

  function makeApi() {
    return {
      openProject: vi.fn<() => Promise<unknown>>(async () => ({ status: 'cancelled' })),
      writeProject: vi.fn<(...args: unknown[]) => Promise<unknown>>(async (...args) =>
        ({ status: 'saved', file: args[2] ?? second })),
      writeExport: vi.fn(async () => ({ status: 'saved' })),
      releaseFile: vi.fn(),
      onMenuCommand: vi.fn(() => vi.fn()),
      onCloseRequest: vi.fn(() => vi.fn()),
      editText: vi.fn(), setDocumentState: vi.fn(), ready: vi.fn(),
      requestCloseDecision: vi.fn(async () => 'cancel'), completeClose: vi.fn(),
    };
  }

  function opened(title = 'Northreach', file = first) {
    const project = createMapProject({ width: 128, height: 128 });
    project.settings.name = title;
    return { status: 'opened', file, bytes: new TextEncoder().encode(serializeProject(project)).buffer };
  }

  async function until(predicate: () => boolean): Promise<void> {
    for (let i = 0; i < 80; i++) {
      fixture.detectChanges();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('DK1 native file operation did not reach its expected state');
  }

  async function flush(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    fixture.detectChanges();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  async function openWorld(): Promise<void> {
    api.openProject.mockResolvedValueOnce(opened());
    toolbar.openPicker();
    await until(() => store.project.settings.name === 'Northreach');
    expect(state.documentDirty()).toBe(false);
  }

  beforeEach(async () => {
    const NativeBlob = Blob;
    class Dk1ReadableBlob extends NativeBlob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('DK1 forced Blob read failed'));
          reader.readAsArrayBuffer(this);
        });
      }
      override async text(): Promise<string> {
        return new TextDecoder().decode(await this.arrayBuffer());
      }
    }
    vi.stubGlobal('Blob', Dk1ReadableBlob);
    api = makeApi();
    vi.stubGlobal('mapGeneratorDesktop', api as unknown as DesktopApi);
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    saving = toolbar as unknown as Dk1ToolbarSaving;
    store = TestBed.inject(EditorStore);
    state = store as unknown as DesktopDocumentState;
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture.detectChanges();
    expect(TestBed.inject(DesktopBridge).available).toBe(true);
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('DK1 native Open validates and installs only the latest chosen project and Save reuses its reference', async () => {
    const old = pending<unknown>();
    api.openProject.mockReturnValueOnce(old.promise);
    toolbar.openPicker();
    await until(() => api.openProject.mock.calls.length === 1);
    await openWorld();
    old.resolve(opened('Obsolete'));
    await flush();
    expect(store.project.settings.name).toBe('Northreach');
    const decoding = pending<SymbolIcon>();
    const load = vi.spyOn(TestBed.inject(IconImages), 'load').mockReturnValueOnce(decoding.promise);
    const withIcon = createMapProject({ width: 128, height: 128 });
    withIcon.settings.name = 'Obsolete decoded map';
    withIcon.assets = [{ id: 'icon-1', name: 'Owner icon',
      data: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>') }];
    api.openProject.mockResolvedValueOnce({ status: 'opened', file: second,
      bytes: new TextEncoder().encode(serializeProject(withIcon)).buffer });
    toolbar.openPicker();
    await until(() => load.mock.calls.length === 1);
    api.openProject.mockResolvedValueOnce(opened('Latest North'));
    toolbar.openPicker();
    await until(() => store.project.settings.name === 'Latest North');
    decoding.resolve({ image: document.createElement('canvas'), width: 1, height: 1 });
    await flush();
    expect(store.project.settings.name).toBe('Latest North');
    store.setTheme('parchment');
    expect(await saving.saveDesktop()).toBe('saved');
    expect(api.writeProject).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), 'latest-north.json', first);
    expect(state.documentDirty()).toBe(false);
  });

  it('DK1 cancelled unreadable invalid and undecodable native Opens preserve the dirty current world', async () => {
    await openWorld();
    store.setTheme('parchment');
    const world = store.project, revision = state.documentRevision();
    const invalid = { status: 'opened', file: second, bytes: new TextEncoder().encode('not json').buffer };
    const iconProject = createMapProject({ width: 128, height: 128 });
    iconProject.assets = [{ id: 'icon-1', name: 'Owner icon',
      data: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>') }];
    const decodeFailure = { status: 'opened', file: second,
      bytes: new TextEncoder().encode(serializeProject(iconProject)).buffer };
    vi.spyOn(TestBed.inject(IconImages), 'load').mockRejectedValue(new Error('forced decode failure'));
    const outcomes: (() => void)[] = [
      () => api.openProject.mockResolvedValueOnce({ status: 'cancelled' }),
      () => api.openProject.mockRejectedValueOnce(new Error('file could not be read')),
      () => api.openProject.mockResolvedValueOnce(invalid),
      () => api.openProject.mockResolvedValueOnce(decodeFailure),
      () => api.openProject.mockResolvedValueOnce({
        status: 'opened', file: second, bytes: new ArrayBuffer(MAX_PROJECT_FILE_BYTES + 1),
      }),
    ];
    for (const [index, arrange] of outcomes.entries()) {
      toolbar.message.set(null);
      arrange();
      toolbar.openPicker();
      await until(() => api.openProject.mock.calls.length === index + 2);
      if (index > 0) await until(() => !!toolbar.message());
      else await flush();
      expect(store.project).toBe(world);
      expect(state.documentRevision()).toBe(revision);
      expect(state.documentDirty()).toBe(true);
      if (index > 0) expect(toolbar.message()).toMatch(/Could not open file:/);
    }
    expect(await saving.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(first);
  });

  it('DK1 Save Save As Generate and New follow the active project file lifecycle', async () => {
    store.setMapTitle('The North & Isles');
    const name = projectFileName(store.project.settings.name, 'json');
    expect(await saving.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.slice(0, 2)).toEqual([expect.any(ArrayBuffer), name]);
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
    store.setTheme('parchment');
    await saving.saveDesktop();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(second);
    api.writeProject.mockResolvedValueOnce({ status: 'saved', file: first });
    await saving.saveDesktop(true);
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
    const project = store.project;
    store.setGenerationClient({
      generate: async () => {
        const terrain = project.terrain.slice();
        terrain[0] = TerrainCode.Water;
        return { columns: project.columns, rows: project.rows, terrain, biome: project.biome.slice(), symbols: [] };
      },
      dispose: vi.fn(),
    });
    expect(await store.generateMap({ seed: 1, style: 'islands', landAmount: 0.4, decorate: false })).toBe('applied');
    expect(store.project).toBe(project);
    expect(state.documentDirty()).toBe(true);
    await saving.saveDesktop();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(first);
    toolbar.newMap();
    await completeNew(fixture, state.documentDirty());
    expect(state.documentDirty()).toBe(false);
    await saving.saveDesktop();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
  });

  it('DK1 cancelled or failed Save As preserves the previous destination and dirty checkpoint', async () => {
    await openWorld();
    store.setTheme('parchment');
    api.writeProject.mockResolvedValueOnce({ status: 'cancelled' });
    expect(await saving.saveDesktop(true)).toBe('cancelled');
    expect(state.documentDirty()).toBe(true);
    api.writeProject.mockRejectedValueOnce(new Error('disk full'));
    expect(await saving.saveDesktop(true)).toBe('failed');
    expect(toolbar.message()).toMatch(/Could not save file:.*disk full/i);
    expect(state.documentDirty()).toBe(true);
    await saving.saveDesktop();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(first);
  });

  it('DK1 delayed writes cannot checkpoint newer edits or attach an old destination to New', async () => {
    await openWorld();
    store.setTheme('parchment');
    const oldRevision = state.documentRevision();
    const write = pending<unknown>();
    api.writeProject.mockReturnValueOnce(write.promise);
    const saved = saving.saveDesktop();
    await until(() => api.writeProject.mock.calls.length === 1);
    store.setCompassRose(true);
    write.resolve({ status: 'saved', file: first });
    await saved;
    expect(state.documentRevision()).toBeGreaterThan(oldRevision);
    expect(state.documentDirty()).toBe(true);
    const obsolete = pending<unknown>();
    api.writeProject.mockReturnValueOnce(obsolete.promise);
    const saveAs = saving.saveDesktop(true);
    await until(() => api.writeProject.mock.calls.length === 2);
    toolbar.newMap();
    await completeNew(fixture, state.documentDirty());
    const replacement = store.project;
    obsolete.resolve({ status: 'saved', file: second });
    expect(await saveAs).toBe('stale');
    expect(store.project).toBe(replacement);
    expect(state.documentDirty()).toBe(false);
    await saving.saveDesktop();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
  });
});
