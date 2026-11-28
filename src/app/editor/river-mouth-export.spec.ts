import { TestBed } from '@angular/core/testing';
import { TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { buildDetailProject } from '../map/detail-project';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { setProjectLayerHidden } from '../map/layers';
import { setProjectTexture, type TextureDrawable } from '../map/textures';
import { mapThemePalette, projectTheme, setProjectTheme } from '../map/themes';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

class ExportMouthGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, colour: string): void { this.stops.push([offset, colour]); }
}

interface ExportMouthPaint {
  kind: 'fill' | 'stroke';
  value: unknown;
  rings: Point[][];
}

function exportRecorder(canvas: HTMLCanvasElement) {
  const paints: ExportMouthPaint[] = [], translations: number[][] = [];
  let rings: Point[][] = [];
  let images = 0;
  let state: Record<string, unknown> = { globalAlpha: 1, fillStyle: '', strokeStyle: '' };
  const stack: typeof state[] = [];
  const target: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ ...state }),
    restore: () => { state = stack.pop()!; },
    createLinearGradient: (...axis: number[]) => new ExportMouthGradient(axis),
    createPattern: () => ({ setTransform() {} }),
    beginPath: () => { rings = []; },
    moveTo: (x: number, y: number) => rings.push([{ x, y }]),
    lineTo: (x: number, y: number) => rings.at(-1)!.push({ x, y }),
    rect: (x: number, y: number, width: number, height: number) =>
      rings.push([{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]),
    fill: () => paints.push({ kind: 'fill', value: state['fillStyle'], rings: structuredClone(rings) }),
    stroke: () => paints.push({ kind: 'stroke', value: state['strokeStyle'], rings: structuredClone(rings) }),
    translate: (x: number, y: number) => translations.push([x + 0, y + 0]),
    drawImage: () => { images++; },
    putImageData: () => { images++; },
    getLineDash: () => [],
    createImageData: (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    getImageData: (_x: number, _y: number, width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
    measureText: () => ({ width: 8 }),
  };
  const ctx = new Proxy(target, {
    get: (object, key) => key in state ? state[String(key)] : object[String(key)] ?? (() => {}),
    set: (_object, key, value) => { state[String(key)] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, translations, images: () => images };
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read W4 exported SVG'));
    reader.readAsText(blob);
  });
}

function fillGradient(paints: ExportMouthPaint[]): ExportMouthGradient {
  const fills = paints.filter((paint) => paint.kind === 'fill' && paint.value instanceof ExportMouthGradient);
  expect(fills, 'export has one native terminal water gradient').toHaveLength(1);
  return fills[0].value as ExportMouthGradient;
}

function inside(rings: Point[][], q: Point): boolean {
  let winding = 0;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
    if (a.y <= q.y && b.y > q.y && cross > 0) winding++;
    if (a.y > q.y && b.y <= q.y && cross < 0) winding--;
  }
  return winding !== 0;
}

