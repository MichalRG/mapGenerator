import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { ExportImageOptions } from '../map/export-options';
import type { PlacedLabel } from '../map/labels';
import { setProjectLayerOrder } from '../map/layer-order';
import { setProjectLayerHidden } from '../map/layers';
import { setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import { renderMapImage } from '../map/raster-renderer';
import type { SymbolIcon } from '../map/symbol-render';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import { setProjectTexture, type MapTexture, type TextureDrawable } from '../map/textures';
import { setProjectTheme, type MapTheme } from '../map/themes';
import { EditorStore, type ExportRunState } from './editor-store';
import { FileDownload } from './file-download';
import { IconImages, type IconSource } from './icon-images';
import { MapImageExporter } from './map-image-export';
import { PngEncoder } from './png-export';
import { TextureImages } from './texture-images';

/**
 * How each tile of a tiled export is drawn (P1 EXPORT X2, AC15 to AC19, AC28), observed through the
 * Export runner with recording contexts: a canvas of exactly the tile size, an opaque white fill for
 * JPEG, a translation of (-x, -y), the terrain raster placed nearest-neighbour and rendered once, the
 * same drawing after the raster as the single-image export at the same scale (theme and paper look,
 * textures, custom icons, curved labels, frame, compass, hidden layers, layer order), one project
 * snapshot for the whole run and icons and textures loaded once. Only the browser canvas is doubled.
 */

type LogOp = [string, ...unknown[]];

interface DrawState {
  smoothing: boolean;
  scale: number;
  globalAlpha: number;
}

interface CanvasLog {
  canvas: HTMLCanvasElement;
  /** The canvas size at the first context call, because an encoder releases its canvases afterwards. */
  size: { width: number; height: number } | null;
  log: LogOp[];
  states: DrawState[];
}

interface BlobLog {
  canvas: HTMLCanvasElement;
  type: unknown;
  quality: unknown;
  /** The store status at the moment toBlob ran. */
  status: string;
  width: number;
  height: number;
}

interface HarnessOptions {
  /** The 1-based toBlob call that hands null to its callback. */
  nullBlobAt?: number;
  /** The type of every blob handed back; the default is the requested type. */
  blobType?: string;
  /** The 1-based translate call (over all canvases) that throws. */
  throwTranslateAt?: number;
  createImageDataThrows?: boolean;
  /** Runs inside toBlob, before the callback, with the 1-based call number. */
  onBlob?: (call: number) => void;
}

class CanvasHarness {
  contexts: CanvasLog[] = [];
  blobs: BlobLog[] = [];
  options: HarnessOptions = {};
  translates = 0;
  timerFired = true;
  /** For each context made after the first toBlob: did a macrotask pass since that toBlob ran? */
  yieldedAtStart: boolean[] = [];
  /** For each context made after the first toBlob: how many other tile canvases still held pixels. */
  heldAtStart: number[] = [];
  private readonly statusOf: () => string;

  constructor(statusOf: () => string) {
    this.statusOf = statusOf;
  }

  reset(options: HarnessOptions = {}): void {
    this.contexts = [];
    this.blobs = [];
    this.options = options;
    this.translates = 0;
    this.timerFired = true;
    this.yieldedAtStart = [];
    this.heldAtStart = [];
  }

  install(): void {
    const make = (canvas: HTMLCanvasElement): unknown => this.makeContext(canvas);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return make(this);
    } as unknown as HTMLCanvasElement['getContext']);
    const blob = (canvas: HTMLCanvasElement, args: unknown[]): void => this.toBlob(canvas, args);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      blob(this, args);
    } as unknown as HTMLCanvasElement['toBlob']);
  }

  /** Every canvas that was encoded, in order, each once. */
  tileCanvases(): HTMLCanvasElement[] {
    return Array.from(new Set(this.blobs.map((b: BlobLog) => b.canvas)));
  }

  /** The recordings of the tile canvases, in creation order. */
  tileLogs(): CanvasLog[] {
    const tiles = new Set(this.tileCanvases());
    return this.contexts.filter((c: CanvasLog) => tiles.has(c.canvas));
  }

  /** True when every canvas that was ever drawn on has been released (width and height 0). */
  allReleased(): boolean {
    return this.contexts.every((c: CanvasLog) => c.canvas.width === 0 && c.canvas.height === 0);
  }

  private toBlob(canvas: HTMLCanvasElement, args: unknown[]): void {
    const call = this.blobs.length + 1;
    this.blobs.push({
      canvas,
      type: args[1],
      quality: args[2],
      status: this.statusOf(),
      width: canvas.width,
      height: canvas.height,
    });
    this.timerFired = false;
    setTimeout(() => {
      this.timerFired = true;
    }, 0);
    this.options.onBlob?.(call);
    const callback = args[0] as (blob: Blob | null) => void;
    if (this.options.nullBlobAt === call) callback(null);
    else callback(new Blob([`tile-${call}`], { type: this.options.blobType ?? (typeof args[1] === 'string' ? args[1] : 'image/png') }));
  }

  private makeContext(canvas: HTMLCanvasElement): unknown {
    if (this.blobs.length > 0) {
      this.yieldedAtStart.push(this.timerFired);
      const held = new Set(this.blobs.map((b: BlobLog) => b.canvas));
      held.delete(canvas);
      this.heldAtStart.push(Array.from(held).filter((c: HTMLCanvasElement) => c.width !== 0 || c.height !== 0).length);
    }
    const recording: CanvasLog = { canvas, size: null, log: [], states: [] };
    let state: DrawState = { smoothing: true, scale: 1, globalAlpha: 1 };
    const stack: DrawState[] = [];
    let patterns = 0;
    const record = (name: string, args: unknown[]): void => {
      if (!recording.size) recording.size = { width: canvas.width, height: canvas.height };
      recording.log.push([name, ...args]);
      recording.states.push({ ...state });
    };
    const harness = this;
    this.contexts.push(recording);
    return new Proxy({} as Record<string, unknown>, {
      get(_target, key): unknown {
        const name = String(key);
        if (name === 'globalAlpha') return state.globalAlpha;
        if (name === 'createLinearGradient') return (...axis: number[]) => {
          const stops: [number, string][] = [];
          const gradient = { axis, stops };
          Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
          record(name, axis);
          return gradient;
        };
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => {
            record(name, [w, h]);
            if (harness.options.createImageDataThrows) throw new Error('no memory for the image');
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        if (name === 'createPattern') {
          return (image: unknown, repetition: unknown): unknown => {
            record(name, [image, repetition]);
            return { pattern: patterns++ };
          };
        }
        if (name === 'measureText') {
          return (text: unknown): unknown => {
            record(name, [text]);
            return { width: 10 };
          };
        }
        return (...args: unknown[]): void => {
          record(name, args);
          if (name === 'translate') {
            harness.translates++;
            if (harness.options.throwTranslateAt === harness.translates) throw new Error('the canvas is broken');
          }
          if (name === 'save') stack.push({ ...state });
          else if (name === 'restore') {
            const previous = stack.pop();
            if (previous) state = previous;
          } else if (name === 'scale') state.scale *= Number(args[0]);
        };
      },
      set(_target, key, value): boolean {
        record(`set:${String(key)}`, [value]);
        if (key === 'imageSmoothingEnabled') state.smoothing = Boolean(value);
        if (key === 'globalAlpha') state.globalAlpha = Number(value);
        return true;
      },
    });
  }
}

