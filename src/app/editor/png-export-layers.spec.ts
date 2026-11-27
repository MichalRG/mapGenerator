import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { drawVisibleCoastline } from '../map/coastline-render';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { setProjectLayerHidden, type MapLayer, type TerrainVisibility } from '../map/layers';
import { compassLayout, frameLayout, projectBorderFrame, projectCompassRose, setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin, type DecorationContext } from '../map/map-decorations-render';
import type { MapAsset } from '../map/assets';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook, type PaperLook } from '../map/paper-look';
import { drawPaperGrain, type PaperLookContext } from '../map/paper-look-render';
import { drawPaths, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { renderMapImage, type PixelBuffer } from '../map/raster-renderer';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import { MAP_THEMES, setProjectTheme, type MapTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import { PngEncoder } from './png-export';

/**
 * Export PNG follows layer visibility (P1 LAYERS L1, AC19, Assumption A3). The context is a recording
 * Proxy. What the encoder must draw is computed by running the same pure modules on their own
 * recorders and comparing log slices, so the specs follow the draw order without pinning how each module
 * draws. Hidden Symbols, Paths and Labels leave out exactly their slice of the log; hidden Land and
 * Water change the raster bytes and the coastline slice through the shared pure functions; the compass,
 * margin paper and frame lines are drawn whatever the visibility. Owner rule 10: nothing here asserts
 * the absence of a call over a whole log; slices are compared exactly, and the fixtures that look for
 * the coastline slice hold no paths, symbols or labels.
 */

type LoggedOp = [string, ...unknown[]];

interface FakeImagePixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface FakeRecording {
  log: LoggedOp[];
  images: FakeImagePixels[];
  context: Record<string, unknown>;
}

function recording(): FakeRecording {
  const log: LoggedOp[] = [];
  const images: FakeImagePixels[] = [];
  let alpha = 1;
  const alphas: number[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      if (name === 'globalAlpha') return alpha;
      if (name === 'createLinearGradient') return (...axis: number[]) => {
        const stops: [number, string][] = [];
        const gradient = { axis, stops };
        Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
        log.push([name, ...axis]);
        return gradient;
      };
      if (name === 'createImageData') {
        return (w: number, h: number): FakeImagePixels => {
          log.push(['createImageData', w, h]);
          const image = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          images.push(image);
          return image;
        };
      }
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        if (name === 'save') alphas.push(alpha);
        if (name === 'restore') alpha = alphas.pop() ?? alpha;
      };
    },
    set(_target, key, value): boolean {
      if (key === 'globalAlpha') alpha = Number(value);
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, images, context: context as unknown as Record<string, unknown> };
}

function opsOf(draw: (context: Record<string, unknown>) => void): LoggedOp[] {
  const rec = recording();
  draw(rec.context);
  return rec.log;
}

const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 50 }] },
  { kind: 'road', width: 3, points: [{ x: 5, y: 120 }, { x: 150, y: 100 }] },
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'castle', x: 80, y: 40, scale: 1 },
  { kind: 'camp', x: 40, y: 90, scale: 1 },
];
const LABELS: PlacedLabel[] = [
  { text: 'Northmere', x: 96, y: 72, size: 12, font: 'serif', bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0 },
];

interface BuildOptions {
  theme: MapTheme;
  frame?: boolean;
  compass?: boolean;
  /** Paths, symbols and labels. */
  content?: boolean;
}