describe('W4 public export boundaries', () => {
  let traces: Map<HTMLCanvasElement, ReturnType<typeof exportRecorder>>, encoded: HTMLCanvasElement[];
  beforeEach(() => {
    traces = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let trace = traces.get(this);
      if (!trace) { trace = exportRecorder(this); traces.set(this, trace); }
      return trace.ctx;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['Recorded W4 output'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
  });
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  async function png(project: MapProject) {
    await TestBed.inject(PngEncoder).encode(project);
    return traces.get(encoded.at(-1)!)!;
  }

  it('W4 inclusive partial-edge and saved detail mouths blend without adding persisted fields or relaxing validation', async () => {
    const project = createMapProject({ width: 257, height: 131 });
    for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
      for (const end of [{ x: project.width, y: 82 }, { x: 122, y: project.height },
        { x: project.width, y: project.height }]) {
        project.terrain.fill(TerrainCode.Land);
        const col = Math.min(project.columns - 1, Math.floor(end.x / project.cellSize));
        const row = Math.min(project.rows - 1, Math.floor(end.y / project.cellSize));
        project.terrain[row * project.columns + col] = terrain;
        const path: PlacedPath = { kind: 'river', width: 16,
          points: [{ x: end.x - 60, y: end.y - 20 }, end] };
        const start = path.points[0];
        const fraction = Math.max(
          (col * project.cellSize - start.x) / (end.x - start.x),
          (row * project.cellSize - start.y) / (end.y - start.y),
        );
        const crossing = {
          x: start.x + (end.x - start.x) * fraction,
          y: start.y + (end.y - start.y) * fraction,
        };
        project.paths = [path];
        const serialized = serializeProject(project);
        const file = JSON.parse(serialized) as { version: number; paths: Record<string, unknown>[] };
        const originalVersion = file.version;
        for (const version of [1, 2, originalVersion]) {
          const legacy: Record<string, unknown> = { ...file, version };
          if (version < 3) delete legacy['regions'];
          const reopened = parseProjectFile(JSON.stringify(legacy));
          if (!reopened.ok) throw new Error(reopened.error);
          const gradient = fillGradient((await png(reopened.project)).paints);
          gradient.axis.forEach((value, i) =>
            expect(value).toBeCloseTo([crossing.x, crossing.y, end.x, end.y][i], 8));
          expect(gradient.stops.at(-1)).toEqual([1, mapThemePalette('coloured').terrainColors[terrain]]);
          const saved = JSON.parse(serializeProject(reopened.project)) as typeof file;
          expect(saved.version).toBe(originalVersion);
          expect(saved.paths).toEqual(file.paths);
          expect(reopened.project.paths).toEqual(project.paths);
          expect(Object.keys(saved).sort()).toEqual(Object.keys(file).sort());
        }
        for (const bad of [{ ...file.paths[0], mouthFade: true }, { ...file.paths[0], width: 0 },
          { ...file.paths[0], color: 'red' }, { ...file.paths[0], points: [{ x: 0, y: 0 }, { x: project.width + 1, y: 80 }] }]) {
          expect(parseProjectFile(JSON.stringify({ ...file, paths: [bad] })).ok).toBe(false);
        }
      }
    }
    const world = createMapProject({ width: 512, height: 512 });
    world.paths.push({ kind: 'river', width: 16, geometry: 'linear',
      points: [{ x: 100, y: 200 }, { x: 420, y: 200 }] });
    const detail = buildDetailProject(world, {
      area: { x: 160, y: 128, width: 160, height: 160 }, scale: 2,
      name: 'W4 wet fragment', addCoastlineDetail: false,
    });
    const reopened = parseProjectFile(serializeProject(detail));
    if (!reopened.ok) throw new Error(reopened.error);
    const end = reopened.project.paths[0].points.at(-1)!;
    expect(end.x).toBe(reopened.project.width);
    expect(fillGradient((await png(reopened.project)).paints).axis.slice(2)).toEqual([end.x, end.y]);
  });

  it('W4 export snapshots palette effects layer gates and adjacent tiles preserve map-space mouth gradients', async () => {
    const project = createMapProject({ width: 4096, height: 128 });
    const tileSize = 2048;
    const path: PlacedPath = { kind: 'river', width: 16, geometry: 'linear', color: '#b04a20',
      points: [{ x: 100, y: 64 }, { x: tileSize + 16, y: 64 }] };
    const crossingX = tileSize - project.cellSize;
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++)
        project.terrain[row * project.columns + col] = col * project.cellSize < crossingX
          ? TerrainCode.Land : TerrainCode.Sea;
    project.paths.push(path);
    project.settings.softCoast = true;
    setProjectTheme(project, 'parchment');
    setProjectTexture(project, 'sea', { name: 'W4 sea', data: 'data:image/png;base64,AAAA' });
    const original = snapshotProject(project);
    const drawable: TextureDrawable = { image: document.createElement('canvas'), width: 8, height: 8 };
    let release!: (value: TextureDrawable) => void;
    const loading = new Promise<TextureDrawable>((resolve) => { release = resolve; });
    const source = { load: vi.fn(() => loading) };
    const pending = TestBed.inject(PngEncoder).encode(project, undefined, source);
    expect(source.load).toHaveBeenCalled();
    project.terrain.fill(TerrainCode.Water);
    project.paths[0].points.at(-1)!.x += 200;
    project.paths[0].color = '#123456';
    release(drawable);
    await pending;
    const captured = traces.get(encoded.at(-1)!)!;
    const water = fillGradient(captured.paints);
    water.axis.forEach((value, i) =>
      expect(value).toBeCloseTo([crossingX, 64, crossingX + path.width, 64][i], 8));
    expect(water.stops).toEqual([[0, '#b04a20'], [1, mapThemePalette('parchment').terrainColors[TerrainCode.Sea]]]);
    const seamProbes = [{ x: tileSize - 0.5, y: 64 }, { x: tileSize + 0.5, y: 64 }];
    const gradientPaint = captured.paints.find((paint) => paint.kind === 'fill' && paint.value === water)!;
    for (const q of seamProbes) expect(inside(gradientPaint.rings, q), 'whole PNG fade crosses the tile boundary').toBe(true);
    expect(inside(gradientPaint.rings, { x: tileSize + 3 * path.width, y: 64 }), 'no remote water band').toBe(false);
    const now = await TestBed.inject(PngEncoder).encode(project, undefined, { load: async () => drawable });
    expect(now.type).toBe('image/png');
    expect(fillGradient(traces.get(encoded.at(-1)!)!.paints).axis).not.toEqual(water.axis);
    expect(fillGradient(traces.get(encoded.at(-1)!)!.paints).stops.at(-1))
      .toEqual([1, mapThemePalette('parchment').terrainColors[TerrainCode.Water]]);

    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const visible = snapshotProject(original);
      setProjectTheme(visible, theme);
      const textures = { load: async () => drawable };
      setProjectLayerHidden(visible, 'water', true);
      await TestBed.inject(PngEncoder).encode(visible, undefined, textures);
      expect(fillGradient(traces.get(encoded.at(-1)!)!.paints).stops.at(-1))
        .toEqual([1, mapThemePalette(theme).terrainColors[TerrainCode.Sea]]);
      setProjectLayerHidden(visible, 'paths', true);
      await TestBed.inject(PngEncoder).encode(visible, undefined, textures);
      const hidden = traces.get(encoded.at(-1)!)!;
      expect(hidden.images(), 'the hidden-Paths output still includes the map raster').toBeGreaterThan(0);
      expect(hidden.paints.some((paint) => paint.value instanceof ExportMouthGradient)).toBe(false);
      expect(hidden.paints.some((paint) => paint.value === original.paths[0].color)).toBe(false);
    }
    const tileJob = await TestBed.inject(TileEncoder).prepareSnapshot(original, undefined,
      { load: async () => drawable }, { format: 'png', scale: 1, tileSize });
    expect(tileJob.grid.tiles.map((tile) => tile.x)).toEqual([0, tileSize]);
    try {
      for (const tile of tileJob.grid.tiles) {
        await tileJob.encodeTile(tile);
        const trace = traces.get(encoded.at(-1)!)!;
        expect(trace.translations).toContainEqual([-tile.x + 0, -tile.y + 0]);
        expect(fillGradient(trace.paints)).toEqual(water);
        const tileWater = trace.paints.find((paint) => paint.kind === 'fill' && paint.value instanceof ExportMouthGradient)!;
        for (const q of seamProbes) expect(inside(tileWater.rings, q), 'tile replays the same continuous map-space fade').toBe(true);
        const bank = trace.paints.filter((paint) => paint.kind === 'stroke' && paint.value instanceof ExportMouthGradient);
        expect(bank, 'estuary banks end in ink at shore, not a fading offshore stroke').toHaveLength(0);
        expect(trace.paints.some((paint) =>
          paint.kind === 'fill' && paint.value === mapThemePalette('parchment').ink)).toBe(true);
      }
    } finally { tileJob.release(); }
    const svgBlob = await TestBed.inject(SvgEncoder).encode(original, undefined, { load: async () => drawable });
    const svg = new DOMParser().parseFromString(await blobText(svgBlob), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    const gradientFills = [...svg.querySelectorAll('path[fill^="url("]')];
    expect(gradientFills).toHaveLength(1);
    const id = /^url\(#([^)]+)\)$/.exec(gradientFills[0].getAttribute('fill')!)![1];
    const definition = svg.getElementById(id)!;
    expect(definition.localName).toBe('linearGradient');
    expect(definition.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
    expect(['x1', 'y1', 'x2', 'y2'].map((key) => Number(definition.getAttribute(key)))).toEqual(water.axis);
    expect([...definition.querySelectorAll('stop')].map((stop) => stop.getAttribute('stop-color')))
      .toEqual(water.stops.map((stop) => stop[1]));
    expect(projectTheme(original)).toBe('parchment');
    expect(original.paths[0].points.at(-1)!.x).toBe(tileSize + 16);
  });
});
