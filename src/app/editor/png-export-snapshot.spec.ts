import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { PlacedLabel } from '../map/labels';
import { setProjectLayerOrder } from '../map/layer-order';
import { setProjectLayerHidden } from '../map/layers';
import { setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import type { SymbolIcon } from '../map/symbol-render';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import { setProjectTexture, type MapTexture, type TextureDrawable } from '../map/textures';
import { setProjectTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import { PngEncoder } from './png-export';
import type { TextureSource } from './texture-images';

/**
 * P1 DEBT D1: the project snapshot that PngEncoder.encode takes at the call (added in X1, untested).
 * Icons and textures load asynchronously, and the editor keeps changing the live project meanwhile.
 * Each test encodes a project whose loads are still pending, changes the live project, lets the loads
 * finish, and requires the recorded drawing (the raster bytes and every canvas call) to equal the
 * drawing of an untouched twin of the original. A sanity check in each test also requires that the
 * change is visible in the drawing when it is NOT hidden by the snapshot, so a test cannot pass
 * merely because its edit has no visible effect.
 */

type SnapOp = [string, ...unknown[]];

interface SnapDrawing {
  /** Every call and property write on the export canvas, with the putImageData pixels replaced by a marker. */
  readonly log: SnapOp[];
  /** A copy of the pixels at the putImageData call. */
  readonly pixels: Uint8ClampedArray | null;
  readonly canvases: number;
}

interface SnapRecording {
  readonly log: SnapOp[];
  pixels: Uint8ClampedArray | null;
}

interface PendingLoad<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

interface PendingRun {
  readonly drawing: SnapDrawing;
  /** The arguments of each icon load request, in order. */
  readonly iconLoads: unknown[][];
  /** The arguments of each texture load request, in order. */
  readonly textureLoads: unknown[][];
}

const WIDTH = 192;
const HEIGHT = 144;
const ICON_ID = 'icon-1';
const ORIGINAL_ICON_DATA = 'data:image/png;base64,BBBB';
const ORIGINAL_TEXTURE_DATA = 'data:image/png;base64,AAAA';
const CHANGED_DATA = 'data:image/png;base64,ZZZZ';

const DRAGON_ICON: SymbolIcon = { image: { name: 'dragon' } as unknown as CanvasImageSource, width: 32, height: 16 };
const GRASS_DRAWABLE: TextureDrawable = { image: { name: 'grass' } as unknown as CanvasImageSource, width: 16, height: 16 };

function pendingLoad<T>(): PendingLoad<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const makeLabel = (text: string, x: number): PlacedLabel =>
  ({
    text,
    x,
    y: 72,
    size: 14,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  }) as PlacedLabel;

/**
 * A Parchment island with a land texture, a built-in and a custom-icon symbol, a river, a label and
 * an icon asset. With `settingsDemo` it also has hidden labels, a non-default item order, the frame
 * and the compass, so that edits of the settings arrays change what is drawn.
 */
function makeProject(settingsDemo = false): MapProject {
  const project = createMapProject({ width: WIDTH, height: HEIGHT });
  for (let row = 6; row <= 24; row++) {
    for (let col = 8; col <= 30; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = col < 18 ? BiomeCode.Forest : BiomeCode.Sand;
    }
  }
  setProjectTheme(project, 'parchment');
  const texture: MapTexture = { name: 'Grass', data: ORIGINAL_TEXTURE_DATA };
  setProjectTexture(project, 'land', texture);
  const asset: MapAsset = { id: ICON_ID, name: 'Dragon', data: ORIGINAL_ICON_DATA };
  project.assets = [asset];
  project.symbols.push(
    { kind: 'castle', x: 80, y: 40, scale: 1 } as PlacedSymbol,
    { kind: CUSTOM_SYMBOL_KIND, asset: ICON_ID, x: 120, y: 90, scale: 1 } as unknown as PlacedSymbol,
  );
  project.paths.push({ kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 50 }] } as PlacedPath);
  project.labels.push(makeLabel('Northmere', 96));
  if (settingsDemo) {
    setProjectLayerHidden(project, 'labels', true);
    setProjectLayerOrder(project, ['symbols', 'labels', 'paths', 'regions'] as unknown as Parameters<typeof setProjectLayerOrder>[1]);
    setProjectBorderFrame(project, true);
    setProjectCompassRose(project, true);
  }
  return project;
}

