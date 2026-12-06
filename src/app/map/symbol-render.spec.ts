import { INK, type SymbolArt } from './symbol-art';
import {
  SYMBOL_VIEWBOX,
  drawSymbol,
  drawSymbols,
  symbolThumbnail,
  type SymbolContext,
} from './symbol-render';
import { SYMBOL_CATALOG, symbolEntry, type PlacedSymbol } from './symbols';
import { skinnedArt } from './person-skin';

type Call = [string, ...unknown[]];

const METHODS = [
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
const PROPS = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineJoin', 'lineCap', 'globalAlpha'] as const;

const METHOD_FOR: Record<string, string> = {
  M: 'moveTo',
  L: 'lineTo',
  Q: 'quadraticCurveTo',
  C: 'bezierCurveTo',
  Z: 'closePath',
};
const ARITY: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };

interface StrokeState {
  strokeStyle: unknown;
  lineWidth: unknown;
  lineJoin: unknown;
  lineCap: unknown;
}

interface Recorder {
  ctx: SymbolContext;
  log: Call[];
  fills: unknown[];
  strokes: StrokeState[];
}

/** A recording fake context; style properties are real accessors so their values can be captured per call. */
function recorder(throwOn?: string): Recorder {
  const log: Call[] = [];
  const fills: unknown[] = [];
  const strokes: StrokeState[] = [];
  let state: Record<string, unknown> = { globalAlpha: 1 };
  const stack: Record<string, unknown>[] = [];
  const target: Record<string, unknown> = {};
  for (const name of METHODS) {
    target[name] = (...args: unknown[]) => {
      log.push([name, ...args]);
      if (name === 'save') stack.push({ ...state });
      if (name === 'restore') {
        const previous = stack.pop();
        if (!previous) throw new Error('Unbalanced symbol restore');
        state = previous;
      }
      if (name === 'fill') fills.push(state['fillStyle']);
      if (name === 'stroke') {
        strokes.push({
          strokeStyle: state['strokeStyle'],
          lineWidth: state['lineWidth'],
          lineJoin: state['lineJoin'],
          lineCap: state['lineCap'],
        });
      }
      for (const factory of ['createLinearGradient', 'createRadialGradient']) target[factory] = (...axis: number[]) => {
        const stops: { offset: number; color: string }[] = [];
        const gradient = { axis, stops };
        Object.defineProperty(gradient, 'addColorStop', {
          value: (offset: number, color: string) => stops.push({ offset, color }),
        });
        log.push([factory, ...axis]);
        return gradient;
      };
      if (name === throwOn) throw new Error('boom');
    };
  }
  for (const prop of PROPS) {
    Object.defineProperty(target, prop, {
      enumerable: true,
      get: () => state[prop],
      set: (value: unknown) => {
        state[prop] = value;
        log.push([`set:${prop}`, value]);
      },
    });
  }
  return { ctx: target as unknown as SymbolContext, log, fills, strokes };
}

const names = (log: Call[]): string[] => log.map((c) => c[0]);
const count = (log: Call[], name: string): number => log.filter((c) => c[0] === name).length;

function artOf(kind: string): SymbolArt {
  const entry = symbolEntry(kind);
  if (!entry) throw new Error(`no catalog entry for ${kind}`);
  return entry.art;
}

/** The method calls that replaying an art shape's path must produce, in order. */
function expectedPathCalls(shape: SymbolArt[number]): Call[] {
  return shape.path.map((command) => {
    const parts = command as readonly (string | number)[];
    const letter = String(parts[0]);
    const call: unknown[] = [METHOD_FOR[letter], ...parts.slice(1)];
    return call as Call;
  });
}

