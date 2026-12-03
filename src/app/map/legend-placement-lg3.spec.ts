import {
  layoutLegend,
  type LegendLayout,
  type LegendTextMeasure,
} from './legend-layout';
import type { MapLegend } from './map-legend';

const measure: LegendTextMeasure = (text, font) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  const width = (text.length * size) / 2;
  return {
    width,
    left: size / 10,
    right: width,
    ascent: size * 0.75,
    descent: size / 4,
  };
};
// The optional third argument is the approved bounded-layout API.
const bounded: (
  legend: MapLegend,
  metrics: LegendTextMeasure,
  map?: { width: number; height: number },
) => LegendLayout & { x?: number; y?: number } = layoutLegend;

describe('LG3 fitted legend placement', () => {
  it('LG3 bounded layout clamps fitted axes inclusively without changing layout or input', () => {
    const legend: MapLegend = {
      visible: true,
      style: 'torn',
      title: 'The northern realm',
      titleFont: 'serif',
      x: 0,
      y: 0,
      width: 180,
      height: 160,
      columns: 'auto',
      entries: [
        { kind: 'conifer', label: 'Forests' },
        { kind: 'city', label: 'Cities' },
        { kind: 'dot', label: 'Waypoints' },
      ],
    };
    const origin = layoutLegend(legend, measure);
    const map = { width: origin.width + 175.5, height: origin.height + 125.25 };
    for (const anchor of [
      { x: 17.25, y: 23.5 },
      { x: -40, y: -70 },
      { x: map.width, y: map.height },
      { x: 175.5, y: 125.25 },
      { x: -10, y: map.height },
      { x: map.width, y: -10 },
    ]) {
      for (const bounds of [
        map,
        { ...map, width: origin.width - 1 },
        { ...map, height: origin.height - 1 },
        { width: origin.width - 1, height: origin.height - 1 },
      ]) {
        const input = { ...legend, ...anchor };
        const before = structuredClone(input);
        const x = Math.max(
          0,
          Math.min(anchor.x, Math.max(0, bounds.width - origin.width)),
        );
        const y = Math.max(
          0,
          Math.min(anchor.y, Math.max(0, bounds.height - origin.height)),
        );
        const actual = bounded(input, measure, bounds);
        expect.soft({ x: actual.x, y: actual.y }).toEqual({ x, y });
        expect
          .soft([
            actual.width,
            actual.height,
            actual.minWidth,
            actual.minHeight,
          ])
          .toEqual([
            origin.width,
            origin.height,
            origin.minWidth,
            origin.minHeight,
          ]);
        expect.soft(actual.title).toEqual({
          ...origin.title,
          x: expect.closeTo(origin.title.x + x, 8),
          y: expect.closeTo(origin.title.y + y, 8),
        });
        expect.soft(actual.rows).toEqual(
          origin.rows.map((row) => ({
            text: {
              ...row.text,
              x: expect.closeTo(row.text.x + x, 8),
              y: expect.closeTo(row.text.y + y, 8),
            },
            icon: {
              ...row.icon,
              x: expect.closeTo(row.icon.x + x, 8),
              y: expect.closeTo(row.icon.y + y, 8),
            },
          })),
        );
        expect(input).toEqual(before);
        const unbounded = layoutLegend(input, measure);
        expect(unbounded.title.x).toBeCloseTo(origin.title.x + anchor.x);
        expect(unbounded.title.y).toBeCloseTo(origin.title.y + anchor.y);
      }
    }
  });
});
