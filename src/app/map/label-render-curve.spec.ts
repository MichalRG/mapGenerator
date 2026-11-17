import { labelArc, labelBounds, type LabelArc } from './label-geometry';
import { drawLabel, drawLabels, LABEL_HALO_WIDTH_RATIO, type LabelContext } from './label-render';
import { labelColorEntry, labelCssFont, type PlacedLabel } from './labels';

/**
 * C1: curved drawing. A label with a curve (whole degrees, not 0) is drawn one code point at a time
 * along its circular arc: for each glyph the context is saved, translated to the arc point, rotated by
 * the tangent angle and restored, with every halo stroke before the first fill. The recording fake
 * tracks translate and rotate inside save/restore frames, so a test reads where and how each glyph
 * was drawn. The fake provides measureText, translate and rotate explicitly (jsdom has no canvas).
 * Curved labels are built through an unknown cast, because PlacedLabel has no curve field at base.
 *
 * Placement (from the specification): advance a_i = measured width (or the straight estimate when
 * the measurement is not a finite number >= 0) + letterSpacing; L = sum of a_i; the glyph i is centred
 * at arc length s_i = -L/2 + sum_{j<i} a_j + (a_i - letterSpacing)/2 from the apex and its angle is
 * phi_i = s_i / R. The circle is the one of labelArc.
 */

type CallRec = [string, ...unknown[]];

interface GlyphRec {
  call: 'fillText' | 'strokeText';
  text: unknown;
  /** The glyph origin in map coordinates, after the tracked translations and rotations. */
  x: number;
  y: number;
  /** The tracked rotation, in radians. */
  angle: number;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: unknown;
  lineJoin: unknown;
  font: unknown;
  textAlign: unknown;
  textBaseline: unknown;
  letterSpacing: unknown;
}

interface FrameRec {
  x: number;
  y: number;
  angle: number;
}

interface CurveRig {
  log: CallRec[];
  glyphs: GlyphRec[];
  context: LabelContext;
  /** Current save depth and the lowest depth reached (below 0 means an unbalanced restore). */
  depth: () => number;
  lowestDepth: () => number;
}

interface RigOptions {
  /** The measureText result for a character; the default is { width: 10 }. */
  measure?: (ch: string) => unknown;
  /** Drawing methods that throw this value when called. */
  throws?: Record<string, unknown>;
}

const PROPS = [
  'font',
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'lineJoin',
  'textAlign',
  'textBaseline',
  'letterSpacing',
] as const;

function rig(options: RigOptions = {}): CurveRig {
  const log: CallRec[] = [];
  const glyphs: GlyphRec[] = [];
  const state: Record<string, unknown> = {};
  const frames: FrameRec[] = [{ x: 0, y: 0, angle: 0 }];
  let lowest = 0;
  const top = (): FrameRec => frames[frames.length - 1];
  const context: Record<string, unknown> = {};
  for (const prop of PROPS) {
    Object.defineProperty(context, prop, {
      enumerable: true,
      get: () => state[prop],
      set: (value: unknown) => {
        log.push([`set:${prop}`, value]);
        state[prop] = value;
      },
    });
  }
  const maybeThrow = (name: string): void => {
    if (options.throws && name in options.throws) throw options.throws[name];
  };
  context['save'] = () => {
    log.push(['save']);
    frames.push({ ...top() });
    maybeThrow('save');
  };
  context['restore'] = () => {
    log.push(['restore']);
    frames.pop();
    lowest = Math.min(lowest, frames.length - 1);
    if (frames.length === 0) frames.push({ x: 0, y: 0, angle: 0 });
    maybeThrow('restore');
  };
  context['translate'] = (dx: number, dy: number) => {
    log.push(['translate', dx, dy]);
    const f = top();
    const cos = Math.cos(f.angle);
    const sin = Math.sin(f.angle);
    f.x += cos * dx - sin * dy;
    f.y += sin * dx + cos * dy;
    maybeThrow('translate');
  };
  context['rotate'] = (angle: number) => {
    log.push(['rotate', angle]);
    top().angle += angle;
    maybeThrow('rotate');
  };
  context['measureText'] = (ch: string) => {
    log.push(['measureText', ch]);
    maybeThrow('measureText');
    return options.measure ? options.measure(ch) : { width: 10 };
  };
  const draw = (call: 'fillText' | 'strokeText') => (text: unknown, px: number, py: number) => {
    log.push([call, text, px, py]);
    const f = top();
    const cos = Math.cos(f.angle);
    const sin = Math.sin(f.angle);
    glyphs.push({
      call,
      text,
      x: f.x + cos * px - sin * py,
      y: f.y + sin * px + cos * py,
      angle: f.angle,
      fillStyle: state['fillStyle'],
      strokeStyle: state['strokeStyle'],
      lineWidth: state['lineWidth'],
      lineJoin: state['lineJoin'],
      font: state['font'],
      textAlign: state['textAlign'],
      textBaseline: state['textBaseline'],
      letterSpacing: state['letterSpacing'],
    });
    maybeThrow(call);
  };
  context['fillText'] = draw('fillText');
  context['strokeText'] = draw('strokeText');
  return {
    log,
    glyphs,
    context: context as unknown as LabelContext,
    depth: () => frames.length - 1,
    lowestDepth: () => lowest,
  };
}

