import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import type { PlacedSymbol } from '../map/symbols';
import { PngEncoder } from './png-export';

type Call = [string, ...unknown[]];

const DRAW_METHODS = [
  'save',
  'restore',
  'translate',
  'scale',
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
const LABEL_CALLS = ['fillText', 'strokeText'];
const SHAPE_CALLS = ['stroke', 'fill', 'bezierCurveTo', 'lineTo', 'quadraticCurveTo', 'translate'];

interface FakeContext {
  /** Every call and style assignment, in order. Style assignments are logged as 'set:<prop>'. */
  log: Call[];
  context: Record<string, unknown>;
}

interface ContextOptions {
  /** Drawing methods to leave out entirely. */
  without?: readonly string[];
  /** Drawing methods that throw this value when called. */
  throws?: Record<string, unknown>;
}

function fakeContext(options: ContextOptions = {}): FakeContext {
  const log: Call[] = [];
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
  };
  for (const name of DRAW_METHODS) {
    if (options.without?.includes(name)) continue;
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

function lab(text: string, overrides: Partial<PlacedLabel> = {}): PlacedLabel {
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
    ...overrides,
  };
}

const LABELS: PlacedLabel[] = [
  lab('Northmere', { x: 100, y: 80 }),
  lab('The Iron Road', { x: 300, y: 200, font: 'sans', bold: true, color: 'white', letterSpacing: 2 }),
  lab('Quiet Bay', { x: 50, y: 250, italic: true, halo: false, color: 'blue', size: 12.5 }),
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'mountain', x: 100, y: 120, scale: 1 },
  { kind: 'castle', x: 300, y: 200, scale: 2 },
];
const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 200, y: 100 }, { x: 390, y: 20 }] },
  { kind: 'road', width: 4, points: [{ x: 20, y: 280 }, { x: 380, y: 260 }] },
];