/** An island with a lake on a sea map, with the requested items and settings. */
function build(options: BuildOptions): MapProject {
  const project = createMapProject({ width: 192, height: 144 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 14; col++) put(col, row, TerrainCode.Land, col < 8 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(6, 6, TerrainCode.Water, BiomeCode.None);
  put(7, 6, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, options.theme);
  if (options.content === true) {
    project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
    project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
    project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
  }
  setProjectBorderFrame(project, options.frame === true);
  setProjectCompassRose(project, options.compass === true);
  return project;
}

type MarginGrainArg = Parameters<typeof drawFrameMargin>[3];

interface TailParts {
  paths: LoggedOp[];
  symbols: LoggedOp[];
  compass: LoggedOp[];
  margin: LoggedOp[];
  labels: LoggedOp[];
  lines: LoggedOp[];
}

/** What the pure modules draw after the coastline, part by part, in the encoder's draw order. */
function expectedParts(project: MapProject, theme: MapTheme): TailParts {
  const frameOn = projectBorderFrame(project);
  const frame = frameOn ? frameLayout(project) : null;
  const compass = projectCompassRose(project) ? compassLayout(project, frameOn) : null;
  const look = buildPaperLook(project, theme);
  const grain = (look ? { grain: look.grain } : null) as unknown as MarginGrainArg;
  return {
    paths: project.paths.length > 0 ? opsOf((c) => Reflect.apply(drawPaths, undefined, [c as unknown as PathContext, project.paths, theme, project])) : [],
    symbols: project.symbols.length > 0 ? opsOf((c) => drawSymbols(c as unknown as SymbolContext, project.symbols, theme)) : [],
    compass: compass ? opsOf((c) => drawCompassRose(c as unknown as DecorationContext, compass, theme)) : [],
    margin: frame ? opsOf((c) => drawFrameMargin(c as unknown as DecorationContext, frame, theme, grain)) : [],
    labels: project.labels.length > 0 ? opsOf((c) => drawLabels(c as unknown as LabelContext, project.labels)) : [],
    lines: frame ? opsOf((c) => drawFrameLines(c as unknown as DecorationContext, frame, theme)) : [],
  };
}

const tailOf = (parts: TailParts): LoggedOp[] => [
  ...parts.paths,
  ...parts.symbols,
  ...parts.compass,
  ...parts.margin,
  ...parts.labels,
  ...parts.lines,
];

const drawV = drawVisibleCoastline as unknown as (
  ctx: unknown,
  geometry: ReturnType<typeof buildCoastline>,
  visibility: TerrainVisibility,
  theme?: MapTheme,
  look?: PaperLook | null,
  drawGrain?: () => void,
) => void;
const renderImageV = renderMapImage as unknown as (
  project: MapProject,
  buffer: PixelBuffer,
  theme?: MapTheme,
  visibility?: TerrainVisibility,
) => void;

const NO_LAND: TerrainVisibility = { land: false, water: true };
const NO_WATER: TerrainVisibility = { land: true, water: false };
const NONE: TerrainVisibility = { land: false, water: false };

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

describe('PngEncoder with hidden layers', () => {
  let encoder: PngEncoder;
  let fake: FakeRecording;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });

  function install(): void {
    fake = recording();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fake.context) as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      fake.log.push(['toBlob']);
      callback(pngBlob);
    });
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    install();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The calls between putImageData and toBlob. */
  function drawn(): LoggedOp[] {
    const putIndex = fake.log.findIndex((c: LoggedOp) => c[0] === 'putImageData');
    const blobIndex = fake.log.findIndex((c: LoggedOp) => c[0] === 'toBlob');
    return fake.log.slice(putIndex + 1, blobIndex === -1 ? undefined : blobIndex);
  }

  async function drawnFor(project: MapProject): Promise<LoggedOp[]> {
    install();
    await encoder.encode(project);
    return drawn();
  }

  /** The visible export, split into what comes before the tail and the tail parts, as a reference. */
  async function reference(project: MapProject, theme: MapTheme): Promise<{ prefix: LoggedOp[]; parts: TailParts }> {
    const parts = expectedParts(project, theme);
    const actual = await drawnFor(project);
    const tail = tailOf(parts);
    expect(actual.slice(actual.length - tail.length), `${theme} visible tail`).toEqual(tail);
    return { prefix: actual.slice(0, actual.length - tail.length), parts };
  }

  describe('Symbols, Paths and Labels', () => {
    it('leaves the symbols out when Symbols is hidden and draws everything else as before', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, content: true, frame: true, compass: true });
        const { prefix, parts } = await reference(project, theme);
        expect(parts.symbols.length, theme).toBeGreaterThan(0);
        setProjectLayerHidden(project, 'symbols', true);
        const actual = await drawnFor(project);
        expect(actual, theme).toEqual([...prefix, ...tailOf({ ...parts, symbols: [] })]);
      }
    });

    it('leaves the paths out when Paths is hidden and draws everything else as before', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, content: true, frame: true, compass: true });
        const { prefix, parts } = await reference(project, theme);
        expect(parts.paths.length, theme).toBeGreaterThan(0);
        setProjectLayerHidden(project, 'paths', true);
        const actual = await drawnFor(project);
        expect(actual, theme).toEqual([...prefix, ...tailOf({ ...parts, paths: [] })]);
      }
    });

    it('leaves the labels out when Labels is hidden but still draws the frame lines', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, content: true, frame: true, compass: true });
        const { prefix, parts } = await reference(project, theme);
        expect(parts.labels.length, theme).toBeGreaterThan(0);
        expect(parts.lines.length, theme).toBeGreaterThan(0);
        setProjectLayerHidden(project, 'labels', true);
        const actual = await drawnFor(project);
        expect(actual, theme).toEqual([...prefix, ...tailOf({ ...parts, labels: [] })]);
      }
    });

    it('leaves all three out together', async () => {
      const project = build({ theme: 'parchment', content: true, frame: true, compass: true });
      const { prefix, parts } = await reference(project, 'parchment');
      for (const id of ['symbols', 'paths', 'labels'] as MapLayer[]) setProjectLayerHidden(project, id, true);
      const actual = await drawnFor(project);
      expect(actual).toEqual([...prefix, ...tailOf({ ...parts, symbols: [], paths: [], labels: [] })]);
    });

    it('exports a custom symbol without an icon source or a decode while Symbols is hidden', async () => {
      const asset: MapAsset = { id: 'icon-1', name: 'Dragon', data: 'data:image/png;base64,AAAA' };
      const withIcon = build({ theme: 'coloured' });
      (withIcon as unknown as { assets?: MapAsset[] }).assets = [asset];
      withIcon.symbols.push({ kind: CUSTOM_SYMBOL_KIND, asset: asset.id, x: 60, y: 60, scale: 1 } as unknown as PlacedSymbol);
      setProjectLayerHidden(withIcon, 'symbols', true);
      const plain = build({ theme: 'coloured' });

      const load = vi.fn(() => Promise.reject(new Error('cannot decode')));
      const icons = { load } as unknown as IconSource;
      install();
      await (encoder.encode as unknown as (p: MapProject, i?: IconSource) => Promise<Blob>).call(encoder, withIcon, icons);
      const hiddenLog = drawn();
      expect(load).not.toHaveBeenCalled();
      // With no icon source at all the export also succeeds, and draws what a map without the symbol draws.
      const noSource = await drawnFor(withIcon);
      const expected = await drawnFor(plain);
      expect(hiddenLog).toEqual(expected);
      expect(noSource).toEqual(expected);
    });
  });

  describe('Land and Water', () => {
    const cases: Array<[string, TerrainVisibility]> = [
      ['Land hidden', NO_LAND],
      ['Water hidden', NO_WATER],
      ['both hidden', NONE],
    ];

    function hide(project: MapProject, visibility: TerrainVisibility): void {
      if (!visibility.land) setProjectLayerHidden(project, 'land', true);
      if (!visibility.water) setProjectLayerHidden(project, 'water', true);
    }

    it('writes the terrain pixels of the shared visibility render', async () => {
      for (const theme of MAP_THEMES) {
        for (const [name, visibility] of cases) {
          const project = build({ theme });
          hide(project, visibility);
          install();
          await encoder.encode(project);
          const raster = fake.images[0];
          const expected: PixelBuffer = { data: new Uint8ClampedArray(project.width * project.height * 4), width: project.width, height: project.height };
          renderImageV(project, expected, theme, visibility);
          expect(sameBytes(raster.data, expected.data), `${theme} ${name}`).toBe(true);
          // The hidden class is really replaced: the result differs from the all-visible render.
          const full: PixelBuffer = { data: new Uint8ClampedArray(project.width * project.height * 4), width: project.width, height: project.height };
          renderImageV(project, full, theme);
          expect(sameBytes(raster.data, full.data), `${theme} ${name} differs from visible`).toBe(false);
        }
      }
    });

    it('draws the coastline of the shared visibility wrapper, with the same paper look and grain', async () => {
      for (const theme of MAP_THEMES) {
        const visibleLog = await drawnFor(build({ theme }));
        for (const [name, visibility] of cases) {
          const project = build({ theme });
          hide(project, visibility);
          const geometry = buildCoastline(project, theme);
          const look = buildPaperLook(project, theme);
          const expected = opsOf((c) =>
            look
              ? drawV(c, geometry, visibility, theme, look, () => drawPaperGrain(c as unknown as PaperLookContext, look.grain, look.width, look.height))
              : drawV(c, geometry, visibility, theme),
          );
          const actual = await drawnFor(project);
          expect(actual, `${theme} ${name}`).toEqual(expected);
          // Anchor: hiding terrain really changes the coastline drawing.
          expect(actual, `${theme} ${name} differs from visible`).not.toEqual(visibleLog);
        }
      }
    });

    it('still draws the compass, the margin paper and the frame lines whatever the visibility', async () => {
      for (const theme of MAP_THEMES) {
        for (const [name, visibility] of cases) {
          const project = build({ theme, frame: true, compass: true });
          hide(project, visibility);
          const parts = expectedParts(project, theme);
          expect(parts.compass.length, theme).toBeGreaterThan(0);
          expect(parts.margin.length, theme).toBeGreaterThan(0);
          expect(parts.lines.length, theme).toBeGreaterThan(0);
          const actual = await drawnFor(project);
          const tail = tailOf(parts);
          expect(actual.slice(actual.length - tail.length), `${theme} ${name}`).toEqual(tail);
        }
      }
    });

    it('leaves paths, symbols and labels alone while Land and Water are hidden', async () => {
      const project = build({ theme: 'coloured', content: true });
      const parts = expectedParts(project, 'coloured');
      hide(project, NONE);
      const actual = await drawnFor(project);
      const tail = tailOf(parts);
      expect(tail.length).toBeGreaterThan(0);
      expect(actual.slice(actual.length - tail.length)).toEqual(tail);
    });
  });
});