describe('drawSymbol', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mountain: PlacedSymbol = { kind: 'mountain', x: 100, y: 50, scale: 2 };

  it('wraps the drawing in exactly one save and one restore, save first and restore last', () => {
    const { ctx, log } = recorder();
    drawSymbol(ctx, mountain);
    expect(log[0][0]).toBe('save');
    expect(log[log.length - 1][0]).toBe('restore');
    expect(count(log, 'save')).toBe(1);
    expect(count(log, 'restore')).toBe(1);
  });

  it('moves the 64 unit design box to the centre and scales it, before any path', () => {
    const { ctx, log } = recorder();
    drawSymbol(ctx, mountain);
    const all = names(log);
    expect(count(log, 'translate')).toBe(1);
    expect(count(log, 'scale')).toBe(1);
    expect(log.find((c) => c[0] === 'translate')).toEqual(['translate', 36, -14]);
    expect(log.find((c) => c[0] === 'scale')).toEqual(['scale', 2, 2]);
    expect(all.indexOf('translate')).toBeLessThan(all.indexOf('scale'));
    expect(all.indexOf('scale')).toBeLessThan(all.indexOf('beginPath'));
  });

  it('translates by x and y minus 32 times the scale for other placements', () => {
    const half = recorder();
    drawSymbol(half.ctx, { kind: 'castle', x: 10, y: 20, scale: 0.5 });
    expect(half.log.find((c) => c[0] === 'translate')).toEqual(['translate', -6, 4]);
    expect(half.log.find((c) => c[0] === 'scale')).toEqual(['scale', 0.5, 0.5]);

    const one = recorder();
    drawSymbol(one.ctx, { kind: 'castle', x: 40, y: 50, scale: 1 });
    expect(one.log.find((c) => c[0] === 'translate')).toEqual(['translate', 8, 18]);
  });

  it('begins one path per art shape and replays its commands in order', () => {
    const { ctx, log } = recorder();
    drawSymbol(ctx, mountain);
    const art = artOf('mountain');
    expect(count(log, 'beginPath')).toBe(art.length);

    const withoutStyles = log.filter((c) => !c[0].startsWith('set:'));
    const begins = withoutStyles.flatMap((c, i) => (c[0] === 'beginPath' ? [i] : []));
    art.forEach((shape, k) => {
      const end = k + 1 < begins.length ? begins[k + 1] : withoutStyles.length - 1; // last entry is restore
      const segment = withoutStyles.slice(begins[k] + 1, end);
      const commandCount = shape.path.length;
      expect(segment.slice(0, commandCount), `shape ${k} commands`).toEqual(expectedPathCalls(shape));
      const rest = names(segment.slice(commandCount));
      const wanted = [...(shape.fill !== null ? ['fill'] : []), ...(shape.stroke !== null ? ['stroke'] : [])];
      expect(rest, `shape ${k} paint calls`).toEqual(wanted);
    });
  });

  it('fills with the shape fill colour and strokes with its stroke colour, width, round join and cap', () => {
    const { ctx, fills, strokes } = recorder();
    drawSymbol(ctx, mountain);
    const art = artOf('mountain');
    expect(fills).toEqual(art.filter((s) => s.fill !== null).map((s) => s.fill));
    expect(strokes).toEqual(
      art
        .filter((s) => s.stroke !== null)
        .map((s) => ({ strokeStyle: s.stroke, lineWidth: s.width ?? 2, lineJoin: 'round', lineCap: 'round' })),
    );
    expect(strokes.some((s) => s.strokeStyle === INK)).toBe(true);
  });

  it('sets the style properties before the paint call that uses them', () => {
    const { ctx, log } = recorder();
    drawSymbol(ctx, mountain);
    const fillIndexes = log.flatMap((c, i) => (c[0] === 'fill' ? [i] : []));
    const strokeIndexes = log.flatMap((c, i) => (c[0] === 'stroke' ? [i] : []));
    for (const i of fillIndexes) {
      const previous = log.slice(0, i).map((c) => c[0]);
      expect(previous.lastIndexOf('set:fillStyle')).toBeGreaterThan(previous.lastIndexOf('beginPath'));
    }
    for (const i of strokeIndexes) {
      const previous = log.slice(0, i).map((c) => c[0]);
      for (const prop of ['strokeStyle', 'lineWidth', 'lineJoin', 'lineCap']) {
        expect(previous.lastIndexOf(`set:${prop}`), prop).toBeGreaterThan(previous.lastIndexOf('beginPath'));
      }
    }
  });

  it('draws every catalog kind inside one save and restore with one path per shape', () => {
    for (const entry of SYMBOL_CATALOG) {
      const { ctx, log } = recorder();
      drawSymbol(ctx, { kind: entry.kind, x: 100, y: 100, scale: 1 });
      expect(log[0][0], entry.kind).toBe('save');
      expect(log[log.length - 1][0], entry.kind).toBe('restore');
      expect(count(log, 'beginPath'), entry.kind).toBe(entry.art.length);
      const commands = entry.art.reduce((sum, s) => sum + s.path.length, 0);
      const replayed = log.filter((c) => Object.values(METHOD_FOR).includes(c[0])).length;
      expect(replayed, entry.kind).toBe(commands);
    }
  });

  it('passes the numbers of every command through unchanged', () => {
    for (const entry of SYMBOL_CATALOG) {
      const { ctx, log } = recorder();
      drawSymbol(ctx, { kind: entry.kind, x: 64, y: 64, scale: 1 });
      const replayed = log.filter((c) => Object.values(METHOD_FOR).includes(c[0]));
      const expected = entry.art.flatMap((s) => expectedPathCalls(s));
      expect(replayed, entry.kind).toEqual(expected);
      for (const call of replayed) {
        const letter = Object.keys(METHOD_FOR).find((k) => METHOD_FOR[k] === call[0]) as string;
        expect(call.length - 1).toBe(ARITY[letter]);
      }
    }
  });

  it('still restores when a context method throws, and lets the error propagate', () => {
    for (const method of ['moveTo', 'fill', 'stroke', 'translate']) {
      const { ctx, log } = recorder(method);
      expect(() => drawSymbol(ctx, mountain), method).toThrow('boom');
      expect(count(log, 'save'), method).toBe(1);
      expect(count(log, 'restore'), method).toBe(1);
      expect(log[log.length - 1][0], method).toBe('restore');
    }
  });

  it('throws unknown symbol kind before touching the context', () => {
    for (const kind of ['dragon', 'sea-monster', '', '__proto__', 'toString']) {
      const { ctx, log } = recorder();
      let error: unknown;
      try {
        drawSymbol(ctx, { kind, x: 1, y: 1, scale: 1 } as unknown as PlacedSymbol);
      } catch (e) {
        error = e;
      }
      expect(error, JSON.stringify(kind)).toBeInstanceOf(Error);
      expect((error as Error).message).toBe('unknown symbol kind');
      expect(count(log, 'save')).toBe(0);
      expect(count(log, 'restore')).toBe(0);
      expect(log).toEqual([]);
    }
  });

  it('works when Path2D does not exist', () => {
    vi.stubGlobal('Path2D', undefined);
    const { ctx, log } = recorder();
    expect(() => drawSymbol(ctx, mountain)).not.toThrow();
    expect(count(log, 'save')).toBe(1);
    expect(count(log, 'restore')).toBe(1);
  });

  it('never constructs Path2D or Image', () => {
    const path2d = vi.fn(() => {
      throw new Error('Path2D must not be used');
    });
    const image = vi.fn(() => {
      throw new Error('Image must not be used');
    });
    vi.stubGlobal('Path2D', path2d);
    vi.stubGlobal('Image', image);
    for (const entry of SYMBOL_CATALOG) {
      const { ctx } = recorder();
      drawSymbol(ctx, { kind: entry.kind, x: 10, y: 10, scale: 1 });
    }
    expect(path2d).not.toHaveBeenCalled();
    expect(image).not.toHaveBeenCalled();
  });

  it('draws synchronously and returns nothing', () => {
    const { ctx, log } = recorder();
    const result = drawSymbol(ctx, mountain) as unknown;
    expect(result).toBeUndefined();
    expect(log[log.length - 1][0]).toBe('restore');
  });
});

