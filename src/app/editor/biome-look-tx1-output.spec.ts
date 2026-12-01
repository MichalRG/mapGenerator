import { isPaintableBiome, projectBiomeLook } from '../map/biome-looks';
import { BIOME_TYPES, BiomeCode, TerrainCode } from '../map/catalog';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { renderMapImage } from '../map/raster-renderer';
import {
  greyscaleColor,
  projectTheme,
  setProjectTheme,
  type MapTheme,
} from '../map/themes';
import type { TextureSource } from './texture-images';
import { EditorStore } from './editor-store';

type Coord = readonly [number, number];
type Rgba = readonly [number, number, number, number];
type Sample = (point: Coord) => Rgba;
type Polygon = Coord[];
const clear: Rgba = [0, 0, 0, 0];
const globalPng = {
  name: 'Global land',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};
const biomePng = {
  name: 'Transparent biome',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIkrvUAMMMyBwAiDQKvdr5HGoAAAAASUVORK5CYII=',
};
const rgba = (hex: string): Rgba => [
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
function inside(rings: readonly Polygon[], [x, y]: Coord): boolean {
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
const rectangle = (x: number, y: number, w: number, h: number): Polygon => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
interface RecordedPattern {
  sample: Sample;
  width: number;
  height: number;
  setTransform(matrix: { a?: number; d?: number }): void;
}

// Canvas storage, rectangular/polygon clipping and source-over only. Map decisions stay in production.
class Surface {
  private operations: ((p: Coord, old: Rgba) => Rgba)[] = [];
  private rings: Polygon[] = [];
  private state = {
    x: 0,
    y: 0,
    sx: 1,
    sy: 1,
    style: '#000000' as unknown,
    alpha: 1,
    clips: [] as ((p: Coord) => boolean)[],
  };
  private stack: (typeof this.state)[] = [];
  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly recorder: Recording,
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
      const text = this.state.style;
      if (/^#[0-9a-f]{6}$/i.test(text)) return () => rgba(text);
      const match =
        /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(
          text,
        );
      if (match)
        return () => [
          Number(match[1]),
          Number(match[2]),
          Number(match[3]),
          Number(match[4] ?? 1) * 255,
        ];
      return () => clear;
    }
    const pattern = this.state.style as RecordedPattern;
    return ([x, y]) =>
      pattern.sample([
        ((x % pattern.width) + pattern.width) % pattern.width,
        ((y % pattern.height) + pattern.height) % pattern.height,
      ]);
  }
  private paint(rings: Polygon[], sample: Sample, replace = false): void {
    const state = { ...this.state, clips: this.state.clips.slice() };
    this.operations.push((point, old) => {
      const local: Coord = [
        (point[0] - state.x) / state.sx,
        (point[1] - state.y) / state.sy,
      ];
      if (!inside(rings, local) || !state.clips.every((clip) => clip(point)))
        return old;
      return replace ? sample(local) : blend(old, sample(local), state.alpha);
    });
  }
  context(): CanvasRenderingContext2D {
    const methods: Record<string, unknown> = {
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
      rect: (x: number, y: number, w: number, h: number) =>
        this.rings.push(rectangle(x, y, w, h)),
      closePath() {},
      clip: () => {
        const rings = this.rings.map((ring) => ring.slice()),
          state = { ...this.state };
        this.state.clips.push((p) =>
          inside(rings, [
            (p[0] - state.x) / state.sx,
            (p[1] - state.y) / state.sy,
          ]),
        );
      },
      fill: () =>
        this.paint(
          this.rings.map((ring) => ring.slice()),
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
      setTransform: (
        a: number,
        _b: number,
        _c: number,
        d: number,
        e: number,
        f: number,
      ) => Object.assign(this.state, { sx: a, sy: d, x: e, y: f }),
      createImageData: (width: number, height: number) => ({
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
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
        return { width, height, data };
      },
      putImageData: (image: ImageData, x: number, y: number) => {
        const bytes = image.data.slice(),
          width = image.width,
          height = image.height;
        this.operations.push(([px, py], old) => {
          const col = Math.floor(px - x),
            row = Math.floor(py - y);
          if (col < 0 || row < 0 || col >= width || row >= height) return old;
          const i = (row * width + col) * 4;
          return [bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]];
        });
      },
      drawImage: (
        image: HTMLCanvasElement,
        x: number,
        y: number,
        w = image.width,
        h = image.height,
      ) => {
        const sample = this.recorder.surface(image).freeze(),
          width = image.width,
          height = image.height;
        this.paint([rectangle(x, y, w, h)], ([px, py]) =>
          sample([((px - x) * width) / w, ((py - y) * height) / h]),
        );
      },
      createPattern: (image: HTMLCanvasElement) => {
        const width = image.width,
          height = image.height;
        return {
          width,
          height,
          sample: this.recorder.surface(image).freeze(),
          setTransform(
            this: RecordedPattern,
            matrix: { a?: number; d?: number },
          ) {
            this.width = width * (matrix.a ?? 1);
            this.height = height * (matrix.d ?? 1);
          },
        } satisfies RecordedPattern;
      },
      createLinearGradient: () => ({ addColorStop() {} }),
      measureText: (text: string) => ({ width: text.length * 8 }),
      getLineDash: () => [],
      stroke() {},
      strokeRect() {},
      setLineDash() {},
    };
    return new Proxy(methods, {
      get: (target, key) => {
        if (key === 'globalAlpha') return this.state.alpha;
        if (key === 'fillStyle') return this.state.style;
        return target[String(key)];
      },
      set: (target, key, value) => {
        if (key === 'globalAlpha') this.state.alpha = Number(value);
        else if (key === 'fillStyle') this.state.style = value;
        else target[String(key)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }
}
class Recording {
  private surfaces = new WeakMap<HTMLCanvasElement, Surface>();
  readonly outputs: Sample[] = [];
  readonly urls = new Map<
    string,
    { sample: Sample; width: number; height: number }
  >();
  surface(canvas: HTMLCanvasElement): Surface {
    let result = this.surfaces.get(canvas);
    if (!result) {
      result = new Surface(canvas, this);
      this.surfaces.set(canvas, result);
    }
    return result;
  }
  canvas(width: number, height: number): HTMLCanvasElement {
    const result = document.createElement('canvas');
    result.width = width;
    result.height = height;
    return result;
  }
  install(): void {
    const recorder = this;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return recorder.surface(this).context();
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        recorder.outputs.push(recorder.surface(this).freeze());
        callback(new Blob(['recorded PNG'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        const url = `data:image/png;base64,${btoa(`tx1-${recorder.urls.size}`)}`;
        recorder.urls.set(url, {
          sample: recorder.surface(this).freeze(),
          width: this.width,
          height: this.height,
        });
        return url;
      },
    );
    vi.stubGlobal(
      'ImageData',
      class RecordedPixels {
        constructor(
          readonly data: Uint8ClampedArray,
          readonly width: number,
          readonly height: number,
        ) {}
      },
    );
    vi.stubGlobal(
      'DOMMatrix',
      class RecordedMatrix {
        a = 1;
        d = 1;
        scaleSelf(x: number, y = x): this {
          this.a *= x;
          this.d *= y;
          return this;
        }
      },
    );
  }
}

function mixed(theme: MapTheme = 'parchment', width = 256): MapProject {
  const project = createMapProject({ width, height: 128 });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Forest);
  for (let row = 0; row < project.rows; row++)
    for (let col = 0; col < project.columns; col++) {
      const i = row * project.columns + col;
      if (col < 3 || row < 3) {
        project.terrain[i] = TerrainCode.Sea;
        project.biome[i] = BiomeCode.None;
      } else if (row >= project.rows / 2) project.biome[i] = BiomeCode.Grass;
    }
  setProjectTheme(project, theme);
  project.settings.biomeTextures = true;
  project.textures = { land: { ...globalPng } };
  return project;
}
const points: Coord[] = [
  [34.5, 34.5],
  [42.5, 42.5],
  [50.5, 34.5],
  [58.5, 42.5],
];
const unedited: Coord = [50.5, 102.5];
const later: Coord = [202.5, 102.5];
const differs = (
  a: Sample,
  b: Sample,
  probes: readonly Coord[] = points,
): boolean =>
  probes.some((p) => a(p).some((v, i) => Math.abs(v - b(p)[i]) > 2));
function interior(project: MapProject, biome: BiomeCode): Coord[] {
  const result: Coord[] = [];
  for (let row = 6; row < project.rows - 3; row += 2)
    for (let col = 6; col < project.columns - 3; col += 2) {
      if (
        [-2, 0, 2].every((dy) =>
          [-2, 0, 2].every((dx) => {
            const i = (row + dy) * project.columns + col + dx;
            return (
              project.terrain[i] === TerrainCode.Land &&
              project.biome[i] === biome
            );
          }),
        )
      )
        result.push([
          (col + 0.5) * project.cellSize,
          (row + 0.5) * project.cellSize,
        ]);
    }
  expect(
    result.length,
    'fixture has interior sample locations',
  ).toBeGreaterThan(0);
  return result;
}
function open(project: MapProject): MapProject {
  const result = parseProjectFile(serializeProject(project));
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('TX1 visible texture precedence at drawing boundaries', () => {
  let recording: Recording;
  let source: TextureSource;
  beforeEach(() => {
    vi.resetModules();
    recording = new Recording();
    recording.install();
    source = {
      load: async (texture, theme) => {
        const image = recording.canvas(31, 17),
          ctx = image.getContext('2d')!;
        const pixels = ctx.createImageData(image.width, image.height);
        for (let y = 0; y < image.height; y++)
          for (let x = 0; x < image.width; x++) {
            const color =
              texture.name === globalPng.name
                ? '#bf3571'
                : x < 15
                  ? '#239f57'
                  : '#57239f';
            const value = rgba(
              theme === 'monochrome' ? greyscaleColor(color) : color,
            );
            pixels.data.set(
              [
                value[0],
                value[1],
                value[2],
                texture.name === globalPng.name ? 255 : x < 8 ? 0 : 128,
              ],
              (y * image.width + x) * 4,
            );
          }
        ctx.putImageData(pixels, 0, 0);
        return { image, width: image.width, height: image.height };
      },
    };
  });
  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function png(project: MapProject): Promise<Sample> {
    const { PngEncoder } = await import('./png-export');
    await new PngEncoder().encode(project, undefined, source);
    expect(recording.outputs.length).toBeGreaterThan(0);
    return recording.outputs.at(-1)!;
  }
  async function expected(
    project: MapProject,
    biome: BiomeCode,
  ): Promise<Sample> {
    const { loadBiomeLooks } = await import('./biome-texture-drawing');
    const tile = (
      await loadBiomeLooks(project, projectTheme(project), source)
    ).tiles.get(biome);
    expect(tile, 'selected biome tile').toBeDefined();
    const sample = recording.surface(tile!).freeze(),
      width = tile!.width,
      height = tile!.height;
    return ([x, y]) => sample([x % width, y % height]);
  }
  async function controller(store: EditorStore, textures = source) {
    const { BiomeTextureCanvas } = await import('./biome-texture-canvas');
    const { drawVisibleCoastline } = await import('../map/coastline-render');
    let redraws = 0;
    const live = new BiomeTextureCanvas(
      store,
      () => true,
      () => {
        redraws++;
      },
      drawVisibleCoastline,
      textures,
    );
    async function sync(): Promise<void> {
      const previous = redraws;
      live.sync();
      await vi.waitFor(() => expect(redraws).toBeGreaterThan(previous));
    }
    async function draw(): Promise<Sample> {
      const { buildMapLayers } = await import('./png-export');
      const { texturePatternFill } = await import('./texture-patterns');
      const project = store.project,
        theme = store.theme();
      const surface = recording.canvas(project.width, project.height),
        ctx = surface.getContext('2d')!;
      const pixels = ctx.createImageData(project.width, project.height);
      renderMapImage(project, pixels, theme);
      ctx.putImageData(pixels, 0, 0);
      const { geometry, look } = buildMapLayers(project, theme);
      const drawable = project.textures?.land
        ? await source.load(project.textures.land, theme)
        : null;
      const pattern = drawable
        ? ctx.createPattern(drawable.image, 'repeat')
        : null;
      const fills = pattern
        ? {
            land: texturePatternFill(
              ctx,
              pattern,
              project.width,
              project.height,
            ),
          }
        : null;
      const drawn = live.draw(
        ctx,
        ctx,
        geometry,
        null,
        look,
        undefined,
        fills,
        false,
      );
      if (!drawn) {
        const { drawVisibleCoastline } =
          await import('../map/coastline-render');
        drawVisibleCoastline(
          ctx,
          geometry,
          { land: true, water: true },
          theme,
          look,
          undefined,
          fills,
        );
      }
      expect(store.canvasMessage()).toBe('');
      return recording.surface(surface).freeze();
    }
    return { live, sync, draw };
  }

  it('TX1 all biome choices change existing and future paint without a drawable global Land source', async () => {
    for (const { code } of BIOME_TYPES) {
      if (!isPaintableBiome(code)) continue;
      const project = mixed('coloured');
      project.biome.fill(code);
      const store = new EditorStore();
      store.loadProject(project);
      let before = await png(project);
      for (const edit of [
        { type: 'select-built-in', variant: 2 },
        { type: 'select-built-in', variant: 3 },
        { type: 'randomise', enabled: true },
      ] as const) {
        expect(store.setBiomeLook(project, code, edit)).toBe(true);
        const after = await png(project),
          selected = await expected(project, code);
        expect(
          differs(after, before, interior(project, code)),
          `${code}/${edit.type}`,
        ).toBe(true);
        for (const point of points) same(after(point), selected(point));
        before = after;
      }
      const tool = (await import('./tools')).TOOLS.find(
        (entry) => entry.brush?.kind === 'biome' && entry.brush.biome === code,
      );
      expect(tool).toBeDefined();
      const col = Math.floor(later[0] / project.cellSize),
        row = Math.floor(later[1] / project.cellSize);
      project.biome[row * project.columns + col] =
        code === BiomeCode.Grass ? BiomeCode.Sand : BiomeCode.Grass;
      store.selectTool(tool!.id);
      store.setBrushRadius(project.cellSize * 2);
      store.beginStroke({ x: later[0], y: later[1] });
      store.endStroke();
      same((await png(project))(later), (await expected(project, code))(later));
    }
  }, 60000);

  it('TX1 variant or checkbox alone overrides drawable global Land only for the edited biome in both paper themes', async () => {
    for (const theme of ['parchment', 'monochrome'] as const)
      for (const edit of [
        { type: 'select-built-in', variant: 2 },
        { type: 'randomise', enabled: true },
      ] as const) {
        const project = mixed(theme),
          store = new EditorStore();
        store.loadProject(project);
        const terrain = project.terrain.slice(),
          biomes = project.biome.slice(),
          original = JSON.stringify(project.textures);
        const before = await png(project),
          live = await controller(store);
        expect(store.setBiomeLook(project, BiomeCode.Forest, edit)).toBe(true);
        await live.sync();
        const after = await png(project),
          displayed = await live.draw(),
          selected = await expected(project, BiomeCode.Forest);
        expect(
          differs(after, before),
          `${theme}/${edit.type}: existing paint updates`,
        ).toBe(true);
        for (const point of points) {
          same(after(point), selected(point));
          same(displayed(point), after(point));
        }
        same(after(unedited), before(unedited));
        same(displayed(unedited), before(unedited));
        expect(project.terrain).toEqual(terrain);
        expect(project.biome).toEqual(biomes);
        expect(JSON.stringify(project.textures)).toBe(original);
        store.selectTool('forest');
        store.setBrushRadius(project.cellSize * 2);
        store.beginStroke({ x: later[0], y: later[1] });
        store.endStroke();
        await live.sync();
        same((await png(project))(later), selected(later));
        same((await live.draw())(later), selected(later));
      }
  }, 60000);

  it('TX1 returning to Built-in 1 with randomisation off remains visibly explicit after Save and Open', async () => {
    const project = mixed(),
      store = new EditorStore();
    store.loadProject(project);
    const original = await png(project);
    for (const edit of [
      { type: 'select-built-in', variant: 3 },
      { type: 'randomise', enabled: true },
      { type: 'select-built-in', variant: 1 },
      { type: 'randomise', enabled: false },
    ] as const)
      expect(store.setBiomeLook(project, BiomeCode.Forest, edit)).toBe(true);
    const reopened = open(project),
      after = await png(reopened),
      selected = await expected(reopened, BiomeCode.Forest);
    expect(differs(after, original)).toBe(true);
    for (const point of points) same(after(point), selected(point));
    same(after(unedited), original(unedited));
  });

  it('TX1 choices made with textures off apply on enable and disabling restores the prior appearance without losing the choice', async () => {
    const project = mixed(),
      store = new EditorStore();
    store.loadProject(project);
    store.setBiomeTextures(false);
    const before = await png(project);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 3,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(true);
    const disabled = await png(project);
    for (const point of points) same(disabled(point), before(point));
    store.setBiomeTextures(true);
    const enabled = await png(project),
      selected = await expected(project, BiomeCode.Forest);
    expect(differs(enabled, before)).toBe(true);
    for (const point of points) same(enabled(point), selected(point));
    store.setBiomeTextures(false);
    const again = await png(project);
    for (const point of points) same(again(point), before(point));
    store.setBiomeTextures(true);
    const restored = await png(open(project));
    for (const point of points) same(restored(point), enabled(point));
  });

  it('TX1 one Undo restores global Land precedence and one Redo restores the visible explicit edit', async () => {
    const project = mixed(),
      store = new EditorStore();
    store.loadProject(project);
    const before = await png(project);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 2,
      }),
    ).toBe(true);
    const after = await png(project);
    expect(differs(after, before)).toBe(true);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 2,
      }),
    ).toBe(false);
    store.undo();
    const undone = await png(project);
    for (const point of points) same(undone(point), before(point));
    expect(store.canUndo()).toBe(false);
    store.redo();
    const redone = await png(project);
    for (const point of points) same(redone(point), after(point));
    expect(store.canRedo()).toBe(false);
  });

  it('TX1 a late previous preparation cannot replace the latest accepted built-in look over global Land', async () => {
    const project = mixed(),
      store = new EditorStore();
    store.loadProject(project);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'install-png',
        png: biomePng,
      }),
    ).toBe(true);
    let release!: () => void, started!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const began = new Promise<void>((resolve) => {
      started = resolve;
    });
    let finished!: () => void;
    const completed = new Promise<void>((resolve) => {
      finished = resolve;
    });
    const slow: TextureSource = {
      load: async (...args) => {
        started();
        await gate;
        try {
          return await source.load(...args);
        } finally {
          finished();
        }
      },
    };
    const live = await controller(store, slow);
    live.live.sync();
    await began;
    for (const variant of [2, 3, 1] as const) {
      expect(
        store.setBiomeLook(project, BiomeCode.Forest, {
          type: 'select-built-in',
          variant,
        }),
      ).toBe(true);
      live.live.sync();
    }
    try {
      await vi.waitFor(async () => {
        const displayed = await live.draw(),
          selected = await expected(project, BiomeCode.Forest);
        for (const point of points) same(displayed(point), selected(point));
      });
    } finally {
      release();
      await completed;
      // Let the old load's continuation and ownership check finish, including on assertion failure.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    const displayed = await live.draw(),
      selected = await expected(project, BiomeCode.Forest);
    for (const point of points) same(displayed(point), selected(point));
  });

  it('TX1 recorded editor PNG tile seams and embedded SVG preserve the chosen map-space source beside unedited land', async () => {
    const tileSize = EXPORT_TILE_SIZES[0],
      project = mixed('parchment', tileSize + 128);
    const store = new EditorStore();
    store.loadProject(project);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 3,
      }),
    ).toBe(true);
    expect(
      store.setBiomeLook(project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: true,
      }),
    ).toBe(true);
    const probes: Coord[] = [
      [tileSize - 5.5, 34.5],
      [tileSize + 5.5, 34.5],
      [tileSize - 5.5, 102.5],
      [tileSize + 5.5, 102.5],
    ];
    const full = await png(project),
      selected = await expected(project, BiomeCode.Forest);
    expect(
      differs(
        selected,
        ([x, y]) => selected([x - tileSize, y]),
        probes.filter(([x, y]) => x >= tileSize && y < project.height / 2),
      ),
      'the seam samples distinguish map anchoring from a tile-local restart',
    ).toBe(true);
    const baseline = await png(mixed('parchment', project.width));
    const live = await controller(store);
    await live.sync();
    const displayed = await live.draw();
    const { TileEncoder } = await import('./tile-encoder'),
      { snapshotProject } = await import('./png-export');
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
        const sample = recording.outputs.at(-1)!;
        for (const point of probes.filter(
          ([x]) => x >= tile.x && x < tile.x + tile.width,
        )) {
          same(sample([point[0] - tile.x, point[1] - tile.y]), full(point));
          same(displayed(point), full(point));
        }
      }
    } finally {
      job.release();
    }
    const { SvgEncoder } = await import('./svg-encoder');
    const blob = await new SvgEncoder().encode(project, undefined, source);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    const xml = new DOMParser().parseFromString(text, 'image/svg+xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(differs(full, baseline, probes.slice(0, 2))).toBe(true);
    expect(
      Array.from(xml.querySelectorAll('pattern')).some((pattern) => {
        const reference = `url(#${pattern.getAttribute('id')})`;
        if (
          !Array.from(xml.querySelectorAll('[fill]')).some(
            (element) => element.getAttribute('fill') === reference,
          )
        )
          return false;
        const picture = pattern.querySelector('image');
        const encoded = recording.urls.get(
          picture?.getAttribute('href') ??
            picture?.getAttribute('xlink:href') ??
            '',
        );
        if (!encoded) return false;
        const width = Number(pattern.getAttribute('width')),
          height = Number(pattern.getAttribute('height'));
        return probes.slice(0, 2).every(([x, y]) => {
          const color = encoded.sample([
            ((x % width) * encoded.width) / width,
            ((y % height) * encoded.height) / height,
          ]);
          return color.every(
            (v, i) =>
              Math.abs(v - selected([x, y])[i]) <= 2 &&
              Math.abs(v - full([x, y])[i]) <= 2,
          );
        });
      }),
      'SVG embeds and uses the selected randomised tile without resetting its origin',
    ).toBe(true);
  }, 60000);

  it('TX1 reopened legacy preferences keep global precedence drawable fallbacks and Land None appearance', async () => {
    const legacy = mixed();
    Object.assign(legacy.settings, {
      biomeLooks: {
        [BiomeCode.Forest]: {
          mode: 'built-in',
          builtInVariant: 3,
          randomiseTexture: true,
        },
        [BiomeCode.None]: {
          mode: 'built-in',
          builtInVariant: 2,
          randomiseTexture: true,
        },
      },
    });
    for (let row = Math.floor(legacy.rows / 2); row < legacy.rows; row++)
      for (
        let col = Math.floor(legacy.columns / 2);
        col < legacy.columns;
        col++
      )
        legacy.biome[row * legacy.columns + col] = BiomeCode.None;
    const reopened = open(legacy),
      before = await png(legacy),
      after = await png(reopened);
    const defaultProject = open(legacy);
    delete defaultProject.settings.biomeLooks;
    const global = await png(defaultProject);
    for (const point of [...points, later]) {
      same(after(point), before(point));
      same(after(point), global(point));
    }
    for (const theme of ['parchment', 'monochrome', 'coloured'] as const) {
      const coastless = open(legacy);
      setProjectTheme(coastless, theme);
      coastless.terrain.fill(TerrainCode.Land);
      const sample = await png(coastless),
        forest = await expected(coastless, BiomeCode.Forest),
        none = await expected(coastless, BiomeCode.None);
      for (const point of points) same(sample(point), forest(point));
      same(sample(later), none(later));
      expect(serializeProject(open(coastless))).toBe(
        serializeProject(coastless),
      );
    }
  }, 60000);

  it('TX1 marked manual and PNG modes retain off-state colour PNG alpha randomisation and saved originals in Monochrome', async () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const project = mixed(theme),
        store = new EditorStore();
      store.loadProject(project);
      expect(
        store.setBiomeLook(project, BiomeCode.Forest, {
          type: 'select-built-in',
          variant: 2,
        }),
      ).toBe(true);
      expect(
        store.setBiomeLook(project, BiomeCode.Forest, {
          type: 'select',
          mode: 'manual',
        }),
      ).toBe(true);
      expect(
        store.setBiomeLook(project, BiomeCode.Forest, {
          type: 'color',
          color: '#123456',
        }),
      ).toBe(true);
      store.setBiomeTextures(false);
      const manual = await png(project);
      same(
        manual(points[0]),
        rgba(theme === 'monochrome' ? greyscaleColor('#123456') : '#123456'),
      );
      expect(projectBiomeLook(open(project), BiomeCode.Forest)).toMatchObject({
        mode: 'manual',
        color: '#123456',
      });
      expect(
        store.setBiomeLook(project, BiomeCode.Forest, {
          type: 'install-png',
          png: biomePng,
        }),
      ).toBe(true);
      store.setBiomeTextures(true);
      const base = mixed(theme),
        baseSample = await png(base);
      const unrandomised = await png(project),
        tile = await expected(project, BiomeCode.Forest);
      for (const point of points)
        same(unrandomised(point), blend(baseSample(point), tile(point)));
      expect(differs(unrandomised, baseSample)).toBe(true);
      expect(
        store.setBiomeLook(project, BiomeCode.Forest, {
          type: 'randomise',
          enabled: true,
        }),
      ).toBe(true);
      const randomised = await png(project),
        randomTile = await expected(project, BiomeCode.Forest);
      for (const point of points)
        same(randomised(point), blend(baseSample(point), randomTile(point)));
      expect(
        differs(randomised, unrandomised, interior(project, BiomeCode.Forest)),
      ).toBe(true);
      expect(projectBiomeLook(open(project), BiomeCode.Forest).png).toEqual(
        biomePng,
      );
      expect(project.textures?.land).toEqual(globalPng);
    }
  }, 60000);
});
