import { drawSymbol, drawSymbols, type SymbolContext } from './symbol-render';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import { symbolEntry, type PlacedSymbol } from './symbols';
import { MAP_THEMES, themeSymbolColor } from './themes';

type ShadedSymbol = PlacedSymbol & { shade?: number };
type Call = [string, ...unknown[]];
type Pixel = [number, number, number, number];
type Matrix = [number, number, number, number, number, number];
interface Paint {
  operation: string;
  path: Call[];
  colour: unknown;
  alpha: number;
  width?: number;
}

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function channels(colour: unknown): number[] {
  const text = String(colour);
  if (/^#[0-9a-f]{6}$/i.test(text))
    return [1, 3, 5].map((start) => parseInt(text.slice(start, start + 2), 16));
  const rgb = /^rgb\(\s*([\d.]+)[, ]+\s*([\d.]+)[, ]+\s*([\d.]+)\s*\)$/.exec(
    text,
  );
  if (!rgb) throw new Error(`Unsupported recorded RGB paint: ${text}`);
  return rgb.slice(1).map(Number);
}

function expectedPixel(pixel: Pixel, shade: number): Pixel {
  return pixel.map((channel, index) =>
    index === 3
      ? channel
      : shade < 0
        ? channel * (1 + 0.28 * shade)
        : channel + (255 - channel) * 0.28 * shade,
  ) as Pixel;
}

function closePixel(actual: number[], expected: number[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, index) =>
    expect(Math.abs(value - expected[index])).toBeLessThanOrEqual(1),
  );
}

function filtered(pixel: Pixel, filter: string): Pixel {
  let result = [...pixel] as Pixel;
  for (const match of filter.matchAll(
    /(brightness|invert)\(([\d.e+-]+)(%)?\)/gi,
  )) {
    const amount = Number(match[2]) / (match[3] ? 100 : 1);
    result = result.map((channel, index) =>
      index === 3
        ? channel
        : match[1] === 'brightness'
          ? channel * amount
          : channel * (1 - amount) + (255 - channel) * amount,
    ) as Pixel;
  }
  return result;
}

function recording() {
  let state: Record<string, unknown> = {
    globalAlpha: 1,
    filter: 'none',
    matrix: [1, 0, 0, 1, 0, 0],
  };
  const stack: Record<string, unknown>[] = [];
  let path: Call[] = [];
  const paints: Paint[] = [];
  const images: {
    image: unknown;
    args: unknown[];
    filter: string;
    alpha: number;
    matrix: Matrix;
  }[] = [];
  const transform = (m: Matrix) => {
    state['matrix'] = multiply(state['matrix'] as Matrix, m);
  };
  const pointCommand = (operation: string, values: unknown[]) => {
    const m = state['matrix'] as Matrix,
      points: number[] = [];
    for (let index = 0; index < values.length; index += 2) {
      const x = Number(values[index]),
        y = Number(values[index + 1]);
      points.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
    }
    path.push([operation, ...points]);
  };
  const paint = (operation: 'fill' | 'stroke') => {
    const m = state['matrix'] as Matrix;
    paints.push({
      operation,
      path: path.map((command) => [...command]),
      colour: state[`${operation}Style`],
      alpha: Number(state['globalAlpha']),
      ...(operation === 'stroke'
        ? { width: Number(state['lineWidth']) * Math.hypot(m[0], m[1]) }
        : {}),
    });
  };
  const methods: Record<string, (...args: unknown[]) => void> = {
    save: () => {
      stack.push({ ...state });
    },
    restore: () => {
      state = stack.pop()!;
    },
    translate: (x, y) => transform([1, 0, 0, 1, Number(x), Number(y)]),
    scale: (x, y) => transform([Number(x), 0, 0, Number(y), 0, 0]),
    rotate: (angle) => {
      const cos = Math.cos(Number(angle)),
        sin = Math.sin(Number(angle));
      transform([cos, sin, -sin, cos, 0, 0]);
    },
    beginPath: () => {
      path = [];
    },
    closePath: () => {
      path.push(['close']);
    },
    moveTo: (...values) => pointCommand('move', values),
    lineTo: (...values) => pointCommand('line', values),
    quadraticCurveTo: (...values) => pointCommand('quadratic', values),
    bezierCurveTo: (...values) => pointCommand('bezier', values),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    drawImage: (image, ...args) => {
      images.push({
        image,
        args,
        filter: String(state['filter']),
        alpha: Number(state['globalAlpha']),
        matrix: [...(state['matrix'] as Matrix)],
      });
    },
  };
  const context = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key in state) return state[String(key)];
        if (key === 'drawShadedImage') return undefined;
        return methods[String(key)];
      },
      has: (_target, key) => key in state || key in methods,
      set: (_target, key, value) => {
        state[String(key)] = value;
        return true;
      },
    },
  ) as SymbolContext;
  return { context, paints, images };
}

