import {
  layoutLegend as measuredLegend,
  type LegendLayout,
  type LegendTextMeasure,
} from './legend-layout';
import { MAX_LEGEND_ENTRIES, type MapLegend } from './map-legend';

type Lg2Legend = MapLegend & {
  columns?: 'auto' | 1 | 2 | 3 | 4;
  titleSize?: number;
  entrySize?: number;
};
const layoutLegend = (
  value: Lg2Legend,
  metrics: LegendTextMeasure,
): LegendLayout => measuredLegend(value, metrics);
const measure: LegendTextMeasure = (text, font) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  const width = text.length * size * 0.55;
  return {
    width,
    left: size * 0.1,
    right: width + size * 0.2,
    ascent: text.startsWith('Tall') ? size * 6 : size * 0.75,
    descent: size * 0.25,
  };
};
function legend(
  labels = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'],
): Lg2Legend {
  return {
    visible: true,
    style: 'aged',
    title: 'Places',
    titleFont: 'serif',
    x: -20,
    y: 12,
    width: 1,
    height: 1,
    entries: labels.map((label, index) => ({
      kind: index % 2 ? 'city' : 'conifer',
      label,
    })),
  };
}
function groups(layout: LegendLayout): number[][] {
  const columns = new Map<number, number[]>();
  layout.rows.forEach((row, index) => {
    const x = row.icon.x;
    if (!columns.has(x)) columns.set(x, []);
    columns.get(x)!.push(index);
  });
  return [...columns.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, rows]) => rows);
}
function fits(
  value: Lg2Legend,
  layout: LegendLayout,
  columns = groups(layout),
): void {
  for (const run of [layout.title, ...layout.rows.map((row) => row.text)]) {
    const ink = measure(run.text, run.font);
    expect(run.x - ink.left).toBeGreaterThanOrEqual(value.x - 1e-8);
    expect(run.x + ink.right).toBeLessThanOrEqual(
      value.x + layout.width + 1e-8,
    );
    expect(run.y - ink.ascent).toBeGreaterThanOrEqual(value.y - 1e-8);
    expect(run.y + ink.descent).toBeLessThanOrEqual(
      value.y + layout.height + 1e-8,
    );
  }
  for (const column of columns) {
    column.forEach((index, position) => {
      const row = layout.rows[index];
      expect(row.text.text).toBe(value.entries[index].label);
      expect(row.text.x).toBeGreaterThan(row.icon.x);
      if (position) {
        const previous = layout.rows[column[position - 1]].text;
        expect(
          row.text.y - measure(row.text.text, row.text.font).ascent,
        ).toBeGreaterThan(
          previous.y + measure(previous.text, previous.font).descent,
        );
        expect(row.icon.y).toBeGreaterThan(
          layout.rows[column[position - 1]].icon.y,
        );
      }
    });
  }
  for (let index = 1; index < columns.length; index++) {
    const leftInk = Math.max(
      ...columns[index - 1].map((row) => {
        const text = layout.rows[row].text;
        return text.x + measure(text.text, text.font).right;
      }),
    );
    const rightIcon = Math.min(
      ...columns[index].map((row) => layout.rows[row].icon.x),
    );
    expect(rightIcon).toBeGreaterThan(leftInk);
  }
}

