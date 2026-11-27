import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';

function gradient(ctx: SvgRecordingContext, axis: number[]): CanvasGradient {
  const factory: unknown = Reflect.get(ctx, 'createLinearGradient');
  expect(typeof factory, 'SVG exposes the native gradient drawing contract').toBe('function');
  return Reflect.apply(factory as (...coordinates: number[]) => CanvasGradient, ctx, axis);
}

function referencedGradient(svg: Document, path: Element, attribute: 'fill' | 'stroke'): Element {
  const reference = /^url\(#([^)]+)\)$/.exec(path.getAttribute(attribute) ?? '');
  expect(reference, `${attribute} is vector gradient paint`).not.toBeNull();
  const definition = svg.getElementById(reference![1]);
  expect(definition?.localName).toBe('linearGradient');
  return definition!;
}

describe('W4 SVG linear-gradient contract', () => {
  it('W4 records distinct user-space fill and bank gradients with transforms stops and scoped opacity', () => {
    const writer = new SvgDocumentWriter(512, 256, 'Wet mouth vector contract');
    const ctx = new SvgRecordingContext(writer, () => null, () => null);
    ctx.translate(17, 23);
    ctx.scale(2, 3);
    const axis = [100.125, 40.25, 132.125, 40.25];
    const water = gradient(ctx, axis), banks = gradient(ctx, axis);
    water.addColorStop(0, '#4f8fc0');
    water.addColorStop(1, '#1f4e79');
    banks.addColorStop(0, '#231f20');
    banks.addColorStop(1, '#1f4e79');
    ctx.fillStyle = water;
    ctx.strokeStyle = banks;
    ctx.globalAlpha = 0.75;
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.moveTo(100.125, 40.25);
    ctx.lineTo(132.125, 40.25);
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(100.125, 38.25);
    ctx.lineTo(132.125, 32.25);
    ctx.lineTo(132.125, 48.25);
    ctx.closePath();
    ctx.fill();
    const svg = new DOMParser().parseFromString(writer.finish().join(''), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    const stroke = svg.querySelector('path[stroke^="url("]')!;
    const fill = svg.querySelector('path[fill^="url("]')!;
    expect(stroke).not.toBeNull();
    expect(fill).not.toBeNull();
    const strokeGradient = referencedGradient(svg, stroke, 'stroke');
    const fillGradient = referencedGradient(svg, fill, 'fill');
    expect(strokeGradient.id).not.toBe(fillGradient.id);
    expect(new Set([...svg.querySelectorAll('[id]')].map((element) => element.id)).size)
      .toBe(svg.querySelectorAll('[id]').length);
    for (const [definition, colours] of [
      [strokeGradient, ['#231f20', '#1f4e79']],
      [fillGradient, ['#4f8fc0', '#1f4e79']],
    ] as const) {
      expect(definition.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
      expect(['x1', 'y1', 'x2', 'y2'].map((name) => Number(definition.getAttribute(name)))).toEqual(axis);
      const stops = [...definition.querySelectorAll('stop')];
      expect(stops.map((stop) => stop.getAttribute('stop-color'))).toEqual(colours);
      expect(stops.map((stop) => {
        const offset = stop.getAttribute('offset')!;
        return parseFloat(offset) / (offset.endsWith('%') ? 100 : 1);
      })).toEqual([0, 1]);
    }
    for (const path of [stroke, fill]) {
      const matrix = /^matrix\(([^)]+)\)$/.exec(path.getAttribute('transform') ?? '');
      expect(matrix).not.toBeNull();
      expect(matrix![1].trim().split(/[ ,]+/).map(Number)).toEqual([2, 0, 0, 3, 17, 23]);
    }
    expect(Number(stroke.getAttribute('opacity'))).toBe(0.25);
    expect(Number(fill.getAttribute('opacity'))).toBe(0.75);
    expect(svg.querySelector('image')).toBeNull();
  });
});
