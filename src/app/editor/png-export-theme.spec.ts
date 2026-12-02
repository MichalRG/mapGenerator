import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { COASTLINE_WIDTH, drawCoastline, type CoastlineContext } from '../map/coastline-render';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import { drawPaths } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { cellColor } from '../map/raster-renderer';
import { INK } from '../map/symbol-art';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { MAP_THEMES, setProjectTheme, themeSymbolColor, type MapTheme } from '../map/themes';
import { PngEncoder } from './png-export';

/**
 * Export PNG draws the raster, coastline, paths and symbols in the project's theme and the labels
 * unchanged. A Proxy context records every call and property write; the expected calls are what the
 * pure drawing modules write for the same theme. Theme arguments go through local casts.
 */

type Call = [string, ...unknown[]];
type Rgb = readonly [number, number, number];

const cellColorT = cellColor as unknown as (t: number, b: number, theme?: MapTheme) => Rgb;
const buildT = buildCoastline as unknown as (project: MapProject, theme?: MapTheme) => ReturnType<typeof buildCoastline>;
const coastT = drawCoastline as unknown as (ctx: CoastlineContext, g: ReturnType<typeof buildCoastline>, theme?: MapTheme) => void;
const pathsT: (ctx: CanvasRenderingContext2D, paths: readonly PlacedPath[], theme?: MapTheme, terrain?: MapProject) => void = drawPaths;
const symbolsT = drawSymbols as unknown as (ctx: SymbolContext, symbols: readonly PlacedSymbol[], theme?: MapTheme) => void;

interface FakeImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface Recording {
  log: Call[];
  images: FakeImage[];
  context: Record<string, unknown>;
}

function recording(real = false): Recording {
  const log: Call[] = [];
  const images: FakeImage[] = [];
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
      if (real && name === 'createImageData') {
        return (w: number, h: number): FakeImage => {
          log.push(['createImageData', w, h]);
          const image = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          images.push(image);
          return image;
        };
      }
      if (real && name === 'putImageData') {
        return (...args: unknown[]): void => {
          log.push(['putImageData', ...args]);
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

/** A forested island with a lake and a bay on a 64 x 48 map. */
function coastal(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 2; row <= 8; row++) {
    for (let col = 2; col <= 9; col++) put(col, row, TerrainCode.Land, col < 6 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(5, 5, TerrainCode.Water, BiomeCode.None);
  put(6, 5, TerrainCode.Water, BiomeCode.None);
  for (let row = 3; row <= 4; row++) for (let col = 11; col <= 13; col++) put(col, row, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, theme);
  return project;
}

const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 30, y: 25 }, { x: 55, y: 20 }] },
  { kind: 'road', width: 3, points: [{ x: 5, y: 40 }, { x: 60, y: 35 }] },
  { kind: 'sea-route', width: 4, points: [{ x: 8, y: 44 }, { x: 50, y: 46 }] },
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'cave', x: 20, y: 20, scale: 1 },
  { kind: 'camp', x: 40, y: 30, scale: 1 },
  { kind: 'castle', x: 30, y: 12, scale: 1 },
];
const LABELS: PlacedLabel[] = [
  {
    text: 'Northmere',
    x: 32,
    y: 24,
    size: 12,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  },
];

function withContent(project: MapProject): MapProject {
  project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
  project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
  project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
  return project;
}

function logOf(draw: (context: Record<string, unknown>) => void): Call[] {
  const rec = recording();
  draw(rec.context);
  return rec.log;
}

/** What the pure modules draw for this project in this theme, in the encoder's order. */
function expectedDrawn(project: MapProject, theme?: MapTheme): Call[] {
  return [
    ...logOf((c) => coastT(c as unknown as CoastlineContext, buildT(project, theme), theme)),
    ...logOf((c) => pathsT(c as unknown as CanvasRenderingContext2D, project.paths, theme, project)),
    ...logOf((c) => symbolsT(c as unknown as SymbolContext, project.symbols, theme)),
    ...logOf((c) => drawLabels(c as unknown as LabelContext, project.labels)),
  ];
}

