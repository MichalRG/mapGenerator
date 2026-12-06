import { layerSymbols } from '../map/resources';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { COASTLINE_WIDTH, coastlineFillStyle, drawCoastline } from '../map/coastline-render';
import { exportSize } from '../map/export-options';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { drawLabels } from '../map/label-render';
import { isItemLayer, projectLayerOrder, setProjectLayerOrder, type ItemLayer } from '../map/layer-order';
import { projectHiddenLayers, setProjectLayerHidden, setProjectLayerLocked } from '../map/layers';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import { drawInnerShading, drawPaperGrain, drawRipples } from '../map/paper-look-render';
import { drawPaths } from '../map/path-render';
import { cellColor } from '../map/raster-renderer';
import { buildPlacedRegionOutline } from '../map/region-geometry';
import { drawRegion } from '../map/region-render';
import { SvgPatternToken, SvgRecordingContext } from '../map/svg-recording-context';
import { drawSymbols } from '../map/symbol-render';
import { setProjectTexture, type TextureDrawable } from '../map/textures';
import { mapThemePalette, projectTheme, setProjectTheme, themeSymbolColor, type MapTheme } from '../map/themes';
import { PERSON_SKIN_COLORS } from '../map/person-skin';
import { BEAST_LOOKS } from '../map/beastfolk-heads';
import { canvasLayerPlan } from './map-canvas/canvas-layer-plan';
import { PngEncoder, snapshotProject, type MapLayersContext } from './png-export';
import type { IconSource } from './icon-images';
import { SvgEncoder } from './svg-encoder';
import type { TextureSource } from './texture-images';
import { texturePatternFill } from './texture-patterns';
import { TileEncoder } from './tile-encoder';

type Cl2DrawOp = [string, ...unknown[]];
type Cl2ExportKind = 'png1' | 'png2' | 'tile' | 'svg';
interface Cl2RingFill {
  style: unknown;
  path: Cl2DrawOp[];
  rule: unknown;
}

const LAND_PATTERN = {} as CanvasPattern;
const PNG_DATA = 'data:image/png;base64,AAAA';
const GRAIN_MARKER: Cl2DrawOp = ['paper-grain'];
const SVG_METHODS = [
  'save', 'restore', 'setLineDash', 'translate', 'scale', 'rotate', 'beginPath',
  'moveTo', 'lineTo', 'quadraticCurveTo', 'bezierCurveTo', 'closePath', 'rect', 'arc',
  'clip', 'fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'measureText', 'drawImage',
] as const;
const SVG_PROPERTIES = [
  'fillStyle', 'strokeStyle', 'lineWidth', 'lineJoin', 'lineCap', 'globalAlpha',
  'font', 'textAlign', 'textBaseline', 'letterSpacing',
] as const;

function coastalProject(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 96, height: 96 });
  for (let row = 2; row < project.rows - 2; row++) {
    for (let col = 2; col < project.columns - 2; col++) {
      const index = row * project.columns + col;
      project.terrain[index] = TerrainCode.Land;
      project.biome[index] = col < project.columns / 2 ? BiomeCode.Grass :
        row < project.rows / 2 ? BiomeCode.Forest : BiomeCode.Sand;
    }
  }
  setProjectTheme(project, theme);
  return project;
}

/** A decoded imported icon stand-in; not a canvas, so recordings keep it apart from the raster. */
const CREST_ICON = { image: { cl2Icon: 'imported crest' } as unknown as CanvasImageSource, width: 40, height: 48 };

