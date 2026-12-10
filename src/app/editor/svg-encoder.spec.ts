import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { drawPaperGrain } from '../map/paper-look-render';
import { buildPaperLook } from '../map/paper-look';
import type { MapAsset } from '../map/assets';
import { setProjectLayerOrder } from '../map/layer-order';
import { LABEL_FONT_CATALOG, labelColorEntry, type PlacedLabel } from '../map/labels';
import { setProjectLayerHidden } from '../map/layers';
import { compassLayout, frameLayout, setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import { seaRouteDash } from '../map/path-render';
import { customSymbolBox, type SymbolIcon } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import type { MapTexture, TextureDrawable } from '../map/textures';
import { mapThemePalette, setProjectTheme, type MapTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import { buildMapLayers, drawMapLayers, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import type { TextureSource } from './texture-images';

/**
 * The SVG encoder (P1 EXPORT X3, AC10, AC13 to AC21, AC25): it draws the project through the shared
 * drawing code and writes the result as one SVG document. The canvas is the only thing doubled: every
 * canvas gets a recording context, and toDataURL returns a PNG data URL that spells out the canvas size
 * ('<W>x<H>' in base64), so each embedded image can be traced to the canvas it came from. The document is
 * read back with the DOMParser and judged by what it shows: elements, attributes and positions, never by
 * the exact text or by element counts that the specification does not fix. Every absence check first
 * asserts that the thing it guards against could appear (the label text, the dashed path, the icon).
 */

type LoggedOp = [string, ...unknown[]];

interface CanvasRec {
  canvas: HTMLCanvasElement;
  /** The canvas size at its first context request, because the encoder releases its canvases afterwards. */
  width: number;
  height: number;
  log: LoggedOp[];
  image: { data: Uint8ClampedArray; width: number; height: number } | null;
}

interface HarnessOptions {
  /** The width measureText returns; null gives the canvases that were never sized no 2D context. */
  measureWidth?: number | null;
  noContext?: boolean;
  createImageDataThrows?: boolean;
  /** Replaces the data URL a canvas encodes to. */
  dataUrl?: (canvas: HTMLCanvasElement) => string;
}

const PNG_PREFIX = 'data:image/png;base64,';

class CanvasHarness {
  recs: CanvasRec[] = [];
  encoded: HTMLCanvasElement[] = [];
  private readonly options: HarnessOptions;

  constructor(options: HarnessOptions = {}) {
    this.options = options;
  }

  install(): void {
    const make = (canvas: HTMLCanvasElement, type: unknown): unknown => this.makeContext(canvas, type);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, type: unknown) {
      return make(this, type);
    } as unknown as HTMLCanvasElement['getContext']);
    const encode = (canvas: HTMLCanvasElement): string => this.encode(canvas);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      return encode(this);
    } as unknown as HTMLCanvasElement['toDataURL']);
  }

  /** The recording of the canvas that had this size when it was first drawn on. */
  bySize(width: number, height: number): CanvasRec | undefined {
    return this.recs.find((r: CanvasRec) => r.width === width && r.height === height);
  }

  private encode(canvas: HTMLCanvasElement): string {
    this.encoded.push(canvas);
    if (this.options.dataUrl) return this.options.dataUrl(canvas);
    return PNG_PREFIX + btoa(`${canvas.width}x${canvas.height}`);
  }

  private makeContext(canvas: HTMLCanvasElement, type: unknown): unknown {
    if (type !== '2d' || this.options.noContext) return null;
    // A canvas nobody sized is the encoder's text-measuring canvas.
    if (this.options.measureWidth === null && canvas.width === 300 && canvas.height === 150) return null;
    const rec: CanvasRec = { canvas, width: canvas.width, height: canvas.height, log: [], image: null };
    this.recs.push(rec);
    const options = this.options;
    return new Proxy({} as Record<string, unknown>, {
      get(_target, key): unknown {
        const name = String(key);
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => {
            rec.log.push(['createImageData', w, h]);
            if (options.createImageDataThrows) throw new Error('no memory for the image');
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        if (name === 'putImageData') {
          return (image: CanvasRec['image']): void => {
            rec.log.push(['putImageData']);
            rec.image = image;
          };
        }
        if (name === 'measureText') {
          return (text: unknown): unknown => {
            rec.log.push(['measureText', text]);
            return { width: options.measureWidth ?? 6 };
          };
        }
        return (...args: unknown[]): void => {
          rec.log.push([name, ...args]);
        };
      },
      set(_target, key, value): boolean {
        rec.log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
  }
}

// ---------------------------------------------------------------------------------------------
// Reading the document back

interface ParsedSvg {
  text: string;
  doc: Document;
  root: Element;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAWN = new Set(['path', 'rect', 'text', 'image', 'use']);
const DEFINITIONS = ['defs', 'pattern', 'clipPath', 'mask', 'symbol', 'marker'];

function readBlob(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (): void => resolve(String(reader.result));
    reader.onerror = (): void => reject(new Error('could not read the blob'));
    reader.readAsText(blob);
  });
}

function parseSvg(text: string): ParsedSvg {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  return { text, doc, root: doc.documentElement };
}

const all = (svg: ParsedSvg): Element[] => Array.from(svg.doc.getElementsByTagName('*'));
const tagged = (svg: ParsedSvg, name: string): Element[] => all(svg).filter((el: Element) => el.localName === name);

function isInside(el: Element, names: readonly string[]): boolean {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (names.includes(p.localName)) return true;
  }
  return false;
}

/** The elements that paint on the map, in document order, outside every definition. */
function drawn(svg: ParsedSvg): Element[] {
  return all(svg).filter((el: Element) => DRAWN.has(el.localName) && !isInside(el, DEFINITIONS));
}

const norm = (value: string | null | undefined): string => (value ?? '').trim().toLowerCase();
const num = (el: Element, name: string, fallback = 0): number => {
  const raw = el.getAttribute(name);
  return raw === null || raw.trim() === '' ? fallback : parseFloat(raw);
};
const hrefOf = (el: Element): string => el.getAttribute('xlink:href') ?? el.getAttribute('href') ?? '';
const textOf = (el: Element): string => el.textContent ?? '';
const decodeUrl = (href: string): string => atob(href.slice(href.indexOf(',') + 1));

function isDashed(el: Element): boolean {
  const value = el.getAttribute('stroke-dasharray');
  if (value === null || norm(value) === 'none') return false;
  return value
    .split(/[\s,]+/)
    .filter((s: string) => s !== '')
    .some((s: string) => parseFloat(s) > 0);
}

function urlTarget(value: string | null): string | null {
  const hit = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)$/.exec((value ?? '').trim());
  return hit ? hit[1] : null;
}

function patternIdOf(el: Element): string | null {
  return urlTarget(el.getAttribute('fill'));
}

