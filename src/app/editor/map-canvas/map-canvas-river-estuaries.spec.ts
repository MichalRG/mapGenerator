import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { mapToScreen, type Point } from '../../map/coordinates';
import { createMapProject, type MapProject } from '../../map/map-project';
import type { PlacedPath } from '../../map/paths';
import { riverMouthCell } from '../../map/river-mouth';
import { EditorStore, FREEHAND_PATH_SEED_SOURCE } from '../editor-store';
import type { GenerationResult } from '../generation-protocol';
import { PngEncoder } from '../png-export';
import { MapCanvas } from './map-canvas';

const estuaryFrames = vi.hoisted(() => {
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
        for (const [id, callback] of [...pending])
          if (pending.delete(id)) callback(0);
      expect(
        pending.size,
        'teardown frames drain before restoring globals',
      ).toBe(0);
    },
  };
});

class LiveEstuaryGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }
}

interface LiveEstuaryPaint {
  kind: 'fill' | 'stroke';
  value: unknown;
  rings: Point[][];
  arcs: Point[];
}

function liveRecorder(canvas: HTMLCanvasElement) {
  const paints: LiveEstuaryPaint[] = [];
  let rings: Point[][] = [],
    arcs: Point[] = [],
    clears = 0,
    images = 0;
  let state: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
  };
  const stack: (typeof state)[] = [];
  const paint = (kind: LiveEstuaryPaint['kind']) =>
    paints.push({
      kind,
      value: state[kind === 'fill' ? 'fillStyle' : 'strokeStyle'],
      rings: structuredClone(rings),
      arcs: [...arcs],
    });
  const target: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ ...state }),
    restore: () => {
      state = stack.pop()!;
    },
    clearRect: () => {
      clears++;
      paints.length = 0;
    },
    beginPath: () => {
      rings = [];
      arcs = [];
    },
    moveTo: (x: number, y: number) => rings.push([{ x, y }]),
    lineTo: (x: number, y: number) => rings.at(-1)!.push({ x, y }),
    rect: (x: number, y: number, width: number, height: number) =>
      rings.push([
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ]),
    arc: (x: number, y: number) => arcs.push({ x, y }),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    createLinearGradient: (...axis: number[]) => new LiveEstuaryGradient(axis),
    createPattern: () => ({ setTransform() {} }),
    getLineDash: () => [],
    drawImage: () => {
      images++;
    },
    putImageData: () => {
      images++;
    },
    createImageData: (width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    measureText: () => ({ width: 8 }),
  };
  const ctx = new Proxy(target, {
    get: (object, key) =>
      key in state ? state[String(key)] : (object[String(key)] ?? (() => {})),
    set: (_object, key, value) => {
      state[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, clears: () => clears, images: () => images };
}

function projectWithShore(): MapProject {
  const project = createMapProject({ width: 512, height: 160 });
  for (let row = 0; row < project.rows; row++)
    for (let col = 0; col < project.columns; col++)
      project.terrain[row * project.columns + col] =
        col * project.cellSize < 128 ? TerrainCode.Land : TerrainCode.Sea;
  project.paths = [
    {
      kind: 'river',
      width: 4,
      geometry: 'linear',
      color: '#b04a20',
      points: [
        { x: 20, y: 64 },
        { x: 420, y: 64 },
      ],
    },
  ];
  return project;
}

function gradients(
  paints: LiveEstuaryPaint[],
  color: string,
): LiveEstuaryGradient[] {
  return paints
    .filter(
      (paint) =>
        paint.kind === 'fill' &&
        paint.value instanceof LiveEstuaryGradient &&
        paint.value.stops[0][1] === color,
    )
    .map((paint) => paint.value as LiveEstuaryGradient);
}

function inside(rings: Point[][], q: Point): boolean {
  let winding = 0;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
      if (a.y <= q.y && b.y > q.y && cross > 0) winding++;
      if (a.y > q.y && b.y <= q.y && cross < 0) winding--;
    }
  return winding !== 0;
}

describe('W6 mounted live terrain and original path contracts', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore;
  let traces: Map<HTMLCanvasElement, ReturnType<typeof liveRecorder>>;
  let encoded: HTMLCanvasElement[];

  beforeEach(async () => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let trace = traces.get(this);
        if (!trace) {
          trace = liveRecorder(this);
          traces.set(this, trace);
        }
        return trace.ctx;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encoded.push(this);
        callback(new Blob(['W6 public recording'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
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
      providers: [
        EditorStore,
        { provide: FREEHAND_PATH_SEED_SOURCE, useValue: () => 918273 },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
  });

  afterEach(() => {
    fixture?.destroy();
    fixture?.nativeElement.remove();
    fixture = undefined;
    estuaryFrames.drain();
    TestBed.resetTestingModule();
    estuaryFrames.drain();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    estuaryFrames.drain();
  }

  async function mount(project = projectWithShore()) {
    store.loadProject(project);
    fixture = TestBed.createComponent(MapCanvas);
    document.body.appendChild(fixture.nativeElement);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    expect(fixture.nativeElement.querySelector('.stage')).not.toBeNull();
  }

  function items() {
    const trace = [...traces.values()].find((candidate) =>
      candidate.paints.some(
        (paint) => paint.kind === 'fill' && paint.value === '#b04a20',
      ),
    );
    expect(trace, 'committed water identifies the items canvas').toBeDefined();
    return trace!;
  }

  function mouth(color = '#b04a20') {
    const result = gradients(items().paints, color);
    expect(result).toHaveLength(1);
    return result[0];
  }

  function expectCrossing(x: number, color = '#b04a20', y = 64) {
    mouth(color).axis.forEach((value, i) =>
      expect.soft(value).toBeCloseTo([x, y, x + 4, y][i], 8),
    );
  }

  function finalStraightCrossing(path = store.project.paths[0]) {
    const project = store.project;
    const start = path.points[0],
      end = path.points.at(-1)!;
    const row = Math.floor(start.y / project.cellSize);
    let crossing = NaN;
    for (
      let col = Math.floor(start.x / project.cellSize) + 1;
      col <= Math.floor(end.x / project.cellSize);
      col++
    ) {
      const previous = project.terrain[row * project.columns + col - 1];
      const current = project.terrain[row * project.columns + col];
      if (
        previous === TerrainCode.Land &&
        (current === TerrainCode.Sea || current === TerrainCode.Water)
      )
        crossing = col * project.cellSize;
    }
    expect(Number.isFinite(crossing)).toBe(true);
    return crossing;
  }

  async function paint(tool: 'land' | 'water', point: Point) {
    store.selectTool(tool);
    store.setBrushRadius(8);
    store.beginStroke(point);
    store.endStroke();
    await settle();
  }

  it('W6 refreshes final crossings after fixed endpoint terrain edits history and retained generation', async () => {
    await mount();
    const original = structuredClone(store.project.paths);
    const endCell = riverMouthCell(store.project, original[0].points.at(-1)!);
    const receiving = store.project.terrain[endCell];
    expectCrossing(128);
    await paint('land', { x: 168, y: 64 });
    const laterCrossing = finalStraightCrossing();
    expect(laterCrossing).toBeGreaterThan(128);
    expectCrossing(laterCrossing);
    expect(store.project.terrain[endCell]).toBe(receiving);
    store.undo();
    await settle();
    expectCrossing(128);
    store.redo();
    await settle();
    expectCrossing(laterCrossing);
    await paint('water', { x: 168, y: 64 });
    expectCrossing(finalStraightCrossing());
    expect(finalStraightCrossing()).toBe(128);
    const before = items().clears();
    await paint('water', { x: 64, y: 140 });
    expect(
      items().clears(),
      'unrelated terrain does not redraw river items',
    ).toBe(before);

    let generatedShore = 192;
    store.setGenerationClient({
      generate: async () => {
        const project = store.project;
        const terrain = project.terrain.slice();
        for (let row = 0; row < project.rows; row++)
          for (let col = 0; col < project.columns; col++)
            terrain[row * project.columns + col] =
              col * project.cellSize < generatedShore
                ? TerrainCode.Land
                : TerrainCode.Sea;
        const result: GenerationResult = {
          columns: project.columns,
          rows: project.rows,
          terrain,
          biome: project.biome.slice(),
          symbols: [],
        };
        return result;
      },
      dispose: () => {},
    });
    expect(
      await store.generateMapFromDialog({ seed: 7, decorate: false }, true),
    ).toBe('applied');
    await settle();
    expectCrossing(192);
    expect(store.project.paths).toEqual(original);
    expect(store.project.terrain[endCell]).toBe(receiving);
    store.undo();
    await settle();
    expectCrossing(128);
    store.redo();
    await settle();
    expectCrossing(192);
    generatedShore = 0;
    expect(
      await store.generateMapFromDialog({ seed: 8, decorate: false }, true),
    ).toBe('applied');
    await settle();
    const end = original[0].points.at(-1)!;
    mouth().axis.forEach((value, i) =>
      expect(value).toBeCloseTo(
        [end.x - 2 * original[0].width, end.y, end.x, end.y][i],
        8,
      ),
    );
    expect(store.project.paths).toEqual(original);
    store.undo();
    await settle();
    expectCrossing(192);
  });

  it('W6 renders click and freehand estuaries from live terrain while exports omit drafts', async () => {
    await mount();
    for (const freehand of [false, true]) {
      store.selectTool('land');
      store.setBrushRadius(8);
      store.beginStroke({ x: 200, y: 144 });
      store.selectTool('draw-path');
      store.selectPathKind('river');
      store.setPathColorMode('custom');
      store.setPathColor('#205ab0');
      store.setPathWidth(4);
      store.setFreehandEnabled(freehand);
      store.setPathWobble('off');
      const start = { x: 20, y: 112 },
        end = { x: 420, y: 112 };
      if (freehand) {
        expect(
          store.beginFreehandPath(start, mapToScreen(store.view(), start)),
        ).toBe(true);
        store.extendFreehandPath(end, mapToScreen(store.view(), end));
      } else {
        store.addPathPoint(start);
        store.addPathPoint(end);
      }
      await settle();
      expectCrossing(128, '#205ab0', 112);
      expect(store.project.paths).toHaveLength(1);
      await TestBed.inject(PngEncoder).encode(store.project);
      const output = traces.get(encoded.at(-1)!)!;
      expect(
        output.images(),
        'export includes the terrain under committed paths',
      ).toBeGreaterThan(0);
      expect(gradients(output.paints, '#b04a20')).toHaveLength(1);
      expect(gradients(output.paints, '#205ab0')).toEqual([]);
      expect(output.paints.some((entry) => entry.value === '#205ab0')).toBe(
        false,
      );
      store.extendStroke({ x: 200, y: 112 });
      store.endStroke();
      await settle();
      const draft = freehand
        ? store.freehandPathPreview()
        : store.clickPathPreview();
      expect(
        draft,
        'terrain update leaves the unsaved preview active',
      ).not.toBeNull();
      const updatedCrossing = finalStraightCrossing(draft!);
      expect(updatedCrossing).toBeGreaterThan(128);
      expectCrossing(updatedCrossing, '#205ab0', 112);
      const preview = structuredClone(mouth('#205ab0'));
      if (freehand)
        store.finishFreehandPath(end, mapToScreen(store.view(), end));
      else expect(store.finishPath()).toBe(true);
      await settle();
      expect(store.project.paths).toHaveLength(2);
      expect(mouth('#205ab0').axis).toEqual(preview.axis);
      expect(mouth('#205ab0').stops).toEqual(preview.stops);
      store.selectTool('erase-path');
      store.erasePathAt({ x: 350, y: 112 });
      await settle();
      expect(store.project.paths).toHaveLength(1);
      await paint('water', { x: 200, y: 112 });
    }
  });

  it('W6 retains invisible offshore selection erasure and original endpoint handles', async () => {
    await mount();
    const original: PlacedPath = structuredClone(store.project.paths[0]);
    const water = items().paints.filter(
      (paint) =>
        paint.kind === 'fill' &&
        (paint.value === original.color ||
          (paint.value instanceof LiveEstuaryGradient &&
            paint.value.stops[0][1] === original.color)),
    );
    expect(
      water.some((paint) => inside(paint.rings, { x: 100, y: 64 })),
      'land river remains visible',
    ).toBe(true);
    expect
      .soft(
        water.some((paint) => inside(paint.rings, { x: 350, y: 64 })),
        'saved offshore tail is not painted',
      )
      .toBe(false);
    store.selectTool('select-path');
    store.selectPathAt({ x: 350, y: 64 });
    store.endPathDrag();
    await settle();
    expect(store.selectedPathIndex()).toBe(0);
    const handles = [...traces.values()]
      .flatMap((trace) => trace.paints)
      .filter((entry) => entry.value === '#ffffff')
      .flatMap((entry) => entry.arcs);
    expect(handles).toEqual(expect.arrayContaining(original.points));
    store.selectPathAt(original.points.at(-1)!);
    store.dragPath({ x: 440, y: 72 });
    store.endPathDrag();
    await settle();
    expect(store.project.paths[0].points).toEqual([
      original.points[0],
      { x: 440, y: 72 },
    ]);
    expect(store.project.paths[0].width).toBe(original.width);
    store.undo();
    await settle();
    expect(store.project.paths[0]).toEqual(original);
    store.selectTool('erase-path');
    store.erasePathAt({ x: 350, y: 64 });
    await settle();
    expect(store.project.paths).toEqual([]);
  });
});