function curved(curve: unknown, extra: Record<string, unknown> = {}): PlacedLabel {
  const base: Record<string, unknown> = {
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
    ...extra,
  };
  if (curve !== undefined) base['curve'] = curve;
  return base as unknown as PlacedLabel;
}

const curveOf = (label: PlacedLabel): number => (label as unknown as { curve: number }).curve;
const fills = (r: CurveRig): GlyphRec[] => r.glyphs.filter((g) => g.call === 'fillText');
const strokes = (r: CurveRig): GlyphRec[] => r.glyphs.filter((g) => g.call === 'strokeText');
const names = (log: CallRec[]): string[] => log.map((c) => c[0]);
const varied = (ch: string): { width: number } => ({ width: 8 + ((ch.codePointAt(0) ?? 0) % 7) });

/** The straight version of a label: its bounds give the width estimate that fixes the circle. */
function straightWidth(label: PlacedLabel, letterSpacing = label.letterSpacing): number {
  const copy: Record<string, unknown> = { ...(label as unknown as Record<string, unknown>), letterSpacing };
  delete copy['curve'];
  return labelBounds(copy as unknown as PlacedLabel).width;
}

interface PlacementRec {
  x: number;
  y: number;
  angle: number;
}

/** Where the specification puts each code point, for the given per-character advances (without spacing). */
function expectedPlacements(label: PlacedLabel, widths: number[]): PlacementRec[] {
  const c = curveOf(label);
  const theta = (Math.abs(c) * Math.PI) / 180;
  const radius = straightWidth(label) / theta;
  const cy = c > 0 ? label.y + radius : label.y - radius;
  const advances = widths.map((w) => w + label.letterSpacing);
  const total = advances.reduce((sum, a) => sum + a, 0);
  let before = 0;
  return advances.map((a, i) => {
    const s = -total / 2 + before + (a - label.letterSpacing) / 2;
    before += advances[i];
    const phi = s / radius;
    return c > 0
      ? { x: label.x + radius * Math.sin(phi), y: cy - radius * Math.cos(phi), angle: phi }
      : { x: label.x + radius * Math.sin(phi), y: cy + radius * Math.cos(phi), angle: -phi };
  });
}

function expectPlacements(actual: GlyphRec[], expected: PlacementRec[], context: string): void {
  expect(actual.length, context).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    expect(actual[i].x, `${context} x${i}`).toBeCloseTo(expected[i].x, 6);
    expect(actual[i].y, `${context} y${i}`).toBeCloseTo(expected[i].y, 6);
    expect(actual[i].angle, `${context} angle${i}`).toBeCloseTo(expected[i].angle, 9);
  }
}

