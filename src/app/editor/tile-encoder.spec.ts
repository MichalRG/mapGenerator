import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import { tileGrid, type ExportTile, type TiledExportScale } from '../map/export-tiles';
import { createMapProject, type MapProject } from '../map/map-project';
import type { MapAsset } from '../map/assets';
import { setProjectTheme } from '../map/themes';
import { setProjectTexture } from '../map/textures';
import type { PlacedSymbol } from '../map/symbols';
import type { IconSource } from './icon-images';
import { JPEG_BACKGROUND } from './png-export';
import { TileEncoder, type TiledExportJob, type TiledExportOptions } from './tile-encoder';
import type { TextureSource } from './texture-images';

/**
 * P1 DEBT D1: TileEncoder on its own (planned in X2 T4). Every canvas gets its own recording context,
 * keyed by the canvas element, and its size is recorded at its first getContext call, because the
 * encoder releases canvases to 0 x 0 afterwards. The first canvas that asks for a context is the shared
 * terrain raster of the job; every later one is a tile. Failures are forced with the doubles of the
 * harness, and every spy is restored after each test.
 */

type TileOp = [string, ...unknown[]];

interface TileRecording {
  readonly canvas: HTMLCanvasElement;
  readonly size: { readonly width: number; readonly height: number };
  readonly log: TileOp[];
  /** The effective imageSmoothingEnabled at each drawImage call. */
  readonly drawSmoothing: boolean[];
}

interface TileMode {
  tileContext: 'ok' | 'null';
  blob: 'ok' | 'null' | 'throw';
}

const MAP_WIDTH = 10;
const MAP_HEIGHT = 7;
const TILE_SIZE = 8;

/** A 10 x 7 sea map with some land, so that the coastline draws something after the raster. */
function smallMap(): MapProject {
  const project = createMapProject({ width: MAP_WIDTH, height: MAP_HEIGHT });
  for (const [col, row] of [[1, 0], [1, 1], [2, 1]]) project.terrain[row * project.columns + col] = TerrainCode.Land;
  return project;
}

function optionsFor(scale: TiledExportScale, format: 'png' | 'jpeg' = 'png'): TiledExportOptions {
  return { format, scale, tileSize: TILE_SIZE };
}