/** The index of the first byte where two pixel arrays differ, -1 when equal, -2 when their lengths differ. */
function firstPixelDifference(a: Uint8ClampedArray | null, b: Uint8ClampedArray | null): number {
  if (!a || !b || a.length !== b.length) return a === b ? -1 : -2;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return i;
  }
  return -1;
}

function drawingsDiffer(a: SnapDrawing, b: SnapDrawing): boolean {
  return firstPixelDifference(a.pixels, b.pixels) !== -1 || JSON.stringify(a.log) !== JSON.stringify(b.log);
}

describe('PngEncoder project snapshot', () => {
  let encoder: PngEncoder;
  let recordings: SnapRecording[];

  function makeContext(recording: SnapRecording): Record<string, unknown> {
    let patterns = 0;
    return new Proxy({} as Record<string, unknown>, {
      get(_target, key): unknown {
        const name = String(key);
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => {
            recording.log.push([name, w, h]);
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        if (name === 'putImageData') {
          return (image: { data: Uint8ClampedArray }, ...rest: unknown[]): void => {
            recording.pixels = new Uint8ClampedArray(image.data);
            recording.log.push([name, 'pixels', ...rest]);
          };
        }
        if (name === 'createPattern') {
          return (image: unknown, repetition: unknown): unknown => {
            recording.log.push([name, image, repetition]);
            return { pattern: patterns++ };
          };
        }
        if (name === 'measureText') {
          return (text: unknown): unknown => {
            recording.log.push([name, text]);
            return { width: 10 };
          };
        }
        return (...args: unknown[]): void => {
          recording.log.push([name, ...args]);
        };
      },
      set(_target, key, value): boolean {
        recording.log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    recordings = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
      const recording: SnapRecording = { log: [], pixels: null };
      recordings.push(recording);
      return makeContext(recording);
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (...args: unknown[]) {
      (args[0] as (blob: Blob | null) => void)(new Blob(['bytes'], { type: 'image/png' }));
    } as unknown as HTMLCanvasElement['toBlob']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function capture(): SnapDrawing {
    expect(recordings).toHaveLength(1);
    return { log: recordings[0].log, pixels: recordings[0].pixels, canvases: recordings.length };
  }

  /** The drawing of a project whose icon and texture loads finish at once. */
  async function encodeNow(project: MapProject): Promise<SnapDrawing> {
    recordings = [];
    const icons = { load: vi.fn(() => Promise.resolve(DRAGON_ICON)) } as unknown as IconSource;
    const textures = { load: vi.fn(() => Promise.resolve(GRASS_DRAWABLE)) } as unknown as TextureSource;
    await encoder.encode(project, icons, textures);
    return capture();
  }

  /**
   * Starts an encode whose icon and texture loads stay pending, runs `change` on the live project in that
   * window, then lets the loads finish and returns the drawing.
   */
  async function encodeWhileLoading(live: MapProject, change: (project: MapProject) => void): Promise<PendingRun> {
    recordings = [];
    const icon = pendingLoad<SymbolIcon>();
    const texture = pendingLoad<TextureDrawable>();
    const iconLoads: unknown[][] = [];
    const textureLoads: unknown[][] = [];
    const icons = {
      load: (...args: unknown[]): Promise<SymbolIcon> => {
        iconLoads.push(args);
        return icon.promise;
      },
    } as unknown as IconSource;
    const textures = {
      load: (...args: unknown[]): Promise<TextureDrawable> => {
        textureLoads.push(args);
        return texture.promise;
      },
    } as unknown as TextureSource;
    const pending = encoder.encode(live, icons, textures);
    // The icon load has started and nothing has finished: the edits below really happen while loading.
    expect(iconLoads).toHaveLength(1);
    expect(recordings).toHaveLength(0);
    change(live);
    icon.resolve(DRAGON_ICON);
    texture.resolve(GRASS_DRAWABLE);
    await pending;
    return { drawing: capture(), iconLoads, textureLoads };
  }

  function expectSameDrawing(actual: SnapDrawing, expected: SnapDrawing): void {
    expect(expected.log.length).toBeGreaterThan(100);
    expect(expected.pixels).not.toBeNull();
    expect(actual.canvases).toBe(1);
    expect(firstPixelDifference(actual.pixels, expected.pixels)).toBe(-1);
    expect(actual.log).toEqual(expected.log);
  }

  it('draws the terrain, symbols, path points and labels as they were at the call, not as edited while loading', async () => {
    const baseline = await encodeNow(makeProject());
    const live = makeProject();
    const run = await encodeWhileLoading(live, (project) => {
      project.terrain.fill(TerrainCode.Land);
      project.biome.fill(BiomeCode.Sand);
      project.symbols[0].x += 40;
      project.symbols[0].scale = 2;
      project.symbols[1].x += 25;
      project.symbols[1].scale = 3;
      project.paths[0].points[0].x += 30;
      project.paths[0].width = 12;
      project.labels[0].text = 'Edited';
      project.labels[0].x += 20;
    });
    expectSameDrawing(run.drawing, baseline);
    // The edits are visible in a drawing of the edited project, so the check above is not vacuous.
    expect(drawingsDiffer(await encodeNow(live), baseline)).toBe(true);
  });

  it('draws the hidden layers, the layer order, the frame, the compass and the theme as they were at the call', async () => {
    const baseline = await encodeNow(makeProject(true));
    const live = makeProject(true);
    const run = await encodeWhileLoading(live, (project) => {
      const hidden = project.settings.hiddenLayers;
      const order = project.settings.layerOrder;
      if (!hidden || !order) throw new Error('the fixture must have hidden layers and a layer order');
      hidden.splice(0, hidden.length, 'symbols');
      order.reverse();
      delete project.settings.borderFrame;
      delete project.settings.compassRose;
      project.settings.theme = 'monochrome';
    });
    expectSameDrawing(run.drawing, baseline);
    expect(drawingsDiffer(await encodeNow(live), baseline)).toBe(true);
  });

  it('draws the project as it was at the call when the edits replace arrays, elements and settings', async () => {
    const baseline = await encodeNow(makeProject());
    const live = makeProject();
    const run = await encodeWhileLoading(live, (project) => {
      project.terrain = new Uint8Array(project.terrain.length).fill(TerrainCode.Land);
      project.biome = new Uint8Array(project.biome.length).fill(BiomeCode.Sand);
      project.symbols = [{ kind: 'mountain', x: 30, y: 30, scale: 2 } as PlacedSymbol];
      project.paths = [{ kind: 'road', width: 3, points: [{ x: 5, y: 5 }, { x: 90, y: 90 }] } as PlacedPath];
      project.labels = [makeLabel('Replaced', 40)];
      project.settings = { ...project.settings, name: 'Other', hiddenLayers: ['symbols', 'paths'], layerOrder: ['paths', 'symbols', 'labels'] };
    });
    expectSameDrawing(run.drawing, baseline);
    expect(drawingsDiffer(await encodeNow(live), baseline)).toBe(true);
  });

  it('does not draw items that are added to the live project while loading', async () => {
    const baseline = await encodeNow(makeProject());
    const live = makeProject();
    const run = await encodeWhileLoading(live, (project) => {
      project.symbols.push({ kind: 'mountain', x: 50, y: 100, scale: 1 } as PlacedSymbol);
      project.paths.push({ kind: 'road', width: 3, points: [{ x: 20, y: 120 }, { x: 150, y: 120 }] } as PlacedPath);
      project.labels.push(makeLabel('Added', 60));
    });
    expectSameDrawing(run.drawing, baseline);
    expect(drawingsDiffer(await encodeNow(live), baseline)).toBe(true);
  });

  it('loads the icon and the texture the project had at the call, whatever happens to them while loading', async () => {
    const live = makeProject();
    const run = await encodeWhileLoading(live, (project) => {
      const asset = project.assets?.[0];
      const land = project.textures?.land;
      if (!asset || !land) throw new Error('the fixture must have an icon and a land texture');
      asset.data = CHANGED_DATA;
      asset.name = 'Changed';
      land.data = CHANGED_DATA;
      project.assets = [];
      project.textures = undefined;
    });
    expect(run.iconLoads).toHaveLength(1);
    expect(run.iconLoads[0][0]).toEqual({ id: ICON_ID, name: 'Dragon', data: ORIGINAL_ICON_DATA });
    expect(run.textureLoads).toHaveLength(1);
    expect(run.textureLoads[0][0]).toEqual({ name: 'Grass', data: ORIGINAL_TEXTURE_DATA });
    expect(run.textureLoads[0][1]).toBe('parchment');
    expectSameDrawing(run.drawing, await encodeNow(makeProject()));
  });
});
