import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { mapToScreen, type Point } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { PATH_HIT_TOLERANCE_PX, type PlacedPath } from '../../map/paths';
import { greyscaleColor, mapThemePalette } from '../../map/themes';
import { EditorStore, FREEHAND_PATH_SEED_SOURCE } from '../editor-store';
import { MapCanvas } from './map-canvas';

const mouthFrames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
  return {
    drain() {
      for (let turn = 0; turn < 40 && pending.size; turn++)
        for (const [id, callback] of [...pending]) if (pending.delete(id)) callback(0);
      expect(pending.size, 'W4 teardown frame queue drains').toBe(0);
    },
  };
});

class LiveMouthGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, colour: string): void { this.stops.push([offset, colour]); }
}

interface LiveMouthPaint {
  kind: 'fill' | 'stroke';
  value: unknown;
  points: Point[];
  arcs: Point[];
}

function liveRecorder(canvas: HTMLCanvasElement) {
  const paints: LiveMouthPaint[] = [];
  let clears = 0, points: Point[] = [], arcs: Point[] = [];
  let state: Record<string, unknown> = {
    fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1, lineDashOffset: 0,
  };
  const stack: typeof state[] = [];
  const target: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ ...state }),
    restore: () => { state = stack.pop()!; },
    clearRect: () => { paints.length = 0; clears++; },
    beginPath: () => { points = []; arcs = []; },
    moveTo: (x: number, y: number) => points.push({ x, y }),
    lineTo: (x: number, y: number) => points.push({ x, y }),
    arc: (x: number, y: number) => arcs.push({ x, y }),
    fill: () => paints.push({ kind: 'fill', value: state['fillStyle'], points: [...points], arcs: [...arcs] }),
    stroke: () => paints.push({ kind: 'stroke', value: state['strokeStyle'], points: [...points], arcs: [...arcs] }),
    createLinearGradient: (...axis: number[]) => new LiveMouthGradient(axis),
    createImageData: (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    measureText: () => ({ width: 8 }),
    getLineDash: () => [],
  };
  const ctx = new Proxy(target, {
    get: (object, key) => key in state ? state[String(key)] : object[String(key)] ?? (() => {}),
    set: (_object, key, value) => { state[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, clears: () => clears };
}

describe('W4 mounted mouth updates', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore, traces: Map<HTMLCanvasElement, ReturnType<typeof liveRecorder>>;
  const start = { x: 80, y: 200 }, end = { x: 420, y: 200 };
  const path = (): PlacedPath => ({
    kind: 'river', width: 24, geometry: 'linear', points: [{ ...start }, { ...end }],
  });

  beforeEach(async () => {
    traces = new Map();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let trace = traces.get(this);
      if (!trace) { trace = liveRecorder(this); traces.set(this, trace); }
      return trace.ctx;
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(512);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore, { provide: FREEHAND_PATH_SEED_SOURCE, useValue: () => 918273 }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
  });
  afterEach(() => {
    fixture?.destroy();
    fixture?.nativeElement.remove();
    fixture = undefined;
    mouthFrames.drain();
    TestBed.resetTestingModule();
    mouthFrames.drain();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    mouthFrames.drain();
  }
  async function mount() {
    fixture = TestBed.createComponent(MapCanvas);
    document.body.appendChild(fixture.nativeElement);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    const host = fixture.nativeElement.querySelector('.stage') as HTMLElement;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 512));
    return host;
  }
  function waterGradient() {
    const found = [...traces.values()].flatMap((trace) => trace.paints)
      .filter((paint) => paint.kind === 'fill' && paint.value instanceof LiveMouthGradient);
    expect(found, 'the mounted paths layer displays its wet mouth').toHaveLength(1);
    return found[0].value as LiveMouthGradient;
  }
  function expectDestination(code: number) {
    const value = waterGradient();
    expect(value.stops.at(-1)).toEqual([1, mapThemePalette(store.theme()).terrainColors[code]]);
    return value;
  }

  it('W4 click drafts freehand previews and endpoint theme and colour edits display the same wet-mouth rules', async () => {
    store.selectTool('draw-path');
    store.selectPathKind('river');
    store.setPathColorMode('theme');
    store.setPathWidth(24);
    await mount();
    store.addPathPoint(start);
    store.addPathPoint(end);
    await settle();
    const draftAxis = expectDestination(TerrainCode.Sea).axis;
    expect(store.finishPath()).toBe(true);
    await settle();
    expect(waterGradient().axis).toEqual(draftAxis);
    store.selectTool('select-path');
    store.selectPathAt(end);
    store.endPathDrag();
    store.selectPathAt(end);
    store.dragPath({ x: 400, y: 240 });
    store.endPathDrag();
    await settle();
    expect(waterGradient().axis.slice(2)).toEqual([400, 240]);
    store.setTheme('monochrome');
    store.setPathColorMode('custom');
    store.setPathColor('#ff0000');
    await settle();
    expect(expectDestination(TerrainCode.Sea).stops[0]).toEqual([0, greyscaleColor('#ff0000')]);

    store.setPathColorMode('theme');
    for (const terrain of [TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land]) {
      const project = createMapProject({ width: 512, height: 512 });
      project.terrain.fill(terrain);
      store.loadProject(project);
      store.selectTool('draw-path');
      store.selectPathKind('river');
      store.setFreehandEnabled(true);
      store.setPathWobble('off');
      expect(store.beginFreehandPath(start, mapToScreen(store.view(), start))).toBe(true);
      store.extendFreehandPath(end, mapToScreen(store.view(), end));
      await settle();
      expect(store.freehandPathPreview()).not.toBeNull();
      if (terrain === TerrainCode.Land) {
        const paints = [...traces.values()].flatMap((trace) => trace.paints);
        expect(paints.some((paint) => paint.value === mapThemePalette(store.theme()).river)).toBe(true);
        expect(paints.some((paint) => paint.value instanceof LiveMouthGradient)).toBe(false);
      } else expectDestination(terrain);
      const before = [...traces.values()].flatMap((trace) => trace.paints)
        .filter((paint) => paint.value instanceof LiveMouthGradient).map((paint) => paint.value);
      store.finishFreehandPath(end, mapToScreen(store.view(), end));
      await settle();
      expect(store.freehandPathPreview()).toBeNull();
      expect([...traces.values()].flatMap((trace) => trace.paints)
        .filter((paint) => paint.value instanceof LiveMouthGradient).map((paint) => paint.value)).toEqual(before);
    }
  });

  it('W4 terrain painting fill history and retained-path generation refresh only affected mouths once per frame', async () => {
    store.project.paths.push(path());
    await mount();
    const itemTrace = [...traces.values()].find((trace) => trace.paints.some((paint) =>
      paint.kind === 'fill' && paint.value === mapThemePalette('coloured').river))!;
    expect(itemTrace, 'a visible river body identifies the items canvas').toBeDefined();
    let pathEvents = 0;
    const subscription = store.pathsChanged.subscribe(() => pathEvents++);
    try {
      const before = itemTrace.clears();
      store.selectTool('water');
      store.setBrushRadius(8);
      store.beginStroke(end);
      store.extendStroke({ x: end.x + 1, y: end.y });
      store.endStroke();
      await settle();
      expectDestination(TerrainCode.Water);
      expect(itemTrace.clears() - before, 'affected region events coalesce into one items redraw').toBe(1);
      store.undo();
      await settle();
      expectDestination(TerrainCode.Sea);
      store.redo();
      await settle();
      expectDestination(TerrainCode.Water);

      store.selectTool('land');
      store.setPaintMode('bucket');
      store.fillAt(end);
      await settle();
      expect(itemTrace.paints.some((paint) => paint.value instanceof LiveMouthGradient)).toBe(false);
      expect(itemTrace.paints.some((paint) => paint.value === mapThemePalette('coloured').river)).toBe(true);
      store.undo();
      await settle();
      expectDestination(TerrainCode.Water);
      store.redo();
      await settle();
      expect(itemTrace.paints.some((paint) => paint.value instanceof LiveMouthGradient)).toBe(false);
      const quiet = itemTrace.clears();
      store.setPaintMode('brush');
      store.selectTool('water');
      store.beginStroke({ x: 40, y: 40 });
      store.endStroke();
      await settle();
      expect(itemTrace.clears(), 'an unrelated region does not repaint items').toBe(quiet);
      store.setGenerationClient({
        generate: async () => ({
          columns: store.project.columns, rows: store.project.rows,
          terrain: store.project.terrain.slice().fill(TerrainCode.Sea),
          biome: store.project.biome.slice().fill(0), symbols: [],
        }),
        dispose() {},
      });
      expect(await store.generateMap({ seed: 1, style: 'islands', landAmount: 0.4, decorate: false })).toBe('applied');
      await settle();
      expect(store.project.paths).toEqual([path()]);
      expectDestination(TerrainCode.Sea);
      expect(pathEvents, 'terrain-only changes need no path-change event').toBe(0);
    } finally { subscription.unsubscribe(); }
  });

  it('W4 the faded reach keeps selection handles silhouette and erase tolerance', async () => {
    store.project.paths.push(path());
    store.selectTool('select-path');
    const host = await mount();
    function pointer(type: string, point: Point) {
      const screen = mapToScreen(store.view(), point);
      const event = new MouseEvent(type, { bubbles: true, clientX: screen.x, clientY: screen.y,
        button: 0, buttons: type === 'pointerup' ? 0 : 1 });
      Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
      host.dispatchEvent(event);
    }
    const withinFade = { x: end.x - 8, y: end.y };
    pointer('pointerdown', withinFade);
    pointer('pointerup', withinFade);
    await settle();
    expect(store.selectedPathIndex()).toBe(0);
    const overlay = [...traces.values()].flatMap((trace) => trace.paints);
    const highlights = overlay.filter((paint) => paint.kind === 'stroke' && paint.value === '#ffd34d');
    expect(highlights.length).toBeGreaterThan(0);
    expect(highlights.some((paint) => paint.points.some((point) => point.y !== end.y))).toBe(true);
    const handles = overlay.filter((paint) => paint.kind === 'fill' && paint.value === '#ffffff').flatMap((paint) => paint.arcs);
    expect(handles).toEqual(expect.arrayContaining([start, end]));
    const tolerance = PATH_HIT_TOLERANCE_PX / store.view().scale;
    store.selectTool('erase-path');
    store.erasePathAt({ x: end.x + tolerance + 0.1, y: end.y });
    expect(store.project.paths).toHaveLength(1);
    store.erasePathAt({ x: end.x + tolerance - 0.1, y: end.y });
    expect(store.project.paths).toEqual([]);
  });
});
