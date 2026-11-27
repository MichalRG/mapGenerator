import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import { MapCanvas } from './map-canvas';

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
      for (let turn = 0; turn < 30 && callbacks.size; turn++) {
        for (const [id, callback] of [...callbacks]) if (callbacks.delete(id)) callback(0);
      }
      expect(callbacks.size, 'R1 mounted canvas frame queue drains').toBe(0);
    },
  };
});

interface CanvasDrawing {
  drawSymbolOutline(context: CanvasRenderingContext2D): void;
}

function initContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  let state: Record<PropertyKey, unknown> = { canvas, globalAlpha: 1 };
  const stack: Record<PropertyKey, unknown>[] = [];
  return new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key in state) return state[key];
        if (key === 'save') return () => stack.push({ ...state });
        if (key === 'restore') return () => {
          const previous = stack.pop();
          if (!previous) throw new Error('Unbalanced R1 canvas restore');
          state = previous;
        };
        if (key === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
        if (key === 'createImageData' || key === 'getImageData')
          return (...args: number[]) => {
            const [width, height] = args.slice(-2);
            return { width, height, data: new Uint8ClampedArray(width * height * 4) };
          };
        if (key === 'measureText') return () => ({ width: 8 });
        if (key === 'getLineDash') return () => [];
        return () => undefined;
      },
      set: (_target, key, value) => { state[key] = value; return true; },
    },
  ) as unknown as CanvasRenderingContext2D;
}

function outlineRecording(): {
  context: CanvasRenderingContext2D;
  corners: number[][];
  widths: number[];
  dashes: number[][];
} {
  let matrix = [1, 0, 0, 1, 0, 0];
  let lineWidth = 1,
    dash: number[] = [];
  const stack: { matrix: number[]; lineWidth: number; dash: number[] }[] = [],
    corners: number[][] = [],
    widths: number[] = [],
    dashes: number[][] = [];
  const apply = (x: number, y: number) => [
    matrix[0] * x + matrix[2] * y + matrix[4],
    matrix[1] * x + matrix[3] * y + matrix[5],
  ];
  const compose = (n: number[]) => {
    const m = matrix;
    matrix = [
      m[0] * n[0] + m[2] * n[1],
      m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3],
      m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4],
      m[1] * n[4] + m[3] * n[5] + m[5],
    ];
  };
  const stroke = () => {
    const scale = Math.hypot(matrix[0], matrix[1]);
    widths.push(lineWidth * scale);
    dashes.push(dash.map((value) => value * scale));
  };
  const methods: Record<string, (...args: number[]) => unknown> = {
    save: () => stack.push({ matrix: matrix.slice(), lineWidth, dash: dash.slice() }),
    restore: () => {
      const previous = stack.pop()!;
      matrix = previous.matrix;
      lineWidth = previous.lineWidth;
      dash = previous.dash;
    },
    translate: (x, y) => compose([1, 0, 0, 1, x, y]),
    rotate: (angle) =>
      compose([Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]),
    scale: (x, y) => compose([x, 0, 0, y, 0, 0]),
    transform: (...values) => compose(values),
    setTransform: (...values) => {
      matrix = values;
    },
    resetTransform: () => {
      matrix = [1, 0, 0, 1, 0, 0];
    },
    stroke,
    strokeRect: (x, y, w, h) => {
      corners.push(apply(x, y), apply(x + w, y), apply(x + w, y + h), apply(x, y + h));
      stroke();
    },
    rect: (x, y, w, h) =>
      corners.push(apply(x, y), apply(x + w, y), apply(x + w, y + h), apply(x, y + h)),
    moveTo: (x, y) => corners.push(apply(x, y)),
    lineTo: (x, y) => corners.push(apply(x, y)),
  };
  const context = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'setLineDash'
          ? (values: number[]) => {
              dash = values.slice();
            }
          : (methods[String(key)] ?? (() => undefined)),
      set: (_target, key, value) => {
        if (key === 'lineWidth') lineWidth = Number(value);
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { context, corners, widths, dashes };
}

