import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildShadedBiomeTextureTile } from '../map/biome-textures';
import { buildCoastline } from '../map/coastline';
import { countCoastalCells, MAX_COASTAL_CELLS } from '../map/coastline-cap';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { setProjectLayerHidden, HIDDEN_LAYER_COLOR } from '../map/layers';
import { frameLayout } from '../map/map-decorations';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { renderMapImage } from '../map/raster-renderer';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { TEXTURE_OPACITY, type MapTexture } from '../map/textures';
import {
  greyscaleColor,
  mapThemePalette,
  setProjectTheme,
} from '../map/themes';
import { EditorStore } from './editor-store';
import { IconDecoder } from './icon-decoder';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TextureImages } from './texture-images';
import { TileEncoder } from './tile-encoder';

type PointPair = readonly [number, number];
type Rgba = readonly [number, number, number, number];
type Polygon = PointPair[];
type Sample = (point: PointPair) => Rgba;
const clear: Rgba = [0, 0, 0, 0];
const png: MapTexture = {
  name: 'Striped leaf',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAFUlEQVR4nGO4JOfWoLElqgFEMyBzAIZ8CkWuj2XTAAAAAElFTkSuQmCC',
};
const other: MapTexture = {
  name: 'Other leaf',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIkrvUAMMMyBwAiDQKvdr5HGoAAAAASUVORK5CYII=',
};
const rgba = (hex: string): Rgba => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
  255,
];
function blend(base: Rgba, overlay: Rgba, opacity = 1): Rgba {
  const a = (overlay[3] / 255) * opacity,
    b = base[3] / 255;
  const alpha = a + b * (1 - a);
  if (!alpha) return clear;
  return [
    (overlay[0] * a + base[0] * b * (1 - a)) / alpha,
    (overlay[1] * a + base[1] * b * (1 - a)) / alpha,
    (overlay[2] * a + base[2] * b * (1 - a)) / alpha,
    alpha * 255,
  ];
}
function inside(rings: readonly Polygon[], [x, y]: PointPair): boolean {
  let result = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        result = !result;
    }
  return result;
}
function rectangle(x: number, y: number, w: number, h: number): Polygon {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}
function closeColor(actual: Rgba, expected: Rgba): void {
  actual.forEach((value, i) =>
    expect(
      Math.abs(value - expected[i]),
      `${actual} versus ${expected}, channel ${i}`,
    ).toBeLessThanOrEqual(2),
  );
}
interface PatternToken {
  source: object;
  width: number;
  height: number;
  sample: Sample;
}
const preparedSamples = new WeakMap<object, Sample>();

