import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

// Deep-comparing two full 512 x 512 maps is slow on a loaded machine; keep the assertion, allow more time.
const FULL_MAP_COMPARE_TIMEOUT_MS = 30_000;

/**
 * The failure is forced with a spy on store.newProject. A throwing projectReplaced subscriber would
 * not work: RxJS 7 reports subscriber errors asynchronously, so they never reach newMap().
 * The Toolbar is mounted alone, so no assertion relies on an app-toolbar ancestor.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

async function completeNew(fixture: ComponentFixture<unknown>, dirty: boolean): Promise<void> {
  await settle(fixture);
  const root = fixture.nativeElement as HTMLElement;
  const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
  expect(dialog, 'New size picker').not.toBeNull();
  const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
    .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(b.textContent?.trim() ?? '') && !b.disabled);
  expect(create).toBeDefined();
  expect(() => create!.click()).not.toThrow();
  await settle(fixture);
  if (dirty) {
    const discard = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => /^(?:Discard|Replace)\b/i.test(b.textContent?.trim() ?? '') && !b.disabled);
    expect(discard, 'dirty New discard confirmation').toBeDefined();
    expect(() => discard!.click()).not.toThrow();
    await settle(fixture);
  }
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('Toolbar New when starting a new map fails', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let root: HTMLElement;
  const pngBlob = new Blob(['png'], { type: 'image/png' });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: { download: vi.fn() } },
        { provide: PngEncoder, useValue: { encode: vi.fn(() => Promise.resolve(pngBlob)) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[role="alert"]'));
  const alertText = (): string => {
    const found = alerts();
    expect(found.length, 'exactly one role=alert element').toBe(1);
    return found[0].textContent?.trim() ?? '';
  };
  const newButton = (): HTMLButtonElement => {
    const found = Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar button')).filter(
      (b) => b.textContent?.trim() === 'New',
    );
    expect(found.length, 'exactly one New button').toBe(1);
    return found[0];
  };
  const failNew = (error: unknown = new Error('boom')) =>
    vi.spyOn(store, 'newProject').mockImplementation(() => {
      throw error;
    });

  it('shows a Could not start a new map alert when starting a new map throws', async () => {
    failNew();
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: boom.');
  });

  it('does not let a failing New escape the New button click handler', async () => {
    failNew();
    expect(() => newButton().click()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: boom.');
  });

  it('keeps the current project, its symbols and its history when New fails', async () => {
    store.selectTool('land');
    store.beginStroke({ x: 100, y: 100 });
    store.endStroke();
    store.project.symbols.push({ kind: 'castle', x: 10, y: 20, scale: 1 });
    const project: MapProject = store.project;
    const terrain = new Uint8Array(project.terrain);
    failNew();
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(store.project).toBe(project);
    expect(project.symbols.length).toBe(1);
    expect(Array.from(project.terrain)).toEqual(Array.from(terrain));
    expect(store.canUndo()).toBe(true);
  });

  it('does not add a full stop after a reason that already ends in punctuation', async () => {
    failNew(new Error('boom!'));
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: boom!');
  });

  it('describes a thrown value that is not an Error by its text', async () => {
    failNew('plain text');
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: plain text.');
  });

  it('says unknown error when the failure has no message', async () => {
    failNew(new Error('   '));
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: unknown error.');
  });

  it('shows one alert, not a second one, when New fails twice in a row', async () => {
    failNew();
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: boom.');
  });

  it('clears the New error message after a later successful New', async () => {
    const spy = failNew();
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alerts().length).toBe(1);

    spy.mockRestore();
    const before = store.project;
    toolbar.newMap();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alerts()).toEqual([]);
    expect(store.project).not.toBe(before);
    expect(store.project).toEqual(createMapProject());
  }, FULL_MAP_COMPARE_TIMEOUT_MS);

  it('replaces an earlier error message with the New failure message', async () => {
    const bad = new Blob(['placeholder']);
    Object.defineProperty(bad, 'text', { value: () => Promise.resolve('not json'), configurable: true });
    Object.defineProperty(bad, 'size', { value: 10, configurable: true });
    await toolbar.openFile(bad);
    await settle(fixture);
    expect(alertText().startsWith('Could not open file: ')).toBe(true);

    failNew();
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(alertText()).toBe('Could not start a new map: boom.');
  });

  it('drops a pending file read even though starting the new map failed', async () => {
    let finishRead!: (text: string) => void;
    const pending = new Promise<string>((resolve) => {
      finishRead = resolve;
    });
    const file = new Blob(['placeholder']);
    Object.defineProperty(file, 'text', { value: () => pending, configurable: true });
    Object.defineProperty(file, 'size', { value: 10, configurable: true });

    const loadProject = vi.spyOn(store, 'loadProject');
    const before = store.project;
    const reading = toolbar.openFile(file);
    failNew();
    expect(() => toolbar.newMap()).not.toThrow();
    await completeNew(fixture, store.documentDirty());

    finishRead(serializeProject(createMapProject({ width: 800, height: 400 })));
    await reading;
    await flush();
    await settle(fixture);

    expect(loadProject).not.toHaveBeenCalled();
    expect(store.project).toBe(before);
    expect(alertText()).toBe('Could not start a new map: boom.');
  });
});
