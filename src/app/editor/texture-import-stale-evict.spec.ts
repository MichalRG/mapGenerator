import { TestBed } from '@angular/core/testing';
import type { MapTexture } from '../map/textures';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore, type TextureChoice } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { TextureImages } from './texture-images';
import { TextureImporter, type TextureFile } from './texture-import';

/**
 * P1 DEBT D2b (AC1 to AC3): a texture import whose project is replaced AFTER the importer accepted the
 * decoded image (after the last project check, before the run resumes) sets nothing, reports nothing and
 * evicts the decoded image at once, unless the current project's land or sea texture has the same data.
 * Eviction is observed through the decoder's call count: a later decode of evicted data calls it again.
 *
 * The replacement is forced explicitly: the project getter of the store calls through, and on its first
 * read after the fake decoder resolved (the importer's post-decode check) it queues one microtask that
 * replaces the project. That microtask runs before the import resumes. A replacement that happens during
 * the decode would hit the older stale path instead, which is covered by texture-import-evict.spec.ts.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function binary(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}
const pngBytes = (tag: number, total = 16): Uint8Array => {
  const bytes = new Uint8Array(total);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return bytes;
};
const pngUrl = (bytes: Uint8Array): string => 'data:image/png;base64,' + btoa(binary(bytes));

function pngFile(name: string, tag: number): TextureFile {
  const bytes = pngBytes(tag);
  return {
    name,
    type: 'image/png',
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
  } as unknown as TextureFile;
}

const textureOf = (tag: number): MapTexture => ({ name: 'Same', data: pngUrl(pngBytes(tag)) });

describe('TextureImporter eviction after the last project check', () => {
  let importer: TextureImporter;
  let store: EditorStore;
  let choice: TextureChoice;
  let textures: TextureImages;
  let size: { width: number; height: number };
  let decoded: boolean;
  let replaced: boolean;
  let replacement: () => void;
  let projectGetter: { mockRestore(): void };
  let decoder: { decode: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    size = { width: 64, height: 64 };
    decoded = false;
    replaced = false;
    replacement = () => undefined;
    decoder = {
      decode: vi.fn(async (url: string): Promise<SymbolIcon> => {
        const image = { url } as unknown as CanvasImageSource;
        const result: SymbolIcon = { image, width: size.width, height: size.height };
        decoded = true;
        return result;
      }),
    };
    TestBed.configureTestingModule({ providers: [EditorStore, TextureImporter, { provide: IconDecoder, useValue: decoder }] });
    store = TestBed.inject(EditorStore);
    choice = store as unknown as TextureChoice;
    importer = TestBed.inject(TextureImporter);
    textures = TestBed.inject(TextureImages);
    const readProject = Object.getOwnPropertyDescriptor(EditorStore.prototype, 'project')?.get;
    if (!readProject) throw new Error('EditorStore.project is expected to be a getter');
    projectGetter = vi.spyOn(store, 'project', 'get').mockImplementation(() => {
      const current = readProject.call(store) as EditorStore['project'];
      if (decoded && !replaced) {
        replaced = true;
        queueMicrotask(replacement);
      }
      return current;
    });
  });

  afterEach(() => {
    projectGetter.mockRestore();
  });

  it('evicts an accepted texture when the project is replaced after the last check', async () => {
    const before = store.project;
    replacement = () => store.newProject();
    const report = await importer.importFile('land', pngFile('Late.png', 21));
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(replaced).toBe(true);
    expect(store.project).not.toBe(before);
    expect(report).toEqual({ applied: false, message: null });
    expect(choice.textures()).toEqual({});
    expect((before as unknown as { textures?: unknown }).textures).toBeUndefined();
    await textures.decode(textureOf(21));
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });

  it('keeps the accepted texture cached after the last check when the new project uses the same data', async () => {
    for (const [area, tag] of [
      ['land', 31],
      ['sea', 32],
    ] as const) {
      decoder.decode.mockClear();
      decoded = false;
      replaced = false;
      const other = area === 'land' ? 'sea' : 'land';
      replacement = () => {
        store.newProject();
        expect(choice.setTexture(store.project, area, textureOf(tag)), area).toBe(true);
      };
      const report = await importer.importFile(other, pngFile('Same.png', tag));
      expect(decoder.decode, area).toHaveBeenCalledTimes(1);
      expect(replaced, area).toBe(true);
      expect(report, area).toEqual({ applied: false, message: null });
      expect(choice.textures()[other], area).toBeUndefined();
      await textures.decode(textureOf(tag));
      expect(decoder.decode, area).toHaveBeenCalledTimes(1);
    }
  });

  it('reports nothing and still evicts a texture that is too large when the project is replaced after the last check', async () => {
    size = { width: 2000, height: 64 };
    replacement = () => store.newProject();
    const report = await importer.importFile('sea', pngFile('Huge.png', 41));
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(replaced).toBe(true);
    expect(report).toEqual({ applied: false, message: null });
    expect(choice.textures()).toEqual({});
    size = { width: 64, height: 64 };
    await textures.decode(textureOf(41));
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });
});
