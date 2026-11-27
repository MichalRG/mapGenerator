import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  LABEL_HIT_TOLERANCE_PX,
  labelCssFont,
  type LabelFont,
  type PlacedLabel,
} from '../../map/labels';
import { createMapProject, type MapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let serial = 0;
  const install = () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pending.set(++serial, callback);
      return serial;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
  };
  install();
  return {
    install,
    drain() {
      for (let turn = 0; turn < 40 && pending.size; turn++)
        for (const [id, callback] of [...pending])
          if (pending.delete(id)) callback(0);
      expect(
        pending.size,
        'N1 teardown-generated Konva frames drain before globals are restored',
      ).toBe(0);
    },
  };
});

interface DrawnText {
  method: 'fillText' | 'strokeText';
  text: string;
  font: string;
  x: number;
  y: number;
  angle: number;
  ready: boolean;
}
interface Outline {
  points: { x: number; y: number }[];
}

function label(
  font = 'almendra',
  extra: Partial<PlacedLabel> = {},
): PlacedLabel {
  return {
    text: 'Wi',
    x: 256,
    y: 200,
    size: 32,
    font: font as LabelFont,
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 2,
    ...extra,
  };
}
function map(labels: PlacedLabel[] = []): MapProject {
  const project = createMapProject({ width: 512, height: 512 });
  project.labels.push(...labels);
  return project;
}
function advance(ch: string): number {
  return ch === 'W' ? 50 : ch === 'i' ? 6 : 16;
}

