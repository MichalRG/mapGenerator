import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore, type ExportDialogState, type ExportRunState } from './editor-store';
import { FileDownload } from './file-download';
import { IconImages } from './icon-images';
import { MapImageExporter } from './map-image-export';
import { PngEncoder } from './png-export';
import { TextureImages } from './texture-images';
import { StoreZipWriter } from '../map/zip-store';

/**
 * The tiled export run behind the Export dialog (P1 EXPORT X2, AC11, AC13, AC14, AC19 to AC23, AC25 to
 * AC27, AC28): with the layout Tiles the runner delivers one store-only ZIP (manifest.json first, then the
 * tiles in row-major order), shows 'Exporting tile k of N…' before each tile, lets a macrotask pass
 * between tiles, names the tile that failed, can be cancelled and releases every canvas on every path.
 * Only the browser canvas is doubled: every canvas gets its own recording context and a toBlob that
 * returns a small Blob with known bytes (jsdom has no canvas), the download service is a double, and
 * the encoder and the ZIP writer are the real code. The map is 640 x 512, so 8x gives a 5120 x 4096 image:
 * 2 x 1 tiles of 4096 px (the second is 1024 px wide), or 3 x 2 tiles of 2048 px.
 */

type LogOp = [string, ...unknown[]];

interface DrawState {
  smoothing: boolean;
  scale: number;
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
    let state: DrawState = { smoothing: true, scale: 1 };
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

async function readBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (): void => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = (): void => reject(new Error('could not read the blob'));
    reader.readAsArrayBuffer(blob);
  });
}

interface ZipEntryShape {
  name: string;
  bytes: Uint8Array;
}

/** Reads the local entries of a store-only archive, and checks the central directory lists the same names. */
function readZip(archive: Uint8Array): ZipEntryShape[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const endAt = archive.length - 22;
  expect(view.getUint32(endAt, true), 'end record').toBe(0x06054b50);
  const count = view.getUint16(endAt + 10, true);
  const directoryOffset = view.getUint32(endAt + 16, true);
  const entries: ZipEntryShape[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true), `local header ${i}`).toBe(0x04034b50);
    expect(view.getUint16(at + 8, true), `method ${i}`).toBe(0);
    const size = view.getUint32(at + 22, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = String.fromCharCode(...archive.subarray(at + 30, at + 30 + nameLength));
    entries.push({ name, bytes: archive.slice(at + 30 + nameLength, at + 30 + nameLength + size) });
    at += 30 + nameLength + size;
  }
  expect(at, 'the entries end at the directory').toBe(directoryOffset);
  const names: string[] = [];
  let central = directoryOffset;
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(central, true), `central header ${i}`).toBe(0x02014b50);
    const nameLength = view.getUint16(central + 28, true);
    names.push(String.fromCharCode(...archive.subarray(central + 46, central + 46 + nameLength)));
    central += 46 + nameLength;
  }
  expect(names).toEqual(entries.map((e: ZipEntryShape) => e.name));
  return entries;
}

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const DRAGON: MapAsset = { id: 'icon-1', name: 'Dragon', data: 'data:image/png;base64,BBBB' };
const DRAGON_ICON: SymbolIcon = { image: { name: 'dragon' } as unknown as CanvasImageSource, width: 32, height: 16 };

function mapProject(name?: string): MapProject {
  const project = createMapProject({ width: 640, height: 512 });
  for (let row = 8; row <= 40; row++) {
    for (let col = 10; col <= 60; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = BiomeCode.Forest;
    }
  }
  if (name !== undefined) project.settings.name = name;
  return project;
}

