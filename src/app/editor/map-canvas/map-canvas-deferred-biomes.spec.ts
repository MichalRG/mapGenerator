import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import type { BiomeTextureCoverage as Coverage } from '../../map/biome-texture-render';
import { buildBiomeTextureTiles } from '../../map/biome-textures';
import { buildCoastline } from '../../map/coastline';
import { EXPORT_TILE_SIZES } from '../../map/export-tile-choices';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../../map/map-project';
import { renderCells } from '../../map/raster-renderer';
import { SvgRecordingContext } from '../../map/svg-recording-context';
import { mapThemePalette } from '../../map/themes';
import { LIVE_COASTLINE_MAX_CELLS } from '../coastline-schedule';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { PngEncoder, snapshotProject } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TextureImages } from '../texture-images';
import { TileEncoder } from '../tile-encoder';
import { MapCanvas } from './map-canvas';

type Pair = readonly [number, number];
type Color = readonly [number, number, number, number];
type Sample = (point: Pair) => Color;
type Matrix = readonly [number, number, number, number, number, number];
type Ring = Pair[];
const transparent: Color = [0, 0, 0, 0];
const identity: Matrix = [1, 0, 0, 1, 0, 0];
const texture = {
  name: 'Leaf',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAFUlEQVR4nGO4JOfWoLElqgFEMyBzAIZ8CkWuj2XTAAAAAElFTkSuQmCC',
};
const prepared = new WeakMap<object, Sample>();
const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (key: number) => pending.delete(key));
  return { pending };
});

function rgb(hex: string): Color {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
    255,
  ];
}

function over(base: Color, top: Color, opacity = 1): Color {
  const a = (top[3] / 255) * opacity;
  const b = base[3] / 255;
  const alpha = a + b * (1 - a);
  return alpha
    ? [
        (top[0] * a + base[0] * b * (1 - a)) / alpha,
        (top[1] * a + base[1] * b * (1 - a)) / alpha,
        (top[2] * a + base[2] * b * (1 - a)) / alpha,
        alpha * 255,
      ]
    : transparent;
}

function near(actual: Color, expected: Color): boolean {
  return actual.every((value, i) => Math.abs(value - expected[i]) <= 2);
}

function multiply(a: Matrix, b: readonly number[]): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function inverse([x, y]: Pair, m: Matrix): Pair {
  const determinant = m[0] * m[3] - m[1] * m[2];
  return [
    (m[3] * (x - m[4]) - m[2] * (y - m[5])) / determinant,
    (-m[1] * (x - m[4]) + m[0] * (y - m[5])) / determinant,
  ];
}

