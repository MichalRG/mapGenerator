import { INK, type SymbolShape } from './symbol-art';
import { drawSymbol, type SymbolContext } from './symbol-render';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from './symbols';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import { MAP_THEMES } from './themes';

type Matrix = [number, number, number, number, number, number];
type FadingShape = SymbolShape & {
  readonly fade?: { readonly from: number; readonly to: number };
};
interface Stop {
  offset: number;
  channels: number[];
}
class RecordedGradient implements CanvasGradient {
  readonly stops: Stop[] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push({ offset, channels: channels(color) });
  }
}
function channels(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).concat(1);
  const match = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!match) throw new Error(`Unsupported test paint ${color}`);
  const values = match[1].split(',').map(Number);
  if (values.length === 3) values.push(1);
  expect(values).toHaveLength(4);
  expect(values.every(Number.isFinite)).toBe(true);
  return values;
}
function project(matrix: Matrix, x: number, y: number): number[] {
  return [
    matrix[0] * x + matrix[2] * y + matrix[4],
    matrix[1] * x + matrix[3] * y + matrix[5],
  ];
}
function recording(throwOnFill = false) {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let state: Record<string, unknown> = {
    globalAlpha: 0.6,
    fillStyle: '#112233',
    strokeStyle: '#445566',
    lineWidth: 7,
    lineCap: 'butt',
    lineJoin: 'miter',
  };
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
  const paints: { mode: string; paint: unknown; alpha: number }[] = [];
  const gradients: RecordedGradient[] = [];
  const compose = (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => {
    const m = matrix;
    matrix = [
      m[0] * a + m[2] * b,
      m[1] * a + m[3] * b,
      m[0] * c + m[2] * d,
      m[1] * c + m[3] * d,
      m[0] * e + m[2] * f + m[4],
      m[1] * e + m[3] * f + m[5],
    ];
  };
  const methods: Record<string, unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced S8 restore');
      matrix = previous.matrix;
      state = previous.state;
    },
    translate: (x: number, y: number) => compose(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => compose(x, 0, 0, y, 0, 0),
    rotate: (r: number) =>
      compose(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0),
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      const gradient = new RecordedGradient([
        ...project(matrix, x0, y0),
        ...project(matrix, x1, y1),
      ]);
      gradients.push(gradient);
      return gradient;
    },
    fill: () => {
      paints.push({
        mode: 'fill',
        paint: state['fillStyle'],
        alpha: Number(state['globalAlpha']),
      });
      if (throwOnFill) throw new Error('S8 paint failure');
    },
    stroke: () =>
      paints.push({
        mode: 'stroke',
        paint: state['strokeStyle'],
        alpha: Number(state['globalAlpha']),
      }),
  };
  const ctx = new Proxy(
    {},
    {
      get: (_target, key) =>
        key in state
          ? state[String(key)]
          : (methods[String(key)] ?? (() => undefined)),
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as SymbolContext & Pick<CanvasRenderingContext2D, 'createLinearGradient'>;
  return {
    ctx,
    paints,
    gradients,
    snapshot: () => ({
      matrix: [...matrix],
      state: { ...state },
      depth: stack.length,
    }),
  };
}
const from = SYMBOL_DESIGN_SIZE / 2;
const to = SYMBOL_DESIGN_SIZE;
const specimen: FadingShape = {
  path: [['M', 0, 0], ['L', to, 0], ['L', to, to], ['L', 0, to], ['Z']],
  fill: '#806040',
  stroke: INK,
  width: 2,
  fade: { from, to },
};
const placement: PlacedSymbol = { kind: 'mountain', x: 160, y: 180, scale: 1 };
function withArt(shapes: readonly FadingShape[], run: () => void): void {
  // Catalog entries are frozen; the art array is the scoped fixture, never the entry itself.
  const art = symbolEntry('mountain')!.art as SymbolShape[];
  const original = art.slice();
  art.splice(0, art.length, ...shapes);
  try {
    run();
  } finally {
    art.splice(0, art.length, ...original);
  }
}
function gradientOf(paint: unknown): RecordedGradient {
  expect(
    paint,
    'fade is actual gradient paint, not a scalar colour',
  ).toBeInstanceOf(RecordedGradient);
  return paint as RecordedGradient;
}
function alphaAt(gradient: RecordedGradient, x: number, y: number): number {
  const [x0, y0, x1, y1] = gradient.axis;
  const t = Math.max(
    0,
    Math.min(
      1,
      ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) /
        ((x1 - x0) ** 2 + (y1 - y0) ** 2),
    ),
  );
  const stops = [...gradient.stops].sort((a, b) => a.offset - b.offset);
  expect(stops[0].offset).toBe(0);
  expect(stops.at(-1)!.offset).toBe(1);
  const upper = stops.findIndex((stop) => stop.offset >= t);
  if (upper === 0) return stops[0].channels[3];
  const left = stops[upper - 1],
    right = stops[upper];
  const fraction = (t - left.offset) / (right.offset - left.offset);
  return left.channels[3] + fraction * (right.channels[3] - left.channels[3]);
}