describe('MapImageExporter in tiles', () => {
  let store: EditorStore;
  let state: ExportRunState;
  let dialog: ExportDialogState;
  let choose: ChoiceShape;
  let exporter: MapImageExporter;
  let h: CanvasHarness;
  let download: ReturnType<typeof vi.fn>;
  let iconLoad: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    download = vi.fn();
    iconLoad = vi.fn(() => Promise.resolve(DRAGON_ICON));
    TestBed.configureTestingModule({
      providers: [
        { provide: FileDownload, useValue: { download } },
        { provide: IconImages, useValue: { load: iconLoad } },
        { provide: TextureImages, useValue: { load: vi.fn(() => Promise.reject(new Error('no textures here'))) } },
      ],
    });
    exporter = TestBed.inject(MapImageExporter);
    store = new EditorStore();
    store.loadProject(mapProject());
    state = store as unknown as ExportRunState;
    dialog = store as unknown as ExportDialogState;
    choose = store as unknown as ChoiceShape;
    h = new CanvasHarness(() => state.exportStatus());
    h.install();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Tiles, the given tile size and scale, PNG unless said otherwise. */
  function tiled(tileSize: number, scale: number, format = 'png', quality?: number): void {
    choose.setExportLayout('tiles');
    choose.setExportTileSize(tileSize);
    choose.setExportScale(scale);
    choose.setExportFormat(format);
    if (quality !== undefined) choose.setExportQuality(quality);
  }

  async function downloaded(): Promise<{ blob: Blob; name: string }> {
    expect(download).toHaveBeenCalledTimes(1);
    return { blob: download.mock.calls[0][0] as Blob, name: download.mock.calls[0][1] as string };
  }

  describe('the archive', () => {
    it('downloads one ZIP of type application/zip named after the project and the scale, and never encodes the whole image', async () => {
      const whole = vi.spyOn(PngEncoder.prototype, 'encode');
      tiled(4096, 8);
      await exporter.run(store);
      const { blob, name } = await downloaded();
      expect(name).toBe('untitled-map@8x-tiles.zip');
      expect(blob.type).toBe('application/zip');
      expect(whole).not.toHaveBeenCalled();
      expect(h.blobs.length).toBe(2);
    });

    it('holds manifest.json first and then the tiles in row-major order, with the exact bytes the tile encoder produced', async () => {
      tiled(2048, 8);
      await exporter.run(store);
      const { blob } = await downloaded();
      const entries = readZip(await readBytes(blob));
      expect(entries.map((e: ZipEntryShape) => e.name)).toEqual([
        'manifest.json',
        'untitled-map@8x-r1c1.png',
        'untitled-map@8x-r1c2.png',
        'untitled-map@8x-r1c3.png',
        'untitled-map@8x-r2c1.png',
        'untitled-map@8x-r2c2.png',
        'untitled-map@8x-r2c3.png',
      ]);
      entries.slice(1).forEach((entry: ZipEntryShape, index: number) => {
        expect(text(entry.bytes), entry.name).toBe(`tile-${index + 1}`);
      });
    });

    it('describes the grid in manifest.json with the specified keys in order', async () => {
      tiled(4096, 8);
      await exporter.run(store);
      const { blob } = await downloaded();
      const [manifestEntry] = readZip(await readBytes(blob));
      expect(manifestEntry.name).toBe('manifest.json');
      const manifest = JSON.parse(text(manifestEntry.bytes)) as Record<string, unknown>;
      expect(Object.keys(manifest)).toEqual(['format', 'version', 'image', 'scale', 'tileSize', 'columns', 'rows', 'fileFormat', 'tiles']);
      expect(manifest['format']).toBe('fantasy-map-generator/tiles');
      expect(manifest['version']).toBe(1);
      expect(manifest['image']).toEqual({ width: 5120, height: 4096 });
      expect([manifest['scale'], manifest['tileSize'], manifest['columns'], manifest['rows'], manifest['fileFormat']]).toEqual([8, 4096, 2, 1, 'png']);
      expect(manifest['tiles']).toEqual([
        { file: 'untitled-map@8x-r1c1.png', row: 1, column: 1, x: 0, y: 0, width: 4096, height: 4096 },
        { file: 'untitled-map@8x-r1c2.png', row: 1, column: 2, x: 4096, y: 0, width: 1024, height: 4096 },
      ]);
    });

    it('names JPEG tiles with jpg, records fileFormat jpeg and encodes every tile as JPEG with the chosen quality', async () => {
      tiled(4096, 8, 'jpeg', 0.8);
      await exporter.run(store);
      expect(h.blobs.length).toBe(2);
      for (const b of h.blobs) {
        expect(b.type).toBe('image/jpeg');
        expect(b.quality as number).toBeCloseTo(0.8, 8);
      }
      const { blob } = await downloaded();
      const entries = readZip(await readBytes(blob));
      expect(entries.map((e: ZipEntryShape) => e.name)).toEqual(['manifest.json', 'untitled-map@8x-r1c1.jpg', 'untitled-map@8x-r1c2.jpg']);
      expect((JSON.parse(text(entries[0].bytes)) as { fileFormat: string }).fileFormat).toBe('jpeg');
    });

    it('encodes PNG tiles as image/png', async () => {
      tiled(4096, 8);
      await exporter.run(store);
      expect(h.blobs.map((b: BlobLog) => b.type)).toEqual(['image/png', 'image/png']);
    });

    it('delivers a single 1x tile still as a ZIP, named after the map without a scale suffix', async () => {
      store.loadProject(mapProject('My Kingdom'));
      tiled(4096, 1);
      await exporter.run(store);
      const { blob, name } = await downloaded();
      expect(name).toBe('my-kingdom-tiles.zip');
      const entries = readZip(await readBytes(blob));
      expect(entries.map((e: ZipEntryShape) => e.name)).toEqual(['manifest.json', 'my-kingdom-r1c1.png']);
      expect(state.exportStatus()).toMatch(/^Exported my-kingdom-tiles\.zip \(.*, 640 × 512 px\)\.$/);
    });

    it('reports success with the archive name, the grid and the image size, and leaves the dialog state ready for the next export', async () => {
      tiled(2048, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Exported untitled-map@8x-tiles.zip (3 × 2 tiles, 5120 × 4096 px).');
      expect(state.exporting()).toBe(false);
      expect(state.beginExport()).toBe(true);
      state.finishExport('x');
    });

    it('releases every canvas after a successful run', async () => {
      tiled(2048, 8);
      await exporter.run(store);
      expect(h.blobs.length).toBe(6);
      expect(h.allReleased()).toBe(true);
    });

    it('goes back to the single-image export when the layout is Single image again', async () => {
      tiled(4096, 8);
      await exporter.run(store);
      expect((await downloaded()).name).toBe('untitled-map@8x-tiles.zip');

      choose.setExportLayout('single');
      choose.setExportScale(2);
      const whole = vi.spyOn(PngEncoder.prototype, 'encode').mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
      const tilesBefore = h.blobs.length;
      await exporter.run(store);
      expect(whole).toHaveBeenCalledTimes(1);
      expect(download).toHaveBeenCalledTimes(2);
      expect(download.mock.calls[1][1]).toBe('untitled-map@2x.png');
      expect(h.blobs.length).toBe(tilesBefore);
      expect(state.exportStatus()).toBe('Exported untitled-map@2x.png (1280 × 1024 px).');
    });
  });

  describe('progress and responsiveness', () => {
    it('shows Exporting… at once and Exporting tile k of N… before each tile is encoded', async () => {
      tiled(2048, 8);
      const finished = exporter.run(store);
      expect(state.exporting()).toBe(true);
      expect(state.exportStatus()).toBe('Exporting…');
      expect(h.blobs.length).toBe(0);
      await finished;
      expect(h.blobs.map((b: BlobLog) => b.status)).toEqual([
        'Exporting tile 1 of 6…',
        'Exporting tile 2 of 6…',
        'Exporting tile 3 of 6…',
        'Exporting tile 4 of 6…',
        'Exporting tile 5 of 6…',
        'Exporting tile 6 of 6…',
      ]);
    });

    it('lets a macrotask pass between the end of one tile and the start of the next', async () => {
      tiled(2048, 8);
      await exporter.run(store);
      expect(h.blobs.length).toBe(6);
      expect(h.yieldedAtStart.length).toBeGreaterThanOrEqual(5);
      expect(h.yieldedAtStart.every((fired: boolean) => fired)).toBe(true);
    });

    it('allows only one export at a time: a second press starts nothing', async () => {
      tiled(4096, 8);
      const first = exporter.run(store);
      const second = exporter.run(store);
      await Promise.all([first, second]);
      expect(h.blobs.length).toBe(2);
      expect(download).toHaveBeenCalledTimes(1);
      expect(state.exportStatus()).toBe('Exported untitled-map@8x-tiles.zip (2 × 1 tiles, 5120 × 4096 px).');
    });

    it('keeps a tiled run going and its outcome in the store when the dialog is closed meanwhile', async () => {
      tiled(4096, 8);
      dialog.openExportDialog();
      h.options.onBlob = (call: number): void => {
        if (call === 1) dialog.closeExportDialog();
      };
      const finished = exporter.run(store);
      await finished;
      expect(dialog.exportDialogOpen()).toBe(false);
      expect(download).toHaveBeenCalledTimes(1);
      dialog.openExportDialog();
      expect(state.exporting()).toBe(false);
      expect(state.exportStatus()).toBe('Exported untitled-map@8x-tiles.zip (2 × 1 tiles, 5120 × 4096 px).');
    });
  });

  describe('a failure', () => {
    it('names the tile, its row and its column, stops there and downloads nothing', async () => {
      const cases: Array<[number, string]> = [
        [2, 'tile 2 of 6 (row 1, column 2)'],
        [4, 'tile 4 of 6 (row 2, column 1)'],
        [6, 'tile 6 of 6 (row 2, column 3)'],
      ];
      for (const [tile, where] of cases) {
        h.reset({ nullBlobAt: tile });
        download.mockReset();
        tiled(2048, 8);
        await exporter.run(store);
        expect(state.exportStatus(), where).toBe(`Could not export image: ${where}: the map is too large to encode.`);
        expect(state.exporting(), where).toBe(false);
        expect(download, where).not.toHaveBeenCalled();
        expect(h.blobs.length, `${where}: no tile after the failed one`).toBe(tile);
        expect(h.allReleased(), `${where}: canvases released`).toBe(true);
      }
    });

    it('names the tile when drawing it throws, and draws no further tile', async () => {
      h.reset({ throwTranslateAt: 2 });
      tiled(2048, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Could not export image: tile 2 of 6 (row 1, column 2): the canvas is broken.');
      expect(download).not.toHaveBeenCalled();
      expect(h.blobs.length).toBe(1);
      expect(state.exporting()).toBe(false);
      expect(h.allReleased()).toBe(true);
    });

    it('fails a JPEG tile that the browser encoded as another type, naming the tile', async () => {
      h.reset({ blobType: 'image/png' });
      tiled(4096, 8, 'jpeg');
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Could not export image: tile 1 of 2 (row 1, column 1): this browser cannot encode JPEG images.');
      expect(download).not.toHaveBeenCalled();
      expect(h.blobs.length).toBe(1);
    });

    it('allows the next tiled export after a failed tile and replaces the failure status', async () => {
      h.reset({ nullBlobAt: 1 });
      tiled(4096, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toContain('Could not export image: tile 1 of 2');
      h.reset();
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Exported untitled-map@8x-tiles.zip (2 × 1 tiles, 5120 × 4096 px).');
      expect(download).toHaveBeenCalledTimes(1);
    });

    it('reports a failure of the shared preparation without a tile, encodes nothing and releases the raster', async () => {
      h.reset({ createImageDataThrows: true });
      tiled(2048, 8);
      await exporter.run(store);
      const status = state.exportStatus();
      expect(status.startsWith('Could not export image: ')).toBe(true);
      expect(status).not.toMatch(/tile \d+ of \d+/);
      expect(h.blobs.length).toBe(0);
      expect(download).not.toHaveBeenCalled();
      expect(state.exporting()).toBe(false);
      expect(h.allReleased()).toBe(true);
    });

    it('reports an icon that cannot be loaded in the X1 form, before any tile', async () => {
      const project = mapProject();
      (project as unknown as { assets: MapAsset[] }).assets = [{ ...DRAGON }];
      project.symbols.push({ kind: CUSTOM_SYMBOL_KIND, asset: 'icon-1', x: 100, y: 100, scale: 1 } as unknown as PlacedSymbol);
      store.loadProject(project);
      iconLoad.mockRejectedValue(new Error('decode failed'));
      tiled(2048, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Could not export image: the icon "Dragon" could not be drawn.');
      expect(h.blobs.length).toBe(0);
      expect(download).not.toHaveBeenCalled();
    });

    it('refuses a request over the tiled caps with its reason and creates no canvas', async () => {
      const cases: Array<[number, number, number, string]> = [
        [8192, 8192, 4096, '8x would be 65536 × 65536 px, more than 1073741824 pixels'],
        [4100, 3844, 2048, '8x in tiles of 2048 px would need 272 tiles, more than 256'],
      ];
      for (const [width, height, tileSize, reason] of cases) {
        store.loadProject(createMapProject({ width, height }));
        tiled(tileSize, 8);
        const made = vi.spyOn(document, 'createElement');
        await exporter.run(store);
        const canvasesMade = made.mock.calls.filter((c: unknown[]) => c[0] === 'canvas').length;
        made.mockRestore();
        expect(state.exportStatus(), reason).toBe(`Could not export image: ${reason}.`);
        expect(canvasesMade, reason).toBe(0);
        expect(h.contexts.length, reason).toBe(0);
        expect(download).not.toHaveBeenCalled();
        expect(state.exporting()).toBe(false);
      }
    });

    it('reports a failing download in the X1 form and releases every canvas', async () => {
      download.mockImplementation(() => {
        throw new Error('this browser cannot download files');
      });
      tiled(4096, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Could not export image: this browser cannot download files.');
      expect(state.exporting()).toBe(false);
      expect(h.allReleased()).toBe(true);
    });
  });

  describe('the archive size cap', () => {
    it('fails like a tile failure when the archive would be larger than 2 GiB, and downloads nothing', async () => {
      vi.spyOn(StoreZipWriter.prototype, 'projectedSize').mockReturnValue(2147483649);
      tiled(2048, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toMatch(/^Could not export image: tile \d+ of 6 \(row \d, column \d\): the tiles would be larger than 2 GiB together\.$/);
      expect(download).not.toHaveBeenCalled();
      expect(state.exporting()).toBe(false);
      expect(h.allReleased()).toBe(true);
    });

    it('allows an archive of exactly 2 GiB', async () => {
      vi.spyOn(StoreZipWriter.prototype, 'projectedSize').mockReturnValue(2147483648);
      tiled(4096, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Exported untitled-map@8x-tiles.zip (2 × 1 tiles, 5120 × 4096 px).');
      expect(download).toHaveBeenCalledTimes(1);
    });
  });

  describe('Cancel', () => {
    it('stops after the current tile: Cancelling…, then Export cancelled., no further tile, no download, canvases released', async () => {
      const seen: { first: boolean; second: boolean; statusAfter: string } = { first: false, second: true, statusAfter: '' };
      h.reset({
        onBlob: (call: number): void => {
          if (call !== 2) return;
          seen.first = choose.requestExportCancel();
          seen.statusAfter = state.exportStatus();
          seen.second = choose.requestExportCancel();
        },
      });
      tiled(2048, 8);
      await exporter.run(store);
      expect(seen.first).toBe(true);
      expect(seen.statusAfter).toBe('Cancelling…');
      expect(seen.second).toBe(false);
      expect(state.exportStatus()).toBe('Export cancelled.');
      expect(state.exporting()).toBe(false);
      expect(h.blobs.length).toBe(2);
      expect(download).not.toHaveBeenCalled();
      expect(h.allReleased()).toBe(true);
    });

    it('can be pressed right after Export, before any tile', async () => {
      tiled(2048, 8);
      const finished = exporter.run(store);
      expect(choose.requestExportCancel()).toBe(true);
      expect(state.exportStatus()).toBe('Cancelling…');
      await finished;
      expect(state.exportStatus()).toBe('Export cancelled.');
      expect(h.blobs.length).toBe(0);
      expect(download).not.toHaveBeenCalled();
      expect(h.allReleased()).toBe(true);
    });

    it('is refused once the export has ended, and the next export works normally', async () => {
      h.reset({
        onBlob: (call: number): void => {
          if (call === 1) choose.requestExportCancel();
        },
      });
      tiled(4096, 8);
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Export cancelled.');
      expect(choose.requestExportCancel()).toBe(false);

      h.reset();
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Exported untitled-map@8x-tiles.zip (2 × 1 tiles, 5120 × 4096 px).');
      expect(download).toHaveBeenCalledTimes(1);
    });
  });
});
