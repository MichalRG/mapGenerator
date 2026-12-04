import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { Mock } from 'vitest';
import { App } from '../../app';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { COORDINATE_PLACEHOLDER, fitView } from '../../map/coordinates';
import { createMapProject, type MapProject } from '../../map/map-project';
import { MAX_PROJECT_FILE_BYTES, parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

// Deep-comparing two full 512 x 512 maps is slow on a loaded machine; keep the assertion, allow more time.
const FULL_MAP_COMPARE_TIMEOUT_MS = 30_000;

/**
 * Toolbar-only fixtures are mounted on a plain <div> host by TestBed, so nothing here asserts an
 * app-toolbar ancestor. Failure paths are forced with test doubles and spies, and file reads use
 * Blobs whose text() is replaced on the instance.
 */

const MENU_ORDER = [
  'New',
  'Open',
  'Save',
  'Export PNG',
  'Undo',
  'Redo',
  'Zoom out',
  'Zoom in',
  'Reset view',
];
const FILE_LABELS = ['New', 'Open', 'Save', 'Export PNG'];
const OVERSIZED_MESSAGE = 'Could not open file: the file is larger than 16 MiB.';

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
  create!.click();
  await settle(fixture);
  if (dirty) {
    const discard = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => /^(?:Discard|Replace)\b/i.test(b.textContent?.trim() ?? '') && !b.disabled);
    expect(discard, 'dirty New discard confirmation').toBeDefined();
    discard!.click();
    await settle(fixture);
  }
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface TestFile {
  file: Blob;
  text: Mock<() => Promise<string>>;
}

/** A Blob whose text() and size are forced on the instance, so no jsdom Blob behaviour is relied on. */
function makeFile(read: () => Promise<string>, size = 1000): TestFile {
  const file = new Blob(['placeholder']);
  const text = vi.fn<() => Promise<string>>(read);
  Object.defineProperty(file, 'text', { value: text, configurable: true });
  Object.defineProperty(file, 'size', { value: size, configurable: true });
  return { file, text };
}

function fileWithText(content: string): TestFile {
  return makeFile(() => Promise.resolve(content));
}

function deferredFile(size = 1000): TestFile & { pending: Deferred<string> } {
  const pending = deferred<string>();
  return { ...makeFile(() => pending.promise, size), pending };
}

