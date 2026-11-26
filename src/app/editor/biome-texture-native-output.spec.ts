import type { BiomeTextureTile } from '../map/biome-textures';
import type { BiomeLook } from '../map/biome-looks';
import type { MapProject } from '../map/map-project';
import type { TextureSource } from './texture-images';

class PixelImage implements ImageData {
  readonly colorSpace = 'srgb' as const;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;

  constructor(
    data: Uint8ClampedArray<ArrayBuffer> | number,
    width: number,
    height?: number,
  ) {
    this.width = typeof data === 'number' ? data : width;
    this.height =
      typeof data === 'number' ? width : (height ?? data.length / (width * 4));
    this.data =
      typeof data === 'number'
        ? new Uint8ClampedArray(this.width * this.height * 4)
        : data;
  }
}

describe('X1 native texture output contracts', () => {
  let images: WeakMap<HTMLCanvasElement, PixelImage>;
  let encoded: Map<string, PixelImage>;
  let unreadable: boolean;
  let oversizedImage: { width: number; height: number; href: string } | null;
  let source: TextureSource;
  let png: { name: string; data: string };
  let imported: HTMLCanvasElement;
  let project: MapProject;
  let biome: typeof import('../map/catalog').BiomeCode.Grass;

  function image(canvas: HTMLCanvasElement): PixelImage {
    let result = images.get(canvas);
    if (
      !result ||
      result.width !== canvas.width ||
      result.height !== canvas.height
    ) {
      result = new PixelImage(canvas.width, canvas.height);
      images.set(canvas, result);
    }
    return result;
  }

  function context(canvas: HTMLCanvasElement) {
    return {
      canvas,
      createImageData: (width: number, height: number) =>
        new PixelImage(width, height),
      putImageData: (pixels: ImageData, x: number, y: number) => {
        const target = image(canvas);
        for (let row = 0; row < pixels.height; row++)
          target.data.set(
            pixels.data.subarray(
              row * pixels.width * 4,
              (row + 1) * pixels.width * 4,
            ),
            ((y + row) * canvas.width + x) * 4,
          );
      },
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        if (unreadable) throw new Error('forced texture readback failure');
        expect([width, height]).toEqual([canvas.width, canvas.height]);
        const pixels = image(canvas);
        return new PixelImage(pixels.data.slice(), width, height);
      },
      drawImage: (drawable: HTMLCanvasElement, x: number, y: number) => {
        const pixels = image(drawable);
        context(canvas).putImageData(pixels, x, y);
      },
      measureText: () => ({ width: 0 }),
    };
  }

  beforeEach(async () => {
    vi.resetModules();
    images = new WeakMap();
    encoded = new Map();
    unreadable = false;
    oversizedImage = null;
    vi.stubGlobal('ImageData', PixelImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return context(this) as unknown as CanvasRenderingContext2D;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        const pixels = image(this);
        const href =
          oversizedImage &&
          this.width === oversizedImage.width &&
          this.height === oversizedImage.height
            ? oversizedImage.href
            : 'data:image/png;base64,' + btoa(`recorded image ${encoded.size}`);
        encoded.set(href, pixels);
        return href;
      },
    );
    const { BiomeCode, TerrainCode } = await import('../map/catalog');
    const { createMapProject } = await import('../map/map-project');
    const { buildBiomeTextureTiles } = await import('../map/biome-textures');
    biome = BiomeCode.Grass;
    project = createMapProject({ width: 129, height: 129 });
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(biome);
    project.settings.biomeTextures = true;
    const grass = buildBiomeTextureTiles('coloured').get(biome)!;
    imported = document.createElement('canvas');
    imported.width = grass.width * 2 + 1;
    imported.height = Math.floor(grass.height / 2) - 1;
    const pixels = image(imported);
    for (let y = 0; y < imported.height; y++)
      for (let x = 0; x < imported.width; x++)
        pixels.data.set(
          [
            x % 5 < 2 ? 31 : 211,
            y % 7 < 3 ? 47 : 193,
            ((x * 73) ^ (y * 151)) & 255,
            255,
          ],
          (y * imported.width + x) * 4,
        );
    png = {
      name: 'Retained original PNG',
      data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
    };
    source = {
      load: async () => ({
        image: imported,
        width: imported.width,
        height: imported.height,
      }),
    };
    choice({ mode: 'png', png, builtInVariant: 2, randomiseTexture: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  function choice(look: BiomeLook): void {
    project.settings.biomeLooks = { [biome]: look };
  }

  async function prepared(): Promise<BiomeTextureTile> {
    const { loadBiomeLooks } = await import('./biome-texture-drawing');
    const result = await loadBiomeLooks(project, 'coloured', source);
    const tile = result.tiles.get(biome);
    expect(tile).toBeDefined();
    return image(tile!);
  }

  it('X1 SVG randomised PNG patterns expose one source pixel per map unit on both axes', async () => {
    const { SvgEncoder } = await import('./svg-encoder');
    const blob = await new SvgEncoder().encode(project, undefined, source);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    const used = Array.from(xml.querySelectorAll('pattern')).filter((pattern) =>
      Array.from(xml.querySelectorAll('[fill]')).some(
        (element) => element.getAttribute('fill') === `url(#${pattern.id})`,
      ),
    );
    expect(used.length).toBeGreaterThan(0);
    for (const pattern of used) {
      const picture = pattern.querySelector('image');
      expect(picture).not.toBeNull();
      const pixels = encoded.get(
        picture!.getAttribute('xlink:href') ??
          picture!.getAttribute('href') ??
          '',
      );
      expect(pixels).toBeDefined();
      expect(
        Number(pattern.getAttribute('width')),
        'horizontal native pixel spacing',
      ).toBe(pixels!.width);
      expect(
        Number(pattern.getAttribute('height')),
        'vertical native pixel spacing',
      ).toBe(pixels!.height);
    }
  });

  it('X1 disabling randomisation restores the selected native PNG and built-in variant while off and Manual keep precedence', async () => {
    const { buildBiomeTextureTiles } = await import('../map/biome-textures');
    const { loadBiomeLooks } = await import('./biome-texture-drawing');
    const randomised = await prepared();
    expect(randomised.data).not.toEqual(image(imported).data);
    choice({ mode: 'png', png, builtInVariant: 2 });
    expect(await prepared()).toEqual(image(imported));
    choice({ mode: 'built-in', builtInVariant: 2, randomiseTexture: true });
    await prepared();
    choice({ mode: 'built-in', builtInVariant: 2 });
    const restored = await prepared();
    const native = buildBiomeTextureTiles('coloured', 2).get(biome)!;
    expect([restored.width, restored.height]).toEqual([
      native.width,
      native.height,
    ]);
    expect(restored.data).toEqual(native.data);
    for (const theme of ['parchment', 'monochrome', 'coloured'] as const) {
      const themed = await loadBiomeLooks(project, theme, source);
      const tile = themed.tiles.get(biome);
      expect(tile).toBeDefined();
      expect(image(tile!).data).toEqual(
        buildBiomeTextureTiles(theme, 2).get(biome)!.data,
      );
    }
    delete project.settings.biomeTextures;
    const off = await loadBiomeLooks(project, 'coloured', source);
    expect(off.tiles.has(biome)).toBe(false);
    choice({ mode: 'manual', color: '#123456', randomiseTexture: true });
    for (const enabled of [false, true]) {
      if (enabled) project.settings.biomeTextures = true;
      else delete project.settings.biomeTextures;
      const manual = await loadBiomeLooks(project, 'coloured', source);
      expect(manual.colors.get(biome)).toBe('#123456');
      expect(manual.tiles.has(biome)).toBe(false);
    }
  });

  it('X1 preparing a saved randomised PNG retains its original file fields and rejects malformed preferences', async () => {
    const { serializeProject, parseProjectFile } =
      await import('../map/project-file');
    const before = serializeProject(project);
    await prepared();
    expect(serializeProject(project)).toBe(before);
    const opened = parseProjectFile(before);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    expect(serializeProject(opened.project)).toBe(before);
    expect(opened.project.settings.biomeLooks?.[biome]).toEqual({
      mode: 'png',
      png,
      builtInVariant: 2,
      randomiseTexture: true,
    });
    for (const malformed of [
      { mode: 'png', png, builtInVariant: 4 },
      { mode: 'png', png, randomiseTexture: 'yes' },
      { mode: 'png', png: { ...png, data: 'data:image/png;base64,AAAA' } },
    ]) {
      const file = JSON.parse(before);
      file.settings.biomeLooks[biome] = malformed;
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('settings.biomeLooks');
    }
  });

  it('X1 randomised pixel read failures remain visible live and reject PNG tiles and SVG', async () => {
    const { EditorStore } = await import('./editor-store');
    const { BiomeTextureCanvas } = await import('./biome-texture-canvas');
    const { drawVisibleCoastline } = await import('../map/coastline-render');
    const { PngEncoder, snapshotProject } = await import('./png-export');
    const { TileEncoder } = await import('./tile-encoder');
    const { SvgEncoder } = await import('./svg-encoder');
    const { EXPORT_TILE_SIZES } = await import('../map/export-tile-choices');
    const store = new EditorStore();
    store.loadProject(project);
    // Warm lazy source tiles before making readback fail, not canvas allocation or PNG loading.
    await prepared();
    unreadable = true;
    await expect(
      new PngEncoder().encode(project, undefined, source),
    ).rejects.toThrow(/biome textures could not be prepared/);
    await expect(
      new TileEncoder().prepareSnapshot(
        snapshotProject(project),
        undefined,
        source,
        {
          format: 'png',
          scale: 1,
          tileSize: EXPORT_TILE_SIZES[0],
        },
      ),
    ).rejects.toThrow(/biome textures could not be prepared/);
    await expect(
      new SvgEncoder().encode(project, undefined, source),
    ).rejects.toThrow(/biome textures could not be prepared/);
    let alive = true;
    const live = new BiomeTextureCanvas(
      store,
      () => alive,
      () => {},
      drawVisibleCoastline,
      source,
    );
    live.sync();
    try {
      await vi.waitFor(() =>
        expect(store.canvasMessage()).toMatch(
          /biome textures could not be prepared/i,
        ),
      );
    } finally {
      alive = false;
      store.setGenerationClient(null);
    }
  });

  it('X1 an oversized prepared biome image rejects SVG with the existing size error rather than a partial blob', async () => {
    const { SvgEncoder } = await import('./svg-encoder');
    const { MAX_SVG_EXPORT_BYTES, SVG_TOO_LARGE } =
      await import('../map/svg-export');
    // Exercise the embedded biome image limit, not a large path or raster image.
    expect(image(imported).data.length).toBeLessThan(MAX_SVG_EXPORT_BYTES);
    const tile = await prepared();
    oversizedImage = {
      width: tile.width,
      height: tile.height,
      href:
        'data:image/png;base64,' +
        'A'.repeat(4 * Math.ceil(MAX_SVG_EXPORT_BYTES / 3)),
    };
    await expect(
      new SvgEncoder().encode(project, undefined, source),
    ).rejects.toThrow(SVG_TOO_LARGE);
  });
});
