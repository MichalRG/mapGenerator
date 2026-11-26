import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { renderMapImage } from '../map/raster-renderer';
import { mapThemePalette, setProjectTheme } from '../map/themes';
import type { TextureSource } from './texture-images';
import { EditorStore } from './editor-store';

type Coord = readonly [number, number];
type Rgba = readonly [number, number, number, number];
type Sample = (p: Coord) => Rgba;
type Polygon = Coord[];
const clear: Rgba = [0, 0, 0, 0];
const png = {
  name: 'Asymmetric transparent source',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};
const rgb = (hex: string): Rgba => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  255,
];
function blend(a: Rgba, b: Rgba, opacity = 1): Rgba {
  const alpha = (b[3] / 255) * opacity,
    previous = a[3] / 255;
  const total = alpha + previous * (1 - alpha);
  return total
    ? [
        (b[0] * alpha + a[0] * previous * (1 - alpha)) / total,
        (b[1] * alpha + a[1] * previous * (1 - alpha)) / total,
        (b[2] * alpha + a[2] * previous * (1 - alpha)) / total,
        total * 255,
      ]
    : clear;
}
function same(actual: Rgba, expected: Rgba): void {
  expect(
    Math.max(...actual.map((v, i) => Math.abs(v - expected[i]))),
    `${actual} versus ${expected}`,
  ).toBeLessThanOrEqual(2);
}
function contains(rings: readonly Polygon[], [x, y]: Coord): boolean {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
  return inside;
}
const rectangle = (x: number, y: number, w: number, h: number): Polygon => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
interface Pattern {
  image: HTMLCanvasElement;
  sample: Sample;
  sx: number;
  sy: number;
  setTransform(matrix: { a?: number; d?: number }): void;
}
const records = new WeakMap<HTMLCanvasElement, Recorder>();