describe('S8 optional design-space fill fade', () => {
  it('S8 fill alpha clamps and decreases continuously with explicit and omitted shape opacity', () => {
    for (const opacity of [undefined, 0.85]) {
      withArt(
        [{ ...specimen, ...(opacity === undefined ? {} : { opacity }) }],
        () => {
          const rec = recording();
          drawSymbol(rec.ctx, placement);
          const fill = rec.paints.find((paint) => paint.mode === 'fill')!;
          const gradient = gradientOf(fill.paint);
          const half = SYMBOL_DESIGN_SIZE / 2;
          for (const fraction of [-0.25, 0, 0.125, 0.25, 0.5, 0.75, 1, 1.25]) {
            const y = from + fraction * (to - from);
            const expected =
              0.6 * (opacity ?? 1) * (1 - Math.max(0, Math.min(1, fraction)));
            expect(
              fill.alpha *
                alphaAt(gradient, placement.x - half, placement.y - half + y),
            ).toBeCloseTo(expected, 10);
          }
        },
      );
    }
  });

  it('S8 faded fill leaves stroke alpha and caller state intact including a paint exception', () => {
    withArt([{ ...specimen, opacity: 0.85 }], () => {
      for (const fail of [false, true]) {
        const rec = recording(fail);
        rec.ctx.translate(11, 19);
        rec.ctx.scale(2, 3);
        const before = rec.snapshot();
        const draw = () =>
          drawSymbol(rec.ctx, { ...placement, rotation: 37, mirror: true });
        if (fail) expect(draw).toThrow('S8 paint failure');
        else {
          draw();
          expect(rec.paints.find((paint) => paint.mode === 'stroke')).toEqual({
            mode: 'stroke',
            paint: INK,
            alpha: 0.6 * 0.85,
          });
        }
        expect(rec.snapshot()).toEqual(before);
      }
    });
  });

  it('S8 fade axis follows combined symbol transforms parent zoom and adjacent tile origins', () => {
    withArt([specimen], () => {
      for (const tileX of [0, 2048]) {
        for (const transform of [
          { rotation: 0, mirror: false },
          { rotation: 37, mirror: true },
          { rotation: -90, mirror: false },
          { rotation: 0, mirror: true },
        ]) {
          const symbol = { ...placement, x: 2048, scale: 1.35, ...transform };
          const rec = recording();
          rec.ctx.translate(-tileX, -23);
          rec.ctx.scale(2, 2);
          drawSymbol(rec.ctx, symbol);
          const gradient = gradientOf(rec.paints[0].paint);
          const radians = (transform.rotation * Math.PI) / 180;
          const expectedPoint = (y: number) => {
            const dx =
              (-SYMBOL_DESIGN_SIZE / 2) *
              symbol.scale *
              (transform.mirror ? -1 : 1);
            const dy = (y - SYMBOL_DESIGN_SIZE / 2) * symbol.scale;
            return [
              2 * (symbol.x + dx * Math.cos(radians) - dy * Math.sin(radians)) -
                tileX,
              2 * (symbol.y + dx * Math.sin(radians) + dy * Math.cos(radians)) -
                23,
            ];
          };
          const expected = [...expectedPoint(from), ...expectedPoint(to)];
          const equivalentAxis = (actual: number[], tolerance: number) => {
            const dx = expected[2] - expected[0],
              dy = expected[3] - expected[1];
            expect(Math.abs(actual[2] - actual[0] - dx)).toBeLessThan(
              tolerance,
            );
            expect(Math.abs(actual[3] - actual[1] - dy)).toBeLessThan(
              tolerance,
            );
            expect(
              Math.abs(
                ((actual[0] - expected[0]) * dx +
                  (actual[1] - expected[1]) * dy) /
                  Math.hypot(dx, dy),
              ),
            ).toBeLessThan(tolerance);
          };
          equivalentAxis(gradient.axis, 1e-8);
          const middle = expectedPoint((from + to) / 2);
          expect(alphaAt(gradient, middle[0], middle[1])).toBeCloseTo(0.5, 10);
          const writer = new SvgDocumentWriter(
            8192,
            512,
            'S8 transformed symbol fade',
          );
          const svgContext = new SvgRecordingContext(
            writer,
            () => null,
            () => null,
          );
          svgContext.translate(-tileX, -23);
          svgContext.scale(2, 2);
          drawSymbol(svgContext, symbol);
          const svg = new DOMParser().parseFromString(
            writer.finish().join(''),
            'image/svg+xml',
          );
          const path = svg.querySelector('path[fill^="url("]')!;
          expect(
            path,
            'SVG shares the transformed symbol gradient',
          ).not.toBeNull();
          const id = /^url\(#([^)]+)\)$/.exec(path.getAttribute('fill')!)![1];
          const definition = svg.getElementById(id)!;
          expect(definition.localName).toBe('linearGradient');
          expect(definition.getAttribute('gradientUnits')).toBe(
            'userSpaceOnUse',
          );
          const axis = ['x1', 'y1', 'x2', 'y2'].map((key) =>
            Number(definition.getAttribute(key)),
          );
          const matrixOf = (element: Element, name: string): Matrix => {
            const matrix = element
              .getAttribute(name)
              ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
              ?.map(Number);
            if (!matrix) return [1, 0, 0, 1, 0, 0];
            expect(matrix).toHaveLength(6);
            return matrix as Matrix;
          };
          const relative = matrixOf(definition, 'gradientTransform'),
            placed = matrixOf(path, 'transform');
          const svgAxis = [0, 2].flatMap((i) => {
            const local = project(relative, axis[i], axis[i + 1]);
            return project(placed, local[0], local[1]);
          });
          equivalentAxis(svgAxis, 0.1);
          expect(
            [...definition.querySelectorAll('stop')].map((stop) =>
              Number(stop.getAttribute('stop-opacity') ?? 1),
            ),
          ).toEqual([1, 0]);
        }
      }
    });
  });

  it('S8 theme then fractional signed shade preserves RGB at both fade stops and leaves ink unchanged', () => {
    for (const fill of [specimen.fill!, INK])
      withArt([{ ...specimen, fill, opacity: 0.85 }], () => {
        for (const theme of MAP_THEMES.filter(
          (theme) => theme !== 'parchment',
        )) {
          for (const shade of [-0.37, 0, 0.61]) {
            const rec = recording();
            drawSymbol(rec.ctx, { ...placement, shade }, theme);
            const gradient = gradientOf(rec.paints[0].paint);
            const source =
              fill === INK
                ? theme === 'monochrome'
                  ? [0, 0, 0]
                  : [43, 33, 24]
                : theme === 'monochrome'
                  ? [102, 102, 102]
                  : [128, 96, 64];
            const expected = source.map((value) =>
              shade < 0
                ? value * (1 + 0.28 * shade)
                : value + (255 - value) * 0.28 * shade,
            );
            for (const stop of gradient.stops)
              stop.channels
                .slice(0, 3)
                .forEach((value, i) =>
                  expect(value).toBeCloseTo(expected[i], 8),
                );
            expect(
              gradient.stops.map((stop) => [stop.offset, stop.channels[3]]),
            ).toEqual([
              [0, 1],
              [1, 0],
            ]);
            expect(rec.paints[0].alpha).toBeCloseTo(0.6 * 0.85, 10);
            expect(rec.paints[1]).toEqual({
              mode: 'stroke',
              alpha: 0.6 * 0.85,
              paint: theme === 'monochrome' ? '#000000' : INK,
            });
          }
        }
      });
    const base = recording();
    drawSymbol(base.ctx, { ...placement, kind: 'blended-peak' }, 'parchment');
    expect(base.gradients.length).toBeGreaterThan(0);
    for (const shade of [-0.37, 0, 0.61]) {
      const rec = recording();
      drawSymbol(
        rec.ctx,
        { ...placement, kind: 'blended-peak', shade },
        'parchment',
      );
      expect(rec.gradients).toHaveLength(base.gradients.length);
      rec.gradients.forEach((gradient, index) => {
        const neutral = base.gradients[index];
        expect(gradient.axis).toEqual(neutral.axis);
        expect(
          gradient.stops.map((stop) => [stop.offset, stop.channels[3]]),
        ).toEqual([
          [0, 1],
          [1, 0],
        ]);
        gradient.stops.forEach((stop, stopIndex) => {
          const rgb = neutral.stops[stopIndex].channels.slice(0, 3);
          expect(
            rgb[0] >= rgb[1] && rgb[1] > rgb[2],
            'Parchment fade RGB is sepia',
          ).toBe(true);
          expect(rgb[0] - rgb[2]).toBeLessThan(112);
          rgb.forEach((value, channel) =>
            expect(stop.channels[channel]).toBeCloseTo(
              shade < 0
                ? value * (1 + 0.28 * shade)
                : value + (255 - value) * 0.28 * shade,
              8,
            ),
          );
        });
      });
      expect(rec.paints.map(({ paint: _paint, ...rest }) => rest)).toEqual(
        base.paints.map(({ paint: _paint, ...rest }) => rest),
      );
      expect(
        rec.paints
          .filter((paint) => paint.mode === 'fill')
          .every((paint) => Math.abs(paint.alpha - 0.6 * 0.85) < 1e-10),
      ).toBe(true);
      expect(rec.paints.filter((paint) => paint.mode === 'stroke')).toEqual(
        base.paints.filter((paint) => paint.mode === 'stroke'),
      );
    }
  });

  it('S8 a non-fading shape keeps flat fill stroke and scoped opacity without gradient paint', () => {
    const { fade: _fade, ...flat } = specimen;
    withArt([{ ...flat, opacity: 0.4 }], () => {
      const rec = recording();
      const before = rec.snapshot();
      drawSymbol(rec.ctx, placement);
      expect(rec.paints).toEqual([
        { mode: 'fill', paint: '#806040', alpha: 0.6 * 0.4 },
        { mode: 'stroke', paint: INK, alpha: 0.6 * 0.4 },
      ]);
      expect(rec.gradients).toEqual([]);
      expect(rec.snapshot()).toEqual(before);
    });
  });
});
