import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';

describe('S8 transparent SVG gradient stops', () => {
  it('S8 SVG preserves fractional RGB transparent stops and the gradient creation transform', () => {
    const writer = new SvgDocumentWriter(512, 256, 'S8 alpha contract');
    const ctx = new SvgRecordingContext(
      writer,
      () => null,
      () => null,
    );
    ctx.translate(17, 23);
    ctx.scale(2, 3);
    const gradient = ctx.createLinearGradient(0, 32, 0, 64);
    expect(() => {
      gradient.addColorStop(0, 'rgba(128.25, 96.5, 64.75, 1)');
      gradient.addColorStop(0.5, 'rgba(128.25, 96.5, 64.75, 0.5)');
      gradient.addColorStop(1, 'rgba(128.25, 96.5, 64.75, 0)');
    }, 'valid RGBA stops must be accepted').not.toThrow();
    ctx.translate(5, 7);
    ctx.fillStyle = gradient;
    ctx.globalAlpha = 0.6 * 0.85;
    ctx.beginPath();
    ctx.rect(0, 0, 64, 64);
    ctx.fill();
    const svg = new DOMParser().parseFromString(
      writer.finish().join(''),
      'image/svg+xml',
    );
    expect(svg.querySelector('parsererror')).toBeNull();
    const path = svg.querySelector('path[fill^="url("]')!;
    expect(path).not.toBeNull();
    const id = /^url\(#([^)]+)\)$/.exec(path.getAttribute('fill')!)![1];
    const definition = svg.getElementById(id)!;
    expect(definition.localName).toBe('linearGradient');
    expect(definition.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
    expect(
      ['x1', 'y1', 'x2', 'y2'].map((key) =>
        Number(definition.getAttribute(key)),
      ),
    ).toEqual([0, 32, 0, 64]);
    const matrix = (element: Element, name: string) =>
      element
        .getAttribute(name)
        ?.match(/[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi)
        ?.map(Number);
    expect(matrix(definition, 'gradientTransform')).toEqual([
      1, 0, 0, 1, -5, -7,
    ]);
    expect(matrix(path, 'transform')).toEqual([2, 0, 0, 3, 27, 44]);
    const stops = [...definition.querySelectorAll('stop')];
    expect(
      stops.map(
        (stop) =>
          parseFloat(stop.getAttribute('offset')!) /
          (stop.getAttribute('offset')!.endsWith('%') ? 100 : 1),
      ),
    ).toEqual([0, 0.5, 1]);
    expect(
      stops.map((stop) => Number(stop.getAttribute('stop-opacity') ?? 1)),
    ).toEqual([1, 0.5, 0]);
    for (const stop of stops) {
      const match = /^rgb\(([^)]+)\)$/.exec(stop.getAttribute('stop-color')!);
      expect(
        match,
        'transparent stops preserve the same fractional colour, not transparent black',
      ).not.toBeNull();
      expect(match![1].split(/[ ,]+/).filter(Boolean).map(Number)).toEqual([
        128.25, 96.5, 64.75,
      ]);
    }
    expect(Number(path.getAttribute('opacity'))).toBeCloseTo(0.6 * 0.85, 10);
  });

  it('S8 SVG rejects invalid offsets and malformed or out-of-range stop colours without recording them', () => {
    const writer = new SvgDocumentWriter(64, 64, 'S8 invalid stops');
    const ctx = new SvgRecordingContext(
      writer,
      () => null,
      () => null,
    );
    const gradient = ctx.createLinearGradient(0, 0, 0, 64);
    for (const offset of [NaN, Infinity, -Infinity, -0.01, 1.01])
      expect(() => gradient.addColorStop(offset, '#806040')).toThrow();
    for (const color of [
      'red',
      '#123',
      '#12345678',
      'transparent',
      'url(#paint)',
      'rgba(256, 0, 0, 1)',
      'rgba(-1, 0, 0, 1)',
      'rgba(0, 256, 0, 1)',
      'rgba(0, 0, -1, 1)',
      'rgba(0, 0, 0, 1.01)',
      'rgba(0, 0, 0, -0.01)',
      'rgba(NaN, 0, 0, 1)',
      'rgba(0, Infinity, 0, 1)',
      'rgba(0, 0, 0)',
      'rgba(0, 0, 0, 0.5) trailing',
      'rgba(10%, 0, 0, 1)',
    ])
      expect(() => gradient.addColorStop(0.5, color), color).toThrow();
    gradient.addColorStop(0, '#806040');
    gradient.addColorStop(1, '#112233');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.rect(0, 0, 64, 64);
    ctx.fill();
    const svg = new DOMParser().parseFromString(
      writer.finish().join(''),
      'image/svg+xml',
    );
    expect(
      [...svg.querySelectorAll('stop')].map((stop) =>
        stop.getAttribute('stop-color'),
      ),
    ).toEqual(['#806040', '#112233']);
  });
});
