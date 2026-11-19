import { TestBed } from '@angular/core/testing';
import type { MapTexture } from '../map/textures';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore, type TextureChoice } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { TextureImages } from './texture-images';
import { TextureImporter, type TextureFile } from './texture-import';

/**
 * P1 DEBT D2 (AC20, AC23, AC24): a texture that was decoded and then rejected for its size, or made stale
 * by a replaced project, leaves the TextureImages cache at once, unless the current project's land or sea
 * texture has the same data. An accepted import stays cached. Eviction is observed through the decoder's
 * call count: a later decode of evicted data calls it again. jsdom decodes nothing, so a fake IconDecoder
 * (the only Image user) decides every decode and reports the image size.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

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

function pngFile(name: string, tag: number): TextureFile {
  const bytes = pngBytes(tag);
  return {
    name,
    type: 'image/png',
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
  } as unknown as TextureFile;
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('TextureImporter eviction', () => {
  let importer: TextureImporter;
  let store: EditorStore;
  let choice: TextureChoice;
  let textures: TextureImages;
  let size: { width: number; height: number };
  let gate: Promise<void>;
  let openGate: () => void;
  const decoder = {
    decode: vi.fn(async (url: string): Promise<SymbolIcon> => {
      await gate;
      return { image: { url } as unknown as CanvasImageSource, width: size.width, height: size.height };
    }),
  };

  beforeEach(() => {
    decoder.decode.mockClear();
    size = { width: 64, height: 64 };
    gate = Promise.resolve();
    openGate = () => undefined;
    TestBed.configureTestingModule({ providers: [EditorStore, TextureImporter, { provide: IconDecoder, useValue: decoder }] });
    store = TestBed.inject(EditorStore);
    choice = store as unknown as TextureChoice;
    importer = TestBed.inject(TextureImporter);
    textures = TestBed.inject(TextureImages);
  });

  function holdDecodes(): void {
    gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
  }

  const textureOf = (tag: number): MapTexture => ({ name: 'Same', data: pngUrl(pngBytes(tag)) });

  it('evicts a texture that is rejected for its decoded size', async () => {
    size = { width: 2000, height: 64 };
    const report = await importer.importFile('land', pngFile('Huge.png', 1));
    expect(report.applied).toBe(false);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(choice.textures()).toEqual({});
    size = { width: 64, height: 64 };
    await textures.decode(textureOf(1));
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });

  it('keeps the rejected image cached when the land or sea texture of the project has the same data', async () => {
    for (const area of ['land', 'sea'] as const) {
      decoder.decode.mockClear();
      const tag = area === 'land' ? 11 : 12;
      expect(choice.setTexture(store.project, area, textureOf(tag))).toBe(true);
      size = { width: 2000, height: 64 };
      const other = area === 'land' ? 'sea' : 'land';
      const report = await importer.importFile(other, pngFile('Same.png', tag));
      expect(report.applied, area).toBe(false);
      expect(decoder.decode, area).toHaveBeenCalledTimes(1);
      await textures.decode(textureOf(tag));
      expect(decoder.decode, area).toHaveBeenCalledTimes(1);
    }
  });

  it('evicts a decoded texture when the project is replaced while its decode is pending', async () => {
    holdDecodes();
    const pending = importer.importFile('land', pngFile('Late.png', 2));
    await flush();
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    store.newProject();
    openGate();
    expect(await pending).toEqual({ applied: false, message: null });
    expect(choice.textures()).toEqual({});
    await textures.decode(textureOf(2));
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });

  it('keeps a stale texture cached when the new project uses the same data', async () => {
    holdDecodes();
    const pending = importer.importFile('land', pngFile('Late.png', 3));
    await flush();
    store.newProject();
    expect(choice.setTexture(store.project, 'sea', textureOf(3))).toBe(true);
    openGate();
    await pending;
    await textures.decode(textureOf(3));
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('keeps an accepted texture cached', async () => {
    const report = await importer.importFile('land', pngFile('Fine.png', 4));
    expect(report).toEqual({ applied: true, message: null });
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(textures.drawable(textureOf(4), 'parchment')).not.toBeNull();
    await textures.decode(textureOf(4));
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });
});
