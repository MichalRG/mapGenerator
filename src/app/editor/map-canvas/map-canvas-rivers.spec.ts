import { ComponentFixture, TestBed } from '@angular/core/testing';
import { distanceToSegment, mapToScreen, type Point } from '../../map/coordinates';
import { buildDetailProject } from '../../map/detail-project';
import { createMapProject } from '../../map/map-project';
import { hitTestPath, pathSegments, samplePlacedPath } from '../../map/path-geometry';
import { drawPath, seaRouteDash } from '../../map/path-render';
import { MAX_PATH_WIDTH, PATH_HIT_TOLERANCE_PX, type PlacedPath } from '../../map/paths';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { mapThemePalette } from '../../map/themes';
import { EditorStore, FREEHAND_PATH_SEED_SOURCE } from '../editor-store';
import { PngEncoder, snapshotProject } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TileEncoder } from '../tile-encoder';
import { MapCanvas } from './map-canvas';

const palette = mapThemePalette('coloured');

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
      expect(callbacks.size, 'W2 frame queue drains including fixture destruction').toBe(0);
    },
  };
});

class RiverGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, colour: string): void { this.stops.push([offset, colour]); }
}

interface RiverTraceStyle {
  fill: string | RiverGradient;
  stroke: string | RiverGradient;
  width: number;
  composite: string;
  dash: number[];
  offset: number;
  cap: string;
  join: string;
  alpha: number;
  clips: Point[][][];
}
interface RiverTraceOp extends RiverTraceStyle {
  kind: 'fill' | 'stroke';
  rings: Point[][];
  closed: boolean;
  arcs: { x: number; y: number; radius: number }[];
  curves: number[][];
}
interface RiverCanvasTrace {
  ctx: CanvasRenderingContext2D;
  ops: RiverTraceOp[];
  transforms: [string, number, number][];
}

