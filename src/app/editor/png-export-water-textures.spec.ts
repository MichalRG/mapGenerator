import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { setProjectLayerHidden } from '../map/layers';
import { createMapProject, setProjectBiomeTextures, type MapProject } from '../map/map-project';
import type { MapTexture, ProjectTextures, TextureDrawable } from '../map/textures';
import { setProjectTheme, type MapTheme } from '../map/themes';
import { buildWaterTextureTile, setProjectWaterColors, setProjectWaterTextureRandomise, setProjectWaterTextures } from '../map/water-textures';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';
import type { TextureSource } from './texture-images';
import { TileEncoder } from './tile-encoder';
import { waterTextureCanvas } from './water-texture-tiles';

/**
 * Built-in water textures in every image export: PNG, tiles and SVG all go through drawMapLayers, which
 * makes one repeating pattern per water tile and fills the water area with it. Without the setting no
 * water pattern is made. The canvas context is a recording Proxy.
 */

type CallRecord = [string, ...unknown[]];

const WIDTH = 128;
const HEIGHT = 96;
const PNG_PREFIX = 'data:image/png;base64,';

function islandWithLake(theme: MapTheme, water = true): MapProject {
  const project = createMapProject({ width: WIDTH, height: HEIGHT });
  const { columns } = project;
  for (let row = 4; row < 18; row++) {
    for (let col = 4; col < 22; col++) {
      project.terrain[row * columns + col] = TerrainCode.Land;
      project.biome[row * columns + col] = BiomeCode.Grass;
    }
  }
  for (let row = 9; row < 13; row++) {
    for (let col = 10; col < 14; col++) {
      project.terrain[row * columns + col] = TerrainCode.Water;
      project.biome[row * columns + col] = BiomeCode.None;
    }
  }
  setProjectTheme(project, theme);
  if (water) setProjectWaterTextures(project, { sea: 'waves', water: 'ripples' });
  return project;
}