describe('drawLabel with a curve: style and glyph calls', () => {
  it('saves first, restores last and sets the label font, centre alignment and zero letter spacing', () => {
    const label = curved(90, { bold: true, italic: true, font: 'sans', size: 20, letterSpacing: 4 });
    const r = rig();
    drawLabel(r.context, label);
    expect(r.log[0]).toEqual(['save']);
    expect(r.log[r.log.length - 1]).toEqual(['restore']);
    expect(r.glyphs.length).toBeGreaterThan(0);
    for (const g of r.glyphs) {
      expect(g.font).toBe(labelCssFont(label));
      expect(g.textAlign).toBe('center');
      expect(g.textBaseline).toBe('middle');
      // The spacing goes into the glyph positions, so the context must not add it a second time.
      expect(g.letterSpacing).toBe('0px');
    }
  });

  it('fills every code point once, in order, in the label colour', () => {
    const r = rig();
    drawLabel(r.context, curved(60, { text: 'A b😀', color: 'red' }));
    expect(fills(r).map((g) => g.text)).toEqual(Array.from('A b😀'));
    const fill = labelColorEntry('red')?.fill;
    for (const g of fills(r)) expect(g.fillStyle).toBe(fill);
  });

  it('strokes every code point once in the halo colour, all before the first fill', () => {
    const label = curved(-60, { text: 'Bay of Mist', size: 40, color: 'white' });
    const r = rig();
    drawLabel(r.context, label);
    expect(strokes(r).map((g) => g.text)).toEqual(Array.from('Bay of Mist'));
    const halo = labelColorEntry('white')?.halo;
    for (const g of strokes(r)) {
      expect(g.strokeStyle).toBe(halo);
      expect(g.lineJoin).toBe('round');
      expect(g.lineWidth).toBe(Math.max(1, 40 * LABEL_HALO_WIDTH_RATIO));
    }
    const order = r.glyphs.map((g) => g.call);
    expect(order.lastIndexOf('strokeText')).toBeLessThan(order.indexOf('fillText'));
  });

  it('keeps the minimum halo width of 1 for a small label', () => {
    const r = rig();
    drawLabel(r.context, curved(60, { size: 8 }));
    for (const g of strokes(r)) expect(g.lineWidth).toBe(Math.max(1, 8 * LABEL_HALO_WIDTH_RATIO));
  });

  it('draws no halo stroke when the halo is off', () => {
    const r = rig();
    drawLabel(r.context, curved(60, { halo: false }));
    expect(strokes(r)).toEqual([]);
    expect(fills(r).length).toBe(9);
  });

  it('draws each glyph inside its own balanced save and restore', () => {
    const r = rig();
    drawLabel(r.context, curved(90));
    expect(r.depth()).toBe(0);
    expect(r.lowestDepth()).toBe(0);
    const saves = names(r.log).filter((n) => n === 'save').length;
    const restores = names(r.log).filter((n) => n === 'restore').length;
    expect(saves).toBe(restores);
    // One frame per glyph pass (halo and fill) plus the outer one.
    expect(saves).toBeGreaterThanOrEqual(1 + 9);
  });
});

