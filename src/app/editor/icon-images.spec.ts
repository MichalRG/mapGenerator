import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import { createMapProject, type MapProject } from '../map/map-project';
import type { SymbolIcon } from '../map/symbol-render';
import { IconDecoder } from './icon-decoder';
import { IconImages, type IconSource } from './icon-images';

/**
 * A1 T7: the editor-layer image cache. Decoding is forced through a fake IconDecoder (jsdom decodes
 * nothing). The cache is keyed by the data URL, so a reused icon id with other data never returns an
 * old image.
 */

interface PendingDecode {
  url: string;
  resolve(icon: SymbolIcon): void;
  reject(error: unknown): void;
}

class FakeDecoder {
  readonly pending: PendingDecode[] = [];
  readonly decode = vi.fn((url: string): Promise<SymbolIcon> => {
    return new Promise<SymbolIcon>((resolve, reject) => {
      this.pending.push({ url, resolve, reject });
    });
  });

  /** Resolves the oldest pending decode of a url with a distinct fake image. */
  finish(url: string, width = 16, height = 16): SymbolIcon {
    const index = this.pending.findIndex((p) => p.url === url);
    if (index < 0) throw new Error(`no pending decode of ${url}`);
    const icon: SymbolIcon = { image: { url } as unknown as CanvasImageSource, width, height };
    this.pending.splice(index, 1)[0].resolve(icon);
    return icon;
  }

  fail(url: string): void {
    const index = this.pending.findIndex((p) => p.url === url);
    if (index < 0) throw new Error(`no pending decode of ${url}`);
    this.pending.splice(index, 1)[0].reject(new Error('cannot decode'));
  }
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));
const asset = (id: string, data: string): MapAsset => ({ id, name: id, data });
const A = asset('icon-1', 'data:image/png;base64,AAAA');
const B = asset('icon-2', 'data:image/png;base64,BBBB');

function projectWith(assets: MapAsset[]): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  (project as unknown as { assets?: MapAsset[] }).assets = assets;
  return project;
}

describe('IconImages', () => {
  let decoder: FakeDecoder;
  let images: IconImages;

  beforeEach(() => {
    decoder = new FakeDecoder();
    TestBed.configureTestingModule({ providers: [{ provide: IconDecoder, useValue: decoder }] });
    images = TestBed.inject(IconImages);
  });

  it('is an IconSource that loads the decoded image of an asset', async () => {
    const source: IconSource = images;
    const loading = source.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(decoder.decode).toHaveBeenCalledWith(A.data);
    const decoded = decoder.finish(A.data, 20, 10);
    await expect(loading).resolves.toBe(decoded);
  });

  it('shares one pending decode between loads of the same data, and decodes once', async () => {
    const first = images.load(A);
    const second = images.load({ ...A });
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    const decoded = decoder.finish(A.data);
    await expect(first).resolves.toBe(decoded);
    await expect(second).resolves.toBe(decoded);
    await expect(images.load(A)).resolves.toBe(decoded);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('rejects a failed load, and a later load decodes again', async () => {
    const failing = images.load(A);
    decoder.fail(A.data);
    await expect(failing).rejects.toBeDefined();
    const retry = images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    const decoded = decoder.finish(A.data);
    await expect(retry).resolves.toBe(decoded);
  });

  it('never returns the image of other data for a reused id', async () => {
    const first = images.load(A);
    const decodedA = decoder.finish(A.data);
    await first;
    const reused = asset('icon-1', 'data:image/png;base64,CCCC');
    expect(images.icon(reused)).toBeNull();
    const second = images.load(reused);
    const decodedC = decoder.finish(reused.data);
    await expect(second).resolves.toBe(decodedC);
    expect(decodedC).not.toBe(decodedA);
    expect(images.icon(reused)).toBe(decodedC);
    expect(images.icon(A)).toBe(decodedA);
  });

  it('icon() returns null and starts one decode while the image is not ready, then the image', async () => {
    expect(images.icon(A)).toBeNull();
    expect(images.icon(A)).toBeNull();
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    const decoded = decoder.finish(A.data);
    await flush();
    expect(images.icon(A)).toBe(decoded);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('icon() survives a failed decode, returns null and tries again on the next call', async () => {
    expect(images.icon(A)).toBeNull();
    decoder.fail(A.data);
    await flush();
    expect(images.icon(A)).toBeNull();
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });

  it('emits changed once after each successful decode and not after a failure', async () => {
    let changes = 0;
    const subscription = images.changed.subscribe(() => changes++);
    images.icon(A);
    images.icon(B);
    expect(changes).toBe(0);
    decoder.finish(A.data);
    await flush();
    expect(changes).toBe(1);
    decoder.fail(B.data);
    await flush();
    expect(changes).toBe(1);
    images.icon(B);
    decoder.finish(B.data);
    await flush();
    expect(changes).toBe(2);
    subscription.unsubscribe();
  });

  it('looks icons up by id in a project, with null for icons that are unknown or not ready', async () => {
    const project = projectWith([A, B]);
    const lookup = images.lookup(project);
    expect(lookup('icon-1') ?? null).toBeNull();
    const decoded = decoder.finish(A.data, 12, 6);
    await flush();
    expect(lookup('icon-1')).toBe(decoded);
    expect(lookup('icon-3') ?? null).toBeNull();
    const before = decoder.decode.mock.calls.length;
    for (const id of ['__proto__', 'toString', 'constructor', '']) {
      expect(lookup(id) ?? null, id).toBeNull();
    }
    expect(decoder.decode.mock.calls.length).toBe(before);
  });

  it('drops images that retain() does not list and keeps those it lists', async () => {
    const loadedA = images.load(A);
    const loadedB = images.load(B);
    decoder.finish(A.data);
    decoder.finish(B.data);
    await Promise.all([loadedA, loadedB]);
    expect(decoder.decode).toHaveBeenCalledTimes(2);

    images.retain([A]);
    await images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    const again = images.load(B);
    expect(decoder.decode).toHaveBeenCalledTimes(3);
    decoder.finish(B.data);
    await again;

    images.retain([]);
    void images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(4);
  });
});