function elementById(svg: ParsedSvg, id: string): Element | null {
  return all(svg).find((el: Element) => el.getAttribute('id') === id) ?? null;
}

interface PatternShape {
  el: Element;
  id: string;
  /** The href of the pattern's embedded image. */
  href: string;
  /** '<W>x<H>' of the canvas the image was encoded from, or '' when the href is not such an encoding. */
  image: string;
}

/** The pattern elements, each with its embedded image. */
function patternsOf(svg: ParsedSvg): PatternShape[] {
  return tagged(svg, 'pattern').map((el: Element) => {
    const img = Array.from(el.getElementsByTagName('*')).find((c: Element) => c.localName === 'image');
    const href = img ? hrefOf(img) : '';
    let image = '';
    try {
      const decoded = href.startsWith(PNG_PREFIX) ? decodeUrl(href) : '';
      image = /^\d+x\d+$/.test(decoded) ? decoded : '';
    } catch {
      image = '';
    }
    return { el, id: el.getAttribute('id') ?? '', href, image };
  });
}

type Affine = [number, number, number, number, number, number];
const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

function multiply(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function parseTransform(value: string | null): Affine {
  let result: Affine = IDENTITY;
  if (!value) return result;
  const pattern = /(matrix|translate|scale|rotate)\s*\(([^)]*)\)/g;
  for (let hit = pattern.exec(value); hit; hit = pattern.exec(value)) {
    const a = hit[2]
      .split(/[\s,]+/)
      .filter((s: string) => s !== '')
      .map(Number);
    let t: Affine;
    if (hit[1] === 'matrix') t = [a[0], a[1], a[2], a[3], a[4], a[5]];
    else if (hit[1] === 'translate') t = [1, 0, 0, 1, a[0], a[1] ?? 0];
    else if (hit[1] === 'scale') t = [a[0], 0, 0, a[1] ?? a[0], 0, 0];
    else {
      const r = (a[0] * Math.PI) / 180;
      t = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
    }
    result = multiply(result, t);
  }
  return result;
}

function ancestorTransform(el: Element): Affine {
  const chain: Element[] = [];
  for (let p = el.parentElement; p; p = p.parentElement) chain.unshift(p);
  let result: Affine = IDENTITY;
  for (const p of chain) result = multiply(result, parseTransform(p.getAttribute('transform')));
  return result;
}

