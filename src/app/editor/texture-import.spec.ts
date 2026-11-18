import { TestBed } from '@angular/core/testing';
import { MAX_ICON_FILE_BYTES } from '../map/assets';
import { createMapProject, type MapProject } from '../map/map-project';
import type { SymbolIcon } from '../map/symbol-render';
import type { MapTexture, ProjectTextures, TextureArea } from '../map/textures';
import { EditorStore, type TextureChoice } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { TEXTURE_IMPORT_PREFIX, TextureImporter, type TextureFile } from './texture-import';

/**
 * A2 T10 (AC9 to AC11): the texture import flow. Files are plain objects that fit TextureFile; read and
 * decode failures and decoded sizes are forced with doubles. jsdom decodes nothing, so a fake IconDecoder
 * (the only Image user) decides every decode and reports the image size.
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

interface MadeFile {
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly arrayBuffer: TextureFile['arrayBuffer'];
  readonly read: ReturnType<typeof vi.fn>;
}

function makeFile(name: string, type: string, bytes: Uint8Array, size = bytes.length): MadeFile {
  const read = vi.fn(() => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
  return { name, type, size, arrayBuffer: read as unknown as TextureFile['arrayBuffer'], read };
}
const png = (name: string, tag = 0): MadeFile => makeFile(name, 'image/png', pngBytes(tag));

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));
const slotOf = (p: MapProject): ProjectTextures | undefined => (p as unknown as { textures?: ProjectTextures }).textures;

describe('TextureImporter', () => {
  let importer: TextureImporter;
  let store: EditorStore;
  let choice: TextureChoice;
  let gate: Promise<void>;
  let openGate: () => void;
  let size: { width: number; height: number };
  const failing = new Set<string>();
  const decoder = {
    decode: vi.fn(async (url: string): Promise<SymbolIcon> => {
      await gate;
      if (failing.has(url)) throw new Error('cannot decode');
      return { image: { url } as unknown as CanvasImageSource, width: size.width, height: size.height };
    }),
  };

  beforeEach(() => {
    failing.clear();
    decoder.decode.mockClear();
    size = { width: 64, height: 64 };
    gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    openGate();
    TestBed.configureTestingModule({ providers: [EditorStore, TextureImporter, { provide: IconDecoder, useValue: decoder }] });
    store = TestBed.inject(EditorStore);
    choice = store as unknown as TextureChoice;
    importer = TestBed.inject(TextureImporter);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function holdDecodes(): () => void {
    gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    return () => openGate();
  }

  const existing = (): MapTexture => ({ name: 'Existing', data: pngUrl(pngBytes(99)) });

  describe('accepted files', () => {
    it('sets the texture of the area from the exact bytes, named after the file without its extension', async () => {
      const bytes = pngBytes(7, 40);
      const report = await importer.importFile('land', makeFile('Rolling Hills.png', 'image/png', bytes));
      expect(report).toEqual({ applied: true, message: null });
      expect(slotOf(store.project)).toEqual({ land: { name: 'Rolling Hills', data: pngUrl(bytes) } });
      expect(choice.textures()).toEqual({ land: { name: 'Rolling Hills', data: pngUrl(bytes) } });
      expect(decoder.decode).toHaveBeenCalledWith(pngUrl(bytes));
    });

    it('sets the sea area on its own and leaves the land texture alone', async () => {
      await importer.importFile('land', png('Grass.png', 1));
      const report = await importer.importFile('sea', png('Waves.PNG', 2));
      expect(report).toEqual({ applied: true, message: null });
      expect(choice.textures()).toEqual({
        land: { name: 'Grass', data: pngUrl(pngBytes(1)) },
        sea: { name: 'Waves', data: pngUrl(pngBytes(2)) },
      });
    });

    it('replaces an existing texture of the area without confirmation', async () => {
      choice.setTexture(store.project, 'land', existing());
      const report = await importer.importFile('land', png('Fresh.png', 5));
      expect(report.applied).toBe(true);
      expect(choice.textures()).toEqual({ land: { name: 'Fresh', data: pngUrl(pngBytes(5)) } });
    });

    it('accepts an empty or generic MIME type through the .png extension', async () => {
      for (const type of ['', 'application/octet-stream']) {
        const report = await importer.importFile('land', makeFile('a.png', type, pngBytes(3)));
        expect(report, type).toEqual({ applied: true, message: null });
      }
    });

    it('accepts a file of exactly the per-file limit and decoded sizes at both ends of the range', async () => {
      const limit = pngBytes(1, MAX_ICON_FILE_BYTES);
      expect((await importer.importFile('land', makeFile('limit.png', 'image/png', limit))).applied).toBe(true);
      for (const [width, height] of [
        [1, 1],
        [1024, 1024],
      ]) {
        size = { width, height };
        const report = await importer.importFile('sea', png(`s${width}.png`, width % 200));
        expect(report, `${width}x${height}`).toEqual({ applied: true, message: null });
      }
    });

    it('is not an undo step and leaves canUndo and canRedo as they were', async () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 10, y: 10 });
      store.undo();
      expect(store.canRedo()).toBe(true);
      await importer.importFile('land', png('Grass.png'));
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('imports files one after another in the order they were picked, so the last pick of an area wins', async () => {
      const open = holdDecodes();
      const first = importer.importFile('land', png('first.png', 1));
      const second = importer.importFile('land', png('second.png', 2));
      await flush();
      open();
      await Promise.all([first, second]);
      expect(choice.textures().land?.name).toBe('second');
    });
  });

  describe('rejected files', () => {
    async function rejectOne(area: TextureArea, file: TextureFile): Promise<string> {
      choice.setTexture(store.project, area, existing());
      const project = store.project;
      const before = JSON.stringify(slotOf(project));
      const undoBefore = [store.canUndo(), store.canRedo()];
      const report = await importer.importFile(area, file);
      expect(report.applied).toBe(false);
      expect(report.message).not.toBeNull();
      const message = report.message ?? '';
      expect(TEXTURE_IMPORT_PREFIX).toBe('Could not import texture ');
      expect(message.startsWith(TEXTURE_IMPORT_PREFIX)).toBe(true);
      expect(message).toContain(file.name);
      expect(message.endsWith('.')).toBe(true);
      expect(store.project).toBe(project);
      expect(JSON.stringify(slotOf(project))).toBe(before);
      expect(choice.textures()[area]).toEqual(existing());
      expect([store.canUndo(), store.canRedo()]).toEqual(undoBefore);
      return message;
    }

    it('rejects a type other than PNG, an SVG included', async () => {
      expect(await rejectOne('land', makeFile('a.gif', 'image/gif', new Uint8Array([71, 73, 70])))).toBe(
        'Could not import texture "a.gif": only PNG files can be used as textures.',
      );
      expect(
        await rejectOne('sea', makeFile('b.svg', 'image/svg+xml', new TextEncoder().encode(SVG_TEXT))),
      ).toBe('Could not import texture "b.svg": only PNG files can be used as textures.');
      await rejectOne('land', makeFile('notes.txt', 'text/plain', new Uint8Array([1, 2, 3])));
      await rejectOne('land', makeFile('fake.png', 'text/plain', pngBytes()));
    });

    it('rejects a texture file over the per-file limit from its size, without reading it', async () => {
      const big = makeFile('big.png', 'image/png', pngBytes(), MAX_ICON_FILE_BYTES + 1);
      expect(await rejectOne('land', big)).toBe('Could not import texture "big.png": the file is larger than 256 KiB.');
      expect(big.read).not.toHaveBeenCalled();
    });

    it('rejects a file that cannot be read, also when reading throws at once', async () => {
      const failingRead = png('broken.png');
      failingRead.read.mockRejectedValue(new Error('disk gone'));
      expect(await rejectOne('land', failingRead)).toBe('Could not import texture "broken.png": the file could not be read.');
      const throwing = png('throws.png');
      throwing.read.mockImplementation(() => {
        throw new Error('sync failure');
      });
      expect(await rejectOne('sea', throwing)).toBe('Could not import texture "throws.png": the file could not be read.');
    });

    it('rejects texture content without the PNG signature', async () => {
      expect(await rejectOne('land', makeFile('fake.png', 'image/png', new Uint8Array(32)))).toBe(
        'Could not import texture "fake.png": the file is not a PNG image.',
      );
    });

    it('rejects an image that cannot be decoded', async () => {
      const file = png('broken-image.png', 4);
      failing.add(pngUrl(pngBytes(4)));
      expect(await rejectOne('land', file)).toBe('Could not import texture "broken-image.png": the image could not be decoded.');
    });

    it('rejects an image wider or higher than 1024 pixels, or without a size', async () => {
      let tag = 10;
      for (const [width, height] of [
        [1025, 64],
        [64, 1025],
        [0, 64],
        [64, 0],
      ]) {
        size = { width, height };
        // A different image each time, because decoded images are cached by their data.
        const message = await rejectOne('land', png('huge.png', tag++));
        expect(message, `${width}x${height}`).toBe('Could not import texture "huge.png": the image must be 1 to 1024 pixels wide and high.');
      }
    });

    it('never rejects the promise and changes nothing for an area that is not land or sea', async () => {
      const project = store.project;
      for (const area of ['water', '', '__proto__', 'toString', 5, null, undefined]) {
        const report = await importer.importFile(area, png('a.png'));
        expect(report.applied, String(area)).toBe(false);
      }
      expect(slotOf(project)).toBeUndefined();
      expect(choice.textures()).toEqual({});
    });
  });

  describe('a project that is replaced while the import runs', () => {
    it('adds nothing after New', async () => {
      const open = holdDecodes();
      const pending = importer.importFile('land', png('late.png'));
      await flush();
      store.newProject();
      open();
      expect(await pending).toEqual({ applied: false, message: null });
      expect(slotOf(store.project)).toBeUndefined();
      expect(choice.textures()).toEqual({});
    });

    it('adds nothing after Open, and leaves the opened textures as they were', async () => {
      const open = holdDecodes();
      const pending = importer.importFile('sea', png('late.png'));
      await flush();
      const next = createMapProject({ width: 64, height: 48 });
      (next as unknown as { textures?: ProjectTextures }).textures = { land: existing() };
      store.loadProject(next);
      open();
      expect(await pending).toEqual({ applied: false, message: null });
      expect(choice.textures()).toEqual({ land: existing() });
    });

    it('reports no message for the stale import, even when the file was invalid', async () => {
      const open = holdDecodes();
      failing.add(pngUrl(pngBytes(8)));
      const pending = importer.importFile('land', png('late.png', 8));
      await flush();
      store.newProject();
      open();
      expect(await pending).toEqual({ applied: false, message: null });
    });
  });
});
