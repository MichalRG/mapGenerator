/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BIOME_TYPES, BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { buildDetailProject } from '../map/detail-project';
import {
  countBiomeBorderCells,
  MAX_BIOME_BORDER_CELLS,
} from '../map/biome-borders';
import { countCoastalCells, MAX_COASTAL_CELLS } from '../map/coastline-cap';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { setProjectLayerHidden } from '../map/layers';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MAX_SVG_EXPORT_BYTES } from '../map/svg-export';
import { setProjectTexture, TEXTURE_OPACITY } from '../map/textures';
import { MAP_THEMES, setProjectTheme, type MapTheme } from '../map/themes';
import { LIVE_COASTLINE_MAX_CELLS } from './coastline-schedule';
import { EditorStore } from './editor-store';
import { MapCanvas } from './map-canvas/map-canvas';
import { snapshotProject, PngEncoder } from './png-export';
import type { SvgEncoder } from './svg-encoder';
import type { TileEncoder, TiledExportJob } from './tile-encoder';

const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++next;
    pending.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
  return {
    pending,
    drain() {
      for (let pass = 0; pass < 30 && pending.size; pass++) {
        for (const [id, callback] of [...pending])
          if (pending.delete(id)) callback(0);
      }
      expect(pending.size, 'T1 mounted canvas frames settle').toBe(0);
    },
  };
});

const preparedPixels = new WeakMap<
  HTMLCanvasElement,
  { width: number; height: number; data: Uint8ClampedArray }
>();

afterAll(() => vi.unstubAllGlobals(), 60000);

type Coord = readonly [number, number];
type Ring = Coord[];
type Transform = { sx: number; sy: number; x: number; y: number };
interface Clip {
  rings: Ring[];
  transform: Transform;
}
interface Pattern {
  source: HTMLCanvasElement;
}
interface PaintEvent {
  rings: Ring[];
  clips: Clip[];
  style: unknown;
  alpha: number;
  transform: Transform;
}

function inRings(rings: readonly Ring[], x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i],
        [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
  }
  return inside;
}

function inverse(point: Coord, transform: Transform): Coord {
  return [
    (point[0] - transform.x) / transform.sx,
    (point[1] - transform.y) / transform.sy,
  ];
}

function pattern(value: unknown): value is Pattern {
  return (
    !!value &&
    typeof value === 'object' &&
    'source' in value &&
    value.source instanceof HTMLCanvasElement
  );
}

class PaintRecord {
  readonly paints: PaintEvent[] = [];
  readonly patterns: Pattern[] = [];
  readonly translations: Coord[] = [];
  pixels: { width: number; height: number; data: Uint8ClampedArray } | null =
    null;
  private rings: Ring[] = [];
  private state = {
    style: undefined as unknown,
    alpha: 1,
    clips: [] as Clip[],
    transform: { sx: 1, sy: 1, x: 0, y: 0 },
  };
  private readonly stack: (typeof this.state)[] = [];

  constructor(
    readonly canvas: HTMLCanvasElement | null,
    readonly harness: PaintHarness,
  ) {}

  call(name: string, args: unknown[]): unknown {
    const n = args as number[];
    if (name === 'save')
      this.stack.push({
        ...this.state,
        clips: this.state.clips.slice(),
        transform: { ...this.state.transform },
      });
    else if (name === 'restore') {
      const state = this.stack.pop();
      if (state) this.state = state;
    } else if (name === 'set:fillStyle') this.state.style = args[0];
    else if (name === 'set:globalAlpha') this.state.alpha = Number(args[0]);
    else if (name === 'beginPath') this.rings = [];
    else if (name === 'moveTo') this.rings.push([[n[0], n[1]]]);
    else if (name === 'lineTo') this.rings.at(-1)?.push([n[0], n[1]]);
    else if (name === 'rect') this.rings.push(this.rectangle(n));
    else if (name === 'clip')
      this.state.clips.push({
        rings: this.copyRings(),
        transform: { ...this.state.transform },
      });
    else if (name === 'translate') {
      this.translations.push([n[0] + 0, n[1] + 0]);
      this.state.transform.x += n[0] * this.state.transform.sx;
      this.state.transform.y += n[1] * this.state.transform.sy;
    } else if (name === 'scale') {
      this.state.transform.sx *= n[0];
      this.state.transform.sy *= n[1];
    } else if (name === 'fill' || name === 'fillRect') {
      this.paints.push({
        ...this.state,
        transform: { ...this.state.transform },
        clips: this.state.clips.slice(),
        rings: name === 'fill' ? this.copyRings() : [this.rectangle(n)],
      });
    } else if (name === 'createImageData' || name === 'getImageData') {
      const [width, height] = name === 'createImageData' ? n : n.slice(2);
      return {
        width,
        height,
        data: new Uint8ClampedArray(width * height * 4),
        colorSpace: 'srgb',
      };
    } else if (name === 'putImageData') {
      const image = args[0] as ImageData;
      this.pixels = {
        width: image.width,
        height: image.height,
        data: image.data.slice(),
      };
      if (this.canvas) preparedPixels.set(this.canvas, this.pixels);
    } else if (name === 'createPattern') {
      if (this.harness.failPatterns) return null;
      const result = { source: args[0] as HTMLCanvasElement };
      if (preparedPixels.has(result.source))
        this.harness.biomeTiles.add(result.source);
      this.patterns.push(result);
      return result;
    } else if (name === 'measureText')
      return { width: String(args[0]).length * 8 };
    else if (name === 'getLineDash') return [];
    else if (name === 'isPointInPath') return false;
    return undefined;
  }

