import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { compassLayout, frameLayout, projectBorderFrame, projectCompassRose, setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin, finishFrameSilhouette, type DecorationContext } from '../map/map-decorations-render';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import { drawPaths, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { MAP_THEMES, setProjectTheme, type MapTheme } from '../map/themes';
import { PngEncoder } from './png-export';

/**
 * Export PNG with the border frame and compass rose (P1 THEME T3). A Proxy context records every call
 * and property write. What the encoder must draw after the symbols is computed by running the same pure
 * modules on their own recorders and comparing log slices, so the specs follow the draw order without
 * pinning how each module draws. Errors are forced by throwing from the recorded call at a chosen log
 * index. Owner rule 10: nothing here asserts the absence of a call over a whole log of a map with
 * symbols, labels or paths (frozen code translates, scales and sets fonts and line dashes); the
 * decoration slices are compared exactly instead.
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

/** A recording context; the call at log index throwAt (when given) throws after it is recorded. */
function recording(throwAt?: number): FakeRecording {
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
        const index = log.length;
        log.push([name, ...args]);
        if (name === 'save') alphas.push(alpha);
        if (name === 'restore') alpha = alphas.pop() ?? alpha;
        if (index === throwAt) throw new Error(`forced failure of ${name} at ${index}`);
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
  width?: number;
  height?: number;
  theme: MapTheme;
  frame?: boolean;
  compass?: boolean;
  /** Paths, symbols and labels. */
  content?: boolean;
  /** Labels only; the compass is the only drawing that uses fillText when there are none. */
  labels?: boolean;
}

/** An island with a lake on a sea map, with the requested items and settings. */
function build(options: BuildOptions): MapProject {
  const project = createMapProject({ width: options.width ?? 192, height: options.height ?? 144 });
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
  if (options.content !== false) {
    project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
    project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
  }
  if (options.content !== false || options.labels === true) project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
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

/** What the pure modules draw after the coastline, in the draw order of the encoder, part by part. */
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

describe('PngEncoder with the border frame and compass rose', () => {
  let encoder: PngEncoder;
  let fake: FakeRecording;
  let canvases: HTMLCanvasElement[];
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });

  function install(throwAt?: number): void {
    fake = recording(throwAt);
    canvases = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      canvases.push(this);
      return fake.context;
    } as unknown as HTMLCanvasElement['getContext']);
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

  async function failureOf(project: MapProject, throwAt: number): Promise<string> {
    install(throwAt);
    try {
      await encoder.encode(project);
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error('expected the export to fail');
  }

  describe('draw order and content', () => {
    it('exports the floral frame with its saved rail and leaf colours', async () => {
      const project = build({ theme: 'parchment', frame: true });
      const options = { outer: '#344221', ornamentColor: '#776333' };
      project.settings.borderFrameStyle = 'floral';
      project.settings.borderFrameOptions = options;
      const frame = opsOf((ctx) => drawFrameLines(ctx as unknown as DecorationContext,
        frameLayout(project), 'parchment', 'floral', options));
      expect(frame.some(([method]) => method === 'bezierCurveTo')).toBe(true);
      expect((await drawnFor(project)).slice(-frame.length)).toEqual(frame);
    });

    it('draws the curved frame rails and removes the outside corners of a shaped PNG', async () => {
      const project = build({ theme: 'parchment', frame: true });
      const options = { shape: 'ogee', cornerDepth: 8 } as const;
      project.settings.borderFrameOptions = options;
      const layout = frameLayout(project, options);
      const frame = opsOf((ctx) => {
        drawFrameLines(ctx as unknown as DecorationContext, layout, 'parchment', 'classic', options);
        finishFrameSilhouette(ctx as unknown as Parameters<typeof finishFrameSilhouette>[0], layout);
      });
      expect(frame.some(([method]) => method === 'bezierCurveTo')).toBe(true);
      expect((await drawnFor(project)).slice(-frame.length)).toEqual(frame);
    });

    it('draws the compass, then the margin, then the labels and the frame lines after the symbols in every theme', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, frame: true, compass: true });
        const parts = expectedParts(project, theme);
        expect(parts.compass.length, theme).toBeGreaterThan(0);
        expect(parts.margin.length, theme).toBeGreaterThan(0);
        expect(parts.lines.length, theme).toBeGreaterThan(0);
        const actual = await drawnFor(project);
        const tail = tailOf(parts);
        expect(actual.slice(actual.length - tail.length), theme).toEqual(tail);
        // Nothing before the paths differs from the same map exported with both decorations off.
        const off = build({ theme });
        const offActual = await drawnFor(off);
        const offTail = tailOf(expectedParts(off, theme));
        expect(actual.slice(0, actual.length - tail.length), theme).toEqual(offActual.slice(0, offActual.length - offTail.length));
      }
    });

    it('draws the frame alone as margin before the labels and lines after them, with no compass', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, frame: true });
        const parts = expectedParts(project, theme);
        expect(parts.compass, theme).toEqual([]);
        expect(parts.margin.length, theme).toBeGreaterThan(0);
        const actual = await drawnFor(project);
        const tail = tailOf(parts);
        expect(actual.slice(actual.length - tail.length), theme).toEqual(tail);
      }
    });

    it('draws the compass alone with the layout of a map without a frame, and no margin or lines', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, compass: true });
        const parts = expectedParts(project, theme);
        expect(parts.compass.length, theme).toBeGreaterThan(0);
        expect(parts.margin, theme).toEqual([]);
        expect(parts.lines, theme).toEqual([]);
        const actual = await drawnFor(project);
        const tail = tailOf(parts);
        expect(actual.slice(actual.length - tail.length), theme).toEqual(tail);
        // The compass moves in when the frame is on, so the two exports differ.
        const withFrame = expectedParts(build({ theme, compass: true, frame: true }), theme);
        expect(withFrame.compass, theme).not.toEqual(parts.compass);
      }
    });

    it('draws the decorations on a map without paths, symbols or labels', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, frame: true, compass: true, content: false });
        const parts = expectedParts(project, theme);
        expect(parts.paths).toEqual([]);
        expect(parts.symbols).toEqual([]);
        expect(parts.labels).toEqual([]);
        const actual = await drawnFor(project);
        const tail = tailOf(parts);
        expect(actual.slice(actual.length - tail.length), theme).toEqual(tail);
      }
    });

    it('draws the decorations on a map exactly 128 units on its smaller side', async () => {
      const project = build({ width: 128, height: 132, theme: 'parchment', frame: true, compass: true });
      const parts = expectedParts(project, 'parchment');
      expect(parts.compass.length).toBeGreaterThan(0);
      expect(parts.margin.length).toBeGreaterThan(0);
      const actual = await drawnFor(project);
      const tail = tailOf(parts);
      expect(actual.slice(actual.length - tail.length)).toEqual(tail);
    });

    it('draws no decoration at all on a map whose smaller side is under 128 units, with both settings on', async () => {
      for (const theme of MAP_THEMES) {
        const on = build({ width: 124, height: 200, theme, frame: true, compass: true });
        const off = build({ width: 124, height: 200, theme });
        expect(projectBorderFrame(on)).toBe(true);
        expect(projectCompassRose(on)).toBe(true);
        const loggedOn = await drawnFor(on);
        const loggedOff = await drawnFor(off);
        expect(loggedOn, theme).toEqual(loggedOff);
      }
    });

    it('draws nothing after the labels when both settings are off', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme });
        const parts = expectedParts(project, theme);
        expect(parts.compass).toEqual([]);
        expect(parts.margin).toEqual([]);
        expect(parts.lines).toEqual([]);
        const actual = await drawnFor(project);
        const tail = tailOf(parts);
        expect(tail.length).toBeGreaterThan(0);
        expect(actual.slice(actual.length - tail.length), theme).toEqual(tail);
      }
    });
  });

  describe('size', () => {
    it('keeps the canvas at the map size and draws at one pixel per map unit with both on', async () => {
      for (const [width, height] of [[192, 144], [136, 300]]) {
        install();
        const project = build({ width, height, theme: 'parchment', frame: true, compass: true });
        await encoder.encode(project);
        expect(canvases.length).toBeGreaterThan(0);
        expect(canvases[0].width).toBe(width);
        expect(canvases[0].height).toBe(height);
        const created = fake.log.find((c: LoggedOp) => c[0] === 'createImageData') as LoggedOp;
        expect(created.slice(1)).toEqual([width, height]);
        expect(fake.images[0].width).toBe(width);
        expect(fake.images[0].height).toBe(height);
      }
    });
  });

  describe('errors', () => {
    const FRAME_FAILED = 'the border frame could not be drawn';
    const COMPASS_FAILED = 'the compass rose could not be drawn';

    /** Where each part of the tail sits in the log of an export of this project. */
    async function layoutOf(project: MapProject, theme: MapTheme): Promise<{ parts: TailParts; start: Record<keyof TailParts, number> }> {
      install();
      await encoder.encode(project);
      const parts = expectedParts(project, theme);
      const blobIndex = fake.log.findIndex((c: LoggedOp) => c[0] === 'toBlob');
      const tailStart = blobIndex - tailOf(parts).length;
      const start = {} as Record<keyof TailParts, number>;
      let cursor = tailStart;
      for (const part of ['paths', 'symbols', 'compass', 'margin', 'labels', 'lines'] as const) {
        start[part] = cursor;
        cursor += parts[part].length;
      }
      return { parts, start };
    }

    /** The log index of the first recorded method call of a part (a property write cannot be failed). */
    const firstCall = (part: LoggedOp[], from: number, name?: string): number => {
      const offset = part.findIndex((op) => (name ? op[0] === name : !op[0].startsWith('set:')));
      if (offset < 0) throw new Error(`the part has no ${name ?? 'method'} call`);
      return from + offset;
    };

    it('fails with the compass message when the compass drawing throws', async () => {
      // No labels: apart from the compass, nothing in this export draws text.
      const project = build({ theme: 'parchment', compass: true, content: false });
      const { parts, start } = await layoutOf(project, 'parchment');
      expect(parts.compass.length).toBeGreaterThan(0);
      for (const name of [undefined, 'fillText']) {
        const message = await failureOf(project, firstCall(parts.compass, start.compass, name));
        expect(message, String(name)).toContain(COMPASS_FAILED);
        expect(message, String(name)).not.toContain(FRAME_FAILED);
      }
    });

    it('fails with the compass message when the compass is drawn next to the frame', async () => {
      const project = build({ theme: 'monochrome', frame: true, compass: true });
      const { parts, start } = await layoutOf(project, 'monochrome');
      const message = await failureOf(project, firstCall(parts.compass, start.compass));
      expect(message).toContain(COMPASS_FAILED);
      expect(message).not.toContain(FRAME_FAILED);
    });

    it('fails with the border frame message when the margin drawing throws', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, frame: true, compass: true });
        const { parts, start } = await layoutOf(project, theme);
        const message = await failureOf(project, firstCall(parts.margin, start.margin));
        expect(message, theme).toContain(FRAME_FAILED);
        expect(message, theme).not.toContain(COMPASS_FAILED);
      }
    });

    it('fails with the border frame message when the margin grain throws', async () => {
      for (const theme of ['parchment', 'monochrome'] as const) {
        const project = build({ theme, frame: true });
        const { parts, start } = await layoutOf(project, theme);
        const message = await failureOf(project, firstCall(parts.margin, start.margin, 'fillRect'));
        expect(message, theme).toContain(FRAME_FAILED);
        expect(message, theme).not.toContain('the paper texture could not be drawn');
      }
    });

    it('fails with the border frame message when the frame lines throw', async () => {
      for (const theme of MAP_THEMES) {
        const project = build({ theme, frame: true, compass: true });
        const { parts, start } = await layoutOf(project, theme);
        const message = await failureOf(project, firstCall(parts.lines, start.lines));
        expect(message, theme).toContain(FRAME_FAILED);
        expect(message, theme).not.toContain(COMPASS_FAILED);
      }
    });

    it('keeps the label failure message when the labels throw with the frame on', async () => {
      const project = build({ theme: 'parchment', frame: true, compass: true });
      const { parts, start } = await layoutOf(project, 'parchment');
      const message = await failureOf(project, firstCall(parts.labels, start.labels));
      expect(message).toContain('the labels could not be drawn');
    });
  });
});