function combinedProject(): MapProject {
  const project = coastalProject('monochrome');
  setProjectTexture(project, 'land', { name: 'Owner land texture', data: PNG_DATA });
  project.assets = [{ id: 'icon-1', name: 'Imported crest', data: PNG_DATA }];
  project.regions.push({
    kind: 'kingdom', color: 'gold', borderStyle: 'dashed',
    points: [{ x: 16, y: 20 }, { x: 72, y: 20 }, { x: 72, y: 68 }, { x: 16, y: 68 }],
  });
  project.symbols.push({ kind: 'castle', x: 43, y: 47, scale: 0.5 }, { kind: 'resource-gold', x: 60, y: 38, scale: 0.5 },
    { kind: 'crest-lion', x: 28, y: 36, scale: 0.4, opacity: 0.6 },
    { kind: 'custom', asset: 'icon-1', x: 66, y: 58, scale: 0.3, crest: true, opacity: 0.5 },
    { kind: 'person-lord', x: 52, y: 72, scale: 0.4, skin: 'dark' },
    { kind: 'beast-warrior-man', x: 30, y: 72, scale: 0.4, species: 'fox' });
  project.paths.push({ kind: 'road', width: 3, points: [{ x: 12, y: 31 }, { x: 39, y: 26 }, { x: 78, y: 55 }] });
  project.paths.push({ kind: 'cliff', width: 6, cliffSide: 'left', points: [{ x: 14, y: 60 }, { x: 44, y: 52 }, { x: 80, y: 64 }] });
  project.labels.push({
    text: 'Hidden CL2 label', x: 48, y: 35, size: 12, font: 'serif', color: 'ink',
    bold: false, italic: false, halo: true, letterSpacing: 0,
  });
  setProjectLayerHidden(project, 'labels', true);
  setProjectLayerLocked(project, 'symbols', true);
  setProjectLayerOrder(project, ['labels', 'paths', 'symbols', 'regions']);
  return project;
}

class Cl2Recording {
  readonly log: Cl2DrawOp[] = [];
  readonly rings: Cl2RingFill[] = [];
  rasterSeen = false;
  failureHits = 0;
  failAt: Cl2RingFill | null = null;
  size: { width: number; height: number } | null = null;
  private path: Cl2DrawOp[] = [];
  private style: unknown = '';
  private readonly styles: unknown[] = [];

  constructor(private readonly normalize: (value: unknown) => unknown = normalizeValue) {}

  call(name: string, args: unknown[] = []): void {
    const values = args.map(this.normalize);
    this.log.push([name, ...values]);
    if (name === 'raster') this.rasterSeen = true;
    if (name === 'save') this.styles.push(this.style);
    if (name === 'restore') this.style = this.styles.pop();
    if (name === 'set:fillStyle') this.style = values[0];
    if (name === 'beginPath') this.path = [];
    if (['moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'rect', 'closePath'].includes(name)) {
      this.path.push([name, ...values]);
    }
    if (name === 'fill' && this.path.some((op) => op[0] === 'moveTo')) {
      const fill = { style: this.style, path: this.path.slice(), rule: values[0] };
      this.rings.push(fill);
      if (this.rasterSeen && this.failAt && JSON.stringify(fill) === JSON.stringify(this.failAt)) {
        this.failureHits++;
        throw new Error('forced CL2 biome-region fill failure');
      }
    }
  }

  context(patternName: (image: unknown) => string = () => 'pattern:land'): MapLayersContext {
    const properties: Record<string, unknown> = {};
    return new Proxy(properties, {
      get: (target, key): unknown => {
        if (typeof key === 'string' && key in target) return target[key];
        const name = String(key);
        return (...args: unknown[]): unknown => {
          if (name === 'createPattern') return { cl2Pattern: patternName(args[0]) };
          if (name === 'putImageData' || name === 'drawImage' && args[0] instanceof HTMLCanvasElement) {
            this.call('raster');
            return undefined;
          }
          this.call(name, args);
          if (name === 'createImageData') {
            const [width, height] = args as [number, number];
            return { width, height, data: new Uint8ClampedArray(width * height * 4) };
          }
          if (name === 'measureText') return { width: 10 };
          return undefined;
        };
      },
      set: (target, key, value): boolean => {
        this.call(`set:${String(key)}`, [value]);
        target[String(key)] = value;
        return true;
      },
    }) as unknown as MapLayersContext;
  }
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === 'number') return value + 0;
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value === LAND_PATTERN) return 'pattern:land';
  if (value instanceof SvgPatternToken) return 'pattern:grain';
  if (value && typeof value === 'object' && 'cl2Pattern' in value) return value.cl2Pattern;
  return value;
}