// A point-sampling recording context, not a second map renderer. Paths and layer order come from
// the real drawing code; only Canvas 2D's pixel storage, clipping and source-over are simulated.
class Probe {
  private operations: ((point: PointPair, previous: Rgba) => Rgba)[] = [];
  private rings: Polygon[] = [];
  private state = {
    sx: 1,
    sy: 1,
    x: 0,
    y: 0,
    style: '#000000' as unknown,
    alpha: 1,
    op: 'source-over',
    clips: [] as ((p: PointPair) => boolean)[],
  };
  private stack: (typeof this.state)[] = [];
  constructor(
    readonly harness: Harness,
    readonly canvas?: HTMLCanvasElement,
  ) {}
  sample: Sample = (point) =>
    this.operations.reduce(
      (value, operation) => operation(point, value),
      clear,
    );
  freeze(): Sample {
    const operations = this.operations.slice();
    const width = this.canvas?.width,
      height = this.canvas?.height;
    return (point) => {
      if (
        width !== undefined &&
        height !== undefined &&
        (point[0] < 0 ||
          point[1] < 0 ||
          point[0] >= width ||
          point[1] >= height)
      )
        return clear;
      return operations.reduce(
        (value, operation) => operation(point, value),
        clear,
      );
    };
  }
  call(name: string, args: unknown[]): unknown {
    const n = args as number[];
    if (name === 'save')
      this.stack.push({ ...this.state, clips: this.state.clips.slice() });
    else if (name === 'restore') this.state = this.stack.pop() ?? this.state;
    else if (name === 'set:fillStyle') this.state.style = args[0];
    else if (name === 'set:globalAlpha') this.state.alpha = Number(args[0]);
    else if (name === 'set:globalCompositeOperation')
      this.state.op = String(args[0]);
    else if (name === 'beginPath') this.rings = [];
    else if (name === 'moveTo') this.rings.push([[n[0], n[1]]]);
    else if (name === 'lineTo') this.rings.at(-1)?.push([n[0], n[1]]);
    else if (name === 'rect')
      this.rings.push(rectangle(n[0], n[1], n[2], n[3]));
    else if (name === 'translate') {
      this.state.x += n[0] * this.state.sx;
      this.state.y += n[1] * this.state.sy;
    } else if (name === 'scale') {
      this.state.sx *= n[0];
      this.state.sy *= n[1];
    } else if (name === 'setTransform' && n.length === 6) {
      Object.assign(this.state, { sx: n[0], sy: n[3], x: n[4], y: n[5] });
    } else if (name === 'createImageData' || name === 'getImageData') {
      const [x, y, width, height] =
        name === 'createImageData' ? [0, 0, n[0], n[1]] : n;
      const data = new Uint8ClampedArray(width * height * 4);
      if (name === 'getImageData')
        for (let row = 0; row < height; row++)
          for (let col = 0; col < width; col++)
            data.set(
              this.sample([x + col + 0.5, y + row + 0.5]),
              (row * width + col) * 4,
            );
      return { data, width, height, colorSpace: 'srgb' };
    } else if (name === 'putImageData') {
      const { width, height, data } = args[0] as ImageData;
      const bytes = data.slice(),
        x = n[1] ?? 0,
        y = n[2] ?? 0;
      // putImageData replaces pixels, including transparent pixels; it does not source-over.
      this.operations.push((point, previous) => {
        const col = Math.floor(point[0] - x),
          row = Math.floor(point[1] - y);
        if (col < 0 || row < 0 || col >= width || row >= height)
          return previous;
        const i = (row * width + col) * 4;
        return [bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]];
      });
      if (this.canvas) preparedSamples.set(this.canvas, this.freeze());
    } else if (name === 'createPattern') {
      if (this.harness.failPatterns) return null;
      const source = args[0] as HTMLCanvasElement;
      return {
        source,
        width: source.width,
        height: source.height,
        sample:
          preparedSamples.get(source) ?? this.harness.probe(source).freeze(),
      } satisfies PatternToken;
    } else if (name === 'clip') {
      const rings = this.rings.map((r) => r.slice()),
        state = { ...this.state };
      this.state.clips.push((point) =>
        inside(rings, [
          (point[0] - state.x) / state.sx,
          (point[1] - state.y) / state.sy,
        ]),
      );
    } else if (name === 'fill' || name === 'fillRect' || name === 'clearRect') {
      const rings =
        name === 'fill'
          ? this.rings.map((r) => r.slice())
          : [rectangle(n[0], n[1], n[2], n[3])];
      this.paint(
        rings,
        name === 'clearRect' ? () => clear : this.style(this.state.style),
        name === 'clearRect',
      );
    } else if (name === 'drawImage' || name === 'drawEmbeddedImage') {
      const source = args[0] as HTMLCanvasElement;
      const encoded =
        name === 'drawEmbeddedImage'
          ? this.harness.urls.get(String(source))
          : undefined;
      const sample =
        encoded?.sample ??
        preparedSamples.get(source) ??
        this.harness.probe(source).freeze();
      const sw = encoded?.width ?? source.width,
        sh = encoded?.height ?? source.height;
      const [x, y, w, h] =
        args.length >= 5 ? n.slice(1, 5) : [n[1], n[2], sw, sh];
      this.paint([rectangle(x, y, w, h)], ([px, py]) =>
        sample([((px - x) * sw) / w, ((py - y) * sh) / h]),
      );
    } else if (name === 'fillRasterMask') {
      const mask = this.harness.urls.get(String(args[0]));
      if (!mask) throw new Error('test recorder has no encoded mask');
      const style = this.style(this.state.style);
      this.paint([rectangle(0, 0, n[1], n[2])], (point) => {
        const color = style(point),
          coverage = mask.sample([
            (point[0] * mask.width) / n[1],
            (point[1] * mask.height) / n[2],
          ]);
        return [
          color[0],
          color[1],
          color[2],
          (((color[3] * coverage[3]) / 255) * coverage[0]) / 255,
        ];
      });
    } else if (name === 'measureText')
      return { width: String(args[0]).length * 8 };
    else if (name === 'getLineDash') return [];
    return undefined;
  }
  private style(value: unknown): Sample {
    if (value && typeof value === 'object' && 'sample' in value) {
      const token = value as PatternToken;
      return ([x, y]) =>
        token.sample([
          ((x % token.width) + token.width) % token.width,
          ((y % token.height) + token.height) % token.height,
        ]);
    }
    const text = String(value);
    if (/^#[0-9a-f]{6}$/i.test(text)) return () => rgba(text);
    const match =
      /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(text);
    if (match)
      return () => [
        Number(match[1]),
        Number(match[2]),
        Number(match[3]),
        Number(match[4] ?? 1) * 255,
      ];
    return () => clear;
  }
  private paint(rings: Polygon[], sample: Sample, replace = false): void {
    const state = { ...this.state, clips: this.state.clips.slice() };
    this.operations.push((point, previous) => {
      const local: PointPair = [
        (point[0] - state.x) / state.sx,
        (point[1] - state.y) / state.sy,
      ];
      if (!inside(rings, local) || !state.clips.every((clip) => clip(point)))
        return previous;
      const color = sample(local);
      if (replace) return color;
      if (state.op === 'destination-in')
        return [
          previous[0],
          previous[1],
          previous[2],
          (previous[3] * color[3]) / 255,
        ];
      if (state.op === 'destination-out')
        return [
          previous[0],
          previous[1],
          previous[2],
          previous[3] * (1 - color[3] / 255),
        ];
      return blend(previous, color, state.alpha);
    });
  }
  context(): CanvasRenderingContext2D {
    const properties: Record<string, unknown> = {
      canvas: this.canvas,
      globalAlpha: 1,
    };
    return new Proxy(properties, {
      get: (target, key) => {
        if (key === 'globalAlpha') return this.state.alpha;
        if (key === 'fillStyle') return this.state.style;
        if (key === 'globalCompositeOperation') return this.state.op;
        return key in target
          ? target[String(key)]
          : (...args: unknown[]) => this.call(String(key), args);
      },
      set: (target, key, value) => {
        target[String(key)] = value;
        this.call(`set:${String(key)}`, [value]);
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }
}

class Harness {
  readonly records = new Map<object, Probe>();
  readonly outputs: Sample[] = [];
  readonly svg: Probe[] = [];
  readonly urls = new Map<
    string,
    { sample: Sample; width: number; height: number }
  >();
  failPatterns = false;
  probe(source: object): Probe {
    let probe = this.records.get(source);
    if (!probe) {
      probe = new Probe(
        this,
        source instanceof HTMLCanvasElement ? source : undefined,
      );
      this.records.set(source, probe);
    }
    return probe;
  }
  image(color: Rgba, stripes = false): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = 3;
    canvas.height = 2;
    const context = this.probe(canvas).context(),
      pixels = context.createImageData(3, 2);
    for (let i = 0; i < 6; i++)
      pixels.data.set(
        stripes && i % 3 === 1 ? [40, 180, 90, color[3]] : color,
        i * 4,
      );
    context.putImageData(pixels, 0, 0);
    return canvas;
  }
  install(): void {
    const harness = this;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return harness.probe(this).context();
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        harness.outputs.push(harness.probe(this).freeze());
        callback(new Blob(['PNG test recording'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        const url = `data:image/png;base64,${btoa(`probe-${harness.urls.size}`)}`;
        harness.urls.set(url, {
          sample: harness.probe(this).freeze(),
          width: this.width,
          height: this.height,
        });
        return url;
      },
    );
    const tokens = new Map<unknown, unknown>(),
      depths = new WeakMap<object, number>();
    const record = (context: object) => {
      if (!harness.records.has(context))
        harness.svg.push(harness.probe(context));
      return harness.probe(context);
    };
    for (const name of [
      'save',
      'restore',
      'beginPath',
      'moveTo',
      'lineTo',
      'closePath',
      'rect',
      'clip',
      'fill',
      'fillRect',
      'translate',
      'scale',
      'drawImage',
      'drawEmbeddedImage',
      'fillRasterMask',
      'createPattern',
    ] as const) {
      const original = SvgRecordingContext.prototype[name] as (
        ...args: unknown[]
      ) => unknown;
      vi.spyOn(SvgRecordingContext.prototype, name).mockImplementation(
        function (this: SvgRecordingContext, ...args: unknown[]) {
          if (name === 'createPattern' && harness.failPatterns) return null;
          const depth = depths.get(this) ?? 0;
          if (!depth && name !== 'createPattern') record(this).call(name, args);
          depths.set(this, depth + 1);
          try {
            const value = original.apply(this, args);
            if (name === 'createPattern' && value)
              tokens.set(value, record(this).call(name, args));
            return value;
          } finally {
            depths.set(this, depth);
          }
        } as never,
      );
    }
    for (const key of ['fillStyle', 'globalAlpha'] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(
        SvgRecordingContext.prototype,
        key,
      );
      if (!descriptor?.set) continue;
      vi.spyOn(SvgRecordingContext.prototype, key, 'set').mockImplementation(
        function (this: SvgRecordingContext, value: unknown) {
          if (!(depths.get(this) ?? 0))
            record(this).call(`set:${key}`, [tokens.get(value) ?? value]);
          descriptor.set!.call(this, value);
        },
      );
    }
  }
}

function land(width = 128, height = 128, island = false): MapProject {
  const project = createMapProject({ width, height });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Forest);
  if (island)
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++) {
        const i = row * project.columns + col;
        if (
          col < 3 ||
          row < 3 ||
          col >= project.columns - 3 ||
          row >= project.rows - 3
        ) {
          project.terrain[i] = TerrainCode.Sea;
          project.biome[i] = BiomeCode.None;
        } else if (col >= project.columns / 2)
          project.biome[i] = BiomeCode.Grass;
        if (col >= 20 && col <= 23 && row >= 20 && row <= 23) {
          project.terrain[i] = TerrainCode.Water;
          project.biome[i] = BiomeCode.None;
        }
      }
  return project;
}
function looks(
  project: MapProject,
  value: Record<number, unknown>,
  enabled = true,
): void {
  Object.assign(project.settings, { biomeLooks: value });
  if (enabled) project.settings.biomeTextures = true;
  else delete project.settings.biomeTextures;
}
const blobText = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(blob);
  });
