import { LABEL_COLOR_CATALOG, labelCssFont, type PlacedLabel } from './labels';
import { drawLabel, drawLabels, type LabelContext } from './label-render';

type Call = [string, ...unknown[]];

interface Seen {
  call: 'fillText' | 'strokeText';
  text: unknown;
  x: unknown;
  y: unknown;
  font: unknown;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: unknown;
  lineJoin: unknown;
  textAlign: unknown;
  textBaseline: unknown;
  letterSpacing: unknown;
}

interface Fake {
  /** Every call and style assignment in order; assignments are logged as 'set:<prop>'. */
  log: Call[];
  /** The context state captured at every fillText and strokeText call. */
  seen: Seen[];
  context: LabelContext;
}

interface FakeOptions {
  /** Drawing methods that throw this value when called. */
  throws?: Record<string, unknown>;
  /** When false, the context ignores letterSpacing assignments, like a browser without support. */
  honoursLetterSpacing?: boolean;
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

function fakeContext(options: FakeOptions = {}): Fake {
  const log: Call[] = [];
  const seen: Seen[] = [];
  const state: Record<string, unknown> = {};
  const context: Record<string, unknown> = {};
  for (const prop of PROPS) {
    Object.defineProperty(context, prop, {
      enumerable: true,
      get: () => state[prop],
      set: (value: unknown) => {
        log.push([`set:${prop}`, value]);
        if (prop === 'letterSpacing' && options.honoursLetterSpacing === false) return;
        state[prop] = value;
      },
    });
  }
  const record = (name: 'fillText' | 'strokeText') => (text: unknown, x: unknown, y: unknown) => {
    log.push([name, text, x, y]);
    seen.push({ call: name, text, x, y, ...(Object.fromEntries(PROPS.map((p) => [p, state[p]])) as Omit<Seen, 'call' | 'text' | 'x' | 'y'>) });
    if (options.throws && name in options.throws) throw options.throws[name];
  };
  for (const name of ['save', 'restore'] as const) {
    context[name] = () => {
      log.push([name]);
      if (options.throws && name in options.throws) throw options.throws[name];
    };
  }
  context['fillText'] = record('fillText');
  context['strokeText'] = record('strokeText');
  return { log, seen, context: context as unknown as LabelContext };
}

function label(overrides: Partial<PlacedLabel> = {}): PlacedLabel {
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
    letterSpacing: 0,
    ...overrides,
  };
}

const callNames = (log: Call[]): string[] => log.filter((c) => !c[0].startsWith('set:')).map((c) => c[0]);