describe('water textures in the image exports', () => {
  let log: CallRecord[];
  let patterns: Array<{ image: HTMLCanvasElement }>;
  let encoded: HTMLCanvasElement[];
  let puts: Array<{ data: Uint8ClampedArray; width: number }>;
  let nullPatternFor: unknown[];

  beforeEach(() => {
    log = [];
    patterns = [];
    encoded = [];
    puts = [];
    nullPatternFor = [];
    const context = new Proxy({} as Record<PropertyKey, unknown>, {
      get: (_target, key) => {
        if (key === 'createImageData') {
          return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        }
        if (key === 'putImageData') return (image: { data: Uint8ClampedArray; width: number }) => puts.push(image);
        if (key === 'measureText') return () => ({ width: 6 });
        if (key === 'createPattern') {
          return (image: HTMLCanvasElement, repetition: unknown) => {
            log.push(['createPattern', image, repetition]);
            if (nullPatternFor.includes(image)) return null;
            const pattern = { image };
            patterns.push(pattern);
            return pattern;
          };
        }
        return (...args: unknown[]) => {
          log.push([String(key), ...args]);
        };
      },
      set: (_target, key, value) => {
        log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => callback(new Blob(['png'], { type: 'image/png' })));
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      encoded.push(this);
      return PNG_PREFIX + btoa(`${this.width}x${this.height}`);
    } as unknown as HTMLCanvasElement['toDataURL']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The patterns made from the water tiles of the theme (Waves for the sea, Ripples for the lakes). */
  const waterPatterns = (theme: MapTheme): Array<{ image: HTMLCanvasElement }> => {
    const tiles = [waterTextureCanvas(theme, 'sea', 'waves'), waterTextureCanvas(theme, 'water', 'ripples')];
    return patterns.filter((p) => tiles.includes(p.image));
  };

  /** The sea pattern fills the map before the lake pattern, both before the ink outline. */
  function expectWaterDrawn(theme: MapTheme): void {
    const [sea, water] = waterPatterns(theme);
    expect(sea).toBeDefined();
    expect(water).toBeDefined();
    const seaAt = log.findIndex((c) => c[0] === 'set:fillStyle' && c[1] === sea);
    const waterAt = log.findIndex((c) => c[0] === 'set:fillStyle' && c[1] === water);
    expect(seaAt).toBeGreaterThan(-1);
    expect(waterAt).toBeGreaterThan(seaAt);
    expect(log.slice(seaAt).find((c) => c[0] === 'fillRect')).toEqual(['fillRect', 0, 0, WIDTH, HEIGHT]);
    expect(log.findIndex((c, i) => i > waterAt && c[0] === 'stroke')).toBeGreaterThan(waterAt);
  }

  it('Export PNG fills the sea and the lakes with the tiles of the theme', async () => {
    await TestBed.inject(PngEncoder).encode(islandWithLake('parchment-tinted'));
    expectWaterDrawn('parchment-tinted');
    // The tile canvases are cached per theme and may already exist from other specs, so the export is
    // checked against the cached theme tiles rather than against tile pixels written during this test.
    expect(waterPatterns('parchment-tinted').map((p) => p.image)).toEqual([
      waterTextureCanvas('parchment-tinted', 'sea', 'waves'),
      waterTextureCanvas('parchment-tinted', 'water', 'ripples'),
    ]);
  });

  it('draws both water patterns and the biome textures together', async () => {
    const project = islandWithLake('coloured');
    setProjectBiomeTextures(project, true);
    await TestBed.inject(PngEncoder).encode(project);
    expectWaterDrawn('coloured');
    const water = waterPatterns('coloured');
    const biome = patterns.filter((p) => !water.includes(p) && log.some((c) => c[0] === 'set:fillStyle' && c[1] === p));
    expect(biome.length).toBeGreaterThan(0);
  });

  it('rejects with the water message when a water tile gives no pattern', async () => {
    nullPatternFor = [waterTextureCanvas('coloured', 'sea', 'waves')];
    await expect(TestBed.inject(PngEncoder).encode(islandWithLake('coloured'))).rejects.toThrow('the water textures could not be drawn');
  });

  it('Export PNG with only the sea textured fills only the sea pattern, clipped off the Water cells', async () => {
    const project = islandWithLake('coloured', false);
    setProjectWaterTextures(project, { sea: 'waves' });
    await TestBed.inject(PngEncoder).encode(project);
    const [sea, water] = waterPatterns('coloured');
    expect(sea?.image).toBe(waterTextureCanvas('coloured', 'sea', 'waves'));
    expect(water).toBeUndefined();
    const seaAt = log.findIndex((c) => c[0] === 'set:fillStyle' && c[1] === sea);
    expect(seaAt).toBeGreaterThan(-1);
    // Even-odd clip of the map rectangle plus the Water cells (rows 9..12, columns 10..13) before it.
    const before = log.slice(0, seaAt);
    const clip = before.map((c) => c[0]).lastIndexOf('clip');
    expect(before[clip]).toEqual(['clip', 'evenodd']);
    const path = before.slice(before.map((c) => c[0]).lastIndexOf('beginPath'), clip);
    const cell = project.cellSize;
    expect(path.filter((c) => c[0] === 'rect').map((c) => c.slice(1))).toEqual([
      [0, 0, WIDTH, HEIGHT],
      [10 * cell, 9 * cell, 4 * cell, 4 * cell],
    ]);
  });

  it('Export PNG with only the lakes textured fills only the lake pattern', async () => {
    const project = islandWithLake('coloured', false);
    setProjectWaterTextures(project, { water: 'ripples' });
    await TestBed.inject(PngEncoder).encode(project);
    const lake = waterTextureCanvas('coloured', 'water', 'ripples');
    const filled = patterns.filter((p) => log.some((c) => c[0] === 'set:fillStyle' && c[1] === p));
    expect(filled.map((p) => p.image)).toEqual([lake]);
    expect(patterns.some((p) => p.image === waterTextureCanvas('coloured', 'sea', 'waves'))).toBe(false);
  });

  it('makes no water pattern without the setting', async () => {
    await TestBed.inject(PngEncoder).encode(islandWithLake('coloured', false));
    expect(waterPatterns('coloured')).toEqual([]);
  });

  it('makes no water pattern while the Water layer is hidden', async () => {
    const project = islandWithLake('coloured');
    setProjectLayerHidden(project, 'water', true);
    await TestBed.inject(PngEncoder).encode(project);
    expect(waterPatterns('coloured')).toEqual([]);
  });

  it('draws only the imported sea texture when there is one', async () => {
    const project = islandWithLake('parchment');
    const sea: MapTexture = { name: 'Imported', data: 'data:image/png;base64,BBBB' };
    (project as unknown as { textures?: ProjectTextures }).textures = { sea };
    const drawable: TextureDrawable = { image: { name: 'imported' } as unknown as CanvasImageSource, width: 16, height: 16 };
    const source = { load: () => Promise.resolve(drawable) } as unknown as TextureSource;
    await TestBed.inject(PngEncoder).encode(project, undefined, source);
    expect(waterPatterns('parchment')).toEqual([]);
    expect(patterns.map((p) => p.image)).toEqual([drawable.image]);
  });

  it('draws them on every tile of a tiled export', async () => {
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(islandWithLake('coloured'), undefined, undefined, { format: 'png', scale: 1, tileSize: 64 });
    for (const tile of job.grid.tiles) {
      log.length = 0;
      patterns.length = 0;
      await job.encodeTile(tile);
      expectWaterDrawn('coloured');
    }
    job.release();
  });

  it('embeds only the sea tile as an SVG pattern when only the sea is textured', async () => {
    const project = islandWithLake('monochrome', false);
    setProjectWaterTextures(project, { sea: 'waves' });
    const blob = await TestBed.inject(SvgEncoder).encode(project);
    const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
    const href = PNG_PREFIX + btoa('96x96');
    const tilePatterns = Array.from(doc.querySelectorAll('pattern')).filter(
      (p) => p.querySelector('image')?.getAttribute('xlink:href') === href,
    );
    expect(tilePatterns.length).toBe(1);
    expect(doc.querySelector(`[fill="url(#${tilePatterns[0].getAttribute('id')})"]`)).not.toBeNull();
  });

  it('embeds both tiles as SVG patterns and fills the water with them', async () => {
    const blob = await TestBed.inject(SvgEncoder).encode(islandWithLake('monochrome'));
    const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
    const href = PNG_PREFIX + btoa('96x96');
    const tilePatterns = Array.from(doc.querySelectorAll('pattern')).filter(
      (p) => p.querySelector('image')?.getAttribute('xlink:href') === href,
    );
    expect(tilePatterns.length).toBe(2);
    for (const pattern of tilePatterns) {
      expect(doc.querySelector(`[fill="url(#${pattern.getAttribute('id')})"]`)).not.toBeNull();
    }
  });
  describe('randomised', () => {
    const SIZE = { width: WIDTH, height: HEIGHT };
    const randomised = (theme: MapTheme): MapProject => {
      const project = islandWithLake(theme);
      setProjectWaterTextureRandomise(project, { sea: true });
      return project;
    };
    /** The randomised sea tile is as large as the map; the lakes keep their repeating tile. */
    function expectRandomisedSea(theme: MapTheme): void {
      const sea = waterTextureCanvas(theme, 'sea', 'waves', null, SIZE);
      expect([sea.width, sea.height]).toEqual([WIDTH, HEIGHT]);
      const used = (tile: HTMLCanvasElement): boolean => patterns.some((p) => p.image === tile && log.some((c) => c[0] === 'set:fillStyle' && c[1] === p));
      expect(used(sea)).toBe(true);
      expect(used(waterTextureCanvas(theme, 'water', 'ripples'))).toBe(true);
      expect(used(waterTextureCanvas(theme, 'sea', 'waves'))).toBe(false);
    }

    it('Export PNG fills the sea with the map-sized randomised tile', async () => {
      await TestBed.inject(PngEncoder).encode(randomised('parchment'));
      expectRandomisedSea('parchment');
    });

    it('uses the same randomised tile on every tile of a tiled export', async () => {
      const job = await TestBed.inject(TileEncoder).prepareSnapshot(randomised('coloured'), undefined, undefined, { format: 'png', scale: 1, tileSize: 64 });
      for (const tile of job.grid.tiles) {
        log.length = 0;
        patterns.length = 0;
        await job.encodeTile(tile);
        expectRandomisedSea('coloured');
      }
      job.release();
    });

    it('embeds the randomised tile in the SVG export', async () => {
      await TestBed.inject(SvgEncoder).encode(randomised('monochrome'));
      expect(encoded).toContain(waterTextureCanvas('monochrome', 'sea', 'waves', null, SIZE));
      expect(encoded).not.toContain(waterTextureCanvas('monochrome', 'sea', 'waves'));
    });

    it('makes no water pattern when the randomised area has no texture', async () => {
      const project = islandWithLake('coloured', false);
      setProjectWaterTextureRandomise(project, { sea: true, water: true });
      await TestBed.inject(PngEncoder).encode(project);
      expect(log.some((c) => c[0] === 'createPattern' && c[1] instanceof HTMLCanvasElement && (c[1] as HTMLCanvasElement).width === WIDTH)).toBe(false);
      expect(waterPatterns('coloured')).toEqual([]);
    });
  });

  describe('with custom Sea and Lake colours', () => {
    const SEA = '#1e6fa8';
    const LAKE = '#7fc8e0';
    const coloured = (theme: MapTheme): MapProject => {
      const project = islandWithLake(theme);
      setProjectWaterColors(project, { sea: SEA, water: LAKE });
      return project;
    };
    /** The terrain raster was put with the custom Sea colour in its top-left (Sea) pixel. */
    const seaRaster = (): boolean => puts.some((p) => p.width !== 96 && p.data[0] === 30 && p.data[1] === 111 && p.data[2] === 168);

    function expectCustomWater(theme: MapTheme): void {
      // Tile canvases are cached across specs, so check which cached tiles the patterns use.
      const used = (tile: HTMLCanvasElement): boolean => patterns.some((p) => p.image === tile);
      expect(used(waterTextureCanvas(theme, 'sea', 'waves', SEA))).toBe(true);
      expect(used(waterTextureCanvas(theme, 'water', 'ripples', LAKE))).toBe(true);
      expect(used(waterTextureCanvas(theme, 'sea', 'waves'))).toBe(false);
      expect(seaRaster()).toBe(true);
    }

    it('builds the custom-coloured tile canvas from the tile in that colour', () => {
      // A colour no other spec uses, so the tile canvas is built (and its pixels put) in this test.
      const colour = '#3a7d5c';
      waterTextureCanvas('coloured', 'sea', 'stipple', colour);
      const tile = buildWaterTextureTile('coloured', 'sea', 'stipple', colour);
      expect(puts.some((p) => p.width === 96 && p.data.every((v, i) => v === tile.data[i]))).toBe(true);
    });

    it('Export PNG uses them for the raster and the water tiles', async () => {
      await TestBed.inject(PngEncoder).encode(coloured('parchment'));
      expectCustomWater('parchment');
      const sea = waterTextureCanvas('parchment', 'sea', 'waves', SEA);
      expect(log.some((c) => c[0] === 'set:fillStyle' && (c[1] as { image?: unknown })?.image === sea)).toBe(true);
    });

    it('uses them on the tiles of a tiled export', async () => {
      const job = await TestBed.inject(TileEncoder).prepareSnapshot(coloured('coloured'), undefined, undefined, { format: 'png', scale: 1, tileSize: 64 });
      await job.encodeTile(job.grid.tiles[0]);
      expectCustomWater('coloured');
      job.release();
    });

    it('uses them in the SVG export', async () => {
      await TestBed.inject(SvgEncoder).encode(coloured('monochrome'));
      expect(encoded).toContain(waterTextureCanvas('monochrome', 'sea', 'waves', SEA));
      expect(encoded).toContain(waterTextureCanvas('monochrome', 'water', 'ripples', LAKE));
      expect(encoded).not.toContain(waterTextureCanvas('monochrome', 'sea', 'waves'));
      expect(seaRaster()).toBe(true);
    });
  });
});
