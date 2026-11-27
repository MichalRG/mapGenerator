import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { labelArc, type LabelArc } from '../map/label-geometry';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import type { PlacedSymbol } from '../map/symbols';
import { PngEncoder } from './png-export';

/**
 * C1: Export PNG draws curved labels through the same pure drawLabels as the canvas, in the same
 * place of the draw order (after the symbols, right before the PNG is encoded), and reports a failure
 * with the existing label message. The fake context provides translate, rotate and measureText
 * explicitly (jsdom has no canvas); curved labels are built through an unknown cast, because
 * PlacedLabel has no curve field at base. Whole-log checks avoid absence claims, because symbols
 * legitimately translate and scale (the label portion is compared instead).
 */

type CallRec = [string, ...unknown[]];

const DRAW_METHODS = [
  'save',
  'restore',
  'translate',
  'scale',
  'rotate',
  'beginPath',
  'moveTo',
  'lineTo',
  'quadraticCurveTo',
  'bezierCurveTo',
  'closePath',
  'fill',
  'stroke',
  'setLineDash',
  'fillText',
  'strokeText',
] as const;
const STYLE_PROPS = [
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'lineJoin',
  'lineCap',
  'font',
  'textAlign',
  'textBaseline',
  'letterSpacing',
] as const;

interface FakeRig {
  /** Every call and style assignment, in order; assignments are logged as 'set:<prop>'. */
  log: CallRec[];
  context: Record<string, unknown>;
}

interface FakeOptions {
  /** Drawing methods that throw this value when called. */
  throws?: Record<string, unknown>;
}

function fakeRig(options: FakeOptions = {}): FakeRig {
  const log: CallRec[] = [];
  const alphas: number[] = [];
  const context: Record<string, unknown> = {
    globalAlpha: 1,
    clip: (...args: unknown[]) => log.push(['clip', ...args]),
    createLinearGradient: (...axis: number[]) => {
      const stops: [number, string][] = [];
      const gradient = { axis, stops };
      Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
      log.push(['createLinearGradient', ...axis]);
      return gradient;
    },
    createImageData: (w: number, h: number) => {
      log.push(['createImageData', w, h]);
      return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    },
    putImageData: (...args: unknown[]) => {
      log.push(['putImageData', ...args]);
    },
    measureText: (ch: string) => {
      log.push(['measureText', ch]);
      return { width: 8 + ((ch.codePointAt(0) ?? 0) % 7) };
    },
  };
  for (const name of DRAW_METHODS) {
    context[name] = (...args: unknown[]) => {
      log.push([name, ...args]);
      if (name === 'save') alphas.push(Number(context['globalAlpha']));
      if (name === 'restore') context['globalAlpha'] = alphas.pop() ?? context['globalAlpha'];
      if (options.throws && name in options.throws) throw options.throws[name];
    };
  }
  for (const prop of STYLE_PROPS) {
    Object.defineProperty(context, prop, {
      enumerable: true,
      get: () => undefined,
      set: (value: unknown) => {
        log.push([`set:${prop}`, value]);
      },
    });
  }
  return { log, context };
}

function lab(text: string, extra: Record<string, unknown> = {}): PlacedLabel {
  return {
    text,
    x: 200,
    y: 150,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...extra,
  } as unknown as PlacedLabel;
}

const LABELS: PlacedLabel[] = [
  lab('Northmere', { x: 100, y: 80 }),
  lab('Quiet Bay', { x: 200, y: 200, curve: 90 }),
  lab('The Iron Road', { x: 300, y: 120, font: 'sans', bold: true, color: 'white', letterSpacing: 2, curve: -120 }),
  lab('Cape', { x: 50, y: 250, halo: false, size: 20, curve: 180 }),
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'mountain', x: 100, y: 120, scale: 1 },
  { kind: 'castle', x: 300, y: 200, scale: 2 },
];
const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 200, y: 100 }, { x: 390, y: 20 }] },
  { kind: 'road', width: 4, points: [{ x: 20, y: 280 }, { x: 380, y: 260 }] },
];