describe('N1 mounted label font readiness and measured selection', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let root: HTMLElement | undefined;
  let store: EditorStore;
  let faces: ControlledFace[];
  let registered: Set<ControlledFace>;
  let draws: DrawnText[];
  let outlines: Outline[];
  let originalFonts: PropertyDescriptor | undefined;
  let requested: Map<number, string>;
  let nextAsset: number;

  class ControlledFace {
    readonly family: string;
    readonly style: string;
    readonly weight: string;
    readonly path: string;
    readonly loaded: Promise<ControlledFace>;
    status: FontFaceLoadStatus = 'unloaded';
    private resolve!: (value: ControlledFace) => void;
    private reject!: (error: Error) => void;
    constructor(
      name: string,
      source: string | BufferSource,
      descriptors: FontFaceDescriptors = {},
    ) {
      this.family = name;
      this.style = descriptors.style ?? 'normal';
      this.weight = descriptors.weight ?? 'normal';
      if (typeof source === 'string')
        throw new Error('N1 fixture expects fetched static font bytes');
      const bytes =
        source instanceof ArrayBuffer
          ? new Uint8Array(source)
          : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
      this.path = requested.get(bytes[0]) ?? '';
      this.loaded = new Promise((resolveFace, reject) => {
        this.resolve = resolveFace;
        this.reject = reject;
      });
      void this.loaded.catch(() => undefined);
      faces.push(this);
    }
    load(): Promise<ControlledFace> {
      if (this.status === 'unloaded') this.status = 'loading';
      return this.loaded;
    }
    finish(): void {
      if (this.status === 'error') return;
      this.status = 'loaded';
      this.resolve(this);
    }
    fail(): void {
      if (this.status === 'loaded') return;
      this.status = 'error';
      this.reject(new Error(`N1 font asset failed: ${this.path}`));
    }
  }

  const fontReady = (font: string) =>
    [...registered].some(
      (face) =>
        face.status === 'loaded' &&
        font.includes(face.family.replace(/["']/g, '')),
    );

  beforeEach(async () => {
    frames.install();
    fixture = undefined;
    root = undefined;
    faces = [];
    registered = new Set();
    draws = [];
    outlines = [];
    requested = new Map();
    nextAsset = 0;
    originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (face: ControlledFace) => {
          registered.add(face);
          return document.fonts;
        },
        delete: (face: ControlledFace) => registered.delete(face),
        has: (face: ControlledFace) => registered.has(face),
        check: (font: string) => fontReady(font),
        ready: Promise.resolve(),
        [Symbol.iterator]: () => registered[Symbol.iterator](),
      } as unknown as FontFaceSet,
    });
    vi.stubGlobal('FontFace', ControlledFace);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          typeof input === 'string' || input instanceof URL
            ? String(input)
            : input.url,
          document.baseURI,
        );
        expect(url.pathname).toContain('/fonts/');
        const token = ++nextAsset;
        requested.set(token, url.pathname);
        return new Response(new Uint8Array([token, 0, 1, 0]), {
          headers: { 'Content-Type': 'font/ttf' },
        });
      }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        const state: Record<string, unknown> = {
          canvas: this,
          font: '10px sans-serif',
          letterSpacing: '0px',
        };
        let x = 0,
          y = 0,
          angle = 0;
        let path: { x: number; y: number }[] = [];
        const stack: {
          state: Record<string, unknown>;
          x: number;
          y: number;
          angle: number;
        }[] = [];
        return new Proxy(state, {
          get: (target, key) => {
            if (key in target) return target[String(key)];
            if (key === 'save')
              return () => stack.push({ state: { ...state }, x, y, angle });
            if (key === 'restore')
              return () => {
                const previous = stack.pop();
                if (previous) {
                  Object.assign(state, previous.state);
                  x = previous.x;
                  y = previous.y;
                  angle = previous.angle;
                }
              };
            if (key === 'translate')
              return (dx: number, dy: number) => {
                x += Math.cos(angle) * dx - Math.sin(angle) * dy;
                y += Math.sin(angle) * dx + Math.cos(angle) * dy;
              };
            if (key === 'rotate')
              return (value: number) => {
                angle += value;
              };
            if (key === 'beginPath')
              return () => {
                path = [];
              };
            if (key === 'moveTo' || key === 'lineTo')
              return (px: number, py: number) => path.push({ x: px, y: py });
            if (key === 'stroke')
              return () => outlines.push({ points: path.slice() });
            if (key === 'strokeRect')
              return (
                left: number,
                top: number,
                width: number,
                height: number,
              ) => {
                outlines.push({
                  points: [
                    { x: left, y: top },
                    { x: left + width, y: top },
                    { x: left + width, y: top + height },
                    { x: left, y: top + height },
                  ],
                });
              };
            if (key === 'createImageData' || key === 'getImageData')
              return (...args: number[]) => {
                const [width, height] = args.slice(-2);
                return {
                  width,
                  height,
                  data: new Uint8ClampedArray(width * height * 4),
                };
              };
            if (key === 'measureText')
              return (text: string) => {
                const ready = fontReady(String(state['font']));
                const width =
                  Array.from(text).reduce(
                    (sum, ch) => sum + (ready ? advance(ch) : 10),
                    0,
                  ) +
                  Array.from(text).length *
                    (parseFloat(String(state['letterSpacing'])) || 0);
                const middle = state['textBaseline'] === 'middle';
                return {
                  width,
                  actualBoundingBoxLeft: width / 2 + 3,
                  actualBoundingBoxRight: width / 2 + 5,
                  actualBoundingBoxAscent: middle ? 19 : 26,
                  actualBoundingBoxDescent: middle ? 7 : 0,
                  fontBoundingBoxAscent: middle ? 18 : 25,
                  fontBoundingBoxDescent: middle ? 16 : 9,
                  emHeightAscent: middle ? 19 : 26,
                  emHeightDescent: middle ? 19 : 12,
                  alphabeticBaseline: middle ? -7 : 0,
                };
              };
            if (key === 'fillText' || key === 'strokeText')
              return (text: string, dx: number, dy: number) => {
                const middleY =
                  dy - (state['textBaseline'] === 'alphabetic' ? 7 : 0);
                draws.push({
                  method: key,
                  text,
                  font: String(state['font']),
                  x: x + Math.cos(angle) * dx - Math.sin(angle) * middleY,
                  y: y + Math.sin(angle) * dx + Math.cos(angle) * middleY,
                  angle,
                  ready: fontReady(String(state['font'])),
                });
              };
            if (key === 'getLineDash') return () => [];
            return () => undefined;
          },
          set: (target, key, value) => {
            target[String(key)] = value;
            return true;
          },
        }) as unknown as CanvasRenderingContext2D;
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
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
    if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
    else Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function pump(): Promise<void> {
    for (let turn = 0; turn < 8; turn++) {
      await new Promise<void>((done) => setTimeout(done, 0));
      frames.drain();
    }
  }
  async function mount(project: MapProject): Promise<void> {
    store.loadProject(project);
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root!);
    fixture.detectChanges();
    await fixture.whenStable();
    frames.drain();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    await pump();
  }
  async function pendingFace(file: string): Promise<ControlledFace> {
    await vi.waitFor(() => {
      expect(
        faces.some((face) => face.path.endsWith(file)),
        `font preparation requests ${file}`,
      ).toBe(true);
    });
    return faces.find((face) => face.path.endsWith(file))!;
  }
  async function readyFace(file: string): Promise<void> {
    const face = await pendingFace(file);
    draws.length = 0;
    face.finish();
    await pump();
    expect(
      draws.some((draw) => draw.method === 'fillText' && draw.ready),
      'font completion alone redraws the visible label',
    ).toBe(true);
  }

  it('N1 initially visible labels redraw on font readiness without an input or project change', async () => {
    const project = map([label('uncial-antiqua')]);
    await mount(project);
    const before = serializeProject(project);
    const revision = store.documentRevision();
    await readyFace('UncialAntiqua-Regular.ttf');
    expect(
      draws.filter((draw) => draw.method === 'fillText').at(-1)?.font,
    ).toBe(labelCssFont(project.labels[0]));
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canvasMessage()).toBe('');
  });

  it('N1 placement Open edits Undo Redo and layer reveal all request current faces and redraw when ready', async () => {
    await mount(map());
    store.selectTool('add-label');
    store.setLabelFont('medieval-sharp');
    store.placeLabel({ x: 256, y: 200 });
    await readyFace('MedievalSharp.ttf');
    store.loadProject(map([label('almendra')]));
    await readyFace('Almendra-Regular.ttf');
    store.selectTool('select-label');
    store.selectLabelAt({ x: 256, y: 200 });
    store.endLabelDrag();
    store.setLabelBold(true);
    const bold = await pendingFace('Almendra-Bold.ttf');
    store.undo();
    await pump();
    expect(store.project.labels[0].bold).toBe(false);
    draws.length = 0;
    store.redo();
    await pump();
    expect(store.project.labels[0].bold).toBe(true);
    bold.finish();
    await pump();
    expect(draws.some((draw) => draw.ready && draw.font.includes('bold'))).toBe(
      true,
    );
    store.selectLabelAt({ x: 256, y: 200 });
    store.endLabelDrag();
    store.setLabelItalic(true);
    await readyFace('Almendra-Italic.ttf');
    store.setLabelItalic(false);
    store.setLabelBold(false);
    store.setLabelFont('cinzel-decorative');
    await pendingFace('CinzelDecorative-Regular.ttf');
    store.setLabelBold(true);
    await readyFace('CinzelDecorative-Bold.ttf');
    store.undo();
    await readyFace('CinzelDecorative-Regular.ttf');
    expect(store.project.labels[0].bold).toBe(false);
    store.loadProject(map([label('pirata-one')]));
    store.setLayerVisible('labels', false);
    await pump();
    const beforeReveal = serializeProject(store.project);
    store.setLayerVisible('labels', true);
    await readyFace('PirataOne-Regular.ttf');
    expect(store.project.labels[0].font).toBe('pirata-one');
    expect(serializeProject(store.project)).not.toBe(beforeReveal);
    expect(store.canvasMessage()).toBe('');
  });

  it('N1 obsolete style hidden project and destroyed loads cannot restore state or report stale errors', async () => {
    await mount(map([label('cinzel-decorative')]));
    const regular = await pendingFace('CinzelDecorative-Regular.ttf');
    store.selectTool('select-label');
    store.selectLabelAt({ x: 256, y: 200 });
    store.endLabelDrag();
    store.setLabelBold(true);
    const afterStyle = serializeProject(store.project);
    regular.fail();
    await pump();
    expect(serializeProject(store.project)).toBe(afterStyle);
    expect(store.canvasMessage()).toBe('');
    store.loadProject(map([label('pirata-one')]));
    const hidden = await pendingFace('PirataOne-Regular.ttf');
    store.setLayerVisible('labels', false);
    const afterHide = serializeProject(store.project);
    hidden.fail();
    await pump();
    expect(serializeProject(store.project)).toBe(afterHide);
    expect(store.canvasMessage()).toBe('');
    store.loadProject(map([label('almendra')]));
    const replaced = await pendingFace('Almendra-Regular.ttf');
    store.loadProject(map([label('serif', { text: 'Replacement' })]));
    const afterOpen = serializeProject(store.project);
    replaced.fail();
    await pump();
    expect(serializeProject(store.project)).toBe(afterOpen);
    expect(store.canvasMessage()).toBe('');
    store.loadProject(map([label('medieval-sharp')]));
    const destroyed = await pendingFace('MedievalSharp.ttf');
    fixture!.destroy();
    fixture = undefined;
    const afterDestroy = serializeProject(store.project);
    draws.length = 0;
    destroyed.fail();
    await pump();
    expect(draws).toEqual([]);
    expect(serializeProject(store.project)).toBe(afterDestroy);
    expect(store.canvasMessage()).toBe('');
  });

  it('N1 a visible face failure reports a font problem without changing project or history', async () => {
    await mount(map([label('almendra'), label('pirata-one', { y: 300 })]));
    const face = await pendingFace('Almendra-Regular.ttf');
    const independent = await pendingFace('PirataOne-Regular.ttf');
    const before = serializeProject(store.project);
    const revision = store.documentRevision();
    face.fail();
    draws.length = 0;
    independent.finish();
    await pump();
    expect(store.canvasMessage()).toMatch(/font|Almendra/i);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    expect(
      draws.some(
        (draw) =>
          draw.method === 'fillText' &&
          draw.ready &&
          draw.font === labelCssFont(store.project.labels[1]),
      ),
    ).toBe(true);
  });

  it('N1 ready wide and narrow straight text is selectable across its measured ink and outlined to fit', async () => {
    await mount(map([label('almendra', { text: 'WWW' })]));
    await readyFace('Almendra-Regular.ttf');
    for (const text of ['WWW', 'iii']) {
      const current = label('almendra', { text });
      store.loadProject(map([current]));
      await pump();
      const width = Array.from(text).reduce(
        (sum, ch) => sum + advance(ch) + current.letterSpacing,
        0,
      );
      const left = current.x - width / 2 - 3;
      const right = current.x + width / 2 + 5;
      const tolerance = LABEL_HIT_TOLERANCE_PX / store.view().scale;
      outlines.length = 0;
      store.selectTool('select-label');
      store.selectLabelAt({ x: right - 1, y: current.y });
      store.endLabelDrag();
      await pump();
      expect(
        store.selectedLabelIndex(),
        `${text}: ink near the right end selects`,
      ).toBe(0);
      const outline = outlines.find(
        ({ points }) =>
          points.length > 0 &&
          Math.min(...points.map((point) => point.x)) <= left &&
          Math.max(...points.map((point) => point.x)) >= right &&
          Math.max(...points.map((point) => point.x)) -
            Math.min(...points.map((point) => point.x)) <
            right - left + tolerance * 4 + 20,
      );
      expect(outline, 'selection outline is drawn').toBeDefined();
      const xs = outline!.points.map((point) => point.x);
      expect(Math.min(...xs)).toBeLessThanOrEqual(left);
      expect(Math.max(...xs)).toBeGreaterThanOrEqual(right);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(
        right - left + tolerance * 4 + 20,
      );
      store.selectLabelAt({ x: right + tolerance + 20, y: current.y });
      store.endLabelDrag();
      expect(
        store.selectedLabelIndex(),
        `${text}: a point beyond ink and tolerance misses`,
      ).toBe(-1);
    }
  });

  it('CL3 curved fantasy glyph corners select the label and lie inside its selection polygon for both curve signs', async () => {
    await mount(map([label('almendra', { curve: 90 })]));
    await readyFace('Almendra-Regular.ttf');
    const contains = (
      points: Outline['points'],
      point: { x: number; y: number },
    ) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i],
          b = points[j];
        if (
          a.y > point.y !== b.y > point.y &&
          point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
        )
          inside = !inside;
      }
      return inside;
    };
    const host = root!.querySelector<HTMLElement>('.stage')!;
    const click = (point: { x: number; y: number }) => {
      const view = store.view(),
        bounds = host.getBoundingClientRect();
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === 'pointerdown' ? 1 : 0,
          clientX: bounds.left + point.x * view.scale + view.x,
          clientY: bounds.top + point.y * view.scale + view.y,
        });
        Object.defineProperties(event, {
          pointerId: { value: 1 },
          isPrimary: { value: true },
        });
        host.dispatchEvent(event);
      }
    };
    for (const curve of [90, -90]) {
      const current = label('almendra', { curve });
      draws.length = 0;
      store.loadProject(map([current]));
      store.selectTool('select-label');
      await pump();
      const glyph = draws
        .filter((draw) => draw.method === 'fillText' && draw.text === 'W')
        .at(-1)!;
      expect(glyph.ready).toBe(true);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = glyph.font;
      context.textBaseline = 'middle';
      context.letterSpacing = '0px';
      const ink = context.measureText('W');
      const localY =
        curve > 0 ? -ink.actualBoundingBoxAscent : ink.actualBoundingBoxDescent;
      const radius =
        Array.from(current.text).reduce(
          (sum, ch) => sum + advance(ch) + current.letterSpacing,
          0,
        ) /
        ((Math.abs(curve) * Math.PI) / 180);
      for (const localX of [
        -ink.actualBoundingBoxLeft,
        ink.actualBoundingBoxRight,
      ]) {
        const corner = {
          x:
            glyph.x +
            localX * Math.cos(glyph.angle) -
            localY * Math.sin(glyph.angle),
          y:
            glyph.y +
            localX * Math.sin(glyph.angle) +
            localY * Math.cos(glyph.angle),
        };
        const unexpandedOuter = radius + Math.abs(localY);
        const distance = Math.hypot(
          corner.x - current.x,
          corner.y - (current.y + Math.sign(curve) * radius),
        );
        expect(
          (distance - unexpandedOuter) * store.view().scale,
        ).toBeGreaterThan(LABEL_HIT_TOLERANCE_PX);
        click({ x: 20, y: 20 });
        expect(store.selectedLabelIndex()).toBe(-1);
        outlines.length = 0;
        click(corner);
        expect(store.selectedLabelIndex()).toBe(0);
        await pump();
        expect(outlines.some(({ points }) => contains(points, corner))).toBe(
          true,
        );
      }
    }
  });

  it('N1 ready curved glyphs use measured advances for drawing selection and aligned optional halo', async () => {
    const current = label('almendra', { curve: 90 });
    await mount(map([current]));
    await readyFace('Almendra-Regular.ttf');
    const fills = draws
      .filter((draw) => draw.method === 'fillText')
      .slice(-Array.from(current.text).length);
    expect(fills.map((draw) => draw.text)).toEqual(Array.from(current.text));
    const advances = Array.from(current.text).map(
      (ch) => advance(ch) + current.letterSpacing,
    );
    const total = advances.reduce((sum, value) => sum + value, 0);
    const theta = (Math.abs(current.curve!) * Math.PI) / 180;
    const radius = total / theta;
    let before = 0;
    store.selectTool('select-label');
    for (let i = 0; i < fills.length; i++) {
      const phi =
        (-total / 2 + before + (advances[i] - current.letterSpacing) / 2) /
        radius;
      before += advances[i];
      const expected = {
        x: current.x + radius * Math.sin(phi),
        y: current.y + radius - radius * Math.cos(phi),
      };
      expect(fills[i].ready).toBe(true);
      expect(fills[i].x).toBeCloseTo(expected.x, 5);
      expect(fills[i].y).toBeCloseTo(expected.y, 5);
      expect(fills[i].angle).toBeCloseTo(phi, 5);
      store.selectLabelAt(expected);
      store.endLabelDrag();
      expect(store.selectedLabelIndex()).toBe(0);
    }
    const strokes = draws
      .filter((draw) => draw.method === 'strokeText')
      .slice(-fills.length);
    expect(strokes.map((draw) => ({ ...draw, method: 'fillText' }))).toEqual(
      fills,
    );
    await pump();
    expect(
      outlines.some(
        ({ points }) =>
          points.length > 0 &&
          fills.every(
            (fill) =>
              fill.x >= Math.min(...points.map((point) => point.x)) &&
              fill.x <= Math.max(...points.map((point) => point.x)) &&
              fill.y >= Math.min(...points.map((point) => point.y)) &&
              fill.y <= Math.max(...points.map((point) => point.y)),
          ),
      ),
    ).toBe(true);
    draws.length = 0;
    store.setLabelHalo(false);
    await pump();
    expect(draws.some((draw) => draw.method === 'fillText' && draw.ready)).toBe(
      true,
    );
    expect(draws.filter((draw) => draw.method === 'strokeText')).toEqual([]);
  });
});