function projectText(width = 1000, height = 600, name = 'Loaded map'): string {
  const project = createMapProject({ width, height });
  project.settings.name = name;
  project.terrain[0] = TerrainCode.Land;
  project.biome[0] = BiomeCode.Forest;
  return serializeProject(project);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface Snapshot {
  project: MapProject;
  terrain: Uint8Array;
  biome: Uint8Array;
  canUndo: boolean;
  canRedo: boolean;
  view: { x: number; y: number; scale: number };
}

function takeSnapshot(store: EditorStore): Snapshot {
  return {
    project: store.project,
    terrain: new Uint8Array(store.project.terrain),
    biome: new Uint8Array(store.project.biome),
    canUndo: store.canUndo(),
    canRedo: store.canRedo(),
    view: { ...store.view() },
  };
}

function expectUnchanged(store: EditorStore, before: Snapshot): void {
  expect(store.project).toBe(before.project);
  expect(bytesEqual(store.project.terrain, before.terrain)).toBe(true);
  expect(bytesEqual(store.project.biome, before.biome)).toBe(true);
  expect(store.canUndo()).toBe(before.canUndo);
  expect(store.canRedo()).toBe(before.canRedo);
  expect(store.view()).toEqual(before.view);
}

/** Paints one stroke and moves the view so that every kind of change would be visible. */
function prepare(store: EditorStore): void {
  store.setViewportSize(800, 600);
  store.resetView();
  store.selectTool('land');
  store.beginStroke({ x: 100, y: 100 });
  store.endStroke();
  store.zoomIn();
  store.panBy(12, 7);
}

function captureBlobParts(): WeakMap<Blob, BlobPart[]> {
  const parts = new WeakMap<Blob, BlobPart[]>();
  const Original = globalThis.Blob;
  class Recording extends Original {
    constructor(blobParts?: BlobPart[], options?: BlobPropertyBag) {
      super(blobParts, options);
      parts.set(this, blobParts ?? []);
    }
  }
  vi.stubGlobal('Blob', Recording);
  return parts;
}

function partsToString(parts: BlobPart[]): string {
  const decoder = new TextDecoder();
  return parts
    .map((p) => (typeof p === 'string' ? p : decoder.decode(p as ArrayBuffer | ArrayBufferView)))
    .join('');
}

describe('Toolbar file actions (Toolbar mounted alone, doubles for downloads and PNG)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let root: HTMLElement;
  let downloadSpy: Mock<(blob: Blob, fileName: string) => void>;
  let encodeSpy: Mock<(project: MapProject) => Promise<Blob>>;
  let replaced: MapProject[];
  const pngBlob = new Blob(['png'], { type: 'image/png' });

  beforeEach(async () => {
    downloadSpy = vi.fn<(blob: Blob, fileName: string) => void>();
    encodeSpy = vi.fn<(project: MapProject) => Promise<Blob>>(() => Promise.resolve(pngBlob));
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: { download: downloadSpy } },
        { provide: PngEncoder, useValue: { encode: encodeSpy } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    replaced = [];
    store.projectReplaced.subscribe((p) => replaced.push(p));
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const menuBar = (): HTMLElement => {
    const bars = root.querySelectorAll<HTMLElement>('nav.menu-bar');
    expect(bars.length, 'exactly one nav.menu-bar').toBe(1);
    return bars[0];
  };
  const menuButtons = (): HTMLButtonElement[] =>
    Array.from(menuBar().querySelectorAll<HTMLButtonElement>('button'));
  const button = (label: string): HTMLButtonElement => {
    const found = menuButtons().filter((b) => text(b) === label);
    expect(found.length, `exactly one ${label} button`).toBe(1);
    return found[0];
  };
  const fileInputs = (): HTMLInputElement[] =>
    Array.from(root.querySelectorAll<HTMLInputElement>('input[type="file"]'));
  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[role="alert"]'));

  function oneAlert(): HTMLElement {
    const found = alerts();
    expect(found.length, 'exactly one role=alert element').toBe(1);
    const alert = found[0];
    expect(root.contains(alert)).toBe(true);
    expect(menuBar().contains(alert)).toBe(true);
    expect(alert.matches('button, a, input, select, textarea, [tabindex], [role="button"]')).toBe(false);
    expect(
      alert.querySelectorAll('button, a, input, select, textarea, [tabindex], [role="button"]').length,
    ).toBe(0);
    return alert;
  }

  /** Opens a file that must be rejected and checks that nothing else changed. Returns the alert text. */
  async function openRejected(file: Blob): Promise<string> {
    prepare(store);
    const before = takeSnapshot(store);
    await expect(toolbar.openFile(file)).resolves.toBeUndefined();
    await settle(fixture);
    const message = text(oneAlert());
    expect(message.startsWith('Could not open file: ')).toBe(true);
    expectUnchanged(store, before);
    expect(replaced).toEqual([]);
    return message;
  }

  describe('menu bar', () => {
    it('keeps New, Open, Save, Export PNG, Undo, Redo, Zoom out, Zoom in, Reset view in this order', () => {
      expect(menuButtons().map(text).filter((label) => MENU_ORDER.includes(label))).toEqual(MENU_ORDER);
    });

    it('puts New, Open, Save and Export PNG inside .menu-actions before Undo', () => {
      const actions = menuBar().querySelector<HTMLElement>('.menu-actions');
      expect(actions).not.toBeNull();
      const inActions = Array.from(actions!.querySelectorAll<HTMLButtonElement>('button')).map(text);
      expect(inActions.slice(0, 4)).toEqual(FILE_LABELS);
      const undo = button('Undo');
      for (const label of FILE_LABELS) {
        const b = button(label);
        expect(actions!.contains(b), label).toBe(true);
        expect(b.compareDocumentPosition(undo) & Node.DOCUMENT_POSITION_FOLLOWING, label).toBeTruthy();
      }
    });

    it('renders the file buttons as type=button without aria-pressed, each once', () => {
      for (const label of FILE_LABELS) {
        const b = button(label);
        expect(b.getAttribute('type')).toBe('button');
        expect(b.hasAttribute('aria-pressed')).toBe(false);
      }
    });

    it('keeps the zoom percentage test id', () => {
      expect(menuBar().querySelectorAll('[data-testid="zoom"]').length).toBe(1);
    });

    it('renders exactly one hidden file input that accepts .json and application/json', () => {
      const inputs = fileInputs();
      expect(inputs.length).toBe(1);
      expect(inputs[0].hidden).toBe(true);
      expect(inputs[0].getAttribute('accept')).toBe('.json,application/json');
    });

    it('renders no role=alert element when there is no message', () => {
      expect(alerts()).toEqual([]);
    });

    it('keeps the Tools strip and the Properties panel free of file controls', () => {
      const properties = root.querySelector('aside.properties');
      // The Coast colour Reset buttons are the only Properties buttons.
      expect(Array.from(properties?.querySelectorAll('button') ?? []).filter((b) => !b.matches('fieldset.coast button.coast-color-reset')).length).toBe(0);
      expect(properties?.querySelectorAll('input[type="file"]').length).toBe(0);
      const tools = root.querySelector('aside.tools');
      expect(tools?.querySelectorAll('input[type="file"]').length).toBe(0);
      for (const b of Array.from(tools?.querySelectorAll('button') ?? [])) {
        expect(FILE_LABELS).not.toContain(text(b));
      }
    });
  });

  describe('Open button and the hidden file input', () => {
    it('clicks the hidden file input when Open is pressed', () => {
      const input = fileInputs()[0];
      const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      button('Open').click();
      expect(click).toHaveBeenCalledTimes(1);
    });

    it('does not click the hidden file input for New, Save or Export PNG', () => {
      const input = fileInputs()[0];
      const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      button('New').click();
      button('Save').click();
      button('Export PNG').click();
      expect(click).not.toHaveBeenCalled();
    });

    it('passes the first chosen file to openFile and resets the input value', () => {
      const input = fileInputs()[0];
      const first = fileWithText(projectText()).file;
      const second = fileWithText(projectText()).file;
      Object.defineProperty(input, 'files', { value: [first, second], configurable: true });
      const assigned: string[] = [];
      Object.defineProperty(input, 'value', {
        configurable: true,
        get: () => 'C:\\fakepath\\map.json',
        set: (v: string) => {
          assigned.push(v);
        },
      });
      const open = vi.spyOn(toolbar, 'openFile').mockResolvedValue(undefined);
      input.dispatchEvent(new Event('change', { bubbles: true }));
      expect(open).toHaveBeenCalledTimes(1);
      expect(open.mock.calls[0][0]).toBe(first);
      expect(assigned).toContain('');
    });

    it('does nothing when the change event has no file', () => {
      const input = fileInputs()[0];
      Object.defineProperty(input, 'files', { value: [], configurable: true });
      const open = vi.spyOn(toolbar, 'openFile').mockResolvedValue(undefined);
      input.dispatchEvent(new Event('change', { bubbles: true }));
      expect(open).not.toHaveBeenCalled();
      expect(alerts()).toEqual([]);
    });

    it('does nothing when the change event has a null file list', () => {
      const input = fileInputs()[0];
      Object.defineProperty(input, 'files', { value: null, configurable: true });
      const open = vi.spyOn(toolbar, 'openFile').mockResolvedValue(undefined);
      expect(() => input.dispatchEvent(new Event('change', { bubbles: true }))).not.toThrow();
      expect(open).not.toHaveBeenCalled();
    });
  });

  describe('Open: a valid file', () => {
    it('loads the project, fits the view and starts a fresh undo history', async () => {
      prepare(store);
      expect(store.canUndo()).toBe(true);
      await toolbar.openFile(fileWithText(projectText(1000, 600, 'Loaded map')).file);
      await settle(fixture);
      expect(store.project.width).toBe(1000);
      expect(store.project.height).toBe(600);
      expect(store.project.settings.name).toBe('Loaded map');
      expect(store.project.terrain[0]).toBe(TerrainCode.Land);
      expect(store.project.biome[0]).toBe(BiomeCode.Forest);
      expect(store.view()).toEqual(fitView(1000, 600, 800, 600));
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(button('Undo').disabled).toBe(true);
      expect(button('Redo').disabled).toBe(true);
      expect(alerts()).toEqual([]);
      expect(replaced.length).toBe(1);
      expect(replaced[0]).toBe(store.project);
    });

    it('hands the parsed project to store.loadProject once', async () => {
      const load = vi.spyOn(store, 'loadProject');
      await toolbar.openFile(fileWithText(projectText(1000, 600, 'Loaded map')).file);
      expect(load).toHaveBeenCalledTimes(1);
      const given = load.mock.calls[0][0];
      const expected = createMapProject({ width: 1000, height: 600 });
      expected.settings.name = 'Loaded map';
      expected.terrain[0] = TerrainCode.Land;
      expected.biome[0] = BiomeCode.Forest;
      expect(given).toEqual(expected);
    });

    it('removes an earlier error message', async () => {
      await toolbar.openFile(fileWithText('not json').file);
      await settle(fixture);
      expect(alerts().length).toBe(1);
      await toolbar.openFile(fileWithText(projectText()).file);
      await settle(fixture);
      expect(alerts()).toEqual([]);
    });

    it('can open the same file again after it was loaded', async () => {
      const content = projectText(1000, 600, 'Again');
      await toolbar.openFile(fileWithText(content).file);
      store.newProject();
      await toolbar.openFile(fileWithText(content).file);
      expect(store.project.settings.name).toBe('Again');
      expect(replaced.length).toBe(3);
    });
  });

  describe('Open: a file that must be rejected', () => {
    it('shows one alert and changes nothing for text that is not JSON', async () => {
      const message = await openRejected(fileWithText('this is not json').file);
      expect(message.length).toBeGreaterThan('Could not open file: '.length);
    });

    it('shows one alert and changes nothing for JSON of the wrong format', async () => {
      await openRejected(fileWithText('{"format":"other/format","version":1}').file);
    });

    it('shows one alert and changes nothing for an unsupported version', async () => {
      const wrong = JSON.stringify({ ...JSON.parse(projectText()), version: 5 });
      await openRejected(fileWithText(wrong).file);
    });

    it('shows one alert and changes nothing for a raster of the wrong size', async () => {
      const wrong = JSON.stringify({ ...JSON.parse(projectText()), terrain: 'AAAA' });
      await openRejected(fileWithText(wrong).file);
    });

    it('shows one alert and changes nothing for a file with a non-empty symbols array', async () => {
      const wrong = JSON.stringify({ ...JSON.parse(projectText()), symbols: [{ id: 1 }] });
      await openRejected(fileWithText(wrong).file);
    });

    it('shows one alert and changes nothing for an unknown key', async () => {
      const wrong = JSON.stringify({ ...JSON.parse(projectText()), extra: true });
      await openRejected(fileWithText(wrong).file);
    });

    it('shows one alert and changes nothing for an empty file', async () => {
      await openRejected(fileWithText('').file);
    });

    it('shows the exact size message for an oversized file and never reads it', async () => {
      const oversized = makeFile(() => Promise.resolve(projectText()), MAX_PROJECT_FILE_BYTES + 1);
      const message = await openRejected(oversized.file);
      expect(message).toBe(OVERSIZED_MESSAGE);
      expect(oversized.text).not.toHaveBeenCalled();
    });

    it('shows one alert and changes nothing when the read rejects', async () => {
      const failing = makeFile(() => Promise.reject(new Error('disk gone')));
      await openRejected(failing.file);
      expect(failing.text).toHaveBeenCalledTimes(1);
    });

    it('keeps exactly one alert after several failures in a row', async () => {
      await toolbar.openFile(fileWithText('one').file);
      await toolbar.openFile(fileWithText('two').file);
      await toolbar.openFile(makeFile(() => Promise.resolve('x'), MAX_PROJECT_FILE_BYTES + 1).file);
      await settle(fixture);
      expect(text(oneAlert())).toBe(OVERSIZED_MESSAGE);
    });
  });

  describe('Open: stale reads', () => {
    it('applies only the latest call when the earlier read finishes last', async () => {
      const a = deferredFile();
      const b = deferredFile();
      const first = toolbar.openFile(a.file);
      const second = toolbar.openFile(b.file);
      b.pending.resolve(projectText(500, 300, 'B'));
      await second;
      expect(store.project.settings.name).toBe('B');
      a.pending.resolve(projectText(1000, 600, 'A'));
      await first;
      await settle(fixture);
      expect(store.project.settings.name).toBe('B');
      expect(store.project.width).toBe(500);
      expect(replaced.length).toBe(1);
      expect(alerts()).toEqual([]);
    });

    it('ignores the earlier read when it finishes first', async () => {
      const a = deferredFile();
      const b = deferredFile();
      const first = toolbar.openFile(a.file);
      const second = toolbar.openFile(b.file);
      a.pending.resolve(projectText(1000, 600, 'A'));
      await first;
      expect(store.project.width).toBe(2048);
      expect(replaced.length).toBe(0);
      b.pending.resolve(projectText(500, 300, 'B'));
      await second;
      await settle(fixture);
      expect(store.project.settings.name).toBe('B');
      expect(replaced.length).toBe(1);
    });

    it('lets a later call that fails the size check cancel an earlier pending read', async () => {
      const a = deferredFile();
      const first = toolbar.openFile(a.file);
      await toolbar.openFile(makeFile(() => Promise.resolve('x'), MAX_PROJECT_FILE_BYTES + 1).file);
      await settle(fixture);
      expect(text(oneAlert())).toBe(OVERSIZED_MESSAGE);
      a.pending.resolve(projectText(1000, 600, 'A'));
      await first;
      await settle(fixture);
      expect(store.project.width).toBe(2048);
      expect(replaced).toEqual([]);
      expect(text(oneAlert())).toBe(OVERSIZED_MESSAGE);
    });

    it('ignores a read that started before New', async () => {
      const load = vi.spyOn(store, 'loadProject');
      const a = deferredFile();
      const first = toolbar.openFile(a.file);
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      await settle(fixture);
      expect(replaced.length).toBe(1);
      a.pending.resolve(projectText(1000, 600, 'A'));
      await first;
      await settle(fixture);
      expect(load).not.toHaveBeenCalled();
      expect(store.project.width).toBe(2048);
      expect(store.project.settings.name).toBe('Untitled map');
      expect(replaced.length).toBe(1);
      expect(alerts()).toEqual([]);
    });

    it('does not show a message for a stale read that fails after New', async () => {
      const a = deferredFile();
      const first = toolbar.openFile(a.file);
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      a.pending.resolve('definitely not json');
      await first;
      await settle(fixture);
      expect(alerts()).toEqual([]);
    });

    it('does not show a message for a stale read that rejects after New', async () => {
      const a = deferredFile();
      const first = toolbar.openFile(a.file);
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      a.pending.reject(new Error('disk gone'));
      await expect(first).resolves.toBeUndefined();
      await settle(fixture);
      expect(alerts()).toEqual([]);
    });

    it('does not replace or clear the message of the latest call when a stale read fails later', async () => {
      const a = deferredFile();
      const first = toolbar.openFile(a.file);
      await toolbar.openFile(makeFile(() => Promise.resolve('x'), MAX_PROJECT_FILE_BYTES + 1).file);
      a.pending.resolve('definitely not json');
      await first;
      await settle(fixture);
      expect(text(oneAlert())).toBe(OVERSIZED_MESSAGE);
    });

    it('does not show a message for an earlier read that fails after a later one loaded', async () => {
      const a = deferredFile();
      const b = deferredFile();
      const first = toolbar.openFile(a.file);
      const second = toolbar.openFile(b.file);
      b.pending.resolve(projectText(500, 300, 'B'));
      await second;
      a.pending.resolve('definitely not json');
      await first;
      await settle(fixture);
      expect(alerts()).toEqual([]);
      expect(store.project.settings.name).toBe('B');
    });
  });

  describe('New', () => {
    it('replaces the map with a fresh all-Sea map, disables Undo and Redo and fits the view', async () => {
      prepare(store);
      const old = store.project;
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      await settle(fixture);
      expect(store.project).not.toBe(old);
      expect(store.project).toEqual(createMapProject());
      expect(store.project.width).toBe(2048);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(button('Undo').disabled).toBe(true);
      expect(button('Redo').disabled).toBe(true);
      expect(store.view()).toEqual(fitView(2048, 2048, 800, 600));
    }, FULL_MAP_COMPARE_TIMEOUT_MS);

    it('replaces a loaded project of another size with the 2048x2048 default', async () => {
      await toolbar.openFile(fileWithText(projectText(1000, 600)).file);
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      await settle(fixture);
      expect(store.project.width).toBe(2048);
      expect(store.project.height).toBe(2048);
    });

    it('Z1 clean New proceeds without a discard prompt', async () => {
      const confirm = vi.fn(() => false);
      vi.stubGlobal('confirm', confirm);
      button('New').click();
      await completeNew(fixture, false);
      await settle(fixture);
      expect(confirm).not.toHaveBeenCalled();
      expect(store.project).toEqual(createMapProject());
    }, FULL_MAP_COMPARE_TIMEOUT_MS);

    it('calls store.newProject once', async () => {
      const spy = vi.spyOn(store, 'newProject');
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      expect(spy).toHaveBeenCalledTimes(1);
      expect(replaced.length).toBe(1);
    });

    it('Z1 successful New removes an earlier error message', async () => {
      await toolbar.openFile(fileWithText('not json').file);
      await settle(fixture);
      expect(alerts().length).toBe(1);
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      await settle(fixture);
      expect(alerts()).toEqual([]);
    });
  });

  describe('Save', () => {
    it('downloads an application/json blob named untitled-map.json holding the serialized project', async () => {
      const parts = captureBlobParts();
      prepare(store);
      button('Save').click();
      await settle(fixture);
      expect(downloadSpy).toHaveBeenCalledTimes(1);
      const [blob, fileName] = downloadSpy.mock.calls[0];
      expect(fileName).toBe('untitled-map.json');
      expect(blob.type).toBe('application/json');
      expect(parts.has(blob)).toBe(true);
      const content = partsToString(parts.get(blob) ?? []);
      expect(content).toBe(serializeProject(store.project));
      expect(parseProjectFile(content).ok).toBe(true);
    });

    it('names the download after the loaded project', async () => {
      await toolbar.openFile(fileWithText(projectText(1000, 600, 'My World!')).file);
      button('Save').click();
      await settle(fixture);
      expect(downloadSpy.mock.calls[0][1]).toBe('my-world.json');
    });

    it('does not change the project, the history or the view', async () => {
      prepare(store);
      const before = takeSnapshot(store);
      button('Save').click();
      await settle(fixture);
      expectUnchanged(store, before);
      expect(replaced).toEqual([]);
    });

    it('shows no alert when the download succeeds', async () => {
      button('Save').click();
      await settle(fixture);
      expect(alerts()).toEqual([]);
    });

    it('shows a Could not save file alert when the download throws', async () => {
      downloadSpy.mockImplementation(() => {
        throw new Error('blocked by the browser');
      });
      prepare(store);
      const before = takeSnapshot(store);
      expect(() => button('Save').click()).not.toThrow();
      await settle(fixture);
      expect(text(oneAlert()).startsWith('Could not save file: ')).toBe(true);
      expectUnchanged(store, before);
    });
  });

  describe('Export PNG', () => {
    it('encodes the current project and downloads it as untitled-map.png', async () => {
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(encodeSpy).toHaveBeenCalledTimes(1);
      expect(encodeSpy.mock.calls[0][0]).toBe(store.project);
      expect(downloadSpy).toHaveBeenCalledTimes(1);
      expect(downloadSpy.mock.calls[0][0]).toBe(pngBlob);
      expect(downloadSpy.mock.calls[0][1]).toBe('untitled-map.png');
      expect(alerts()).toEqual([]);
    });

    it('names the download after the loaded project', async () => {
      await toolbar.openFile(fileWithText(projectText(1000, 600, 'My World!')).file);
      button('Export PNG').click();
      await flush();
      expect(downloadSpy.mock.calls[0][1]).toBe('my-world.png');
    });

    it('does not change the project, the history or the view', async () => {
      prepare(store);
      const before = takeSnapshot(store);
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expectUnchanged(store, before);
      expect(replaced).toEqual([]);
    });

    it('shows a Could not export PNG alert and starts no download when the encoder rejects', async () => {
      encodeSpy.mockRejectedValue(new Error('the map is too large to encode'));
      prepare(store);
      const before = takeSnapshot(store);
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(text(oneAlert()).startsWith('Could not export PNG: ')).toBe(true);
      expect(downloadSpy).not.toHaveBeenCalled();
      expectUnchanged(store, before);
    });

    it('shows a Could not export PNG alert when the download throws after a good encode', async () => {
      downloadSpy.mockImplementation(() => {
        throw new Error('blocked by the browser');
      });
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(encodeSpy).toHaveBeenCalledTimes(1);
      expect(text(oneAlert()).startsWith('Could not export PNG: ')).toBe(true);
    });

    it('can export again after a failed export', async () => {
      encodeSpy.mockRejectedValueOnce(new Error('first attempt fails'));
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(downloadSpy).not.toHaveBeenCalled();
      button('Export PNG').click();
      await flush();
      expect(downloadSpy).toHaveBeenCalledTimes(1);
    });
  });
});

describe('Toolbar file actions inside the App (2D context forced to null)', () => {
  let fixture: ComponentFixture<App>;
  let root: HTMLElement;
  let store: EditorStore;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const all = <T extends Element = HTMLElement>(selector: string): T[] =>
    Array.from(root.querySelectorAll<T>(selector));
  const buttonsByText = (label: string): HTMLButtonElement[] =>
    all<HTMLButtonElement>('button').filter((b) => text(b) === label);

  it('renders New, Open, Save and Export PNG exactly once each', () => {
    for (const label of FILE_LABELS) {
      expect(buttonsByText(label).length, label).toBe(1);
    }
  });

  it('keeps the menu order inside the toolbar menu bar', () => {
    const bar = root.querySelector('app-toolbar nav.menu-bar');
    expect(bar).not.toBeNull();
    const labels = Array.from(bar!.querySelectorAll('button')).map(text);
    expect(labels.filter((label) => MENU_ORDER.includes(label))).toEqual(MENU_ORDER);
  });

  it('contains exactly one input[type=file] and it is hidden', () => {
    const inputs = all<HTMLInputElement>('input[type="file"]');
    expect(inputs.length).toBe(1);
    expect(inputs[0].hidden).toBe(true);
  });

  it('adds no Menu, Import, Theme, Assets or Help control and no checkbox', () => {
    const labels = all('button, a, [role="button"], [role="menuitem"], [role="tab"]').map(text);
    for (const forbidden of ['Menu', 'Import', 'Theme', 'Assets', 'Help']) {
      expect(labels, forbidden).not.toContain(forbidden);
    }
    // Only the named map-setting checkboxes of the menu bar are allowed.
    for (const box of all<HTMLInputElement>('input[type="checkbox"]')) {
      if (box.closest('[aria-label="Properties"]') &&
          (box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent?.trim()) === 'Randomise texture') continue;
      // The Soft coast checkbox sits in the Coast fieldset of the Properties panel.
      if (box.matches('[aria-label="Properties"] fieldset.coast #map-soft-coast')) continue;
      expect(['map-frame', 'map-compass', 'map-legend', 'map-scale-bar'], `unexpected checkbox #${box.id}`).toContain(box.id);
      expect(box.closest('nav.menu-bar'), `#${box.id} must sit in the menu bar`).not.toBeNull();
    }
    expect(all('[role="menu"], [role="menuitem"]')).toEqual([]);
  });

  it('keeps the Properties panel free of buttons', () => {
    expect(all('aside.properties button').filter((b) => !b.matches('fieldset.coast button.coast-color-reset'))).toEqual([]);
  });

  it('shows a Could not export PNG alert in the menu bar and starts no download when the 2D context is null', async () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    buttonsByText('Export PNG')[0].click();
    await flush();
    await settle(fixture);
    const found = all('[role="alert"]');
    expect(found.length).toBe(1);
    expect(root.querySelector('app-toolbar nav.menu-bar [role="alert"]')).toBe(found[0]);
    expect(text(found[0]).startsWith('Could not export PNG: ')).toBe(true);
    expect(createUrl).not.toHaveBeenCalled();
  });

  it('does not handle Ctrl+S or Cmd+S', () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL');
    for (const init of [{ ctrlKey: true }, { metaKey: true }]) {
      const event = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', bubbles: true, cancelable: true, ...init });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(createUrl).not.toHaveBeenCalled();
  });

  it('replaces a painted map with a fresh one when New is pressed', async () => {
    store.selectTool('land');
    store.beginStroke({ x: 300, y: 300 });
    store.endStroke();
    await settle(fixture);
    expect(buttonsByText('Undo')[0].disabled).toBe(false);
    buttonsByText('New')[0].click();
    await completeNew(fixture, store.documentDirty());
    await settle(fixture);
    expect(store.project).toEqual(createMapProject());
    expect(buttonsByText('Undo')[0].disabled).toBe(true);
    expect(root.querySelector('[data-testid="coordinates"]')?.textContent?.trim()).toBe(COORDINATE_PLACEHOLDER);
  }, FULL_MAP_COMPARE_TIMEOUT_MS);

  it('loads a chosen file into the editor and shows its size in the coordinates range', async () => {
    const input = all<HTMLInputElement>('input[type="file"]')[0];
    const file = fileWithText(projectText(1000, 600, 'From disk')).file;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    await settle(fixture);
    expect(store.project.width).toBe(1000);
    expect(store.project.height).toBe(600);
    expect(store.project.settings.name).toBe('From disk');
    expect(store.canUndo()).toBe(false);
    expect(all('[role="alert"]')).toEqual([]);
    store.setPointer({ x: 999, y: 599 });
    await settle(fixture);
    expect(root.querySelector('[data-testid="coordinates"]')?.textContent?.trim()).toBe('x: 999, y: 599');
    store.setPointer({ x: 1000, y: 0 });
    await settle(fixture);
    expect(root.querySelector('[data-testid="coordinates"]')?.textContent?.trim()).toBe(COORDINATE_PLACEHOLDER);
  });

  it('shows an alert for a bad chosen file and keeps the map', async () => {
    const before = store.project;
    const input = all<HTMLInputElement>('input[type="file"]')[0];
    Object.defineProperty(input, 'files', { value: [fileWithText('nonsense').file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    await settle(fixture);
    const found = all('[role="alert"]');
    expect(found.length).toBe(1);
    expect(text(found[0]).startsWith('Could not open file: ')).toBe(true);
    expect(store.project).toBe(before);
  });
});