/** Records one drawing; `alpha` replays the globalAlpha a shared context already held, unlogged. */
function capture(draw: (ctx: MapLayersContext) => void, alpha?: unknown): Cl2Recording {
  const recording = new Cl2Recording();
  const ctx = recording.context();
  if (typeof alpha === 'number') {
    ctx.globalAlpha = alpha;
    recording.log.length = 0;
  }
  draw(ctx);
  return recording;
}

function afterRaster(recording: Cl2Recording): Cl2DrawOp[] {
  const raster = recording.log.findIndex((op) => op[0] === 'raster');
  expect(raster, 'the selected output must have drawn its raster').toBeGreaterThanOrEqual(0);
  const start = recording.log.findIndex((op, index) => index > raster && op[0] === 'save');
  expect(start, 'shared drawing must follow the raster').toBeGreaterThan(raster);
  // Only the raster's restore and the output scale may precede the shared map-unit drawing.
  for (const op of recording.log.slice(raster + 1, start)) {
    expect(['restore', 'scale']).toContain(op[0]);
  }
  return recording.log.slice(start);
}

class Cl2ExportHarness {
  readonly records = new Map<HTMLCanvasElement, Cl2Recording>();
  readonly landImage = document.createElement('canvas');
  readonly outputs = new Map<'svg' | 'canvas', Cl2Recording>();
  failAt: Cl2RingFill | null = null;
  private readonly patterns = new Map<unknown, string>();

