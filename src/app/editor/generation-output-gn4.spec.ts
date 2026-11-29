import { ComponentFixture, TestBed } from '@angular/core/testing';
import { validateGenerationOptions } from '../map/generation-options';
import { generateLandmass } from '../map/landmass';
import { createMapProject } from '../map/map-project';
import { drawPath } from '../map/path-render';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { SvgDocumentWriter } from '../map/svg-writer';
import { drawSymbols } from '../map/symbol-render';
import { compareSymbolDepth } from '../map/symbols';
import { EditorStore } from './editor-store';
import type { GenerationResult } from './generation-protocol';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';

const frames = vi.hoisted(() => {
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  return {
    drain() {
      for (let turn = 0; turn < 30 && callbacks.size; turn++)
        for (const [id, callback] of [...callbacks])
          if (callbacks.delete(id)) callback(0);
      expect(
        callbacks.size,
        'GN4 teardown frames drain before scheduler restoration',
      ).toBe(0);
    },
  };
});
interface Paint {
  commands: (string | number)[][];
  color: string;
  width: number;
  dash: number[];
  mode: string;
  alpha: number;
}
interface TextPaint {
  text: string;
  x: number;
  y: number;
}
interface Trace {
  ctx: CanvasRenderingContext2D;
  paints: Paint[];
  texts: TextPaint[];
}
type Matrix = [number, number, number, number, number, number];
function transformed(
  command: (string | number)[],
  matrix: Matrix,
): (string | number)[] {
  const values = command.slice();
  const pairs = command[0] === 'A' ? 2 : command.length - 1;
  for (let i = 1; i <= pairs; i += 2) {
    const x = Number(command[i]),
      y = Number(command[i + 1]);
    values[i] = matrix[0] * x + matrix[2] * y + matrix[4];
    values[i + 1] = matrix[1] * x + matrix[3] * y + matrix[5];
  }
  if (command[0] === 'A')
    values[3] = Number(command[3]) * Math.hypot(matrix[0], matrix[1]);
  return values;
}
function matches(actual: Paint, expected: Paint): boolean {
  return (
    actual.color === expected.color &&
    actual.mode === expected.mode &&
    Math.abs(actual.width - expected.width) < 0.02 &&
    Math.abs(actual.alpha - expected.alpha) < 0.001 &&
    actual.dash.length === expected.dash.length &&
    actual.dash.every(
      (value, i) => Math.abs(value - expected.dash[i]) < 0.02,
    ) &&
    actual.commands.length === expected.commands.length &&
    actual.commands.every(
      (command, i) =>
        command.length === expected.commands[i].length &&
        command.every((value, j) => {
          const wanted = expected.commands[i][j];
          return typeof value === 'number' && typeof wanted === 'number'
            ? Math.abs(value - wanted) < 0.02
            : value === wanted;
        }),
    )
  );
}
function recording(canvas: HTMLCanvasElement): Trace {
  const paints: Paint[] = [],
    texts: TextPaint[] = [];
  let commands: (string | number)[][] = [];
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let state = {
    fill: '',
    stroke: '',
    width: 1,
    alpha: 1,
    dash: [] as number[],
  };
  const stack: { state: typeof state; matrix: Matrix }[] = [];
  const transform = (
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => {
    const m = matrix;
    matrix = [
      m[0] * a + m[2] * b,
      m[1] * a + m[3] * b,
      m[0] * c + m[2] * d,
      m[1] * c + m[3] * d,
      m[0] * e + m[2] * f + m[4],
      m[1] * e + m[3] * f + m[5],
    ];
  };
  const append = (command: string, values: number[]) =>
    commands.push(transformed([command, ...values], matrix));
  const buffer = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });
  const paint = (mode: 'fill' | 'stroke') =>
    paints.push({
      commands: structuredClone(commands),
      color: state[mode],
      width:
        mode === 'stroke' ? state.width * Math.hypot(matrix[0], matrix[1]) : 0,
      dash:
        mode === 'stroke'
          ? state.dash.map((value) => value * Math.hypot(matrix[0], matrix[1]))
          : [],
      mode,
      alpha: state.alpha,
    });
  const methods: Record<string, unknown> = {
    canvas,
    globalAlpha: 1,
    save: () =>
      stack.push({
        state: { ...state, dash: [...state.dash] },
        matrix: [...matrix],
      }),
    restore: () => {
      const previous = stack.pop();
      if (!previous) throw new Error('Unbalanced GN4 context');
      state = previous.state;
      matrix = previous.matrix;
    },
    beginPath: () => {
      commands = [];
    },
    moveTo: (...p: number[]) => append('M', p),
    lineTo: (...p: number[]) => append('L', p),
    bezierCurveTo: (...p: number[]) => append('C', p),
    quadraticCurveTo: (...p: number[]) => append('Q', p),
    arc: (...p: number[]) => append('A', p),
    closePath: () => commands.push(['Z']),
    rect: (x: number, y: number, w: number, h: number) =>
      [
        ['M', x, y],
        ['L', x + w, y],
        ['L', x + w, y + h],
        ['L', x, y + h],
        ['Z'],
      ].forEach((command) => commands.push(transformed(command, matrix))),
    stroke: () => paint('stroke'),
    fill: () => paint('fill'),
    setLineDash: (dash: number[]) => {
      state.dash = [...dash];
    },
    getLineDash: () => [...state.dash],
    transform,
    setTransform: (...values: Matrix) => {
      matrix = values;
    },
    resetTransform: () => {
      matrix = [1, 0, 0, 1, 0, 0];
    },
    translate: (x: number, y: number) => transform(1, 0, 0, 1, x, y),
    scale: (x: number, y: number) => transform(x, 0, 0, y, 0, 0),
    rotate: (angle: number) =>
      transform(
        Math.cos(angle),
        Math.sin(angle),
        -Math.sin(angle),
        Math.cos(angle),
        0,
        0,
      ),
    clearRect: () => {
      paints.length = 0;
      texts.length = 0;
    },
    putImageData: () => {
      paints.length = 0;
      texts.length = 0;
    },
    fillText: (text: string, x: number, y: number) => {
      const point = transformed(['M', x, y], matrix);
      texts.push({ text, x: Number(point[1]), y: Number(point[2]) });
    },
    measureText: (text: string) => ({
      width: text.length * 8,
      actualBoundingBoxAscent: 12,
      actualBoundingBoxDescent: 4,
    }),
    createImageData: buffer,
    getImageData: (_x: number, _y: number, w: number, h: number) =>
      buffer(w, h),
    createPattern: () => null,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  const ctx = new Proxy(methods, {
    get: (object, key) =>
      key === 'globalAlpha'
        ? state.alpha
        : key in object
          ? object[String(key)]
          : () => undefined,
    set(object, key, value) {
      if (key === 'fillStyle') state.fill = String(value);
      if (key === 'strokeStyle') state.stroke = String(value);
      if (key === 'lineWidth') state.width = Number(value);
      if (key === 'globalAlpha') state.alpha = Number(value);
      object[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, texts };
}
function text(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('GN4 SVG read failed'));
    reader.readAsText(blob);
  });
}
function signature(element: Element): string {
  return [
    'd',
    'transform',
    'fill',
    'stroke',
    'stroke-width',
    'stroke-dasharray',
    'stroke-linecap',
  ]
    .map((name) => `${name}=${element.getAttribute(name) ?? ''}`)
    .join(';');
}