// This models Canvas 2D storage and clipping, not map coverage or texture generation.
class Recorder {
  private operations: ((p: Coord, previous: Rgba) => Rgba)[] = [];
  private rings: Polygon[] = [];
  private state = {
    x: 0,
    y: 0,
    sx: 1,
    sy: 1,
    style: '#000000' as unknown,
    alpha: 1,
    op: 'source-over',
    clips: [] as ((p: Coord) => boolean)[],
  };
  private stack: (typeof this.state)[] = [];
  readonly patterns: Pattern[] = [];
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly fail: () => boolean,
  ) {}
  freeze(): Sample {
    const operations = this.operations.slice(),
      width = this.canvas.width,
      height = this.canvas.height;
    return (p) =>
      p[0] < 0 || p[1] < 0 || p[0] >= width || p[1] >= height
        ? clear
        : operations.reduce((old, draw) => draw(p, old), clear);
  }
  private style(): Sample {
    if (typeof this.state.style === 'string') {
      const color = this.state.style;
      return () => (/^#[0-9a-f]{6}$/i.test(color) ? rgb(color) : clear);
    }
    const pattern = this.state.style as Pattern;
    return ([x, y]) =>
      pattern.sample([
        (((x / pattern.sx) % pattern.image.width) + pattern.image.width) %
          pattern.image.width,
        (((y / pattern.sy) % pattern.image.height) + pattern.image.height) %
          pattern.image.height,
      ]);
  }
  private paint(rings: Polygon[], sample: Sample, replace = false): void {
    const state = { ...this.state, clips: this.state.clips.slice() };
    this.operations.push((point, old) => {
      const local: Coord = [
        (point[0] - state.x) / state.sx,
        (point[1] - state.y) / state.sy,
      ];
      if (!contains(rings, local) || !state.clips.every((clip) => clip(point)))
        return old;
      const color = sample(local);
      if (replace) return color;
      if (state.op === 'destination-in')
        return [old[0], old[1], old[2], (old[3] * color[3]) / 255];
      if (state.op === 'destination-out')
        return [old[0], old[1], old[2], old[3] * (1 - color[3] / 255)];
      return blend(old, color, state.alpha);
    });
  }
  context(): CanvasRenderingContext2D {
    const context: Record<string, unknown> = {
      canvas: this.canvas,
      save: () =>
        this.stack.push({ ...this.state, clips: this.state.clips.slice() }),
      restore: () => {
        const state = this.stack.pop();
        if (state) this.state = state;
      },
      beginPath: () => {
        this.rings = [];
      },
      moveTo: (x: number, y: number) => this.rings.push([[x, y]]),
      lineTo: (x: number, y: number) => this.rings.at(-1)?.push([x, y]),
      closePath() {},
      rect: (x: number, y: number, w: number, h: number) =>
        this.rings.push(rectangle(x, y, w, h)),
      clip: () => {
        const rings = this.rings.map((r) => r.slice()),
          state = { ...this.state };
        this.state.clips.push((p) =>
          contains(rings, [
            (p[0] - state.x) / state.sx,
            (p[1] - state.y) / state.sy,
          ]),
        );
      },
      fill: () =>
        this.paint(
          this.rings.map((r) => r.slice()),
          this.style(),
        ),
      fillRect: (x: number, y: number, w: number, h: number) =>
        this.paint([rectangle(x, y, w, h)], this.style()),
      clearRect: (x: number, y: number, w: number, h: number) =>
        this.paint([rectangle(x, y, w, h)], () => clear, true),
      translate: (x: number, y: number) => {
        this.state.x += x * this.state.sx;
        this.state.y += y * this.state.sy;
      },
      scale: (x: number, y: number) => {
        this.state.sx *= x;
        this.state.sy *= y;
      },
      createImageData: (width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
        colorSpace: 'srgb',
      }),
      getImageData: (x: number, y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4),
          sample = this.freeze();
        for (let row = 0; row < height; row++)
          for (let col = 0; col < width; col++)
            data.set(
              sample([x + col + 0.5, y + row + 0.5]),
              (row * width + col) * 4,
            );
        return { width, height, data, colorSpace: 'srgb' };
      },
      putImageData: (image: ImageData, x: number, y: number) => {
        const data = image.data.slice(),
          width = image.width,
          height = image.height;
        // Transparent bytes replace previous pixels, as required by putImageData.
        this.operations.push(([px, py], previous) => {
          const col = Math.floor(px - x),
            row = Math.floor(py - y);
          if (col < 0 || row < 0 || col >= width || row >= height)
            return previous;
          const i = (row * width + col) * 4;
          return [data[i], data[i + 1], data[i + 2], data[i + 3]];
        });
      },
      drawImage: (
        image: HTMLCanvasElement,
        x: number,
        y: number,
        w = image.width,
        h = image.height,
      ) => {
        const sample = record(image).freeze(),
          width = image.width,
          height = image.height;
        this.paint([rectangle(x, y, w, h)], ([px, py]) =>
          sample([((px - x) * width) / w, ((py - y) * height) / h]),
        );
      },
      createPattern: (image: HTMLCanvasElement) => {
        if (this.fail()) return null;
        const pattern: Pattern = {
          image,
          sample: record(image).freeze(),
          sx: 1,
          sy: 1,
          setTransform(matrix) {
            this.sx = matrix.a ?? 1;
            this.sy = matrix.d ?? 1;
          },
        };
        this.patterns.push(pattern);
        return pattern;
      },
      measureText: (text: string) => ({ width: text.length * 8 }),
      getLineDash: () => [],
      stroke() {},
      strokeRect() {},
      setLineDash() {},
    };
    return new Proxy(context, {
      get: (target, key) => {
        if (key === 'fillStyle') return this.state.style;
        if (key === 'globalAlpha') return this.state.alpha;
        if (key === 'globalCompositeOperation') return this.state.op;
        return target[String(key)];
      },
      set: (target, key, value) => {
        if (key === 'fillStyle') this.state.style = value;
        else if (key === 'globalAlpha') this.state.alpha = Number(value);
        else if (key === 'globalCompositeOperation')
          this.state.op = String(value);
        else target[String(key)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }
}
let patternFailure = false;
function record(canvas: HTMLCanvasElement): Recorder {
  let recorder = records.get(canvas);
  if (!recorder) {
    recorder = new Recorder(canvas, () => patternFailure);
    records.set(canvas, recorder);
  }
  return recorder;
}
function canvas(width: number, height: number): HTMLCanvasElement {
  const result = document.createElement('canvas');
  result.width = width;
  result.height = height;
  return result;
}
function land(width = 129, height = 129, mixed = false): MapProject {
  const project = createMapProject({ width, height });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Forest);
  if (mixed)
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++) {
        const i = row * project.columns + col;
        if (col < 3 || row < 3) {
          project.terrain[i] = TerrainCode.Sea;
          project.biome[i] = BiomeCode.None;
        } else if (col > project.columns / 2)
          project.biome[i] = BiomeCode.Grass;
        if (col >= 20 && col <= 23 && row >= 20 && row <= 23)
          project.terrain[i] = TerrainCode.Water;
      }
  project.settings.biomeTextures = true;
  return project;
}
function looks(project: MapProject, look: Record<string, unknown>): void {
  Object.assign(project.settings, { biomeLooks: { [BiomeCode.Forest]: look } });
}
const blobText = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(blob);
  });