  private copyRings(): Ring[] {
    return this.rings.map((ring) => ring.slice());
  }
  private rectangle(n: number[]): Ring {
    const [x, y, w, h] = n;
    return [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
  }

  context(): CanvasRenderingContext2D {
    const state: Record<string, unknown> = {
      canvas: this.canvas,
      globalAlpha: 1,
    };
    return new Proxy(state, {
      get: (target, key) =>
        key in target
          ? target[String(key)]
          : (...args: unknown[]) => this.call(String(key), args),
      set: (target, key, value) => {
        this.call(`set:${String(key)}`, [value]);
        target[String(key)] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
  }

  hits(point: Coord): PaintEvent[] {
    return this.paints.filter((event) => {
      const p = inverse(point, event.transform);
      return (
        pattern(event.style) &&
        this.harness.isBiomeTile(event.style.source) &&
        inRings(event.rings, p[0], p[1]) &&
        event.clips.every((clip) => {
          const c = inverse(point, clip.transform);
          return inRings(clip.rings, c[0], c[1]);
        })
      );
    });
  }

  tileAt(point: Coord): HTMLCanvasElement | undefined {
    const event = this.hits(point).at(-1);
    return event && pattern(event.style) ? event.style.source : undefined;
  }

  motifAt(point: Coord): number[] | undefined {
    const event = this.hits(point).at(-1);
    if (!event || !pattern(event.style)) return undefined;
    const source = event.style.source;
    const image =
      this.harness.records.get(source)?.pixels ?? preparedPixels.get(source);
    if (!image) throw new Error('test pattern has no recorded tile pixels');
    const [x, y] = inverse(point, event.transform);
    const wrap = (n: number, period: number) =>
      ((Math.floor(n) % period) + period) % period;
    const offset =
      (wrap(y, image.height) * image.width + wrap(x, image.width)) * 4;
    return Array.from(image.data.slice(offset, offset + 4));
  }
}

interface TextureChoice {
  biomeTextures(): boolean;
  setBiomeTextures(input: unknown): boolean;
}
interface CanvasDrawing {
  drawCoastlineLayer(context: CanvasRenderingContext2D): void;
}

describe('T1 mounted canvas texture lifetime and current raster coverage', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let harness: PaintHarness;

  function setting(): TextureChoice {
    const result = store as unknown as TextureChoice;
    expect(
      typeof result.setBiomeTextures,
      'T1 canvas is driven by the public setting',
    ).toBe('function');
    return result;
  }

  function drawing(): PaintRecord {
    const record = new PaintRecord(null, harness);
    (fixture.componentInstance as unknown as CanvasDrawing).drawCoastlineLayer(
      record.context(),
    );
    return record;
  }

  async function ready(point: Coord = [32, 32]): Promise<HTMLCanvasElement> {
    await vi.waitFor(
      () => {
        frames.drain();
        expect(
          drawing().tileAt(point),
          'the mounted canvas installs ready tiles',
        ).toBeInstanceOf(HTMLCanvasElement);
      },
      { timeout: 5000 },
    );
    return drawing().tileAt(point)!;
  }

  beforeEach(async () => {
    frames.pending.clear();
    harness = new PaintHarness();
    harness.install();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    const source = island();
    Reflect.deleteProperty(source.settings, 'biomeTextures');
    store.loadProject(source);
    fixture = TestBed.createComponent(MapCanvas);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    frames.drain();
    expect(fixture.componentInstance.unsupported()).toBe(false);
  });

  afterEach(() => {
    store?.setGenerationClient(null);
    fixture?.destroy();
    frames.drain();
    vi.restoreAllMocks();
  });
  it('T1 off canvas prepares no tiles and enabled redraws pan zoom theme revisits and reopen retain sources and phase', async () => {
    expect(harness.biomeTiles.size).toBe(0);
    const off = drawing();
    expect(off.paints.length).toBeGreaterThan(0);
    expect(off.tileAt([32, 32])).toBeUndefined();
    setting().setBiomeTextures(true);
    const original = await ready();
    expect(
      [...harness.records.values()].some(
        (record) => record.tileAt([32, 32]) === original,
      ),
      'the mounted layer, not only the drawing seam, uses the ready tile',
    ).toBe(true);
    await new PngEncoder().encode(store.project);
    const png = harness.outputs.at(-1)!;
    expect(png.tileAt([32, 32])).toBe(original);
    expect(png.motifAt([32, 32])).toEqual(drawing().motifAt([32, 32]));
    store.panBy(20, -10);
    store.zoomIn();
    fixture.detectChanges();
    await fixture.whenStable();
    frames.drain();
    expect(drawing().tileAt([32, 32])).toBe(original);
    store.setTheme('parchment');
    const paper = await ready();
    expect(paper).not.toBe(original);
    store.setTheme('coloured');
    expect(await ready()).toBe(original);
    const text = serializeProject(store.project),
      opened = parseProjectFile(text);
    expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    expect(await ready()).toBe(original);
    setting().setBiomeTextures(false);
    frames.drain();
    const restored = drawing();
    expect(restored.paints.length).toBeGreaterThan(0);
    expect(restored.tileAt([32, 32])).toBeUndefined();
  });

  it('T1 strokes fill undo redo and same-size generation replace texture classes even during deferred no-biome geometry', async () => {
    const side = Math.floor(Math.sqrt(LIVE_COASTLINE_MAX_CELLS)) + 1;
    const project = texturedLand(
      'coloured',
      side * CELL_SIZE,
      side * CELL_SIZE,
    );
    expect(project.terrain.length).toBeGreaterThan(LIVE_COASTLINE_MAX_CELLS);
    expect(buildCoastline(project).biomes).toBeUndefined();
    store.loadProject(project);
    const grass = await ready([102, 102]);
    store.setBrushRadius(CELL_SIZE * 2);
    store.selectTool('forest');
    store.beginStroke({ x: 102, y: 102 });
    frames.drain();
    const forest = drawing().tileAt([102, 102]);
    expect(forest).toBeDefined();
    expect(
      forest,
      'a deferred stroke cannot leave old uniform Grass over a Forest cell',
    ).not.toBe(grass);
    store.endStroke();
    frames.drain();
    expect(drawing().tileAt([102, 102])).toBe(forest);
    store.undo();
    frames.drain();
    expect(drawing().tileAt([102, 102])).toBe(grass);
    store.redo();
    frames.drain();
    expect(drawing().tileAt([102, 102])).toBe(forest);
    store.selectTool('water');
    store.beginStroke({ x: 102, y: 102 });
    frames.drain();
    expect(
      project.terrain[
        Math.floor(102 / CELL_SIZE) * project.columns +
          Math.floor(102 / CELL_SIZE)
      ],
    ).toBe(TerrainCode.Water);
    expect(drawing().tileAt([102, 102])).toBeUndefined();
    store.endStroke();
    frames.drain();
    store.selectTool('sand');
    store.setPaintMode('bucket');
    store.fillAt({ x: 302, y: 302 });
    frames.drain();
    const sand = drawing().tileAt([302, 302]);
    expect(sand).toBeDefined();
    expect(sand).not.toBe(grass);
    expect(sand).not.toBe(forest);
    store.setGenerationClient({
      generate: async (request) => {
        const next = createMapProject({
          width: request.width,
          height: request.height,
        });
        next.terrain.fill(TerrainCode.Land);
        next.biome.fill(BiomeCode.Forest);
        return {
          columns: next.columns,
          rows: next.rows,
          terrain: next.terrain,
          biome: next.biome,
          symbols: [],
        };
      },
      dispose() {},
    });
    expect(
      await store.generateMapFromDialog(
        { seed: 3, style: 'islands', landAmount: 0.4, decorate: false },
        false,
        { width: project.width, height: project.height },
      ),
    ).toBe('applied');
    frames.drain();
    expect(setting().biomeTextures()).toBe(true);
    expect(drawing().tileAt([102, 102])).toBe(forest);
    expect(drawing().tileAt([302, 302])).toBe(forest);
  }, 30000);

  it('T1 late canvas preparation cannot reinstate disabled replaced wrong-theme or destroyed drawing', async () => {
    const state = setting();
    state.setBiomeTextures(true);
    state.setBiomeTextures(false);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    frames.drain();
    expect(drawing().paints.length).toBeGreaterThan(0);
    expect(drawing().tileAt([32, 32])).toBeUndefined();
    state.setBiomeTextures(true);
    store.setTheme('parchment');
    const paper = await ready();
    store.setTheme('coloured');
    const colour = await ready();
    expect(colour).not.toBe(paper);
    state.setBiomeTextures(false);
    state.setBiomeTextures(true);
    const replacement = createMapProject({ width: 128, height: 128 });
    store.loadProject(replacement);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    frames.drain();
    expect(state.biomeTextures()).toBe(false);
    expect(drawing().tileAt([32, 32])).toBeUndefined();
    state.setBiomeTextures(true);
    const report = vi.spyOn(store, 'reportCanvasProblem');
    fixture.destroy();
    const operations = [...harness.records.values()].reduce(
      (sum, record) => sum + record.paints.length,
      0,
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    frames.drain();
    expect(
      [...harness.records.values()].reduce(
        (sum, record) => sum + record.paints.length,
        0,
      ),
    ).toBe(operations);
    expect(report).not.toHaveBeenCalled();
  });

  it('T1 capped canvas keeps textures and reports omitted effects without calling terrain plain', async () => {
    const side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS)) + 1;
    const project = texturedLand(
      'coloured',
      side * CELL_SIZE,
      side * CELL_SIZE,
    );
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++) {
        const i = row * project.columns + col;
        if ((col + row) % 2 === 0) {
          project.terrain[i] = TerrainCode.Sea;
          project.biome[i] = BiomeCode.None;
        }
      }
    expect(countCoastalCells(project)).toBeGreaterThan(MAX_COASTAL_CELLS);
    store.loadProject(project);
    expect(await ready([46, 50])).toBeDefined();
    expect(drawing().tileAt([50, 50])).toBeUndefined();
    const message = store.canvasMessage();
    expect(message).toMatch(/coast|outline/i);
    expect(message).toMatch(/shad|ripple|paper/i);
    expect(message).not.toMatch(/plain terrain/i);
  }, 30000);

  it('T1 active canvas preparation failure reports a problem and preserves the enabled saved setting', async () => {
    const state = setting();
    store.setTheme('monochrome');
    frames.drain();
    const report = vi.spyOn(store, 'reportCanvasProblem');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    state.setBiomeTextures(true);
    await vi.waitFor(() => expect(report).toHaveBeenCalled(), {
      timeout: 5000,
    });
    expect(store.canvasMessage()).toMatch(/biome|texture/i);
    expect(state.biomeTextures()).toBe(true);
    expect(
      JSON.parse(serializeProject(store.project)).settings.biomeTextures,
    ).toBe(true);
  });
});

class PaintHarness {
  readonly records = new Map<HTMLCanvasElement, PaintRecord>();
  readonly outputs: PaintRecord[] = [];
  readonly svgRecords: PaintRecord[] = [];
  readonly urls = new Map<string, HTMLCanvasElement>();
  readonly biomeTiles = new Set<HTMLCanvasElement>();
  failPatterns = false;
  failTileEmbedding = false;