/** drawCoastline with the paper look of the theme as its fourth argument (a new optional argument). */
const coastLookT = drawCoastline as unknown as (
  ctx: CoastlineContext,
  g: ReturnType<typeof buildCoastline>,
  theme?: MapTheme,
  look?: unknown,
) => void;
const paperLookT = buildPaperLook as unknown as (project: MapProject, theme?: unknown) => unknown;

/** The path, symbol and label calls the encoder draws after the coastline, for this project and theme. */
function expectedTail(project: MapProject, theme?: MapTheme): Call[] {
  return [
    ...logOf((c) => pathsT(c as unknown as CanvasRenderingContext2D, project.paths, theme, project)),
    ...logOf((c) => symbolsT(c as unknown as SymbolContext, project.symbols, theme)),
    ...logOf((c) => drawLabels(c as unknown as LabelContext, project.labels)),
  ];
}

/**
 * What the pure modules draw in the encoder's order: for Coloured the three-argument coastline, for
 * Parchment and Monochrome the coastline with the paper look of the theme; then the exact tail.
 */
function expectedDrawnWithPaperLook(project: MapProject, theme: MapTheme): Call[] {
  const coast =
    theme === 'coloured'
      ? logOf((c) => coastT(c as unknown as CoastlineContext, buildT(project, theme), theme))
      : logOf((c) => coastLookT(c as unknown as CoastlineContext, buildT(project, theme), theme, paperLookT(project, theme)));
  return [...coast, ...expectedTail(project, theme)];
}

/** Every stroke call with the lineWidth and strokeStyle in effect for it (save and restore aware). */
function strokesIn(log: Call[]): Array<{ index: number; width: number; style: string }> {
  const out: Array<{ index: number; width: number; style: string }> = [];
  const stack: Array<{ width: number; style: string }> = [];
  let width = 1;
  let style = '#000000';
  log.forEach((call: Call, index: number) => {
    switch (call[0]) {
      case 'save':
        stack.push({ width, style });
        break;
      case 'restore': {
        const previous = stack.pop();
        if (previous) {
          width = previous.width;
          style = previous.style;
        }
        break;
      }
      case 'set:lineWidth':
        width = Number(call[1]);
        break;
      case 'set:strokeStyle':
        style = String(call[1]).toLowerCase();
        break;
      case 'stroke':
        out.push({ index, width, style });
        break;
      default:
        break;
    }
  });
  return out;
}

