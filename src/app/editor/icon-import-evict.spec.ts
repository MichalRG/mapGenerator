import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore, type IconChoice } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { IconImages } from './icon-images';
import { IconImporter, type IconFile } from './icon-import';

/**
 * P1 DEBT D2 (AC22, AC24): icons that an import decoded but that are then not added (the store refuses
 * them, or the project was replaced during the import) leave the IconImages cache at once, unless an asset
 * of the current project holds the same data. An accepted import stays cached. Eviction is observed
 * through the decoder's call count: a later load of evicted data calls it again. jsdom decodes nothing, so
 * a fake IconDecoder decides every decode; the store's refusal is forced with a spy that is restored
 * afterwards.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function binary(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}
const pngBytes = (tag: number): Uint8Array => {
  const bytes = new Uint8Array(16);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return bytes;
};
const pngUrl = (tag: number): string => 'data:image/png;base64,' + btoa(binary(pngBytes(tag)));
const assetOf = (tag: number): MapAsset => ({ id: `probe-${tag}`, name: `probe ${tag}`, data: pngUrl(tag) });

function pngFile(name: string, tag: number): IconFile {
  const bytes = pngBytes(tag);
  return {
    name,
    type: 'image/png',
    size: bytes.length,
    arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)),
  } as unknown as IconFile;
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface DecodeHold {
  readonly promise: Promise<void>;
  open(): void;
}

describe('IconImporter eviction', () => {
  let importer: IconImporter;
  let store: EditorStore;
  let choice: IconChoice;
  let images: IconImages;
  let holds: Map<string, DecodeHold>;
  let refusal: { mockRestore(): void } | null;
  const decoder = {
    decode: vi.fn(async (url: string): Promise<SymbolIcon> => {
      await holds.get(url)?.promise;
      return { image: { url } as unknown as CanvasImageSource, width: 8, height: 8 };
    }),
  };

  beforeEach(() => {
    holds = new Map();
    refusal = null;
    decoder.decode.mockClear();
    TestBed.configureTestingModule({ providers: [EditorStore, IconImporter, { provide: IconDecoder, useValue: decoder }] });
    store = TestBed.inject(EditorStore);
    choice = store as unknown as IconChoice;
    importer = TestBed.inject(IconImporter);
    images = TestBed.inject(IconImages);
    store.selectTool('place-symbol');
  });

  afterEach(() => {
    refusal?.mockRestore();
  });

  function hold(tag: number): void {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => {
      open = resolve;
    });
    holds.set(pngUrl(tag), { promise, open });
  }

  function refuseAdding(): void {
    refusal = vi.spyOn(store, 'addIcons').mockReturnValue([]);
  }

  it('evicts the decoded icons when the store refuses to add them', async () => {
    refuseAdding();
    const report = await importer.importFiles([pngFile('a.png', 1), pngFile('b.png', 2)]);
    expect(report.added).toEqual([]);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    await images.load(assetOf(1));
    await images.load(assetOf(2));
    expect(decoder.decode).toHaveBeenCalledTimes(4);
  });

  it('keeps a refused icon cached when an asset of the project holds the same data', async () => {
    expect(choice.addIcons(store.project, [{ name: 'Same', data: pngUrl(3) }]).length).toBe(1);
    refuseAdding();
    const report = await importer.importFiles([pngFile('same.png', 3)]);
    expect(report.added).toEqual([]);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    await images.load(assetOf(3));
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('evicts the loaded icons, accepted or still checked, when the project is replaced during the import', async () => {
    hold(5);
    const pending = importer.importFiles([pngFile('first.png', 4), pngFile('second.png', 5)]);
    await flush();
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    store.newProject();
    holds.get(pngUrl(5))?.open();
    const report = await pending;
    expect(report.added).toEqual([]);
    expect(choice.icons()).toEqual([]);
    await images.load(assetOf(4));
    await images.load(assetOf(5));
    expect(decoder.decode).toHaveBeenCalledTimes(4);
  });

  it('keeps the decoded icons of an accepted import cached', async () => {
    const report = await importer.importFiles([pngFile('a.png', 6), pngFile('b.png', 7)]);
    expect(report.message).toBeNull();
    expect(report.added.length).toBe(2);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    expect(images.icon(report.added[0])).not.toBeNull();
    expect(images.icon(report.added[1])).not.toBeNull();
    await images.load(report.added[0]);
    await images.load(report.added[1]);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });
});