describe('drawLabel with a curve: glyph placement', () => {
  it('places each glyph on the arc by the specified formula for a positive curve', () => {
    for (const curve of [30, 90, 180]) {
      const label = curved(curve, { letterSpacing: 3 });
      const r = rig({ measure: varied });
      drawLabel(r.context, label);
      expectPlacements(fills(r), expectedPlacements(label, Array.from(label.text).map((ch) => varied(ch).width)), `c${curve}`);
    }
  });

  it('places each glyph on the arc by the specified formula for a negative curve', () => {
    for (const curve of [-30, -90, -180]) {
      const label = curved(curve, { letterSpacing: 3 });
      const r = rig({ measure: varied });
      drawLabel(r.context, label);
      expectPlacements(fills(r), expectedPlacements(label, Array.from(label.text).map((ch) => varied(ch).width)), `c${curve}`);
    }
  });

  it('keeps every glyph on the circle of the label arc', () => {
    for (const curve of [60, -60, 180, -180]) {
      const label = curved(curve);
      const arc = labelArc(label) as LabelArc;
      const r = rig({ measure: varied });
      drawLabel(r.context, label);
      expect(fills(r).length).toBe(9);
      for (const g of fills(r)) {
        expect(Math.hypot(g.x - arc.cx, g.y - arc.cy), String(curve)).toBeCloseTo(arc.radius, 6);
      }
    }
  });

  it('draws the halo strokes at the same positions as the fills', () => {
    const label = curved(90, { letterSpacing: 2 });
    const r = rig({ measure: varied });
    drawLabel(r.context, label);
    expectPlacements(strokes(r), expectedPlacements(label, Array.from(label.text).map((ch) => varied(ch).width)), 'halo');
  });

  it('places the code points of a text with a surrogate pair one by one', () => {
    const label = curved(90, { text: 'a😀b', letterSpacing: 1 });
    const r = rig({ measure: varied });
    drawLabel(r.context, label);
    expect(fills(r).length).toBe(3);
    expectPlacements(fills(r), expectedPlacements(label, Array.from(label.text).map((ch) => varied(ch).width)), 'pair');
  });

  it('puts the outer glyphs lower than the middle one for a positive curve and higher for a negative one', () => {
    for (const curve of [90, -90]) {
      const label = curved(curve, { text: 'ABCDE' });
      const r = rig();
      drawLabel(r.context, label);
      const f = fills(r);
      const middle = f[2].y;
      expect(middle).toBeCloseTo(300, 6);
      for (const outer of [f[0], f[4]]) {
        if (curve > 0) expect(outer.y, String(curve)).toBeGreaterThan(middle + 1);
        else expect(outer.y, String(curve)).toBeLessThan(middle - 1);
      }
    }
  });

  it('places a palindrome with equal advances symmetrically about the anchor', () => {
    for (const curve of [90, -120]) {
      const label = curved(curve, { text: 'ABCBA', x: 250 });
      const r = rig();
      drawLabel(r.context, label);
      const f = fills(r);
      for (let i = 0; i < f.length; i++) {
        const mirror = f[f.length - 1 - i];
        expect(f[i].x + mirror.x, `${curve} x${i}`).toBeCloseTo(500, 6);
        expect(f[i].y, `${curve} y${i}`).toBeCloseTo(mirror.y, 6);
        expect(f[i].angle, `${curve} angle${i}`).toBeCloseTo(-mirror.angle, 9);
      }
    }
  });

  it('turns the first glyph the opposite way to the last, negative for a positive curve', () => {
    for (const curve of [90, -90]) {
      const r = rig();
      drawLabel(r.context, curved(curve));
      const f = fills(r);
      if (curve > 0) {
        expect(f[0].angle).toBeLessThan(0);
        expect(f[f.length - 1].angle).toBeGreaterThan(0);
      } else {
        expect(f[0].angle).toBeGreaterThan(0);
        expect(f[f.length - 1].angle).toBeLessThan(0);
      }
    }
  });

  it('spreads the glyphs over a wider arc when the letter spacing grows', () => {
    const tight = rig();
    const loose = rig();
    drawLabel(tight.context, curved(90, { letterSpacing: 0 }));
    drawLabel(loose.context, curved(90, { letterSpacing: 12 }));
    const spanOf = (r: CurveRig): number => fills(r)[8].x - fills(r)[0].x;
    expect(spanOf(loose)).toBeGreaterThan(spanOf(tight));
  });

  it('never sets the context letter spacing to anything but zero for a curved label', () => {
    const r = rig();
    drawLabel(r.context, curved(90, { letterSpacing: 9 }));
    const values = r.log.filter((c) => c[0] === 'set:letterSpacing').map((c) => c[1]);
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((v) => v === '0px')).toBe(true);
  });

  it('measures the characters it draws', () => {
    const r = rig();
    drawLabel(r.context, curved(90, { text: 'Bay' }));
    const measured = r.log.filter((c) => c[0] === 'measureText').map((c) => c[1]);
    for (const ch of ['B', 'a', 'y']) expect(measured).toContain(ch);
  });

  it('uses the straight width estimate for any advance that is not a finite number of at least 0', () => {
    const label = curved(90, { text: 'Northmere', letterSpacing: 2 });
    // The per-character estimate of the straight label: its width without spacing, over its count.
    const estimate = straightWidth(label, 0) / 9;
    const bad: Array<[string, (ch: string) => unknown]> = [
      ['undefined result', () => undefined],
      ['NaN width', () => ({ width: NaN })],
      ['negative width', () => ({ width: -3 })],
      ['infinite width', () => ({ width: Infinity })],
      ['no width', () => ({})],
    ];
    for (const [name, measure] of bad) {
      const r = rig({ measure });
      drawLabel(r.context, label);
      expectPlacements(fills(r), expectedPlacements(label, new Array<number>(9).fill(estimate)), name);
    }
  });

  it('accepts a measured width of exactly 0', () => {
    const label = curved(90, { text: 'abc' });
    const r = rig({ measure: () => ({ width: 0 }) });
    drawLabel(r.context, label);
    expectPlacements(fills(r), expectedPlacements(label, [0, 0, 0]), 'zero');
  });
});

