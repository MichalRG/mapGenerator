import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { createMapProject, type MapProject } from '../map/map-project';
import { RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR, drawPaths, seaRouteDash, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { PngEncoder } from './png-export';

type Call = [string, ...unknown[]];

const DRAW_METHODS = [
  'save',
  'restore',
  'translate',
  'scale',
  'beginPath',
  'moveTo',
  'lineTo',
  'quadraticCurveTo',
  'bezierCurveTo',
  'closePath',
  'fill',
  'stroke',
  'setLineDash',
  'clip',
] as const;
const STYLE_PROPS = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineJoin', 'lineCap'] as const;

interface FakeContext {
  /** Every call and style assignment, in order. Style assignments are logged as 'set:<prop>'. */
  log: Call[];
  context: Record<string, unknown>;
}

interface ContextOptions {
  /** Drawing methods to leave out entirely. */
  without?: readonly string[];
  /** Drawing methods that throw this value when called. */
  throws?: Record<string, unknown>;
}

function fakeContext(options: ContextOptions = {}): FakeContext {
  const log: Call[] = [];
  const alphas: number[] = [];
  const context: Record<string, unknown> = {
    globalAlpha: 1,
    createLinearGradient: (...axis: number[]) => {
      const stops: [number, string][] = [];
      const gradient = { axis, stops };
      Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
      log.push(['createLinearGradient', ...axis]);
      return gradient;
    },
    createImageData: (w: number, h: number): unknown => {
      log.push(['createImageData', w, h]);
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
    putImageData: (...args: unknown[]): void => {
      log.push(['putImageData', ...args]);
    },
  };
  for (const name of DRAW_METHODS) {
    if (options.without?.includes(name)) continue;
    context[name] = (...args: unknown[]): void => {
      log.push([name, ...args]);
      if (name === 'save') alphas.push(Number(context['globalAlpha']));
      if (name === 'restore') context['globalAlpha'] = alphas.pop() ?? context['globalAlpha'];
      if (options.throws && name in options.throws) throw options.throws[name];
    };
  }
  for (const prop of STYLE_PROPS) {
    Object.defineProperty(context, prop, {
      enumerable: true,
      get: () => undefined,
      set: (value: unknown) => {
        log.push([`set:${prop}`, value]);
      },
    });
  }
  return { log, context };
}

const names = (log: Call[]): string[] => log.map((c: Call): string => c[0]);
const count = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;

const ROAD: PlacedPath = { kind: 'road', width: 6, points: [{ x: 20, y: 30 }, { x: 120, y: 90 }, { x: 300, y: 40 }] };
const RIVER: PlacedPath = { kind: 'river', width: 10, points: [{ x: 5, y: 5 }, { x: 80, y: 120 }] };
const ROUTE: PlacedPath = { kind: 'sea-route', width: 3, points: [{ x: 10, y: 250 }, { x: 380, y: 260 }] };
const PATHS: PlacedPath[] = [RIVER, ROAD, ROUTE];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'mountain', x: 100, y: 120, scale: 1 },
  { kind: 'castle', x: 300, y: 200, scale: 2 },
];