describe('drawSymbols', () => {
  it('O1 draws complete built-in blocks in increasing stored y', () => {
    const { ctx, log } = recorder();
    drawSymbols(ctx, [
      { kind: 'mountain', x: 100, y: 100, scale: 1 },
      { kind: 'castle', x: 300, y: 200, scale: 2 },
      { kind: 'ship', x: 50, y: 60, scale: 0.5 },
    ]);
    expect(count(log, 'save')).toBe(3);
    expect(count(log, 'restore')).toBe(3);
    expect(log.filter((c) => c[0] === 'translate')).toEqual([
      ['translate', 34, 44],
      ['translate', 68, 68],
      ['translate', 236, 136],
    ]);
    // Each block is complete before the next one starts.
    let depth = 0;
    for (const call of log) {
      if (call[0] === 'save') depth++;
      if (call[0] === 'restore') depth--;
      expect(depth).toBeGreaterThanOrEqual(0);
      expect(depth).toBeLessThanOrEqual(1);
    }
    expect(depth).toBe(0);
  });

  it('draws the same calls as drawing each symbol on its own', () => {
    const symbols: PlacedSymbol[] = [
      { kind: 'tower', x: 20, y: 30, scale: 1 },
      { kind: 'ruins', x: 400, y: 80, scale: 1.5 },
    ];
    const batch = recorder();
    drawSymbols(batch.ctx, symbols);
    const single = recorder();
    for (const s of symbols) drawSymbol(single.ctx, s);
    expect(batch.log).toEqual(single.log);
  });

  it('draws nothing for an empty array', () => {
    const { ctx, log } = recorder();
    drawSymbols(ctx, []);
    expect(log).toEqual([]);
  });
});