function svgPixel(doc: Document, use: Element, pixel: Pixel): Pixel {
  let result = [...pixel] as Pixel;
  let element: Element | null = use;
  while (element) {
    result[3] *= Number(element.getAttribute('opacity') ?? 1);
    const filter = element.getAttribute('filter');
    if (filter && filter !== 'none') {
      const id = /^url\(#(.+)\)$/.exec(filter)?.[1];
      const definition = id ? doc.getElementById(id) : null;
      expect(
        definition,
        'each image colour effect resolves within this SVG',
      ).not.toBeNull();
      const matrix = definition!.querySelector('feColorMatrix');
      expect(
        matrix,
        'the approved SVG image transform has a colour matrix',
      ).not.toBeNull();
      let colourSpace: string | null = null,
        ancestor: Element | null = matrix;
      while (ancestor && colourSpace === null) {
        colourSpace = ancestor.getAttribute('color-interpolation-filters');
        ancestor = ancestor.parentElement;
      }
      expect(colourSpace).toBe('sRGB');
      const values = matrix!
        .getAttribute('values')!
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      expect(values).toHaveLength(20);
      const input = result.map((channel) => channel / 255);
      result = [0, 1, 2, 3].map(
        (row) =>
          255 *
          (input.reduce(
            (sum, channel, column) => sum + channel * values[row * 5 + column],
            0,
          ) +
            values[row * 5 + 4]),
      ) as Pixel;
    }
    element = element.parentElement;
  }
  return result;
}

describe('R3 shared symbol paint', () => {
  it('R3 shades themed fills and isolated custom images by signed 28 percent while preserving ink strokes and alpha', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      for (const kind of ['conifer', 'cave'] as const) {
        const base: ShadedSymbol = {
          kind,
          x: 100,
          y: 80,
          scale: 1.35,
          rotation: 17,
          mirror: true,
        };
        const neutral = recording();
        drawSymbol(neutral.context, base, theme);
        const explicit = recording();
        const zero: ShadedSymbol = { ...base, shade: 0 };
        drawSymbol(explicit.context, zero, theme);
        expect(explicit.paints).toEqual(neutral.paints);
        const art = symbolEntry(kind)!.art;
        const mappedFills =
          theme === 'parchment'
            ? neutral.paints
                .filter((paint) => paint.operation === 'fill')
                .map((paint) => {
                  const rgb = channels(paint.colour);
                  expect(
                    rgb[0] >= rgb[1] && rgb[1] > rgb[2],
                    `${kind}: sepia wash`,
                  ).toBe(true);
                  expect(rgb[0] - rgb[2]).toBeLessThan(112);
                  return rgb;
                })
            : art
                .filter((shape) => shape.fill !== null)
                .map((shape) => channels(themeSymbolColor(theme, shape.fill!)));
        expect(mappedFills.length).toBeGreaterThan(0);
        if (theme === 'parchment' && kind === 'conifer')
          expect(
            mappedFills.some(([r]) => r > 180),
            'light foliage interior',
          ).toBe(true);
        if (theme === 'parchment' && kind === 'cave')
          expect(
            mappedFills.some(([r]) => r < 100),
            'dark cave opening',
          ).toBe(true);
        for (const shade of [-1, -0.37123456789, 0.6123456789, 1]) {
          const rec = recording();
          const shaded: ShadedSymbol = { ...base, shade };
          drawSymbol(rec.context, shaded, theme);
          const fills = rec.paints.filter(
            (paint) => paint.operation === 'fill',
          );
          expect(fills).toHaveLength(mappedFills.length);
          fills.forEach((paint, index) => {
            const rgb = channels(paint.colour);
            closePixel(
              rgb,
              expectedPixel([...mappedFills[index], 255] as Pixel, shade).slice(
                0,
                3,
              ),
            );
            if (theme === 'monochrome') expect(rgb[0]).toBe(rgb[1]);
            if (theme === 'monochrome') expect(rgb[1]).toBe(rgb[2]);
          });
          expect(
            rec.paints.map(({ colour: _colour, ...paint }) => paint),
          ).toEqual(
            neutral.paints.map(({ colour: _colour, ...paint }) => paint),
          );
          expect(
            rec.paints.filter((paint) => paint.operation === 'stroke'),
          ).toEqual(
            neutral.paints.filter((paint) => paint.operation === 'stroke'),
          );
        }
      }

      const overlap: ShadedSymbol[] = [
        { kind: 'conifer', x: 100, y: 100, scale: 1.35, shade: -1 },
        { kind: 'conifer', x: 100, y: 95, scale: 1.35, shade: 1 },
      ];
      const ordered = recording(),
        expectedOrder = recording();
      drawSymbols(ordered.context, overlap, theme);
      for (const symbol of [overlap[1], overlap[0]])
        drawSymbol(expectedOrder.context, symbol, theme);
      expect(ordered.paints).toEqual(expectedOrder.paints);

      const image = document.createElement('img');
      const icon = { image, width: 80, height: 40 };
      const lookup = () => icon;
      const base: ShadedSymbol = {
        kind: 'custom',
        asset: 'arrow',
        x: 100,
        y: 80,
        scale: 1.35,
        rotation: 17,
        mirror: true,
      };
      const shades = [-1, -0.37123456789, 0, 0.6123456789, 1, 0];
      const rec = recording();
      const writer = new SvgDocumentWriter(256, 128, 'Shade');
      const href = 'data:image/png;base64,iVBORw0KGgo=';
      const svg = new SvgRecordingContext(
        writer,
        (source) =>
          source === image
            ? { href, width: icon.width, height: icon.height }
            : null,
        () => null,
      );
      for (const shade of shades) {
        const shaded: ShadedSymbol = { ...base, shade };
        drawSymbol(rec.context, shaded, theme, lookup);
        drawSymbol(svg, shaded, theme, lookup);
      }
      const doc = new DOMParser().parseFromString(
        writer.finish().join(''),
        'image/svg+xml',
      );
      const uses = Array.from(doc.querySelectorAll('use'));
      expect(rec.images).toHaveLength(shades.length);
      expect(uses).toHaveLength(shades.length);
      for (const pixel of [
        [30, 120, 210, 255],
        [160, 80, 40, 128],
        [0, 0, 0, 0],
      ] as Pixel[]) {
        shades.forEach((shade, index) => {
          closePixel(
            filtered(pixel, rec.images[index].filter),
            expectedPixel(pixel, shade),
          );
          closePixel(
            svgPixel(doc, uses[index], pixel),
            expectedPixel(pixel, shade),
          );
        });
      }
      rec.images.forEach((paint) => {
        expect(paint.image).toBe(image);
        expect(paint.args).toEqual(rec.images[0].args);
        expect(paint.alpha).toBe(1);
        expect(paint.matrix).toEqual(rec.images[0].matrix);
      });
      expect(base.asset).toBe('arrow');
      expect(image.getAttribute('src')).toBeNull();
      expect(uses.map((use) => use.getAttribute('transform'))).toEqual(
        shades.map(() => uses[0].getAttribute('transform')),
      );
    }
  });
});
