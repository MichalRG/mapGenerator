import { TestBed } from '@angular/core/testing';
import { MAX_ICONS, MAX_ICON_DATA_TOTAL, MAX_ICON_FILE_BYTES, type MapAsset } from '../map/assets';
import type { MapProject } from '../map/map-project';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore, type IconChoice } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { ICON_IMPORT_PREFIX, IconImporter, type IconFile } from './icon-import';

/**
 * A1 T11 (AC2 to AC5, AC8 to AC10): the import flow. Files are plain objects that fit IconFile;
 * read failures and decode failures are forced with doubles. jsdom decodes nothing, so a fake
 * IconDecoder decides every decode.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';

function binary(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}
const pngBytes = (tag = 0, total = 16): Uint8Array => {
  const bytes = new Uint8Array(total);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return bytes;
};
const pngUrl = (bytes: Uint8Array): string => 'data:image/png;base64,' + btoa(binary(bytes));
const svgUrl = (text: string): string => 'data:image/svg+xml;base64,' + btoa(binary(new TextEncoder().encode(text)));

interface MadeFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly arrayBuffer: IconFile['arrayBuffer'];
  readonly read: ReturnType<typeof vi.fn>;
}

function makeFile(name: string, type: string, bytes: Uint8Array, size = bytes.length): MadeFile {
  const read = vi.fn(() => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  return { name, type, size, arrayBuffer: read as unknown as IconFile['arrayBuffer'], read };
}
const png = (name: string, tag = 0): MadeFile => makeFile(name, 'image/png', pngBytes(tag));
const svg = (name: string, text = SVG_TEXT): MadeFile => makeFile(name, 'image/svg+xml', new TextEncoder().encode(text));

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));
const slotOf = (p: MapProject): MapAsset[] | undefined => (p as unknown as { assets?: MapAsset[] }).assets;

describe('IconImporter', () => {
  let importer: IconImporter;
  let store: EditorStore;
  let choice: IconChoice;
  let gate: Promise<void>;
  let openGate: () => void;
  const failing = new Set<string>();
  const decoder = {
    decode: vi.fn(async (url: string): Promise<SymbolIcon> => {
      await gate;
      if (failing.has(url)) throw new Error('cannot decode');
      return { image: { url } as unknown as CanvasImageSource, width: 8, height: 8 };
    }),
  };

  beforeEach(() => {
    failing.clear();
    decoder.decode.mockClear();
    gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    openGate();
    TestBed.configureTestingModule({ providers: [EditorStore, IconImporter, { provide: IconDecoder, useValue: decoder }] });
    store = TestBed.inject(EditorStore);
    choice = store as unknown as IconChoice;
    importer = TestBed.inject(IconImporter);
    store.selectTool('place-symbol');
  });

  /** Holds every decode until the returned function is called. */
  function holdDecodes(): () => void {
    gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    return () => openGate();
  }

  function expectNothingChanged(project: MapProject, before: { active: string | null; kind: string }): void {
    expect(store.project).toBe(project);
    expect(slotOf(project)).toBeUndefined();
    expect(choice.icons()).toEqual([]);
    expect(choice.activeIconId()).toBe(before.active);
    expect(store.activeSymbolKind()).toBe(before.kind);
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  }

  describe('accepted files', () => {
    it('adds a PNG as one icon whose data is a data URL of the exact bytes, named after the file', async () => {
      const bytes = pngBytes(7, 40);
      const report = await importer.importFiles([makeFile('Red Dragon.png', 'image/png', bytes)]);
      expect(report.message).toBeNull();
      expect(report.added).toEqual([{ id: 'icon-1', name: 'Red Dragon', data: pngUrl(bytes) }]);
      expect(slotOf(store.project)).toEqual(report.added);
      expect(choice.icons()).toEqual(report.added);
      expect(choice.activeIconId()).toBe('icon-1');
      expect(decoder.decode).toHaveBeenCalledWith(pngUrl(bytes));
    });

    it('adds an SVG as one icon whose data is an svg+xml data URL of the exact bytes', async () => {
      const report = await importer.importFiles([svg('tree.svg')]);
      expect(report.message).toBeNull();
      expect(report.added).toEqual([{ id: 'icon-1', name: 'tree', data: svgUrl(SVG_TEXT) }]);
    });

    it('adds several files in picker order after the icons that exist', async () => {
      await importer.importFiles([png('first.png', 1)]);
      const report = await importer.importFiles([svg('second.svg'), png('third.PNG', 3), png('fourth.png', 4)]);
      expect(report.message).toBeNull();
      expect(choice.icons().map((a: MapAsset) => [a.id, a.name])).toEqual([
        ['icon-1', 'first'],
        ['icon-2', 'second'],
        ['icon-3', 'third'],
        ['icon-4', 'fourth'],
      ]);
      expect(choice.activeIconId()).toBe('icon-2');
    });

    it('accepts an empty or generic MIME type through the extension', async () => {
      const report = await importer.importFiles([
        makeFile('a.png', '', pngBytes(1)),
        makeFile('b.svg', 'application/octet-stream', new TextEncoder().encode(SVG_TEXT)),
      ]);
      expect(report.message).toBeNull();
      expect(report.added.map((a: MapAsset) => a.name)).toEqual(['a', 'b']);
    });

    it('adds each file as a new icon, even when it is identical to an existing icon', async () => {
      await importer.importFiles([png('same.png', 1)]);
      await importer.importFiles([png('same.png', 1)]);
      expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-2']);
    });

    it('leaves the history alone and makes the first new icon the active choice', async () => {
      store.selectSymbolKind('castle');
      await importer.importFiles([png('a.png', 1), png('b.png', 2)]);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(choice.activeIconId()).toBe('icon-1');
    });

    it('imports nothing and reports nothing for an empty pick', async () => {
      const report = await importer.importFiles([]);
      expect(report).toEqual({ added: [], message: null });
      expect(slotOf(store.project)).toBeUndefined();
    });
  });

  describe('rejected files', () => {
    const before = (): { active: string | null; kind: string } => ({
      active: choice.activeIconId(),
      kind: store.activeSymbolKind(),
    });

    async function rejectOne(file: IconFile): Promise<string> {
      const project = store.project;
      const state = before();
      const report = await importer.importFiles([file]);
      expect(report.added).toEqual([]);
      expect(report.message).not.toBeNull();
      const message = report.message ?? '';
      expect(message.startsWith(ICON_IMPORT_PREFIX)).toBe(true);
      expect(ICON_IMPORT_PREFIX).toBe('Could not import icon ');
      expect(message).toContain(file.name);
      expectNothingChanged(project, state);
      return message;
    }

    it('rejects a type other than PNG or SVG', async () => {
      const message = await rejectOne(makeFile('a.gif', 'image/gif', new Uint8Array([71, 73, 70])));
      expect(message).toBe('Could not import icon "a.gif": only PNG and SVG files can be imported.');
      await rejectOne(makeFile('notes.txt', 'text/plain', new Uint8Array([1, 2, 3])));
      await rejectOne(makeFile('fake.png', 'text/plain', pngBytes()));
    });

    it('rejects a file over the per-file limit from its size, without reading it', async () => {
      const big = makeFile('big.png', 'image/png', pngBytes(), MAX_ICON_FILE_BYTES + 1);
      const message = await rejectOne(big);
      expect(message).toBe('Could not import icon "big.png": the file is larger than 256 KiB.');
      expect(big.read).not.toHaveBeenCalled();
    });

    it('accepts a file of exactly the per-file limit', async () => {
      const bytes = pngBytes(1, MAX_ICON_FILE_BYTES);
      const report = await importer.importFiles([makeFile('limit.png', 'image/png', bytes)]);
      expect(report.message).toBeNull();
      expect(report.added.length).toBe(1);
    });

    it('rejects a file that cannot be read', async () => {
      const file = png('broken.png');
      file.read.mockRejectedValue(new Error('disk gone'));
      await rejectOne(file);
    });

    it('rejects PNG content without the PNG signature', async () => {
      await rejectOne(makeFile('fake.png', 'image/png', new Uint8Array(32)));
    });

    it('rejects SVG text without an <svg root, and bytes that are not UTF-8', async () => {
      await rejectOne(svg('page.svg', '<html><body>hello</body></html>'));
      await rejectOne(makeFile('bin.svg', 'image/svg+xml', new Uint8Array([0xff, 0xfe, 0xfd])));
    });

    it('rejects an unsafe SVG', async () => {
      await rejectOne(svg('evil.svg', SVG_TEXT.replace('<rect', '<script>alert(1)</script><rect')));
      await rejectOne(svg('remote.svg', SVG_TEXT.replace('<rect', '<image href="http://example.com/x.png"/><rect')));
      await rejectOne(svg('handler.svg', SVG_TEXT.replace('<rect', '<rect onclick="x()"')));
    });

    it('rejects an image that the decoder cannot decode', async () => {
      const bytes = pngBytes(9);
      failing.add(pngUrl(bytes));
      await rejectOne(makeFile('corrupt.png', 'image/png', bytes));
    });

    it('rejects a file that would pass the icon count limit', async () => {
      const filler = Array.from({ length: MAX_ICONS }, (_, i) => ({ name: `F${i}`, data: pngUrl(pngBytes(i % 250)) }));
      choice.addIcons(store.project, filler);
      expect(choice.icons().length).toBe(MAX_ICONS);
      const report = await importer.importFiles([png('one-more.png', 200)]);
      expect(report.added).toEqual([]);
      expect(report.message).toContain('one-more.png');
      expect(report.message?.startsWith(ICON_IMPORT_PREFIX)).toBe(true);
      expect(choice.icons().length).toBe(MAX_ICONS);
    });

    it('rejects a file that would pass the total data limit', async () => {
      choice.addIcons(store.project, [{ name: 'Heavy', data: 'x'.repeat(MAX_ICON_DATA_TOTAL - 100) }]);
      const report = await importer.importFiles([makeFile('late.png', 'image/png', pngBytes(1, 120))]);
      expect(report.added).toEqual([]);
      expect(report.message).toContain('late.png');
      expect(report.message?.startsWith(ICON_IMPORT_PREFIX)).toBe(true);
      expect(choice.icons().length).toBe(1);
    });

    it('imports the other files of the pick and names the first rejection with the count of the others', async () => {
      const report = await importer.importFiles([
        makeFile('bad.gif', 'image/gif', new Uint8Array([1])),
        png('good.png', 1),
        makeFile('worse.txt', 'text/plain', new Uint8Array([2])),
        svg('fine.svg'),
      ]);
      expect(report.added.map((a: MapAsset) => a.name)).toEqual(['good', 'fine']);
      expect(choice.icons().map((a: MapAsset) => a.name)).toEqual(['good', 'fine']);
      const message = report.message ?? '';
      expect(message.startsWith(ICON_IMPORT_PREFIX)).toBe(true);
      expect(message).toContain('bad.gif');
      expect(message).not.toContain('worse.txt');
      expect(message).toMatch(/1 more file/);
    });

    it('imports files in order until the count limit and rejects the rest', async () => {
      const filler = Array.from({ length: MAX_ICONS - 2 }, (_, i) => ({ name: `F${i}`, data: pngUrl(pngBytes(i % 250)) }));
      choice.addIcons(store.project, filler);
      const report = await importer.importFiles([png('a.png', 201), png('b.png', 202), png('c.png', 203), png('d.png', 204)]);
      expect(report.added.map((a: MapAsset) => a.name)).toEqual(['a', 'b']);
      expect(choice.icons().length).toBe(MAX_ICONS);
      expect(report.message).toContain('c.png');
      expect(report.message).toMatch(/1 more file/);
    });
  });

  describe('concurrency', () => {
    it('discards an import that finishes after New', async () => {
      const release = holdDecodes();
      const pending = importer.importFiles([png('late.png', 1)]);
      await flush();
      store.newProject();
      release();
      const report = await pending;
      expect(report.added).toEqual([]);
      expect(report.message).toBeNull();
      expect(slotOf(store.project)).toBeUndefined();
      expect(choice.icons()).toEqual([]);
      expect(choice.activeIconId()).toBeNull();
    });

    it('discards an import that finishes after Open and leaves the opened icons alone', async () => {
      const release = holdDecodes();
      const pending = importer.importFiles([png('late.png', 1)]);
      await flush();
      const opened = store.project;
      store.loadProject({ ...opened, symbols: [], paths: [], labels: [], settings: { name: 'Opened' } });
      release();
      const report = await pending;
      expect(report).toEqual({ added: [], message: null });
      expect(choice.icons()).toEqual([]);
      expect(slotOf(store.project)).toBeUndefined();
    });

    it('applies two overlapping imports in the order they started, without duplicates', async () => {
      const release = holdDecodes();
      const first = importer.importFiles([png('a1.png', 1), png('a2.png', 2)]);
      const second = importer.importFiles([png('b1.png', 3), png('b2.png', 4)]);
      await flush();
      release();
      const [r1, r2] = await Promise.all([first, second]);
      expect(r1.message).toBeNull();
      expect(r2.message).toBeNull();
      expect(choice.icons().map((a: MapAsset) => [a.id, a.name])).toEqual([
        ['icon-1', 'a1'],
        ['icon-2', 'a2'],
        ['icon-3', 'b1'],
        ['icon-4', 'b2'],
      ]);
      expect(new Set(choice.icons().map((a: MapAsset) => a.id)).size).toBe(4);
    });
  });
});
