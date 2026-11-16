import { LABEL_LINE_HEIGHT, hitTestLabel, labelBounds } from './label-geometry';
import { LABEL_HIT_TOLERANCE_PX, type PlacedLabel } from './labels';

function label(overrides: Partial<PlacedLabel> = {}): PlacedLabel {
  return {
    text: 'Northmere',
    x: 400,
    y: 300,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...overrides,
  };
}

const FONTS: PlacedLabel['font'][] = ['serif', 'sans'];

describe('LABEL_LINE_HEIGHT', () => {
  it('is between 1 and 1.5', () => {
    expect(LABEL_LINE_HEIGHT).toBeGreaterThanOrEqual(1);
    expect(LABEL_LINE_HEIGHT).toBeLessThanOrEqual(1.5);
  });
});

describe('labelBounds', () => {
  it('is deterministic', () => {
    expect(labelBounds(label())).toEqual(labelBounds(label()));
  });

  it('is centred on the anchor', () => {
    for (const font of FONTS) {
      for (const l of [label({ font }), label({ font, x: 123.456, y: 7.89, size: 17.5, letterSpacing: 3 })]) {
        const b = labelBounds(l);
        expect(Math.abs(b.left + b.width / 2 - l.x)).toBeLessThan(1e-9);
        expect(Math.abs(b.top + b.height / 2 - l.y)).toBeLessThan(1e-9);
      }
    }
  });

  it('is as high as the size times the line height', () => {
    for (const size of [8, 12.5, 32, 256]) {
      expect(labelBounds(label({ size })).height).toBeCloseTo(size * LABEL_LINE_HEIGHT, 9);
    }
  });

  it('doubles its width when the size doubles and the letter spacing is 0', () => {
    for (const font of FONTS) {
      for (const bold of [false, true]) {
        const a = labelBounds(label({ font, bold, size: 20 })).width;
        const b = labelBounds(label({ font, bold, size: 40 })).width;
        expect(b).toBeCloseTo(2 * a, 9);
      }
    }
  });

  it('gets wider with every appended character', () => {
    for (const font of FONTS) {
      let previous = labelBounds(label({ font, text: 'N' })).width;
      for (const text of ['No', 'Nor', 'Nort', 'North', 'Northm', 'Northme', 'Northmer', 'Northmere']) {
        const width = labelBounds(label({ font, text })).width;
        expect(width, `${font} ${text}`).toBeGreaterThan(previous);
        previous = width;
      }
    }
  });

  it('is at least as wide when bold', () => {
    for (const font of FONTS) {
      const regular = labelBounds(label({ font, bold: false })).width;
      const bold = labelBounds(label({ font, bold: true })).width;
      expect(bold).toBeGreaterThanOrEqual(regular);
    }
  });

  it('is not affected by italic', () => {
    for (const font of FONTS) {
      for (const bold of [false, true]) {
        const upright = labelBounds(label({ font, bold, italic: false }));
        const slanted = labelBounds(label({ font, bold, italic: true }));
        expect(slanted).toEqual(upright);
      }
    }
  });

  it('adds the letter spacing once per code point', () => {
    const text = 'a😀b';
    const base = labelBounds(label({ text, letterSpacing: 0 })).width;
    expect(labelBounds(label({ text, letterSpacing: 5 })).width).toBeCloseTo(base + 5 * 3, 9);
    expect(labelBounds(label({ text: 'Northmere', letterSpacing: 2 })).width).toBeCloseTo(
      labelBounds(label({ text: 'Northmere' })).width + 2 * 9,
      9,
    );
  });

  it('does not change the height with letter spacing', () => {
    expect(labelBounds(label({ letterSpacing: 30 })).height).toBe(labelBounds(label()).height);
  });

  it('stays finite and positive for the smallest and the largest valid labels', () => {
    const extremes = [
      label({ text: 'a', size: 8 }),
      label({ text: 'a', size: 8, font: 'sans' }),
      label({ text: 'W'.repeat(100), size: 256, bold: true, letterSpacing: 64 }),
      label({ text: '😀'.repeat(50), size: 256, font: 'sans', letterSpacing: 64 }),
      label({ text: ' A ', size: 12.5 }),
    ];
    for (const l of extremes) {
      const b = labelBounds(l);
      for (const v of [b.left, b.top, b.width, b.height]) expect(Number.isFinite(v)).toBe(true);
      expect(b.width).toBeGreaterThan(0);
      expect(b.height).toBeGreaterThan(0);
    }
  });

  it('does not change the label in labelBounds', () => {
    const l = label({ letterSpacing: 2 });
    const copy = JSON.parse(JSON.stringify(l)) as PlacedLabel;
    labelBounds(l);
    expect(l).toEqual(copy);
  });
});

