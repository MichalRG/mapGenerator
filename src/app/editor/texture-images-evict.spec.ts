import { TestBed } from '@angular/core/testing';
import type { MapTexture, ProjectTextures, TextureDrawable } from '../map/textures';
import { IconDecoder } from './icon-decoder';
import { TextureGreyscale } from './texture-greyscale';
import { TextureImages } from './texture-images';

/**
 * P1 DEBT D2 (AC20, AC24, AC25): TextureImages.evict(data, keep) removes the decoded and the grey image of
 * a data URL at once, unless the textures in `keep` use that data. The next decode of evicted data calls
 * the decoder again; data that is kept, not cached or not a string is left alone; an evicted decode that
 * is still running resolves for its caller. The decoder and the grey conversion are doubles (jsdom decodes
 * no images). evict is reached through a local interface and a cast.
 */

interface TextureEvictor {
  evict(data: unknown, keep: ProjectTextures): void;
}

interface PendingTextureDecode {
  readonly url: string;
  resolve(drawable: TextureDrawable): void;
}

const tex = (name: string, n: number): MapTexture => ({ name, data: `data:image/png;base64,TEX${n}` });
const drawableOf = (tag: string): TextureDrawable => ({ image: { tag } as unknown as CanvasImageSource, width: 16, height: 16 });
const tagOf = (d: TextureDrawable): string => (d.image as unknown as { tag: string }).tag;

describe('TextureImages.evict', () => {
  let images: TextureImages;
  let evictor: TextureEvictor;
  let pending: PendingTextureDecode[];
  let holding: boolean;
  const decoder = {
    decode: vi.fn((url: string): Promise<TextureDrawable> => {
      if (!holding) return Promise.resolve(drawableOf(`plain:${url}`));
      return new Promise<TextureDrawable>((resolve) => {
        pending.push({ url, resolve });
      });
    }),
  };
  const greyscale = {
    convert: vi.fn((source: TextureDrawable): TextureDrawable | null => drawableOf(`grey:${tagOf(source)}`)),
  };

  beforeEach(() => {
    pending = [];
    holding = false;
    decoder.decode.mockClear();
    greyscale.convert.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: IconDecoder, useValue: decoder },
        { provide: TextureGreyscale, useValue: greyscale },
      ],
    });
    images = TestBed.inject(TextureImages);
    evictor = images as unknown as TextureEvictor;
  });

  it('removes a decoded texture, so the next decode calls the decoder again', async () => {
    const a = tex('Grass', 1);
    await images.decode(a);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(images.drawable(a, 'parchment')).not.toBeNull();
    evictor.evict(a.data, {});
    expect(images.drawable(a, 'parchment')).toBeNull();
    await images.decode(a);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });

  it('removes the grey copy of Monochrome as well as the plain image', async () => {
    const a = tex('Grass', 1);
    await images.load(a, 'monochrome');
    expect(decoder.decode).toHaveBeenCalledTimes(1);
    expect(greyscale.convert).toHaveBeenCalledTimes(1);
    evictor.evict(a.data, {});
    await images.load(a, 'monochrome');
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    expect(greyscale.convert).toHaveBeenCalledTimes(2);
  });

  it('keeps data that the land or the sea texture of keep still uses, whatever its name', async () => {
    const a = tex('Grass', 1);
    const b = tex('Waves', 2);
    await images.decode(a);
    await images.decode(b);
    evictor.evict(a.data, { land: { name: 'Renamed', data: a.data } });
    evictor.evict(b.data, { sea: { name: 'Other name', data: b.data } });
    await images.decode(a);
    await images.decode(b);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    expect(images.drawable(a, 'parchment')).not.toBeNull();
    expect(images.drawable(b, 'parchment')).not.toBeNull();
  });

  it('removes only the data that it is given and leaves the other textures cached', async () => {
    const a = tex('Grass', 1);
    const b = tex('Waves', 2);
    await images.decode(a);
    await images.decode(b);
    evictor.evict(a.data, { sea: b });
    await images.decode(b);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
    await images.decode(a);
    expect(decoder.decode).toHaveBeenCalledTimes(3);
  });

  it('ignores a texture eviction of input that is not a string and of data that is not cached', async () => {
    const a = tex('Grass', 1);
    await images.decode(a);
    for (const bad of [undefined, null, 42, {}, ['x'], true]) {
      expect(() => evictor.evict(bad, {}), String(bad)).not.toThrow();
    }
    expect(() => evictor.evict('data:image/png;base64,NEVER', {})).not.toThrow();
    await images.decode(a);
    expect(decoder.decode).toHaveBeenCalledTimes(1);
  });

  it('lets a texture decode that is still running resolve for its caller, and decodes again afterwards', async () => {
    holding = true;
    const a = tex('Grass', 1);
    const running = images.decode(a);
    expect(pending.length).toBe(1);
    evictor.evict(a.data, {});
    pending[0].resolve(drawableOf('first'));
    expect(tagOf(await running)).toBe('first');
    // The evicted result was not stored, so the next call starts a fresh decode.
    holding = false;
    const second = await images.decode(a);
    expect(tagOf(second)).toBe(`plain:${a.data}`);
    expect(decoder.decode).toHaveBeenCalledTimes(2);
  });
});