describe('TileEncoder', () => {
  let encoder: TileEncoder;
  let recordings: TileRecording[];
  let byCanvas: Map<HTMLCanvasElement, TileRecording>;
  let contexts: Map<HTMLCanvasElement, Record<string, unknown>>;
  let attempts: HTMLCanvasElement[];
  let blobCanvases: HTMLCanvasElement[];
  let rasterCanvas: HTMLCanvasElement | null;
  let created: string[];
  let mode: TileMode;

  function makeContext(recording: TileRecording): Record<string, unknown> {
    let smoothing = true;
    const saved: boolean[] = [];
    return new Proxy({} as Record<string, unknown>, {
      get(_target, key): unknown {
        const name = String(key);
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => {
            recording.log.push(['createImageData', w, h]);
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        if (name === 'createPattern') {
          return (...args: unknown[]): unknown => {
            recording.log.push(['createPattern', ...args]);
            return { pattern: true };
          };
        }
        return (...args: unknown[]): void => {
          recording.log.push([name, ...args]);
          if (name === 'save') saved.push(smoothing);
          else if (name === 'restore') smoothing = saved.pop() ?? smoothing;
          else if (name === 'drawImage') recording.drawSmoothing.push(smoothing);
        };
      },
      set(_target, key, value): boolean {
        recording.log.push([`set:${String(key)}`, value]);
        if (key === 'imageSmoothingEnabled') smoothing = Boolean(value);
        return true;
      },
    });
  }

  beforeEach(() => {
    encoder = TestBed.inject(TileEncoder);
    recordings = [];
    byCanvas = new Map();
    contexts = new Map();
    attempts = [];
    blobCanvases = [];
    rasterCanvas = null;
    created = [];
    mode = { tileContext: 'ok', blob: 'ok' };

    const realCreate = document.createElement.bind(document) as (tag: string) => HTMLElement;
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      created.push(tag);
      return realCreate(tag);
    }) as unknown as typeof document.createElement);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      attempts.push(this);
      if (rasterCanvas === null) rasterCanvas = this;
      else if (mode.tileContext === 'null') return null;
      const known = contexts.get(this);
      if (known) return known;
      const recording: TileRecording = {
        canvas: this,
        size: { width: this.width, height: this.height },
        log: [],
        drawSmoothing: [],
      };
      recordings.push(recording);
      byCanvas.set(this, recording);
      const made = makeContext(recording);
      contexts.set(this, made);
      return made;
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      blobCanvases.push(this);
      if (mode.blob === 'throw') throw new Error('toBlob failed');
      const callback = args[0] as (blob: Blob | null) => void;
      callback(mode.blob === 'null' ? null : new Blob(['bytes'], { type: typeof args[1] === 'string' ? args[1] : 'image/png' }));
    } as unknown as HTMLCanvasElement['toBlob']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const canvasCount = (): number => created.filter((tag) => tag === 'canvas').length;

  async function prepare(project: MapProject, scale: TiledExportScale = 2, format: 'png' | 'jpeg' = 'png'): Promise<TiledExportJob> {
    return encoder.prepareSnapshot(project, undefined, undefined, optionsFor(scale, format));
  }

  /** Encodes one tile and returns the recording of the canvas it drew on (the newest one). */
  async function encodeOne(job: TiledExportJob, tile: ExportTile): Promise<TileRecording> {
    const before = recordings.length;
    await job.encodeTile(tile);
    expect(recordings.length).toBe(before + 1);
    return recordings[recordings.length - 1];
  }

  /** An op with -0 written as 0, so a translation by -0 equals one by 0. */
  const plain = (op: TileOp | undefined): unknown[] => (op ? [op[0], ...op.slice(1).map((v) => (typeof v === 'number' ? v + 0 : v))] : []);

  it('prepares the grid that tileGrid gives for the map, the scale and the tile size', async () => {
    const job = await prepare(smallMap(), 2);
    const expected = tileGrid(MAP_WIDTH, MAP_HEIGHT, 2, TILE_SIZE);
    if (!expected.ok) throw new Error('the reference grid must be valid');
    expect(job.grid.width).toBe(expected.width);
    expect(job.grid.height).toBe(expected.height);
    expect(job.grid.columns).toBe(expected.columns);
    expect(job.grid.rows).toBe(expected.rows);
    expect(job.grid.tiles).toEqual(expected.tiles);
    expect(job.grid.tiles.length).toBe(6);
    job.release();
  });

  it('draws every tile on a canvas of exactly the tile size', async () => {
    const job = await prepare(smallMap(), 2);
    const sizes: Array<[number, number]> = [];
    for (const tile of job.grid.tiles) {
      const recording = await encodeOne(job, tile);
      expect(recording.size, `tile r${tile.row}c${tile.column}`).toEqual({ width: tile.width, height: tile.height });
      sizes.push([tile.width, tile.height]);
    }
    // The edge tiles hold the remainder, so the spec really covers tiles of different sizes.
    expect(new Set(sizes.map((s) => s.join('x'))).size).toBeGreaterThan(1);
    job.release();
  });

  it('translates by the tile origin, draws the raster with smoothing off between save and restore, then scales', async () => {
    const job = await prepare(smallMap(), 2);
    for (const tile of job.grid.tiles) {
      const { log } = await encodeOne(job, tile);
      expect(plain(log[0]), `tile r${tile.row}c${tile.column} translate`).toEqual(['translate', -tile.x + 0, -tile.y + 0]);
      expect(log[1]).toEqual(['save']);
      expect(log[2]).toEqual(['set:imageSmoothingEnabled', false]);
      expect(log[3][0]).toBe('drawImage');
      expect(log[3][1]).toBe(rasterCanvas);
      expect(log[3].slice(2)).toEqual([0, 0, job.grid.width, job.grid.height]);
      expect(log[4]).toEqual(['restore']);
      expect(log[5]).toEqual(['scale', 2, 2]);
    }
    job.release();
  });

  it('draws the raster without any scale call at 1x', async () => {
    const job = await prepare(smallMap(), 1);
    const tile = job.grid.tiles[0];
    const { log } = await encodeOne(job, tile);
    expect(plain(log[0])).toEqual(['translate', -tile.x + 0, -tile.y + 0]);
    expect(log[3][0]).toBe('drawImage');
    expect(log[3][1]).toBe(rasterCanvas);
    expect(log[3].slice(2)).toEqual([0, 0, job.grid.width, job.grid.height]);
    expect(log[4]).toEqual(['restore']);
    expect(log.some((op) => op[0] === 'scale' && op[1] === 1 && op[2] === 1)).toBe(false);
    job.release();
  });

  it('renders the terrain raster once for all tiles and draws that same canvas nearest-neighbour', async () => {
    const job = await prepare(smallMap(), 2);
    const raster = rasterCanvas;
    expect(raster).not.toBeNull();
    expect(recordings).toHaveLength(1);
    expect(recordings[0].size).toEqual({ width: MAP_WIDTH, height: MAP_HEIGHT });
    for (const tile of job.grid.tiles) await encodeOne(job, tile);

    expect(recordings).toHaveLength(1 + job.grid.tiles.length);
    const imageCalls = recordings.flatMap((r) => r.log.filter((op) => op[0] === 'createImageData'));
    expect(imageCalls).toEqual([['createImageData', MAP_WIDTH, MAP_HEIGHT]]);
    const tileRecordings = recordings.slice(1);
    for (const recording of tileRecordings) {
      const draws = recording.log.filter((op) => op[0] === 'drawImage' && op[1] === raster);
      expect(draws).toHaveLength(1);
      expect(recording.drawSmoothing[0]).toBe(false);
    }
    // The shared raster stays alive until the job is released.
    expect(raster?.width).toBe(MAP_WIDTH);
    expect(raster?.height).toBe(MAP_HEIGHT);
    job.release();
  });

  it('releases every tile canvas after its tile', async () => {
    const job = await prepare(smallMap(), 2);
    for (const tile of job.grid.tiles) {
      const recording = await encodeOne(job, tile);
      expect(recording.canvas.width).toBe(0);
      expect(recording.canvas.height).toBe(0);
    }
    job.release();
  });

  it('releases the tile canvas and rejects when the tile has no 2d context', async () => {
    const job = await prepare(smallMap(), 2);
    mode.tileContext = 'null';
    await expect(job.encodeTile(job.grid.tiles[0])).rejects.toThrow('this browser cannot draw the image');
    const tileCanvas = attempts[attempts.length - 1];
    expect(tileCanvas).not.toBe(rasterCanvas);
    expect(tileCanvas.width).toBe(0);
    expect(tileCanvas.height).toBe(0);
    job.release();
  });

  it('releases the tile canvas and rejects when toBlob gives no image', async () => {
    const job = await prepare(smallMap(), 2);
    mode.blob = 'null';
    await expect(job.encodeTile(job.grid.tiles[1])).rejects.toBeInstanceOf(Error);
    expect(blobCanvases).toHaveLength(1);
    expect(blobCanvases[0]).not.toBe(rasterCanvas);
    expect(blobCanvases[0].width).toBe(0);
    expect(blobCanvases[0].height).toBe(0);
    job.release();
  });

  it('releases the tile canvas and rejects when toBlob throws', async () => {
    const job = await prepare(smallMap(), 2);
    mode.blob = 'throw';
    await expect(job.encodeTile(job.grid.tiles[1])).rejects.toBeInstanceOf(Error);
    expect(blobCanvases).toHaveLength(1);
    expect(blobCanvases[0].width).toBe(0);
    expect(blobCanvases[0].height).toBe(0);
    job.release();
  });

  it('frees the raster on release, which is idempotent, and then refuses to encode a tile', async () => {
    const job = await prepare(smallMap(), 2);
    await encodeOne(job, job.grid.tiles[0]);
    const raster = rasterCanvas;
    expect(raster?.width).toBe(MAP_WIDTH);
    job.release();
    expect(raster?.width).toBe(0);
    expect(raster?.height).toBe(0);
    expect(() => job.release()).not.toThrow();
    expect(raster?.width).toBe(0);

    const canvasesBefore = canvasCount();
    await expect(job.encodeTile(job.grid.tiles[1])).rejects.toThrow('the export was already released');
    expect(canvasCount()).toBe(canvasesBefore);
  });

  it('rejects an invalid image format before any canvas is created', async () => {
    const options = { format: 'gif', scale: 2, tileSize: TILE_SIZE } as unknown as TiledExportOptions;
    await expect(encoder.prepareSnapshot(smallMap(), undefined, undefined, options)).rejects.toThrow('the image format must be PNG or JPEG');
    expect(canvasCount()).toBe(0);
    expect(attempts).toHaveLength(0);
  });

  it('rejects a grid refusal with the tileGrid reason before loading any icon or texture', async () => {
    const cases: Array<{ name: string; scale: number; tileSize: number }> = [
      { name: 'a scale that tiles do not offer', scale: 3, tileSize: TILE_SIZE },
      { name: 'a tile size of 0', scale: 2, tileSize: 0 },
      { name: 'more tiles than the cap', scale: 2, tileSize: 1 },
    ];
    for (const refusalCase of cases) {
      // A Parchment map with a texture and a custom icon, so that a load would happen if the grid were not checked first.
      const project = smallMap();
      setProjectTheme(project, 'parchment');
      setProjectTexture(project, 'land', { name: 'Grass', data: 'data:image/png;base64,AAAA' });
      (project as unknown as { assets?: MapAsset[] }).assets = [{ id: 'icon-1', name: 'Dragon', data: 'data:image/png;base64,BBBB' }];
      project.symbols.push({ kind: 'custom', asset: 'icon-1', x: 5, y: 3, scale: 1 } as unknown as PlacedSymbol);
      const iconLoad = vi.fn(() => Promise.reject(new Error('must not load')));
      const textureLoad = vi.fn(() => Promise.reject(new Error('must not load')));

      const grid = tileGrid(MAP_WIDTH, MAP_HEIGHT, refusalCase.scale as TiledExportScale, refusalCase.tileSize);
      if (grid.ok) throw new Error(`${refusalCase.name} must be refused by tileGrid`);
      const options = { format: 'png', scale: refusalCase.scale, tileSize: refusalCase.tileSize } as unknown as TiledExportOptions;
      await expect(
        encoder.prepareSnapshot(project, { load: iconLoad } as unknown as IconSource, { load: textureLoad } as unknown as TextureSource, options),
        refusalCase.name,
      ).rejects.toThrow(grid.reason);
      expect(iconLoad, `${refusalCase.name}: icon loads`).not.toHaveBeenCalled();
      expect(textureLoad, `${refusalCase.name}: texture loads`).not.toHaveBeenCalled();
      expect(canvasCount(), `${refusalCase.name}: canvases`).toBe(0);
    }
  });

  it('fills a JPEG tile with the white background over the whole tile before it draws anything', async () => {
    const job = await prepare(smallMap(), 2, 'jpeg');
    const tile = job.grid.tiles[job.grid.tiles.length - 1];
    const { log } = await encodeOne(job, tile);
    expect(log[0]).toEqual(['set:fillStyle', JPEG_BACKGROUND]);
    expect(log[1]).toEqual(['fillRect', 0, 0, tile.width, tile.height]);
    expect(plain(log[2])).toEqual(['translate', -tile.x + 0, -tile.y + 0]);
    expect(log[4]).toEqual(['set:imageSmoothingEnabled', false]);
    job.release();
  });
});