describe('hitTestLabel', () => {
  const tol = LABEL_HIT_TOLERANCE_PX;
  const l = label();
  const b = labelBounds(l);
  const right = b.left + b.width;
  const bottom = b.top + b.height;

  it('hits a point at the label centre', () => {
    expect(hitTestLabel([l], { x: l.x, y: l.y }, 1)).toBe(0);
  });

  it('hits points on the box corners', () => {
    expect(hitTestLabel([l], { x: b.left, y: b.top }, 1)).toBe(0);
    expect(hitTestLabel([l], { x: right, y: bottom }, 1)).toBe(0);
  });

  it('returns -1 for an empty list', () => {
    expect(hitTestLabel([], { x: 0, y: 0 }, 1)).toBe(-1);
  });

  it('returns -1 for a point far from every label', () => {
    expect(hitTestLabel([l], { x: 5, y: 5 }, 1)).toBe(-1);
    expect(hitTestLabel([l], { x: l.x, y: b.top - 50 }, 1)).toBe(-1);
  });

  it('grows the box by 4 map units on every side at view scale 1', () => {
    expect(tol).toBe(4);
    expect(hitTestLabel([l], { x: right + 3.99, y: l.y }, 1)).toBe(0);
    expect(hitTestLabel([l], { x: right + 4.01, y: l.y }, 1)).toBe(-1);
    expect(hitTestLabel([l], { x: b.left - 3.99, y: l.y }, 1)).toBe(0);
    expect(hitTestLabel([l], { x: b.left - 4.01, y: l.y }, 1)).toBe(-1);
    expect(hitTestLabel([l], { x: l.x, y: b.top - 3.99 }, 1)).toBe(0);
    expect(hitTestLabel([l], { x: l.x, y: b.top - 4.01 }, 1)).toBe(-1);
    expect(hitTestLabel([l], { x: l.x, y: bottom + 3.99 }, 1)).toBe(0);
    expect(hitTestLabel([l], { x: l.x, y: bottom + 4.01 }, 1)).toBe(-1);
  });

  it('converts the tolerance through the view scale when zoomed in', () => {
    expect(hitTestLabel([l], { x: right + 1.99, y: l.y }, 2)).toBe(0);
    expect(hitTestLabel([l], { x: right + 2.01, y: l.y }, 2)).toBe(-1);
    expect(hitTestLabel([l], { x: right + 0.99, y: l.y }, 4)).toBe(0);
    expect(hitTestLabel([l], { x: right + 1.01, y: l.y }, 4)).toBe(-1);
  });

  it('converts the tolerance through the view scale when zoomed out', () => {
    expect(hitTestLabel([l], { x: right + 7.99, y: l.y }, 0.5)).toBe(0);
    expect(hitTestLabel([l], { x: right + 8.01, y: l.y }, 0.5)).toBe(-1);
  });

  it('lets the later label win where two overlap', () => {
    const first = label({ text: 'First' });
    const second = label({ text: 'Second' });
    expect(hitTestLabel([first, second], { x: 400, y: 300 }, 1)).toBe(1);
    expect(hitTestLabel([second, first], { x: 400, y: 300 }, 1)).toBe(1);
  });

  it('finds the lower label where the later one does not reach', () => {
    const wide = label({ text: 'A very long label name', x: 400, y: 300 });
    const small = label({ text: 'Hi', x: 400, y: 300, size: 8 });
    const edge = labelBounds(wide);
    const p = { x: edge.left + 1, y: 300 };
    expect(hitTestLabel([wide, small], p, 1)).toBe(0);
    expect(hitTestLabel([wide, small], { x: 400, y: 300 }, 1)).toBe(1);
  });

  it('returns the index in the original list', () => {
    const far = label({ x: 1500, y: 1500, text: 'Far' });
    expect(hitTestLabel([far, l, far], { x: l.x, y: l.y }, 1)).toBe(1);
    expect(hitTestLabel([far, far, l], { x: l.x, y: l.y }, 1)).toBe(2);
  });

  it('returns -1 for a point with a non-finite coordinate', () => {
    for (const p of [
      { x: NaN, y: l.y },
      { x: l.x, y: NaN },
      { x: Infinity, y: l.y },
      { x: l.x, y: -Infinity },
    ]) {
      expect(hitTestLabel([l], p, 1)).toBe(-1);
    }
  });

  it('returns -1 for a view scale that is not finite or not above 0', () => {
    for (const s of [0, -1, NaN, Infinity, -Infinity]) {
      expect(hitTestLabel([l], { x: l.x, y: l.y }, s), String(s)).toBe(-1);
    }
  });

  it('does not change the labels in hitTestLabel', () => {
    const labels = [label(), label({ x: 900 })];
    const copy = JSON.parse(JSON.stringify(labels)) as PlacedLabel[];
    hitTestLabel(labels, { x: 400, y: 300 }, 1);
    expect(labels).toEqual(copy);
  });
});
