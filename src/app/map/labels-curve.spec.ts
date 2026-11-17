import {
  MAX_LABEL_CURVE,
  MIN_LABEL_CURVE,
  copyPlacedLabel,
  labelCurve,
  normalizeLabelCurve,
  type PlacedLabel,
} from './labels';

/**
 * C1: the label curve model helpers. Curved labels are built through an unknown cast, because the
 * optional `curve` field is not part of PlacedLabel until this slice (an object literal with it would
 * not type-check at base).
 */

const BASE_KEYS = ['text', 'x', 'y', 'size', 'font', 'bold', 'italic', 'color', 'halo', 'letterSpacing'];

function lab(extra: Record<string, unknown> = {}): PlacedLabel {
  return {
    text: 'Northmere',
    x: 120,
    y: 80,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 2,
    ...extra,
  } as unknown as PlacedLabel;
}

describe('normalizeLabelCurve', () => {
  it('rounds numbers and numeric strings to whole degrees', () => {
    expect(normalizeLabelCurve('45', 7)).toBe(45);
    expect(normalizeLabelCurve(-45.6, 7)).toBe(-46);
    expect(normalizeLabelCurve(12.4, 7)).toBe(12);
    expect(normalizeLabelCurve(' 90 ', 7)).toBe(90);
    expect(normalizeLabelCurve(MAX_LABEL_CURVE, 7)).toBe(MAX_LABEL_CURVE);
    expect(normalizeLabelCurve(MIN_LABEL_CURVE, 7)).toBe(MIN_LABEL_CURVE);
  });

  it('clamps into the allowed range', () => {
    expect(normalizeLabelCurve(500, 7)).toBe(MAX_LABEL_CURVE);
    expect(normalizeLabelCurve(-999, 7)).toBe(MIN_LABEL_CURVE);
    expect(normalizeLabelCurve('180.4', 7)).toBe(MAX_LABEL_CURVE);
    expect(normalizeLabelCurve('-180.4', 7)).toBe(MIN_LABEL_CURVE);
  });

  it('returns the previous value for unusable input', () => {
    const unusable: unknown[] = ['', '   ', 'abc', null, undefined, NaN, Infinity, -Infinity, {}, [], true, false];
    for (const input of unusable) {
      expect(normalizeLabelCurve(input, 33), String(input)).toBe(33);
    }
  });

  it('returns a positive zero, never negative zero', () => {
    expect(Object.is(normalizeLabelCurve(-0.4, 7), 0)).toBe(true);
    expect(Object.is(normalizeLabelCurve('-0', 7), 0)).toBe(true);
    expect(Object.is(normalizeLabelCurve(0, 7), 0)).toBe(true);
  });
});

describe('labelCurve', () => {
  it('returns a finite curve unchanged, fractions included', () => {
    expect(labelCurve(lab({ curve: 90 }))).toBe(90);
    expect(labelCurve(lab({ curve: -12.5 }))).toBe(-12.5);
    expect(labelCurve(lab({ curve: 180 }))).toBe(180);
  });

  it('clamps an out-of-range curve into the allowed range', () => {
    expect(labelCurve(lab({ curve: 500 }))).toBe(MAX_LABEL_CURVE);
    expect(labelCurve(lab({ curve: -500 }))).toBe(MIN_LABEL_CURVE);
  });

  it('returns 0 for an absent, non-number, non-finite or negative-zero curve', () => {
    const straight: unknown[] = [undefined, null, '90', true, {}, NaN, Infinity, -Infinity, 0];
    expect(labelCurve(lab())).toBe(0);
    for (const curve of straight) {
      expect(labelCurve(lab({ curve })), String(curve)).toBe(0);
    }
    expect(Object.is(labelCurve(lab({ curve: -0 })), 0)).toBe(true);
  });
});

describe('copyPlacedLabel', () => {
  it('copies a straight label with exactly the ten keys, in order', () => {
    const copy = copyPlacedLabel(lab());
    expect(Object.keys(copy)).toEqual(BASE_KEYS);
    expect(copy).toEqual(lab());
  });

  it('leaves the curve key out for 0, -0, NaN and a non-number', () => {
    for (const curve of [0, -0, NaN, Infinity, '45', null, undefined]) {
      expect(Object.keys(copyPlacedLabel(lab({ curve }))), String(curve)).toEqual(BASE_KEYS);
    }
  });

  it('writes a non-zero curve as the eleventh key with the stored value', () => {
    for (const curve of [90, -180, 180, 12.5, -0.25]) {
      const copy = copyPlacedLabel(lab({ curve }));
      expect(Object.keys(copy), String(curve)).toEqual([...BASE_KEYS, 'curve']);
      expect((copy as unknown as { curve: number }).curve).toBe(curve);
    }
  });

  it('returns a new object and drops runtime-only properties', () => {
    const source = lab({ curve: 45, selected: true, cache: [1] });
    const copy = copyPlacedLabel(source);
    expect(copy).not.toBe(source);
    expect(Object.keys(copy)).toEqual([...BASE_KEYS, 'curve']);
    (copy as unknown as { curve: number }).curve = 10;
    expect(labelCurve(source)).toBe(45);
  });
});
