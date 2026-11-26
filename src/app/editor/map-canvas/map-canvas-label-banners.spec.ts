import { ComponentFixture, TestBed } from '@angular/core/testing';
import { labelBounds } from '../../map/label-geometry';
import { labelCssFont, type PlacedLabel } from '../../map/labels';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { mapThemePalette } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { labelFontMetrics } from '../label-fonts';
import { PngEncoder } from '../png-export';
import { MapCanvas } from './map-canvas';

const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let serial = 0;
  return {
    install() {
      vi.stubGlobal(
        'requestAnimationFrame',
        (callback: FrameRequestCallback) => {
          pending.set(++serial, callback);
          return serial;
        },
      );
      vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
    },
    drain() {
      for (let turn = 0; turn < 40 && pending.size; turn++) {
        for (const [id, callback] of [...pending])
          if (pending.delete(id)) callback(0);
      }
      expect(
        pending.size,
        'drain teardown callbacks before restoring scheduler globals',
      ).toBe(0);
    },
  };
});

type BackgroundLabel = PlacedLabel & { background?: string };
interface Shape {
  points: number[][];
  fill: unknown;
  stroke: unknown;
}
function label(extra: Partial<BackgroundLabel> = {}): BackgroundLabel {
  return {
    text: 'Wi',
    x: 256,
    y: 200,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'red',
    halo: true,
    letterSpacing: 0,
    background: 'ribbon',
    ...extra,
  };
}