  isBiomeTile(canvas: HTMLCanvasElement): boolean {
    return this.biomeTiles.has(canvas);
  }

  record(canvas: HTMLCanvasElement): PaintRecord {
    let result = this.records.get(canvas);
    if (!result) {
      result = new PaintRecord(canvas, this);
      this.records.set(canvas, result);
    }
    return result;
  }

  install(): void {
    const harness = this;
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        return harness.record(this).context();
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        harness.outputs.push(harness.record(this));
        callback(new Blob(['encoded output'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      function (this: HTMLCanvasElement) {
        if (harness.failTileEmbedding && harness.isBiomeTile(this))
          throw new Error('test tile PNG encoding failed');
        const url = `data:image/png;base64,${btoa(`canvas-${harness.urls.size}`)}`;
        harness.urls.set(url, this);
        return url;
      },
    );
  }

  tiles(theme: MapTheme): ReadonlyMap<BiomeCode, HTMLCanvasElement> {
    return new Map(
      BIOME_TYPES.map(({ code }) => {
        const canvas = document.createElement('canvas');
        canvas.width = 13;
        canvas.height = 11;
        const image = {
          width: canvas.width,
          height: canvas.height,
          data: new Uint8ClampedArray(canvas.width * canvas.height * 4),
        };
        for (let y = 0; y < image.height; y++)
          for (let x = 0; x < image.width; x++) {
            const family =
              theme === 'coloured' ? 30 : theme === 'parchment' ? 90 : 160;
            image.data.set(
              [family + code, x, y, 255],
              (y * image.width + x) * 4,
            );
          }
        this.record(canvas).pixels = image;
        this.biomeTiles.add(canvas);
        return [code as BiomeCode, canvas];
      }),
    );
  }
}

type Prepare = (
  theme: MapTheme,
) => Promise<ReadonlyMap<BiomeCode, HTMLCanvasElement>>;

// This is the existing in-memory TypeScript seam, applied to public encoder entry points.
// Only the approved lazy boundary is substituted; coverage, clipping and SVG writing stay real.
function encoders(prepare: Prepare, harness: PaintHarness) {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const lazyFile = resolve('src/app/editor/biome-texture-tiles.ts');
  const load = (file: string): Record<string, unknown> => {
    if (file === lazyFile) return { loadBiomeTextureTiles: prepare };
    const previous = cache.get(file);
    if (previous) return previous.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown => {
      if (id === '@angular/core')
        return { Injectable: () => (target: unknown) => target };
      return id.startsWith('.')
        ? load(resolve(dirname(file), id.endsWith('.ts') ? id : `${id}.ts`))
        : createRequire(file)(id);
    };
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        experimentalDecorators: true,
      },
    });
    new Function('require', 'module', 'exports', output.outputText)(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  const svgModule = load(resolve('src/app/map/svg-recording-context.ts'));
  const Recorder = svgModule[
    'SvgRecordingContext'
  ] as typeof import('../map/svg-recording-context').SvgRecordingContext;
  const prototypes = Recorder.prototype;
  const records = new WeakMap<object, PaintRecord>();
  const depths = new WeakMap<object, number>();
  const getRecord = (context: object) => {
    let record = records.get(context);
    if (!record) {
      record = new PaintRecord(null, harness);
      records.set(context, record);
      harness.svgRecords.push(record);
    }
    return record;
  };
  const tokens = new Map<unknown, Pattern>();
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
    'createPattern',
  ]) {
    const original = Reflect.get(prototypes, name) as (
      ...args: unknown[]
    ) => unknown;
    Object.defineProperty(prototypes, name, {
      configurable: true,
      value: function (this: object, ...args: unknown[]) {
        const depth = depths.get(this) ?? 0;
        const record = getRecord(this);
        if (!depth && name !== 'createPattern') record.call(name, args);
        depths.set(this, depth + 1);
        try {
          const result = original.apply(this, args);
          if (name === 'createPattern' && result)
            tokens.set(result, { source: args[0] as HTMLCanvasElement });
          return result;
        } finally {
          depths.set(this, depth);
        }
      },
    });
  }
  for (const name of ['fillStyle', 'globalAlpha']) {
    const descriptor = Object.getOwnPropertyDescriptor(prototypes, name)!;
    Object.defineProperty(prototypes, name, {
      configurable: true,
      get: descriptor.get,
      set: function (this: object, value: unknown) {
        if (!(depths.get(this) ?? 0))
          getRecord(this).call(`set:${name}`, [tokens.get(value) ?? value]);
        descriptor.set!.call(this, value);
      },
    });
  }
  const Png = load(resolve('src/app/editor/png-export.ts'))[
    'PngEncoder'
  ] as new () => PngEncoder;
  const Svg = load(resolve('src/app/editor/svg-encoder.ts'))[
    'SvgEncoder'
  ] as new () => SvgEncoder;
  const Tiles = load(resolve('src/app/editor/tile-encoder.ts'))[
    'TileEncoder'
  ] as new () => TileEncoder;
  const svg = new Svg();
  const encodeSvg = svg.encode.bind(svg);
  svg.encode = async (...args) => {
    const result = await encodeSvg(...args);
    const doc = new DOMParser().parseFromString(
      await blobText(result),
      'image/svg+xml',
    );
    for (const [token, mapped] of tokens) {
      const id = (token as { id: string }).id;
      const picture = doc.getElementById(id)?.querySelector('image');
      const href =
        picture?.getAttribute('xlink:href') ?? picture?.getAttribute('href');
      const source = href ? harness.urls.get(href) : undefined;
      if (source) mapped.source = source;
    }
    return result;
  };
  return { png: new Png(), svg, tiles: new Tiles() };
}