describe('PngEncoder with curved labels', () => {
  let encoder: PngEncoder;
  let log: CallRec[];
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
  const DRAWING_FAILED = 'the labels could not be drawn';

  function install(options: FakeOptions = {}): void {
    const fake = fakeRig(options);
    log = fake.log;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => fake.context) as unknown as HTMLCanvasElement['getContext'],
    );
  }

  function projectWith(parts: { labels?: PlacedLabel[]; symbols?: PlacedSymbol[]; paths?: PlacedPath[] }): MapProject {
    const project = createMapProject({ width: 400, height: 300 });
    project.symbols.push(...(parts.symbols ?? []).map((s) => ({ ...s })));
    project.paths.push(...(parts.paths ?? []).map((p) => ({ ...p, points: p.points.map((q) => ({ ...q })) })));
    (project.labels as PlacedLabel[]).push(...(parts.labels ?? []).map((l) => ({ ...l })));
    return project;
  }

  /** What drawLabels records on an identical fake, for comparison with what the encoder drew. */
  function expectedLabelLog(labels: PlacedLabel[]): CallRec[] {
    const expected = fakeRig();
    drawLabels(expected.context as unknown as LabelContext, labels);
    return expected.log;
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    install();
    toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      log.push(['toBlob']);
      callback(pngBlob);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function rejection(project: MapProject): Promise<Error> {
    try {
      await encoder.encode(project);
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      return e as Error;
    }
    throw new Error('expected the promise to reject');
  }

  it('draws exactly what drawLabels draws for straight and curved labels, between putImageData and toBlob', async () => {
    await encoder.encode(projectWith({ labels: LABELS }));
    const putIndex = log.findIndex((c) => c[0] === 'putImageData');
    const blobIndex = log.findIndex((c) => c[0] === 'toBlob');
    const drawn = log.slice(putIndex + 1, blobIndex);
    const expected = expectedLabelLog(LABELS);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).toEqual(expected);
  });

  it('draws one glyph at a time for the curved labels and the whole text for the straight one', async () => {
    await encoder.encode(projectWith({ labels: LABELS }));
    const texts = log.filter((c) => c[0] === 'fillText').map((c) => c[1]);
    expect(texts).toEqual([
      'Northmere',
      ...Array.from('Quiet Bay'),
      ...Array.from('The Iron Road'),
      ...Array.from('Cape'),
    ]);
  });

  it('ends the drawing with exactly the label calls, right before toBlob, after paths and symbols', async () => {
    await encoder.encode(projectWith({ labels: LABELS, symbols: SYMBOLS, paths: PATHS }));
    const blobIndex = log.findIndex((c) => c[0] === 'toBlob');
    const expected = expectedLabelLog(LABELS);
    expect(log.slice(blobIndex - expected.length, blobIndex)).toEqual(expected);
    // The symbols and paths are drawn before the first label call.
    const firstFill = log.findIndex((c) => c[0] === 'strokeText' || c[0] === 'fillText');
    const lastShape = log.map((c) => c[0]).lastIndexOf('stroke');
    expect(lastShape).toBeGreaterThan(-1);
    expect(firstFill).toBeGreaterThan(lastShape);
  });

  it('draws a curved label at the glyph positions of its arc, in map units', async () => {
    const label = lab('Quiet Bay', { x: 200, y: 200, curve: 90 });
    await encoder.encode(projectWith({ labels: [label] }));
    const arc = labelArc(label) as LabelArc;
    expect(arc).not.toBeNull();
    // Every glyph is translated onto the circle of the arc.
    const points = log.filter((c) => c[0] === 'translate').map((c) => ({ x: c[1] as number, y: c[2] as number }));
    expect(points.length).toBeGreaterThanOrEqual(Array.from('Quiet Bay').length);
    for (const p of points) {
      expect(Math.hypot(p.x - arc.cx, p.y - arc.cy)).toBeCloseTo(arc.radius, 6);
    }
  });

  it('does not change the labels of the project', async () => {
    const project = projectWith({ labels: LABELS });
    const before = JSON.stringify(project.labels);
    await encoder.encode(project);
    expect(JSON.stringify(project.labels)).toBe(before);
  });

  it('rejects with the labels could not be drawn message when rotate throws while drawing a curved label', async () => {
    install({ throws: { rotate: new Error('canvas exploded') } });
    const error = await rejection(projectWith({ labels: LABELS }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the labels could not be drawn message when fillText throws on a curved label', async () => {
    install({ throws: { fillText: 'not an error object' } });
    const error = await rejection(projectWith({ labels: [LABELS[1]] }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('can encode again after a curved label failed to draw', async () => {
    install({ throws: { rotate: new Error('canvas exploded') } });
    await rejection(projectWith({ labels: LABELS }));
    install();
    const blob = await encoder.encode(projectWith({ labels: LABELS }));
    expect(blob).toBe(pngBlob);
  });
});