interface ChoiceShape {
  setExportLayout(input: unknown): void;
  setExportTileSize(input: unknown): void;
  setExportScale(input: unknown): void;
  setExportFormat(input: unknown): void;
  setExportQuality(input: unknown): void;
  requestExportCancel(): boolean;
}


const LAND_TEXTURE: MapTexture = { name: 'Grass', data: 'data:image/png;base64,AAAA' };
const DRAGON: MapAsset = { id: 'icon-1', name: 'Dragon', data: 'data:image/png;base64,BBBB' };
const DRAGON_ICON: SymbolIcon = { image: { name: 'dragon' } as unknown as CanvasImageSource, width: 32, height: 16 };
const GRASS_DRAWABLE: TextureDrawable = { image: { name: 'grass' } as unknown as CanvasImageSource, width: 16, height: 16 };

const setOrder = setProjectLayerOrder as unknown as (project: MapProject, order: readonly string[]) => void;

/** An island with a lake on a sea map, so that the coastline, the shading and the ripples draw something. */
function island(theme: MapTheme, width: number, height: number): MapProject {
  const project = createMapProject({ width, height });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 14; col++) put(col, row, TerrainCode.Land, col < 8 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(6, 6, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, theme);
  return project;
}

/** Parchment with a land texture, a custom icon, a curved label, the frame, the compass and another item order. */
function fancy(width: number, height: number, hideLabels: boolean): MapProject {
  const project = island('parchment', width, height);
  setProjectTexture(project, 'land', LAND_TEXTURE);
  (project as unknown as { assets?: MapAsset[] }).assets = [{ ...DRAGON }];
  project.symbols.push(
    { kind: 'castle', x: 80, y: 40, scale: 1 } as PlacedSymbol,
    { kind: CUSTOM_SYMBOL_KIND, asset: 'icon-1', x: 120, y: 90, scale: 1 } as unknown as PlacedSymbol,
  );
  project.paths.push({ kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 50 }] } as PlacedPath);
  project.labels.push({
    text: 'Northmere',
    x: 96,
    y: 72,
    size: 14,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    curve: 90,
  } as PlacedLabel);
  setProjectBorderFrame(project, true);
  setProjectCompassRose(project, true);
  setOrder(project, ['symbols', 'labels', 'paths']);
  if (hideLabels) setProjectLayerHidden(project, 'labels', true);
  return project;
}