describe('drawLabel', () => {
  it('starts with save and ends with restore', () => {
    const f = fakeContext();
    drawLabel(f.context, label());
    expect(f.log[0]).toEqual(['save']);
    expect(f.log[f.log.length - 1]).toEqual(['restore']);
    expect(callNames(f.log).filter((n) => n === 'save').length).toBe(1);
    expect(callNames(f.log).filter((n) => n === 'restore').length).toBe(1);
  });

  it('draws the halo stroke exactly once, before the fill, then the fill exactly once', () => {
    const f = fakeContext();
    drawLabel(f.context, label());
    expect(callNames(f.log)).toEqual(['save', 'strokeText', 'fillText', 'restore']);
    expect(f.seen.length).toBe(2);
    expect(f.seen[0]).toMatchObject({ call: 'strokeText', text: 'Northmere', x: 120, y: 80 });
    expect(f.seen[1]).toMatchObject({ call: 'fillText', text: 'Northmere', x: 120, y: 80 });
  });

  it('sets the CSS font, the centred alignment and the middle baseline before drawing', () => {
    const l = label({ font: 'sans', bold: true, italic: true, size: 24 });
    const f = fakeContext();
    drawLabel(f.context, l);
    for (const s of f.seen) {
      expect(s.font).toBe(labelCssFont(l));
      expect(s.textAlign).toBe('center');
      expect(s.textBaseline).toBe('middle');
    }
  });

  it('sets the letter spacing in pixels', () => {
    const f = fakeContext();
    drawLabel(f.context, label({ letterSpacing: 2.5 }));
    expect(f.seen.every((s) => s.letterSpacing === '2.5px')).toBe(true);
    const g = fakeContext();
    drawLabel(g.context, label({ letterSpacing: 0 }));
    expect(g.seen.every((s) => s.letterSpacing === '0px')).toBe(true);
  });

  it('strokes the halo with the halo colour, round joins and a positive line width', () => {
    for (const entry of LABEL_COLOR_CATALOG) {
      const f = fakeContext();
      drawLabel(f.context, label({ color: entry.id }));
      const stroke = f.seen.find((s) => s.call === 'strokeText')!;
      expect(stroke.strokeStyle, entry.id).toBe(entry.halo);
      expect(stroke.lineJoin).toBe('round');
      expect(typeof stroke.lineWidth).toBe('number');
      expect(stroke.lineWidth as number).toBeGreaterThan(0);
    }
  });

  it('makes the halo wider for a larger label', () => {
    const widthAt = (size: number): number => {
      const f = fakeContext();
      drawLabel(f.context, label({ size }));
      return f.seen.find((s) => s.call === 'strokeText')!.lineWidth as number;
    };
    expect(widthAt(64)).toBeGreaterThan(widthAt(16));
    expect(widthAt(256)).toBeGreaterThan(widthAt(64));
  });

  it('fills with the fill colour of every catalog colour', () => {
    for (const entry of LABEL_COLOR_CATALOG) {
      const f = fakeContext();
      drawLabel(f.context, label({ color: entry.id }));
      const fill = f.seen.find((s) => s.call === 'fillText')!;
      expect(fill.fillStyle, entry.id).toBe(entry.fill);
    }
  });

  it('never calls strokeText without a halo', () => {
    const f = fakeContext();
    drawLabel(f.context, label({ halo: false }));
    expect(callNames(f.log)).toEqual(['save', 'fillText', 'restore']);
    expect(f.seen.length).toBe(1);
    expect(f.seen[0]).toMatchObject({ call: 'fillText', text: 'Northmere', x: 120, y: 80 });
  });

  it('restores when the fill throws', () => {
    const f = fakeContext({ throws: { fillText: new Error('boom') } });
    expect(() => drawLabel(f.context, label())).toThrow('boom');
    const names = callNames(f.log);
    expect(names[names.length - 1]).toBe('restore');
    expect(names.filter((n) => n === 'save').length).toBe(names.filter((n) => n === 'restore').length);
  });

  it('restores when the halo stroke throws, and never reaches the fill', () => {
    const f = fakeContext({ throws: { strokeText: new Error('halo boom') } });
    expect(() => drawLabel(f.context, label())).toThrow('halo boom');
    const names = callNames(f.log);
    expect(names).not.toContain('fillText');
    expect(names[names.length - 1]).toBe('restore');
  });

  it('throws an Error for an unknown font in drawLabel', () => {
    const f = fakeContext();
    const bad = label({ font: 'comic' as unknown as PlacedLabel['font'] });
    expect(() => drawLabel(f.context, bad)).toThrow(Error);
    expect(f.seen.length).toBe(0);
  });

  it('throws an Error for an unknown colour', () => {
    const f = fakeContext();
    for (const color of ['mauve', '__proto__', 'toString']) {
      const bad = label({ color: color as unknown as PlacedLabel['color'] });
      expect(() => drawLabel(f.context, bad), color).toThrow(Error);
    }
    expect(f.seen.length).toBe(0);
  });

  it('makes the same draw calls whether or not the context honours letterSpacing', () => {
    const l = label({ letterSpacing: 3 });
    const honouring = fakeContext({ honoursLetterSpacing: true });
    const ignoring = fakeContext({ honoursLetterSpacing: false });
    drawLabel(honouring.context, l);
    drawLabel(ignoring.context, l);
    expect(callNames(ignoring.log)).toEqual(callNames(honouring.log));
    expect(ignoring.seen.map((s) => [s.call, s.text, s.x, s.y])).toEqual(
      honouring.seen.map((s) => [s.call, s.text, s.x, s.y]),
    );
  });

  it('does not change the label in drawLabel', () => {
    const l = label({ letterSpacing: 2 });
    const copy = JSON.parse(JSON.stringify(l)) as PlacedLabel;
    drawLabel(fakeContext().context, l);
    expect(l).toEqual(copy);
  });
});

describe('drawLabels', () => {
  it('touches no context member for an empty list', () => {
    const f = fakeContext();
    drawLabels(f.context, []);
    expect(f.log).toEqual([]);
  });

  it('draws the labels in array order', () => {
    const f = fakeContext();
    drawLabels(f.context, [label({ text: 'One', x: 10 }), label({ text: 'Two', x: 20, halo: false }), label({ text: 'Three', x: 30 })]);
    expect(f.seen.filter((s) => s.call === 'fillText').map((s) => s.text)).toEqual(['One', 'Two', 'Three']);
    expect(f.seen.filter((s) => s.call === 'strokeText').map((s) => s.text)).toEqual(['One', 'Three']);
  });

  it('draws each label inside its own save and restore pair', () => {
    const f = fakeContext();
    drawLabels(f.context, [label({ text: 'One' }), label({ text: 'Two' })]);
    expect(callNames(f.log)).toEqual([
      'save',
      'strokeText',
      'fillText',
      'restore',
      'save',
      'strokeText',
      'fillText',
      'restore',
    ]);
  });

  it('draws exactly what drawLabel draws for each label', () => {
    const labels = [label({ text: 'One', color: 'red' }), label({ text: 'Two', halo: false, bold: true })];
    const together = fakeContext();
    drawLabels(together.context, labels);
    const apart = fakeContext();
    for (const l of labels) drawLabel(apart.context, l);
    expect(together.log).toEqual(apart.log);
  });

  it('stops at a label that cannot be drawn and throws', () => {
    const f = fakeContext();
    const bad = label({ color: 'mauve' as unknown as PlacedLabel['color'] });
    expect(() => drawLabels(f.context, [label({ text: 'One' }), bad, label({ text: 'Three' })])).toThrow(Error);
    expect(f.seen.some((s) => s.text === 'One')).toBe(true);
    expect(f.seen.some((s) => s.text === 'Three')).toBe(false);
  });
});
