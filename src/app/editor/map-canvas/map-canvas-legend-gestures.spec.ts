import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen } from '../../map/coordinates';
import type { LabelFont } from '../../map/labels';
import { createMapProject, type MapProject } from '../../map/map-project';
import type { SymbolKind } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import * as legendMeasurement from '../legend-text-measure';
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
        'teardown callbacks drained before restoring globals',
      ).toBe(0);
    },
  };
});
interface LegendRecord {
  visible: boolean;
  style: 'aged' | 'torn' | 'double-frame';
  title: string;
  titleFont: LabelFont;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: { kind: SymbolKind; label: string }[];
}
interface Editing {
  setLegendEditing?: (active: boolean) => void;
  applyLegendEdit?: (change: {
    type: 'visibility';
    visible: boolean;
  }) => unknown;
}
describe('LG1 public mounted legend editing', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let root: HTMLElement | undefined;
  let host: HTMLElement;
  let store: EditorStore;
  let text: { value: string; font: string }[];
  let paintedWidths: number[];
  let faces: LocalFace[];
  let registered: Set<LocalFace>;
  let fontsDescriptor: PropertyDescriptor | undefined;
  class LocalFace {
    status = 'loading';
    readonly loaded: Promise<LocalFace>;
    private resolve!: (face: LocalFace) => void;
    constructor(readonly family: string) {
      this.loaded = new Promise((resolve) => {
        this.resolve = resolve;
      });
      faces.push(this);
    }
    load() {
      return this.loaded;
    }
    finish() {
      this.status = 'loaded';
      this.resolve(this);
    }
  }
  beforeEach(async () => {
    frames.install();
    text = [];
    paintedWidths = [];
    faces = [];
    registered = new Set();
    fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (face: LocalFace) => {
          registered.add(face);
          return document.fonts;
        },
        has: (face: LocalFace) => registered.has(face),
        check: () => [...registered].some((face) => face.status === 'loaded'),
      },
    });
    vi.stubGlobal('FontFace', LocalFace);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([0, 1, 0, 0]))),
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 512,
      bottom: 512,
      width: 512,
      height: 512,
      toJSON: () => ({}),
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let state: Record<string, unknown> = {
          canvas: this,
          globalAlpha: 1,
          font: '10px serif',
          letterSpacing: '0px',
        };
        const stack: Record<string, unknown>[] = [];
        let pathX: number[] = [];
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
                  pathX = [];
                };
              if (
                [
                  'moveTo',
                  'lineTo',
                  'quadraticCurveTo',
                  'bezierCurveTo',
                ].includes(name)
              )
                return (...values: number[]) => {
                  for (let index = 0; index < values.length; index += 2)
                    pathX.push(values[index]);
                };
              if (name === 'rect')
                return (x: number, _y: number, width: number) => {
                  pathX.push(x, x + width);
                };
              if (name === 'fillRect')
                return (_x: number, _y: number, width: number) =>
                  paintedWidths.push(width);
              if (name === 'fill')
                return () => {
                  if (pathX.length)
                    paintedWidths.push(Math.max(...pathX) - Math.min(...pathX));
                };
              if (name === 'fillText')
                return (value: string) =>
                  text.push({ value, font: String(state['font']) });
              if (name === 'measureText')
                return (value: string) => {
                  const ready = [...registered].some(
                    (face) =>
                      face.status === 'loaded' &&
                      String(state['font']).includes(face.family),
                  );
                  const width = value.length * (ready ? 20 : 10);
                  return {
                    width,
                    actualBoundingBoxLeft: 3,
                    actualBoundingBoxRight: width + 5,
                    actualBoundingBoxAscent: 16,
                    actualBoundingBoxDescent: 7,
                    alphabeticBaseline: 0,
                  };
                };
              if (
                name === 'createLinearGradient' ||
                name === 'createRadialGradient'
              )
                return () => ({ addColorStop: () => undefined });
              if (name === 'createPattern')
                return () => ({ setTransform: () => undefined });
              if (name === 'getLineDash') return () => [];
              if (name === 'getImageData' || name === 'createImageData')
                return (...args: number[]) => {
                  const [width, height] = args.slice(-2);
                  return {
                    width,
                    height,
                    data: new Uint8ClampedArray(width * height * 4),
                  };
                };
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
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        ...('LEGEND_TEXT_MEASURE' in legendMeasurement
          ? [{ provide: legendMeasurement.LEGEND_TEXT_MEASURE, useValue: legendMeasurement.measureLegendText }]
          : []),
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
  });
  afterEach(async () => {
    fixture?.destroy();
    fixture = undefined;
    root?.remove();
    root = undefined;
    TestBed.resetTestingModule();
    for (const face of faces) face.finish();
    await Promise.all(faces.map((face) => face.loaded));
    await pump();
    frames.drain();
    if (fontsDescriptor)
      Object.defineProperty(document, 'fonts', fontsDescriptor);
    else Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function pump() {
    for (let turn = 0; turn < 8; turn++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      frames.drain();
    }
  }
  function legend(): LegendRecord {
    const value = (store.project as MapProject & { legend?: LegendRecord })
      .legend;
    expect(value).toBeDefined();
    return value!;
  }
  async function mount(extra: Partial<LegendRecord> = {}) {
    const map: MapProject & { legend?: LegendRecord } = createMapProject({
      width: 512,
      height: 512,
    });
    map.legend = {
      visible: true,
      style: 'aged',
      title: 'Legend',
      titleFont: 'serif',
      x: 60,
      y: 40,
      width: 300,
      height: 160,
      entries: [{ kind: 'city', label: 'Cities' }],
      ...extra,
    };
    store.loadProject(map);
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    fixture.detectChanges();
    await fixture.whenStable();
    await pump();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = root.querySelector<HTMLElement>('.stage')!;
    expect(host).not.toBeNull();
    expect(
      text.some((run) => run.value === map.legend!.title),
      'visible legend is drawn on the mounted canvas',
    ).toBe(true);
  }
  function editing(): Editing {
    const value = store as EditorStore & Editing;
    expect(value.setLegendEditing).toBeTypeOf('function');
    value.setLegendEditing!(true);
    return value;
  }
  function pointer(
    target: EventTarget,
    type: string,
    x: number,
    y: number,
    button = 0,
  ) {
    const event = new MouseEvent(type, {
      clientX: x,
      clientY: y,
      button,
      buttons: type === 'pointerup' ? 0 : button === 1 ? 4 : 1,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
    });
    target.dispatchEvent(event);
  }
  function gesture(
    from: { x: number; y: number },
    deltas: { x: number; y: number }[],
    button = 0,
  ) {
    const origin = mapToScreen(store.view(), from);
    pointer(host, 'pointerdown', origin.x, origin.y, button);
    for (const delta of deltas)
      pointer(
        host,
        'pointermove',
        origin.x + delta.x,
        origin.y + delta.y,
        button,
      );
    const last = deltas.at(-1)!;
    pointer(host, 'pointerup', origin.x + last.x, origin.y + last.y, button);
  }

  it('LG1 zoomed multi-event move is one map-space edit and out-and-back movement preserves redo', async () => {
    await mount();
    editing();
    store.zoomAt({ x: 256, y: 256 }, 2);
    const before = structuredClone(legend());
    const terrain = store.project.terrain.slice();
    const revision = store.documentRevision();
    gesture({ x: before.x + 20, y: before.y + 20 }, [
      { x: 20, y: 10 },
      { x: 40, y: 30 },
    ]);
    await pump();
    expect(legend()).toEqual({
      ...before,
      x: before.x + 40 / store.view().scale,
      y: before.y + 30 / store.view().scale,
    });
    expect(store.project.terrain).toEqual(terrain);
    expect(store.project.symbols).toEqual([]);
    expect(store.documentRevision()).toBeGreaterThan(revision);
    store.undo();
    expect(legend()).toEqual(before);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    const undoneRevision = store.documentRevision();
    editing();
    gesture({ x: before.x + 20, y: before.y + 20 }, [
      { x: 30, y: 30 },
      { x: 0, y: 0 },
    ]);
    expect(legend()).toEqual(before);
    expect(store.documentRevision()).toBe(undoneRevision);
    expect(store.canRedo()).toBe(true);
    store.redo();
    expect(legend().x).not.toBe(before.x);
  });

  it('LG1 resize grows the panel in one step and content floor prevents inward truncation', async () => {
    await mount();
    editing();
    const before = structuredClone(legend());
    const scale = store.view().scale;
    gesture(
      { x: before.x + before.width - 1, y: before.y + before.height - 1 },
      [
        { x: 30 * scale, y: 20 * scale },
        { x: 60 * scale, y: 40 * scale },
      ],
    );
    expect(legend()).toMatchObject({
      width: before.width + 60,
      height: before.height + 40,
    });
    store.undo();
    expect(legend()).toEqual(before);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(legend().width).toBe(before.width + 60);
    editing();
    const larger = structuredClone(legend());
    gesture(
      { x: larger.x + larger.width - 1, y: larger.y + larger.height - 1 },
      [{ x: -1000 * scale, y: -1000 * scale }],
    );
    await pump();
    expect(legend().width).toBeGreaterThan('Cities'.length * 10 + 8);
    expect(legend().height).toBeGreaterThan(2 * (16 + 7));
    expect(text.some((run) => run.value === 'Cities')).toBe(true);
  });

  it('LG3 clipped oversized panels stay pinned while pan and hidden hit targets retain their behavior', async () => {
    await mount({ width: 900, height: 800, x: -20, y: -20 });
    store.selectTool('place-symbol');
    const controls = editing();
    const before = structuredClone(legend());
    const scale = store.view().scale;
    gesture({ x: 25, y: 25 }, [{ x: 30 * scale, y: 20 * scale }]);
    expect(legend()).toEqual({ ...before, x: 0, y: 0 });
    expect(store.canUndo()).toBe(false);
    const moved = structuredClone(legend());
    const view = { ...store.view() };
    gesture({ x: 25, y: 25 }, [{ x: 20, y: 10 }], 1);
    expect(legend()).toEqual(moved);
    expect(store.view()).not.toEqual(view);
    const panned = { ...store.view() };
    document.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    gesture({ x: 25, y: 25 }, [{ x: 10, y: 20 }]);
    document.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: ' ',
        code: 'Space',
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(legend()).toEqual(moved);
    expect(store.view()).not.toEqual(panned);
    expect(controls.applyLegendEdit).toBeTypeOf('function');
    text = [];
    controls.applyLegendEdit!({ type: 'visibility', visible: false });
    await pump();
    expect(
      text.some((run) => run.value === 'Legend' || run.value === 'Cities'),
    ).toBe(false);
    const hidden = structuredClone(legend());
    expect(store.activeToolId()).toBe('place-symbol');
    expect(store.project.symbols).toEqual([]);
    const position = mapToScreen(store.view(), { x: 25, y: 25 });
    pointer(host, 'pointerdown', position.x, position.y);
    pointer(host, 'pointerup', position.x, position.y);
    expect(store.project.symbols).toHaveLength(1);
    expect(legend()).toEqual(hidden);
  });

  it('LG1 legend-only bundled face redraws with Labels hidden without adding a document edit', async () => {
    await mount({
      title: 'Northern Walled Cities',
      titleFont: 'almendra',
      width: 1,
    });
    store.setLayerVisible('labels', false);
    await pump();
    expect(
      faces.length,
      'a visible legend requests its bundled face independently of Labels',
    ).toBeGreaterThan(0);
    const revision = store.documentRevision();
    const fallbackWidth = Math.max(...paintedWidths);
    expect(Number.isFinite(fallbackWidth)).toBe(true);
    text = [];
    paintedWidths = [];
    for (const face of faces) face.finish();
    await pump();
    expect(
      text.some(
        (run) =>
          run.value === legend().title && run.font.includes('FMG Almendra'),
      ),
    ).toBe(true);
    expect(
      Math.max(...paintedWidths),
      'settled font ink refits the visible panel',
    ).toBeGreaterThan(fallbackWidth);
    expect(store.documentRevision()).toBe(revision);
  });
});
