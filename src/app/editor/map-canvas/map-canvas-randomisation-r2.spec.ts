import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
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
      for (let turn = 0; turn < 30 && callbacks.size; turn++)
        for (const [id, callback] of [...callbacks])
          if (callbacks.delete(id)) callback(0);
      expect(
        callbacks.size,
        'mounted frame queue drains, including teardown callbacks',
      ).toBe(0);
    },
  };
});

function contextFor(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  return new Proxy(
    { canvas },
    {
      get: (target, key) => {
        if (key === 'canvas') return target.canvas;
        if (key === 'createImageData' || key === 'getImageData')
          return (...args: number[]) => {
            const [width, height] = args.slice(-2);
            return {
              width,
              height,
              data: new Uint8ClampedArray(width * height * 4),
            };
          };
        if (key === 'measureText') return () => ({ width: 8 });
        if (key === 'getLineDash') return () => [];
        return () => undefined;
      },
      set: () => true,
    },
  ) as unknown as CanvasRenderingContext2D;
}

describe('R2 mounted Single pointer placement', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let root: HTMLElement;
  let host: HTMLElement;
  let store: EditorStore;

  beforeEach(async () => {
    const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let context = contexts.get(this);
        if (!context) {
          context = contextFor(this);
          contexts.set(this, context);
        }
        return context;
      },
    );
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
      providers: [
        EditorStore,
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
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
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 512, 512),
    );
    frames.drain();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
    frames.drain();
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
    });
    host.dispatchEvent(event);
    frames.drain();
  }

  it('R2 mixed Single preferences place once at press and Redo restores the sampled record', () => {
    const preferences = store as EditorStore & {
      setSymbolRandomisation(
        effect: 'size' | 'rotation' | 'mirror' | 'variant',
        enabled: boolean,
      ): void;
    };
    expect(
      typeof preferences.setSymbolRandomisation,
      'independent preferences are available to the mounted editor',
    ).toBe('function');
    preferences.setSymbolRandomisation('rotation', true);
    preferences.setSymbolRandomisation('mirror', true);
    store.selectTool('place-symbol');
    store.selectSymbolKind('conifer');
    store.setSymbolScale(1.35);
    pointer('pointerdown', 80, 90);
    expect(store.project.symbols).toHaveLength(1);
    const record = { ...store.project.symbols[0] };
    expect(record.x).toBeCloseTo(80, 10);
    expect(record.y).toBeCloseTo(90, 10);
    expect(record.kind).toBe('conifer');
    expect(record.scale).toBe(1.35);
    expect(record.rotation).not.toBe(0);
    expect(record.rotation).toBeDefined();
    pointer('pointermove', 100, 110);
    pointer('pointermove', 140, 150);
    pointer('pointerup', 140, 150);
    expect(store.project.symbols).toEqual([record]);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    preferences.setSymbolRandomisation('size', true);
    preferences.setSymbolRandomisation('rotation', false);
    preferences.setSymbolRandomisation('mirror', false);
    store.redo();
    expect(store.project.symbols).toEqual([record]);
    expect(store.activeSymbolKind()).toBe('conifer');
    expect(store.symbolScale()).toBe(1.35);
  });
});