function inside(rings: readonly Ring[], [x, y]: Pair): boolean {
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

function rectangle([x, y, w, h]: readonly number[]): Ring {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

interface PatternSample {
  sample: Sample;
  width: number;
  height: number;
}

// Canvas pixel storage only: the mounted renderer supplies paths, clips, transforms and paint order.
class Surface {
  private operations: ((point: Pair, previous: Color) => Color)[] = [];
  private rings: Ring[] = [];
  private state = {
    matrix: identity,
    style: '#000000' as unknown,
    alpha: 1,
    composite: 'source-over',
    clips: [] as ((point: Pair) => boolean)[],
  };
  private stack: (typeof this.state)[] = [];
  readonly context: CanvasRenderingContext2D;

  constructor(
    readonly harness: CanvasHarness,
    readonly canvas?: HTMLCanvasElement,
  ) {
    const properties: Record<string, unknown> = { canvas };
    this.context = new Proxy(properties, {
      get: (target, key) => {
        if (key === 'globalAlpha') return this.state.alpha;
        if (key === 'fillStyle') return this.state.style;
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
        return transparent;
      return operations.reduce(
        (color, operation) => operation(point, color),
        transparent,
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
      this.state.composite = String(args[0]);
    else if (name === 'beginPath') this.rings = [];
    else if (name === 'moveTo') this.rings.push([[n[0], n[1]]]);
    else if (name === 'lineTo') this.rings.at(-1)?.push([n[0], n[1]]);
    else if (name === 'rect') this.rings.push(rectangle(n));
    else if (name === 'transform')
      this.state.matrix = multiply(this.state.matrix, n);
    else if (name === 'setTransform')
      this.state.matrix = n.slice(0, 6) as unknown as Matrix;
    else if (name === 'resetTransform') this.state.matrix = identity;
    else if (name === 'translate')
      this.state.matrix = multiply(this.state.matrix, [1, 0, 0, 1, n[0], n[1]]);
    else if (name === 'scale')
      this.state.matrix = multiply(this.state.matrix, [n[0], 0, 0, n[1], 0, 0]);
    else if (name === 'clip') {
      const rings = this.rings.map((ring) => ring.slice()),
        matrix = this.state.matrix;
      this.state.clips.push((point) => inside(rings, inverse(point, matrix)));
    } else if (name === 'fill' || name === 'fillRect' || name === 'clearRect') {
      this.paint(
        name === 'fill'
          ? this.rings.map((ring) => ring.slice())
          : [rectangle(n)],
        name === 'clearRect' ? () => transparent : this.style(this.state.style),
        name === 'clearRect',
      );
    } else if (name === 'createImageData' || name === 'getImageData') {
      const [width, height] = name === 'createImageData' ? n : n.slice(2);
      return {
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
        colorSpace: 'srgb',
      };
    } else if (name === 'putImageData') {
      const image = args[0] as ImageData,
        bytes = image.data.slice();
      const [dx, dy] = n.slice(1, 3);
      const dirty =
        args.length >= 7 ? n.slice(3, 7) : [0, 0, image.width, image.height];
      this.operations.push((point, previous) => {
        const x = Math.floor(point[0] - dx),
          y = Math.floor(point[1] - dy);
        if (
          x < dirty[0] ||
          y < dirty[1] ||
          x >= dirty[0] + dirty[2] ||
          y >= dirty[1] + dirty[3]
        )
          return previous;
        const i = (y * image.width + x) * 4;
        return [bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]];
      });
      if (this.canvas) prepared.set(this.canvas, this.freeze());
    } else if (name === 'createPattern') {
      const source = args[0] as HTMLCanvasElement;
      return {
        sample: prepared.get(source) ?? this.harness.surface(source).freeze(),
        width: source.width,
        height: source.height,
      } satisfies PatternSample;
    } else if (name === 'drawImage' || name === 'drawEmbeddedImage') {
      const source = args[0] as HTMLCanvasElement;
      const encoded =
        name === 'drawEmbeddedImage'
          ? this.harness.urls.get(String(source))
          : undefined;
      const sample =
        encoded?.sample ??
        prepared.get(source) ??
        this.harness.surface(source).freeze();
      const width = encoded?.width ?? source.width,
        height = encoded?.height ?? source.height;
      const [sx, sy, sw, sh, dx, dy, dw, dh] =
        args.length === 9
          ? n.slice(1)
          : [
              0,
              0,
              width,
              height,
              n[1],
              n[2],
              ...(args.length >= 5 ? n.slice(3, 5) : [width, height]),
            ];
      this.paint([rectangle([dx, dy, dw, dh])], ([x, y]) =>
        sample([sx + ((x - dx) * sw) / dw, sy + ((y - dy) * sh) / dh]),
      );
    } else if (name === 'fillRasterMask') {
      const mask = this.harness.urls.get(String(args[0]));
      if (!mask) throw new Error('No recorded PNG mask');
      const style = this.style(this.state.style);
      this.paint([rectangle([0, 0, n[1], n[2]])], (point) => {
        const color = style(point);
        const coverage = mask.sample([
          (point[0] * mask.width) / n[1],
          (point[1] * mask.height) / n[2],
        ]);
        return [
          color[0],
          color[1],
          color[2],
          (color[3] * coverage[0] * coverage[3]) / 255 ** 2,
        ];
      });
    } else if (name === 'getLineDash') return [];
    else if (name === 'measureText')
      return { width: String(args[0]).length * 8 };
    return undefined;
  }

  private style(value: unknown): Sample {
    if (value && typeof value === 'object' && 'sample' in value) {
      const tile = value as PatternSample;
      return ([x, y]) =>
        tile.sample([
          ((x % tile.width) + tile.width) % tile.width,
          ((y % tile.height) + tile.height) % tile.height,
        ]);
    }
    const text = String(value);
    if (/^#[0-9a-f]{6}$/i.test(text)) return () => rgb(text);
    const match =
      /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(text);
    return match
      ? () => [
          Number(match[1]),
          Number(match[2]),
          Number(match[3]),
          Number(match[4] ?? 1) * 255,
        ]
      : () => transparent;
  }

  private paint(rings: Ring[], sample: Sample, clear = false): void {
    const state = { ...this.state, clips: this.state.clips.slice() };
    this.operations.push((point, previous) => {
      const local = inverse(point, state.matrix);
      if (!inside(rings, local) || !state.clips.every((clip) => clip(point)))
        return previous;
      if (clear) return transparent;
      const color = sample(local);
      if (state.composite === 'destination-out')
        return [
          previous[0],
          previous[1],
          previous[2],
          previous[3] * (1 - (color[3] / 255) * state.alpha),
        ];
      return over(previous, color, state.alpha);
    });
  }
}

class CanvasHarness {
  readonly surfaces = new Map<object, Surface>();
  readonly outputs: Sample[] = [];
  readonly svg: Surface[] = [];
  readonly urls = new Map<string, PatternSample>();

  surface(source: object): Surface {
    let surface = this.surfaces.get(source);
    if (!surface) {
      surface = new Surface(
        this,
        source instanceof HTMLCanvasElement ? source : undefined,
      );
      this.surfaces.set(source, surface);
    }
    return surface;
  }

  install(): void {
    const harness = this;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return harness.surface(this).context;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        harness.outputs.push(harness.surface(this).freeze());
        callback(new Blob(['recorded PNG'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        const url = `data:image/png;base64,${btoa(`cl1-${harness.urls.size}`)}`;
        harness.urls.set(url, {
          sample: harness.surface(this).freeze(),
          width: this.width,
          height: this.height,
        });
        return url;
      },
    );
    const tokens = new Map<unknown, unknown>(),
      depths = new WeakMap<object, number>();
    const record = (context: object): Surface => {
      if (!harness.surfaces.has(context))
        harness.svg.push(harness.surface(context));
      return harness.surface(context);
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
      )!;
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

function map(deferred = true): MapProject {
  const side = Math.floor(Math.sqrt(LIVE_COASTLINE_MAX_CELLS));
  const project = createMapProject({
    width: (side + (deferred ? 1 : 0)) * CELL_SIZE,
    height: side * CELL_SIZE,
  });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  for (let row = 8; row < 16; row++)
    for (let col = 8; col < 16; col++)
      project.biome[row * project.columns + col] = BiomeCode.Sand;
  project.settings.biomeTextures = true;
  return project;
}

interface GeometryBoundary {
  rebuildCoastline(): void;
}

describe('CL1 scheduled deferred biome coverage', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore;
  let images: TextureImages;
  let harness: CanvasHarness;
  const points: Pair[] = [
    [102.5, 102.5],
    [166.5, 102.5],
    [230.5, 166.5],
  ];
  const tiles = buildBiomeTextureTiles('coloured');
  const neighbours: Pair[] = [];
  for (let y = 130; y < 138; y++)
    for (let x = 162; x < 170; x++) neighbours.push([x + 0.5, y + 0.5]);
  const neighbour = neighbours.find(
    (point) =>
      !near(
        generatedColor(point, BiomeCode.Grass),
        rgb(mapThemePalette('coloured').biomeColors[BiomeCode.Grass]),
      ),
  )!;

  function drain(): void {
    for (let pass = 0; pass < 30 && frames.pending.size; pass++)
      for (const [id, callback] of [...frames.pending])
        if (frames.pending.delete(id)) callback(0);
    expect(frames.pending.size, 'scheduled canvas frames settle').toBe(0);
  }

  beforeEach(async () => {
    // Lazy texture promises retain canvases (and failed preparations) from earlier recording suites.
    vi.resetModules();
    harness = new CanvasHarness();
    harness.install();
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ImageData',
      class {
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
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    const imported = document.createElement('canvas');
    imported.width = 3;
    imported.height = 2;
    const ctx = harness.surface(imported).context;
    const pixels = ctx.createImageData(imported.width, imported.height);
    for (let i = 0; i < pixels.data.length; i += 4)
      pixels.data.set([210, 30, 70, 128], i);
    ctx.putImageData(pixels, 0, 0);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        {
          provide: IconDecoder,
          useValue: {
            decode: async () => ({
              image: imported,
              width: imported.width,
              height: imported.height,
            }),
          },
        },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    images = TestBed.inject(TextureImages);
  });

  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    TestBed.resetTestingModule();
    drain();
    vi.restoreAllMocks();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  function live(): Sample {
    const canvases = Array.from(
      (
        fixture!.nativeElement as HTMLElement
      ).querySelectorAll<HTMLCanvasElement>('.konvajs-content canvas'),
    );
    expect(
      canvases.length,
      'the mounted stage has displayed layers',
    ).toBeGreaterThan(0);
    const layers = canvases.map((canvas) => ({
      sample: harness.surface(canvas).freeze(),
      ratio: canvas.width / 640,
    }));
    const view = store.view();
    return ([x, y]) =>
      layers.reduce(
        (color, layer) =>
          over(
            color,
            layer.sample([
              (x * view.scale + view.x) * layer.ratio,
              (y * view.scale + view.y) * layer.ratio,
            ]),
          ),
        transparent,
      );
  }

  function raster(point: Pair): Color {
    const project = store.project;
    const pixels = {
      width: project.columns,
      height: project.rows,
      data: new Uint8ClampedArray(project.terrain.length * 4),
    };
    renderCells(project, pixels, undefined, store.theme());
    const i =
      (Math.floor(point[1] / CELL_SIZE) * project.columns +
        Math.floor(point[0] / CELL_SIZE)) *
      4;
    return [
      pixels.data[i],
      pixels.data[i + 1],
      pixels.data[i + 2],
      pixels.data[i + 3],
    ];
  }

  async function mount(project: MapProject): Promise<void> {
    store.loadProject(project);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    drain();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    await vi.waitFor(
      () => {
        drain();
        const screen = live();
        expect(screen(neighbour)[3]).toBe(255);
        const flat = raster(neighbour);
        const patch: Pair[] = [];
        for (let y = 130; y < 138; y++)
          for (let x = 162; x < 170; x++) patch.push([x + 0.5, y + 0.5]);
        expect(
          patch.some((point) => !near(screen(point), flat)),
          'visible procedural coverage is ready',
        ).toBe(true);
      },
      { timeout: 5000 },
    );
  }

  function update(
    tool: 'forest' | 'sea' | 'water' | 'land',
    index: number,
  ): void {
    const point = { x: points[index][0], y: points[index][1] };
    if (!index) {
      store.selectTool(tool);
      store.setBrushRadius(CELL_SIZE * 2);
      store.beginStroke(point);
    } else store.extendStroke(point);
    drain();
  }

  function generatedColor(point: Pair, biome: BiomeCode): Color {
    const tile = tiles.get(biome)!;
    const offset =
      ((Math.floor(point[1]) % tile.height) * tile.width +
        (Math.floor(point[0]) % tile.width)) *
      4;
    return [
      tile.data[offset],
      tile.data[offset + 1],
      tile.data[offset + 2],
      tile.data[offset + 3],
    ];
  }

  function expectCurrent(point: Pair): void {
    const project = store.project;
    const i =
      Math.floor(point[1] / CELL_SIZE) * project.columns +
      Math.floor(point[0] / CELL_SIZE);
    const actual = live()(point);
    if (project.terrain[i] !== TerrainCode.Land) {
      expect
        .soft(
          near(actual, raster(point)),
          `water at ${point} has no obsolete land coverage`,
        )
        .toBe(true);
      return;
    }
    const expected = generatedColor(point, project.biome[i] as BiomeCode);
    expect
      .soft(
        near(actual, raster(point)) || near(actual, expected),
        `land at ${point} shows only its current texture or raster fallback`,
      )
      .toBe(true);
  }

  it('CL1 scheduled biome press and two extensions never display the previous texture and preserve neighbouring coverage', async () => {
    await mount(map());
    const before = live();
    expect(
      near(before(neighbour), raster(neighbour)),
      'the untouched neighbour starts with distinguishable visible texture',
    ).toBe(false);
    for (let i = 0; i < points.length; i++) {
      update('forest', i);
      const current = live();
      expect(
        store.project.biome[
          Math.floor(points[i][1] / CELL_SIZE) * store.project.columns +
            Math.floor(points[i][0] / CELL_SIZE)
        ],
      ).toBe(BiomeCode.Forest);
      expect
        .soft(
          near(current(points[i]), before(points[i])),
          `update ${i} cannot retain old Grass texture`,
        )
        .toBe(false);
      expectCurrent(points[i]);
      expect(
        near(current(neighbour), before(neighbour)),
        'unedited nearby coverage remains',
      ).toBe(true);
    }
  });

  it('CL1 scheduled terrain updates remove old land texture for Sea Water and newly painted Land before release', async () => {
    for (const tool of ['sea', 'water', 'land'] as const) {
      if (fixture) {
        fixture.destroy();
        fixture = undefined;
        drain();
      }
      const project = map();
      if (tool === 'land') {
        // A lake surrounded by textured land also exercises stale inward-fringe coverage.
        for (const [x, y] of points)
          for (
            let row = Math.floor(y / CELL_SIZE) - 2;
            row <= Math.floor(y / CELL_SIZE) + 2;
            row++
          )
            for (
              let col = Math.floor(x / CELL_SIZE) - 2;
              col <= Math.floor(x / CELL_SIZE) + 2;
              col++
            ) {
              const i = row * project.columns + col;
              project.terrain[i] = TerrainCode.Water;
              project.biome[i] = BiomeCode.None;
            }
      }
      // Establish readiness on unchanged land; the newly painted lake is checked separately.
      const geometry = buildCoastline(project);
      expect(
        geometry.biomes!.regions.length,
        'the source includes smooth biome coverage',
      ).toBeGreaterThan(1);
      if (tool === 'land')
        expect(
          geometry.fringe.some((cell) => cell.side === 'inside'),
          'the lake includes inward-fringe coverage',
        ).toBe(true);
      await mount(project);
      const before = live()(neighbour);
      for (let i = 0; i < points.length; i++) {
        update(tool, i);
        const index =
          Math.floor(points[i][1] / CELL_SIZE) * project.columns +
          Math.floor(points[i][0] / CELL_SIZE);
        expect(project.terrain[index]).toBe(
          tool === 'sea'
            ? TerrainCode.Sea
            : tool === 'water'
              ? TerrainCode.Water
              : TerrainCode.Land,
        );
        expectCurrent(points[i]);
        expect(near(live()(neighbour), before)).toBe(true);
      }
      store.endStroke();
      drain();
    }
  });

  it('CL1 localized deferred frames avoid geometry rebuilds full raster scans and whole coverage replay then rebuild once on release', async () => {
    await mount(map());
    const { BiomeTextureCoverage } =
      await import('../../map/biome-texture-render');
    const geometry = vi.spyOn(
      fixture!.componentInstance as unknown as GeometryBoundary,
      'rebuildCoastline',
    );
    let replays = 0;
    const paint = BiomeTextureCoverage.prototype.paint;
    vi.spyOn(BiomeTextureCoverage.prototype, 'paint').mockImplementation(
      function (this: Coverage, ...args) {
        const result = paint.apply(this, args);
        const wrapped: typeof result = {
          ...result,
          draw(context) {
            replays++;
            result.draw(context);
          },
        };
        return wrapped;
      },
    );
    update('forest', 0);
    const firstReplay = replays;
    // Both numeric raster reads and the public coverage boundary stay observable without replacing them.
    let reads = 0;
    const original = store.project.biome,
      originalTerrain = store.project.terrain;
    const counting = (source: Uint8Array): Uint8Array =>
      new Proxy(source, {
        get: (target, key) => {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
          const value: unknown = Reflect.get(target, key, target);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    store.project.biome = counting(original);
    store.project.terrain = counting(originalTerrain);
    const changed: number[] = [];
    const subscription = store.regionChanged.subscribe((rect) =>
      changed.push(
        (rect.maxCol - rect.minCol + 1) * (rect.maxRow - rect.minRow + 1),
      ),
    );
    update('forest', 1);
    update('forest', 2);
    subscription.unsubscribe();
    expect(geometry).not.toHaveBeenCalled();
    expect(
      replays,
      'no replay of all texture coverage after initial deferral',
    ).toBe(firstReplay);
    expect(
      reads,
      'localized changes must not scan the whole grid',
    ).toBeLessThan(store.project.terrain.length);
    expect(changed.length).toBeGreaterThan(0);
    store.project.biome = original;
    store.project.terrain = originalTerrain;
    store.endStroke();
    expect(geometry).not.toHaveBeenCalled();
    drain();
    expect(geometry).toHaveBeenCalledTimes(1);
  });

  it('CL1 a grid at the live threshold still rebuilds coalesced active stroke frames', async () => {
    const project = map(false);
    expect(project.terrain.length).toBe(LIVE_COASTLINE_MAX_CELLS);
    await mount(project);
    const geometry = vi.spyOn(
      fixture!.componentInstance as unknown as GeometryBoundary,
      'rebuildCoastline',
    );
    store.selectTool('forest');
    store.setBrushRadius(CELL_SIZE * 2);
    store.beginStroke({ x: points[0][0], y: points[0][1] });
    store.extendStroke({ x: points[1][0], y: points[1][1] });
    expect(geometry).not.toHaveBeenCalled();
    drain();
    expect(geometry).toHaveBeenCalledTimes(1);
    store.extendStroke({ x: points[2][0], y: points[2][1] });
    drain();
    expect(geometry).toHaveBeenCalledTimes(2);
    store.endStroke();
    drain();
    expect(geometry).toHaveBeenCalledTimes(2);
  });

  it('CL1 full view redraws during deferral cannot resurrect texture on any earlier edited water cell', async () => {
    await mount(map());
    for (let i = 0; i < points.length; i++) update('water', i);
    store.panBy(20, 60);
    store.zoomIn();
    fixture!.detectChanges();
    await fixture!.whenStable();
    drain();
    const view = store.view();
    const viewport = fixture!.nativeElement as HTMLElement;
    for (const point of points) {
      const screenX = point[0] * view.scale + view.x;
      const screenY = point[1] * view.scale + view.y;
      expect(
        screenX,
        'sample remains inside the viewport',
      ).toBeGreaterThanOrEqual(0);
      expect(screenX, 'sample remains inside the viewport').toBeLessThan(
        viewport.clientWidth,
      );
      expect(
        screenY,
        'sample remains inside the viewport',
      ).toBeGreaterThanOrEqual(0);
      expect(screenY, 'sample remains inside the viewport').toBeLessThan(
        viewport.clientHeight,
      );
      expect(
        near(live()(point), raster(point)),
        'view redraw preserves every earlier water edit',
      ).toBe(true);
    }
    store.endStroke();
    drain();
    for (const point of points)
      expect(near(live()(point), raster(point))).toBe(true);
  });

  it('CL1 settled scheduled coverage matches PNG joined tiles and SVG for built-in manual and imported looks with visibility', async () => {
    const project = map();
    project.settings.biomeLooks = {
      [BiomeCode.Forest]: { mode: 'manual', color: '#123456' },
      [BiomeCode.Sand]: { mode: 'png', png: texture },
    };
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++)
        if (row > 60 && row < 100)
          project.biome[row * project.columns + col] = BiomeCode.Sand;
    await mount(project);
    for (let i = 0; i < points.length; i++) update('forest', i);
    store.endStroke();
    drain();
    store.selectTool('water');
    store.beginStroke({ x: 300, y: 102 });
    store.extendStroke({ x: 364, y: 102 });
    store.extendStroke({ x: 428, y: 102 });
    drain();
    store.endStroke();
    drain();
    for (const [tool, y] of [
      ['sand', 202.5],
      ['rocks', 490.5],
    ] as const) {
      store.selectTool(tool);
      store.beginStroke({ x: points[0][0], y });
      drain();
      store.extendStroke({ x: points[1][0], y });
      drain();
      store.extendStroke({ x: points[2][0], y });
      drain();
      store.endStroke();
      drain();
    }
    expect(near(live()(points[1]), rgb('#123456'))).toBe(true);
    expect(near(live()([364, 102]), raster([364, 102]))).toBe(true);
    const importedPoint: Pair = [166.5, 202.5];
    expect(
      near(
        live()(importedPoint),
        over(raster(importedPoint), [210, 30, 70, 128]),
      ),
      'release restores the imported overlay on changed land',
    ).toBe(true);
    const rockCandidates: Pair[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        rockCandidates.push([166.5 + dx, 490.5 + dy]);
    const rockPoint = rockCandidates.find(
      (point) => !near(generatedColor(point, BiomeCode.Rocks), raster(point)),
    );
    expect(
      rockPoint,
      'the restored built-in motif differs from its raster fallback',
    ).toBeDefined();
    expect(
      near(live()(rockPoint!), generatedColor(rockPoint!, BiomeCode.Rocks)),
      'release restores the built-in motif on changed land',
    ).toBe(true);
    const seam = EXPORT_TILE_SIZES[0];
    expect(project.width).toBeGreaterThan(seam);
    const samples: Pair[] = [
      points[1],
      [364, 102],
      [166, 300],
      [166, 500],
      importedPoint,
      rockPoint!,
      [seam - CELL_SIZE / 2, 300],
      [seam + CELL_SIZE / 2, 300],
    ];
    for (const visible of [true, false]) {
      store.setLayerVisible('land', visible);
      fixture!.detectChanges();
      drain();
      const screen = live();
      await new PngEncoder().encode(project, undefined, images);
      const png = harness.outputs.at(-1)!;
      const job = await new TileEncoder().prepareSnapshot(
        snapshotProject(project),
        undefined,
        images,
        { format: 'png', scale: 1, tileSize: seam },
      );
      const tiles: {
        x: number;
        y: number;
        width: number;
        height: number;
        sample: Sample;
      }[] = [];
      try {
        for (const tile of job.grid.tiles) {
          await job.encodeTile(tile);
          tiles.push({ ...tile, sample: harness.outputs.at(-1)! });
        }
      } finally {
        job.release();
      }
      const blob = await new SvgEncoder().encode(project, undefined, images);
      expect(blob.size).toBeGreaterThan(0);
      const svg = harness.svg.at(-1)!.freeze();
      for (const point of samples) {
        const tile = tiles.find(
          (t) =>
            point[0] >= t.x &&
            point[0] < t.x + t.width &&
            point[1] >= t.y &&
            point[1] < t.y + t.height,
        )!;
        expect(
          tile,
          'a joined tile covers the requested map point',
        ).toBeDefined();
        const expected = screen(point);
        expect(
          near(png(point), expected),
          `PNG at ${point} visible=${visible}`,
        ).toBe(true);
        expect(
          near(tile.sample([point[0] - tile.x, point[1] - tile.y]), expected),
          `joined tile at ${point}`,
        ).toBe(true);
        expect(near(svg(point), expected), `SVG at ${point}`).toBe(true);
      }
      if (visible) {
        expect(
          near(
            screen([166, 300]),
            rgb(mapThemePalette('coloured').biomeColors[BiomeCode.Sand]),
          ),
        ).toBe(false);
      }
    }
    expect(store.canvasMessage()).toBe('');
  });
});