function texturedLand(
  theme: MapTheme = 'coloured',
  width = 128,
  height = 128,
): MapProject {
  const project = createMapProject({ width, height });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  setProjectTheme(project, theme);
  Object.assign(project.settings, { biomeTextures: true });
  return project;
}

function island(theme: MapTheme = 'coloured'): MapProject {
  const project = texturedLand(theme);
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
      } else
        project.biome[i] =
          col < project.columns / 2 ? BiomeCode.Forest : BiomeCode.Grass;
      if (col >= 19 && col <= 22 && row >= 18 && row <= 21) {
        project.terrain[i] = TerrainCode.Water;
        project.biome[i] = BiomeCode.None;
      }
    }
  return project;
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('test could not read SVG blob'));
    reader.readAsText(blob);
  });
}

describe('T1 biome texture rendering and export boundaries', () => {
  let harness: PaintHarness;
  let tiles: ReadonlyMap<BiomeCode, HTMLCanvasElement>;
  let prepare: ReturnType<typeof vi.fn<Prepare>>;
  let api: ReturnType<typeof encoders>;

  beforeEach(() => {
    harness = new PaintHarness();
    harness.install();
    tiles = harness.tiles('coloured');
    prepare = vi.fn(async () => tiles);
    api = encoders(prepare, harness);
  }, 60000);
  afterEach(() => vi.restoreAllMocks(), 60000);

  async function png(project: MapProject): Promise<PaintRecord> {
    await api.png.encode(project);
    expect(harness.outputs.length).toBeGreaterThan(0);
    return harness.outputs.at(-1)!;
  }

  it('T1 textured smooth land and biome coverage excludes sea lakes hidden Land and the map exterior', async () => {
    const project = island();
    const geometry = buildCoastline(project);
    expect(geometry.fillRings.length).toBeGreaterThan(0);
    expect(geometry.biomes?.regions.length).toBeGreaterThan(1);
    const record = await png(project);
    expect(record.tileAt([32, 32])).toBe(tiles.get(BiomeCode.Forest));
    expect(record.tileAt([96, 32])).toBe(tiles.get(BiomeCode.Grass));
    expect(record.tileAt([0, 0])).toBeUndefined();
    expect(record.tileAt([82, 78])).toBeUndefined();
    expect(record.tileAt([-0.25, 30])).toBeUndefined();
    expect(record.tileAt([project.width + 0.25, 30])).toBeUndefined();
    // Sample the smoothed coast and biome curves, not only raster cell centres.
    const landRings = geometry.fillRings.map((ring) =>
      Array.from(
        { length: ring.length / 2 },
        (_, i) => [ring[i * 2], ring[i * 2 + 1]] as Coord,
      ),
    );
    for (let y = 8.375; y < 24; y += 0.75)
      for (let x = 8.375; x < 24; x += 0.75) {
        expect(!!record.tileAt([x, y]), `smooth coast sample ${x},${y}`).toBe(
          inRings(landRings, x, y),
        );
      }
    for (const region of geometry.biomes!.regions) {
      const rings = region.rings.map((ring) =>
        Array.from(
          { length: ring.length / 2 },
          (_, i) => [ring[i * 2], ring[i * 2 + 1]] as Coord,
        ),
      );
      for (let y = 30.375; y < 60; y += 2)
        for (let x = 58.375; x < 70; x += 0.75) {
          if (inRings(rings, x, y))
            expect(record.tileAt([x, y])).toBe(
              tiles.get(region.biome as BiomeCode),
            );
        }
    }
    setProjectLayerHidden(project, 'water', true);
    expect((await png(project)).tileAt([32, 32])).toBe(
      tiles.get(BiomeCode.Forest),
    );
    setProjectLayerHidden(project, 'land', true);
    const hidden = await png(project);
    expect(hidden.tileAt([32, 32])).toBeUndefined();
  }, 60000);

  it('T1 uniform islands coastless None and partial edge cells retain origin-anchored texture coverage', async () => {
    const uniform = island();
    for (let i = 0; i < uniform.biome.length; i++)
      uniform.biome[i] =
        uniform.terrain[i] === TerrainCode.Land
          ? BiomeCode.Sand
          : BiomeCode.None;
    expect(buildCoastline(uniform).biomes).toBeUndefined();
    const uniformDrawing = await png(uniform);
    expect(uniformDrawing.tileAt([32, 32])).toBe(tiles.get(BiomeCode.Sand));
    const uniformRings = buildCoastline(uniform).fillRings.map((ring) =>
      Array.from(
        { length: ring.length / 2 },
        (_, i) => [ring[i * 2], ring[i * 2 + 1]] as Coord,
      ),
    );
    for (let y = 8.375; y < 24; y += 0.75)
      for (let x = 8.375; x < 24; x += 0.75) {
        expect(
          !!uniformDrawing.tileAt([x, y]),
          `uniform fallback coast ${x},${y}`,
        ).toBe(inRings(uniformRings, x, y));
      }
    for (const biome of [BiomeCode.None, BiomeCode.Grass]) {
      const project = texturedLand('coloured', 129, 131);
      project.biome.fill(biome);
      expect(buildCoastline(project).fillRings).toEqual([]);
      const record = await png(project);
      expect(record.tileAt([0.25, 0.25])).toBe(tiles.get(biome));
      expect(record.tileAt([128.75, 130.75])).toBe(tiles.get(biome));
      expect(record.tileAt([129.25, 130.75])).toBeUndefined();
      expect(record.tileAt([128.75, 131.25])).toBeUndefined();
    }
    const side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS)) + 1;
    const sparse = createMapProject({
      width: side * CELL_SIZE,
      height: side * CELL_SIZE,
    });
    Object.assign(sparse.settings, { biomeTextures: true });
    for (let row = 10; row < 20; row++)
      for (let col = 10; col < 20; col++) {
        const i = row * sparse.columns + col;
        sparse.terrain[i] = TerrainCode.Land;
        sparse.biome[i] = BiomeCode.Hills;
      }
    expect(sparse.terrain.length).toBeGreaterThan(MAX_COASTAL_CELLS);
    expect(countCoastalCells(sparse)).toBeLessThan(MAX_COASTAL_CELLS);
    const sparseDrawing = await png(sparse);
    expect(sparseDrawing.tileAt([50, 50])).toBe(tiles.get(BiomeCode.Hills));
    expect(sparseDrawing.tileAt([100, 100])).toBeUndefined();
  });

  it('T1 independent biome and coastal caps retain raster texture classes without reviving coastal effects', async () => {
    const side =
      Math.floor(
        Math.sqrt(Math.max(MAX_COASTAL_CELLS, MAX_BIOME_BORDER_CELLS)),
      ) + 1;
    for (const coastal of [false, true]) {
      const project = texturedLand(
        'coloured',
        side * CELL_SIZE,
        side * CELL_SIZE,
      );
      if (coastal) setProjectTheme(project, 'parchment');
      for (let row = 0; row < project.rows; row++)
        for (let col = 0; col < project.columns; col++) {
          const i = row * project.columns + col,
            odd = (col + row) % 2 !== 0;
          project.biome[i] = odd ? BiomeCode.Forest : BiomeCode.Grass;
          if (coastal && !odd) {
            project.terrain[i] = TerrainCode.Sea;
            project.biome[i] = BiomeCode.None;
          }
          if (
            !coastal &&
            (col < 3 ||
              row < 3 ||
              col >= project.columns - 3 ||
              row >= project.rows - 3)
          ) {
            project.terrain[i] = TerrainCode.Sea;
            project.biome[i] = BiomeCode.None;
          }
        }
      if (coastal)
        expect(countCoastalCells(project)).toBeGreaterThan(MAX_COASTAL_CELLS);
      else
        expect(countBiomeBorderCells(project)).toBeGreaterThan(
          MAX_BIOME_BORDER_CELLS,
        );
      const record = await png(project);
      expect(record.tileAt([0.25, 0.25])).toBeUndefined();
      for (const [col, row] of [
        [11, 12],
        [12, 12],
        [13, 12],
      ]) {
        const i = row * project.columns + col;
        const point: Coord = [(col + 0.5) * CELL_SIZE, (row + 0.5) * CELL_SIZE];
        expect(record.tileAt(point)).toBe(
          project.terrain[i] === TerrainCode.Land
            ? tiles.get(project.biome[i] as BiomeCode)
            : undefined,
        );
      }
      const svg = await blobText(await api.svg.encode(project));
      expect(new TextEncoder().encode(svg).length).toBeLessThan(
        MAX_SVG_EXPORT_BYTES,
      );
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.querySelector('pattern')).not.toBeNull();
      expect(
        doc.querySelectorAll('path').length,
        'fallback is not one SVG path per cell',
      ).toBeLessThan(project.terrain.length / 4);
      if (coastal) {
        expect(
          doc.querySelectorAll('path[stroke]:not([stroke="none"])').length,
        ).toBe(0);
      }
    }
  }, 60000);

  it('T1 A2 drawable paper land wins while coastless A2 and Coloured retain built-ins and off restores flat fills', async () => {
    const image = document.createElement('canvas');
    image.width = image.height = 7;
    const source = {
      load: vi.fn(async () => ({ image, width: 7, height: 7 })),
    };
    const data = 'data:image/png;base64,iVBORw0KGgo=';
    for (const theme of MAP_THEMES) {
      const project = island(theme);
      setProjectTexture(project, 'land', { name: 'Owner texture', data });
      await api.png.encode(project, undefined, source);
      const output = harness.outputs.at(-1)!;
      if (theme === 'coloured') {
        expect(output.tileAt([32, 32])).toBe(tiles.get(BiomeCode.Forest));
        expect(source.load).not.toHaveBeenCalled();
      } else {
        expect(output.tileAt([32, 32])).toBeUndefined();
        const imported = output.paints.filter(
          (event) => pattern(event.style) && event.style.source === image,
        );
        expect(imported.length).toBeGreaterThan(0);
        expect(imported.every((event) => event.alpha === TEXTURE_OPACITY)).toBe(
          true,
        );
        const coastless = texturedLand(theme);
        setProjectTexture(coastless, 'land', { name: 'Owner texture', data });
        await api.png.encode(coastless, undefined, source);
        expect(harness.outputs.at(-1)!.tileAt([32, 32])).toBe(
          tiles.get(BiomeCode.Grass),
        );
      }
      Reflect.deleteProperty(project.settings, 'biomeTextures');
      await api.png.encode(project, undefined, source);
      expect(harness.outputs.at(-1)!.tileAt([32, 32])).toBeUndefined();
    }
  });

  it('T1 disabled canvas-independent PNG tile and SVG exports never request procedural preparation', async () => {
    const project = island();
    Reflect.deleteProperty(project.settings, 'biomeTextures');
    prepare.mockRejectedValue(
      new Error('disabled exports must not prepare tiles'),
    );
    await api.png.encode(project);
    const job = await api.tiles.prepareSnapshot(
      snapshotProject(project),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    try {
      await job.encodeTile(job.grid.tiles[0]);
    } finally {
      job.release();
    }
    const svg = await blobText(await api.svg.encode(project));
    expect(svg).toContain('<svg');
    expect(harness.outputs.length).toBeGreaterThan(0);
    expect(prepare).not.toHaveBeenCalled();
    for (const output of harness.outputs)
      expect(output.tileAt([32, 32])).toBeUndefined();
  });

  it('T1 PNG adjoining nonperiod tiles and self-contained SVG preserve tile pixels and map-origin phase after reopen', async () => {
    for (const theme of MAP_THEMES) {
      tiles = harness.tiles(theme);
      prepare.mockResolvedValue(tiles);
      const tileSize = EXPORT_TILE_SIZES[0];
      const period = tiles.get(BiomeCode.Grass)!.width;
      const scale = 2;
      expect((tileSize / scale) % period).not.toBe(0);
      const project = texturedLand(
        theme,
        tileSize / scale + CELL_SIZE * 8,
        128,
      );
      // A real smooth biome boundary crosses the export seam.
      for (let row = 0; row < project.rows; row++)
        for (let col = 0; col < project.columns; col++) {
          project.biome[row * project.columns + col] =
            row < project.rows / 2 ? BiomeCode.Forest : BiomeCode.Grass;
        }
      const full = await png(project);
      const job = await api.tiles.prepareSnapshot(
        snapshotProject(project),
        undefined,
        undefined,
        { format: 'png', scale, tileSize },
      );
      try {
        expect(job.grid.tiles.length).toBeGreaterThan(1);
        for (const tile of job.grid.tiles) {
          await job.encodeTile(tile);
          const output = harness.outputs.at(-1)!;
          expect(output.translations).toContainEqual([
            -tile.x + 0,
            -tile.y + 0,
          ]);
          for (const dx of [0.375, tile.width - 0.375]) {
            const mapPoint: Coord = [(tile.x + dx) / scale, 95.375];
            const devicePoint: Coord = [dx, mapPoint[1] * scale - tile.y];
            expect(output.tileAt(devicePoint)).toBe(tiles.get(BiomeCode.Grass));
            expect(output.tileAt(devicePoint)).toBe(full.tileAt(mapPoint));
            expect(output.motifAt(devicePoint)).toEqual(full.motifAt(mapPoint));
            const image = harness.records.get(
              tiles.get(BiomeCode.Grass)!,
            )!.pixels!;
            const offset =
              ((Math.floor(mapPoint[1]) % image.height) * image.width +
                (Math.floor(mapPoint[0]) % image.width)) *
              4;
            expect(output.motifAt(devicePoint)).toEqual(
              Array.from(image.data.slice(offset, offset + 4)),
            );
            const hit = output.hits(devicePoint).at(-1)!;
            expect(inverse(devicePoint, hit.transform)).toEqual(mapPoint);
          }
        }
      } finally {
        job.release();
      }
      const text = serializeProject(project),
        opened = parseProjectFile(text);
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      const reopened = await png(opened.project);
      expect(reopened.tileAt([31.375, 95.375])).toBe(
        full.tileAt([31.375, 95.375]),
      );
      const detail = buildDetailProject(project, {
        area: { x: 16, y: 32, width: 64, height: 64 },
        scale: 2,
        name: 'Textured export detail',
        addCoastlineDetail: false,
      });
      const detailText = serializeProject(detail),
        detailOpen = parseProjectFile(detailText);
      expect(detailOpen.ok, detailOpen.ok ? '' : detailOpen.error).toBe(true);
      if (!detailOpen.ok) throw new Error(detailOpen.error);
      const detailDrawing = await png(detail),
        detailReopened = await png(detailOpen.project);
      expect(detailDrawing.tileAt([31.375, 95.375])).toBe(
        tiles.get(BiomeCode.Grass),
      );
      expect(detailReopened.motifAt([31.375, 95.375])).toEqual(
        detailDrawing.motifAt([31.375, 95.375]),
      );
      const svgText = await blobText(await api.svg.encode(project));
      const svgDrawing = harness.svgRecords.at(-1)!;
      expect(svgDrawing.motifAt([31.375, 95.375])).toEqual(
        full.motifAt([31.375, 95.375]),
      );
      const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      expect(doc.querySelector('parsererror')).toBeNull();
      const definitions = Array.from(doc.querySelectorAll('pattern'));
      expect(definitions.length).toBeGreaterThan(0);
      const biomeSources = definitions.filter((definition) => {
        const picture = definition.querySelector('image');
        const href =
          picture?.getAttribute('xlink:href') ??
          picture?.getAttribute('href') ??
          '';
        return harness.biomeTiles.has(harness.urls.get(href)!);
      });
      expect(biomeSources.length).toBeGreaterThan(0);
      for (const definition of biomeSources) {
        expect(definition.getAttribute('patternUnits')).toBe('userSpaceOnUse');
        expect(Number(definition.getAttribute('x') ?? 0)).toBe(0);
        expect(Number(definition.getAttribute('y') ?? 0)).toBe(0);
        const picture = definition.querySelector('image')!;
        const source = harness.urls.get(
          picture.getAttribute('xlink:href') ??
            picture.getAttribute('href') ??
            '',
        )!;
        expect(Number(definition.getAttribute('width'))).toBe(source.width);
        expect(Number(definition.getAttribute('height'))).toBe(source.height);
      }
      for (const image of Array.from(doc.querySelectorAll('image'))) {
        expect(
          image.getAttribute('xlink:href') ?? image.getAttribute('href'),
        ).toMatch(/^data:image\/png;base64,/);
      }
    }
  }, 30000);

  it('T1 PNG tiles and SVG retain their captured map when live edits race lazy preparation', async () => {
    for (const kind of ['png', 'tile', 'svg'] as const) {
      const project = island();
      let finish!: (value: ReadonlyMap<BiomeCode, HTMLCanvasElement>) => void;
      prepare.mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      const pending =
        kind === 'png'
          ? api.png.encode(project)
          : kind === 'svg'
            ? api.svg.encode(project)
            : api.tiles.prepareSnapshot(
                snapshotProject(project),
                undefined,
                undefined,
                { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
              );
      for (let i = 0; i < 30 && !prepare.mock.calls.length; i++)
        await Promise.resolve();
      expect(
        prepare,
        `${kind} waits for required biome preparation`,
      ).toHaveBeenCalledWith('coloured');
      expect(typeof finish).toBe('function');
      project.terrain.fill(TerrainCode.Sea);
      project.biome.fill(BiomeCode.None);
      setProjectTheme(project, 'monochrome');
      Reflect.deleteProperty(project.settings, 'biomeTextures');
      finish(tiles);
      const result = await pending;
      if (kind === 'tile') {
        const job = result as TiledExportJob;
        try {
          await job.encodeTile(job.grid.tiles[0]);
        } finally {
          job.release();
        }
      }
      const record =
        kind === 'svg' ? harness.svgRecords.at(-1)! : harness.outputs.at(-1)!;
      expect(
        record.tileAt([32, 32]),
        `${kind} retains the captured Forest class`,
      ).toBe(tiles.get(BiomeCode.Forest));
      prepare.mockClear();
    }
  });

  it('T1 required preparation pattern and SVG tile-encoding failures reject instead of exporting flat success', async () => {
    const project = texturedLand();
    const run = async (kind: 'png' | 'tile' | 'svg') => {
      if (kind === 'png') return api.png.encode(project);
      if (kind === 'svg') return api.svg.encode(project);
      const job = await api.tiles.prepareSnapshot(
        snapshotProject(project),
        undefined,
        undefined,
        { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
      );
      try {
        return await job.encodeTile(job.grid.tiles[0]);
      } finally {
        job.release();
      }
    };
    for (const kind of ['png', 'tile', 'svg'] as const) {
      prepare.mockRejectedValue(new Error('test biome preparation failed'));
      await expect(run(kind)).rejects.toThrow(/biome|texture/i);
      prepare.mockResolvedValue(tiles);
    }
    harness.failPatterns = true;
    for (const kind of ['png', 'tile'] as const)
      await expect(run(kind)).rejects.toThrow(/biome|texture/i);
    harness.failPatterns = false;
    harness.failTileEmbedding = true;
    await expect(run('svg')).rejects.toThrow(/biome|texture/i);
  });
});