describe('K1 mounted banner measurement and font readiness', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let root: HTMLElement | undefined;
  let store: EditorStore;
  let faces: ControlledFace[];
  let registered: Set<ControlledFace>;
  let fills: Shape[];
  let strokes: Shape[];
  let outlines: { left: number; top: number; width: number; height: number }[];
  let text: {
    content: string;
    x: number;
    y: number;
    font: string;
    fill: unknown;
    stroke: boolean;
  }[];
  let fontsDescriptor: PropertyDescriptor | undefined;

  class ControlledFace {
    readonly family: string;
    readonly loaded: Promise<ControlledFace>;
    status: FontFaceLoadStatus = 'unloaded';
    private resolve!: (face: ControlledFace) => void;
    constructor(name: string) {
      this.family = name;
      this.loaded = new Promise((resolve) => {
        this.resolve = resolve;
      });
      faces.push(this);
    }
    load(): Promise<ControlledFace> {
      this.status = 'loading';
      return this.loaded;
    }
    finish(): void {
      this.status = 'loaded';
      this.resolve(this);
    }
  }
  function ready(font: string): boolean {
    return [...registered].some(
      (face) =>
        face.status === 'loaded' &&
        font.includes(face.family.replace(/["']/g, '')),
    );
  }
  function ink(font: string, value: string, spacing: string) {
    const size = Number(/([\d.]+)px/.exec(font)?.[1] ?? 32);
    const factor =
      (font.includes('sans-serif') ? 1.15 : 1) *
      (font.includes('bold') ? 1.2 : 1) *
      (font.includes('italic') ? 1.1 : 1);
    const width =
      ((Array.from(value).reduce(
        (sum, ch) => sum + (ready(font) ? (ch === 'W' ? 54 : 12) : 10),
        0,
      ) *
        size) /
        32) *
        factor +
      Array.from(value).length * (parseFloat(spacing) || 0);
    return {
      width,
      left: width / 2 + size / 4,
      right: width / 2 + size / 8,
      ascent: size * 0.65,
      descent: size * 0.25,
    };
  }

  beforeEach(async () => {
    frames.install();
    fixture = undefined;
    root = undefined;
    faces = [];
    registered = new Set();
    fills = [];
    strokes = [];
    outlines = [];
    text = [];
    fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (face: ControlledFace) => {
          registered.add(face);
          return document.fonts;
        },
        has: (face: ControlledFace) => registered.has(face),
        delete: (face: ControlledFace) => registered.delete(face),
        check: (font: string) => ready(font),
        ready: Promise.resolve(),
        [Symbol.iterator]: () => registered[Symbol.iterator](),
      },
    });
    vi.stubGlobal('FontFace', ControlledFace);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([0, 1, 0, 0]))),
    );
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let state: Record<string, unknown> = {
          canvas: this,
          font: '10px serif',
          letterSpacing: '0px',
        };
        const stack: Record<string, unknown>[] = [];
        let path: number[][] = [];
        return new Proxy(
          {},
          {
            get: (_target, key) => {
              const name = String(key);
              if (name in state) return state[name];
              if (name === 'save') return () => stack.push({ ...state });
              if (name === 'restore')
                return () => {
                  state = stack.pop() ?? state;
                };
              if (name === 'beginPath')
                return () => {
                  path = [];
                };
              if (
                [
                  'moveTo',
                  'lineTo',
                  'quadraticCurveTo',
                  'bezierCurveTo',
                ].includes(name)
              )
                return (...points: number[]) => {
                  for (let i = 0; i < points.length; i += 2)
                    path.push(points.slice(i, i + 2));
                };
              if (name === 'fill')
                return () =>
                  fills.push({
                    points: path.slice(),
                    fill: state['fillStyle'],
                    stroke: state['strokeStyle'],
                  });
              if (name === 'stroke')
                return () =>
                  strokes.push({
                    points: path.slice(),
                    fill: state['fillStyle'],
                    stroke: state['strokeStyle'],
                  });
              if (name === 'strokeRect')
                return (
                  left: number,
                  top: number,
                  width: number,
                  height: number,
                ) => {
                  if (state['strokeStyle'] === '#ffd34d')
                    outlines.push({ left, top, width, height });
                };
              if (name === 'fillText' || name === 'strokeText')
                return (content: string, x: number, y: number) =>
                  text.push({
                    content,
                    x,
                    y,
                    font: String(state['font']),
                    fill: state['fillStyle'],
                    stroke: name === 'strokeText',
                  });
              if (name === 'measureText')
                return (value: string) => {
                  const box = ink(
                    String(state['font']),
                    value,
                    String(state['letterSpacing']),
                  );
                  const baseline =
                    state['textBaseline'] === 'alphabetic' ? 6 : 0;
                  return {
                    width: box.width,
                    actualBoundingBoxLeft: box.left,
                    actualBoundingBoxRight: box.right,
                    actualBoundingBoxAscent: box.ascent + baseline,
                    actualBoundingBoxDescent: box.descent - baseline,
                    alphabeticBaseline: baseline ? 0 : -6,
                  };
                };
              if (name === 'createImageData' || name === 'getImageData')
                return (...args: number[]) => {
                  const [width, height] = args.slice(-2);
                  return {
                    width,
                    height,
                    data: new Uint8ClampedArray(width * height * 4),
                  };
                };
              if (name === 'getLineDash') return () => [];
              return () => undefined;
            },
            set: (_target, key, value) => {
              state[String(key)] = value;
              return true;
            },
          },
        ) as CanvasRenderingContext2D;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback) => callback(new Blob(['PNG fixture'], { type: 'image/png' })),
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
  });

  afterEach(async () => {
    fixture?.destroy();
    fixture = undefined;
    root?.remove();
    TestBed.resetTestingModule();
    for (const face of faces) face.finish();
    await Promise.allSettled(faces.map((face) => face.loaded));
    await pump();
    frames.drain();
    if (fontsDescriptor)
      Object.defineProperty(document, 'fonts', fontsDescriptor);
    else Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function pump(): Promise<void> {
    for (let turn = 0; turn < 8; turn++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      frames.drain();
    }
  }
  async function mount(entry: BackgroundLabel): Promise<void> {
    const project = createMapProject({ width: 512, height: 512 });
    project.labels.push(entry);
    store.loadProject(project);
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement;
    document.body.appendChild(root!);
    fixture.detectChanges();
    await fixture.whenStable();
    await pump();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    store.selectTool('select-label');
    store.selectLabelAt({ x: entry.x, y: entry.y });
    store.endLabelDrag();
    expect(store.selectedLabelIndex()).toBe(0);
    await pump();
  }
  function fit(): { left: number; top: number; width: number; height: number } {
    const entry = store.project.labels[0];
    const measured = labelFontMetrics(entry);
    expect(
      measured,
      `${entry.font}: banners use measured run ink, not an estimate`,
    ).toBeDefined();
    const expected = ink(
      labelCssFont(entry),
      entry.text,
      `${entry.letterSpacing}px`,
    );
    expect(measured!.width).toBeCloseTo(expected.width);
    const bounds = labelBounds(entry, measured);
    expect(bounds.left).toBeLessThan(entry.x - expected.left);
    expect(bounds.left + bounds.width).toBeGreaterThan(
      entry.x + expected.right,
    );
    expect(bounds.top).toBeLessThan(entry.y - expected.ascent);
    expect(bounds.top + bounds.height).toBeGreaterThan(
      entry.y + expected.descent,
    );
    expect(
      fills.some((paint) => paint.points.length > 0),
      'live canvas paints a banner',
    ).toBe(true);
    const points = fills.flatMap((paint) => paint.points);
    expect(Math.min(...points.map((point) => point[0]))).toBeLessThan(
      entry.x - expected.left,
    );
    expect(Math.max(...points.map((point) => point[0]))).toBeGreaterThan(
      entry.x + expected.right,
    );
    expect(Math.min(...points.map((point) => point[1]))).toBeLessThan(
      entry.y - expected.ascent,
    );
    expect(Math.max(...points.map((point) => point[1]))).toBeGreaterThan(
      entry.y + expected.descent,
    );
    const outline = outlines.at(-1);
    expect(outline, 'live canvas has a selection outline').toBeDefined();
    expect(outline!.left).toBeLessThanOrEqual(bounds.left);
    expect(outline!.left + outline!.width).toBeGreaterThanOrEqual(
      bounds.left + bounds.width,
    );
    expect(outline!.top).toBeLessThanOrEqual(bounds.top);
    expect(outline!.top + outline!.height).toBeGreaterThanOrEqual(
      bounds.top + bounds.height,
    );
    return bounds;
  }

  it('K1 measured system-font banners refit overhang after text size font weight style and spacing edits', async () => {
    await mount(label());
    fit();
    for (const edit of [
      () => store.setLabelText('WiWi'),
      () => store.setLabelSize(48),
      () => store.setLabelFont('sans'),
      () => store.setLabelBold(true),
      () => store.setLabelItalic(true),
      () => store.setLabelLetterSpacing(4),
    ]) {
      const before = fit();
      fills = [];
      outlines = [];
      edit();
      await pump();
      const after = fit();
      expect(after.width).toBeGreaterThan(before.width);
      expect(text.at(-1)?.font).toBe(labelCssFont(store.project.labels[0]));
    }
  });

  it('K1 a delayed bundled face refits live banner and selection bounds without another edit', async () => {
    await mount(label({ font: 'almendra', background: 'scroll' }));
    await vi.waitFor(() => expect(faces.length).toBeGreaterThan(0));
    const before = fit();
    const snapshot = serializeProject(store.project);
    const revision = store.documentRevision();
    fills = [];
    strokes = [];
    outlines = [];
    for (const face of faces) face.finish();
    await pump();
    const after = fit();
    expect(after.width).toBeGreaterThan(before.width);
    expect(serializeProject(store.project)).toBe(snapshot);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canvasMessage()).toBe('');
  });

  it('K1 themed live banners agree with PNG without changing their text or selected style', async () => {
    await mount(label({ background: 'plaque' }));
    expect(text.some((paint) => paint.content === 'Wi')).toBe(true);
    expect(fills.some((paint) => paint.points.length > 0)).toBe(true);
    const entry = { ...store.project.labels[0] };
    for (const theme of ['parchment', 'monochrome', 'coloured'] as const) {
      fills = [];
      text = [];
      store.setTheme(theme);
      await pump();
      const artwork = fills.filter((paint) => paint.points.length > 0);
      expect(artwork.length).toBeGreaterThan(0);
      expect(
        strokes.some(
          (paint) =>
            paint.points.length > 0 &&
            paint.stroke === mapThemePalette(theme).ink,
        ),
      ).toBe(true);
      expect(
        text.filter((paint) => !paint.stroke).map((paint) => paint.content),
      ).toContain('Wi');
      expect(
        text.filter((paint) => paint.stroke && paint.content === 'Wi'),
      ).toEqual([]);
      expect(store.project.labels[0]).toEqual(entry);
      const liveFills = artwork.map((paint) => ({
        points: paint.points,
        fill: paint.fill,
      }));
      const liveStrokes = strokes
        .filter((paint) => paint.points.length > 0)
        .map((paint) => ({ points: paint.points, stroke: paint.stroke }));
      const liveText = text
        .filter((paint) => paint.content === 'Wi' && !paint.stroke)
        .at(-1);
      fills = [];
      strokes = [];
      text = [];
      await new PngEncoder().encode(store.project);
      const pngFills = fills
        .filter((paint) => paint.points.length > 0)
        .map((paint) => ({ points: paint.points, fill: paint.fill }));
      const pngStrokes = strokes
        .filter((paint) => paint.points.length > 0)
        .map((paint) => ({ points: paint.points, stroke: paint.stroke }));
      expect(pngFills.length).toBeGreaterThan(0);
      expect(liveFills.slice(-pngFills.length)).toEqual(pngFills);
      expect(liveStrokes.slice(-pngStrokes.length)).toEqual(pngStrokes);
      expect(
        text.filter((paint) => paint.content === 'Wi' && !paint.stroke).at(-1),
      ).toEqual(liveText);
    }
  });
});