describe('PngEncoder with paths', () => {
  let encoder: PngEncoder;
  let log: Call[];
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
  const DRAWING_FAILED = 'the paths could not be drawn';

  /** Installs the fake context on canvases and returns its log. */
  function install(options: ContextOptions = {}): void {
    const fake = fakeContext(options);
    log = fake.log;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => fake.context) as unknown as HTMLCanvasElement['getContext'],
    );
  }

  function projectWith(paths: PlacedPath[], symbols: PlacedSymbol[] = []): MapProject {
    const project = createMapProject({ width: 400, height: 300 });
    project.paths.push(...paths);
    project.symbols.push(...symbols);
    return project;
  }

  /** What drawPaths alone logs for these paths on a fresh fake context. */
  function expectedPathLog(paths: PlacedPath[]): Call[] {
    const expected = fakeContext();
    Reflect.apply(drawPaths, undefined, [expected.context as unknown as PathContext, paths, undefined, projectWith(paths)]);
    return expected.log;
  }

  function expectedSymbolLog(symbols: PlacedSymbol[]): Call[] {
    const expected = fakeContext();
    drawSymbols(expected.context as unknown as SymbolContext, symbols);
    return expected.log;
  }

  /** The calls between putImageData and toBlob. */
  function drawnCalls(): Call[] {
    const putIndex = log.findIndex((c: Call) => c[0] === 'putImageData');
    const blobIndex = log.findIndex((c: Call) => c[0] === 'toBlob');
    return log.slice(putIndex + 1, blobIndex);
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    install();
    toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      log.push(['toBlob']);
      callback(pngBlob);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function rejection(project: MapProject): Promise<Error> {
    try {
      await encoder.encode(project);
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      return e as Error;
    }
    throw new Error('expected the promise to reject');
  }

  it('draws the paths right after putImageData and before toBlob', async () => {
    await encoder.encode(projectWith(PATHS));
    const all = names(log).filter((n: string) => !n.startsWith('set:'));
    expect(all[0]).toBe('createImageData');
    expect(all[1]).toBe('putImageData');
    expect(all[2]).toBe('save');
    expect(all[all.length - 1]).toBe('toBlob');
    expect(all[all.length - 2]).toBe('restore');
    let depth = 0;
    for (const [name] of log) {
      if (name === 'save') depth++;
      if (name === 'restore') {
        depth--;
        expect(depth).toBeGreaterThanOrEqual(0);
      }
    }
    expect(count(log, 'save')).toBeGreaterThan(0);
    expect(count(log, 'restore')).toBe(count(log, 'save'));
    expect(depth).toBe(0);
  });

  it('draws exactly the shared drawPaths paint order', async () => {
    await encoder.encode(projectWith(PATHS));
    const drawn = drawnCalls();
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).toEqual(expectedPathLog(PATHS));
  });

  it('draws the paths at 1 px per map unit with no transform of its own', async () => {
    await encoder.encode(projectWith(PATHS));
    const drawn = drawnCalls();
    expect(count(drawn, 'translate')).toBe(0);
    expect(count(drawn, 'scale')).toBe(0);
  });

  it('scopes every path paint and confines the wet mouth clip to its bank stroke', async () => {
    await encoder.encode(projectWith(PATHS));
    let depth = 0, clippedAt = -1, clippedStrokes = 0;
    for (const call of drawnCalls()) {
      if (call[0] === 'save') {
        expect(depth).toBeGreaterThanOrEqual(0);
        depth++;
      } else if (call[0] === 'restore') {
        if (depth === clippedAt) clippedAt = -1;
        depth--;
        expect(depth).toBeGreaterThanOrEqual(0);
      } else {
        expect(depth, `${call[0]} outside a save/restore block`).toBeGreaterThanOrEqual(1);
        if (call[0] === 'clip') clippedAt = depth;
        if (call[0] === 'stroke' && clippedAt >= 0) clippedStrokes++;
        if (call[0] === 'fill') expect(clippedAt, 'water and subsequent paints are not terminal-clipped').toBe(-1);
      }
    }
    expect(depth).toBe(0);
    expect(clippedAt).toBe(-1);
    expect(clippedStrokes).toBe(1);
  });

  it('draws the river, road and sea route in their own flat colours, the sea route dashed', async () => {
    await encoder.encode(projectWith(PATHS));
    const styles = log.filter((c: Call) => c[0] === 'set:strokeStyle' || c[0] === 'set:fillStyle').map((c: Call) => c[1]);
    expect(styles).toContain(RIVER_COLOR);
    expect(styles).toContain(ROAD_COLOR);
    expect(styles.indexOf(RIVER_COLOR)).toBeLessThan(styles.indexOf(ROAD_COLOR));
    expect(styles[styles.length - 1]).toBe(SEA_ROUTE_COLOR);
    expect(log).toContainEqual(['setLineDash', seaRouteDash(3)]);
  });

  it('draws the paths before the first symbol call and the symbols exactly as before', async () => {
    await encoder.encode(projectWith(PATHS, SYMBOLS));
    const drawn = drawnCalls();
    const pathCalls = expectedPathLog(PATHS);
    const symbolCalls = expectedSymbolLog(SYMBOLS);
    expect(drawn).toEqual([...pathCalls, ...symbolCalls]);
    const firstTranslate = drawn.findIndex((c: Call) => c[0] === 'translate');
    const lastStroke = drawn.slice(0, pathCalls.length).reduce(
      (last: number, c: Call, i: number) => (c[0] === 'stroke' ? i : last),
      -1,
    );
    expect(lastStroke).toBeGreaterThanOrEqual(0);
    expect(firstTranslate).toBeGreaterThan(lastStroke);
  });

  it('draws only the symbols when there are no paths, as before', async () => {
    await encoder.encode(projectWith([], SYMBOLS));
    expect(drawnCalls()).toEqual(expectedSymbolLog(SYMBOLS));
    expect(count(log, 'setLineDash')).toBe(0);
  });

  it('touches no context member besides createImageData and putImageData for a project without paths', async () => {
    await encoder.encode(projectWith([]));
    expect(names(log)).toEqual(['createImageData', 'putImageData', 'toBlob']);
  });

  it('creates the image data at the project size and resolves with the blob for a project with paths', async () => {
    const blob = await encoder.encode(projectWith(PATHS));
    expect(blob).toBe(pngBlob);
    expect(log[0]).toEqual(['createImageData', 400, 300]);
    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(toBlob.mock.calls[0][1]).toBe('image/png');
  });

  it('does not change the paths when they are drawn', async () => {
    const paths: PlacedPath[] = JSON.parse(JSON.stringify(PATHS)) as PlacedPath[];
    const project = projectWith(paths);
    const slot = project.paths;
    await encoder.encode(project);
    expect(project.paths).toBe(slot);
    expect(project.paths).toEqual(PATHS);
    expect(project.paths.length).toBe(3);
  });

  it('rejects with the paths could not be drawn message when a drawing method throws an Error', async () => {
    install({ throws: { fill: new Error('canvas exploded'), stroke: new Error('canvas exploded') } });
    const error = await rejection(projectWith(PATHS, SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the paths could not be drawn message when a drawing method throws a non-Error', async () => {
    install({ throws: { beginPath: 'not an error object' } });
    const error = await rejection(projectWith(PATHS, SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the paths could not be drawn message when setLineDash is missing', async () => {
    install({ without: ['setLineDash'] });
    const error = await rejection(projectWith([ROAD], SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the paths could not be drawn message when a drawing method is missing', async () => {
    install({ without: ['bezierCurveTo'] });
    const error = await rejection(projectWith([ROAD], SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the paths could not be drawn message for a path of an unknown kind', async () => {
    const canal = { kind: 'canal', width: 4, points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] } as unknown as PlacedPath;
    const error = await rejection(projectWith([ROAD, canal], SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('draws no symbols when the paths fail to draw', async () => {
    install({ throws: { stroke: new Error('canvas exploded') } });
    await rejection(projectWith(PATHS, SYMBOLS));
    expect(count(log, 'translate')).toBe(0);
    expect(count(log, 'scale')).toBe(0);
    expect(count(log, 'toBlob')).toBe(0);
  });

  it('does not report a symbol failure when the paths fail to draw', async () => {
    install({ throws: { stroke: new Error('canvas exploded') } });
    const error = await rejection(projectWith(PATHS, SYMBOLS));
    expect(error.message).not.toBe('the symbols could not be drawn');
  });

  it('does not change the paths when they fail to draw', async () => {
    install({ throws: { stroke: new Error('canvas exploded') } });
    const project = projectWith(JSON.parse(JSON.stringify(PATHS)) as PlacedPath[]);
    await rejection(project);
    expect(project.paths).toEqual(PATHS);
  });

  it('can encode again after the paths failed to draw', async () => {
    install({ throws: { stroke: new Error('canvas exploded') } });
    await rejection(projectWith(PATHS));
    install();
    const blob = await encoder.encode(projectWith(PATHS, SYMBOLS));
    expect(blob).toBe(pngBlob);
    expect(drawnCalls()).toEqual([...expectedPathLog(PATHS), ...expectedSymbolLog(SYMBOLS)]);
  });
});
