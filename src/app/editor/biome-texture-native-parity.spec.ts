import type { MapProject } from '../map/map-project';

type Point = readonly [number, number];
type Color = readonly [number, number, number, number];
type Sample = (point: Point) => Color;
type Ring = readonly Point[];
const clear: Color = [0, 0, 0, 0];

function contains(rings: readonly Ring[], [x, y]: Point): boolean {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = ring[i],
        [c, d] = ring[j];
      if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a)
        inside = !inside;
    }
  return inside;
}

function rectangle(x: number, y: number, w: number, h: number): Ring {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function rgb(hex: string): Color {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
    255,
  ];
}

interface Pattern {
  readonly sample: Sample;
  sx: number;
  sy: number;
  setTransform(matrix: { a?: number; d?: number }): void;
}

class RecordedPixels implements ImageData {
  readonly colorSpace = 'srgb' as const;
  readonly height: number;
  constructor(
    readonly data: Uint8ClampedArray<ArrayBuffer>,
    readonly width: number,
    height?: number,
  ) {
    this.height = height ?? data.length / (width * 4);
  }
}

// Sparse Canvas model for phase and clipping; it deliberately does not model browser filtering.
class Surface {
  private draws: ((point: Point, previous: Color) => Color)[] = [];
  private rings: Point[][] = [];
  private state = {
    x: 0,
    y: 0,
    sx: 1,
    sy: 1,
    fill: '#000000' as string | Pattern,
    clips: [] as ((point: Point) => boolean)[],
  };
  private stack: (typeof this.state)[] = [];

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly surface: (canvas: HTMLCanvasElement) => Surface,
  ) {}

  sample(): Sample {
    const draws = this.draws.slice();
    const { width, height } = this.canvas;
    return (point) =>
      point[0] < 0 || point[1] < 0 || point[0] >= width || point[1] >= height
        ? clear
        : draws.reduce((old, draw) => draw(point, old), clear);
  }

  private paint(rings: readonly Ring[], color: Sample): void {
    const state = { ...this.state };
    this.draws.push((point, old) => {
      const local: Point = [
        (point[0] - state.x) / state.sx,
        (point[1] - state.y) / state.sy,
      ];
      return state.clips.every((clip) => clip(point)) && contains(rings, local)
        ? color(local)
        : old;
    });
  }

  private fill(): Sample {
    const fill = this.state.fill;
    return typeof fill === 'string'
      ? () => rgb(fill)
      : ([x, y]) => fill.sample([x / fill.sx, y / fill.sy]);
  }

  context(): CanvasRenderingContext2D {
    const context: Record<string, unknown> = {
      canvas: this.canvas,
      save: () =>
        this.stack.push({ ...this.state, clips: this.state.clips.slice() }),
      restore: () => {
        this.state = this.stack.pop()!;
      },
      translate: (x: number, y: number) => {
        this.state.x += x * this.state.sx;
        this.state.y += y * this.state.sy;
      },
      scale: (x: number, y: number) => {
        this.state.sx *= x;
        this.state.sy *= y;
      },
      beginPath: () => {
        this.rings = [];
      },
      moveTo: (x: number, y: number) => this.rings.push([[x, y]]),
      lineTo: (x: number, y: number) => this.rings.at(-1)!.push([x, y]),
      closePath() {},
      rect: (x: number, y: number, w: number, h: number) =>
        this.rings.push([...rectangle(x, y, w, h)]),
      clip: () => {
        const rings = this.rings.map((ring) => ring.slice());
        const state = { ...this.state };
        this.state.clips = [
          ...state.clips,
          ([x, y]) =>
            contains(rings, [
              (x - state.x) / state.sx,
              (y - state.y) / state.sy,
            ]),
        ];
      },
      fill: () =>
        this.paint(
          this.rings.map((ring) => ring.slice()),
          this.fill(),
        ),
      fillRect: (x: number, y: number, w: number, h: number) =>
        this.paint([rectangle(x, y, w, h)], this.fill()),
      createImageData: (width: number, height: number) => ({
        width,
        height,
        colorSpace: 'srgb',
        data: new Uint8ClampedArray(width * height * 4),
      }),
      putImageData: (image: ImageData, x: number, y: number) => {
        const data = image.data.slice(),
          { width, height } = image;
        this.draws.push(([px, py], previous) => {
          const col = Math.floor(px - x),
            row = Math.floor(py - y);
          if (col < 0 || row < 0 || col >= width || row >= height)
            return previous;
          const i = (row * width + col) * 4;
          return [data[i], data[i + 1], data[i + 2], data[i + 3]];
        });
      },
      getImageData: (x: number, y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4);
        const sample = this.sample();
        for (let row = 0; row < height; row++)
          for (let col = 0; col < width; col++)
            data.set(
              sample([x + col + 0.5, y + row + 0.5]),
              (row * width + col) * 4,
            );
        return { width, height, data, colorSpace: 'srgb' };
      },
      drawImage: (
        image: HTMLCanvasElement,
        x: number,
        y: number,
        w = image.width,
        h = image.height,
      ) => {
        const sample = this.surface(image).sample();
        const { width, height } = image;
        this.paint([rectangle(x, y, w, h)], ([px, py]) =>
          sample([((px - x) * width) / w, ((py - y) * height) / h]),
        );
      },
      createPattern: (image: HTMLCanvasElement): Pattern => {
        const sample = this.surface(image).sample();
        const { width, height } = image;
        const wrap = (n: number, size: number) => ((n % size) + size) % size;
        return {
          sample: ([x, y]) => sample([wrap(x, width), wrap(y, height)]),
          sx: 1,
          sy: 1,
          setTransform(matrix) {
            this.sx = matrix.a ?? 1;
            this.sy = matrix.d ?? 1;
          },
        };
      },
      measureText: () => ({ width: 0 }),
      stroke() {},
      strokeRect() {},
      setLineDash() {},
      getLineDash: () => [],
    };
    return new Proxy(context, {
      get: (target, key) =>
        key === 'fillStyle' ? this.state.fill : target[String(key)],
      set: (target, key, value) => {
        if (key === 'fillStyle') this.state.fill = value;
        else target[String(key)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }
}

describe('X1 shared native texture coordinates', () => {
  let surfaces: WeakMap<HTMLCanvasElement, Surface>;
  let outputs: Sample[];
  let encoded: Map<string, { sample: Sample; width: number; height: number }>;
  function surface(canvas: HTMLCanvasElement): Surface {
    let result = surfaces.get(canvas);
    if (!result) {
      result = new Surface(canvas, surface);
      surfaces.set(canvas, result);
    }
    return result;
  }
  function canvas(width: number, height: number): HTMLCanvasElement {
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    return result;
  }
  beforeEach(() => {
    vi.resetModules();
    surfaces = new WeakMap();
    outputs = [];
    encoded = new Map();
    vi.stubGlobal('ImageData', RecordedPixels);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return surface(this).context();
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, done) {
        outputs.push(surface(this).sample());
        done(new Blob(['recorded PNG'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        const href = `data:image/png;base64,${btoa(`x1-parity-${encoded.size}`)}`;
        encoded.set(href, {
          sample: surface(this).sample(),
          width: this.width,
          height: this.height,
        });
        return href;
      },
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('X1 live drawing scaled PNG and adjacent tiles agree with SVG pattern pixels across an actual tile join', async () => {
    const { BiomeCode, TerrainCode } = await import('../map/catalog');
    const { createMapProject } = await import('../map/map-project');
    const { buildCoastline } = await import('../map/coastline');
    const { drawVisibleCoastline } = await import('../map/coastline-render');
    const { EXPORT_TILE_SIZES } = await import('../map/export-tile-choices');
    const { PngEncoder, snapshotProject } = await import('./png-export');
    const { TileEncoder } = await import('./tile-encoder');
    const { SvgEncoder } = await import('./svg-encoder');
    const { EditorStore } = await import('./editor-store');
    const { BiomeTextureCanvas } = await import('./biome-texture-canvas');
    const { buildBiomeTextureTiles } = await import('../map/biome-textures');
    const grass = buildBiomeTextureTiles('coloured').get(BiomeCode.Grass)!;
    const imported = canvas(
      grass.width * 2 + 1,
      Math.floor(grass.height / 2) - 1,
    );
    const ctx = surface(imported).context();
    const pixels = ctx.createImageData(imported.width, imported.height);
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
    ctx.putImageData(pixels, 0, 0);
    const source = {
      load: async () => ({
        image: imported,
        width: imported.width,
        height: imported.height,
      }),
    };
    const png = {
      name: 'Fine detail',
      data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
    };
    const scale = 2,
      tileSize = EXPORT_TILE_SIZES[0],
      join = tileSize / scale;
    for (const mode of ['built-in', 'png'] as const) {
      const project: MapProject = createMapProject({
        width: Math.ceil(join + imported.width),
        height: grass.height * 2 + 1,
      });
      project.terrain.fill(TerrainCode.Land);
      project.biome.fill(BiomeCode.Grass);
      project.settings.biomeTextures = true;
      project.settings.biomeLooks = {
        [BiomeCode.Grass]:
          mode === 'png'
            ? { mode, png, randomiseTexture: true }
            : { mode, randomiseTexture: true },
      };
      const points: Point[] = [];
      for (let x = join - 12; x < join + 12; x++)
        for (let y = grass.height / 2; y < grass.height / 2 + 8; y++)
          points.push([x + 0.25, y + 0.25]);
      const store = new EditorStore();
      store.loadProject(project);
      let alive = true,
        redraws = 0;
      const live = new BiomeTextureCanvas(
        store,
        () => alive,
        () => {
          redraws++;
        },
        drawVisibleCoastline,
        source,
      );
      try {
        live.sync();
        await vi.waitFor(() => expect(redraws).toBeGreaterThan(0));
        const display = canvas(project.width, project.height);
        const context = surface(display).context();
        expect(
          live.draw(
            context,
            context,
            buildCoastline(project),
            null,
            null,
            undefined,
            null,
            false,
          ),
        ).toBe(true);
        const visible = surface(display).sample();
        await new PngEncoder().encode(project, undefined, source, {
          format: 'png',
          scale,
        });
        const full = outputs.at(-1)!;
        for (const p of points) {
          expect(
            visible(p)[3],
            'the live sample is inside painted biome coverage',
          ).toBe(255);
          expect(full([p[0] * scale, p[1] * scale])).toEqual(visible(p));
        }
        const job = await new TileEncoder().prepareSnapshot(
          snapshotProject(project),
          undefined,
          source,
          { format: 'png', scale, tileSize },
        );
        try {
          expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, tileSize]);
          for (const tile of job.grid.tiles) {
            await job.encodeTile(tile);
            const sampled = outputs.at(-1)!;
            for (const [x, y] of points.filter(
              ([x]) => x * scale >= tile.x && x * scale < tile.x + tile.width,
            ))
              expect(sampled([x * scale - tile.x, y * scale - tile.y])).toEqual(
                full([x * scale, y * scale]),
              );
          }
        } finally {
          job.release();
        }
        const blob = await new SvgEncoder().encode(project, undefined, source);
        const text = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(reader.error);
          reader.readAsText(blob);
        });
        const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
        expect(xml.querySelector('parsererror')).toBeNull();
        const matches = Array.from(xml.querySelectorAll('pattern')).some(
          (pattern) => {
            if (
              !Array.from(xml.querySelectorAll('[fill]')).some(
                (element) =>
                  element.getAttribute('fill') === `url(#${pattern.id})`,
              )
            )
              return false;
            const image = pattern.querySelector('image');
            const pixels = encoded.get(
              image?.getAttribute('xlink:href') ??
                image?.getAttribute('href') ??
                '',
            );
            if (!pixels) return false;
            const width = Number(pattern.getAttribute('width'));
            const height = Number(pattern.getAttribute('height'));
            return (
              width > 0 &&
              height > 0 &&
              points.every(([x, y]) =>
                pixels
                  .sample([
                    ((x % width) * pixels.width) / width,
                    ((y % height) * pixels.height) / height,
                  ])
                  .every((c, i) => c === full([x * scale, y * scale])[i]),
              )
            );
          },
        );
        expect(
          matches,
          'a painted SVG pattern preserves the same map-space samples',
        ).toBe(true);
      } finally {
        alive = false;
        store.setGenerationClient(null);
      }
    }
  }, 60000);
});
