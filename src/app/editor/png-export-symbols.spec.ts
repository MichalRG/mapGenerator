import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { createMapProject, type MapProject } from '../map/map-project';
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
  const context: Record<string, unknown> = {
    createImageData: (w: number, h: number) => {
      log.push(['createImageData', w, h]);
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
    putImageData: (...args: unknown[]) => {
      log.push(['putImageData', ...args]);
    },
  };
  for (const name of DRAW_METHODS) {
    if (options.without?.includes(name)) continue;
    context[name] = (...args: unknown[]) => {
      log.push([name, ...args]);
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

describe('PngEncoder with symbols', () => {
  let encoder: PngEncoder;
  let log: Call[];
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
  const DRAWING_FAILED = 'the symbols could not be drawn';

  /** Installs the fake context on canvases and returns its log. */
  function install(options: ContextOptions = {}): void {
    const fake = fakeContext(options);
    log = fake.log;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => fake.context) as unknown as HTMLCanvasElement['getContext'],
    );
  }

  function projectWith(symbols: PlacedSymbol[]): MapProject {
    const project = createMapProject({ width: 400, height: 300 });
    project.symbols.push(...symbols);
    return project;
  }

  const SYMBOLS: PlacedSymbol[] = [
    { kind: 'mountain', x: 100, y: 120, scale: 1 },
    { kind: 'castle', x: 300, y: 200, scale: 2 },
    { kind: 'ship', x: 40, y: 60, scale: 0.5 },
  ];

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

  it('draws the symbols after putImageData and before toBlob', async () => {
    await encoder.encode(projectWith(SYMBOLS));
    const names = log.filter((c) => !c[0].startsWith('set:')).map((c) => c[0]);
    expect(names[0]).toBe('createImageData');
    expect(names[1]).toBe('putImageData');
    expect(names[2]).toBe('save');
    expect(names[names.length - 1]).toBe('toBlob');
    expect(names[names.length - 2]).toBe('restore');
    expect(names.filter((n) => n === 'save').length).toBe(3);
    expect(names.filter((n) => n === 'restore').length).toBe(3);
  });

  it('draws exactly what drawSymbols draws, in placement order, with no extra transform', async () => {
    await encoder.encode(projectWith(SYMBOLS));
    const putIndex = log.findIndex((c) => c[0] === 'putImageData');
    const blobIndex = log.findIndex((c) => c[0] === 'toBlob');
    const drawn = log.slice(putIndex + 1, blobIndex);

    const expected = fakeContext();
    drawSymbols(expected.context as unknown as SymbolContext, SYMBOLS);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).toEqual(expected.log);
    expect(drawn.filter((c) => c[0] === 'translate')).toEqual([
      ['translate', 68, 88],
      ['translate', 236, 136],
      ['translate', 24, 44],
    ]);
  });

  it('draws each symbol inside its own save and restore block and nothing outside them', async () => {
    await encoder.encode(projectWith(SYMBOLS));
    const putIndex = log.findIndex((c) => c[0] === 'putImageData');
    const blobIndex = log.findIndex((c) => c[0] === 'toBlob');
    let depth = 0;
    for (const call of log.slice(putIndex + 1, blobIndex)) {
      if (call[0] === 'save') {
        expect(depth).toBe(0);
        depth++;
      } else if (call[0] === 'restore') {
        depth--;
      } else {
        expect(depth, `${call[0]} outside a save/restore block`).toBe(1);
      }
    }
    expect(depth).toBe(0);
  });

  it('creates the image data at the project size and resolves with the blob', async () => {
    const blob = await encoder.encode(projectWith(SYMBOLS));
    expect(blob).toBe(pngBlob);
    expect(log[0]).toEqual(['createImageData', 400, 300]);
    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(toBlob.mock.calls[0][1]).toBe('image/png');
  });

  it('draws nothing but createImageData and putImageData for a project without symbols', async () => {
    await encoder.encode(projectWith([]));
    expect(log.map((c) => c[0])).toEqual(['createImageData', 'putImageData', 'toBlob']);
  });

  it('does not change the symbols', async () => {
    const project = projectWith(SYMBOLS.map((s) => ({ ...s })));
    const slot = project.symbols;
    await encoder.encode(project);
    expect(project.symbols).toBe(slot);
    expect(project.symbols).toEqual(SYMBOLS);
  });

  it('rejects with the symbols could not be drawn message when a drawing method is missing', async () => {
    install({ without: ['moveTo'] });
    const error = await rejection(projectWith(SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the symbols could not be drawn message when save is missing', async () => {
    install({ without: ['save'] });
    const error = await rejection(projectWith(SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the symbols could not be drawn message when a drawing method throws an Error', async () => {
    install({ throws: { moveTo: new Error('canvas exploded') } });
    const error = await rejection(projectWith(SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the symbols could not be drawn message when a drawing method throws a non-Error', async () => {
    install({ throws: { beginPath: 'not an error object' } });
    const error = await rejection(projectWith(SYMBOLS));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the symbols could not be drawn message for a symbol of an unknown kind', async () => {
    const project = projectWith([
      SYMBOLS[0],
      { kind: 'dragon', x: 10, y: 10, scale: 1 } as unknown as PlacedSymbol,
    ]);
    const error = await rejection(project);
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('can encode again after the symbols failed to draw', async () => {
    install({ without: ['moveTo'] });
    await rejection(projectWith(SYMBOLS));
    install();
    const blob = await encoder.encode(projectWith(SYMBOLS));
    expect(blob).toBe(pngBlob);
  });
});