describe('drawLabel with a curve: failures', () => {
  it('checks the font and colour before save and touches nothing for an unknown one', () => {
    for (const bad of [{ font: 'comic' }, { color: 'mauve' }]) {
      const r = rig();
      expect(() => drawLabel(r.context, curved(90, bad))).toThrow();
      expect(r.log).toEqual([]);
    }
  });

  it('restores the context when a fill throws, and rethrows the error', () => {
    const boom = new Error('canvas exploded');
    const r = rig({ throws: { fillText: boom } });
    expect(() => drawLabel(r.context, curved(90))).toThrow(boom);
    expect(r.log[r.log.length - 1]).toEqual(['restore']);
    expect(r.depth()).toBe(0);
    expect(r.lowestDepth()).toBe(0);
  });

  it('restores the context when a halo stroke throws', () => {
    const r = rig({ throws: { strokeText: new Error('no stroke') } });
    expect(() => drawLabel(r.context, curved(-90))).toThrow();
    expect(r.depth()).toBe(0);
    expect(r.lowestDepth()).toBe(0);
  });

  it('restores the context when rotate throws', () => {
    const r = rig({ throws: { rotate: new Error('no rotate') } });
    expect(() => drawLabel(r.context, curved(90))).toThrow();
    expect(r.depth()).toBe(0);
    expect(r.lowestDepth()).toBe(0);
  });
});

describe('drawLabel with a straight curve', () => {
  const BASE_SEQUENCE: CallRec[] = [
    ['save'],
    ['set:font', labelCssFont(curved(undefined))],
    ['set:textAlign', 'center'],
    ['set:textBaseline', 'middle'],
    ['set:letterSpacing', '0px'],
    ['set:strokeStyle', labelColorEntry('ink')?.halo],
    ['set:lineJoin', 'round'],
    ['set:lineWidth', Math.max(1, 32 * LABEL_HALO_WIDTH_RATIO)],
    ['strokeText', 'Northmere', 400, 300],
    ['set:fillStyle', labelColorEntry('ink')?.fill],
    ['fillText', 'Northmere', 400, 300],
    ['restore'],
  ];

  it('makes exactly the base call sequence for a label without curve', () => {
    const r = rig();
    drawLabel(r.context, curved(undefined));
    expect(r.log).toEqual(BASE_SEQUENCE);
  });

  it('makes exactly the same calls for a curve of 0, -0, NaN or infinity', () => {
    for (const curve of [0, -0, NaN, Infinity, -Infinity]) {
      const r = rig();
      drawLabel(r.context, curved(curve));
      expect(r.log, String(curve)).toEqual(BASE_SEQUENCE);
    }
  });

  it('calls no measure, translate or rotate for a straight label', () => {
    const r = rig();
    drawLabel(r.context, curved(0));
    for (const name of ['measureText', 'translate', 'rotate']) {
      expect(names(r.log), name).not.toContain(name);
    }
  });

  it('still sets the letter spacing in pixels for a straight label', () => {
    const r = rig();
    drawLabel(r.context, curved(0, { letterSpacing: 5 }));
    expect(r.log).toContainEqual(['set:letterSpacing', '5px']);
  });
});

describe('drawLabels with curved labels', () => {
  it('draws straight and curved labels in array order, each balanced', () => {
    const r = rig();
    drawLabels(r.context, [curved(undefined, { text: 'Straight' }), curved(90, { text: 'Arc' }), curved(0, { text: 'Flat' })]);
    expect(fills(r).map((g) => g.text)).toEqual(['Straight', 'A', 'r', 'c', 'Flat']);
    expect(r.depth()).toBe(0);
    expect(r.lowestDepth()).toBe(0);
  });

  it('leaves later labels unchanged by an earlier curved label', () => {
    const mixed = rig();
    drawLabels(mixed.context, [curved(120, { text: 'Arc' }), curved(undefined, { text: 'Flat', x: 50, y: 60 })]);
    const flat = fills(mixed).filter((g) => g.text === 'Flat');
    expect(flat.length).toBe(1);
    expect(flat[0].x).toBe(50);
    expect(flat[0].y).toBe(60);
    expect(flat[0].angle).toBe(0);
  });
});
