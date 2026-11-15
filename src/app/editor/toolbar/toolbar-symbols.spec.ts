import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { createMapProject, type MapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

/**
 * Toolbar-only fixture: FileDownload and PngEncoder are doubles, file reads use Blobs whose text()
 * and size are forced on the instance, and no assertion relies on an app-toolbar ancestor.
 * Symbols are pushed straight into store.project.symbols because S3a has no placing tool.
 */

type Symbols = MapProject['symbols'];

const WIDTH = 1000;
const HEIGHT = 600;

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

interface TestFile {
  file: Blob;
  text: Mock<() => Promise<string>>;
}

function fileWithText(content: string): TestFile {
  const file = new Blob(['placeholder']);
  const text = vi.fn<() => Promise<string>>(() => Promise.resolve(content));
  Object.defineProperty(file, 'text', { value: text, configurable: true });
  Object.defineProperty(file, 'size', { value: 1000, configurable: true });
  return { file, text };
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

/** Builds a project file by editing the plain JSON of a symbol-free project. */
function fileTextWithSymbols(symbols: unknown): string {
  const obj = JSON.parse(serializeProject(createMapProject({ width: WIDTH, height: HEIGHT }))) as Record<string, unknown>;
  obj['symbols'] = symbols;
  obj['settings'] = { name: 'Symbol map' };
  return JSON.stringify(obj);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

describe('Toolbar file actions with symbols (Toolbar mounted alone, doubles for downloads and PNG)', () => {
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
  const menuButton = (label: string): HTMLButtonElement => {
    const found = Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar button')).filter(
      (b) => text(b) === label,
    );
    expect(found.length, `exactly one ${label} button`).toBe(1);
    return found[0];
  };
  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[role="alert"]'));

  /** Paints one stroke and moves the view, so that any change made by a rejected Open would show. */
  function prepare(): void {
    store.setViewportSize(800, 600);
    store.resetView();
    store.selectTool('land');
    store.beginStroke({ x: 100, y: 100 });
    store.endStroke();
    store.zoomIn();
    store.panBy(12, 7);
  }

  describe('Open', () => {
    it('installs the symbols of a valid file through loadProject and clears the history', async () => {
      const symbols: Symbols = [
        { kind: 'castle', x: 100.5, y: 200, scale: 2 },
        { kind: 'ship', x: 0, y: HEIGHT, scale: 0.25 },
        { kind: 'bridge', x: WIDTH, y: 0, scale: 4 },
      ];
      prepare();
      expect(store.canUndo()).toBe(true);
      const previous = store.project;
      const loadProject = vi.spyOn(store, 'loadProject');

      await expect(toolbar.openFile(fileWithText(fileTextWithSymbols(symbols)).file)).resolves.toBeUndefined();
      await settle(fixture);

      expect(loadProject).toHaveBeenCalledTimes(1);
      expect(store.project).not.toBe(previous);
      expect(store.project.symbols).toEqual(symbols);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(alerts()).toEqual([]);
      expect(replaced.length).toBe(1);
      expect(replaced[0]).toBe(store.project);
    });

    it('keeps the symbols in file order', async () => {
      const symbols: Symbols = [
        { kind: 'tower', x: 10, y: 10, scale: 1 },
        { kind: 'camp', x: 10, y: 10, scale: 1 },
        { kind: 'tower', x: 10, y: 10, scale: 1 },
      ];
      await toolbar.openFile(fileWithText(fileTextWithSymbols(symbols)).file);
      await settle(fixture);
      expect(store.project.symbols.map((s) => (s as { kind: string }).kind)).toEqual(['tower', 'camp', 'tower']);
    });

    it('shows the unknown kind alert and changes nothing when symbols[0] has the kind dragon', async () => {
      store.project.symbols.push({ kind: 'castle', x: 50, y: 60, scale: 2 });
      prepare();
      const project = store.project;
      const symbolsSlot = project.symbols;
      const symbolsBefore = project.symbols.map((s) => ({ ...(s as object) }));
      const terrain = new Uint8Array(project.terrain);
      const biome = new Uint8Array(project.biome);
      const canUndo = store.canUndo();
      const canRedo = store.canRedo();
      const view = { ...store.view() };

      const bad = fileTextWithSymbols([{ kind: 'dragon', x: 1, y: 1, scale: 1 }]);
      await expect(toolbar.openFile(fileWithText(bad).file)).resolves.toBeUndefined();
      await settle(fixture);

      const found = alerts();
      expect(found.length, 'exactly one role=alert element').toBe(1);
      expect(text(found[0])).toBe('Could not open file: symbols[0].kind must be a known symbol kind.');
      expect(root.contains(found[0])).toBe(true);

      expect(store.project).toBe(project);
      expect(store.project.symbols).toBe(symbolsSlot);
      expect(store.project.symbols).toEqual(symbolsBefore);
      expect(bytesEqual(store.project.terrain, terrain)).toBe(true);
      expect(bytesEqual(store.project.biome, biome)).toBe(true);
      expect(store.canUndo()).toBe(canUndo);
      expect(store.canRedo()).toBe(canRedo);
      expect(store.view()).toEqual(view);
      expect(replaced).toEqual([]);
    });

    it('names the failing entry index in the alert', async () => {
      const bad = fileTextWithSymbols([
        { kind: 'castle', x: 1, y: 1, scale: 1 },
        { kind: 'castle', x: WIDTH + 1, y: 1, scale: 1 },
      ]);
      await toolbar.openFile(fileWithText(bad).file);
      await settle(fixture);
      const found = alerts();
      expect(found.length).toBe(1);
      expect(text(found[0])).toBe(`Could not open file: symbols[1].x must be a number from 0 to ${WIDTH}.`);
      expect(replaced).toEqual([]);
    });

    it('shows the unknown key alert for a symbol with an extra key', async () => {
      const bad = fileTextWithSymbols([{ kind: 'castle', x: 1, y: 1, scale: 1, id: 1 }]);
      await toolbar.openFile(fileWithText(bad).file);
      await settle(fixture);
      const found = alerts();
      expect(found.length).toBe(1);
      expect(text(found[0])).toBe('Could not open file: symbols[0] has an unknown key "id".');
    });
  });

  describe('Save', () => {
    it('downloads a file whose symbols parse back in the same order', async () => {
      const symbols: Symbols = [
        { kind: 'city', x: 300.25, y: 120, scale: 1.5 },
        { kind: 'village', x: 0, y: HEIGHT, scale: 0.25 },
        { kind: 'cave', x: WIDTH, y: 0, scale: 4 },
        { kind: 'city', x: 300.25, y: 120, scale: 1.5 },
      ];
      store.project.symbols.push(...symbols);
      const parts = captureBlobParts();

      menuButton('Save').click();
      await settle(fixture);

      expect(alerts()).toEqual([]);
      expect(downloadSpy).toHaveBeenCalledTimes(1);
      const [blob, fileName] = downloadSpy.mock.calls[0];
      expect(fileName).toBe('untitled-map.json');
      expect(parts.has(blob)).toBe(true);
      const result = parseProjectFile(partsToString(parts.get(blob) ?? []));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.project.symbols).toEqual(symbols);
    });

    it('does not write runtime-only properties of a symbol into the saved file', async () => {
      store.project.symbols.push({ kind: 'port', x: 5, y: 6, scale: 1, selected: true } as unknown as Symbols[number]);
      const parts = captureBlobParts();
      menuButton('Save').click();
      await settle(fixture);
      const content = partsToString(parts.get(downloadSpy.mock.calls[0][0]) ?? []);
      expect(content).not.toContain('selected');
      const result = parseProjectFile(content);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.project.symbols).toEqual([{ kind: 'port', x: 5, y: 6, scale: 1 }]);
    });
  });

  describe('Export PNG', () => {
    it('shows the symbols could not be drawn alert when the encoder rejects with that Error', async () => {
      encodeSpy.mockImplementation(() => Promise.reject(new Error('the symbols could not be drawn')));
      store.project.symbols.push({ kind: 'castle', x: 10, y: 10, scale: 1 });

      menuButton('Export PNG').click();
      await settle(fixture);

      const found = alerts();
      expect(found.length, 'exactly one role=alert element').toBe(1);
      expect(text(found[0])).toBe('Could not export PNG: the symbols could not be drawn.');
      expect(downloadSpy).not.toHaveBeenCalled();
    });

    it('hands the encoder the current project including its symbols', async () => {
      store.project.symbols.push({ kind: 'castle', x: 10, y: 10, scale: 1 });
      menuButton('Export PNG').click();
      await settle(fixture);
      expect(encodeSpy).toHaveBeenCalledTimes(1);
      expect(encodeSpy.mock.calls[0][0]).toBe(store.project);
      expect(encodeSpy.mock.calls[0][0].symbols.length).toBe(1);
    });
  });
});
