import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import type { SymbolIcon } from '../map/symbol-render';
import { IconDecoder } from './icon-decoder';
import { IconImages } from './icon-images';

/**
 * P1 DEBT D2 (AC22, AC25): IconImages.evict(data, keep) removes the decoded image of a data URL at once,
 * unless an asset in `keep` holds that data. The next load of evicted data calls the decoder again; data
 * that is kept, not cached or not a string is left alone; an evicted decode that is still running
 * resolves for its caller. The decoder is a double (jsdom decodes nothing). evict is reached through a
 * local interface and a cast.
 */

interface IconEvictor {
  evict(data: unknown, keep: readonly MapAsset[]): void;
}

interface PendingIconDecode {
  readonly url: string;
  resolve(icon: SymbolIcon): void;
}

const asset = (id: string, data: string): MapAsset => ({ id, name: id, data });
const A = asset('icon-1', 'data:image/png;base64,AAAA');
const B = asset('icon-2', 'data:image/png;base64,BBBB');
const iconOf = (tag: string): SymbolIcon => ({ image: { tag } as unknown as CanvasImageSource, width: 8, height: 8 });
const tagOf = (icon: SymbolIcon): string => (icon.image as unknown as { tag: string }).tag;

describe('IconImages.evict', () => {
  let images: IconImages;
  let evictor: IconEvictor;
  let pending: PendingIconDecode[];
  let holding: boolean;
  const decoder = {
    decode: vi.fn((url: string): Promise<SymbolIcon> => {
      if (!holding) return Promise.resolve(iconOf(`decoded:${url}`));
      return new Promise<SymbolIcon>((resolve) => {
        pending.push({ url, resolve });
      });
    }),
  };

  beforeEach(() => {
    pending = [];
    holding = false;
    decoder.decode.mockClear();
    TestBed.configureTestingModule({ providers: [{ provide: IconDecoder, useValue: decoder }] });
    images = TestBed.inject(IconImages);
    evictor = images as unknown as IconEvictor;
  });

  it('removes a decoded icon, so the next load calls the decoder again', async () => {
    await images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(images.icon(A)).not.toBeNull();
    evictor.evict(A.data, []);
    // A miss starts a fresh decode, so icon() answers null now and the later load joins that decode.
    expect(images.icon(A)).toBeNull();
    await images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });

  it('keeps data that an asset of keep holds, whatever its id or name', async () => {
    await images.load(A);
    evictor.evict(A.data, [{ id: 'icon-9', name: 'Another name', data: A.data }]);
    expect(images.icon(A)).not.toBeNull();
    await images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('removes only the data that it is given and leaves the other icons cached', async () => {
    await images.load(A);
    await images.load(B);
    evictor.evict(A.data, [B]);
    await images.load(B);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    await images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(3);
  });

  it('ignores an icon eviction of input that is not a string and of data that is not cached', async () => {
    await images.load(A);
    for (const bad of [undefined, null, 42, {}, ['x'], true]) {
      expect(() => evictor.evict(bad, []), String(bad)).not.toThrow();
    }
    expect(() => evictor.evict('data:image/png;base64,NEVER', [])).not.toThrow();
    await images.load(A);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('lets an icon decode that is still running resolve for its caller, and decodes again afterwards', async () => {
    holding = true;
    const running = images.load(A);
    expect(pending.length).toBe(1);
    evictor.evict(A.data, []);
    pending[0].resolve(iconOf('first'));
    expect(tagOf(await running)).toBe('first');
    // The evicted result was not stored, so the next load starts a fresh decode.
    holding = false;
    const second = await images.load(A);
    expect(tagOf(second)).toBe(`decoded:${A.data}`);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });
});