describe('T3 shared texture output', () => {
  let source: TextureSource;
  let image: HTMLCanvasElement;
  let outputs: Sample[];
  let urls: Map<string, { sample: Sample; width: number; height: number }>;
  beforeEach(() => {
    vi.resetModules();
    patternFailure = false;
    outputs = [];
    urls = new Map();
    vi.stubGlobal(
      'ImageData',
      class RecordedImageData {
        readonly width: number;
        readonly height: number;
        readonly data: Uint8ClampedArray;
        readonly colorSpace = 'srgb';
        constructor(
          dataOrWidth: Uint8ClampedArray | number,
          widthOrHeight: number,
          height?: number,
        ) {
          this.width =
            typeof dataOrWidth === 'number' ? dataOrWidth : widthOrHeight;
          this.height =
            typeof dataOrWidth === 'number'
              ? widthOrHeight
              : (height ?? dataOrWidth.length / (4 * widthOrHeight));
          this.data =
            typeof dataOrWidth === 'number'
              ? new Uint8ClampedArray(this.width * this.height * 4)
              : dataOrWidth;
        }
      },
    );
    vi.stubGlobal(
      'DOMMatrix',
      class RecordedMatrix {
        a = 1;
        b = 0;
        c = 0;
        d = 1;
        e = 0;
        f = 0;
        constructor(init?: number[]) {
          if (init) [this.a, this.b, this.c, this.d, this.e, this.f] = init;
        }
        scaleSelf(x: number, y = x): this {
          this.a *= x;
          this.b *= x;
          this.c *= y;
          this.d *= y;
          return this;
        }
        scale(x: number, y = x): RecordedMatrix {
          return new RecordedMatrix([
            this.a,
            this.b,
            this.c,
            this.d,
            this.e,
            this.f,
          ]).scaleSelf(x, y);
        }
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return record(this).context();
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        outputs.push(record(this).freeze());
        callback(new Blob(['recorded PNG'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        const url = `data:image/png;base64,${btoa(`t3-${urls.size}`)}`;
        urls.set(url, {
          sample: record(this).freeze(),
          width: this.width,
          height: this.height,
        });
        return url;
      },
    );
    image = canvas(31, 17);
    const ctx = record(image).context(),
      bytes = ctx.createImageData(image.width, image.height);
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++)
        bytes.data.set(
          x < 10 && y < 8
            ? [0, 0, 0, 0]
            : x < 20
              ? [210, 30, 70, 128]
              : [40, 180, 90, 255],
          (y * image.width + x) * 4,
        );
    ctx.putImageData(bytes, 0, 0);
    source = {
      load: async () => ({ image, width: image.width, height: image.height }),
    };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function pngOutput(project: MapProject): Promise<Sample> {
    const { PngEncoder } = await import('./png-export');
    await new PngEncoder().encode(project, undefined, source);
    expect(outputs.length).toBeGreaterThan(0);
    return outputs.at(-1)!;
  }
  function varies(sample: Sample, period: Coord): boolean {
    for (let y = 24.5; y < 100; y += 7)
      for (let x = 24.5; x < 100; x += 7)
        if (
          sample([x, y]).some(
            (v, i) =>
              Math.abs(v - sample([x + period[0], y + period[1]])[i]) > 2,
          )
        )
          return true;
    return false;
  }
  async function live(project: MapProject): Promise<Sample> {
    const { BiomeTextureCanvas } = await import('./biome-texture-canvas');
    const { drawVisibleCoastline } = await import('../map/coastline-render');
    const store = new EditorStore();
    store.loadProject(project);
    let redraws = 0;
    const controller = new BiomeTextureCanvas(
      store,
      () => true,
      () => {
        redraws++;
      },
      drawVisibleCoastline,
      source,
    );
    controller.sync();
    await vi.waitFor(() => expect(redraws).toBeGreaterThan(0));
    const surface = canvas(project.width, project.height),
      ctx = record(surface).context();
    const pixels = ctx.createImageData(project.width, project.height);
    renderMapImage(project, pixels, store.theme());
    ctx.putImageData(pixels, 0, 0);
    expect(
      controller.draw(
        ctx,
        ctx,
        buildCoastline(project),
        null,
        null,
        undefined,
        null,
        false,
      ),
    ).toBe(true);
    return record(surface).freeze();
  }

  it('T3 unrandomised legacy PNGs retain native alpha scale and phase through live PNG tiles and SVG', async () => {
    const tileSize = EXPORT_TILE_SIZES[0];
    const project = land(tileSize + 133, 129);
    looks(project, { mode: 'png', png });
    const points: Coord[] = [
      [34.5, 54.5],
      [tileSize - 5.5, 54.5],
      [tileSize + 5.5, 54.5],
    ];
    const expected = (p: Coord) =>
      blend(
        rgb(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
        record(image).freeze()([p[0] % image.width, p[1] % image.height]),
      );
    const full = await pngOutput(project),
      displayed = await live(project);
    for (const point of points) {
      same(full(point), expected(point));
      same(displayed(point), expected(point));
    }
    const { TileEncoder } = await import('./tile-encoder');
    const { snapshotProject } = await import('./png-export');
    const job = await new TileEncoder().prepareSnapshot(
      snapshotProject(project),
      undefined,
      source,
      { format: 'png', scale: 1, tileSize },
    );
    try {
      expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, tileSize]);
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        for (const point of points.filter(
          ([x]) => x >= tile.x && x < tile.x + tile.width,
        ))
          same(outputs.at(-1)!([point[0] - tile.x, point[1]]), expected(point));
      }
    } finally {
      job.release();
    }
    const { SvgEncoder } = await import('./svg-encoder');
    const xml = new DOMParser().parseFromString(
      await blobText(await new SvgEncoder().encode(project, undefined, source)),
      'image/svg+xml',
    );
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(
      Array.from(xml.querySelectorAll('pattern')).some((pattern) => {
        const embedded = pattern.querySelector('image');
        const encoded = urls.get(
          embedded?.getAttribute('href') ??
            embedded?.getAttribute('xlink:href') ??
            '',
        );
        return (
          encoded &&
          Number(pattern.getAttribute('width')) === image.width &&
          Number(pattern.getAttribute('height')) === image.height &&
          points.every((point) => {
            const sample = blend(
              rgb(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
              encoded.sample([point[0] % image.width, point[1] % image.height]),
            );
            return sample.every(
              (v, i) => Math.abs(v - expected(point)[i]) <= 2,
            );
          })
        );
      }),
    ).toBe(true);
  }, 60000);

  it('T3 variants and randomised built-in or PNG looks keep map-space output phase coverage and toggle precedence', async () => {
    const { buildBiomeTextureTiles } = await import('../map/biome-textures');
    const builtIn = buildBiomeTextureTiles('coloured').get(BiomeCode.Forest)!;
    const tileSize = EXPORT_TILE_SIZES[0];
    expect(tileSize % builtIn.width).not.toBe(0);
    expect(tileSize % image.width).not.toBe(0);
    const { snapshotProject } = await import('./png-export');
    const { TileEncoder } = await import('./tile-encoder');
    const { SvgEncoder } = await import('./svg-encoder');
    for (const mode of ['built-in', 'png'] as const) {
      const project = land(
        tileSize + 133,
        Math.max(builtIn.height, image.height) * 3 + 129,
      );
      const choice = {
        mode,
        builtInVariant: 1,
        ...(mode === 'png' ? { png } : {}),
      };
      looks(project, choice);
      const native = await pngOutput(project);
      const period: Coord =
        mode === 'png'
          ? [image.width, image.height]
          : [builtIn.width, builtIn.height];
      expect(
        varies(native, period),
        'randomisation off retains native repeat',
      ).toBe(false);
      looks(project, { ...choice, randomiseTexture: true });
      const enabled = await pngOutput(project);
      expect(
        varies(enabled, period),
        `${mode}: randomisation must break the short repeat`,
      ).toBe(true);
      const points: Coord[] = [
        [34.5, 54.5],
        [tileSize - 5.5, 54.5],
        [tileSize + 5.5, 54.5],
        [project.width - 1.5, 54.5],
      ];
      const liveSample = await live(project);
      for (const point of points) same(liveSample(point), enabled(point));
      const parsed = parseProjectFile(serializeProject(project));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      const reopened = await pngOutput(parsed.project);
      const job = await new TileEncoder().prepareSnapshot(
        snapshotProject(project),
        undefined,
        source,
        { format: 'png', scale: 1, tileSize },
      );
      try {
        expect(job.grid.tiles.map((t) => t.x)).toEqual([0, tileSize]);
        for (const tile of [...job.grid.tiles].reverse()) {
          await job.encodeTile(tile);
          const sample = outputs.at(-1)!;
          for (const p of points.filter(
            ([x]) => x >= tile.x && x < tile.x + tile.width,
          )) {
            same(sample([p[0] - tile.x, p[1] - tile.y]), enabled(p));
            same(reopened(p), enabled(p));
          }
        }
      } finally {
        job.release();
      }
      const xml = new DOMParser().parseFromString(
        await blobText(
          await new SvgEncoder().encode(project, undefined, source),
        ),
        'image/svg+xml',
      );
      expect(xml.querySelector('parsererror')).toBeNull();
      const patterns = Array.from(xml.querySelectorAll('pattern'));
      expect(patterns.length).toBeGreaterThan(0);
      const reproduced = patterns.some((pattern) => {
        const reference = `url(#${pattern.getAttribute('id')})`;
        if (
          !Array.from(xml.querySelectorAll('[fill]')).some(
            (element) => element.getAttribute('fill') === reference,
          )
        )
          return false;
        const embedded = pattern.querySelector('image');
        const href =
          embedded?.getAttribute('href') ??
          embedded?.getAttribute('xlink:href') ??
          '';
        const encoded = urls.get(href);
        if (!encoded) return false;
        const width = Number(pattern.getAttribute('width')),
          height = Number(pattern.getAttribute('height'));
        if (!(width > period[0] && height > period[1])) return false;
        return points.every(([x, y]) => {
          const pixel = encoded.sample([
            ((x % width) * encoded.width) / width,
            ((y % height) * encoded.height) / height,
          ]);
          const expected =
            mode === 'png'
              ? blend(
                  rgb(
                    mapThemePalette('coloured').biomeColors[BiomeCode.Forest],
                  ),
                  pixel,
                )
              : pixel;
          return (
            Math.max(
              ...expected.map((v, i) => Math.abs(v - enabled([x, y])[i])),
            ) <= 2
          );
        });
      });
      expect(
        reproduced,
        'self-contained SVG uses the same logical repeat and map origin',
      ).toBe(true);
      delete project.settings.biomeTextures;
      const off = await pngOutput(project);
      same(
        off(points[0]),
        rgb(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
      );
      project.settings.biomeTextures = true;
      const restored = await pngOutput(project);
      for (const p of points) same(restored(p), enabled(p));
    }
    const mixed = land(129, 129, true);
    const beforeTerrain = mixed.terrain.slice(),
      beforeBiomes = mixed.biome.slice();
    looks(mixed, { mode: 'built-in', builtInVariant: 1 });
    const first = await pngOutput(mixed);
    looks(mixed, { mode: 'built-in', builtInVariant: 3 });
    const third = await pngOutput(mixed);
    const buildVariant: (
      theme: 'coloured',
      variant?: 1 | 2 | 3,
    ) => ReturnType<typeof buildBiomeTextureTiles> = buildBiomeTextureTiles;
    const selected = buildVariant('coloured', 3).get(BiomeCode.Forest)!;
    let variantChanged = false;
    for (let y = 24.5; y < 56; y += 3)
      for (let x = 24.5; x < 56; x += 3) {
        const i =
          ((Math.floor(y) % selected.height) * selected.width +
            (Math.floor(x) % selected.width)) *
          4;
        same(third([x, y]), [
          selected.data[i],
          selected.data[i + 1],
          selected.data[i + 2],
          selected.data[i + 3],
        ]);
        variantChanged ||= third([x, y]).some(
          (v, c) => Math.abs(v - first([x, y])[c]) > 2,
        );
      }
    expect(
      variantChanged,
      'selecting the swatch alone restyles existing Forest',
    ).toBe(true);
    same(third([106.5, 34.5]), first([106.5, 34.5]));
    looks(mixed, {
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    const changed = await pngOutput(mixed);
    same(changed([106.5, 34.5]), first([106.5, 34.5]));
    same(
      changed([2.5, 2.5]),
      rgb(mapThemePalette('coloured').terrainColors[TerrainCode.Sea]),
    );
    same(
      changed([86.5, 86.5]),
      rgb(mapThemePalette('coloured').terrainColors[TerrainCode.Water]),
    );
    same(changed([mixed.width + 0.5, 54.5]), clear);
    same(changed([-0.5, 54.5]), clear);
    expect(mixed.terrain).toEqual(beforeTerrain);
    expect(mixed.biome).toEqual(beforeBiomes);
    const paintStore = new EditorStore();
    paintStore.loadProject(mixed);
    paintStore.selectTool('forest');
    paintStore.setBrushRadius(mixed.cellSize * 2);
    paintStore.beginStroke({ x: 106, y: 34 });
    paintStore.endStroke();
    const newlyPainted = await pngOutput(mixed);
    const uniform = land(mixed.width, mixed.height);
    looks(uniform, {
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    same(
      newlyPainted([106.5, 34.5]),
      (await pngOutput(uniform))([106.5, 34.5]),
    );
    const uniformSample = await pngOutput(uniform);
    expect(buildCoastline(mixed).biomes?.regions.length).toBeGreaterThan(1);
    const fringeProject = land(129, 129, true);
    for (let i = 0; i < fringeProject.biome.length; i++)
      if (fringeProject.terrain[i] === TerrainCode.Land)
        fringeProject.biome[i] = BiomeCode.Forest;
    looks(fringeProject, {
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    const geometry = buildCoastline(fringeProject);
    const fringe = geometry.fringe.find(
      (cell) => cell.side === 'inside' && cell.col === 20 && cell.row === 20,
    );
    expect(
      fringe,
      'a non-Land cell contains part of the smoothed land fringe',
    ).toBeDefined();
    const rings = geometry.fillRings.map((ring) =>
      Array.from({ length: ring.length / 2 }, (_, i): Coord => [
        ring[i * 2],
        ring[i * 2 + 1],
      ]),
    );
    const fringePoints: Coord[] = [];
    for (const x of [0.125, 0.375, 0.625, 0.875])
      for (const y of [0.125, 0.375, 0.625, 0.875]) {
        const point: Coord = [
          fringe!.x + x * fringe!.width,
          fringe!.y + y * fringe!.height,
        ];
        if (contains(rings, point)) fringePoints.push(point);
      }
    expect(fringePoints.length).toBeGreaterThan(0);
    const { loadBiomeLooks, biomeLookDrawing } =
      await import('./biome-texture-drawing');
    const prepared = biomeLookDrawing(
      fringeProject,
      await loadBiomeLooks(fringeProject, 'coloured', source),
      false,
    );
    const fringeCanvas = canvas(fringeProject.width, fringeProject.height),
      fringeContext = record(fringeCanvas).context();
    // Sample coverage without the outline that normally obscures this narrow inside fringe.
    prepared.coverage
      .paint(fringeContext, prepared.tiles, geometry, false, prepared.selective)
      .draw(fringeContext);
    for (const point of fringePoints)
      same(record(fringeCanvas).freeze()(point), uniformSample(point));
    const { countBiomeBorderCells, MAX_BIOME_BORDER_CELLS } =
      await import('../map/biome-borders');
    const side = Math.floor(Math.sqrt(MAX_BIOME_BORDER_CELLS)) + 2;
    const capped = land(side * mixed.cellSize, side * mixed.cellSize);
    for (let row = 0; row < capped.rows; row++)
      for (let col = 0; col < capped.columns; col++)
        if ((row + col) % 2)
          capped.biome[row * capped.columns + col] = BiomeCode.Grass;
    looks(capped, {
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    expect(countBiomeBorderCells(capped)).toBeGreaterThan(
      MAX_BIOME_BORDER_CELLS,
    );
    expect(buildCoastline(capped).biomes?.regions.length ?? 0).toBe(0);
    const fallback = await pngOutput(capped);
    const forestPoint: Coord = [
      10 * capped.cellSize + capped.cellSize / 2,
      10 * capped.cellSize + capped.cellSize / 2,
    ];
    const grassPoint: Coord = [
      11 * capped.cellSize + capped.cellSize / 2,
      forestPoint[1],
    ];
    same(fallback(forestPoint), uniformSample(forestPoint));
    const grass = buildBiomeTextureTiles('coloured').get(BiomeCode.Grass)!;
    const offset =
      ((Math.floor(grassPoint[1]) % grass.height) * grass.width +
        (Math.floor(grassPoint[0]) % grass.width)) *
      4;
    same(fallback(grassPoint), [
      grass.data[offset],
      grass.data[offset + 1],
      grass.data[offset + 2],
      grass.data[offset + 3],
    ]);
    setProjectTheme(mixed, 'parchment');
    mixed.textures = { land: png };
    const a2Builtin = await pngOutput(mixed);
    looks(mixed, { mode: 'built-in' });
    same((await pngOutput(mixed))([34.5, 34.5]), a2Builtin([34.5, 34.5]));
    looks(mixed, {
      mode: 'manual',
      color: '#123456',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    same((await pngOutput(mixed))([34.5, 34.5]), rgb('#123456'));
    delete mixed.settings.biomeTextures;
    same((await pngOutput(mixed))([34.5, 34.5]), rgb('#123456'));
    looks(mixed, {
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    const dormant = await pngOutput(mixed);
    looks(mixed, { mode: 'built-in' });
    const defaultOff = await pngOutput(mixed);
    for (const point of [
      [34.5, 34.5],
      [106.5, 34.5],
      [14.5, 34.5],
    ] as const)
      same(dormant(point), defaultOff(point));
    mixed.settings.biomeTextures = true;
    const a2Only = await pngOutput(mixed);
    looks(mixed, {
      mode: 'png',
      png,
      builtInVariant: 3,
      randomiseTexture: true,
    });
    const explicit = await pngOutput(mixed);
    let pngVisibleAboveA2 = false;
    for (let y = 24.5; y < 54; y += 3)
      for (let x = 24.5; x < 54; x += 3)
        pngVisibleAboveA2 ||= explicit([x, y]).some(
          (v, i) => Math.abs(v - a2Only([x, y])[i]) > 2,
        );
    expect(pngVisibleAboveA2).toBe(true);
    const framed = land(256, 128);
    framed.settings.borderFrame = true;
    looks(framed, {
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
    });
    const { frameLayout } = await import('../map/map-decorations');
    const layout = frameLayout(framed);
    expect(layout).not.toBeNull();
    same(
      (await pngOutput(framed))([layout!.margin / 2, framed.height / 2]),
      rgb(mapThemePalette('coloured').terrainColors[TerrainCode.Land]),
    );
  }, 60000);

  it('T3 captured exports and late live preparations retain preference ownership and report required texture failures', async () => {
    const { snapshotProject, PngEncoder } = await import('./png-export');
    const { SvgEncoder } = await import('./svg-encoder');
    const { TileEncoder } = await import('./tile-encoder');
    const { BiomeTextureCanvas } = await import('./biome-texture-canvas');
    const { drawVisibleCoastline } = await import('../map/coastline-render');
    const project = land();
    looks(project, {
      mode: 'png',
      png,
      builtInVariant: 3,
      randomiseTexture: true,
    });
    const store = new EditorStore();
    store.loadProject(project);
    const expected = await pngOutput(project);
    for (const kind of ['png', 'svg', 'tile'] as const) {
      let release!: () => void;
      let started!: () => void;
      const began = new Promise<void>((resolve) => {
        started = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const slow: TextureSource = {
        load: async (...args) => {
          started();
          await gate;
          return source.load(...args);
        },
      };
      looks(project, {
        mode: 'png',
        png,
        builtInVariant: 3,
        randomiseTexture: true,
      });
      const snapshot = snapshotProject(project);
      expect(snapshot.settings.biomeLooks?.[BiomeCode.Forest]).toMatchObject({
        builtInVariant: 3,
        randomiseTexture: true,
      });
      const pending =
        kind === 'png'
          ? new PngEncoder().encode(project, undefined, slow)
          : kind === 'svg'
            ? new SvgEncoder().encode(project, undefined, slow)
            : new TileEncoder().prepareSnapshot(snapshot, undefined, slow, {
                format: 'png',
                scale: 1,
                tileSize: EXPORT_TILE_SIZES[0],
              });
      await began;
      looks(project, { mode: 'built-in', builtInVariant: 2 });
      release();
      const result = await pending;
      if ('grid' in result) {
        try {
          await result.encodeTile(result.grid.tiles[0]);
        } finally {
          result.release();
        }
      }
      if (kind !== 'svg')
        same(outputs.at(-1)!([34.5, 54.5]), expected([34.5, 54.5]));
      else {
        const xml = await blobText(result as Blob);
        const document = new DOMParser().parseFromString(xml, 'image/svg+xml');
        expect(document.querySelector('parsererror')).toBeNull();
        const captured = Array.from(document.querySelectorAll('pattern')).some(
          (pattern) => {
            const reference = `url(#${pattern.getAttribute('id')})`;
            if (
              !Array.from(document.querySelectorAll('[fill]')).some(
                (element) => element.getAttribute('fill') === reference,
              )
            )
              return false;
            const picture = pattern.querySelector('image');
            const encoded = urls.get(
              picture?.getAttribute('href') ??
                picture?.getAttribute('xlink:href') ??
                '',
            );
            if (!encoded) return false;
            const width = Number(pattern.getAttribute('width')),
              height = Number(pattern.getAttribute('height'));
            for (let y = 24.5; y < 100; y += 7)
              for (let x = 24.5; x < 100; x += 7) {
                const pixel = encoded.sample([
                  ((x % width) * encoded.width) / width,
                  ((y % height) * encoded.height) / height,
                ]);
                const color = blend(
                  rgb(
                    mapThemePalette('coloured').biomeColors[BiomeCode.Forest],
                  ),
                  pixel,
                );
                if (
                  color.some(
                    (value, channel) =>
                      Math.abs(value - expected([x, y])[channel]) > 2,
                  )
                )
                  return false;
              }
            return true;
          },
        );
        expect(
          captured,
          'the finishing SVG keeps the randomised PNG captured at export start',
        ).toBe(true);
      }
    }
    let release!: () => void;
    let started!: () => void;
    const began = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow: TextureSource = {
      load: async (...args) => {
        started();
        await gate;
        return source.load(...args);
      },
    };
    looks(project, {
      mode: 'png',
      png,
      builtInVariant: 3,
      randomiseTexture: true,
    });
    let redraws = 0;
    const controller = new BiomeTextureCanvas(
      store,
      () => true,
      () => {
        redraws++;
      },
      drawVisibleCoastline,
      slow,
    );
    controller.sync();
    await began;
    looks(project, {
      mode: 'manual',
      color: '#123456',
      builtInVariant: 2,
      randomiseTexture: true,
    });
    controller.sync();
    await vi.waitFor(() => expect(redraws).toBeGreaterThan(0));
    release();
    await gate;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const target = canvas(project.width, project.height),
      ctx = record(target).context();
    const pixels = ctx.createImageData(project.width, project.height);
    renderMapImage(project, pixels);
    ctx.putImageData(pixels, 0, 0);
    expect(
      controller.draw(
        ctx,
        ctx,
        buildCoastline(project),
        null,
        null,
        undefined,
        null,
        false,
      ),
    ).toBe(true);
    same(record(target).freeze()([34.5, 54.5]), rgb('#123456'));
    let releaseReplacement!: () => void;
    let startReplacement!: () => void;
    const replacementBegan = new Promise<void>((resolve) => {
      startReplacement = resolve;
    });
    const replacementGate = new Promise<void>((resolve) => {
      releaseReplacement = resolve;
    });
    const replacementSource: TextureSource = {
      load: async (...args) => {
        startReplacement();
        await replacementGate;
        return source.load(...args);
      },
    };
    looks(project, {
      mode: 'png',
      png,
      builtInVariant: 3,
      randomiseTexture: true,
    });
    let replacementRedraws = 0;
    const replacementController = new BiomeTextureCanvas(
      store,
      () => true,
      () => {
        replacementRedraws++;
      },
      drawVisibleCoastline,
      replacementSource,
    );
    replacementController.sync();
    await replacementBegan;
    const next = land();
    looks(next, {
      mode: 'manual',
      color: '#654321',
      builtInVariant: 2,
      randomiseTexture: true,
    });
    store.loadProject(next);
    replacementController.sync();
    await vi.waitFor(() => expect(replacementRedraws).toBeGreaterThan(0));
    releaseReplacement();
    await replacementGate;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const nextCanvas = canvas(next.width, next.height),
      nextContext = record(nextCanvas).context();
    expect(
      replacementController.draw(
        nextContext,
        nextContext,
        buildCoastline(next),
        null,
        null,
        undefined,
        null,
        false,
      ),
    ).toBe(true);
    same(record(nextCanvas).freeze()([34.5, 54.5]), rgb('#654321'));
    store.loadProject(project);
    const rejected: TextureSource = {
      load: async () => {
        throw new Error('forced texture preparation failure');
      },
    };
    looks(project, {
      mode: 'png',
      png,
      builtInVariant: 3,
      randomiseTexture: true,
    });
    await expect(
      new PngEncoder().encode(project, undefined, rejected),
    ).rejects.toThrow(/biome|texture/i);
    await expect(
      new SvgEncoder().encode(project, undefined, rejected),
    ).rejects.toThrow(/biome|texture/i);
    await expect(
      new TileEncoder().prepareSnapshot(
        snapshotProject(project),
        undefined,
        rejected,
        { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
      ),
    ).rejects.toThrow(/biome|texture/i);
    const failed = new BiomeTextureCanvas(
      store,
      () => true,
      () => {},
      drawVisibleCoastline,
      rejected,
    );
    failed.sync();
    await vi.waitFor(() =>
      expect(store.canvasMessage()).toMatch(/biome|texture/i),
    );
    const getContext = vi.mocked(HTMLCanvasElement.prototype.getContext);
    const unreadableProject = land();
    looks(unreadableProject, {
      mode: 'png',
      builtInVariant: 3,
      randomiseTexture: true,
      png: {
        name: 'Unprepared texture',
        data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIkrvUAMMMyBwAiDQKvdr5HGoAAAAASUVORK5CYII=',
      },
    });
    const freshImage = canvas(image.width, image.height);
    record(freshImage).context().drawImage(image, 0, 0);
    const unreadableSource: TextureSource = {
      load: async () => ({
        image: freshImage,
        width: freshImage.width,
        height: freshImage.height,
      }),
    };
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      const context = record(this).context();
      context.getImageData = () => {
        throw new Error('forced texture pixel read failure');
      };
      return context;
    });
    await expect(
      new PngEncoder().encode(unreadableProject, undefined, unreadableSource),
    ).rejects.toThrow(/biome|texture/i);
    getContext.mockImplementation(function (this: HTMLCanvasElement) {
      return record(this).context();
    });
    patternFailure = true;
    await expect(
      new PngEncoder().encode(project, undefined, source),
    ).rejects.toThrow(/biome|texture/i);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback) => callback(null),
    );
    patternFailure = false;
    await expect(
      new PngEncoder().encode(project, undefined, source),
    ).rejects.toThrow();
  }, 60000);
});
