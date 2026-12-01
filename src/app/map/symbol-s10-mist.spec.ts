import { drawSymbol, type SymbolContext } from './symbol-render';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from './symbols';
import { MAP_THEMES } from './themes';

type Matrix = [number, number, number, number, number, number];
type Pair = [number, number];
type Command = [string, ...number[]];
function point(m: Matrix, x: number, y: number): Pair {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
function local(m: Matrix, x: number, y: number): Pair {
  const det = m[0] * m[3] - m[1] * m[2];
  return [
    ((x - m[4]) * m[3] - (y - m[5]) * m[2]) / det,
    ((y - m[5]) * m[0] - (x - m[4]) * m[1]) / det,
  ];
}
function rgba(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).concat(1);
  const channels = /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
  if (!channels) throw new Error(`Unsupported S10 paint ${color}`);
  return channels.length === 3 ? [...channels, 1] : channels;
}
class MistGradient implements CanvasGradient {
  readonly stops: { offset: number; channels: number[] }[] = [];
  constructor(
    readonly circles: number[],
    readonly matrix: Matrix,
  ) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push({ offset, channels: rgba(color) });
  }
}
interface MistPaint {
  mode: string;
  paint: unknown;
  alpha: number;
  path: Command[];
  matrix: Matrix;
}
function recording() {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let state: Record<string, unknown> = {
    globalAlpha: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
  };
  let path: Command[] = [];
  let fail = false;
  const paints: MistPaint[] = [];
  const stack: { matrix: Matrix; state: Record<string, unknown> }[] = [];
  const transform = (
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
  const paint = (mode: string) => {
    if (fail) throw new Error('S10 fill failed');
    paints.push({
      mode,
      paint: state[`${mode}Style`],
      alpha: Number(state['globalAlpha']),
      path: path.map((command) => [...command]),
      matrix: [...matrix],
    });
  };
  const methods: Record<string, unknown> = {
    save: () => stack.push({ matrix: [...matrix], state: { ...state } }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced mist recorder restore');
      matrix = previous.matrix;
      state = previous.state;
    },
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    rotate: (r: number) =>
      transform(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0),
    beginPath: () => {
      path = [];
    },
    moveTo: (...values: number[]) => path.push(['M', ...values]),
    lineTo: (...values: number[]) => path.push(['L', ...values]),
    quadraticCurveTo: (...values: number[]) => path.push(['Q', ...values]),
    bezierCurveTo: (...values: number[]) => path.push(['C', ...values]),
    closePath: () => path.push(['Z']),
    createLinearGradient: () => {
      throw new Error(
        'Mist needs an all-edge feather, not a one-way mountain fade',
      );
    },
    createRadialGradient: (...circles: number[]) =>
      new MistGradient(circles, [...matrix]),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
  };
  const ctx = new Proxy(
    {},
    {
      get: (_target, key) =>
        key in state ? state[String(key)] : methods[String(key)],
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as SymbolContext;
  return {
    ctx,
    paints,
    throwOnFill: (value: boolean) => {
      fail = value;
    },
  };
}
function gradient(paint: MistPaint): MistGradient {
  expect(
    paint.paint,
    'Fog must use feathered paint, not a flat translucent ribbon',
  ).toBeInstanceOf(MistGradient);
  return paint.paint as MistGradient;
}
function alphaAt(g: MistGradient, radius: number): number {
  const stops = [...g.stops].sort((a, b) => a.offset - b.offset);
  expect(stops[0].offset).toBe(0);
  expect(stops.at(-1)!.offset).toBe(1);
  const t = Math.max(0, Math.min(1, radius));
  const hi = stops.findIndex((stop) => stop.offset >= t);
  if (!hi) return stops[0].channels[3];
  const left = stops[hi - 1],
    right = stops[hi];
  return (
    left.channels[3] +
    ((right.channels[3] - left.channels[3]) * (t - left.offset)) /
      (right.offset - left.offset)
  );
}
function footprint(paint: MistPaint): Pair[] {
  const points: Pair[] = [];
  let current: Pair = [0, 0];
  for (const [op, ...v] of paint.path) {
    const start = current;
    if (op === 'M' || op === 'L') {
      current = [v[0], v[1]];
      points.push(current);
    } else if (op === 'Q' || op === 'C') {
      for (let n = 1; n <= SYMBOL_DESIGN_SIZE; n++) {
        const t = n / SYMBOL_DESIGN_SIZE,
          u = 1 - t;
        current =
          op === 'Q'
            ? [
                u * u * start[0] + 2 * u * t * v[0] + t * t * v[2],
                u * u * start[1] + 2 * u * t * v[1] + t * t * v[3],
              ]
            : [
                u ** 3 * start[0] +
                  3 * u * u * t * v[0] +
                  3 * u * t * t * v[2] +
                  t ** 3 * v[4],
                u ** 3 * start[1] +
                  3 * u * u * t * v[1] +
                  3 * u * t * t * v[3] +
                  t ** 3 * v[5],
              ];
        points.push(current);
      }
    }
  }
  return points.map(([x, y]) => point(paint.matrix, x, y));
}
function inside(points: Pair[], x: number, y: number): boolean {
  let result = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (
      a[1] > y !== b[1] > y &&
      x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]
    )
      result = !result;
  }
  return result;
}
function coverage(paint: MistPaint, x: number, y: number): number {
  if (!inside(footprint(paint), x, y)) return 0;
  const g = gradient(paint);
  const p = local(g.matrix, x, y);
  return (
    paint.alpha *
    alphaAt(
      g,
      Math.hypot(p[0] - g.circles[3], p[1] - g.circles[4]) / g.circles[5],
    )
  );
}
const fog: PlacedSymbol = {
  kind: 'fog',
  x: SYMBOL_DESIGN_SIZE / 2,
  y: SYMBOL_DESIGN_SIZE / 2,
  scale: 1,
};

describe('S10 soft translucent Fog', () => {
  it('S10 Fog has overlapping horizontal banks that feather to zero at both tips and long edges without ink', () => {
    const rec = recording();
    drawSymbol(rec.ctx, fog);
    expect(rec.paints.length, 'several visible banks').toBeGreaterThan(1);
    expect(
      rec.paints.every((paint) => paint.mode === 'fill'),
      'mist has no hard outline',
    ).toBe(true);
    for (const paint of rec.paints) {
      const g = gradient(paint);
      expect(g.circles).toEqual([0.5, 0.5, 0, 0.5, 0.5, 0.5]);
      expect(Math.abs(g.matrix[0])).toBeGreaterThan(Math.abs(g.matrix[3]));
      expect(g.matrix[1]).toBe(0);
      expect(g.matrix[2]).toBe(0);
      expect(paint.alpha).toBeGreaterThan(0);
      expect(paint.alpha * alphaAt(g, 0)).toBeLessThan(1);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const samples = [0, 0.5, 0.9, 0.99, 1].map((fraction) => {
          const p = point(
            g.matrix,
            0.5 + dx * fraction * 0.5,
            0.5 + dy * fraction * 0.5,
          );
          return coverage(paint, ...p);
        });
        expect(samples[0]).toBeGreaterThan(0);
        expect(
          samples[1],
          'no clipped hard edge before the feather',
        ).toBeGreaterThan(0);
        expect(
          samples[2],
          'wisp is present near its fading edge',
        ).toBeGreaterThan(0);
        expect(samples[3]).toBeLessThan(samples[1]);
        expect(samples.at(-1)).toBeCloseTo(0, 10);
        samples
          .slice(1)
          .forEach((value, i) =>
            expect(value).toBeLessThanOrEqual(samples[i] + 1e-10),
          );
      }
    }
  });

  it('S10 mist remains tinted and transmits contrasting detail through overlapping banks in every theme', () => {
    for (const theme of MAP_THEMES) {
      const rec = recording();
      drawSymbol(rec.ctx, fog, theme);
      rec.paints.forEach(gradient);
      let overlap: number[] | undefined;
      for (let y = 0; y < SYMBOL_DESIGN_SIZE && !overlap; y++)
        for (let x = 0; x < SYMBOL_DESIGN_SIZE && !overlap; x++) {
          const alphas = rec.paints.map((paint) => coverage(paint, x, y));
          if (alphas.filter((alpha) => alpha > 0).length > 1) overlap = alphas;
        }
      expect(
        overlap,
        'the painted wisps overlap, not just their boxes',
      ).toBeDefined();
      const transmission = overlap!.reduce(
        (value, alpha) => value * (1 - alpha),
        1,
      );
      expect(
        transmission,
        'underlying terrain and symbol contrast survives the overlap',
      ).toBeGreaterThan(0);
      expect(transmission, 'the mist is not invisible').toBeLessThan(1);
      const stops = rec.paints.flatMap((paint) => gradient(paint).stops);
      expect(
        stops.every((stop) => stop.channels.slice(0, 3).every(Number.isFinite)),
      ).toBe(true);
      expect(
        stops.some((stop) =>
          stop.channels.slice(0, 3).some((channel) => channel > 0),
        ),
      ).toBe(true);
    }
  });

  it('S10 scale rotation and mirror move the feather and footprint together around the stored centre', () => {
    const base = recording(),
      transformed = recording();
    drawSymbol(base.ctx, fog);
    const symbol = {
      ...fog,
      x: 200,
      y: 180,
      scale: 1.7,
      rotation: 37,
      mirror: true,
    };
    drawSymbol(transformed.ctx, symbol);
    expect(transformed.paints).toHaveLength(base.paints.length);
    const radians = (symbol.rotation * Math.PI) / 180;
    const expected = ([x, y]: Pair): Pair => {
      const dx = -(x - fog.x) * symbol.scale,
        dy = (y - fog.y) * symbol.scale;
      return [
        symbol.x + dx * Math.cos(radians) - dy * Math.sin(radians),
        symbol.y + dx * Math.sin(radians) + dy * Math.cos(radians),
      ];
    };
    const close = (actual: Pair, wanted: Pair) =>
      actual.forEach((value, i) => expect(value).toBeCloseTo(wanted[i], 8));
    transformed.paints.forEach((paint, i) => {
      const original = base.paints[i];
      const g = gradient(paint),
        prior = gradient(original);
      for (const p of [
        [0.5, 0.5],
        [0, 0.5],
        [0.5, 1],
      ] as Pair[])
        close(point(g.matrix, ...p), expected(point(prior.matrix, ...p)));
      const outline = footprint(paint),
        old = footprint(original);
      expect(outline).toHaveLength(old.length);
      outline.forEach((p, index) => close(p, expected(old[index])));
      expect(g.stops).toEqual(prior.stops);
      expect(paint.alpha).toBe(original.alpha);
    });
  });

  it('S10 signed shade changes only mist RGB while zero and omitted shade agree in all themes', () => {
    for (const theme of MAP_THEMES) {
      const symbol = { ...fog, scale: 1.35, rotation: -23, mirror: true };
      const base = recording(),
        zero = recording();
      drawSymbol(base.ctx, symbol, theme);
      drawSymbol(zero.ctx, { ...symbol, shade: 0 }, theme);
      expect(zero.paints).toEqual(base.paints);
      base.paints.forEach(gradient);
      for (const shade of [-0.37123456789, 0.6123456789]) {
        const rec = recording();
        drawSymbol(rec.ctx, { ...symbol, shade }, theme);
        expect(rec.paints).toHaveLength(base.paints.length);
        rec.paints.forEach((paint, i) => {
          const neutral = base.paints[i],
            g = gradient(paint),
            old = gradient(neutral);
          expect({
            path: paint.path,
            matrix: paint.matrix,
            alpha: paint.alpha,
            circles: g.circles,
            gradientMatrix: g.matrix,
          }).toEqual({
            path: neutral.path,
            matrix: neutral.matrix,
            alpha: neutral.alpha,
            circles: old.circles,
            gradientMatrix: old.matrix,
          });
          expect(
            g.stops.map((stop) => [stop.offset, stop.channels[3]]),
          ).toEqual(old.stops.map((stop) => [stop.offset, stop.channels[3]]));
          g.stops.forEach((stop, j) =>
            stop.channels.slice(0, 3).forEach((value, channel) => {
              const source = old.stops[j].channels[channel];
              const wanted =
                shade < 0
                  ? source * (1 + 0.28 * shade)
                  : source + (255 - source) * 0.28 * shade;
              expect(value).toBeCloseTo(wanted, 8);
            }),
          );
        });
      }
    }
  });

  it('S10 Fog composes incoming alpha and restores it before another symbol after success or a thrown fill', () => {
    for (const fail of [false, true]) {
      const rec = recording();
      rec.ctx.globalAlpha = 0.6;
      rec.throwOnFill(fail);
      if (fail)
        expect(() => drawSymbol(rec.ctx, fog)).toThrow('S10 fill failed');
      else {
        drawSymbol(rec.ctx, fog);
        rec.paints.forEach(gradient);
        expect(rec.paints.map((paint) => paint.alpha)).toEqual(
          symbolEntry('fog')!
            .art.filter((shape) => shape.fill !== null)
            .map((shape) => 0.6 * (shape.opacity ?? 1)),
        );
      }
      expect(rec.ctx.globalAlpha).toBe(0.6);
      rec.throwOnFill(false);
      const count = rec.paints.length;
      drawSymbol(rec.ctx, { kind: 'castle', x: 100, y: 100, scale: 1 });
      const following = rec.paints.slice(count);
      expect(following.length).toBeGreaterThan(0);
      expect(following.every((paint) => paint.alpha === 0.6)).toBe(true);
    }
  });
});
