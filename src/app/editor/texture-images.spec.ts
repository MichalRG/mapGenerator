import { TestBed } from '@angular/core/testing';
import type { MapTexture, ProjectTextures, TextureDrawable } from '../map/textures';
import { IconDecoder } from './icon-decoder';
import { TextureGreyscale } from './texture-greyscale';
import { TextureImages } from './texture-images';

/**
 * A2 T5: the editor's cache of decoded textures. It reuses IconDecoder (the only Image user) with its
 * own cache, so retaining icons never evicts a texture. A plain image is used for Coloured and
 * Parchment; Monochrome gets a grey copy made once per data URL. A failed decode or conversion is
 * evicted, so a later load tries again. Decoding and conversion are fake doubles (jsdom decodes no
 * images and has no 2D context).
 */

const tex = (name: string, n = 1): MapTexture => ({ name, data: `data:image/png;base64,TEX${n}` });
const drawableOf = (tag: string): TextureDrawable => ({ image: { tag } as unknown as CanvasImageSource, width: 16, height: 16 });
const tagOf = (d: TextureDrawable): string => (d.image as unknown as { tag: string }).tag;
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('TextureImages', () => {
  let images: TextureImages;
  let failDecode: Set<string>;
  let greyOk: boolean;
  const decoder = {
    decode: vi.fn(async (url: string): Promise<TextureDrawable> => {
      if (failDecode.has(url)) throw new Error('cannot decode');
      return drawableOf(`plain:${url}`);
    }),
  };
  const greyscale = {
    convert: vi.fn((source: TextureDrawable): TextureDrawable | null => (greyOk ? drawableOf(`grey:${tagOf(source)}`) : null)),
  };

  beforeEach(() => {
    failDecode = new Set();
    greyOk = true;
    decoder.decode.mockClear();
    greyscale.convert.mockClear();
    TestBed.configureTestingModule({
      providers: [
        { provide: IconDecoder, useValue: decoder },
        { provide: TextureGreyscale, useValue: greyscale },
      ],
    });
    images = TestBed.inject(TextureImages);
  });

  describe('decode', () => {
    it('decodes the data URL of a texture and decodes each data URL only once', async () => {
      const a = tex('Grass', 1);
      const first = await images.decode(a);
      expect(tagOf(first)).toBe(`plain:${a.data}`);
      const again = await images.decode({ name: 'Renamed', data: a.data });
      expect(again).toBe(first);
      expect(decoder.decode).toHaveBeenCalledTimes(1);
      await images.decode(tex('Waves', 2));
      expect(decoder.decode).toHaveBeenCalledTimes(2);
    });

    it('rejects when the image cannot be decoded, and tries again on the next call', async () => {
      const a = tex('Broken', 3);
      failDecode.add(a.data);
      await expect(images.decode(a)).rejects.toBeInstanceOf(Error);
      failDecode.clear();
      expect(tagOf(await images.decode(a))).toBe(`plain:${a.data}`);
      expect(decoder.decode).toHaveBeenCalledTimes(2);
    });
  });

  describe('load', () => {
    it('gives the plain image for Coloured and Parchment, without any conversion', async () => {
      const a = tex('Grass', 1);
      for (const theme of ['parchment', 'coloured'] as const) {
        expect(tagOf(await images.load(a, theme)), theme).toBe(`plain:${a.data}`);
      }
      expect(greyscale.convert).not.toHaveBeenCalled();
      expect(decoder.decode).toHaveBeenCalledTimes(1);
    });

    it('gives a grey copy for Monochrome, made once per data URL, and the plain image again for Parchment', async () => {
      const a = tex('Grass', 1);
      const grey = await images.load(a, 'monochrome');
      expect(tagOf(grey)).toBe(`grey:plain:${a.data}`);
      expect(await images.load(a, 'monochrome')).toBe(grey);
      expect(greyscale.convert).toHaveBeenCalledTimes(1);
      expect(tagOf(await images.load(a, 'parchment'))).toBe(`plain:${a.data}`);
      expect(decoder.decode).toHaveBeenCalledTimes(1);
    });

    it('rejects for Monochrome when the grey copy cannot be made, and tries again later', async () => {
      const a = tex('Grass', 1);
      greyOk = false;
      await expect(images.load(a, 'monochrome')).rejects.toBeInstanceOf(Error);
      greyOk = true;
      expect(tagOf(await images.load(a, 'monochrome'))).toBe(`grey:plain:${a.data}`);
    });

    it('rejects when decoding fails and tries again on the next load', async () => {
      const a = tex('Broken', 4);
      failDecode.add(a.data);
      await expect(images.load(a, 'parchment')).rejects.toBeInstanceOf(Error);
      failDecode.clear();
      expect(tagOf(await images.load(a, 'parchment'))).toBe(`plain:${a.data}`);
    });
  });

  describe('drawable', () => {
    it('gives null while the image is not ready, starts one load, and gives the image once it is ready', async () => {
      const a = tex('Grass', 1);
      expect(images.drawable(a, 'parchment')).toBeNull();
      expect(images.drawable(a, 'parchment')).toBeNull();
      await flush();
      expect(decoder.decode).toHaveBeenCalledTimes(1);
      expect(tagOf(images.drawable(a, 'parchment') as TextureDrawable)).toBe(`plain:${a.data}`);
    });

    it('gives the grey copy for Monochrome and the plain image for Parchment', async () => {
      const a = tex('Grass', 1);
      images.drawable(a, 'monochrome');
      images.drawable(a, 'parchment');
      await flush();
      expect(tagOf(images.drawable(a, 'monochrome') as TextureDrawable)).toBe(`grey:plain:${a.data}`);
      expect(tagOf(images.drawable(a, 'parchment') as TextureDrawable)).toBe(`plain:${a.data}`);
    });

    it('stays null for a texture that cannot be decoded, without an unhandled rejection', async () => {
      const a = tex('Broken', 5);
      failDecode.add(a.data);
      expect(images.drawable(a, 'parchment')).toBeNull();
      await flush();
      expect(images.drawable(a, 'parchment')).toBeNull();
    });
  });

  describe('changed', () => {
    it('emits after a texture has been decoded, and not for a failure', async () => {
      let emissions = 0;
      const subscription = images.changed.subscribe(() => emissions++);
      failDecode.add(tex('Broken', 6).data);
      await images.load(tex('Broken', 6), 'parchment').catch(() => undefined);
      expect(emissions).toBe(0);
      await images.load(tex('Grass', 1), 'parchment');
      expect(emissions).toBeGreaterThan(0);
      subscription.unsubscribe();
    });

    it('emits when a grey copy becomes ready', async () => {
      const a = tex('Grass', 1);
      await images.load(a, 'parchment');
      let emissions = 0;
      const subscription = images.changed.subscribe(() => emissions++);
      await images.load(a, 'monochrome');
      expect(emissions).toBeGreaterThan(0);
      subscription.unsubscribe();
    });
  });

  describe('retain', () => {
    it('drops images of textures that are not retained, so they decode again, and keeps the retained ones', async () => {
      const a = tex('Grass', 1);
      const b = tex('Waves', 2);
      await images.load(a, 'parchment');
      await images.load(b, 'parchment');
      expect(decoder.decode).toHaveBeenCalledTimes(2);
      const keep: ProjectTextures = { land: a };
      images.retain(keep);
      await images.load(a, 'parchment');
      expect(decoder.decode).toHaveBeenCalledTimes(2);
      await images.load(b, 'parchment');
      expect(decoder.decode).toHaveBeenCalledTimes(3);
      images.retain({});
      await images.load(a, 'parchment');
      expect(decoder.decode).toHaveBeenCalledTimes(4);
    });
  });
});