function recording(canvas: HTMLCanvasElement): RiverCanvasTrace {
  const ops: RiverTraceOp[] = [], transforms: [string, number, number][] = [];
  let rings: Point[][] = [], arcs: RiverTraceOp['arcs'] = [], curves: number[][] = [], closed = false;
  let style: RiverTraceStyle = {
    fill: '', stroke: '', width: 1, composite: 'source-over', dash: [], offset: 0, cap: 'butt', join: 'miter',
    alpha: 1, clips: [],
  };
  const saved: RiverTraceStyle[] = [];
  const paint = (kind: RiverTraceOp['kind']) => {
    ops.push({ ...style, dash: [...style.dash], clips: structuredClone(style.clips), kind, rings: structuredClone(rings),
      arcs: structuredClone(arcs), curves: structuredClone(curves), closed });
  };
  const state: Record<string, unknown> = {
    canvas,
    createLinearGradient: (...axis: number[]) => new RiverGradient(axis),
    clip: () => style.clips.push(structuredClone(rings)),
    save: () => saved.push({ ...style, dash: [...style.dash], clips: [...style.clips] }),
    restore: () => { style = saved.pop() ?? style; },
    clearRect: () => { ops.length = 0; transforms.length = 0; },
    beginPath: () => { rings = []; arcs = []; curves = []; closed = false; },
    moveTo: (x: number, y: number) => rings.push([{ x, y }]),
    lineTo: (x: number, y: number) => rings.at(-1)?.push({ x, y }),
    closePath: () => { closed = true; },
    bezierCurveTo: (...values: number[]) => { curves.push(values); },
    arc: (x: number, y: number, radius: number) => arcs.push({ x, y, radius }),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    setLineDash: (dash: number[]) => { style.dash = [...dash]; },
    getLineDash: () => [...style.dash],
    translate: (x: number, y: number) => transforms.push(['translate', x + 0, y + 0]),
    scale: (x: number, y: number) => transforms.push(['scale', x, y]),
    createImageData: (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    measureText: () => ({ width: 8 }),
  };
  const ctx = new Proxy(state, {
    get: (target, key) => key === 'globalAlpha' ? style.alpha : key in target ? target[String(key)] : () => {},
    set(target, key, value) {
      if (key === 'fillStyle') style.fill = value;
      if (key === 'strokeStyle') style.stroke = value;
      if (key === 'lineWidth') style.width = value;
      if (key === 'globalCompositeOperation') style.composite = String(value);
      if (key === 'lineDashOffset') style.offset = value;
      if (key === 'lineCap') style.cap = String(value);
      if (key === 'lineJoin') style.join = String(value);
      if (key === 'globalAlpha') style.alpha = Number(value);
      target[String(key)] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops, transforms };
}

function winding(ring: readonly Point[], q: Point): number {
  let result = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
    if (a.y <= q.y && b.y > q.y && cross > 0) result++;
    if (a.y > q.y && b.y <= q.y && cross < 0) result--;
  }
  return result;
}

function paintAt(ops: readonly RiverTraceOp[], point: Point): string | null {
  let color: string | null = null;
  for (const op of ops) {
    if (!op.clips.every((clip) => clip.reduce((sum, ring) => sum + winding(ring, point), 0) !== 0)) continue;
    const covered = op.kind === 'fill'
      ? op.rings.reduce((sum, ring) => sum + winding(ring, point), 0) !== 0 ||
        op.arcs.some((a) => Math.hypot(point.x - a.x, point.y - a.y) < a.radius)
      : op.rings.some((ring) => ring.some((a, i) => {
        const b = ring[i + 1] ?? (op.closed ? ring[0] : undefined);
        return b !== undefined && distanceToSegment(point, a, b) <= op.width / 2;
      })) || op.arcs.some((a) => Math.abs(Math.hypot(point.x - a.x, point.y - a.y) - a.radius) <= op.width / 2);
    if (covered) {
      const value = op.kind === 'fill' ? op.fill : op.stroke;
      color = op.composite === 'destination-out' ? null : value instanceof RiverGradient ? gradientColour(value, point) : value;
    }
  }
  return color;
}

function gradientColour(gradient: RiverGradient, point: Point): string {
  const [x0, y0, x1, y1] = gradient.axis, dx = x1 - x0, dy = y1 - y0;
  const t = Math.max(0, Math.min(1, ((point.x - x0) * dx + (point.y - y0) * dy) / (dx * dx + dy * dy)));
  const rgb = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
  const first = gradient.stops[0][1], last = gradient.stops.at(-1)![1];
  const a = rgb(first), b = rgb(last === 'transparent' || /^rgba\(.*,\s*0\)$/.test(last) ? palette.terrainColors[0] : last);
  return '#' + a.map((channel, i) => Math.round(channel + (b[i] - channel) * t).toString(16).padStart(2, '0')).join('');
}

function widthAt(width: number, t: number): number {
  return width * (1 - 0.875 * (1 - t) ** 2);
}

function crossSection(path: PlacedPath, fraction: number) {
  const samples = samplePlacedPath(path);
  const lengths = samples.slice(1).map((p, i) => Math.hypot(p.x - samples[i].x, p.y - samples[i].y));
  let distance = lengths.reduce((a, b) => a + b, 0) * fraction;
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i];
    if (length === 0) continue;
    if (distance <= length || i === lengths.length - 1) {
      const a = samples[i], b = samples[i + 1], t = distance / length;
      return {
        center: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        normal: { x: -(b.y - a.y) / length, y: (b.x - a.x) / length },
      };
    }
    distance -= length;
  }
  throw new Error('test fixture must contain a nonzero reach');
}

function shifted(point: Point, normal: Point, amount: number): Point {
  return { x: point.x + normal.x * amount, y: point.y + normal.y * amount };
}

function expectBand(ops: readonly RiverTraceOp[], path: PlacedPath) {
  expect(ops.some((op) => op.kind === 'fill' && op.fill === palette.river), 'water band is visible').toBe(true);
  const gradient = ops.find((op) => op.kind === 'fill' && op.fill instanceof RiverGradient)?.fill;
  const samples = samplePlacedPath(path);
  const length = samples.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - samples[i].x, p.y - samples[i].y), 0);
  for (const t of [0.1, 0.5, 0.9]) {
    const { center, normal } = crossSection(path, t);
    const width = widthAt(path.width, t), bank = Math.min(1, width * 0.12);
    const wet = gradient instanceof RiverGradient && length * (1 - t) < 2 * path.width;
    expect(paintAt(ops, center)).toBe(wet ? gradientColour(gradient, center) : palette.river);
    const bankColour = paintAt(ops, shifted(center, normal, width / 2 - bank / 2));
    if (wet) {
      const bankGradient = new RiverGradient(gradient.axis);
      bankGradient.addColorStop(0, palette.ink);
      bankGradient.addColorStop(1, palette.terrainColors[0]);
      expect(bankColour).toBe(gradientColour(bankGradient, shifted(center, normal, width / 2 - bank / 2)));
    } else expect(bankColour).toBe(palette.ink);
    expect(paintAt(ops, shifted(center, normal, width / 2 + 0.2))).toBeNull();
  }
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('W2 SVG could not be read'));
    reader.readAsText(blob);
  });
}