interface LookEdit {
  setBiomeLook(project: MapProject, biome: BiomeCode, edit: unknown): boolean;
}

describe('T2 observable biome drawing and output contracts', () => {
  let harness: Harness;
  let images: TextureImages;
  let store: EditorStore;
  let image: HTMLCanvasElement;
  let gate: Promise<void>;
  let failure: boolean;
  const drawables = new Map<string, HTMLCanvasElement>();
  let fixture: ComponentFixture<MapCanvas> | undefined;
  const frames = new Map<number, FrameRequestCallback>();
  beforeEach(() => {
    harness = new Harness();
    harness.install();
    image = harness.image([210, 30, 70, 128], true);
    gate = Promise.resolve();
    failure = false;
    drawables.clear();
    drawables.set(other.data, harness.image([90, 30, 210, 128]));
    TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        {
          provide: IconDecoder,
          useValue: {
            decode: vi.fn(async (url: string) => {
              await gate;
              if (failure) throw new Error('forced PNG decode failure');
              const drawable = drawables.get(url) ?? image;
              return {
                image: drawable,
                width: drawable.width,
                height: drawable.height,
              };
            }),
          },
        },
      ],
    });
    images = TestBed.inject(TextureImages);
    store = TestBed.inject(EditorStore);
    let next = 0;
    frames.clear();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++next, callback);
      return next;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('Path2D', undefined);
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
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
    drain();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  function drain(): void {
    for (let pass = 0; pass < 30 && frames.size; pass++)
      for (const [id, callback] of [...frames])
        if (frames.delete(id)) callback(0);
    expect(frames.size).toBe(0);
  }
  async function output(
    project: MapProject,
    kind: 'png' | 'svg' | 'tile' = 'png',
  ): Promise<Sample> {
    if (kind === 'png') {
      await new PngEncoder().encode(project, undefined, images);
      return harness.outputs.at(-1)!;
    }
    if (kind === 'svg') {
      const text = await blobText(
        await new SvgEncoder().encode(project, undefined, images),
      );
      const document = new DOMParser().parseFromString(text, 'image/svg+xml');
      expect(document.querySelector('parsererror')).toBeNull();
      for (const embedded of Array.from(document.querySelectorAll('image')))
        expect(
          embedded.getAttribute('href') ?? embedded.getAttribute('xlink:href'),
        ).toMatch(/^data:image\/png;base64,/);
      const sample = harness.svg.at(-1)!.freeze();
      return (point) =>
        point[0] < 0 ||
        point[1] < 0 ||
        point[0] >= project.width ||
        point[1] >= project.height
          ? clear
          : sample(point);
    }
    const job = await new TileEncoder().prepareSnapshot(
      snapshotProject(project),
      undefined,
      images,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    const samples: {
      x: number;
      y: number;
      width: number;
      height: number;
      sample: Sample;
    }[] = [];
    try {
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        samples.push({ ...tile, sample: harness.outputs.at(-1)! });
      }
    } finally {
      job.release();
    }
    return ([x, y]) => {
      const tile = samples.find(
        (t) => x >= t.x && y >= t.y && x < t.x + t.width && y < t.y + t.height,
      );
      return tile ? tile.sample([x - tile.x, y - tile.y]) : clear;
    };
  }
  async function mount(project: MapProject): Promise<void> {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    store.loadProject(project);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    drain();
    expect(fixture.componentInstance.unsupported()).toBe(false);
  }
  function live(): Sample {
    drain();
    const probe = new Probe(harness);
    const context = probe.context(),
      project = store.project;
    const pixels = context.createImageData(project.width, project.height);
    renderMapImage(project, pixels, store.theme());
    context.putImageData(pixels, 0, 0);
    (
      fixture!.componentInstance as unknown as {
        drawCoastlineLayer(ctx: CanvasRenderingContext2D): void;
      }
    ).drawCoastlineLayer(context);
    return probe.freeze();
  }
  function edit(value: unknown): void {
    const choice = store as unknown as LookEdit;
    expect(
      typeof choice.setBiomeLook,
      'public look changes notify the mounted canvas',
    ).toBe('function');
    expect(choice.setBiomeLook(store.project, BiomeCode.Forest, value)).toBe(
      true,
    );
  }

  it('keeps built-in texture detail when recoloured and round-trips the colour in exports', async () => {
    const project = land(128, 128, true);
    const textureColor = '#a86c46';
    looks(project, { [BiomeCode.Forest]: { mode: 'built-in', textureColor, builtInVariant: 2 } }, true);
    const parsed = parseProjectFile(serializeProject(project));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.project.settings.biomeLooks?.[BiomeCode.Forest]?.textureColor).toBe(textureColor);
    const tile = buildShadedBiomeTextureTile(BiomeCode.Forest, 'coloured', 2, 0, textureColor);
    const expected = (x: number, y: number) =>
      [...tile.data.subarray(4 * (y * tile.width + x), 4 * (y * tile.width + x + 1))] as unknown as Rgba;
    const points = [32, 33, 34, 35, 36, 37] as const;
    expect(new Set(points.map((x) => expected(x, 32).join(','))).size).toBeGreaterThan(1);
    for (const kind of ['png', 'tile', 'svg'] as const) {
      const sample = await output(parsed.project, kind);
      for (const x of points) closeColor(sample([x + 0.5, 32.5]), expected(x, 32));
    }
  });

  it('retints imported PNGs while retaining their alpha and phase', async () => {
    const project = land(128, 128, true);
    const textureColor = '#3377aa';
    looks(project, { [BiomeCode.Forest]: { mode: 'png', png, textureColor } }, true);
    for (const kind of ['png', 'tile', 'svg'] as const) {
      const sample = await output(project, kind);
      closeColor(sample([33.5, 32.5]), blend(rgba(textureColor), [38, 106, 157, 128]));
      closeColor(sample([34.5, 32.5]), blend(rgba(textureColor), [77, 145, 196, 128]));
    }
    expect(project.settings.biomeLooks?.[BiomeCode.Forest]?.png).toEqual(png);
  });

  it('T2 Manual overrides old and newly painted cells in both toggle states while off PNG and Built-in use theme flats', async () => {
    const project = land(128, 128, true);
    store.loadProject(project);
    for (const enabled of [false, true]) {
      looks(
        project,
        {
          [BiomeCode.Forest]: { mode: 'manual', color: '#123456' },
          [BiomeCode.Sand]: { mode: 'manual', color: '#aa5522' },
        },
        enabled,
      );
      store.selectTool('sand');
      store.setBrushRadius(CELL_SIZE);
      store.beginStroke({ x: 98, y: 90 });
      store.endStroke();
      const result = await output(project);
      closeColor(result([34, 34]), rgba('#123456'));
      closeColor(result([98, 90]), rgba('#aa5522'));
      if (!enabled)
        closeColor(
          result([90, 34]),
          rgba(mapThemePalette('coloured').biomeColors[BiomeCode.Grass]),
        );
      // With the toggle off even an active PNG must not be loaded or drawn.
      looks(project, { [BiomeCode.Forest]: { mode: 'png', png } }, false);
      failure = true;
      closeColor(
        (await output(project))([34, 34]),
        rgba(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
      );
      expect(
        Reflect.get(project.settings, 'biomeLooks')?.[BiomeCode.Forest],
      ).toEqual({ mode: 'png', png });
      failure = false;
    }
  });

  it('T2 explicit looks cover drawable A2 Land at native alpha while defaults retain A2 precedence and coastless built-ins remain applicable', async () => {
    const a2 = harness.image([10, 80, 200, 255]);
    const project = land(128, 128, true);
    setProjectTheme(project, 'parchment');
    const a2Data =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGPgCjjxH4YZkDkAnCMMx9q5mf4AAAAASUVORK5CYII=';
    project.textures = { land: { name: 'A2 land', data: a2Data } };
    drawables.set(a2Data, a2);
    for (const mode of ['manual', 'png'] as const)
      for (const enabled of [false, true]) {
        looks(
          project,
          {
            [BiomeCode.Forest]:
              mode === 'manual' ? { mode, color: '#123456' } : { mode, png },
          },
          enabled,
        );
        const forestBase = rgba(
          mapThemePalette('parchment').biomeColors[BiomeCode.Forest],
        );
        const underlay = blend(forestBase, [10, 80, 200, 255], TEXTURE_OPACITY);
        const expected =
          mode === 'manual'
            ? rgba('#123456')
            : enabled
              ? blend(underlay, [210, 30, 70, 128])
              : underlay;
        const grass = rgba(
          mapThemePalette('parchment').biomeColors[BiomeCode.Grass],
        );
        for (const kind of ['png', 'tile', 'svg'] as const) {
          const result = await output(project, kind);
          closeColor(result([33.5, 32.5]), expected);
          closeColor(
            result([90, 34]),
            blend(grass, [10, 80, 200, 255], TEXTURE_OPACITY),
          );
        }
        await mount(project);
        await vi.waitFor(() => {
          closeColor(live()([33.5, 32.5]), expected);
          closeColor(
            live()([90, 34]),
            blend(grass, [10, 80, 200, 255], TEXTURE_OPACITY),
          );
        });
        fixture!.destroy();
        fixture = undefined;
      }
    const coastless = land();
    setProjectTheme(coastless, 'parchment');
    coastless.textures = project.textures;
    coastless.settings.biomeTextures = true;
    const withStoredA2 = await output(coastless);
    delete coastless.textures;
    closeColor(withStoredA2([34, 34]), (await output(coastless))([34, 34]));
  });

  it('T2 Monochrome greys manual and PNG RGB without changing alpha or saved originals and colour themes restore them', async () => {
    const project = land(128, 128, true);
    looks(
      project,
      { [BiomeCode.Forest]: { mode: 'manual', color: '#123456', png } },
      false,
    );
    setProjectTheme(project, 'monochrome');
    closeColor(
      (await output(project))([34, 34]),
      rgba(greyscaleColor('#123456')),
    );
    looks(project, { [BiomeCode.Forest]: { mode: 'png', png } });
    const saved = serializeProject(project);
    const grey = Math.round(0.299 * 210 + 0.587 * 30 + 0.114 * 70);
    const base = rgba(
      mapThemePalette('monochrome').biomeColors[BiomeCode.Forest],
    );
    closeColor(
      (await output(project))([33.5, 32.5]),
      blend(base, [grey, grey, grey, 128]),
    );
    expect(serializeProject(project)).toBe(saved);
    expect(harness.probe(image).sample([0.5, 0.5])).toEqual([210, 30, 70, 128]);
    const parsed = parseProjectFile(saved);
    expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
    if (!parsed.ok) return;
    for (const theme of ['coloured', 'parchment'] as const) {
      setProjectTheme(parsed.project, theme);
      const themeBase = rgba(
        mapThemePalette(theme).biomeColors[BiomeCode.Forest],
      );
      closeColor(
        (await output(parsed.project))([33.5, 32.5]),
        blend(themeBase, [210, 30, 70, 128]),
      );
      const look = Reflect.get(parsed.project.settings, 'biomeLooks')?.[
        BiomeCode.Forest
      ];
      expect(look?.mode).toBe('png');
      if (!look || look.mode !== 'png')
        throw new Error('Expected the reopened Forest PNG look');
      expect(look.png).toEqual(png);
    }
  });

  it('T2 canvas PNG joined tiles and self-contained SVG agree on independent bounds coverage and nonperiod phase samples including capped and partial maps', async () => {
    const tileSize = EXPORT_TILE_SIZES[0];
    expect(tileSize % image.width).not.toBe(0);
    const wide = land(tileSize + CELL_SIZE * 8 + 1, 129);
    wide.settings.biomeTextures = true;
    const { buildBiomeTextureTiles } = await import('../map/biome-textures');
    const builtIn = buildBiomeTextureTiles('coloured').get(BiomeCode.Forest)!;
    const offset =
      ((54 % builtIn.height) * builtIn.width + (34 % builtIn.width)) * 4;
    const expectedBuiltIn = Array.from(
      builtIn.data.slice(offset, offset + 4),
    ) as unknown as Rgba;
    // Establish the recorder's raster fallback and SVG mask semantics on existing T1 behaviour.
    for (const kind of ['png', 'tile', 'svg'] as const)
      closeColor((await output(wide, kind))([34, 54]), expectedBuiltIn);
    const mixed = land(129, 129, true);
    expect(buildCoastline(mixed).biomes?.regions.length).toBeGreaterThan(1);
    const uniform = land(129, 129, true);
    for (let i = 0; i < uniform.biome.length; i++)
      if (uniform.terrain[i] === TerrainCode.Land)
        uniform.biome[i] = BiomeCode.Forest;
    const side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS)) + 1;
    const capped = land(side * CELL_SIZE, side * CELL_SIZE);
    for (let row = 0; row < capped.rows; row++)
      for (let col = 0; col < capped.columns; col++)
        if ((row + col) % 2 === 0) {
          const i = row * capped.columns + col;
          capped.terrain[i] = TerrainCode.Sea;
          capped.biome[i] = BiomeCode.None;
        }
    expect(countCoastalCells(capped)).toBeGreaterThan(MAX_COASTAL_CELLS);
    for (const project of [mixed, uniform, wide, capped]) {
      looks(project, { [BiomeCode.Forest]: { mode: 'png', png } });
      const coordinates: PointPair[] =
        project === capped
          ? [[6, 2]]
          : project === wide
            ? [
                [tileSize - 2, 54],
                [tileSize + 2, 54],
                [project.width - 0.5, 54],
              ]
            : [[34, 34]];
      const samples: Sample[] = [];
      {
        await mount(project);
        await vi.waitFor(() =>
          closeColor(
            live()(coordinates[0]),
            blend(
              rgba(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
              harness
                .probe(image)
                .sample([coordinates[0][0] % 3, coordinates[0][1] % 2]),
            ),
          ),
        );
        store.panBy(13, -7);
        store.zoomIn();
        drain();
        samples.push(live());
        fixture!.destroy();
        fixture = undefined;
      }
      for (const kind of ['png', 'tile', 'svg'] as const)
        samples.push(await output(project, kind));
      for (const sample of samples) {
        for (const point of coordinates)
          closeColor(
            sample(point),
            blend(
              rgba(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
              harness.probe(image).sample([point[0] % 3, point[1] % 2]),
            ),
          );
        closeColor(sample([-0.5, 54]), clear);
        closeColor(sample([project.width + 0.5, 54]), clear);
        if (project === mixed || project === uniform) {
          closeColor(
            sample([2, 2]),
            rgba(mapThemePalette('coloured').terrainColors[TerrainCode.Sea]),
          );
          closeColor(
            sample([86, 86]),
            rgba(mapThemePalette('coloured').terrainColors[TerrainCode.Water]),
          );
        }
      }
    }
    const hidden = land();
    looks(hidden, { [BiomeCode.Forest]: { mode: 'png', png } });
    setProjectLayerHidden(hidden, 'land', true);
    for (const kind of ['png', 'tile', 'svg'] as const)
      closeColor(
        (await output(hidden, kind))([34, 34]),
        rgba(HIDDEN_LAYER_COLOR),
      );
    const framed = land(256, 128);
    framed.settings.borderFrame = true;
    looks(framed, { [BiomeCode.Forest]: { mode: 'png', png } });
    const layout = frameLayout(framed);
    expect(layout).not.toBeNull();
    for (const kind of ['png', 'tile', 'svg'] as const)
      closeColor(
        (await output(framed, kind))([layout!.margin / 2, framed.height / 2]),
        rgba(mapThemePalette('coloured').terrainColors[TerrainCode.Land]),
      );
  }, 60000);

  it('CL3 A3 translucent imported PNG blends once on inward Forest fringe and does not leak into a neighboring smoothed biome', async () => {
    const project = land(64, 64);
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++)
        if (col >= 8 || row >= 8)
          project.biome[row * project.columns + col] = BiomeCode.Grass;
    const col = 7,
      row = 7,
      index = row * project.columns + col;
    project.terrain[index] = TerrainCode.Water;
    project.biome[index] = BiomeCode.None;
    expect(project.terrain[index - project.columns]).toBe(TerrainCode.Land);
    expect(project.biome[index - project.columns]).toBe(BiomeCode.Forest);

    // A transparent Grass look leaves a Forest fringe leak visible instead of painting over it.
    drawables.set(other.data, harness.image([90, 30, 210, 0]));
    looks(project, {
      [BiomeCode.Forest]: { mode: 'png', png },
      [BiomeCode.Grass]: { mode: 'png', png: other },
    });
    const geometry = buildCoastline(project);
    const polygons = (rings: readonly Float64Array[]): Polygon[] =>
      rings.map((ring) => {
        const points: Polygon = [];
        for (let i = 0; i < ring.length; i += 2)
          points.push([ring[i], ring[i + 1]]);
        return points;
      });
    const landRings = polygons(geometry.fillRings),
      regions = (geometry.biomes?.regions ?? []).map((region) => ({
        biome: region.biome,
        rings: polygons(region.rings),
      }));
    const candidates: { point: PointPair; owner: number }[] = [];
    for (let y = row * CELL_SIZE + 0.5; y < (row + 1) * CELL_SIZE; y++)
      for (let x = col * CELL_SIZE + 0.5; x < (col + 1) * CELL_SIZE; x++) {
        const point: PointPair = [x, y];
        if (!inside(landRings, point)) continue;
        const owners = regions.filter((region) => inside(region.rings, point));
        expect(owners).toHaveLength(1);
        candidates.push({ point, owner: owners[0].biome });
      }
    const forest = candidates.find(({ owner }) => owner === BiomeCode.Forest);
    expect(forest, 'raw non-Land, smoothed Land owned by Forest').toBeDefined();
    if (!forest) throw new Error('The fixture has no inward Forest sample');
    const neighbor = candidates.find(
      ({ point, owner }) =>
        owner === BiomeCode.Grass &&
        Math.hypot(point[0] - forest.point[0], point[1] - forest.point[1]) ===
          1,
    );
    expect(
      neighbor,
      'adjacent Grass ownership within the same candidate Forest fringe cell',
    ).toBeDefined();
    if (!neighbor) throw new Error('The fixture has no adjacent Grass sample');
    for (const { point } of [forest, neighbor]) {
      const rawIndex =
        Math.floor(point[1] / CELL_SIZE) * project.columns +
        Math.floor(point[0] / CELL_SIZE);
      expect(rawIndex).toBe(index);
      expect(project.terrain[rawIndex]).not.toBe(TerrainCode.Land);
      expect(inside(landRings, point)).toBe(true);
    }

    const palette = mapThemePalette('coloured');
    const source: Rgba =
      Math.floor(forest.point[0]) % 3 === 1
        ? [40, 180, 90, 128]
        : [210, 30, 70, 128];
    const expectedForest = blend(
      rgba(palette.biomeColors[BiomeCode.Forest]),
      source,
    );
    const expectedGrass = rgba(palette.biomeColors[BiomeCode.Grass]);
    const check = (sample: Sample): void => {
      closeColor(sample(forest.point), expectedForest);
      closeColor(sample(neighbor.point), expectedGrass);
    };
    await mount(project);
    await vi.waitFor(() => check(live()));
    for (const kind of ['png', 'tile', 'svg'] as const)
      check(await output(project, kind));
  });

  it('T2 PNG tile and SVG exports keep captured looks when live replacement removal and Undo race required preparation', async () => {
    for (const kind of ['png', 'tile', 'svg'] as const) {
      images.retain({});
      const project = land();
      looks(project, { [BiomeCode.Forest]: { mode: 'png', png } });
      store.loadProject(project);
      let release!: () => void;
      gate = new Promise((resolve) => {
        release = resolve;
      });
      const decode = vi.mocked(TestBed.inject(IconDecoder).decode);
      decode.mockClear();
      const pending = output(project, kind);
      await vi.waitFor(() => expect(decode).toHaveBeenCalled());
      edit({ type: 'install-png', png: other });
      edit({ type: 'remove-png' });
      store.undo();
      release();
      const result = await pending;
      closeColor(
        result([33.5, 32.5]),
        blend(
          rgba(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]),
          [210, 30, 70, 128],
        ),
      );
      const look = Reflect.get(store.project.settings, 'biomeLooks')?.[
        BiomeCode.Forest
      ];
      expect(look?.mode).toBe('png');
      if (!look || look.mode !== 'png')
        throw new Error('Expected the restored Forest PNG look');
      expect(look.png).toEqual(other);
    }
  });

  it('T2 a late live PNG preparation cannot replace a newer Manual colour', async () => {
    const project = land(128, 128, true);
    let release!: () => void;
    gate = new Promise((resolve) => {
      release = resolve;
    });
    looks(project, { [BiomeCode.Forest]: { mode: 'png', png } });
    await mount(project);
    const decoder = vi.mocked(TestBed.inject(IconDecoder).decode);
    await vi.waitFor(() => expect(decoder).toHaveBeenCalled());
    edit({ type: 'select', mode: 'manual' });
    edit({ type: 'color', color: '#123456' });
    await vi.waitFor(() => closeColor(live()([34, 34]), rgba('#123456')));
    release();
    await images.decode(png);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    closeColor(live()([34, 34]), rgba('#123456'));
  });

  it('T2 required image and pattern failures report canvas errors and reject PNG tile and SVG instead of flat success', async () => {
    const project = land(128, 128, true);
    looks(project, { [BiomeCode.Forest]: { mode: 'png', png } });
    failure = true;
    for (const kind of ['png', 'tile', 'svg'] as const)
      await expect(output(project, kind)).rejects.toThrow(/biome|texture/i);
    await mount(project);
    await vi.waitFor(() =>
      expect(store.canvasMessage()).toMatch(/biome|texture/i),
    );
    fixture!.destroy();
    fixture = undefined;
    failure = false;
    harness.failPatterns = true;
    for (const kind of ['png', 'tile', 'svg'] as const)
      await expect(output(project, kind)).rejects.toThrow(/biome|texture/i);
    await mount(snapshotProject(project));
    await vi.waitFor(() => {
      live();
      expect(store.canvasMessage()).toMatch(/biome|texture/i);
    });
  });
});
