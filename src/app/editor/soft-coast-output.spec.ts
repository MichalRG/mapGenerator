import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastlineLayers, countCoastalCells, MAX_COASTAL_CELLS } from '../map/coastline-cap';
import { COASTLINE_WIDTH, drawVisibleCoastline } from '../map/coastline-render';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { setProjectLayerHidden, type TerrainVisibility } from '../map/layers';
import { CELL_SIZE, createMapProject, setProjectCoastlineColor, setProjectSoftCoastStyle, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { MAP_THEMES, setProjectTheme, type MapTheme } from '../map/themes';
import { PngEncoder, snapshotProject, type MapLayersContext } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type CoastOp = [string, ...unknown[]];
interface CoastStroke {
  path: CoastOp[];
  clips: Array<{ path: CoastOp[]; rule: unknown }>;
  width: unknown;
  color: unknown;
  alpha: unknown;
}

class OutputRecord {
  readonly strokes: CoastStroke[] = [];
  readonly translations: unknown[][] = [];
  raster = false;
  private path: CoastOp[] = [];
  private state = { width: 1 as unknown, color: '#000000' as unknown, alpha: 1 as unknown,
    clips: [] as CoastStroke['clips'] };
  private readonly stack: typeof this.state[] = [];

  call(name: string, args: unknown[]): void {
    const values = args.map((n) => typeof n === 'number' ? n + 0 : n);
    if (name === 'save') this.stack.push({ ...this.state, clips: this.state.clips.slice() });
    if (name === 'restore') this.state = this.stack.pop()!;
    if (name === 'set:lineWidth') this.state.width = values[0];
    if (name === 'set:strokeStyle') this.state.color = values[0];
    if (name === 'set:globalAlpha') this.state.alpha = values[0];
    if (name === 'beginPath') this.path = [];
    if (['moveTo', 'lineTo', 'closePath', 'rect', 'quadraticCurveTo', 'bezierCurveTo', 'arc'].includes(name)) {
      this.path.push([name, ...values]);
    }
    if (name === 'clip') this.state.clips = [...this.state.clips, { path: this.path.slice(), rule: values[0] }];
    if (name === 'stroke') this.strokes.push({ ...this.state, path: this.path.slice(), clips: this.state.clips.slice() });
    if (name === 'translate') this.translations.push(values);
    if (name === 'drawImage' || name === 'putImageData') this.raster = true;
  }

  context(): MapLayersContext {
    const values: Record<string, unknown> = {};
    return new Proxy(values, {
      get: (target, key) => {
        if (key in target) return target[String(key)];
        return (...args: unknown[]) => {
          this.call(String(key), args);
          if (key === 'createImageData') {
            const [width, height] = args as [number, number];
            return { width, height, data: new Uint8ClampedArray(width * height * 4) };
          }
          if (key === 'measureText') return { width: 10 };
          if (key === 'createPattern') return {};
          return undefined;
        };
      },
      set: (target, key, value) => { this.call(`set:${String(key)}`, [value]); target[String(key)] = value; return true; },
    }) as unknown as MapLayersContext;
  }
}

const METHODS = ['save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'rect',
  'quadraticCurveTo', 'bezierCurveTo', 'arc', 'clip', 'stroke', 'translate', 'scale',
  'rotate', 'fill', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'setLineDash',
  'drawImage', 'measureText'] as const;
const PAINT = ['lineWidth', 'strokeStyle', 'globalAlpha'] as const;

function installOutputRecorder() {
  const canvases = new Map<HTMLCanvasElement, OutputRecord>();
  const outputs: OutputRecord[] = [];
  const svgs: OutputRecord[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    let record = canvases.get(this);
    if (!record) { record = new OutputRecord(); canvases.set(this, record); }
    return record.context();
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
    const record = canvases.get(this);
    if (!record) throw new Error('B2 encoded a canvas without a context');
    outputs.push(record);
    callback(new Blob(['png'], { type: 'image/png' }));
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
  const embedded = SvgRecordingContext.prototype.drawEmbeddedImage;
  vi.spyOn(SvgRecordingContext.prototype, 'drawEmbeddedImage').mockImplementation(function (this: SvgRecordingContext, ...args) {
    embedded.apply(this, args);
    const record = new OutputRecord();
    record.raster = true;
    svgs.push(record);
    let depth = 0;
    for (const name of METHODS) {
      const original = Reflect.get(this, name) as (...values: unknown[]) => unknown;
      Object.defineProperty(this, name, { configurable: true, value: (...values: unknown[]) => {
        if (depth === 0) record.call(name, values);
        depth++;
        try { return original.apply(this, values); } finally { depth--; }
      } });
    }
    for (const name of PAINT) {
      const descriptor = Object.getOwnPropertyDescriptor(SvgRecordingContext.prototype, name);
      if (!descriptor?.get || !descriptor.set) throw new Error(`B2 missing SVG paint accessor ${name}`);
      const { get, set } = descriptor;
      Object.defineProperty(this, name, {
        configurable: true,
        get: () => get.call(this),
        set: (value: unknown) => { if (!depth) record.call(`set:${name}`, [value]); set.call(this, value); },
      });
    }
  });
  return { outputs, svgs };
}

function coast(theme: MapTheme): MapProject {
  const project = createMapProject({ width: EXPORT_TILE_SIZES[0] / 2 + CELL_SIZE * 8, height: 128 });
  for (let row = 0; row < project.rows / 2; row++) {
    for (let col = 0; col < project.columns; col++) {
      const i = row * project.columns + col;
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Grass;
    }
  }
  setProjectTheme(project, theme);
  Object.assign(project.settings, { softCoast: true });
  return project;
}

function expected(project: MapProject, theme: MapTheme, visibility: TerrainVisibility) {
  const layers = buildCoastlineLayers(project, theme);
  const record = new OutputRecord();
  drawVisibleCoastline(record.context(), layers.geometry, visibility, theme, layers.look);
  return record.strokes;
}

describe('B2 Soft coast encoder contracts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('B2 PNG adjoining tiles and SVG match canvas coast bands at map coordinates for every theme and visibility', async () => {
    const harness = installOutputRecorder();
    const witnesses: Array<{ theme: MapTheme; enabled: CoastStroke[]; disabled: CoastStroke[] }> = [];
    for (const theme of MAP_THEMES) {
      const project = coast(theme);
      const enabled = expected(project, theme, { land: true, water: true });
      Reflect.deleteProperty(project.settings, 'softCoast');
      const disabled = expected(project, theme, { land: true, water: true });
      Object.assign(project.settings, { softCoast: true });
      witnesses.push({ theme, enabled, disabled });
      for (const visibility of [
        { land: true, water: true }, { land: false, water: true },
        { land: true, water: false }, { land: false, water: false },
      ]) {
        setProjectLayerHidden(project, 'land', !visibility.land);
        setProjectLayerHidden(project, 'water', !visibility.water);
        const wanted = expected(project, theme, visibility);
        await new PngEncoder().encode(project, undefined, undefined, { format: 'png', scale: 2 });
        const png = harness.outputs.at(-1)!;
        expect(png.raster).toBe(true);
        expect(png.strokes, `${theme}: PNG`).toEqual(wanted);
        const job = await new TileEncoder().prepareSnapshot(snapshotProject(project), undefined, undefined,
          { format: 'png', scale: 2, tileSize: EXPORT_TILE_SIZES[0] });
        try {
          expect(job.grid.tiles.length).toBeGreaterThan(1);
          const [left, right] = job.grid.tiles;
          expect(left.x + left.width).toBe(right.x);
          for (const tile of [left, right]) {
            await job.encodeTile(tile);
            const record = harness.outputs.at(-1)!;
            expect(record.raster).toBe(true);
            expect(record.translations).toContainEqual([-tile.x + 0, -tile.y + 0]);
            expect(record.strokes, `${theme}: tile at ${tile.x}`).toEqual(wanted);
          }
        } finally { job.release(); }
        await new SvgEncoder().encode(project);
        expect(harness.svgs.at(-1)!.strokes, `${theme}: SVG`).toEqual(wanted);
      }
      const text = serializeProject(project), parsed = parseProjectFile(text);
      expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      expect(expected(parsed.project, theme, { land: true, water: true })).toEqual(enabled);
      expect(expected(project, theme, { land: true, water: true })).toEqual(enabled);
    }
    for (const { theme, enabled, disabled } of witnesses) {
      expect(enabled, `${theme}: the parity oracle includes the new effect`).not.toEqual(disabled);
      expect(enabled.some((s) => Number(s.width) > COASTLINE_WIDTH)).toBe(true);
    }
  }, 30000);

  it('PNG tiles and SVG draw the same strength- and width-adjusted soft coast as the canvas, up to 300 %', async () => {
    const harness = installOutputRecorder();
    const theme: MapTheme = 'coloured';
    for (const [style, widest] of [[{ strength: 2, width: 1.5 }, 36], [{ strength: 3, width: 3 }, 72]] as const) {
      const project = coast(theme);
      const plain = expected(project, theme, { land: true, water: true });
      setProjectSoftCoastStyle(project, style);
      const wanted = expected(project, theme, { land: true, water: true });
      expect(wanted).not.toEqual(plain);
      expect(Math.max(...wanted.map((s) => Number(s.width)))).toBe(widest);
      await new PngEncoder().encode(project, undefined, undefined, { format: 'png', scale: 2 });
      expect(harness.outputs.at(-1)!.strokes, 'PNG').toEqual(wanted);
      // Every tile replays the whole map-space coast under its own translation, so a band of half-width
      // widest / 2 that crosses the seam is drawn on both sides of it, never cut at a tile edge.
      const job = await new TileEncoder().prepareSnapshot(snapshotProject(project), undefined, undefined,
        { format: 'png', scale: 2, tileSize: EXPORT_TILE_SIZES[0] });
      try {
        const [left, right] = job.grid.tiles;
        expect(left.x + left.width).toBe(right.x);
        const seam = right.x / 2;
        expect(wanted.some((s) => Number(s.width) === widest &&
          s.path.some(([op, x]) => op === 'lineTo' && Math.abs(Number(x) - seam) <= widest / 2))).toBe(true);
        for (const tile of job.grid.tiles) {
          await job.encodeTile(tile);
          expect(harness.outputs.at(-1)!.translations).toContainEqual([-tile.x + 0, -tile.y + 0]);
          expect(harness.outputs.at(-1)!.strokes, `tile at ${tile.x}`).toEqual(wanted);
        }
      } finally { job.release(); }
      await new SvgEncoder().encode(project);
      expect(harness.svgs.at(-1)!.strokes, 'SVG').toEqual(wanted);
    }
  });

  it('PNG tiles and SVG draw the custom coastline and glow colours like the canvas', async () => {
    const harness = installOutputRecorder();
    for (const theme of ['coloured', 'parchment'] as const) {
      const project = coast(theme);
      const plain = expected(project, theme, { land: true, water: true });
      setProjectCoastlineColor(project, '#8b4513');
      setProjectSoftCoastStyle(project, { strength: 1, width: 1, landColor: '#e8d39a', waterColor: '#40e0d0' });
      const wanted = expected(project, theme, { land: true, water: true });
      expect(wanted).not.toEqual(plain);
      expect(wanted.filter((s) => s.width === COASTLINE_WIDTH).map((s) => s.color)).toEqual(['#8b4513']);
      expect(wanted.some((s) => String(s.color).startsWith('rgba(232,211,154,'))).toBe(true);
      expect(wanted.some((s) => String(s.color).startsWith('rgba(64,224,208,'))).toBe(true);
      await new PngEncoder().encode(project, undefined, undefined, { format: 'png', scale: 2 });
      expect(harness.outputs.at(-1)!.strokes, `${theme}: PNG`).toEqual(wanted);
      const job = await new TileEncoder().prepareSnapshot(snapshotProject(project), undefined, undefined,
        { format: 'png', scale: 2, tileSize: EXPORT_TILE_SIZES[0] });
      try {
        for (const tile of job.grid.tiles) {
          await job.encodeTile(tile);
          expect(harness.outputs.at(-1)!.strokes, `${theme}: tile at ${tile.x}`).toEqual(wanted);
        }
      } finally { job.release(); }
      await new SvgEncoder().encode(project);
      expect(harness.svgs.at(-1)!.strokes, `${theme}: SVG`).toEqual(wanted);
    }
  });

  it('B2 retains inclusive coastal-count eligibility and enables a large sparse shore', () => {
    for (const theme of MAP_THEMES) {
      const project = coast(theme), count = countCoastalCells(project);
      expect(count).toBeGreaterThan(0);
      const equal = buildCoastlineLayers(project, theme, undefined, count);
      expect(equal.capped).toBe(false);
      expect(equal.geometry.contours.length).toBeGreaterThan(0);
      expect(buildCoastlineLayers(project, theme, undefined, count - 1).capped).toBe(true);
      const side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS));
      const large = createMapProject({ width: (side + 1) * CELL_SIZE, height: side * CELL_SIZE });
      for (let row = 3; row < 30; row++) {
        for (let col = 3; col < 30; col++) {
          const i = row * large.columns + col;
          large.terrain[i] = TerrainCode.Land;
          large.biome[i] = BiomeCode.Grass;
        }
      }
      expect(large.terrain.length).toBeGreaterThan(MAX_COASTAL_CELLS);
      expect(countCoastalCells(large)).toBeLessThan(MAX_COASTAL_CELLS);
      const off = expected(large, theme, { land: true, water: true });
      Object.assign(large.settings, { softCoast: true });
      expect(buildCoastlineLayers(large, theme).capped).toBe(false);
      expect(expected(large, theme, { land: true, water: true })).not.toEqual(off);
      Reflect.deleteProperty(project.settings, 'softCoast');
      expect(equal.geometry.contours).not.toEqual(buildCoastlineLayers(project, theme).geometry.contours);
    }
  }, 30000);

  it('B2 above the real coastal cap all encoders and canvas keep the raster-only paper fallback', async () => {
    const harness = installOutputRecorder();
    const side = Math.floor(Math.sqrt(MAX_COASTAL_CELLS));
    for (const theme of MAP_THEMES) {
      const project = createMapProject({ width: (side + 1) * CELL_SIZE, height: side * CELL_SIZE });
      for (let row = 0; row < project.rows; row++) {
        for (let col = 0; col < project.columns; col++) {
          const i = row * project.columns + col;
          if ((row + col) % 2) { project.terrain[i] = TerrainCode.Land; project.biome[i] = BiomeCode.Grass; }
        }
      }
      setProjectTheme(project, theme);
      Object.assign(project.settings, { softCoast: true });
      expect(countCoastalCells(project)).toBeGreaterThan(MAX_COASTAL_CELLS);
      const layers = buildCoastlineLayers(project, theme);
      expect(layers.capped).toBe(true);
      expect(layers.look).toBeNull();
      expect(layers.geometry.contours).toEqual([]);
      expect(expected(project, theme, { land: true, water: true })).toEqual([]);
      await new PngEncoder().encode(project);
      expect(harness.outputs.at(-1)!.raster).toBe(true);
      expect(harness.outputs.at(-1)!.strokes).toEqual([]);
      const job = await new TileEncoder().prepareSnapshot(snapshotProject(project), undefined, undefined,
        { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] });
      try {
        for (const tile of job.grid.tiles) {
          await job.encodeTile(tile);
          expect(harness.outputs.at(-1)!.raster).toBe(true);
          expect(harness.outputs.at(-1)!.strokes).toEqual([]);
        }
      } finally { job.release(); }
      await new SvgEncoder().encode(project);
      expect(harness.svgs.at(-1)!.strokes).toEqual([]);
      expect(Reflect.get(project.settings, 'softCoast')).toBe(true);
    }
  }, 30000);
});