describe('GN4 ordinary editing and output', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let traces: Map<HTMLCanvasElement, Trace>, encoded: HTMLCanvasElement[];
  beforeEach(() => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let trace = traces.get(this);
        if (!trace) {
          trace = recording(this);
          traces.set(this, trace);
        }
        return trace.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(new Blob(['GN4 recorded PNG'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
      1024,
    );
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
  });
  afterEach(() => {
    fixture?.destroy();
    fixture = undefined;
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('GN4 generated symbols roads and names remain editable ordinary files with matching mounted canvas PNG and vector SVG output', async () => {
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    const store = TestBed.inject(EditorStore),
      size = { width: 1024, height: 1024 };
    store.loadProject(createMapProject(size));
    const checked = validateGenerationOptions({
      seed: 42,
      generator: 'world',
      style: 'pangaea',
      landAmount: 0.7,
      mountains: 'none',
      rivers: 'none',
      decorate: false,
    });
    expect(checked.ok).toBe(true);
    if (!checked.ok) throw new Error(checked.reason);
    const generated = generateLandmass(checked.options, size);
    expect(
      generated.symbols.length,
      'default World adds editable settlements with Decorations off',
    ).toBeGreaterThan(0);
    store.setGenerationClient({
      generate: async () => generated as GenerationResult,
      dispose: () => undefined,
    });
    try {
      expect(await store.generateMapFromDialog(checked.options, false)).toBe(
        'applied',
      );
      expect(store.project.paths.length).toBeGreaterThan(1);
      expect(store.project.labels.length).toBe(store.project.symbols.length);
      store.selectTool('select-symbol');
      store.selectSymbolAt(store.project.symbols[0]);
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBeGreaterThanOrEqual(0);
      expect(store.setSelectedSymbolShade(0.6)).toBe(true);
      expect(
        store.project.symbols[store.selectedSymbolIndex()].shade,
      ).toBeCloseTo(0.6, 6);
      store.selectTool('select-path');
      store.selectPathAt(store.project.paths[0].points[0]);
      store.endPathDrag();
      expect(store.selectedPathIndex()).toBeGreaterThanOrEqual(0);
      store.setPathWidth(5);
      store.setPathLineStyle('dashed');
      store.setPathColor('#3a4b5c');
      expect(store.project.paths[store.selectedPathIndex()].width).toBeCloseTo(
        5,
        6,
      );
      expect(store.project.paths[store.selectedPathIndex()].lineStyle).toBe(
        'dashed',
      );
      const editedRoad = structuredClone(
        store.project.paths[store.selectedPathIndex()],
      );
      store.selectTool('select-label');
      store.selectLabelAt(store.project.labels[0]);
      store.endLabelDrag();
      expect(store.selectedLabelIndex()).toBeGreaterThanOrEqual(0);
      store.setLabelText('Edited Aeloria');
      store.setLabelSize(22);
      expect(store.project.labels[store.selectedLabelIndex()].text).toBe(
        'Edited Aeloria',
      );
      expect(store.project.labels[store.selectedLabelIndex()].size).toBeCloseTo(
        22,
        6,
      );
      const saved = serializeProject(store.project),
        opened = parseProjectFile(saved);
      expect(opened.ok).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      expect(serializeProject(opened.project)).toBe(saved);
      expect(Object.keys(JSON.parse(saved))).not.toContain('settlementCount');
      expect(Object.keys(JSON.parse(saved))).not.toContain('roadSpanCounts');
      expect(
        parseProjectFile(serializeProject(createMapProject(size))).ok,
      ).toBe(true);
      store.loadProject(opened.project);
      store.selectTool('land');
      fixture = TestBed.createComponent(MapCanvas);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      frames.drain();
      expect(fixture.componentInstance.unsupported()).toBe(false);
      const view = store.view();
      const displayed = [
        ...(fixture.nativeElement as HTMLElement).querySelectorAll('canvas'),
      ];
      expect(
        displayed.length,
        'mounted map has drawing surfaces',
      ).toBeGreaterThan(0);
      const live = displayed.map((canvas) => {
        const trace = traces.get(canvas);
        expect(trace, 'mounted surface has a recorded context').toBeDefined();
        const ratio = canvas.width / parseFloat(canvas.style.width);
        expect(ratio).toBeGreaterThan(0);
        const factor = ratio * view.scale;
        const inverse: Matrix = [
          1 / factor,
          0,
          0,
          1 / factor,
          -view.x / view.scale,
          -view.y / view.scale,
        ];
        return {
          paints: trace!.paints.map((paint) => ({
            ...paint,
            commands: paint.commands.map((command) =>
              transformed(command, inverse),
            ),
            width: paint.width / factor,
            dash: paint.dash.map((value) => value / factor),
          })),
          texts: trace!.texts.map((paint) => ({
            ...paint,
            x: (paint.x / ratio - view.x) / view.scale,
            y: (paint.y / ratio - view.y) / view.scale,
          })),
        };
      });
      const reference = recording(document.createElement('canvas'));
      drawPath(reference.ctx, editedRoad);
      const roadPaints = reference.paints.filter(
        (paint) => paint.color === '#3a4b5c',
      );
      expect(roadPaints.length).toBeGreaterThan(0);
      for (const paint of roadPaints)
        expect(
          live
            .flatMap((trace) => trace.paints)
            .some((actual) => matches(actual, paint)),
        ).toBe(true);
      await TestBed.inject(PngEncoder).encode(store.project);
      const png = traces.get(encoded.at(-1)!)!;
      for (const paint of roadPaints)
        expect(png.paints.some((actual) => matches(actual, paint))).toBe(true);
      const sorted = [...store.project.symbols].sort(compareSymbolDepth);
      const symbolReference = recording(document.createElement('canvas'));
      drawSymbols(symbolReference.ctx, sorted);
      expect(
        symbolReference.paints.length,
        'settlement fixture has visible artwork',
      ).toBeGreaterThan(0);
      for (const recordings of [live, [png]]) {
        const paints = recordings.flatMap((trace) => trace.paints);
        let last = -1;
        for (const expected of symbolReference.paints) {
          const at = paints.findIndex(
            (paint, index) => index > last && matches(paint, expected),
          );
          expect(
            at,
            'settlement geometry and scale draw in shared map depth order',
          ).toBeGreaterThan(last);
          last = at;
        }
        for (const label of store.project.labels) {
          const painted = recordings
            .flatMap((trace) => trace.texts)
            .find((p) => p.text === label.text);
          expect(painted, label.text).toBeDefined();
          expect(painted!.x).toBeCloseTo(label.x, 6);
          expect(Math.abs(painted!.y - label.y)).toBeLessThanOrEqual(
            label.size,
          );
        }
      }
      const svg = new DOMParser().parseFromString(
        await text(await TestBed.inject(SvgEncoder).encode(store.project)),
        'image/svg+xml',
      );
      expect(svg.querySelector('parsererror')).toBeNull();
      const writer = new SvgDocumentWriter(
        size.width,
        size.height,
        'Ordinary GN4 output',
      );
      const vector = new SvgRecordingContext(
        writer,
        () => null,
        () => null,
      );
      drawSymbols(vector, sorted);
      const expectedSymbols = new DOMParser().parseFromString(
        writer.finish().join(''),
        'image/svg+xml',
      );
      const actualPaths = [...svg.querySelectorAll('path')].map(signature);
      let last = -1;
      for (const expected of [...expectedSymbols.querySelectorAll('path')].map(
        signature,
      )) {
        const at = actualPaths.findIndex(
          (value, index) => index > last && value === expected,
        );
        expect(
          at,
          'SVG preserves settlement artwork and depth order',
        ).toBeGreaterThan(last);
        last = at;
      }
      expect(expectedSymbols.querySelector('path')).not.toBeNull();
      const roadWriter = new SvgDocumentWriter(
        size.width,
        size.height,
        'Edited road',
      );
      drawPath(
        new SvgRecordingContext(
          roadWriter,
          () => null,
          () => null,
        ),
        editedRoad,
      );
      const expectedRoad = new DOMParser().parseFromString(
        roadWriter.finish().join(''),
        'image/svg+xml',
      );
      for (const expected of [...expectedRoad.querySelectorAll('path')].map(
        signature,
      ))
        expect(actualPaths).toContain(expected);
      for (const label of store.project.labels) {
        const element = [...svg.querySelectorAll('text')].find(
          (node) => node.textContent === label.text,
        );
        expect(element, `SVG name ${label.text}`).toBeDefined();
        expect(Number(element!.getAttribute('x'))).toBeCloseTo(label.x, 4);
        expect(
          Math.abs(Number(element!.getAttribute('y')) - label.y),
        ).toBeLessThanOrEqual(label.size);
      }
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);
});