describe('PngEncoder with a theme', () => {
  let encoder: PngEncoder;
  let fake: Recording;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    fake = recording(true);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => fake.context) as unknown as HTMLCanvasElement['getContext'],
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      fake.log.push(['toBlob']);
      callback(pngBlob);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The calls between putImageData and toBlob. */
  function drawn(): Call[] {
    const putIndex = fake.log.findIndex((c: Call) => c[0] === 'putImageData');
    const blobIndex = fake.log.findIndex((c: Call) => c[0] === 'toBlob');
    return fake.log.slice(putIndex + 1, blobIndex === -1 ? undefined : blobIndex);
  }

  const writes = (log: Call[], prop: string): string[] =>
    log.filter((c: Call) => c[0] === `set:${prop}`).map((c: Call) => String(c[1]).toLowerCase());

  it('writes the raster bytes of the project theme, with alpha 255', async () => {
    for (const theme of MAP_THEMES) {
      fake = recording(true);
      const project = coastal(theme);
      await encoder.encode(project);
      const image = fake.images[0];
      expect(image.width).toBe(project.width);
      for (let y = 0; y < project.height; y++) {
        for (let x = 0; x < project.width; x++) {
          const idx = Math.floor(y / project.cellSize) * project.columns + Math.floor(x / project.cellSize);
          const o = (y * project.width + x) * 4;
          const expected = [...cellColorT(project.terrain[idx], project.biome[idx], theme), 255];
          if (
            image.data[o] !== expected[0] ||
            image.data[o + 1] !== expected[1] ||
            image.data[o + 2] !== expected[2] ||
            image.data[o + 3] !== 255
          ) {
            throw new Error(`${theme}: pixel ${x},${y} is not the theme colour`);
          }
        }
      }
    }
  });

  it('draws different raster bytes for different themes', async () => {
    const bytes = new Map<string, Uint8ClampedArray>();
    for (const theme of MAP_THEMES) {
      fake = recording(true);
      await encoder.encode(coastal(theme));
      bytes.set(theme, fake.images[0].data);
    }
    const differs = (a: Uint8ClampedArray, b: Uint8ClampedArray): boolean => a.some((v, i) => v !== b[i]);
    expect(differs(bytes.get('coloured')!, bytes.get('parchment')!)).toBe(true);
    expect(differs(bytes.get('coloured')!, bytes.get('monochrome')!)).toBe(true);
    expect(differs(bytes.get('parchment')!, bytes.get('monochrome')!)).toBe(true);
    expect(bytes.has('parchment-tinted')).toBe(true);
    expect(differs(bytes.get('parchment-tinted')!, bytes.get('parchment')!)).toBe(false);
  });

  it('strokes the coastline outline in the ink of the project theme', async () => {
    for (const theme of MAP_THEMES) {
      fake = recording(true);
      const project = withContent(coastal(theme));
      await encoder.encode(project);
      // The calls before the paths, symbols and labels are the coastline portion (it may hold more strokes
      // than the outline in the paper themes: the inner shading and the ripples).
      const all = drawn();
      const head = all.slice(0, all.length - expectedTail(project, theme).length);
      const strokes = strokesIn(head);
      const outline = strokes.filter((s) => s.width === COASTLINE_WIDTH);
      expect(outline.length, theme).toBe(1);
      expect(outline[0].style, theme).toBe(themeSymbolColor(theme, INK).toLowerCase());
      // The outline is the last stroke before any path call.
      expect(outline[0].index, theme).toBe(strokes[strokes.length - 1].index);
    }
  });

  it('draws the coastline, paths, symbols and labels exactly as the pure modules do for the theme', async () => {
    for (const theme of MAP_THEMES) {
      fake = recording(true);
      const project = withContent(coastal(theme));
      await encoder.encode(project);
      // Coloured is exact as before; the paper themes draw the coastline with the paper look of the theme.
      expect(drawn(), theme).toEqual(expectedDrawnWithPaperLook(project, theme));
      if (theme === 'coloured') expect(drawn(), theme).toEqual(expectedDrawn(project, theme));
    }
  });

  it('draws the Coloured calls for a Coloured project, as when no theme is passed', async () => {
    const project = withContent(coastal('coloured'));
    await encoder.encode(project);
    expect(drawn()).toEqual(expectedDrawn(project, undefined));
  });

  it('draws different path and symbol colours in Parchment than in Coloured', async () => {
    // Only the strokeStyle writes of the path and symbol tail are compared: the coastline portion of a
    // paper theme has more strokes (shading, ripples) than the Coloured one.
    const tailStrokes = (project: MapProject, theme: MapTheme): string[] => {
      const all = drawn();
      const tail = all.slice(all.length - expectedTail(project, theme).length);
      return writes(tail, 'strokeStyle');
    };
    const coloured = withContent(coastal('coloured'));
    await encoder.encode(coloured);
    const colouredStrokes = tailStrokes(coloured, 'coloured');
    fake = recording(true);
    const parchment = withContent(coastal('parchment'));
    await encoder.encode(parchment);
    const parchmentStrokes = tailStrokes(parchment, 'parchment');
    expect(colouredStrokes.length).toBeGreaterThan(0);
    expect(parchmentStrokes.length).toBe(colouredStrokes.length);
    expect(parchmentStrokes).not.toEqual(colouredStrokes);
  });

  it('draws the labels with the same calls in every theme', async () => {
    const labelCalls = logOf((c) => drawLabels(c as unknown as LabelContext, LABELS));
    expect(labelCalls.length).toBeGreaterThan(0);
    for (const theme of MAP_THEMES) {
      fake = recording(true);
      await encoder.encode(withContent(coastal(theme)));
      const all = drawn();
      expect(all.slice(all.length - labelCalls.length), theme).toEqual(labelCalls);
    }
  });
});
