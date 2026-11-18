import { createMapProject, type MapProject } from './map-project';
import { greyscaleColor } from './themes';
import {
  MAX_TEXTURE_DIMENSION,
  MAX_TEXTURE_FILE_BYTES,
  TEXTURE_AREAS,
  TEXTURE_AREA_CATALOG,
  greyscalePixels,
  hasProjectTextures,
  inspectTextureDataUrl,
  isMapTexture,
  isTextureArea,
  projectTextures,
  removeProjectTexture,
  setProjectTexture,
  textureContentProblem,
  textureFileIsPng,
  textureSizeOk,
  type MapTexture,
  type ProjectTextures,
} from './textures';

/**
 * A2 T2: the pure texture model. Areas, the texture shape, the file rules, the limits, the project slot
 * helpers (the slot exists only while a texture exists, keys in the order land, sea) and the greyscale
 * conversion used for Monochrome. The slot is read through a cast, because it is new in this slice.
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 8192)));
  }
  return btoa(binary);
}

function pngBytes(total = 16, tag = 0): Uint8Array {
  const bytes = new Uint8Array(total);
  bytes.set(PNG_SIGNATURE);
  bytes[8] = tag;
  return bytes;
}

const pngUrl = (total = 16, tag = 0): string => 'data:image/png;base64,' + base64Of(pngBytes(total, tag));
const svgUrl = (): string =>
  'data:image/svg+xml;base64,' +
  base64Of(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'));

const texture = (name: string, tag = 0): MapTexture => ({ name, data: pngUrl(16, tag) });
const slotOf = (project: MapProject): ProjectTextures | undefined =>
  (project as unknown as { textures?: ProjectTextures }).textures;
const fresh = (): MapProject => createMapProject({ width: 256, height: 256 });

describe('texture areas', () => {
  it('has exactly the areas land, and sea for Sea and Water together, with their labels', () => {
    expect([...TEXTURE_AREAS]).toEqual(['land', 'sea']);
    expect(TEXTURE_AREA_CATALOG.map((e) => [e.id, e.label])).toEqual([
      ['land', 'Land'],
      ['sea', 'Sea and water'],
    ]);
  });

  it('recognises only the two area ids, also for prototype names and non-strings', () => {
    expect(isTextureArea('land')).toBe(true);
    expect(isTextureArea('sea')).toBe(true);
    for (const value of ['', 'water', 'Land', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 5, null, undefined, {}]) {
      expect(isTextureArea(value as never), String(value)).toBe(false);
    }
  });
});

describe('texture file rules', () => {
  it('takes PNG files only, by MIME type or, when the type is empty or generic, by the .png extension', () => {
    expect(textureFileIsPng('a.png', 'image/png')).toBe(true);
    expect(textureFileIsPng('a.PNG', '')).toBe(true);
    expect(textureFileIsPng('a.png', 'application/octet-stream')).toBe(true);
    expect(textureFileIsPng('a.svg', 'image/svg+xml')).toBe(false);
    expect(textureFileIsPng('a.svg', '')).toBe(false);
    expect(textureFileIsPng('a.gif', 'image/gif')).toBe(false);
    expect(textureFileIsPng('a.png', 'text/plain')).toBe(false);
    expect(textureFileIsPng('notes', '')).toBe(false);
  });

  it('checks the PNG signature of the content', () => {
    expect(textureContentProblem(pngBytes())).toBeNull();
    expect(textureContentProblem(new Uint8Array(32))).toBe('the file is not a PNG image');
    expect(textureContentProblem(new Uint8Array([0x89, 0x50]))).toBe('the file is not a PNG image');
    expect(textureContentProblem(new TextEncoder().encode('<svg/>'))).toBe('the file is not a PNG image');
  });

  it('allows decoded sizes of whole pixels from 1 x 1 to 1024 x 1024', () => {
    expect(MAX_TEXTURE_DIMENSION).toBe(1024);
    for (const [w, h] of [
      [1, 1],
      [64, 64],
      [1024, 1024],
      [1024, 1],
      [1, 1024],
    ]) {
      expect(textureSizeOk(w, h), `${w}x${h}`).toBe(true);
    }
    for (const [w, h] of [
      [0, 1],
      [1, 0],
      [1025, 1],
      [1, 1025],
      [-4, 8],
      [1.5, 2],
      [Number.NaN, 8],
      [8, Number.POSITIVE_INFINITY],
    ]) {
      expect(textureSizeOk(w, h), `${w}x${h}`).toBe(false);
    }
  });
});

describe('inspectTextureDataUrl', () => {
  it('accepts a canonical PNG data URL and returns the exact bytes', () => {
    const result = inspectTextureDataUrl(pngUrl(40, 7));
    expect(result.ok).toBe(true);
    if (result.ok) expect([...result.bytes]).toEqual([...pngBytes(40, 7)]);
  });

  it('reports the format reason for anything that is not a canonical PNG base64 data URL, SVG included', () => {
    const bad: unknown[] = [
      svgUrl(),
      'data:image/gif;base64,AAAA',
      'data:image/png,AAAA',
      'http://example.com/a.png',
      'data:image/png;base64,TW!u',
      'data:image/png;base64,TWE',
      'data:image/png;base64,',
      '',
      5,
      null,
      undefined,
    ];
    for (const data of bad) {
      expect(inspectTextureDataUrl(data as never), JSON.stringify(data)).toEqual({ ok: false, reason: 'format' });
    }
  });

  it('reports the size reason above the per-texture byte limit and accepts exactly the limit', () => {
    expect(MAX_TEXTURE_FILE_BYTES).toBe(262144);
    expect(inspectTextureDataUrl(pngUrl(MAX_TEXTURE_FILE_BYTES + 3))).toEqual({ ok: false, reason: 'size' });
    expect(inspectTextureDataUrl(pngUrl(MAX_TEXTURE_FILE_BYTES)).ok).toBe(true);
  });

  it('reports not-png for well-formed data without the PNG signature', () => {
    const data = 'data:image/png;base64,' + base64Of(new Uint8Array(16));
    expect(inspectTextureDataUrl(data)).toEqual({ ok: false, reason: 'not-png' });
  });
});

describe('isMapTexture', () => {
  it('accepts a name of 1 to 100 characters with a PNG data URL', () => {
    expect(isMapTexture({ name: 'Grass', data: pngUrl() })).toBe(true);
    expect(isMapTexture({ name: 'n'.repeat(100), data: pngUrl() })).toBe(true);
  });

  it('rejects other names, other data and values that are not plain texture objects', () => {
    for (const name of ['', 'n'.repeat(101), 5, null, undefined]) {
      expect(isMapTexture({ name, data: pngUrl() } as never), String(name)).toBe(false);
    }
    for (const data of [svgUrl(), 'data:image/gif;base64,AAAA', '', 5, null, undefined]) {
      expect(isMapTexture({ name: 'x', data } as never), String(data)).toBe(false);
    }
    for (const value of [null, undefined, 5, 'x', [], true]) {
      expect(isMapTexture(value as never), String(value)).toBe(false);
    }
  });

  it('reads name and data as own properties only', () => {
    const inherited = Object.create({ name: 'Grass', data: pngUrl() }) as unknown;
    expect(isMapTexture(inherited as never)).toBe(false);
  });
});

describe('the project texture slot', () => {
  it('is absent on a new project and projectTextures gives an empty object', () => {
    const project = fresh();
    expect('textures' in project).toBe(false);
    expect(projectTextures(project)).toEqual({});
    expect(hasProjectTextures(project)).toBe(false);
  });

  it('sets a texture per area and keeps the keys in the order land, sea whatever the order of setting', () => {
    const project = fresh();
    setProjectTexture(project, 'sea', texture('Waves', 1));
    expect(Object.keys(slotOf(project) ?? {})).toEqual(['sea']);
    setProjectTexture(project, 'land', texture('Grass', 2));
    expect(Object.keys(slotOf(project) ?? {})).toEqual(['land', 'sea']);
    expect(projectTextures(project)).toEqual({ land: texture('Grass', 2), sea: texture('Waves', 1) });
    expect(hasProjectTextures(project)).toBe(true);
  });

  it('replaces the texture of an area and leaves the other area alone', () => {
    const project = fresh();
    setProjectTexture(project, 'land', texture('Old', 1));
    setProjectTexture(project, 'sea', texture('Waves', 2));
    setProjectTexture(project, 'land', texture('New', 3));
    expect(projectTextures(project)).toEqual({ land: texture('New', 3), sea: texture('Waves', 2) });
  });

  it('gives a copy from projectTextures, so changing it never changes the project', () => {
    const project = fresh();
    setProjectTexture(project, 'land', texture('Grass', 1));
    const copy = projectTextures(project);
    copy.land = texture('Other', 9);
    delete copy.land;
    expect(projectTextures(project)).toEqual({ land: texture('Grass', 1) });
  });

  it('removes one area, and deletes the slot with the last texture', () => {
    const project = fresh();
    setProjectTexture(project, 'land', texture('Grass', 1));
    setProjectTexture(project, 'sea', texture('Waves', 2));
    expect(removeProjectTexture(project, 'land')).toBe(true);
    expect(projectTextures(project)).toEqual({ sea: texture('Waves', 2) });
    expect(removeProjectTexture(project, 'land')).toBe(false);
    expect(removeProjectTexture(project, 'sea')).toBe(true);
    expect('textures' in project).toBe(false);
    expect(hasProjectTextures(project)).toBe(false);
    expect(removeProjectTexture(project, 'sea')).toBe(false);
  });
});

describe('greyscalePixels', () => {
  const grey = (r: number, g: number, b: number): number => {
    const hex = [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    return parseInt(greyscaleColor(`#${hex}`).slice(1, 3), 16);
  };

  it('turns every pixel into the luminance grey of greyscaleColor and keeps the alpha', () => {
    const pixels = [
      [255, 0, 0, 255],
      [0, 255, 0, 128],
      [0, 0, 255, 0],
      [12, 200, 99, 77],
      [255, 255, 255, 255],
      [0, 0, 0, 10],
    ];
    const data = new Uint8ClampedArray(pixels.flat());
    greyscalePixels(data);
    pixels.forEach(([r, g, b, a], i) => {
      const expected = grey(r, g, b);
      expect([...data.subarray(i * 4, i * 4 + 4)], `pixel ${i}`).toEqual([expected, expected, expected, a]);
    });
  });

  it('converts in place and accepts an empty array', () => {
    const data = new Uint8ClampedArray([200, 100, 50, 255]);
    expect(greyscalePixels(data)).toBeUndefined();
    expect(data[0]).toBe(data[1]);
    expect(data[1]).toBe(data[2]);
    expect(() => greyscalePixels(new Uint8ClampedArray(0))).not.toThrow();
  });
});