describe('PngEncoder with labels', () => {
  let encoder: PngEncoder;
  let log: Call[];
  let toBlob: MockInstance<HTMLCanvasElement['toBlob']>;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
  const DRAWING_FAILED = 'the labels could not be drawn';

  /** Installs the fake context on canvases and records its log. */
  function install(options: ContextOptions = {}): void {
    const fake = fakeContext(options);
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

  /** What drawLabels records on its own, for comparison with what the encoder drew. */
  function expectedLabelLog(labels: PlacedLabel[]): Call[] {
    const expected = fakeContext();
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

  it('draws exactly what drawLabels draws, in array order, between putImageData and toBlob', async () => {
    await encoder.encode(projectWith({ labels: LABELS }));
    const putIndex = log.findIndex((c) => c[0] === 'putImageData');
    const blobIndex = log.findIndex((c) => c[0] === 'toBlob');
    const drawn = log.slice(putIndex + 1, blobIndex);
    const expected = expectedLabelLog(LABELS);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn).toEqual(expected);
    const texts = drawn.filter((c) => c[0] === 'fillText').map((c) => c[1]);
    expect(texts).toEqual(['Northmere', 'The Iron Road', 'Quiet Bay']);
  });

  it('draws the label text at its anchor with no extra transform', async () => {
    await encoder.encode(projectWith({ labels: LABELS }));
    expect(log.filter((c) => c[0] === 'fillText')).toEqual([
      ['fillText', 'Northmere', 100, 80],
      ['fillText', 'The Iron Road', 300, 200],
      ['fillText', 'Quiet Bay', 50, 250],
    ]);
    expect(log.some((c) => c[0] === 'translate' || c[0] === 'scale')).toBe(false);
  });

  it('draws the labels after the paths and the symbols', async () => {
    await encoder.encode(projectWith({ labels: LABELS, symbols: SYMBOLS, paths: PATHS }));
    const firstLabelCall = log.findIndex((c) => LABEL_CALLS.includes(c[0]));
    const lastShapeCall = log.map((c) => c[0]).reduce((last, name, i) => (SHAPE_CALLS.includes(name) ? i : last), -1);
    expect(firstLabelCall).toBeGreaterThan(-1);
    expect(lastShapeCall).toBeGreaterThan(-1);
    expect(firstLabelCall).toBeGreaterThan(lastShapeCall);
  });

  it('ends the drawing with exactly the label calls, right before toBlob', async () => {
    await encoder.encode(projectWith({ labels: LABELS, symbols: SYMBOLS, paths: PATHS }));
    const blobIndex = log.findIndex((c) => c[0] === 'toBlob');
    const expected = expectedLabelLog(LABELS);
    expect(log.slice(blobIndex - expected.length, blobIndex)).toEqual(expected);
  });

  it('still draws the paths and symbols before the labels when labels are present', async () => {
    await encoder.encode(projectWith({ labels: LABELS, symbols: SYMBOLS, paths: PATHS }));
    const names = log.map((c) => c[0]);
    expect(names.indexOf('createImageData')).toBe(0);
    expect(names.indexOf('putImageData')).toBe(1);
    expect(names.includes('stroke')).toBe(true);
    expect(names.includes('fill')).toBe(true);
    expect(names.filter((n) => n === 'fillText').length).toBe(LABELS.length);
    expect(names.filter((n) => n === 'strokeText').length).toBe(LABELS.filter((l) => l.halo).length);
  });

  it('draws nothing but createImageData and putImageData for a project without labels', async () => {
    await encoder.encode(projectWith({}));
    expect(log.map((c) => c[0])).toEqual(['createImageData', 'putImageData', 'toBlob']);
  });

  it('touches no label-related context member for a project with paths and symbols but no labels', async () => {
    await encoder.encode(projectWith({ symbols: SYMBOLS, paths: PATHS }));
    expect(log.some((c) => LABEL_CALLS.includes(c[0]))).toBe(false);
    for (const prop of ['font', 'textAlign', 'textBaseline', 'letterSpacing']) {
      expect(log.some((c) => c[0] === `set:${prop}`), prop).toBe(false);
    }
  });

  it('resolves with the blob and creates the image data at the project size', async () => {
    const blob = await encoder.encode(projectWith({ labels: LABELS }));
    expect(blob).toBe(pngBlob);
    expect(log[0]).toEqual(['createImageData', 400, 300]);
    expect(toBlob).toHaveBeenCalledTimes(1);
    expect(toBlob.mock.calls[0][1]).toBe('image/png');
  });

  it('does not change the labels of the project', async () => {
    const project = projectWith({ labels: LABELS });
    const slot = project.labels;
    await encoder.encode(project);
    expect(project.labels).toBe(slot);
    expect(project.labels).toEqual(LABELS);
  });

  it('rejects with the labels could not be drawn message when fillText throws an Error', async () => {
    install({ throws: { fillText: new Error('canvas exploded') } });
    const error = await rejection(projectWith({ labels: LABELS }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the labels could not be drawn message when strokeText throws a non-Error', async () => {
    install({ throws: { strokeText: 'not an error object' } });
    const error = await rejection(projectWith({ labels: LABELS }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the labels could not be drawn message when fillText is missing', async () => {
    install({ without: ['fillText'] });
    const error = await rejection(projectWith({ labels: LABELS }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the labels could not be drawn message for a label with an unknown colour', async () => {
    const bad = lab('Bad', { color: 'mauve' as unknown as PlacedLabel['color'] });
    const error = await rejection(projectWith({ labels: [LABELS[0], bad] }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('rejects with the labels could not be drawn message for a label with an unknown font', async () => {
    const bad = lab('Bad', { font: 'comic' as unknown as PlacedLabel['font'] });
    const error = await rejection(projectWith({ labels: [bad] }));
    expect(error.message).toBe(DRAWING_FAILED);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it('does not mask a labels failure with the paths or symbols message', async () => {
    install({ throws: { fillText: new Error('canvas exploded') } });
    const error = await rejection(projectWith({ labels: LABELS, symbols: SYMBOLS, paths: PATHS }));
    expect(error.message).toBe(DRAWING_FAILED);
  });

  it('can encode again after the labels failed to draw', async () => {
    install({ throws: { fillText: new Error('canvas exploded') } });
    await rejection(projectWith({ labels: LABELS }));
    install();
    const blob = await encoder.encode(projectWith({ labels: LABELS }));
    expect(blob).toBe(pngBlob);
  });
});
