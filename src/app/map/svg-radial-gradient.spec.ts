import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';

function recorder() {
  const writer = new SvgDocumentWriter(512, 256, 'S10 radial paint');
  const ctx = new SvgRecordingContext(
    writer,
    () => null,
    () => null,
  );
  return {
    ctx,
    finish: () => {
      const svg = new DOMParser().parseFromString(
        writer.finish().join(''),
        'image/svg+xml',
      );
      expect(svg.querySelector('parsererror')).toBeNull();
      return svg;
    },
  };
}

function radial(
  ctx: SvgRecordingContext,
  ...circles: [number, number, number, number, number, number]
): CanvasGradient {
  const capable: SvgRecordingContext &
    Partial<Pick<CanvasRenderingContext2D, 'createRadialGradient'>> = ctx;
  expect(
    typeof capable.createRadialGradient,
    'SVG supports the concentric radial paint used by mist',
  ).toBe('function');
  if (!capable.createRadialGradient)
    throw new Error('Missing radial paint capability');
  return capable.createRadialGradient(...circles);
}

function fill(ctx: SvgRecordingContext, paint: CanvasGradient): void {
  ctx.fillStyle = paint;
  ctx.beginPath();
  ctx.rect(0, 0, 1, 1);
  ctx.fill();
}

function definition(svg: Document, path: Element): Element {
  const id = /^url\(#([^)]+)\)$/.exec(path.getAttribute('fill') ?? '')?.[1];
  expect(id, 'paint references a definition').toBeDefined();
  const found = svg.getElementById(id!);
  expect(found, 'referenced radial definition exists').not.toBeNull();
  expect(found!.localName).toBe('radialGradient');
  return found!;
}

describe('S10 SVG radial paint', () => {
  it('S10 radial SVG preserves fractional tint stop alpha and independent drawing alpha', () => {
    const rec = recorder();
    const paint = radial(rec.ctx, 0.5, 0.5, 0, 0.5, 0.5, 0.5);
    paint.addColorStop(1, 'rgba(128.25, 96.5, 64.75, 0)');
    paint.addColorStop(0, 'rgba(128.25, 96.5, 64.75, 1)');
    paint.addColorStop(0.6, 'rgba(128.25, 96.5, 64.75, 0.3)');
    rec.ctx.globalAlpha = 0.6 * 0.3;
    fill(rec.ctx, paint);
    const svg = rec.finish();
    const path = svg.querySelector('path')!;
    expect(path).not.toBeNull();
    const gradient = definition(svg, path);
    expect(gradient.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
    expect(
      ['cx', 'cy', 'r'].map((key) => Number(gradient.getAttribute(key))),
    ).toEqual([0.5, 0.5, 0.5]);
    expect(gradient.getAttribute('fr') ?? '0').toBe('0');
    const stops = [...gradient.querySelectorAll('stop')];
    expect(stops.map((stop) => Number(stop.getAttribute('offset')))).toEqual([
      0, 0.6, 1,
    ]);
    expect(
      stops.map((stop) => Number(stop.getAttribute('stop-opacity') ?? 1)),
    ).toEqual([1, 0.3, 0]);
    for (const stop of stops) {
      const color = /^rgb\(([^)]+)\)$/.exec(
        stop.getAttribute('stop-color') ?? '',
      );
      expect(
        color,
        'even transparent stops retain the tinted RGB',
      ).not.toBeNull();
      expect(color![1].split(',').map(Number)).toEqual([128.25, 96.5, 64.75]);
    }
    expect(Number(path.getAttribute('opacity'))).toBeCloseTo(0.6 * 0.3, 10);
  });

  it('S10 radial SVG anchors a created gradient when the paint transform changes', () => {
    const rec = recorder();
    rec.ctx.translate(17, 23);
    rec.ctx.scale(2, 3);
    const paint = radial(rec.ctx, 0.5, 0.5, 0, 0.5, 0.5, 0.5);
    paint.addColorStop(0, '#806040');
    paint.addColorStop(1, 'rgba(128, 96, 64, 0)');
    rec.ctx.translate(5, 7);
    fill(rec.ctx, paint);
    const svg = rec.finish();
    const path = svg.querySelector('path')!;
    const gradient = definition(svg, path);
    const numbers = (element: Element, attribute: string) =>
      element
        .getAttribute(attribute)
        ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
        ?.map(Number);
    expect(numbers(path, 'transform')).toEqual([2, 0, 0, 3, 27, 44]);
    expect(numbers(gradient, 'gradientTransform')).toEqual([
      1, 0, 0, 1, -5, -7,
    ]);
  });

  it('S10 repeated local radial paints reuse definitions without conflating tint or relative transforms', () => {
    const rec = recorder();
    for (const [x, color, shift] of [
      [10, '#806040', 0],
      [100, '#806040', 0],
      [200, '#408060', 0],
      [300, '#806040', 2],
    ] as const) {
      rec.ctx.save();
      rec.ctx.translate(x, 20);
      rec.ctx.rotate(Math.PI / 7);
      rec.ctx.scale(-42, 9);
      const paint = radial(rec.ctx, 0.5, 0.5, 0, 0.5, 0.5, 0.5);
      paint.addColorStop(0, color);
      paint.addColorStop(1, 'rgba(128, 96, 64, 0)');
      rec.ctx.translate(shift, 0);
      fill(rec.ctx, paint);
      rec.ctx.restore();
    }
    const svg = rec.finish();
    const paths = [...svg.querySelectorAll('path')];
    expect(paths).toHaveLength(4);
    const definitions = paths.map((path) => definition(svg, path));
    expect(definitions[1]).toBe(definitions[0]);
    expect(definitions[2]).not.toBe(definitions[0]);
    expect(definitions[3]).not.toBe(definitions[0]);
    expect(
      definitions[0].hasAttribute('gradientTransform'),
      'matching transforms need no residual matrix',
    ).toBe(false);
    expect(definitions[2].hasAttribute('gradientTransform')).toBe(false);
    expect(definitions[3].getAttribute('gradientTransform')).toBeTruthy();
  });

  it('S10 radial SVG rejects unsupported circles and invalid stops before recording paint', () => {
    const rec = recorder();
    // Establish the capability before checking errors: a missing method is not validation evidence.
    const paint = radial(rec.ctx, 0.5, 0.5, 0, 0.5, 0.5, 0.5);
    for (const circles of [
      [NaN, 0, 0, 0, 0, 1],
      [0, 0, 0, Infinity, 0, 1],
      [0, 0, 0, 0, 0, -1],
      [0, 0, 0, 0, 0, 0],
      [0, 0, 0.1, 0, 0, 1],
      [0, 0, 0, 1, 0, 1],
    ] satisfies [number, number, number, number, number, number][])
      expect(
        () => radial(rec.ctx, ...circles),
        JSON.stringify(circles),
      ).toThrow();
    for (const offset of [NaN, Infinity, -0.01, 1.01])
      expect(() => paint.addColorStop(offset, '#806040')).toThrow();
    for (const color of [
      'transparent',
      '#123',
      'rgba(256,0,0,1)',
      'rgba(0,0,0,-0.1)',
      'rgba(NaN,0,0,1)',
      'url(#other)',
    ])
      expect(() => paint.addColorStop(0.5, color), color).toThrow();
    paint.addColorStop(0, '#806040');
    paint.addColorStop(1, 'rgba(128,96,64,0)');
    fill(rec.ctx, paint);
    const svg = rec.finish();
    expect([
      ...definition(svg, svg.querySelector('path')!).querySelectorAll('stop'),
    ]).toHaveLength(2);
  });
});
