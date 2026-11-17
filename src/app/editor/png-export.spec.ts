import { TestBed } from '@angular/core/testing';
import type { Mock, MockInstance } from 'vitest';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { cellColor } from '../map/raster-renderer';
import { PngEncoder } from './png-export';

interface FakeImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Browser canvas behaviour is always forced here, never assumed from jsdom. */
describe('PngEncoder', () => {
  let encoder: PngEncoder;
  let images: FakeImage[];
  let createImageData: Mock<(w: number, h: number) => FakeImage>;
  let putImageData: Mock<(image: FakeImage, x: number, y: number) => void>;
  let getContext: MockInstance<HTMLCanvasElement['getContext']>;
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });

  function project(): MapProject {
    const p = createMapProject({ width: 16, height: 8 });
    p.terrain.set([TerrainCode.Land, TerrainCode.Water, TerrainCode.Land, TerrainCode.Sea, TerrainCode.Land, TerrainCode.Land, TerrainCode.Water, TerrainCode.Sea]);
    p.biome.set([BiomeCode.Forest, 0, BiomeCode.None, 0, BiomeCode.Sand, BiomeCode.Snow, 0, 0]);
    return p;
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    images = [];
    createImageData = vi.fn<(w: number, h: number) => FakeImage>((w, h) => {
      const image = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
      images.push(image);
      return image;
    });
    putImageData = vi.fn<(image: FakeImage, x: number, y: number) => void>();
    // Any other context member (for example the coastline drawing calls) is accepted as a no-op.
    const context = new Proxy({ createImageData, putImageData } as Record<PropertyKey, unknown>, {
      get: (target, key) => (key in target ? target[key] : () => undefined),
    });
    getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
    toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(pngBlob));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function rejection(run: () => Promise<unknown>): Promise<Error> {
    try {
      await run();
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      return e as Error;
    }
    throw new Error('expected the promise to reject');
  }

  // Wrapped so that a synchronous throw would also count as a failure to handle, not as a crash of the spec.
  const encode = (p: MapProject) => () => Promise.resolve().then(() => encoder.encode(p));

  it('is provided in root as a stateless service', () => {
    expect(encoder).toBeInstanceOf(PngEncoder);
    expect(TestBed.inject(PngEncoder)).toBe(encoder);
  });

  it('resolves with the blob that toBlob produces', async () => {
    const blob = await encoder.encode(project());
    expect(blob).toBe(pngBlob);
  });

  it('asks the canvas for a 2d context and for a PNG', async () => {
    await encoder.encode(project());
    expect(getContext.mock.calls[0][0]).toBe('2d');
    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(toBlob.mock.calls[0][1]).toBe('image/png');
  });

  it('creates a canvas with the project width and height', async () => {
    await encoder.encode(createMapProject({ width: 1001, height: 603 }));
    const canvas = toBlob.mock.contexts[0] as HTMLCanvasElement;
    expect(canvas.width).toBe(1001);
    expect(canvas.height).toBe(603);
  });

  it('creates image data of width x height, not of columns x rows', async () => {
    await encoder.encode(createMapProject({ width: 1001, height: 603 }));
    expect(createImageData).toHaveBeenCalledTimes(1);
    expect(createImageData.mock.calls[0]).toEqual([1001, 603]);
  });

  it('writes the rendered pixels with putImageData at the origin', async () => {
    const p = project();
    await encoder.encode(p);
    expect(putImageData).toHaveBeenCalledTimes(1);
    const [image, x, y] = putImageData.mock.calls[0];
    expect(image).toBe(images[0]);
    expect(x).toBe(0);
    expect(y).toBe(0);
    expect(image.data.length).toBe(16 * 8 * 4);
    // Pixel (x, y) takes the colour of cell (floor(x / 4), floor(y / 4)); the grid is 4 x 2.
    for (const [px, py] of [[0, 0], [3, 3], [5, 2], [9, 1], [15, 7], [4, 4], [12, 5]]) {
      const cell = Math.floor(py / 4) * 4 + Math.floor(px / 4);
      const expected = [...cellColor(p.terrain[cell], p.biome[cell]), 255];
      const o = (py * 16 + px) * 4;
      expect(Array.from(image.data.slice(o, o + 4)), `pixel ${px},${py}`).toEqual(expected);
    }
  });

  it('does not change the project', async () => {
    const p = project();
    const terrain = Array.from(p.terrain);
    const biome = Array.from(p.biome);
    await encoder.encode(p);
    expect(Array.from(p.terrain)).toEqual(terrain);
    expect(Array.from(p.biome)).toEqual(biome);
    expect(p.width).toBe(16);
    expect(p.height).toBe(8);
  });

  it('rejects with a readable Error when getContext returns null', async () => {
    getContext.mockImplementation(() => null);
    const error = await rejection(encode(project()));
    expect(error.message.length).toBeGreaterThan(0);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with a readable Error when createImageData throws', async () => {
    createImageData.mockImplementation(() => {
      throw new RangeError('Array buffer allocation failed');
    });
    const error = await rejection(encode(project()));
    expect(error.message.length).toBeGreaterThan(0);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with a readable Error when toBlob yields null', async () => {
    toBlob.mockImplementation((callback) => callback(null));
    const error = await rejection(encode(project()));
    expect(error.message.length).toBeGreaterThan(0);
  });

  it('rejects with a readable Error when toBlob throws', async () => {
    toBlob.mockImplementation(() => {
      throw new Error('canvas too large');
    });
    const error = await rejection(encode(project()));
    expect(error.message.length).toBeGreaterThan(0);
  });

  it('can encode again after a failure', async () => {
    toBlob.mockImplementationOnce((callback) => callback(null));
    await rejection(encode(project()));
    const blob = await encoder.encode(project());
    expect(blob).toBe(pngBlob);
  });
});