describe('W2 public editor and export river contracts', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore, host: HTMLElement;
  let traces: Map<HTMLCanvasElement, RiverCanvasTrace>, encoded: HTMLCanvasElement[];
  const points = [{ x: 100, y: 200 }, { x: 420, y: 200 }];
  const path = (): PlacedPath => ({ kind: 'river', width: MAX_PATH_WIDTH, geometry: 'linear', points: structuredClone(points) });

  beforeEach(async () => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let trace = traces.get(this);
      if (!trace) { trace = recording(this); traces.set(this, trace); }
      return trace.ctx;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['W2 recorded PNG'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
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
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  async function settle() {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    frames.drain();
  }
  async function mount() {
    fixture = TestBed.createComponent(MapCanvas);
    document.body.appendChild(fixture.nativeElement);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = fixture.nativeElement.querySelector('.stage') as HTMLElement;
    expect(host).not.toBeNull();
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 512));
  }
  function pointer(type: string, point: Point) {
    const screen = mapToScreen(store.view(), point);
    const event = new MouseEvent(type, { clientX: screen.x, clientY: screen.y, bubbles: true,
      button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true } });
    host.dispatchEvent(event);
    frames.drain();
  }
  function itemOps(): RiverTraceOp[] {
    const matches = [...traces.values()].filter((trace) =>
      trace.ops.some((op) => op.kind === 'fill' && op.fill === palette.river));
    expect(matches.length, 'mounted items canvas paints the water band').toBeGreaterThan(0);
    return matches[0].ops;
  }

  it('W2 mounted click drafts and freehand previews keep their ink bands when committed with Wobble', async () => {
    store.selectTool('draw-path');
    store.selectPathKind('river');
    store.setPathWidth(24);
    await mount();
    for (const point of [points[0], { x: 260, y: 230 }, points[1]]) {
      pointer('pointerdown', point);
      pointer('pointerup', point);
    }
    expect(store.project.paths).toEqual([]);
    const draft: PlacedPath = { kind: 'river', width: store.pathWidth(), points: [...store.draftPath()!] };
    expectBand(itemOps(), draft);
    store.finishPath();
    await settle();
    expect(store.project.paths[0].geometry).toBeUndefined();
    expectBand(itemOps(), store.project.paths[0]);
    for (const wobble of ['off', 'high'] as const) {
      store.loadProject(createMapProject({ width: 512, height: 512 }));
      store.selectTool('draw-path');
      store.selectPathKind('river');
      store.setPathWidth(24);
      store.setFreehandEnabled(true);
      store.setPathWobble(wobble);
      pointer('pointerdown', points[0]);
      pointer('pointermove', { x: 260, y: 220 });
      pointer('pointermove', points[1]);
      expect(store.project.paths).toEqual([]);
      expectBand(itemOps(), store.freehandPathPreview()!);
      pointer('pointerup', points[1]);
      expect(store.project.paths).toHaveLength(1);
      expect(store.project.paths[0].geometry).toBe('linear');
      expect(store.freehandPathPreview()).toBeNull();
      expectBand(itemOps(), store.project.paths[0]);
    }
  });

  it('W2 select and erase use the band tolerance at every zoom including coincident rivers and layer gates', () => {
    for (const scale of [0.5, 1, 4, 16]) {
      const tolerance = PATH_HIT_TOLERANCE_PX / scale;
      const river = path();
      const sourceMiss = { x: 120, y: 200 + widthAt(river.width, 20 / 320) / 2 + tolerance + 0.3 };
      expect(hitTestPath([river], sourceMiss, scale)).toBe(-1);
      expect(hitTestPath([river], { x: 420 + tolerance, y: 200 }, scale)).toBe(0);
      expect(hitTestPath([river], { x: 420 + tolerance + 0.01, y: 200 }, scale)).toBe(-1);
      const coincident: PlacedPath = { ...river, points: [points[0], points[0], points[0]] };
      expect(hitTestPath([coincident], { x: 100 + tolerance, y: 200 }, scale)).toBe(0);
      expect(hitTestPath([coincident], { x: 100 + tolerance + 0.01, y: 200 }, scale)).toBe(-1);
      for (const candidate of [river, coincident]) {
        for (const action of ['select-path', 'erase-path'] as const) {
          const project = createMapProject({ width: 512, height: 512 });
          project.paths.push(structuredClone(candidate), structuredClone(candidate));
          store.loadProject(project);
          store.setViewportSize(512, 512);
          store.resetView();
          store.zoomAt({ x: 0, y: 0 }, scale / store.view().scale);
          store.selectTool(action);
          const miss = candidate === river ? sourceMiss : { x: 100 + tolerance + 0.01, y: 200 };
          if (action === 'select-path') {
            store.selectPathAt(miss);
            expect(store.selectedPathIndex()).toBe(-1);
          } else {
            store.erasePathAt(miss);
            expect(store.project.paths).toHaveLength(2);
          }
          const hit = candidate === river ? { x: 260, y: 200 } : points[0];
          for (const gate of ['hidden', 'locked']) {
            if (gate === 'hidden') store.setLayerVisible('paths', false);
            else store.setLayerLocked('paths', true);
            store.selectPathAt(hit);
            store.erasePathAt(hit);
            expect(store.selectedPathIndex()).toBe(-1);
            expect(store.project.paths).toHaveLength(2);
            store.setLayerVisible('paths', true);
            store.setLayerLocked('paths', false);
          }
          if (action === 'select-path') {
            store.selectPathAt(hit);
            expect(store.selectedPathIndex()).toBe(1);
            store.endPathDrag();
          } else {
            const first = store.project.paths[0];
            store.erasePathAt(hit);
            expect(store.project.paths).toHaveLength(1);
            expect(store.project.paths[0]).toBe(first);
          }
        }
      }
    }
  });

  it('W2 selected silhouette and saved handles follow width and handle edits without a centreline mark', async () => {
    store.project.paths.push(path());
    store.selectTool('select-path');
    await mount();
    pointer('pointerdown', { x: 260, y: 200 });
    pointer('pointerup', { x: 260, y: 200 });
    expect(store.selectedPathIndex()).toBe(0);
    async function check() {
      await settle();
      const current = store.project.paths[0];
      expectBand(itemOps(), current);
      const overlays = [...traces.values()].filter((trace) =>
        trace.ops.some((op) => op.kind === 'stroke' && op.stroke === '#ffd34d'));
      expect(overlays.length, 'selected path overlay exists').toBeGreaterThan(0);
      const overlay = overlays.at(-1)!;
      const { center, normal } = crossSection(current, 0.5);
      expect(paintAt(overlay.ops, shifted(center, normal, widthAt(current.width, 0.5) / 2 + 0.4 / store.view().scale))).toBe('#ffd34d');
      expect(paintAt(overlay.ops, center), 'the river interior is not highlighted').toBeNull();
      const handles = overlay.ops.filter((op) => op.kind === 'fill' && op.fill === '#ffffff').flatMap((op) => op.arcs);
      for (const point of current.points) {
        expect(handles.some((a) => a.x === point.x && a.y === point.y && a.radius === 6 / store.view().scale)).toBe(true);
      }
      const tolerance = PATH_HIT_TOLERANCE_PX / store.view().scale;
      expect(hitTestPath([current], shifted(center, normal, widthAt(current.width, 0.5) / 2 + tolerance - 0.2), store.view().scale)).toBe(0);
      expect(hitTestPath([current], shifted(center, normal, widthAt(current.width, 0.5) / 2 + tolerance + 0.2), store.view().scale)).toBe(-1);
    }
    await check();
    store.setPathWidth(16);
    await check();
    // A selected handle must beat a later overlapping path.
    store.project.paths.push({ kind: 'road', width: 12, geometry: 'linear',
      points: [{ x: 420, y: 150 }, { x: 420, y: 250 }] });
    pointer('pointerdown', points[1]);
    pointer('pointermove', { x: 420, y: 280 });
    pointer('pointerup', { x: 420, y: 280 });
    expect(store.selectedPathIndex()).toBe(0);
    expect(store.project.paths[0].points).toEqual([points[0], { x: 420, y: 280 }]);
    expect(store.project.paths[1].points).toEqual([{ x: 420, y: 150 }, { x: 420, y: 250 }]);
    await check();
  });

  it('W2 reopened and clipped rivers retain their records versions and validation while gaining the band', () => {
    const legacy = createMapProject({ width: 512, height: 512 });
    const smooth = path();
    delete smooth.geometry;
    legacy.paths.push(smooth);
    for (const version of [1, 2]) {
      const file = JSON.parse(serializeProject(legacy)) as Record<string, unknown>;
      file['version'] = version;
      delete file['regions'];
      const reopened = parseProjectFile(JSON.stringify(file));
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.paths).toEqual(legacy.paths);
      const saved = JSON.parse(serializeProject(reopened.project)) as { version: number };
      expect(saved.version).toBe(3);
    }
    for (const linear of [false, true]) {
      const project = createMapProject({ width: 512, height: 512 });
      const saved = path();
      if (!linear) delete saved.geometry;
      project.paths.push(saved);
      const serialized = serializeProject(project);
      const file = JSON.parse(serialized) as { version: number; paths: Record<string, unknown>[] };
      expect(file.version).toBe(linear ? 4 : 3);
      expect(Object.keys(file.paths[0]).sort()).toEqual((linear ? ['kind', 'width', 'points', 'geometry'] : ['kind', 'width', 'points']).sort());
      const reopened = parseProjectFile(serialized);
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.paths).toEqual(project.paths);
      expect(serializeProject(reopened.project)).toBe(serialized);
      const trace = recording(document.createElement('canvas'));
      drawPath(trace.ctx, reopened.project.paths[0]);
      expectBand(trace.ops, reopened.project.paths[0]);
      expect(serializeProject(reopened.project)).toBe(serialized);
      for (const malformed of [
        { ...file.paths[0], width: 0 },
        { ...file.paths[0], points: [{ x: 0, y: 0 }] },
        { ...file.paths[0], points: [{ x: -1, y: 20 }, { x: 100, y: 20 }] },
        { ...file.paths[0], geometry: 'unsupported' },
        { ...file.paths[0], sourceWidth: 0.125 },
      ]) {
        expect(parseProjectFile(JSON.stringify({ ...file, paths: [malformed] })).ok).toBe(false);
      }
    }
    const source = createMapProject({ width: 512, height: 512 });
    source.paths.push(path());
    const before = serializeProject(source);
    const detail = buildDetailProject(source, {
      area: { x: 160, y: 128, width: 160, height: 160 }, scale: 2,
      name: 'River fragment', addCoastlineDetail: false,
    });
    expect(detail.paths).toHaveLength(1);
    expect(detail.paths[0].geometry).toBe('linear');
    expect(detail.paths[0].points[0].x).toBe(0);
    expect(detail.paths[0].points.at(-1)!.x).toBe(detail.width);
    const fragment = structuredClone(detail.paths[0]);
    const trace = recording(document.createElement('canvas'));
    drawPath(trace.ctx, detail.paths[0]);
    expectBand(trace.ops, fragment);
    expect(detail.paths[0]).toEqual(fragment);
    expect(serializeProject(source)).toBe(before);
  });

  it('W2 canvas PNG adjacent tiles and vector SVG share river coverage while other path styles stay unchanged', async () => {
    const project = createMapProject({ width: 4096, height: 512 });
    const river: PlacedPath = { kind: 'river', width: 32, geometry: 'linear',
      points: [{ x: 100, y: 350 }, { x: 3900, y: 350 }] };
    project.paths.push(river);
    for (const [kind, y] of [['road', 60], ['sea-route', 160]] as const) {
      for (const linear of [true, false]) {
        const lane = y + (linear ? 0 : 40);
        project.paths.push({ kind, width: 4, points: [{ x: 100, y: lane }, { x: 2000, y: lane + 20 }, { x: 3900, y: lane }],
          ...(linear ? { geometry: 'linear' as const } : {}) });
      }
    }
    const committed = structuredClone(project.paths);
    store.loadProject(project);
    store.selectTool('select-path');
    store.selectPathAt({ x: 2000, y: 350 });
    store.endPathDrag();
    await mount();
    const canvas = itemOps().filter((op) => {
      const value = op.kind === 'fill' ? op.fill : op.stroke;
      return value instanceof RiverGradient || value === palette.ink || value === palette.river;
    });
    expectBand(canvas, river);
    expect(store.selectedPathIndex()).toBe(0);
    expect([...traces.values()].some((trace) => trace.ops.some((op) => op.stroke === '#ffd34d'))).toBe(true);
    await TestBed.inject(PngEncoder).encode(store.project);
    const png = traces.get(encoded.at(-1)!)!;
    expectBand(png.ops, river);
    // Keep an unsaved draft alive for tile and SVG exports as well.
    store.selectTool('draw-path');
    store.selectPathKind('river');
    store.addPathPoint({ x: 200, y: 450 });
    store.addPathPoint({ x: 3800, y: 450 });
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(snapshotProject(store.project), undefined, undefined, {
      format: 'png', scale: 1, tileSize: 2048,
    });
    expect(job.grid.tiles.map((tile) => tile.x)).toEqual([0, 2048]);
    const outputs = [png];
    try {
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const trace = traces.get(encoded.at(-1)!)!;
        expect(trace.transforms).toContainEqual(['translate', -tile.x + 0, -tile.y + 0]);
        outputs.push(trace);
        expectBand(trace.ops, river);
      }
    } finally { job.release(); }
    for (const trace of outputs) {
      for (const x of [2047.5, 2048.5]) {
        const width = widthAt(river.width, (x - 100) / 3800);
        for (const dy of [0, width / 2 - 0.5, width / 2 + 1]) {
          expect(paintAt(trace.ops, { x, y: 350 + dy })).toBe(paintAt(canvas, { x, y: 350 + dy }));
        }
      }
      expect(paintAt(trace.ops, { x: 3900.1, y: 350 })).toBeNull();
      expect(paintAt(trace.ops, { x: 2000, y: 450 })).toBeNull();
      expect(trace.ops.some((op) => op.stroke === '#ffd34d' || op.fill === '#ffd34d' || op.fill === '#ffffff')).toBe(false);
      for (const other of committed.filter((p) => p.kind !== 'river')) {
        const color = other.kind === 'road' ? palette.road : palette.seaRoute;
        const strokes = trace.ops.filter((op) => op.kind === 'stroke' && op.stroke === color);
        const stroke = strokes.find((op) => (op.curves.length === 0) === (other.geometry === 'linear'))!;
        expect(stroke).toBeDefined();
        expect(stroke.width).toBe(other.width);
        expect(stroke.cap).toBe('round');
        expect(stroke.join).toBe('round');
        expect(stroke.dash).toEqual(other.kind === 'road' ? [] : seaRouteDash(other.width));
        expect(stroke.offset).toBe(0);
        if (other.geometry === 'linear') expect(stroke.rings).toEqual([other.points]);
        else expect(stroke.curves).toEqual(pathSegments(other.points).map((s) => [s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y]));
        expect(hitTestPath([other], { x: other.points[0].x, y: other.points[0].y + other.width / 2 + PATH_HIT_TOLERANCE_PX }, 1)).toBe(0);
        expect(hitTestPath([other], { x: other.points.at(-1)!.x + other.width / 2 + PATH_HIT_TOLERANCE_PX + 0.1, y: other.points.at(-1)!.y }, 1)).toBe(-1);
      }
    }
    const svg = new DOMParser().parseFromString(await readBlob(await TestBed.inject(SvgEncoder).encode(store.project)), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    const water = [...svg.querySelectorAll(`path[fill="${palette.river}"]`)];
    const banks = [...svg.querySelectorAll(`path[fill="${palette.ink}"]`)];
    expect(water.length).toBeGreaterThan(0);
    expect(banks.length).toBeGreaterThan(0);
    function vectorRings(element: Element): Point[][] {
      const data = element.getAttribute('d')!;
      expect(data).not.toMatch(/[CQAHV]/i);
      const rings: Point[][] = [];
      for (const command of data.matchAll(/([MLZ])([^MLZ]*)/gi)) {
        const values = (command[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number);
        if (command[1].toUpperCase() === 'M') rings.push([]);
        for (let i = 0; i < values.length; i += 2) rings.at(-1)!.push({ x: values[i], y: values[i + 1] });
      }
      return rings;
    }
    function vectorPaint(value: string): string | RiverGradient {
      const id = /^url\(#([^)]+)\)$/.exec(value)?.[1];
      if (!id) return value;
      const definition = svg.getElementById(id)!;
      expect(definition.localName).toBe('linearGradient');
      const gradient = new RiverGradient(['x1', 'y1', 'x2', 'y2'].map((key) => Number(definition.getAttribute(key))));
      for (const stop of definition.querySelectorAll('stop')) {
        const offset = stop.getAttribute('offset')!;
        gradient.addColorStop(parseFloat(offset) / (offset.endsWith('%') ? 100 : 1), stop.getAttribute('stop-color')!);
      }
      return gradient;
    }
    const vectors: RiverTraceOp[] = [...svg.querySelectorAll('path')].filter((element) =>
      !element.closest('defs') && [element.getAttribute('fill'), element.getAttribute('stroke')].some((value) =>
        value === palette.river || value === palette.ink || value?.startsWith('url(')),
    ).map((element) => {
      const stroke = element.getAttribute('stroke') ?? '';
      const clips: Point[][][] = [];
      for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
        const id = /^url\(#([^)]+)\)$/.exec(ancestor.getAttribute('clip-path') ?? '')?.[1];
        if (id) {
          const definition = svg.getElementById(id);
          expect(definition?.querySelector('path')).not.toBeNull();
          clips.push([...definition!.querySelectorAll('path')].flatMap(vectorRings));
        }
      }
      return { kind: stroke && stroke !== 'none' ? 'stroke' : 'fill', rings: vectorRings(element),
        fill: vectorPaint(element.getAttribute('fill') ?? ''), stroke: vectorPaint(stroke),
        width: Number(element.getAttribute('stroke-width') ?? 0), composite: 'source-over', dash: [], offset: 0,
        cap: 'butt', join: 'round', arcs: [], curves: [], closed: /Z/i.test(element.getAttribute('d') ?? ''), alpha: 1, clips };
    });
    expectBand(vectors, river);
    for (const x of [200, 1500, 2047.5, 2048.5, 3800, 3899.99, 3900.1]) {
      for (const dy of [0, 2, 8, 15, 17]) {
        expect(paintAt(vectors, { x, y: 350 + dy })).toBe(paintAt(canvas, { x, y: 350 + dy }));
      }
    }
    expect(svg.querySelector('path[stroke="#ffd34d"]')).toBeNull();
    for (const other of committed.filter((p) => p.kind !== 'river')) {
      const color = other.kind === 'road' ? palette.road : palette.seaRoute;
      expect(svg.querySelector(`path[stroke="${color}"]`)).not.toBeNull();
    }
    store.cancelPath();
    store.selectTool('select-path');
    store.zoomAt({ x: 0, y: 0 }, 1 / store.view().scale);
    for (const other of store.project.paths.filter((p) => p.kind !== 'river')) {
      const { center, normal } = crossSection(other, 0.37);
      store.selectPathAt(center);
      store.endPathDrag();
      await settle();
      expect(store.project.paths[store.selectedPathIndex()]).toBe(other);
      const overlay = [...traces.values()].find((trace) =>
        trace.ops.some((op) => op.kind === 'stroke' && op.stroke === '#ffd34d'))!;
      expect(overlay, 'non-river selection highlight exists').toBeDefined();
      expect(paintAt(overlay.ops, center)).toBe('#ffd34d');
      expect(paintAt(overlay.ops, shifted(center, normal, other.width / 2 + 2 / store.view().scale))).toBeNull();
    }
    store.setLayerVisible('paths', false);
    await TestBed.inject(PngEncoder).encode(store.project);
    expect(traces.get(encoded.at(-1)!)!.ops.some((op) => op.kind === 'fill' && op.fill === palette.river)).toBe(false);
    const hiddenSvg = await readBlob(await TestBed.inject(SvgEncoder).encode(store.project));
    expect(hiddenSvg).not.toContain(`fill="${palette.river}"`);
    const hiddenTiles = await TestBed.inject(TileEncoder).prepareSnapshot(snapshotProject(store.project), undefined, undefined, {
      format: 'png', scale: 1, tileSize: 2048,
    });
    try {
      for (const tile of hiddenTiles.grid.tiles) {
        await hiddenTiles.encodeTile(tile);
        expect(traces.get(encoded.at(-1)!)!.ops.some((op) => op.kind === 'fill' && op.fill === palette.river)).toBe(false);
      }
    } finally { hiddenTiles.release(); }
    expect(store.project.paths).toEqual(committed);
  });
});