interface RasterStepShape {
  /** The index of the operation that draws the raster. */
  index: number;
  /** The index of the last operation of the raster step (the restore after a drawImage). */
  end: number;
}

/** The raster step of a recording: a putImageData, or a drawImage of a canvas followed by its restore. */
function rasterStep(log: CanvasLog): RasterStepShape | null {
  const index = log.log.findIndex((op: LogOp) => op[0] === 'putImageData' || (op[0] === 'drawImage' && op[1] instanceof HTMLCanvasElement));
  if (index < 0) return null;
  if (log.log[index][0] === 'putImageData') return { index, end: index };
  const restore = log.log.findIndex((op: LogOp, at: number) => at > index && op[0] === 'restore');
  return { index, end: restore < 0 ? index : restore };
}

const tailOf = (log: CanvasLog): LogOp[] => {
  const step = rasterStep(log);
  if (!step) throw new Error('no raster step in the recording');
  return log.log.slice(step.end + 1);
};

interface TileRectShape {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The 3 x 2 grid of a 640 x 512 map at 8x in tiles of 2048 px (the image is 5120 x 4096). */
const GRID_2048: TileRectShape[] = [
  { x: 0, y: 0, width: 2048, height: 2048 },
  { x: 2048, y: 0, width: 2048, height: 2048 },
  { x: 4096, y: 0, width: 1024, height: 2048 },
  { x: 0, y: 2048, width: 2048, height: 2048 },
  { x: 2048, y: 2048, width: 2048, height: 2048 },
  { x: 4096, y: 2048, width: 1024, height: 2048 },
];

/** The 2 x 1 grid of the same image in tiles of 4096 px. */
const GRID_4096: TileRectShape[] = [
  { x: 0, y: 0, width: 4096, height: 4096 },
  { x: 4096, y: 0, width: 1024, height: 4096 },
];

const zeroed = (value: number): number => value + 0;

describe('MapImageExporter tile drawing', () => {
  let store: EditorStore;
  let state: ExportRunState;
  let choose: ChoiceShape;
  let exporter: MapImageExporter;
  let h: CanvasHarness;
  let download: ReturnType<typeof vi.fn>;
  let iconLoad: ReturnType<typeof vi.fn>;
  let textureLoad: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    download = vi.fn();
    iconLoad = vi.fn(() => Promise.resolve(DRAGON_ICON));
    textureLoad = vi.fn(() => Promise.resolve(GRASS_DRAWABLE));
    TestBed.configureTestingModule({
      providers: [
        { provide: FileDownload, useValue: { download } },
        { provide: IconImages, useValue: { load: iconLoad } },
        { provide: TextureImages, useValue: { load: textureLoad } },
      ],
    });
    exporter = TestBed.inject(MapImageExporter);
    store = new EditorStore();
    state = store as unknown as ExportRunState;
    choose = store as unknown as ChoiceShape;
    h = new CanvasHarness(() => state.exportStatus());
    h.install();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function exportTiles(project: MapProject, tileSize: number, scale: number, format = 'png'): Promise<void> {
    store.loadProject(project);
    choose.setExportLayout('tiles');
    choose.setExportTileSize(tileSize);
    choose.setExportScale(scale);
    choose.setExportFormat(format);
    await exporter.run(store);
    expect(state.exportStatus().startsWith('Exported '), state.exportStatus()).toBe(true);
  }

  describe('the canvases', () => {
    it('draws each tile on a canvas of exactly its size and never on one larger than a tile or the map side', async () => {
      await exportTiles(island('coloured', 640, 512), 2048, 8);
      expect(h.blobs.map((b: BlobLog) => [b.width, b.height])).toEqual(GRID_2048.map((t: TileRectShape) => [t.width, t.height]));
      const tiles = h.tileLogs();
      expect(tiles.map((t: CanvasLog) => [t.size?.width, t.size?.height])).toEqual(GRID_2048.map((t: TileRectShape) => [t.width, t.height]));
      for (const context of h.contexts) {
        expect(context.size?.width ?? 0).toBeLessThanOrEqual(2048);
        expect(context.size?.height ?? 0).toBeLessThanOrEqual(2048);
      }
    });

    it('renders the terrain raster once for the whole export, at 1 px per map unit, with the pixels of renderMapImage', async () => {
      const project = island('coloured', 640, 512);
      await exportTiles(project, 2048, 8);
      const created = h.contexts.flatMap((c: CanvasLog) => c.log.filter((op: LogOp) => op[0] === 'createImageData'));
      expect(created).toEqual([['createImageData', 640, 512]]);
      const put = h.contexts.flatMap((c: CanvasLog) => c.log.filter((op: LogOp) => op[0] === 'putImageData'));
      expect(put.length).toBeGreaterThanOrEqual(1);
      const drawn = put[0][1] as { data: Uint8ClampedArray; width: number; height: number };
      const expected = { data: new Uint8ClampedArray(640 * 512 * 4), width: 640, height: 512 };
      renderMapImage(store.project, expected as unknown as ImageData);
      let different = 0;
      let painted = 0;
      for (let i = 0; i < expected.data.length; i++) {
        if (drawn.data[i] !== expected.data[i]) different++;
        if (expected.data[i] !== 0) painted++;
      }
      expect(different).toBe(0);
      expect(painted).toBeGreaterThan(0);
    });

    it('releases each tile canvas before the next one is made, and every canvas at the end', async () => {
      await exportTiles(island('coloured', 640, 512), 2048, 8);
      expect(h.blobs.length).toBe(6);
      expect(h.heldAtStart.length).toBeGreaterThanOrEqual(5);
      expect(h.heldAtStart.every((held: number) => held === 0)).toBe(true);
      expect(h.allReleased()).toBe(true);
    });
  });

  describe('the raster of each tile', () => {
    it('translates by (-x, -y), places the raster nearest-neighbour over the tile and restores smoothing', async () => {
      await exportTiles(island('coloured', 640, 512), 2048, 8);
      const tiles = h.tileLogs();
      expect(tiles.length).toBe(GRID_2048.length);
      tiles.forEach((log: CanvasLog, index: number) => {
        const t = GRID_2048[index];
        const label = `tile ${index + 1}`;
        const step = rasterStep(log);
        expect(step, label).not.toBeNull();
        const translate = log.log.findIndex(
          (op: LogOp) => op[0] === 'translate' && zeroed(Number(op[1])) === zeroed(-t.x) && zeroed(Number(op[2])) === zeroed(-t.y),
        );
        expect(translate, `${label}: translate(-x, -y) before the raster`).toBeGreaterThanOrEqual(0);
        expect(translate, label).toBeLessThan(step!.index);

        const op = log.log[step!.index];
        expect(op[0], label).toBe('drawImage');
        const drawState = log.states[step!.index];
        expect(drawState.smoothing, `${label}: smoothing off while the raster is drawn`).toBe(false);
        const args = op.slice(1) as number[];
        const k = drawState.scale;
        const [sx, sy, sw, sh] = args.length === 9 ? [args[1], args[2], args[3], args[4]] : [0, 0, 640, 512];
        const [dx, dy, dw, dh] = (args.length === 9 ? [args[5], args[6], args[7], args[8]] : args.length === 5 ? [args[1], args[2], args[3], args[4]] : [args[1], args[2], 640, 512]).map(
          (v: number) => v * k,
        );
        expect([dw / sw, dh / sh], `${label}: the raster is magnified by the scale`).toEqual([8, 8]);
        expect([dx, dy], `${label}: cell edges fall on whole pixels`).toEqual([sx * 8, sy * 8]);
        expect(dx, label).toBeLessThanOrEqual(t.x);
        expect(dy, label).toBeLessThanOrEqual(t.y);
        expect(dx + dw, label).toBeGreaterThanOrEqual(t.x + t.width);
        expect(dy + dh, label).toBeGreaterThanOrEqual(t.y + t.height);

        expect(log.states[step!.end + 1].smoothing, `${label}: smoothing restored after the raster`).toBe(true);
        expect(
          log.log.slice(step!.end + 1).some((o: LogOp) => o[0] === 'scale' && o[1] === 8 && o[2] === 8),
          `${label}: scale(8, 8) for the map drawing`,
        ).toBe(true);
      });
    });

    it('fills a JPEG tile opaque white over the whole tile before anything else is drawn', async () => {
      await exportTiles(island('coloured', 640, 512), 4096, 8, 'jpeg');
      const tiles = h.tileLogs();
      expect(tiles.length).toBe(GRID_4096.length);
      tiles.forEach((log: CanvasLog, index: number) => {
        const t = GRID_4096[index];
        const label = `tile ${index + 1}`;
        const fill = log.log.findIndex((op: LogOp) => op[0] === 'fillRect');
        expect(fill, label).toBeGreaterThanOrEqual(0);
        expect(log.log[fill].slice(1), label).toEqual([0, 0, t.width, t.height]);
        const style = log.log.slice(0, fill).filter((op: LogOp) => op[0] === 'set:fillStyle').pop();
        expect(style?.[1], label).toBe('#ffffff');
        const step = rasterStep(log);
        expect(step!.index, label).toBeGreaterThan(fill);
        const translate = log.log.findIndex((op: LogOp) => op[0] === 'translate');
        expect(translate, label).toBeGreaterThan(fill);
      });
    });

    it('does not fill a PNG tile before its raster, so transparency is kept', async () => {
      await exportTiles(island('coloured', 640, 512), 4096, 8, 'png');
      const tiles = h.tileLogs();
      expect(tiles.length).toBe(2);
      for (const log of tiles) {
        const step = rasterStep(log)!;
        // Anchored: the tile has its translation and raster, and no fill comes before them.
        expect(log.log.some((op: LogOp) => op[0] === 'translate')).toBe(true);
        expect(log.log.slice(0, step.index).some((op: LogOp) => op[0] === 'fillRect')).toBe(false);
      }
    });
  });

  describe('the drawing after the raster', () => {
    async function singleTail(project: MapProject, scale: number): Promise<LogOp[]> {
      h.reset();
      const encoder = TestBed.inject(PngEncoder);
      const icons = TestBed.inject(IconImages) as unknown as IconSource;
      const textures = TestBed.inject(TextureImages) as unknown as Parameters<PngEncoder['encode']>[2];
      await encoder.encode(project, icons, textures, { format: 'png', scale } as unknown as ExportImageOptions);
      const logs = h.tileLogs();
      expect(logs.length).toBe(1);
      return tailOf(logs[0]);
    }

    it('equals the single-image export after its raster step, for every tile, at 4x with the frame, compass, texture, icon and curved label', async () => {
      for (const hideLabels of [false, true]) {
        const label = hideLabels ? 'labels hidden' : 'labels shown';
        const expected = await singleTail(fancy(1024, 768, hideLabels), 4);
        // Anchors: the single-image tail really holds the features that the tiles must repeat.
        expect(expected.length, label).toBeGreaterThan(100);
        expect(expected.some((op: LogOp) => op[0] === 'createPattern'), label).toBe(true);
        expect(expected.some((op: LogOp) => op[0] === 'drawImage' && op[1] === DRAGON_ICON.image), label).toBe(true);
        if (!hideLabels) expect(expected.some((op: LogOp) => op[0] === 'measureText'), `${label}: curved label`).toBe(true);

        h.reset();
        await exportTiles(fancy(1024, 768, hideLabels), 2048, 4);
        const tiles = h.tileLogs();
        expect(tiles.length, label).toBe(4);
        tiles.forEach((log: CanvasLog, index: number) => {
          expect(tailOf(log), `${label}: tile ${index + 1}`).toEqual(expected);
        });
      }
    }, 120000);

    it('equals the single-image export after its raster step at 1x and at 2x', async () => {
      for (const scale of [1, 2]) {
        const expected = await singleTail(fancy(1024, 768, false), scale);
        expect(expected.length, `${scale}x`).toBeGreaterThan(100);
        h.reset();
        await exportTiles(fancy(1024, 768, false), 4096, scale);
        const tiles = h.tileLogs();
        expect(tiles.length, `${scale}x`).toBe(1);
        expect(tailOf(tiles[0]), `${scale}x`).toEqual(expected);
      }
    }, 120000);
  });

  describe('the snapshot and the loads', () => {
    it('draws every tile from the project as it was at the press, whatever is edited while the export runs', async () => {
      await exportTiles(fancy(640, 512, false), 4096, 8);
      const reference = h.tileLogs().map((l: CanvasLog) => l.log);
      expect(reference.length).toBe(2);

      const edit = (): void => {
        const live = store.project;
        live.symbols.push({ kind: 'castle', x: 300, y: 300, scale: 2 } as PlacedSymbol);
        live.labels.push({ ...live.labels[0], text: 'Added meanwhile' });
        live.paths.length = 0;
        live.terrain[100] = TerrainCode.Land;
        setProjectTheme(live, 'monochrome');
        setProjectLayerHidden(live, 'symbols', true);
      };
      h.reset({
        onBlob: (call: number): void => {
          if (call === 1) edit();
        },
      });
      iconLoad.mockImplementationOnce(() => {
        edit();
        return Promise.resolve(DRAGON_ICON);
      });
      await exportTiles(fancy(640, 512, false), 4096, 8);
      const edited = h.tileLogs().map((l: CanvasLog) => l.log);
      expect(edited.length).toBe(2);
      // Anchor: the edits above really change what a drawing would show.
      expect(store.project.symbols.length).toBeGreaterThan(2);
      expect(edited[0]).toEqual(reference[0]);
      expect(edited[1]).toEqual(reference[1]);
    }, 120000);

    it('loads each icon and each texture once for the whole export, not once per tile', async () => {
      await exportTiles(fancy(640, 512, false), 2048, 8);
      expect(h.blobs.length).toBe(6);
      expect(iconLoad).toHaveBeenCalledTimes(1);
      expect(textureLoad).toHaveBeenCalledTimes(1);
    }, 120000);
  });
});