describe('LG2 public measured layout', () => {
  it('LG2 fixed columns balance consecutive icon-label pairs with extra rows on the left', () => {
    const value = legend([
      'Tall first',
      'Two',
      'Three',
      'Four',
      'Tall fifth',
      'Six',
      'Seven',
    ]);
    value.title = 'A wide overhanging title for the complete panel';
    const expected = [
      [[0, 1, 2, 3, 4, 5, 6]],
      [
        [0, 1, 2, 3],
        [4, 5, 6],
      ],
      [
        [0, 1, 2],
        [3, 4],
        [5, 6],
      ],
      [[0, 1], [2, 3], [4, 5], [6]],
    ];
    for (const columns of [1, 2, 3, 4] as const) {
      const input = { ...value, columns };
      const layout = layoutLegend(input, measure);
      expect.soft(groups(layout)).toEqual(expected[columns - 1]);
      fits(input, layout);
    }
  });

  it('LG2 fixed columns omit unused columns and empty legends still fit their title', () => {
    const few = { ...legend(['One', 'Two']), columns: 4 as const };
    const layout = layoutLegend(few, measure);
    expect(groups(layout)).toEqual([[0], [1]]);
    expect(layout).toEqual(layoutLegend({ ...few, columns: 2 }, measure));
    fits(few, layout);
    for (const columns of ['auto', 1, 2, 3, 4] as const) {
      const empty = { ...legend([]), title: 'The empty legend title', columns };
      const result = layoutLegend(empty, measure);
      expect(result.title.text).toBe(empty.title);
      expect(result.rows).toEqual([]);
      fits(empty, result);
    }
  });

  it('LG2 Auto greedily packs unequal measured rows without changing requested dimensions', () => {
    const value = legend(['One', 'Two', 'Three', 'Tall fourth', 'Five']);
    const capacity = layoutLegend(
      legend(['Tall fourth', 'Five']),
      measure,
    ).height;
    const input = { ...value, columns: 'auto' as const, height: capacity };
    const before = structuredClone(input);
    const layout = layoutLegend(input, measure);
    expect(layout.height).toBe(capacity);
    expect(groups(layout)).toEqual([
      [0, 1, 2],
      [3, 4],
    ]);
    fits(input, layout);
    expect(input).toEqual(before);
  });

  it('LG2 Auto supports fifty one-row columns and releases width when height increases', () => {
    const value = legend(
      Array.from(
        { length: MAX_LEGEND_ENTRIES },
        (_, index) => `Place ${index}`,
      ),
    );
    const floor = Math.max(
      ...value.entries.map(
        (entry) =>
          layoutLegend({ ...value, columns: 'auto', entries: [entry] }, measure)
            .height,
      ),
    );
    const input = { ...value, columns: 'auto' as const, height: floor };
    const before = structuredClone(input);
    const short = layoutLegend(input, measure);
    expect(short.height).toBe(floor);
    expect(groups(short)).toHaveLength(value.entries.length);
    fits(input, short);
    const fullHeight = layoutLegend(value, measure).height;
    const taller = { ...input, height: fullHeight };
    const tall = layoutLegend(taller, measure);
    expect(groups(tall)).toHaveLength(1);
    expect(tall.width).toBeLessThan(short.width);
    expect(tall.height).toBe(fullHeight);
    expect(input).toEqual(before);
    expect(taller.width).toBe(value.width);
    const below = layoutLegend({ ...input, height: floor / 2 }, measure);
    expect(below.height).toBe(floor);
  });

  it('LG2 lettering sizes are independent and entry size scales ordinary and compact symbol ink', () => {
    const value = legend(['Cities', 'Waypoints']);
    value.entries[1].kind = 'dot';
    const base = layoutLegend(value, measure);
    const explicit = layoutLegend(
      { ...value, columns: 1, titleSize: 30, entrySize: 22 },
      measure,
    );
    expect(explicit).toEqual(base);
    const title = layoutLegend({ ...value, titleSize: 60 }, measure);
    expect(title.title.font).toContain('60px');
    expect(title.rows.map((row) => [row.text.font, row.icon.scale])).toEqual(
      base.rows.map((row) => [row.text.font, row.icon.scale]),
    );
    const entries = layoutLegend({ ...value, entrySize: 44 }, measure);
    expect(entries.title.font).toBe(base.title.font);
    entries.rows.forEach((row, index) => {
      expect(row.text.font).toContain('44px');
      expect(row.icon.scale).toBeGreaterThan(base.rows[index].icon.scale);
      expect(row.icon.scale / base.rows[index].icon.scale).toBeCloseTo(2, 8);
    });
    fits({ ...value, entrySize: 44 }, entries, [[0, 1]]);
  });
});