describe('palette thumbnail data', () => {
  it('exports the 64 unit view box', () => {
    expect(SYMBOL_VIEWBOX).toBe('0 0 64 64');
  });

  it('returns one path per art shape, in art order, with colours and widths from the art', () => {
    for (const entry of SYMBOL_CATALOG) {
      const paths = symbolThumbnail(entry);
      expect(paths.length, entry.kind).toBe(entry.art.length);
      // People show the default skin tone.
      skinnedArt(entry.art, undefined).forEach((shape, i) => {
        expect(paths[i].fill, `${entry.kind} fill ${i}`).toBe(shape.fill ?? 'none');
        expect(paths[i].stroke, `${entry.kind} stroke ${i}`).toBe(shape.stroke ?? 'none');
        expect(paths[i].width, `${entry.kind} width ${i}`).toBe(shape.width ?? 2);
      });
    }
  });

  it('writes d with M, L, Q, C and Z and numbers of at most two decimals', () => {
    for (const entry of SYMBOL_CATALOG) {
      for (const path of symbolThumbnail(entry)) {
        expect(path.d.length, entry.kind).toBeGreaterThan(0);
        expect(path.d, entry.kind).toMatch(/^[MLQCZ0-9 .\-]+$/);
        expect(path.d.trim().startsWith('M'), entry.kind).toBe(true);
        const numbers = path.d.split(/[MLQCZ\s]+/).filter((t) => t !== '');
        for (const token of numbers) {
          expect(token, `${entry.kind} number ${token}`).toMatch(/^-?\d+(\.\d{1,2})?$/);
        }
      }
    }
  });

  it('describes the same commands and coordinates as the art that drawSymbol replays', () => {
    for (const entry of SYMBOL_CATALOG) {
      const paths = symbolThumbnail(entry);
      entry.art.forEach((shape, i) => {
        const tokens = paths[i].d.replace(/([MLQCZ])/g, ' $1 ').split(/\s+/).filter((t) => t !== '');
        const parsed: (string | number)[][] = [];
        for (const token of tokens) {
          if (/^[MLQCZ]$/.test(token)) parsed.push([token]);
          else parsed[parsed.length - 1].push(Number(token));
        }
        expect(parsed.length, `${entry.kind} shape ${i} commands`).toBe(shape.path.length);
        shape.path.forEach((command, k) => {
          const expected = command as readonly (string | number)[];
          expect(parsed[k][0], `${entry.kind} ${i}.${k} letter`).toBe(expected[0]);
          expect(parsed[k].length, `${entry.kind} ${i}.${k} arity`).toBe(expected.length);
          for (let n = 1; n < expected.length; n++) {
            expect(Math.abs((parsed[k][n] as number) - (expected[n] as number)), `${entry.kind} ${i}.${k}.${n}`).toBeLessThanOrEqual(0.005);
          }
        });
      });
    }
  });

  it('yields at least one path with a non-empty d for every catalog entry', () => {
    for (const entry of SYMBOL_CATALOG) {
      const paths = symbolThumbnail(entry);
      expect(paths.length, entry.kind).toBeGreaterThan(0);
      expect(paths.some((p) => p.d.length > 0), entry.kind).toBe(true);
    }
  });

  it('writes fill and stroke as a hex colour or none', () => {
    for (const entry of SYMBOL_CATALOG) {
      for (const path of symbolThumbnail(entry)) {
        expect(path.fill).toMatch(/^(#[0-9a-f]{6}|none)$/i);
        expect(path.stroke).toMatch(/^(#[0-9a-f]{6}|none)$/i);
        expect(path.width).toBeGreaterThan(0);
      }
    }
  });
});
