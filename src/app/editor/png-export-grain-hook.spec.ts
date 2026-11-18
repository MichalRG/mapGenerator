import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { setProjectBorderFrame } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import { setProjectTheme, projectTheme, type MapTheme } from '../map/themes';
import { PngEncoder, buildMapLayers, drawMapLayers, type MapDrawing } from './png-export';

/**
 * The optional grain hook of the shared drawing (P1 EXPORT X3, AC17, AC19, AC26). drawMapLayers keeps
 * drawing the paper grain speckle by speckle as before; when the drawing carries a grain fill, that fill
 * is called instead, both for the coastline paper and for the frame margin paper, and a failure inside it
 * keeps the PNG error texts. A Proxy records every call and property write; a grain speckle is the only
 * 1 x 1 fillRect of the shared drawing. The hook is added to the drawing through a cast, because the
 * declared MapDrawing type does not have it yet.
 */

type LoggedOp = [string, ...unknown[]];

function recording(): { log: LoggedOp[]; context: CanvasRenderingContext2D } {
  const log: LoggedOp[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, context: context as unknown as CanvasRenderingContext2D };
}

/** An island with a lake on a 192 x 144 sea map, in the given theme, with or without the frame. */
function build(theme: MapTheme, frame: boolean): MapProject {
  const project = createMapProject({ width: 192, height: 144 });
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 14; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = BiomeCode.Sand;
    }
  }
  project.terrain[6 * project.columns + 6] = TerrainCode.Water;
  project.biome[6 * project.columns + 6] = BiomeCode.None;
  setProjectTheme(project, theme);
  setProjectBorderFrame(project, frame);
  return project;
}

function drawingOf(project: MapProject): MapDrawing {
  const theme = projectTheme(project);
  const { geometry, look } = buildMapLayers(project, theme);
  return { project, theme, visibility: null, lookup: null, loaded: null, geometry, look };
}

function withHook(drawing: MapDrawing, hook: (() => void) | null | undefined): MapDrawing {
  return { ...drawing, drawGrain: hook } as unknown as MapDrawing;
}

const isSpeckle = (op: LoggedOp): boolean => op[0] === 'fillRect' && op[3] === 1 && op[4] === 1;

function drawOnce(drawing: MapDrawing): LoggedOp[] {
  const rec = recording();
  drawMapLayers(rec.context, drawing);
  return rec.log;
}

function messageOf(run: () => void): string {
  try {
    run();
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return '';
}

describe('drawMapLayers with a grain hook', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws the paper grain speckle by speckle when there is no hook (the baseline)', () => {
    const log = drawOnce(drawingOf(build('parchment', false)));
    expect(log.filter(isSpeckle).length).toBeGreaterThan(100);
  });

  it('calls the hook for the coastline paper instead of drawing the speckles', () => {
    const hook = vi.fn();
    const log = drawOnce(withHook(drawingOf(build('parchment', false)), hook));
    expect(hook.mock.calls.length).toBeGreaterThan(0);
    expect(log.filter(isSpeckle).length).toBe(0);
  });

  it('calls the same hook for the margin paper when the frame is on, and draws no speckle there either', () => {
    const without = vi.fn();
    drawOnce(withHook(drawingOf(build('parchment', false)), without));
    const withFrame = vi.fn();
    const log = drawOnce(withHook(drawingOf(build('parchment', true)), withFrame));
    expect(without.mock.calls.length).toBeGreaterThan(0);
    expect(withFrame.mock.calls.length).toBeGreaterThan(without.mock.calls.length);
    expect(log.filter(isSpeckle).length).toBe(0);
  });

  it('works for Monochrome too', () => {
    const hook = vi.fn();
    const log = drawOnce(withHook(drawingOf(build('monochrome', true)), hook));
    expect(hook.mock.calls.length).toBeGreaterThan(0);
    expect(log.filter(isSpeckle).length).toBe(0);
  });

  it('reports a failing hook in the coastline paper as the paper texture', () => {
    const hook = vi.fn(() => {
      throw new Error('forced grain failure');
    });
    const message = messageOf(() => drawMapLayers(recording().context, withHook(drawingOf(build('parchment', false)), hook)));
    expect(hook).toHaveBeenCalled();
    expect(message).toBe('the paper texture could not be drawn');
  });

  it('reports a failing hook in the margin paper as the border frame', () => {
    // The coastline of this map calls the hook n times; the call after those belongs to the margin.
    const counter = vi.fn();
    drawOnce(withHook(drawingOf(build('parchment', false)), counter));
    const coastlineCalls = counter.mock.calls.length;
    expect(coastlineCalls).toBeGreaterThan(0);

    let calls = 0;
    const hook = vi.fn(() => {
      calls++;
      if (calls > coastlineCalls) throw new Error('forced margin grain failure');
    });
    const message = messageOf(() => drawMapLayers(recording().context, withHook(drawingOf(build('parchment', true)), hook)));
    expect(calls).toBeGreaterThan(coastlineCalls);
    expect(message).toBe('the border frame could not be drawn');
  });

  it('makes exactly the same calls without a hook, with a null hook and with an undefined hook', () => {
    const drawing = drawingOf(build('parchment', true));
    const base = drawOnce(drawing);
    expect(base.length).toBeGreaterThan(0);
    expect(drawOnce(withHook(drawing, null))).toEqual(base);
    expect(drawOnce(withHook(drawing, undefined))).toEqual(base);
  });

  it('draws a Coloured map without any grain call, hook or not', () => {
    const hook = vi.fn();
    const drawing = drawingOf(build('coloured', true));
    const plain = drawOnce(drawing);
    const hooked = drawOnce(withHook(drawing, hook));
    expect(hook).not.toHaveBeenCalled();
    expect(hooked).toEqual(plain);
  });
});

describe('PngEncoder and the svg format', () => {
  it('still rejects a format that is not png or jpeg', async () => {
    const encoder = TestBed.inject(PngEncoder);
    const project = build('coloured', false);
    const options = { format: 'svg', scale: 1 } as unknown as { format: 'png'; scale: 1 };
    await expect(encoder.encode(project, undefined, undefined, options)).rejects.toThrow('the image format must be PNG or JPEG');
  });
});