  install(): void {
    this.landImage.width = this.landImage.height = 8;
    const harness = this;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let record = harness.records.get(this);
      if (!record) {
        record = harness.makeRecording();
        record.size = { width: this.width, height: this.height };
        harness.records.set(this, record);
      }
      return record.context((image) => image === harness.landImage ? 'pattern:land' : 'pattern:unexpected');
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      const record = harness.records.get(this);
      if (!record) throw new Error('CL2 encoded a canvas without a recording');
      harness.outputs.set('canvas', record);
      callback(new Blob(['encoded'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(PNG_DATA);
    const embedded = SvgRecordingContext.prototype.drawEmbeddedImage;
    vi.spyOn(SvgRecordingContext.prototype, 'drawEmbeddedImage').mockImplementation(function (this: SvgRecordingContext, ...args) {
      embedded.apply(this, args);
      harness.attachSvg(this, { width: args[3], height: args[4] });
    });
  }

  private makeRecording(): Cl2Recording {
    const record = new Cl2Recording((value) => this.patterns.get(value) ?? normalizeValue(value));
    record.failAt = this.failAt;
    return record;
  }

  private attachSvg(context: SvgRecordingContext, size: { width: number; height: number }): void {
    const record = this.makeRecording();
    record.size = size;
    record.call('raster');
    this.outputs.set('svg', record);
    let depth = 0;
    for (const name of SVG_METHODS) {
      const original = Reflect.get(context, name) as (...args: unknown[]) => unknown;
      Object.defineProperty(context, name, { configurable: true, value: (...args: unknown[]): unknown => {
        if (depth === 0) record.call(name, args);
        depth++;
        try {
          return original.apply(context, args);
        } finally {
          depth--;
        }
      } });
    }
    const createPattern = context.createPattern.bind(context);
    context.createPattern = (image, repetition) => {
      const pattern = createPattern(image, repetition);
      if (pattern) this.patterns.set(pattern, image === this.landImage ? 'pattern:land' : 'pattern:unexpected');
      return pattern;
    };
    for (const name of SVG_PROPERTIES) {
      const descriptor = Object.getOwnPropertyDescriptor(SvgRecordingContext.prototype, name);
      if (!descriptor?.get || !descriptor.set) throw new Error(`CL2 missing SVG paint accessor ${name}`);
      const { get, set } = descriptor;
      Object.defineProperty(context, name, {
        configurable: true,
        get: () => get.call(context),
        set: (value: unknown): void => {
          if (depth === 0) record.call(`set:${name}`, [value]);
          set.call(context, value);
        },
      });
    }
  }

  async run(kind: Cl2ExportKind, project: MapProject, textures?: TextureSource, icons?: IconSource): Promise<Cl2Recording> {
    this.records.clear();
    this.outputs.clear();
    if (kind === 'svg') {
      await new SvgEncoder().encode(project, icons, textures);
    } else if (kind === 'tile') {
      const job = await new TileEncoder().prepareSnapshot(snapshotProject(project), icons, textures, {
        format: 'png', scale: 2, tileSize: EXPORT_TILE_SIZES[0],
      });
      try {
        await job.encodeTile(job.grid.tiles[0]);
      } finally {
        job.release();
      }
    } else {
      const encoder = new PngEncoder();
      if (kind === 'png1') await encoder.encode(project, icons, textures);
      else await encoder.encode(project, icons, textures, { format: 'png', scale: 2 });
    }
    const record = this.outputs.get(kind === 'svg' ? 'svg' : 'canvas');
    if (!record) throw new Error(`CL2 ${kind} produced no output recording`);
    const size = exportSize(project.width, project.height, kind === 'png1' || kind === 'svg' ? 1 : 2);
    if (!size.ok) throw new Error(size.reason);
    expect(record.size, `${kind} output dimensions captured before release`).toEqual({ width: size.width, height: size.height });
    return record;
  }

  failures(): number {
    const svg = this.outputs.get('svg');
    return [...this.records.values(), ...(svg ? [svg] : [])]
      .reduce((sum, record) => sum + record.failureHits, 0);
  }
}

function replaceScope(log: Cl2DrawOp[], scope: Cl2DrawOp[], replacement: Cl2DrawOp[]): Cl2DrawOp[] {
  expect(scope.length, 'a recognized paper scope must not be empty').toBeGreaterThan(0);
  const keys = log.map((op) => JSON.stringify(op));
  const needle = scope.map((op) => JSON.stringify(op));
  const starts = keys.flatMap((_key, index) =>
    needle.every((op, offset) => keys[index + offset] === op) ? [index] : []);
  expect(starts, 'normalize exactly one complete recognized paper scope').toHaveLength(1);
  const start = starts[0];
  return [...log.slice(0, start), ...replacement, ...log.slice(start + scope.length)];
}

function paperParts(project: MapProject) {
  const theme = projectTheme(project);
  const geometry = buildCoastline(project, theme);
  const look = buildPaperLook(project, theme, undefined, geometry);
  if (!look?.grain) throw new Error('CL2 fixture must have paper grain');
  return { theme, geometry, look, grain: look.grain };
}

function normalizeGrain(log: Cl2DrawOp[], project: MapProject, svg: boolean): Cl2DrawOp[] {
  const { look, grain } = paperParts(project);
  const scope = capture((ctx) => {
    if (svg) {
      const token = { cl2Pattern: 'pattern:grain' } as unknown as CanvasPattern;
      texturePatternFill(ctx, token, project.width, project.height)();
    } else drawPaperGrain(ctx, grain, look.width, look.height);
  }).log;
  return replaceScope(log, scope, [GRAIN_MARKER]);
}

function withoutPaper(log: Cl2DrawOp[], project: MapProject, svg: boolean): Cl2DrawOp[] {
  const { geometry, look } = paperParts(project);
  let normalized = normalizeGrain(log, project, svg);
  normalized = replaceScope(normalized, [GRAIN_MARKER], []);
  normalized = replaceScope(normalized, capture((ctx) => drawInnerShading(ctx, geometry, look)).log, []);
  return replaceScope(normalized, capture((ctx) => drawRipples(ctx, look)).log, []);
}

describe('CL2 shared drawing export regressions', () => {
  let harness: Cl2ExportHarness;
  beforeEach(() => {
    harness = new Cl2ExportHarness();
    harness.install();
  });
  afterEach(() => vi.restoreAllMocks());

  it('CL2 matches Parchment biome and coastline drawing after the raster in PNG, tiles and SVG', async () => {
    const project = coastalProject('parchment');
    const geometry = buildCoastline(project, 'parchment');
    const expected = capture((ctx) => drawCoastline(ctx, geometry, 'parchment'));
    for (const biome of [BiomeCode.Grass, BiomeCode.Forest, BiomeCode.Sand]) {
      const style = coastlineFillStyle(cellColor(TerrainCode.Land, biome, 'parchment'));
      expect(expected.rings.some((fill) => fill.rule === 'evenodd' && fill.style === style)).toBe(true);
    }
    expect(geometry.contours.length).toBeGreaterThan(0);
    expect(expected.log).toContainEqual(['set:strokeStyle', mapThemePalette('parchment').ink]);
    expect(expected.log).toContainEqual(['set:lineWidth', COASTLINE_WIDTH]);
    expect(expected.log).toContainEqual(['stroke']);
    for (const kind of ['png1', 'png2', 'tile', 'svg'] as const) {
      const actual = await harness.run(kind, project);
      expect(withoutPaper(afterRaster(actual), project, kind === 'svg'), kind).toEqual(expected.log);
    }
  });

  it('CL2 reports biome fill failures as coastline failures in PNG, tiles and SVG', async () => {
    const project = coastalProject('parchment');
    const reference = capture((ctx) => drawCoastline(ctx, buildCoastline(project, 'parchment'), 'parchment'));
    const grass = coastlineFillStyle(cellColor(TerrainCode.Land, BiomeCode.Grass, 'parchment'));
    const fill = reference.rings.find((ring) => ring.style === grass && ring.rule === 'evenodd');
    expect(fill, 'force the Grass biome ring, not a fringe or paper fill').toBeDefined();
    if (!fill) throw new Error('CL2 fixture lacks its Grass biome fill');
    harness.failAt = fill;
    for (const kind of ['png1', 'png2', 'tile', 'svg'] as const) {
      await expect(harness.run(kind, project), kind).rejects.toThrow(/the coastline could not be drawn$/);
      expect(harness.failures(), `${kind} reached the exact post-raster Grass ring fill`).toBe(1);
    }
  });

  it('CL2 preserves the Monochrome layer plan and imported land texture in PNG, tiles and SVG', async () => {
    const project = combinedProject();
    const { geometry, look, theme } = paperParts(project);
    const drawable: TextureDrawable = { image: harness.landImage, width: 8, height: 8 };
    const load = vi.fn(async () => drawable);
    const source: TextureSource = { load };
    const contents = canvasLayerPlan(projectLayerOrder(project)).find((layer) => layer.id === 'items')?.contents;
    expect(contents).toBeDefined();
    const visible = (contents ?? []).filter(isItemLayer).filter((layer) => !projectHiddenLayers(project).includes(layer));
    expect(visible).toEqual(['regions', 'symbols', 'resources', 'crests', 'paths']);
    expect(project.settings.lockedLayers).toContain('symbols');
    expect(project.labels[0].text).toBe('Hidden CL2 label');
    const itemDraws: Record<ItemLayer, (ctx: MapLayersContext) => void> = {
      regions: (ctx) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, project.width, project.height);
        ctx.clip();
        for (const region of project.regions) drawRegion(ctx, region, buildPlacedRegionOutline(region), theme);
        ctx.restore();
      },
      symbols: (ctx) => drawSymbols(ctx, layerSymbols(project.symbols, 'symbols'), theme),
      resources: (ctx) => drawSymbols(ctx, layerSymbols(project.symbols, 'resources'), theme),
      crests: (ctx) => drawSymbols(ctx, layerSymbols(project.symbols, 'crests'), theme, () => CREST_ICON),
      paths: (ctx) => drawPaths(ctx, project.paths, theme),
      labels: (ctx) => drawLabels(ctx, project.labels),
    };
    const expected = new Cl2Recording();
    const ctx = expected.context();
    drawCoastline(ctx, geometry, theme, look, () => expected.call('paper-grain'),
      { land: texturePatternFill(ctx, LAND_PATTERN, project.width, project.height) });
    // Cliff faces scale the context's globalAlpha, so each scope is captured with the alpha it met.
    const alphas: Partial<Record<ItemLayer, unknown>> = {};
    for (const layer of visible) {
      alphas[layer] = Reflect.get(ctx, 'globalAlpha');
      itemDraws[layer](ctx);
    }
    const itemLogs: Partial<Record<ItemLayer, Cl2DrawOp[]>> = {};
    for (const layer of visible) itemLogs[layer] = capture(itemDraws[layer], alphas[layer]).log;
    const textureScope = capture((ctx) => texturePatternFill(ctx, LAND_PATTERN, project.width, project.height)()).log;
    let previous: Cl2DrawOp[] | null = null;
    for (const kind of ['png2', 'tile', 'svg'] as const) {
      const actual = normalizeGrain(afterRaster(await harness.run(kind, project, source, { load: async () => CREST_ICON })), project, kind === 'svg');
      expect(actual, kind).toEqual(expected.log);
      if (previous) expect(actual, `${kind} agrees with the other formats`).toEqual(previous);
      previous = actual;
      const textureStart = actual.findIndex((op) => op[0] === 'set:fillStyle' && op[1] === 'pattern:land');
      const outline = actual.findIndex((op) => op[0] === 'set:lineWidth' && op[1] === COASTLINE_WIDTH);
      expect(textureStart, `${kind} paints the imported texture`).toBeGreaterThan(0);
      expect(actual.slice(textureStart + 1, textureStart + 2)).toEqual([['fillRect', 0, 0, project.width, project.height]]);
      expect(outline).toBeGreaterThan(textureStart);
      expect(replaceScope(actual, textureScope, []).length).toBeLessThan(actual.length);
      let cursor = outline;
      for (const layer of visible) {
        const scope = itemLogs[layer];
        if (!scope) throw new Error(`CL2 lacks expected drawing for ${layer}`);
        const first = scope.map((op) => JSON.stringify(op));
        const index = actual.findIndex((_op, at) => at > cursor &&
          first.every((op, offset) => JSON.stringify(actual[at + offset]) === op));
        expect(index, `${kind} draws populated ${layer} in plan order`).toBeGreaterThan(cursor);
        cursor = index + scope.length - 1;
      }
      expect(actual.some((op) => op[0] === 'fillText' && op[1] === project.labels[0].text)).toBe(false);
      // The resource is drawn exactly once, in its own step, never with the symbols.
      const resourceScope = (itemLogs.resources ?? []).map((op) => JSON.stringify(op));
      expect(resourceScope.length).toBeGreaterThan(0);
      const runs = actual.filter((_op, at) => resourceScope.every((op, offset) => JSON.stringify(actual[at + offset]) === op)).length;
      expect(runs, `${kind} draws the resource once`).toBe(1);
      // So is the crest, at its opacity.
      const crestScope = (itemLogs.crests ?? []).map((op) => JSON.stringify(op));
      expect(crestScope.length).toBeGreaterThan(0);
      expect(crestScope).toContain(JSON.stringify(['set:globalAlpha', 0.6]));
      // The imported crest is drawn at its opacity in the Crests step.
      expect(crestScope).toContain(JSON.stringify(['set:globalAlpha', 0.5]));
      expect(crestScope.some((op) => op.startsWith('["drawImage"'))).toBe(true);
      const crestRuns = actual.filter((_op, at) => crestScope.every((op, offset) => JSON.stringify(actual[at + offset]) === op)).length;
      expect(crestRuns, `${kind} draws the crest once`).toBe(1);
      // The person's skin tone is painted identically in every format.
      expect((itemLogs.symbols ?? []).map((op) => JSON.stringify(op)))
        .toContain(JSON.stringify(['set:fillStyle', themeSymbolColor('monochrome', PERSON_SKIN_COLORS.dark)]));
      // So is the beast's species.
      expect((itemLogs.symbols ?? []).map((op) => JSON.stringify(op)))
        .toContain(JSON.stringify(['set:fillStyle', themeSymbolColor('monochrome', BEAST_LOOKS.fox.fur)]));
    }
    expect(load).toHaveBeenCalledWith(project.textures?.land, 'monochrome');
  });
});