interface BoxShape {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where a drawn image or use of an image lands on the map: the axis-aligned box of its transformed rectangle. */
function placedBox(svg: ParsedSvg, el: Element): BoxShape | null {
  let target = el;
  let matrix = multiply(ancestorTransform(el), parseTransform(el.getAttribute('transform')));
  if (el.localName === 'use') {
    const found = elementById(svg, hrefOf(el).replace(/^#/, ''));
    if (!found) return null;
    target = found;
    matrix = multiply(matrix, [1, 0, 0, 1, num(el, 'x'), num(el, 'y')]);
  }
  matrix = multiply(matrix, parseTransform(target.getAttribute('transform')));
  const x = num(target, 'x');
  const y = num(target, 'y');
  const w = num(target, 'width');
  const h = num(target, 'height');
  const corners: [number, number][] = [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ];
  const xs = corners.map(([cx, cy]) => matrix[0] * cx + matrix[2] * cy + matrix[4]);
  const ys = corners.map(([cx, cy]) => matrix[1] * cx + matrix[3] * cy + matrix[5]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const SERIF = LABEL_FONT_CATALOG.find((f) => f.id === 'serif')?.family ?? '';
const SANS = LABEL_FONT_CATALOG.find((f) => f.id === 'sans')?.family ?? '';

// ---------------------------------------------------------------------------------------------
// Fixtures

const NAME = 'Northmere';

interface IslandOptions {
  width?: number;
  height?: number;
  frame?: boolean;
  compass?: boolean;
}

/** An island with a lake on a sea map. Cells are 4 units, so the island spans units 12 to 60 by 12 to 52. */
function island(theme: MapTheme, options: IslandOptions = {}): MapProject {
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
  project.settings.name = NAME;
  setProjectTheme(project, theme);
  setProjectBorderFrame(project, options.frame === true);
  setProjectCompassRose(project, options.compass === true);
  return project;
}

const RIVER: PlacedPath = { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 50 }] };
const ROAD: PlacedPath = { kind: 'road', width: 3, points: [{ x: 5, y: 120 }, { x: 150, y: 100 }] };
const SEA_ROUTE: PlacedPath = { kind: 'sea-route', width: 2, points: [{ x: 20, y: 130 }, { x: 100, y: 125 }, { x: 170, y: 135 }] };
const CASTLE: PlacedSymbol = { kind: 'castle', x: 80, y: 40, scale: 1 };
const STRAIGHT: PlacedLabel = {
  text: NAME,
  x: 96,
  y: 72,
  size: 12,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
};
const CURVED: PlacedLabel = {
  text: 'Arc',
  x: 96,
  y: 100,
  size: 16,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
  curve: 90,
};

function addItems(project: MapProject): MapProject {
  project.paths.push(...[RIVER, ROAD, SEA_ROUTE].map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
  project.symbols.push({ ...CASTLE });
  project.labels.push({ ...STRAIGHT }, { ...CURVED });
  return project;
}

const ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 16"><circle cx="8" cy="8" r="5"/></svg>';
const ICON_DATA = `data:image/svg+xml;base64,${btoa(ICON_SVG)}`;
const ICON_ASSET: MapAsset = { id: 'icon-1', name: 'Tower <1>', data: ICON_DATA };
const ICON_SYMBOL: PlacedSymbol = { kind: 'custom', asset: 'icon-1', x: 150, y: 40, scale: 2 };
const ICON_SIZE = { width: 32, height: 16 };

function withIcon(project: MapProject): MapProject {
  project.assets = [{ ...ICON_ASSET }];
  project.symbols.push({ ...ICON_SYMBOL });
  return project;
}

function pictureOf(src: string): CanvasImageSource {
  const img = new Image();
  img.src = src;
  return img as unknown as CanvasImageSource;
}

const iconSource: IconSource = {
  load: (asset: MapAsset): Promise<SymbolIcon> => Promise.resolve({ image: pictureOf(asset.data), ...ICON_SIZE }),
};

const TEXTURE_DATA = `${PNG_PREFIX}${btoa('land-texture-bytes')}`;
const TEXTURE: MapTexture = { name: 'Land', data: TEXTURE_DATA };
const TEXTURE_SIZE = { width: 16, height: 8 };

function withLandTexture(project: MapProject): MapProject {
  project.textures = { land: { ...TEXTURE } };
  return project;
}

const imageTextures: TextureSource = {
  load: (texture: MapTexture): Promise<TextureDrawable> => Promise.resolve({ image: pictureOf(texture.data), ...TEXTURE_SIZE }),
};

const canvasTextures: TextureSource = {
  load: (): Promise<TextureDrawable> => {
    const grey = document.createElement('canvas');
    grey.width = TEXTURE_SIZE.width;
    grey.height = TEXTURE_SIZE.height;
    return Promise.resolve({ image: grey as unknown as CanvasImageSource, ...TEXTURE_SIZE });
  },
};

// ---------------------------------------------------------------------------------------------

describe('SvgEncoder', () => {
  let encoder: SvgEncoder;
  let harness: CanvasHarness;

  function setup(options: HarnessOptions = {}): void {
    harness = new CanvasHarness(options);
    harness.install();
  }

  async function encodeBlob(project: MapProject, icons?: IconSource, textures?: TextureSource): Promise<Blob> {
    return encoder.encode(project, icons, textures);
  }

  async function render(project: MapProject, icons?: IconSource, textures?: TextureSource): Promise<ParsedSvg> {
    const svg = parseSvg(await readBlob(await encodeBlob(project, icons, textures)));
    expect(svg.doc.getElementsByTagName('parsererror').length, 'the document parses').toBe(0);
    return svg;
  }

  async function failure(project: MapProject, icons?: IconSource, textures?: TextureSource): Promise<string> {
    try {
      await encodeBlob(project, icons, textures);
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    return '';
  }

  beforeEach(() => {
    encoder = TestBed.inject(SvgEncoder);
    setup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the document', () => {
    it('returns an image/svg+xml blob holding a well-formed SVG 1.1 document of the map size', async () => {
      const blob = await encodeBlob(island('coloured'));
      expect(blob.type).toBe('image/svg+xml');
      const text = await readBlob(blob);
      expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      expect(text).not.toContain('<!DOCTYPE');
      expect(text).not.toContain('<!ENTITY');
      const svg = parseSvg(text);
      expect(svg.doc.getElementsByTagName('parsererror').length).toBe(0);
      expect(svg.root.localName).toBe('svg');
      expect(svg.root.namespaceURI).toBe(SVG_NS);
      expect(svg.root.getAttribute('xmlns:xlink')).toBe('http://www.w3.org/1999/xlink');
      expect(svg.root.getAttribute('version')).toBe('1.1');
      expect(svg.root.getAttribute('width')).toBe('192');
      expect(svg.root.getAttribute('height')).toBe('144');
      expect(svg.root.getAttribute('viewBox')).toBe('0 0 192 144');
    });

    it('takes its size from the map, not from a fixed value', async () => {
      const svg = await render(island('coloured', { width: 256, height: 160 }));
      expect(svg.root.getAttribute('width')).toBe('256');
      expect(svg.root.getAttribute('height')).toBe('160');
      expect(svg.root.getAttribute('viewBox')).toBe('0 0 256 160');
    });

    it('starts with a title holding the project name', async () => {
      const svg = await render(island('coloured'));
      expect(svg.root.firstElementChild?.localName).toBe('title');
      expect(textOf(svg.root.firstElementChild as Element)).toBe(NAME);
    });

    it('uses Untitled map for a blank name and writes a hostile or control-character name as plain text', async () => {
      const blank = island('coloured');
      blank.settings.name = '   ';
      expect(textOf((await render(blank)).root.firstElementChild as Element)).toBe('Untitled map');

      const empty = island('coloured');
      empty.settings.name = '';
      expect(textOf((await render(empty)).root.firstElementChild as Element)).toBe('Untitled map');

      const hostile = island('coloured');
      hostile.settings.name = '<b>A</b> & "q" \'r\' \u0001 end';
      const svg = await render(hostile);
      expect(textOf(svg.root.firstElementChild as Element)).toBe('<b>A</b> & "q" \'r\' � end');
      expect(tagged(svg, 'b').length).toBe(0);
    });
  });

  describe('the terrain raster', () => {
    it('is the first drawn element: one image at the map origin and size with a PNG data URL and a nearest-neighbour hint', async () => {
      const svg = await render(island('coloured'));
      const first = drawn(svg)[0];
      expect(first.localName).toBe('image');
      expect(num(first, 'x')).toBe(0);
      expect(num(first, 'y')).toBe(0);
      expect(num(first, 'width')).toBe(192);
      expect(num(first, 'height')).toBe(144);
      const href = hrefOf(first);
      expect(href.startsWith(PNG_PREFIX)).toBe(true);
      // The image is the encoding of a canvas of the map size at 1 px per map unit.
      expect(decodeUrl(href)).toBe('192x144');
      const hint = `${first.getAttribute('image-rendering') ?? ''} ${first.getAttribute('style') ?? ''}`;
      expect(/pixelated|optimizeSpeed/.test(hint)).toBe(true);
      // A Coloured map without icons has no other image.
      expect(drawn(svg).filter((el: Element) => el.localName === 'image').length).toBe(1);
    });

    it('renders the raster canvas through the shared raster renderer and releases the canvas afterwards', async () => {
      await render(island('coloured'));
      const raster = harness.bySize(192, 144);
      expect(raster?.log.some((op: LoggedOp) => op[0] === 'createImageData' && op[1] === 192 && op[2] === 144)).toBe(true);
      expect(raster?.image).not.toBeNull();
      expect(harness.encoded.length).toBeGreaterThan(0);
      for (const canvas of harness.encoded) {
        expect(canvas.width).toBe(0);
        expect(canvas.height).toBe(0);
      }
    });

    it('paints a hidden Land flat grey in the raster and in the vector fills, and a shown Land in its own colour', async () => {
      const shown = await render(island('coloured'));
      const hidden = island('coloured');
      setProjectLayerHidden(hidden, 'land', true);
      const flat = await render(hidden);
      // Land cell (5, 5) covers map units 20 to 23; its pixel centre is (22, 22).
      const pixel = (): number[] => {
        const rec = harness.recs.filter((r: CanvasRec) => r.width === 192 && r.height === 144 && r.image).pop();
        if (!rec || !rec.image) return [];
        const at = (22 * 192 + 22) * 4;
        return Array.from(rec.image.data.slice(at, at + 4));
      };
      expect(pixel()).toEqual([196, 196, 196, 255]);
      expect(flat.text.toLowerCase()).toContain('#c4c4c4');
      expect(shown.text.toLowerCase()).not.toContain('#c4c4c4');
    });
  });

  describe('vector content', () => {
    it('draws the coastline, the three paths, the symbol, the compass and the frame as vectors in Parchment, and embeds only the raster and the grain tile', async () => {
      const project = addItems(island('parchment', { frame: true, compass: true }));
      const svg = await render(project);
      const palette = mapThemePalette('parchment');
      const paths = drawn(svg).filter((el: Element) => el.localName === 'path');
      const strokes = (colour: string): Element[] => paths.filter((el: Element) => norm(el.getAttribute('stroke')) === colour);

      // The coastline: even-odd fills and the ink outline.
      expect(paths.some((el: Element) => el.getAttribute('fill-rule') === 'evenodd')).toBe(true);
      expect(strokes(palette.ink).some((el: Element) => Math.abs(num(el, 'stroke-width') - 1.5) < 0.01)).toBe(true);
      // The three paths: a river, a road of width 3 and a dashed sea route.
      expect(paths.some((el: Element) => norm(el.getAttribute('fill')) === palette.river || norm(el.getAttribute('stroke')) === palette.river)).toBe(true);
      expect(strokes(palette.road).some((el: Element) => Math.abs(num(el, 'stroke-width') - 3) < 0.01)).toBe(true);
      const dashed = strokes(palette.seaRoute).filter(isDashed);
      expect(dashed.length).toBeGreaterThan(0);
      const dash = (dashed[0].getAttribute('stroke-dasharray') ?? '')
        .split(/[\s,]+/)
        .filter((s: string) => s !== '')
        .map(Number);
      expect(dash).toEqual(seaRouteDash(SEA_ROUTE.width));
      // The compass: its north letter is text.
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && textOf(el) === 'N')).toBe(true);
      // No vector part is an image: the raster first, the grain tile only inside a pattern.
      const images = drawn(svg).filter((el: Element) => el.localName === 'image');
      expect(images.length).toBe(1);
      expect(drawn(svg)[0]).toBe(images[0]);
      expect(patternsOf(svg).some((p: PatternShape) => p.image === '256x256')).toBe(true);
    });

    it('draws a symbol of the built-in art as vector elements', async () => {
      const bare = await render(island('coloured'));
      const withSymbol = island('coloured');
      withSymbol.symbols.push({ ...CASTLE });
      const svg = await render(withSymbol);
      const extra = drawn(svg).length - drawn(bare).length;
      expect(extra).toBeGreaterThan(0);
      // Every element the symbol adds is a path, none is an image.
      expect(drawn(svg).filter((el: Element) => el.localName === 'image').length).toBe(1);
    });

    it('makes one element per painting call of the shared drawing, with no coordinate rounded past three decimals', async () => {
      const project = addItems(island('coloured', { frame: true, compass: true }));
      const svg = await render(project);

      const log: LoggedOp[] = [];
      let alpha = 1;
      const alphas: number[] = [];
      const context = new Proxy({} as Record<string, unknown>, {
        get: (_t, key): unknown => {
          if (key === 'globalAlpha') return alpha;
          if (key === 'createLinearGradient') return () => ({ addColorStop() {} });
          return (...args: unknown[]): void => {
            log.push([String(key), ...args]);
            if (key === 'save') alphas.push(alpha);
            if (key === 'restore') alpha = alphas.pop() ?? alpha;
          };
        },
        set: (_t, key, value): boolean => {
          if (key === 'globalAlpha') alpha = Number(value);
          return true;
        },
      }) as unknown as CanvasRenderingContext2D;
      const copy = snapshotProject(project);
      const { geometry, look } = buildMapLayers(copy, 'coloured');
      drawMapLayers(context, { project: copy, theme: 'coloured', visibility: null, lookup: null, loaded: null, geometry, look });
      const calls = (...names: string[]): number => log.filter((op: LoggedOp) => names.includes(op[0])).length;

      const elements = drawn(svg);
      expect(calls('fillText', 'strokeText')).toBeGreaterThan(0);
      expect(elements.filter((el: Element) => el.localName === 'text').length).toBe(calls('fillText', 'strokeText'));
      // A fill or stroke becomes a path or a rect element; the shared drawing makes no other painting call.
      expect(elements.filter((el: Element) => el.localName === 'path' || el.localName === 'rect').length).toBe(
        calls('fill', 'stroke', 'fillRect', 'strokeRect'),
      );

      const withoutData = svg.text.replace(/data:[^"']*/g, '');
      expect(/\d\.\d{4,}/.test(withoutData)).toBe(false);
      expect(withoutData).not.toMatch(/NaN|Infinity/);
    });

    it('keeps a clip inside the map: the coastline is clipped, and the paths, labels and compass letter are not', async () => {
      const project = addItems(island('coloured', { compass: true }));
      const svg = await render(project);
      const clipped = (el: Element): boolean => {
        for (let p: Element | null = el; p; p = p.parentElement) {
          if (p.getAttribute('clip-path') !== null) return true;
        }
        return false;
      };
      expect(drawn(svg).some(clipped)).toBe(true);
      const dashed = drawn(svg).filter((el: Element) => el.localName === 'path' && isDashed(el));
      const labelTexts = drawn(svg).filter((el: Element) => el.localName === 'text' && textOf(el) === NAME);
      const north = drawn(svg).filter((el: Element) => el.localName === 'text' && textOf(el) === 'N');
      expect(dashed.length).toBeGreaterThan(0);
      expect(labelTexts.length).toBeGreaterThan(0);
      expect(north.length).toBeGreaterThan(0);
      for (const el of [...dashed, ...labelTexts, ...north]) expect(clipped(el)).toBe(false);
    });
  });

  describe('the frame and the compass', () => {
    it('draws the margin paper, then the two frame lines last, as rectangles in the theme ink', async () => {
      const project = island('parchment', { frame: true });
      addItems(project);
      const svg = await render(project);
      const palette = mapThemePalette('parchment');
      const layout = frameLayout(project);
      expect(layout).not.toBeNull();
      if (!layout) return;
      const elements = drawn(svg);
      const lines = elements.slice(-2);
      expect(lines.map((el: Element) => el.localName)).toEqual(['rect', 'rect']);
      expect(lines.map((el: Element) => norm(el.getAttribute('stroke')))).toEqual([palette.ink, palette.ink]);
      expect(num(lines[0], 'stroke-width')).toBeCloseTo(layout.outerWidth, 2);
      expect(num(lines[1], 'stroke-width')).toBeCloseTo(layout.innerWidth, 2);
      expect(num(lines[0], 'x')).toBeCloseTo(layout.outerInset, 2);
      expect(num(lines[0], 'width')).toBeCloseTo(layout.width - 2 * layout.outerInset, 2);
      expect(num(lines[1], 'x')).toBeCloseTo(layout.innerInset, 2);
      expect(num(lines[1], 'height')).toBeCloseTo(layout.height - 2 * layout.innerInset, 2);
    });

    it('adds the margin paper in the Land colour only when the frame is on', async () => {
      const land = mapThemePalette('parchment').terrainColors[TerrainCode.Land].toLowerCase();
      const countPaper = (svg: ParsedSvg): number =>
        drawn(svg).filter((el: Element) => el.localName === 'path' && el.getAttribute('fill-rule') === 'evenodd' && norm(el.getAttribute('fill')) === land)
          .length;
      const off = await render(island('parchment'));
      const on = await render(island('parchment', { frame: true }));
      expect(countPaper(on)).toBeGreaterThan(countPaper(off));
    });

    it('draws the compass letter N in bold serif, centred on the compass', async () => {
      const project = island('parchment', { compass: true });
      const svg = await render(project);
      const letter = drawn(svg).filter((el: Element) => el.localName === 'text' && textOf(el) === 'N');
      expect(letter.length).toBe(1);
      expect(letter[0].getAttribute('font-weight')).toBe('bold');
      expect(letter[0].getAttribute('font-family')).toBe(SERIF);
      expect(letter[0].getAttribute('text-anchor')).toBe('middle');
      const layout = compassLayout(project, false);
      expect(layout).not.toBeNull();
      if (layout && letter[0].getAttribute('transform') === null) expect(num(letter[0], 'x')).toBeCloseTo(layout.centerX, 1);
    });

    it('exports the chosen compass style at its saved position', async () => {
      const project = island('coloured', { width: 256, height: 192, frame: true, compass: true });
      project.settings.compassStyle = 'nautical';
      project.settings.compassPosition = { x: 80, y: 70 };
      const svg = await render(project);
      const letters = drawn(svg).filter((el: Element) => el.localName === 'text');
      expect(letters.map(textOf)).toEqual(['N', 'E', 'S', 'W']);
      expect(num(letters[0], 'x')).toBeCloseTo(80, 2);
      expect(num(letters[2], 'x')).toBeCloseTo(80, 2);
      expect(num(letters[1], 'x')).toBeGreaterThan(80);
      expect(num(letters[3], 'x')).toBeLessThan(80);
    });

    it('writes neither the frame nor the compass on a map under 128 units on its smaller side', async () => {
      const small = island('coloured', { width: 100, height: 100, frame: true, compass: true });
      small.labels.push({ ...STRAIGHT, x: 50, y: 50 });
      const smallSvg = await render(small);
      const plain = island('coloured', { width: 100, height: 100 });
      plain.labels.push({ ...STRAIGHT, x: 50, y: 50 });
      const plainSvg = await render(plain);
      // Anchor: the label and the coastline are drawn.
      expect(drawn(smallSvg).some((el: Element) => el.localName === 'text' && textOf(el) === NAME)).toBe(true);
      expect(drawn(smallSvg).filter((el: Element) => el.localName === 'path').length).toBeGreaterThan(0);
      expect(drawn(smallSvg).some((el: Element) => el.localName === 'text' && textOf(el) === 'N')).toBe(false);
      expect(drawn(smallSvg).length).toBe(drawn(plainSvg).length);
    });
  });

  describe('labels as text', () => {
    function textsOf(svg: ParsedSvg, content: string): Element[] {
      return drawn(svg).filter((el: Element) => el.localName === 'text' && textOf(el) === content);
    }

    it('writes a straight label with a halo as a stroked text and then a filled text, with the canvas font settings', async () => {
      const project = island('coloured');
      project.labels.push({ ...STRAIGHT });
      const svg = await render(project);
      const texts = textsOf(svg, NAME);
      expect(texts.length).toBe(2);
      const [halo, fill] = texts;
      const entry = labelColorEntry('ink');
      expect(entry).toBeDefined();
      expect(halo.getAttribute('fill')).toBe('none');
      expect(norm(halo.getAttribute('stroke'))).toBe(norm(entry?.halo));
      expect(num(halo, 'stroke-width')).toBeCloseTo(Math.max(1, STRAIGHT.size * 0.16), 2);
      expect(halo.getAttribute('stroke-linejoin')).toBe('round');
      expect(norm(fill.getAttribute('fill'))).toBe(norm(entry?.fill));
      for (const el of texts) {
        expect(el.getAttribute('font-family')).toBe(SERIF);
        expect(num(el, 'font-size')).toBe(12);
        expect(el.getAttribute('font-weight')).not.toBe('bold');
        expect(el.getAttribute('font-style')).not.toBe('italic');
        expect(num(el, 'letter-spacing', 0)).toBe(0);
        expect(el.getAttribute('text-anchor')).toBe('middle');
        expect(el.getAttribute('dominant-baseline')).toBe('central');
        if (el.getAttribute('transform') === null) {
          expect(num(el, 'x')).toBeCloseTo(STRAIGHT.x, 2);
          expect(num(el, 'y')).toBeCloseTo(STRAIGHT.y, 2);
        }
      }
    });

    it('writes bold, italic, the sans family, the colour and the letter spacing of a label without a halo', async () => {
      const project = island('coloured');
      project.labels.push({
        text: 'Bold One',
        x: 100,
        y: 60,
        size: 20,
        font: 'sans',
        bold: true,
        italic: true,
        color: 'red',
        halo: false,
        letterSpacing: 2,
      });
      const svg = await render(project);
      const texts = textsOf(svg, 'Bold One');
      expect(texts.length).toBe(1);
      const el = texts[0];
      expect(el.getAttribute('font-weight')).toBe('bold');
      expect(el.getAttribute('font-style')).toBe('italic');
      expect(el.getAttribute('font-family')).toBe(SANS);
      expect(num(el, 'font-size')).toBe(20);
      expect(parseFloat(el.getAttribute('letter-spacing') ?? '')).toBe(2);
      expect(norm(el.getAttribute('fill'))).toBe(norm(labelColorEntry('red')?.fill));
    });

    it('writes a curved label as one rotated text per character, all halo strokes before the fills', async () => {
      const project = island('coloured');
      project.labels.push({ ...CURVED });
      const svg = await render(project);
      const glyphs = drawn(svg).filter((el: Element) => el.localName === 'text' && Array.from('Arc').includes(textOf(el)));
      expect(glyphs.length).toBe(6);
      expect(glyphs.slice(0, 3).map(textOf)).toEqual(['A', 'r', 'c']);
      expect(glyphs.slice(3).map(textOf)).toEqual(['A', 'r', 'c']);
      for (const el of glyphs.slice(0, 3)) {
        expect(el.getAttribute('fill')).toBe('none');
        expect(el.getAttribute('stroke')).not.toBeNull();
      }
      for (const el of glyphs.slice(3)) expect(norm(el.getAttribute('fill'))).toBe(norm(labelColorEntry('ink')?.fill));
      // Each glyph has its own place and turn.
      const places = glyphs.slice(3).map((el: Element) => `${el.getAttribute('transform')}|${el.getAttribute('x')}|${el.getAttribute('y')}`);
      expect(new Set(places).size).toBe(3);
    });

    it('places curved glyphs by the measured widths of the measuring canvas, and falls back to its own estimate without one', async () => {
      const place = async (width: number | null): Promise<string[]> => {
        vi.restoreAllMocks();
        setup({ measureWidth: width });
        const project = island('coloured');
        project.labels.push({ ...CURVED });
        const svg = await render(project);
        const glyphs = drawn(svg).filter((el: Element) => el.localName === 'text' && Array.from('Arc').includes(textOf(el)));
        expect(glyphs.length).toBe(6);
        return glyphs.map((el: Element) => `${el.getAttribute('transform')}|${el.getAttribute('x')}|${el.getAttribute('y')}`);
      };
      const narrow = await place(4);
      const wide = await place(24);
      expect(narrow).not.toEqual(wide);
      const estimated = await place(null);
      expect(new Set(estimated.slice(3)).size).toBe(3);
    });
  });

  describe('the paper grain', () => {
    it('embeds one 256 x 256 grain tile once, as a pattern that fills map-sized rectangles, instead of speckle rectangles', async () => {
      const svg = await render(island('parchment'));
      const tiles = patternsOf(svg).filter((p: PatternShape) => p.image === '256x256');
      expect(tiles.length).toBe(1);
      const tile = tiles[0];
      expect(tile.el.getAttribute('patternUnits')).toBe('userSpaceOnUse');
      expect(num(tile.el, 'width')).toBe(256);
      expect(num(tile.el, 'height')).toBe(256);
      expect(num(tile.el, 'x')).toBe(0);
      expect(num(tile.el, 'y')).toBe(0);
      const fills = drawn(svg).filter((el: Element) => el.localName === 'rect' && patternIdOf(el) === tile.id);
      expect(fills.length).toBeGreaterThan(0);
      for (const el of fills) {
        expect(num(el, 'x')).toBe(0);
        expect(num(el, 'y')).toBe(0);
        expect(num(el, 'width')).toBe(192);
        expect(num(el, 'height')).toBe(144);
      }
      // No per-speckle rectangle.
      expect(drawn(svg).filter((el: Element) => el.localName === 'rect' && num(el, 'width') === 1 && num(el, 'height') === 1).length).toBe(0);
    });

    it('renders the tile with the shared grain drawing at one pixel per unit', async () => {
      const project = island('parchment');
      await render(project);
      const tile = harness.bySize(256, 256);
      expect(tile).toBeDefined();
      const look = buildPaperLook(project, 'parchment');
      expect(look).not.toBeNull();
      const expected: unknown[][] = [];
      const recorder = new Proxy({} as Record<string, unknown>, {
        get: (_t, key): unknown => (...args: unknown[]): void => {
          if (String(key) === 'fillRect') expected.push(args);
        },
        set: (): boolean => true,
      });
      drawPaperGrain(recorder as unknown as Parameters<typeof drawPaperGrain>[0], look?.grain, 256, 256);
      const actual = (tile?.log ?? []).filter((op: LoggedOp) => op[0] === 'fillRect').map((op: LoggedOp) => op.slice(1));
      expect(expected.length).toBeGreaterThan(100);
      expect(actual).toEqual(expected);
    });

    it('fills the margin paper with the same pattern when the frame is on', async () => {
      const off = await render(island('parchment'));
      const on = await render(island('parchment', { frame: true }));
      const countFills = (svg: ParsedSvg): number => {
        const tile = patternsOf(svg).find((p: PatternShape) => p.image === '256x256');
        return drawn(svg).filter((el: Element) => el.localName === 'rect' && !!tile && patternIdOf(el) === tile.id).length;
      };
      expect(countFills(off)).toBeGreaterThan(0);
      expect(countFills(on)).toBeGreaterThan(countFills(off));
    });

    it('writes no grain pattern for a Coloured map', async () => {
      const svg = await render(addItems(island('coloured', { frame: true })));
      expect(patternsOf(svg).length).toBe(0);
      expect(drawn(svg).filter((el: Element) => el.localName === 'rect' && patternIdOf(el) !== null).length).toBe(0);
    });
  });

  describe('imported textures', () => {
    it('fills the land with a pattern of the stored data URL at the texture opacity, and the frame margin too', async () => {
      const off = await render(withLandTexture(island('parchment')), undefined, imageTextures);
      const on = await render(withLandTexture(island('parchment', { frame: true })), undefined, imageTextures);
      for (const svg of [off, on]) {
        const found = patternsOf(svg).filter((p: PatternShape) => p.href === TEXTURE_DATA);
        expect(found.length).toBe(1);
        expect(found[0].el.getAttribute('patternUnits')).toBe('userSpaceOnUse');
        expect(num(found[0].el, 'width')).toBe(TEXTURE_SIZE.width);
        expect(num(found[0].el, 'height')).toBe(TEXTURE_SIZE.height);
      }
      const fills = (svg: ParsedSvg): Element[] => {
        const id = patternsOf(svg).find((p: PatternShape) => p.href === TEXTURE_DATA)?.id;
        return drawn(svg).filter((el: Element) => el.localName === 'rect' && !!id && patternIdOf(el) === id);
      };
      expect(fills(off).length).toBeGreaterThan(0);
      for (const el of fills(off)) expect(num(el, 'opacity', 1)).toBeCloseTo(0.4, 5);
      expect(fills(on).length).toBeGreaterThan(fills(off).length);
    });

    it('re-encodes the grey copy of a texture in Monochrome instead of using the stored data URL', async () => {
      const svg = await render(withLandTexture(island('monochrome')), undefined, canvasTextures);
      const sizes = patternsOf(svg).map((p: PatternShape) => p.image);
      expect(sizes).toContain('16x8');
      expect(patternsOf(svg).some((p: PatternShape) => p.href === TEXTURE_DATA)).toBe(false);
      const grey = patternsOf(svg).find((p: PatternShape) => p.image === '16x8');
      expect(grey).toBeDefined();
      expect(drawn(svg).some((el: Element) => el.localName === 'rect' && patternIdOf(el) === grey?.id)).toBe(true);
    });
  });

  describe('imported icons', () => {
    it('embeds the stored data URL as an image in the symbol box and never inlines the icon markup', async () => {
      const project = withIcon(island('coloured'));
      project.labels.push({ ...STRAIGHT });
      const svg = await render(project, iconSource);
      // Anchor: the label and the icon are there.
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && textOf(el) === NAME)).toBe(true);
      const placed = drawn(svg).filter((el: Element) => el.localName === 'image' || el.localName === 'use').filter((el: Element) => el !== drawn(svg)[0]);
      expect(placed.length).toBe(1);
      const target = placed[0].localName === 'use' ? elementById(svg, hrefOf(placed[0]).replace(/^#/, '')) : placed[0];
      expect(target?.localName).toBe('image');
      expect(target ? hrefOf(target) : '').toBe(ICON_DATA);
      // The icon lands in its box: the fitted square at the symbol position.
      const box = customSymbolBox(ICON_SYMBOL, ICON_SIZE);
      const at = placedBox(svg, placed[0]);
      expect(at).not.toBeNull();
      if (at) {
        expect(at.left).toBeCloseTo(box.x, 1);
        expect(at.top).toBeCloseTo(box.y, 1);
        expect(at.right).toBeCloseTo(box.x + box.width, 1);
        expect(at.bottom).toBeCloseTo(box.y + box.height, 1);
      }
      // Nothing of the decoded SVG icon is in the document.
      expect(tagged(svg, 'circle').length).toBe(0);
      expect(svg.text).not.toContain('<circle');
      expect(svg.text).not.toContain('circle');
    });

    it('draws no icon and needs no icon source while the Symbols layer is hidden', async () => {
      const project = withIcon(island('coloured'));
      project.labels.push({ ...STRAIGHT });
      setProjectLayerHidden(project, 'symbols', true);
      const svg = await render(project);
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && textOf(el) === NAME)).toBe(true);
      expect(svg.text).not.toContain(ICON_DATA);
    });
  });

  describe('layers and their order', () => {
    const isLabelText = (el: Element): boolean => el.localName === 'text' && textOf(el) === NAME;
    const isSeaRoute = (el: Element): boolean => el.localName === 'path' && isDashed(el);

    it('draws labels over paths by default, and paths over labels when the order says so', async () => {
      const normal = await render(addItems(island('coloured')));
      const normalDrawn = drawn(normal);
      const lastRoute = normalDrawn.map(isSeaRoute).lastIndexOf(true);
      const firstLabel = normalDrawn.findIndex(isLabelText);
      expect(lastRoute).toBeGreaterThan(-1);
      expect(firstLabel).toBeGreaterThan(-1);
      expect(lastRoute).toBeLessThan(firstLabel);

      const flipped = addItems(island('coloured'));
      setProjectLayerOrder(flipped, ['paths', 'symbols', 'labels']);
      const flippedDrawn = drawn(await render(flipped));
      const lastLabel = flippedDrawn.map(isLabelText).lastIndexOf(true);
      const firstRoute = flippedDrawn.findIndex(isSeaRoute);
      expect(lastLabel).toBeGreaterThan(-1);
      expect(firstRoute).toBeGreaterThan(-1);
      expect(lastLabel).toBeLessThan(firstRoute);
    });

    it('leaves out the elements of a hidden Paths layer but keeps the labels', async () => {
      const project = addItems(island('coloured'));
      setProjectLayerHidden(project, 'paths', true);
      const svg = await render(project);
      expect(drawn(svg).some(isLabelText)).toBe(true);
      expect(drawn(svg).some(isSeaRoute)).toBe(false);
    });

    it('leaves out the labels of a hidden Labels layer but keeps the paths', async () => {
      const project = addItems(island('coloured', { compass: true }));
      setProjectLayerHidden(project, 'labels', true);
      const svg = await render(project);
      expect(drawn(svg).some(isSeaRoute)).toBe(true);
      expect(drawn(svg).some(isLabelText)).toBe(false);
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && ['A', 'r', 'c'].includes(textOf(el)))).toBe(false);
      // The compass is not a layer: its letter stays.
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && textOf(el) === 'N')).toBe(true);
    });

    it('leaves out the symbol art of a hidden Symbols layer', async () => {
      const shown = island('coloured');
      shown.symbols.push({ ...CASTLE });
      const hidden = island('coloured');
      hidden.symbols.push({ ...CASTLE });
      setProjectLayerHidden(hidden, 'symbols', true);
      const withArt = drawn(await render(shown)).length;
      const without = drawn(await render(hidden)).length;
      expect(withArt).toBeGreaterThan(without);
    });
  });