describe('R1 mounted canvas placement and selection', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let root: HTMLElement;
  let host: HTMLElement;

  beforeEach(async () => {
    const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      let context = contexts.get(this);
      if (!context) {
        context = initContext(this);
        contexts.set(this, context);
      }
      return context;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore, { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 42 }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = root.querySelector<HTMLElement>('.stage')!;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 512));
    frames.drain();
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  function pointer(type: string, x: number, y: number): void {
    const screen = mapToScreen(store.view(), { x, y });
    const event = new MouseEvent(type, {
      clientX: screen.x,
      clientY: screen.y,
      button: 0,
      bubbles: true,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
      clientX: { value: screen.x },
      clientY: { value: screen.y },
    });
    host.dispatchEvent(event);
    frames.drain();
  }

  function click(x: number, y: number): void {
    pointer('pointerdown', x, y);
    pointer('pointerup', x, y);
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('R1 one registered pointer press and drag places one randomised symbol and one undo step', () => {
    const pref = store as EditorStore & {
      setSymbolRandomisation(effect: 'size' | 'rotation' | 'mirror' | 'variant', enabled: boolean): void;
    };
    expect(
      typeof pref.setSymbolRandomisation,
      'R1 randomisation is available to the mounted editor',
    ).toBe('function');
    for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
      pref.setSymbolRandomisation(effect, true);
    store.selectTool('place-symbol');
    pointer('pointerdown', 80, 90);
    pointer('pointermove', 100, 110);
    pointer('pointermove', 140, 150);
    pointer('pointerup', 140, 150);
    expect(store.project.symbols).toHaveLength(1);
    expect(store.project.symbols[0].x).toBeCloseTo(80, 10);
    expect(store.project.symbols[0].y).toBeCloseTo(90, 10);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
  });

  it('R1 hover Select Erase and outline share the rotated inclusive square and existing layer gates', async () => {
    const symbol = Object.assign(
      { kind: 'conifer' as const, x: 128, y: 128, scale: 1.35, name: 'Rotated tree' },
      { rotation: 45, mirror: true },
    );
    store.project.symbols.push(symbol);
    const half = (SYMBOL_DESIGN_SIZE * symbol.scale) / 2;
    const inside = { x: symbol.x + half * 1.2, y: symbol.y };
    const outside = { x: symbol.x + half * 0.95, y: symbol.y + half * 0.95 };
    const edge = { x: symbol.x + half * Math.SQRT2, y: symbol.y };
    store.selectTool('select-symbol');
    pointer('pointermove', inside.x, inside.y);
    await settle();
    expect(root.querySelector('[role="tooltip"]')?.textContent).toBe(symbol.name);
    click(inside.x, inside.y);
    expect(store.selectedSymbolIndex()).toBe(0);
    const outline = outlineRecording();
    (fixture.componentInstance as unknown as CanvasDrawing).drawSymbolOutline(outline.context);
    const expected = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ].map(([x, y]) => [symbol.x + (x - y) / Math.SQRT2, symbol.y + (x + y) / Math.SQRT2]);
    const uniqueCorners = [
      ...new Map(outline.corners.map((p) => [p.map((n) => n.toFixed(7)).join(','), p])).values(),
    ];
    expect(uniqueCorners).toHaveLength(expected.length);
    for (const corner of expected)
      expect(
        uniqueCorners.some(
          (actual) => Math.hypot(actual[0] - corner[0], actual[1] - corner[1]) < 1e-8,
        ),
      ).toBe(true);
    expect(outline.widths.at(-1)).toBeCloseTo(1.5 / store.view().scale, 10);
    expect(outline.dashes.at(-1)).toEqual([6 / store.view().scale, 4 / store.view().scale]);
    click(outside.x, outside.y);
    expect(store.selectedSymbolIndex()).toBe(-1);
    pointer('pointermove', outside.x, outside.y);
    await settle();
    expect(root.querySelector('.stage')).not.toBeNull();
    expect(store.project.symbols[0].name).toBe(symbol.name);
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
    click(edge.x, edge.y);
    expect(store.selectedSymbolIndex()).toBe(0);
    click(outside.x, outside.y);
    store.setLayerLocked('symbols', true);
    pointer('pointermove', inside.x, inside.y);
    await settle();
    expect(root.querySelector('[role="tooltip"]')?.textContent).toBe(symbol.name);
    click(inside.x, inside.y);
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectTool('erase-symbol');
    click(inside.x, inside.y);
    expect(store.project.symbols).toEqual([symbol]);
    store.setLayerLocked('symbols', false);
    store.setLayerVisible('symbols', false);
    store.selectTool('select-symbol');
    pointer('pointermove', inside.x, inside.y);
    await settle();
    expect(root.querySelector('.stage')).not.toBeNull();
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
    click(inside.x, inside.y);
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.selectTool('erase-symbol');
    click(inside.x, inside.y);
    expect(store.project.symbols).toEqual([symbol]);
    store.setLayerVisible('symbols', true);
    click(outside.x, outside.y);
    expect(store.project.symbols).toEqual([symbol]);
    click(inside.x, inside.y);
    expect(store.project.symbols).toEqual([]);
    store.undo();
    expect(store.project.symbols[0]).toEqual(symbol satisfies PlacedSymbol);
  });
});
