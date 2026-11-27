import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { setProjectLayerOrder } from '../map/layer-order';
import type { PlacedLabel } from '../map/labels';
import { setProjectLayerHidden, terrainVisibility } from '../map/layers';
import { setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import { renderMapImage } from '../map/raster-renderer';
import type { SymbolIcon } from '../map/symbol-render';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import { setProjectTexture, type MapTexture, type TextureDrawable } from '../map/textures';
import { setProjectTheme, type MapTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import { PngEncoder } from './png-export';
import type { TextureSource } from './texture-images';

/**
 * The scaled and JPEG export of PngEncoder (P1 EXPORT X1, AC2, AC14 to AC17 and the failure paths of
 * AC18). Every canvas gets its own recording context, so the export canvas and the scratch canvas of
 * the terrain raster are told apart by creation order. A recording also models the effective
 * imageSmoothingEnabled value and the uniform scale of the transform (through save, restore, scale and
 * setTransform), so the spec checks what a draw call actually sees, not which calls were made. Failure
 * paths are forced through the doubles. Raster bytes are compared in a loop.
 */

type ScaleOp = [string, ...unknown[]];

interface ScaleState {
  smoothing: boolean;
  scale: number;
  globalAlpha: number;
}

interface ScaleRecording {
  canvas: HTMLCanvasElement;
  /** The canvas size at the first context call, because an encoder may release a scratch canvas afterwards. */
  size: { width: number; height: number } | null;
  log: ScaleOp[];
  /** The state at the moment each logged operation ran, before it took effect. */
  states: ScaleState[];
}

interface BlobCall {
  canvas: HTMLCanvasElement;
  argCount: number;
  type: unknown;
  quality: unknown;
}

interface HarnessOptions {
  /** Index of the getContext call (0 = export canvas, 1 = scratch canvas) that returns null. */
  nullContextAt?: number;
  scratchCreateImageDataThrows?: boolean;
  rasterDrawImageThrows?: boolean;
  /** The blob toBlob hands to its callback; null for a failed encode. Default: a blob of the requested type. */
  blob?: Blob | null;
  blobThrows?: boolean;
}

interface Capture {
  recordings: ScaleRecording[];
  blobCalls: BlobCall[];
  blob: Blob | null;
}

interface ScaleExportOptions {
  format: string;
  scale: number;
  quality?: number;
}

type EncodeFn = (project: MapProject, icons?: IconSource, textures?: TextureSource, options?: unknown) => Promise<Blob>;

const WIDTH = 192;
const HEIGHT = 144;

const LAND_TEXTURE: MapTexture = { name: 'Grass', data: 'data:image/png;base64,AAAA' };
const DRAGON: MapAsset = { id: 'icon-1', name: 'Dragon', data: 'data:image/png;base64,BBBB' };
const DRAGON_ICON: SymbolIcon = { image: { name: 'dragon' } as unknown as CanvasImageSource, width: 32, height: 16 };
const GRASS_DRAWABLE: TextureDrawable = { image: { name: 'grass' } as unknown as CanvasImageSource, width: 16, height: 16 };

const setOrder = setProjectLayerOrder as unknown as (project: MapProject, order: readonly string[]) => void;

/** An island with a lake on a sea map, so that the coastline, the shading and the ripples draw something. */
function island(theme: MapTheme, width = WIDTH, height = HEIGHT): MapProject {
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
function fancy(hideLabels: boolean): MapProject {
  const project = island('parchment');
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

function iconSource(): IconSource {
  return { load: vi.fn(() => Promise.resolve(DRAGON_ICON)) } as unknown as IconSource;
}

function textureSource(): TextureSource {
  return { load: vi.fn(() => Promise.resolve(GRASS_DRAWABLE)) } as unknown as TextureSource;
}

function makeRecording(canvas: HTMLCanvasElement, index: number, options: HarnessOptions): { recording: ScaleRecording; context: Record<string, unknown> } {
  const recording: ScaleRecording = { canvas, size: null, log: [], states: [] };
  let state: ScaleState = { smoothing: true, scale: 1, globalAlpha: 1 };
  const stack: ScaleState[] = [];
  let patterns = 0;
  const record = (name: string, args: unknown[]): void => {
    if (!recording.size) recording.size = { width: canvas.width, height: canvas.height };
    recording.log.push([name, ...args]);
    recording.states.push({ ...state });
  };
  const context = new Proxy({} as Record<string, unknown>, {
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
          if (options.scratchCreateImageDataThrows && index === 1) throw new Error('no memory for the image');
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
        if (name === 'save') stack.push({ ...state });
        else if (name === 'restore') {
          const previous = stack.pop();
          if (previous) state = previous;
        } else if (name === 'scale') state.scale *= Number(args[0]);
        else if (name === 'setTransform') state.scale = Number(args[0]);
        else if (name === 'resetTransform') state.scale = 1;
        else if (name === 'drawImage' && options.rasterDrawImageThrows && args[0] instanceof HTMLCanvasElement) {
          throw new Error('the canvas is too large');
        }
      };
    },
    set(_target, key, value): boolean {
      record(`set:${String(key)}`, [value]);
      if (key === 'imageSmoothingEnabled') state.smoothing = Boolean(value);
      if (key === 'globalAlpha') state.globalAlpha = Number(value);
      return true;
    },
  });
  return { recording, context };
}

/** A logged operation with the pixel array of putImageData replaced by a marker, so logs compare cheaply. */
function withoutPixels(op: ScaleOp): ScaleOp {
  return op[0] === 'putImageData' ? ['putImageData', 'pixels', ...op.slice(2)] : op;
}

/** The effective rectangle in device pixels of a drawImage call, for its three argument forms. */
function drawnRect(op: ScaleOp, state: ScaleState, source: { width: number; height: number }): [number, number, number, number] {
  const args = op.slice(1) as number[];
  const k = state.scale;
  if (args.length === 9) return [args[5] * k, args[6] * k, args[7] * k, args[8] * k];
  if (args.length === 5) return [args[1] * k, args[2] * k, args[3] * k, args[4] * k];
  return [args[1] * k, args[2] * k, source.width * k, source.height * k];
}

describe('PngEncoder scaled and JPEG export', () => {
  let encoder: PngEncoder;
  let recordings: ScaleRecording[];
  let blobCalls: BlobCall[];
  let contextCalls: number;
  let harness: HarnessOptions;

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    recordings = [];
    blobCalls = [];
    contextCalls = 0;
    harness = {};
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const index = contextCalls++;
      if (harness.nullContextAt === index) return null;
      const made = makeRecording(this, index, harness);
      recordings.push(made.recording);
      return made.context;
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      blobCalls.push({ canvas: this, argCount: args.length, type: args[1], quality: args[2] });
      if (harness.blobThrows) throw new Error('toBlob failed');
      const callback = args[0] as (blob: Blob | null) => void;
      const given = harness.blob;
      callback(given === undefined ? new Blob(['bytes'], { type: typeof args[1] === 'string' ? args[1] : 'image/png' }) : given);
    } as unknown as HTMLCanvasElement['toBlob']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function reset(options: HarnessOptions = {}): void {
    recordings = [];
    blobCalls = [];
    contextCalls = 0;
    harness = options;
  }

  /** Encodes with the given options (the fourth argument), after a reset of the recordings. */
  async function exportWith(project: MapProject, options: ScaleExportOptions, extra: HarnessOptions = {}, icons?: IconSource, textures?: TextureSource): Promise<Capture> {
    reset(extra);
    const blob = await (encoder.encode as unknown as EncodeFn).call(encoder, project, icons, textures, options);
    return { recordings, blobCalls, blob };
  }

  /** Encodes exactly as Export PNG does: no options argument at all. */
  async function exportPlain(project: MapProject): Promise<Capture> {
    reset();
    const blob = await (encoder.encode as unknown as (p: MapProject) => Promise<Blob>).call(encoder, project);
    return { recordings, blobCalls, blob };
  }

  async function failure(project: MapProject, options: ScaleExportOptions, extra: HarnessOptions = {}): Promise<Error> {
    try {
      await exportWith(project, options, extra);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      return error as Error;
    }
    throw new Error('expected the export to fail');
  }

  /** Index in the export log of the raster step's end: the putImageData at 1x, the drawImage of the scratch canvas above. */
  function rasterEnd(capture: Capture, scale: number): number {
    const log = capture.recordings[0].log;
    if (scale === 1) return log.findIndex((op: ScaleOp) => op[0] === 'putImageData');
    const scratch = capture.recordings[1].canvas;
    return log.findIndex((op: ScaleOp) => op[0] === 'drawImage' && op[1] === scratch);
  }

  /** The calls the encoder makes after the raster step, without the transform and smoothing calls it adds at that point. */
  function tailAfterRaster(capture: Capture, scale: number): { start: number; ops: ScaleOp[] } {
    const log = capture.recordings[0].log;
    let start = rasterEnd(capture, scale) + 1;
    if (scale > 1) {
      const added = (op: ScaleOp): boolean =>
        op[0] === 'restore' || op[0] === 'set:imageSmoothingEnabled' || (op[0] === 'scale' && op[1] === scale && op[2] === scale);
      while (start < log.length && added(log[start])) start++;
    }
    return { start, ops: log.slice(start) };
  }

  describe('the default call', () => {
    it('makes the same calls with no options and with {format: png, scale: 1}, and asks toBlob for a PNG without a quality', async () => {
      const project = island('coloured');
      project.symbols.push({ kind: 'castle', x: 80, y: 40, scale: 1 } as PlacedSymbol);
      setProjectBorderFrame(project, true);
      setProjectCompassRose(project, true);
      const plain = await exportPlain(project);
      const plainOps = plain.recordings[0].log.map(withoutPixels);
      const plainBlob = plain.blobCalls.map((c: BlobCall) => ({ argCount: c.argCount, type: c.type }));

      expect(plain.recordings.length).toBe(1);
      expect(plainOps[0]).toEqual(['createImageData', WIDTH, HEIGHT]);
      expect(plainOps[1][0]).toBe('putImageData');
      expect(plain.recordings[0].size).toEqual({ width: WIDTH, height: HEIGHT });
      expect(plainBlob).toEqual([{ argCount: 2, type: 'image/png' }]);

      const explicit = await exportWith(project, { format: 'png', scale: 1 });
      expect(explicit.recordings.length).toBe(1);
      expect(explicit.recordings[0].log.map(withoutPixels)).toEqual(plainOps);
      expect(explicit.blobCalls.map((c: BlobCall) => ({ argCount: c.argCount, type: c.type }))).toEqual(plainBlob);

      // Anchor: other options change what the encoder does, so the options argument really is read.
      const jpeg = await exportWith(project, { format: 'jpeg', scale: 1, quality: 0.8 });
      expect(jpeg.blobCalls[0].type).toBe('image/jpeg');
      const doubled = await exportWith(project, { format: 'png', scale: 2 });
      expect(doubled.recordings.length).toBe(2);
    });
  });

  describe('scaled drawing', () => {
    it('makes an export canvas of the scaled size and a scratch canvas of the map size', async () => {
      for (const scale of [2, 4]) {
        const capture = await exportWith(island('coloured'), { format: 'png', scale });
        expect(capture.recordings.length, `${scale}x contexts`).toBe(2);
        expect(capture.recordings[0].size, `${scale}x export canvas`).toEqual({ width: WIDTH * scale, height: HEIGHT * scale });
        expect(capture.recordings[1].size, `${scale}x scratch canvas`).toEqual({ width: WIDTH, height: HEIGHT });
        expect(capture.blobCalls.length).toBe(1);
        expect(capture.blobCalls[0].canvas).toBe(capture.recordings[0].canvas);
        expect(capture.blobCalls[0].type).toBe('image/png');
      }
    });

    it('draws the raster magnified over the whole export canvas with smoothing off', async () => {
      for (const scale of [2, 4]) {
        const capture = await exportWith(island('coloured'), { format: 'png', scale });
        const exportLog = capture.recordings[0];
        const at = rasterEnd(capture, scale);
        expect(at, `${scale}x raster draw`).toBeGreaterThanOrEqual(0);
        expect(exportLog.states[at].smoothing, `${scale}x smoothing during the raster draw`).toBe(false);
        expect(drawnRect(exportLog.log[at], exportLog.states[at], { width: WIDTH, height: HEIGHT }), `${scale}x rectangle`).toEqual([
          0,
          0,
          WIDTH * scale,
          HEIGHT * scale,
        ]);
        if (exportLog.log[at].length === 10) {
          expect(exportLog.log[at].slice(2, 6), `${scale}x source rectangle`).toEqual([0, 0, WIDTH, HEIGHT]);
        }
      }
    });

    it('turns smoothing back on and draws every later step under a uniform scale of the chosen factor', async () => {
      for (const scale of [2, 4]) {
        const capture = await exportWith(fancy(false), { format: 'png', scale }, {}, iconSource(), textureSource());
        const { start, ops } = tailAfterRaster(capture, scale);
        expect(ops.length, `${scale}x later calls`).toBeGreaterThan(20);
        const states = capture.recordings[0].states;
        expect(states[start].scale, `${scale}x scale at the first later call`).toBe(scale);
        for (let i = start; i < states.length; i++) {
          if (states[i].smoothing !== true) throw new Error(`${scale}x: smoothing is off at call ${i} (${capture.recordings[0].log[i][0]})`);
        }
      }
    });

    it('writes the same terrain pixels to the scratch canvas as renderMapImage does, with hidden layers applied', async () => {
      const project = island('parchment');
      setProjectLayerHidden(project, 'water', true);
      const capture = await exportWith(project, { format: 'png', scale: 2 });
      const scratch = capture.recordings[1];
      const put = scratch.log.find((op: ScaleOp) => op[0] === 'putImageData');
      expect(put).toBeDefined();
      const image = put![1] as { data: Uint8ClampedArray; width: number; height: number };
      const expected = { data: new Uint8ClampedArray(WIDTH * HEIGHT * 4), width: WIDTH, height: HEIGHT };
      renderMapImage(project, expected, 'parchment', terrainVisibility(['water']));
      expect(image.width).toBe(WIDTH);
      expect(image.height).toBe(HEIGHT);
      let different = 0;
      for (let i = 0; i < expected.data.length; i++) if (image.data[i] !== expected.data[i]) different++;
      expect(different).toBe(0);
      // Anchor: the hidden Water area really changes the pixels compared with a fully visible map.
      const visible = { data: new Uint8ClampedArray(WIDTH * HEIGHT * 4), width: WIDTH, height: HEIGHT };
      renderMapImage(project, visible, 'parchment');
      let changed = 0;
      for (let i = 0; i < visible.data.length; i++) if (visible.data[i] !== expected.data[i]) changed++;
      expect(changed).toBeGreaterThan(0);
    });
  });

  describe('the same picture at every scale', () => {
    it('draws after the raster step exactly what it draws at 1x, for 2x and 4x, with Labels hidden or shown', async () => {
      for (const hideLabels of [true, false]) {
        const project = fancy(hideLabels);
        const base = await exportWith(project, { format: 'png', scale: 1 }, {}, iconSource(), textureSource());
        const baseTail = tailAfterRaster(base, 1).ops;
        const baseNames = baseTail.map((op: ScaleOp) => op[0]);
        expect(baseNames, 'the custom icon is drawn').toContain('drawImage');
        expect(baseNames, 'the land texture pattern is made').toContain('createPattern');
        expect(baseNames.includes('rotate'), `a curved label rotates when Labels is ${hideLabels ? 'hidden' : 'shown'}`).toBe(!hideLabels);
        for (const scale of [2, 4]) {
          const scaled = await exportWith(project, { format: 'png', scale }, {}, iconSource(), textureSource());
          const tail = tailAfterRaster(scaled, scale).ops;
          expect(tail.length, `${scale}x tail length (labels ${hideLabels ? 'hidden' : 'shown'})`).toBe(baseTail.length);
          for (let i = 0; i < baseTail.length; i++) {
            if (JSON.stringify(tail[i]) !== JSON.stringify(baseTail[i])) {
              throw new Error(`${scale}x call ${i} differs: ${JSON.stringify(tail[i])} vs ${JSON.stringify(baseTail[i])}`);
            }
          }
        }
      }
    });
  });

  describe('the size cap', () => {
    it('rejects a scale over the pixel cap before it creates a canvas or makes a context call', async () => {
      const createElement = vi.spyOn(document, 'createElement');
      reset();
      const project = createMapProject({ width: 4096, height: 4096 });
      let error: unknown = null;
      try {
        await (encoder.encode as unknown as EncodeFn).call(encoder, project, undefined, undefined, { format: 'png', scale: 4 });
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message).toMatch(/\b4x\b/);
      expect(message).toContain('16384 × 16384 px');
      expect(message).toContain('100000000');
      expect(createElement.mock.calls.filter((c: unknown[]) => c[0] === 'canvas').length).toBe(0);
      expect(contextCalls).toBe(0);
      expect(blobCalls.length).toBe(0);
    });

    it('rejects a scale that is not 1, 2 or 4 without creating a canvas', async () => {
      const createElement = vi.spyOn(document, 'createElement');
      for (const scale of [3, 8, 0]) {
        reset();
        const error = await failure(island('coloured'), { format: 'png', scale });
        expect(error.message.trim(), `scale ${scale}`).not.toBe('');
        expect(createElement.mock.calls.filter((c: unknown[]) => c[0] === 'canvas').length, `scale ${scale}`).toBe(0);
        expect(contextCalls, `scale ${scale}`).toBe(0);
      }
    });
  });

  describe('JPEG', () => {
    it('asks toBlob of the export canvas for image/jpeg with the chosen quality, at 1x and 2x', async () => {
      for (const scale of [1, 2]) {
        const capture = await exportWith(island('coloured'), { format: 'jpeg', scale, quality: 0.8 });
        expect(capture.blobCalls.length, `${scale}x calls`).toBe(1);
        expect(capture.blobCalls[0].canvas, `${scale}x canvas`).toBe(capture.recordings[0].canvas);
        expect(capture.blobCalls[0].type, `${scale}x type`).toBe('image/jpeg');
        expect(capture.blobCalls[0].quality as number, `${scale}x quality`).toBeCloseTo(0.8, 8);
        expect(capture.blob?.type).toBe('image/jpeg');
      }
    });

    it('fills the whole export canvas with opaque #ffffff before the raster is drawn, only for JPEG', async () => {
      for (const scale of [1, 2]) {
        const jpeg = await exportWith(island('coloured'), { format: 'jpeg', scale, quality: 0.9 });
        const log = jpeg.recordings[0].log;
        const states = jpeg.recordings[0].states;
        const end = rasterEnd(jpeg, scale);
        const fill = log.findIndex((op: ScaleOp) => op[0] === 'fillRect');
        expect(fill, `${scale}x fill`).toBeGreaterThanOrEqual(0);
        expect(fill, `${scale}x fill before the raster`).toBeLessThan(end);
        const before = log.slice(0, fill).filter((op: ScaleOp) => op[0] === 'set:fillStyle');
        expect(String(before[before.length - 1]?.[1]).toLowerCase(), `${scale}x colour`).toBe('#ffffff');
        const k = states[fill].scale;
        const args = log[fill].slice(1) as number[];
        expect([args[0] * k, args[1] * k, args[2] * k, args[3] * k], `${scale}x rectangle`).toEqual([0, 0, WIDTH * scale, HEIGHT * scale]);

        const png = await exportWith(island('coloured'), { format: 'png', scale });
        const pngEnd = rasterEnd(png, scale);
        expect(png.recordings[0].log.slice(0, pngEnd).filter((op: ScaleOp) => op[0] === 'fillRect').length, `${scale}x png fill`).toBe(0);
      }
    });

    it('draws the JPEG picture after the raster step exactly like the PNG picture', async () => {
      const project = fancy(false);
      const jpeg = await exportWith(project, { format: 'jpeg', scale: 2, quality: 0.9 }, {}, iconSource(), textureSource());
      const png = await exportWith(project, { format: 'png', scale: 2 }, {}, iconSource(), textureSource());
      const a = tailAfterRaster(jpeg, 2).ops;
      const b = tailAfterRaster(png, 2).ops;
      expect(a.length).toBe(b.length);
      for (let i = 0; i < a.length; i++) {
        if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) throw new Error(`call ${i} differs: ${JSON.stringify(a[i])} vs ${JSON.stringify(b[i])}`);
      }
    });

    it('reports a blob of another type as a browser that cannot encode JPEG', async () => {
      const error = await failure(island('coloured'), { format: 'jpeg', scale: 1, quality: 0.9 }, { blob: new Blob(['x'], { type: 'image/png' }) });
      expect(error.message).toBe('this browser cannot encode JPEG images');
    });

    it('reports a null blob and a throwing toBlob as an image too large to encode', async () => {
      const nullBlob = await failure(island('coloured'), { format: 'jpeg', scale: 2, quality: 0.9 }, { blob: null });
      expect(nullBlob.message).toBe('the map is too large to encode');
      const throwing = await failure(island('coloured'), { format: 'jpeg', scale: 2, quality: 0.9 }, { blobThrows: true });
      expect(throwing.message).toBe('the map is too large to encode');
      const pngNull = await failure(island('coloured'), { format: 'png', scale: 2 }, { blob: null });
      expect(pngNull.message).toBe('the map is too large to encode');
    });
  });

  describe('failures while scaling', () => {
    it('reports a missing context of the export canvas or of the scratch canvas as an image the browser cannot draw', async () => {
      const exportCanvas = await failure(island('coloured'), { format: 'png', scale: 2 }, { nullContextAt: 0 });
      expect(exportCanvas.message).toBe('this browser cannot draw the image');
      const scratchCanvas = await failure(island('coloured'), { format: 'png', scale: 2 }, { nullContextAt: 1 });
      expect(scratchCanvas.message).toBe('this browser cannot draw the image');
      expect(blobCalls.length).toBe(0);
    });

    it('reports a scratch image that cannot be created, or a raster that cannot be drawn, as a map too large to draw', async () => {
      const createImage = await failure(island('coloured'), { format: 'png', scale: 2 }, { scratchCreateImageDataThrows: true });
      expect(createImage.message).toBe('the map is too large to draw');
      expect(blobCalls.length).toBe(0);
      const drawImage = await failure(island('coloured'), { format: 'jpeg', scale: 4, quality: 0.9 }, { rasterDrawImageThrows: true });
      expect(drawImage.message).toBe('the map is too large to draw');
      expect(blobCalls.length).toBe(0);
    });
  });
});