  describe('the picture at the call', () => {
    it('is not changed by edits made while an icon is still loading', async () => {
      const project = withIcon(addItems(island('parchment')));
      project.settings.name = 'Original';
      let release: (icon: SymbolIcon) => void = () => undefined;
      let loading = false;
      const slow: IconSource = {
        load: (): Promise<SymbolIcon> =>
          new Promise<SymbolIcon>((resolve) => {
            loading = true;
            release = resolve;
          }),
      };
      const pending = encoder.encode(project, slow);
      for (let i = 0; i < 200 && !loading; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(loading).toBe(true);
      // Edits after the press: a new label, a new theme, a new name and a changed terrain.
      project.labels.push({ ...STRAIGHT, text: 'Late label' });
      setProjectTheme(project, 'monochrome');
      project.settings.name = 'Renamed';
      project.terrain[5 * project.columns + 5] = TerrainCode.Sea;
      release({ image: pictureOf(ICON_DATA), ...ICON_SIZE });
      const svg = parseSvg(await readBlob(await pending));
      expect(svg.doc.getElementsByTagName('parsererror').length).toBe(0);
      // Anchor: the original label is drawn, in the Parchment colours.
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && textOf(el) === NAME)).toBe(true);
      expect(svg.text.toLowerCase()).toContain(mapThemePalette('parchment').river);
      expect(svg.text).not.toContain('Late label');
      expect(textOf(svg.root.firstElementChild as Element)).toBe('Original');
      expect(svg.text.toLowerCase()).not.toContain(mapThemePalette('monochrome').river);
    });
  });

  describe('failures', () => {
    it('rejects when the browser gives no 2D context', async () => {
      vi.restoreAllMocks();
      setup({ noContext: true });
      expect(await failure(island('coloured'))).toBe('this browser cannot draw the image');
    });

    it('rejects when the raster image cannot be allocated', async () => {
      vi.restoreAllMocks();
      setup({ createImageDataThrows: true });
      expect(await failure(island('coloured'))).toBe('the map is too large to draw');
    });

    it('rejects with the terrain image message when the raster does not encode, and releases the canvas', async () => {
      vi.restoreAllMocks();
      setup({
        dataUrl: (): string => {
          throw new Error('encoder broke');
        },
      });
      expect(await failure(island('coloured'))).toBe('the terrain image could not be encoded');
      for (const canvas of harness.encoded) expect(canvas.width).toBe(0);

      vi.restoreAllMocks();
      setup({ dataUrl: (): string => 'data:,' });
      expect(await failure(island('coloured'))).toBe('the terrain image could not be encoded');
    });

    it('rejects with the paper texture message when the grain tile does not encode', async () => {
      vi.restoreAllMocks();
      setup({
        dataUrl: (canvas: HTMLCanvasElement): string => {
          if (canvas.width === 256) throw new Error('encoder broke');
          return PNG_PREFIX + btoa(`${canvas.width}x${canvas.height}`);
        },
      });
      expect(await failure(island('parchment'))).toBe('the paper texture could not be drawn');
      // Anchor: the same map without the paper look encodes.
      expect(await failure(island('coloured'))).toBe('');
    });

    it('rejects with the existing icon and texture messages when they cannot be loaded', async () => {
      const brokenIcons: IconSource = { load: (): Promise<SymbolIcon> => Promise.reject(new Error('decode failed')) };
      expect(await failure(withIcon(island('coloured')), brokenIcons)).toBe('the icon "Tower <1>" could not be drawn');
      const brokenTextures: TextureSource = { load: (): Promise<TextureDrawable> => Promise.reject(new Error('decode failed')) };
      expect(await failure(withLandTexture(island('parchment')), undefined, brokenTextures)).toBe('the land texture could not be drawn');
    });

    it('rejects with the label, path and symbol messages for items the drawing refuses', async () => {
      const label = island('coloured');
      label.labels.push({ ...STRAIGHT, font: 'comic' as unknown as PlacedLabel['font'] });
      expect(await failure(label)).toBe('the labels could not be drawn');

      const path = island('coloured');
      path.paths.push({ ...RIVER, kind: 'canal' as unknown as PlacedPath['kind'] });
      expect(await failure(path)).toBe('the paths could not be drawn');

      const symbol = island('coloured');
      symbol.symbols.push({ ...CASTLE, kind: 'dragon' as unknown as PlacedSymbol['kind'] });
      expect(await failure(symbol)).toBe('the symbols could not be drawn');
    });
  });

  describe('safety and escaping', () => {
    const HOSTILE = '<script>alert(1)</script> & "x" onload=\'y\'';
    const FORBIDDEN_ELEMENTS = ['script', 'foreignObject', 'iframe', 'embed', 'object', 'style', 'a', 'animate', 'set', 'animateTransform', 'animateMotion'];

    /** One of every kind of content: Parchment, frame, compass, three paths, a symbol, both labels, an icon and a texture. */
    function everything(): MapProject {
      const project = withLandTexture(withIcon(addItems(island('parchment', { frame: true, compass: true }))));
      project.labels.push({ ...STRAIGHT, text: HOSTILE, x: 100, y: 20 });
      project.settings.name = HOSTILE;
      return project;
    }

    function problemsOf(svg: ParsedSvg): string[] {
      const problems: string[] = [];
      const ids = new Set(all(svg).map((el: Element) => el.getAttribute('id')).filter((v): v is string => v !== null));
      for (const el of all(svg)) {
        if (FORBIDDEN_ELEMENTS.includes(el.localName)) problems.push(`element ${el.localName}`);
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          const value = attr.value;
          const isHref = name === 'href' || name.endsWith(':href');
          if (name.startsWith('on')) problems.push(`attribute ${attr.name}`);
          if (isHref) {
            const dataUrl = value.startsWith('data:image/png;base64,') || value.startsWith('data:image/svg+xml;base64,');
            const internal = value.startsWith('#') && ids.has(value.slice(1));
            if (!dataUrl && !internal) problems.push(`href ${value.slice(0, 40)}`);
          } else if (!name.startsWith('xmlns') && /javascript:|https?:|@import/i.test(value)) {
            problems.push(`value of ${attr.name}: ${value.slice(0, 40)}`);
          }
          for (const ref of value.match(/url\([^)]*\)/g) ?? []) {
            const target = urlTarget(ref);
            if (!target || !ids.has(target)) problems.push(`url ${ref}`);
          }
        }
      }
      return problems;
    }

    it('writes hostile label text and a hostile project name as plain text, without creating any element or attribute', async () => {
      const svg = await render(everything(), iconSource, imageTextures);
      const texts = drawn(svg).filter((el: Element) => el.localName === 'text' && textOf(el) === HOSTILE);
      expect(texts.length).toBe(2);
      expect(textOf(svg.root.firstElementChild as Element)).toBe(HOSTILE);
      expect(tagged(svg, 'script').length).toBe(0);
      expect(all(svg).some((el: Element) => el.hasAttribute('onload'))).toBe(false);
      expect(problemsOf(svg)).toEqual([]);
    });

    it('replaces characters that XML 1.0 forbids in label text, so the document still parses', async () => {
      const project = island('coloured');
      project.labels.push({ ...STRAIGHT, text: 'a\u0001b\uD800c\u0000d' });
      const svg = await render(project);
      expect(drawn(svg).filter((el: Element) => el.localName === 'text' && textOf(el) === 'a�b�c�d').length).toBe(2);
    });

    it('contains no script, active element, event handler or external reference, and only data URLs and internal references', async () => {
      const svg = await render(everything(), iconSource, imageTextures);
      // Anchors: everything that could carry something unsafe is in the document.
      expect(drawn(svg).some((el: Element) => el.localName === 'text' && textOf(el) === NAME)).toBe(true);
      expect(drawn(svg).some((el: Element) => el.localName === 'path' && isDashed(el))).toBe(true);
      expect(patternsOf(svg).some((p: PatternShape) => p.href === TEXTURE_DATA)).toBe(true);
      expect(all(svg).some((el: Element) => el.localName === 'image' && hrefOf(el) === ICON_DATA)).toBe(true);
      expect(all(svg).some((el: Element) => el.getAttribute('clip-path') !== null)).toBe(true);
      // Every image reference is a data URL of an image or an internal id.
      const hrefs = all(svg)
        .map(hrefOf)
        .filter((h: string) => h !== '');
      expect(hrefs.length).toBeGreaterThan(2);
      expect(problemsOf(svg)).toEqual([]);
      expect(svg.text).not.toContain('<!DOCTYPE');
      expect(svg.text).not.toContain('@font-face');
    });

    it('takes every id from its own counter and never from user text', async () => {
      const project = everything();
      project.settings.name = 'id="steal" onclick="x"';
      const svg = await render(project, iconSource, imageTextures);
      const ids = all(svg)
        .map((el: Element) => el.getAttribute('id'))
        .filter((v): v is string => v !== null);
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^[A-Za-z][A-Za-z0-9_-]*$/);
      expect(ids.some((id: string) => id.includes('steal'))).toBe(false);
      expect(all(svg).some((el: Element) => el.hasAttribute('onclick'))).toBe(false);
    });
  });

  describe('the size cap', () => {
    it('rejects a document over 16 MiB with the size message, and still writes a small one', async () => {
      const small = addItems(island('coloured'));
      expect(await failure(small)).toBe('');

      // Dense river geometry must still exercise the real 16 MiB document limit.
      const heavy = island('coloured');
      for (let r = 0; r < 300; r++) {
        const points: { x: number; y: number }[] = [];
        for (let k = 0; k < 120; k++) points.push({ x: 5 + ((k * 7 + r) % 180), y: 5 + ((k * 13 + r * 3) % 130) });
        heavy.paths.push({ kind: 'river', width: 4, points });
      }
      expect(await failure(heavy)).toBe('the SVG would be larger than 16 MiB');
    }, 60000);
  });
});
