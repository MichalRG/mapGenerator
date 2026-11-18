import { TestBed } from '@angular/core/testing';
import { greyscaleColor } from '../map/themes';
import type { TextureDrawable } from '../map/textures';
import { TextureGreyscale } from './texture-greyscale';

/**
 * A2 T5: the Monochrome grey copy of a texture, made in the editor layer with a canvas. jsdom has no 2D
 * context, so getContext is forced explicitly: to null (no copy), to a fake that records the pixel
 * round trip, and to a fake that throws.
 */

const source = (width = 2, height = 1): TextureDrawable => ({
  image: { name: 'source' } as unknown as CanvasImageSource,
  width,
  height,
});

describe('TextureGreyscale', () => {
  let greyscale: TextureGreyscale;

  beforeEach(() => {
    greyscale = TestBed.inject(TextureGreyscale);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives null when the canvas has no 2D context', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext']);
    expect(greyscale.convert(source())).toBeNull();
  });

  it('gives null, and does not throw, when reading or writing the pixels fails', () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => {
        throw new Error('tainted canvas');
      }),
      putImageData: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
    expect(greyscale.convert(source())).toBeNull();
    const drawing = {
      drawImage: vi.fn(() => {
        throw new Error('cannot draw');
      }),
      getImageData: vi.fn(),
      putImageData: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => drawing) as unknown as HTMLCanvasElement['getContext']);
    expect(greyscale.convert(source())).toBeNull();
  });

  it('draws the image on a canvas of its size and returns that canvas holding the greyscale pixels', () => {
    const pixels = [200, 100, 50, 255, 10, 220, 30, 128];
    let written: Uint8ClampedArray | null = null;
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(pixels),
        width: w,
        height: h,
      })),
      putImageData: vi.fn((image: { data: Uint8ClampedArray }) => {
        written = Uint8ClampedArray.from(image.data);
      }),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
    const input = source(2, 1);
    const result = greyscale.convert(input);
    expect(result).not.toBeNull();
    expect(result?.width).toBe(2);
    expect(result?.height).toBe(1);
    expect(result?.image).toBeInstanceOf(HTMLCanvasElement);
    expect((result?.image as HTMLCanvasElement).width).toBe(2);
    expect((result?.image as HTMLCanvasElement).height).toBe(1);
    expect(context.drawImage.mock.calls[0][0]).toBe(input.image);
    expect(context.getImageData.mock.calls[0].slice(2)).toEqual([2, 1]);
    expect(context.putImageData).toHaveBeenCalledTimes(1);
    // The same luminance rule as the Monochrome theme colours, with the alpha kept.
    const grey = (r: number, g: number, b: number): number =>
      parseInt(greyscaleColor('#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')).slice(1, 3), 16);
    const first = grey(200, 100, 50);
    const second = grey(10, 220, 30);
    expect([...(written as unknown as Uint8ClampedArray)]).toEqual([first, first, first, 255, second, second, second, 128]);
  });

  it('does not change the source drawable', () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ data: new Uint8ClampedArray([1, 2, 3, 255]), width: 1, height: 1 })),
      putImageData: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
    const input = source(1, 1);
    const result = greyscale.convert(input);
    expect(result?.image).not.toBe(input.image);
    expect(input.width).toBe(1);
    expect(input.height).toBe(1);
  });
});
