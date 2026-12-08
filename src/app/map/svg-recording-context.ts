/**
 * An SVG-recording 2D context (P1 EXPORT X3): it implements the members of CanvasRenderingContext2D that
 * the shared pure drawing uses (see MapLayersContext in png-export.ts) and writes every painting call as
 * one SVG element into an SvgDocumentWriter, so the canvas, the PNG and the SVG come from the same
 * drawing code and cannot drift. Pure TypeScript: no DOM. Imported only by the lazy SVG encoder.
 *
 * Canvas semantics kept:
 * - save/restore keep the paint state, the transform and the clip list; the current path is not state.
 * - Path points are stored in root (map) space, transformed at call time. At paint time they are written
 *   in the user space of the current transform with transform="matrix(…)", so stroke widths, dashes and
 *   patterns scale exactly as on a canvas. Arcs become cubic Béziers of at most 90 degrees.
 * - A clip is a <clipPath> in root space; drawn elements sit inside nested untransformed
 *   <g clip-path> groups, so a clip set inside a save ends at the matching restore and nested clips
 *   intersect.
 * - globalAlpha becomes opacity (only below 1); miter joins get the canvas miter limit 10.
 * - Images and patterns are embedded only through data URLs the caller resolves; an image it cannot
 *   resolve makes drawImage throw and createPattern return null. Markup is never inlined.
 */
import { SvgDocumentWriter, formatSvgNumber, svgElement, type SvgAttribute } from './svg-writer';
import type { SymbolShadeTransform } from './symbol-render';

/** What an image becomes in the SVG: a data URL and its size in pixels. */
export interface SvgImageSource {
  readonly href: string;
  readonly width: number;
  readonly height: number;
}

/** Maps a drawn image to its data URL; null when it cannot be embedded. */
export type SvgImageResolver = (image: unknown) => SvgImageSource | null;

/** Measures text in the given canvas font and letter spacing; null when no measurement is available. */
export type SvgTextMeasure = (text: string, font: string, letterSpacing: string) => number | null;

/** Measures the Canvas middle-to-alphabetic baseline offset in the given font. */
export type SvgTextBaselineMeasure = (text: string, font: string) => number | null;

/** The pattern value createPattern returns; assigning it to fillStyle or strokeStyle fills with url(#id). */
export class SvgPatternToken {
  constructor(readonly id: string) {}
  /** CanvasPattern's only member; the shared drawing never calls it. */
  setTransform(): void {
    // Not used by the shared drawing.
  }
}

type Matrix = [number, number, number, number, number, number];
type Paint = string | SvgPatternToken | SvgLinearGradientToken;

class SvgLinearGradientToken implements CanvasGradient {
  readonly stops: { offset: number; color: string; opacity?: number }[] = [];

  constructor(readonly axis: readonly number[], readonly matrix: Matrix) {}

  addColorStop(offset: number, color: string): void {
    if (!Number.isFinite(offset) || offset < 0 || offset > 1) throw new RangeError('invalid gradient offset');
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      this.stops.push({ offset, color });
      return;
    }
    const match = /^rgba\(([^)]+)\)$/.exec(color);
    const parts = match?.[1].split(',').map((part) => part.trim());
    const components = parts?.map(Number);
    if (!parts || parts.length !== 4 ||
      parts.some((part) => !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(part)) ||
      !components || components.some((value, i) =>
      !Number.isFinite(value) || value < 0 || value > (i === 3 ? 1 : 255)))
      throw new Error('SVG gradients require six-digit RGB or bounded numeric RGBA colours');
    this.stops.push({
      offset,
      color: `rgb(${components.slice(0, 3).join(', ')})`,
      opacity: components[3],
    });
  }
}

class SvgRadialGradientToken extends SvgLinearGradientToken {}

interface PathCommand {
  readonly op: 'M' | 'L' | 'Q' | 'C' | 'Z';
  readonly pts: readonly number[];
}

interface DrawState {
  fillStyle: Paint;
  strokeStyle: Paint;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  globalAlpha: number;
  dash: number[];
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  letterSpacing: string;
  matrix: Matrix;
  clips: readonly string[];
}

interface ParsedFont {
  family: string;
  size: number;
  bold: boolean;
  italic: boolean;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const DEFAULT_FONT = '10px sans-serif';
const FONT_PATTERN = /^\s*((?:(?:normal|italic|oblique|bold|bolder|lighter|small-caps|[1-9]00)\s+)*)(\d*\.?\d+(?:e[+-]?\d+)?)px\s+(\S.*?)\s*$/i;

function parseFont(font: string): ParsedFont | null {
  const hit = FONT_PATTERN.exec(font);
  if (!hit) return null;
  const words = hit[1].toLowerCase().split(/\s+/).filter((w) => w !== '');
  const size = Number(hit[2]);
  if (!Number.isFinite(size) || size < 0) return null;
  return {
    family: hit[3],
    size,
    bold: words.some((w) => w === 'bold' || w === 'bolder' || (/^\d+$/.test(w) && Number(w) >= 600)),
    italic: words.some((w) => w === 'italic' || w === 'oblique'),
  };
}

const finite = (...values: number[]): boolean => values.every((v) => typeof v === 'number' && Number.isFinite(v));

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!Number.isFinite(det) || det === 0) return null;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

const isIdentity = (m: Matrix): boolean => m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0;

const matrixText = (m: Matrix, preciseRotation = false): string =>
  `matrix(${m.map((value, i) => preciseRotation && i < 4 ? String(Math.round(value * 1e6) / 1e6) : formatSvgNumber(value)).join(' ')})`;

const TEXT_ANCHORS: Partial<Record<string, string>> = { center: 'middle', right: 'end', end: 'end' };
const BASELINES: Partial<Record<string, string>> = {
  middle: 'central',
  top: 'text-before-edge',
  bottom: 'text-after-edge',
  hanging: 'hanging',
  ideographic: 'ideographic',
};

/** Records the shared drawing as SVG elements in the writer. */
export class SvgRecordingContext {
  private state: DrawState = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    globalAlpha: 1,
    dash: [],
    font: DEFAULT_FONT,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    letterSpacing: '0px',
    matrix: IDENTITY,
    clips: [],
  };
  private readonly stack: DrawState[] = [];
  private path: PathCommand[] = [];
  private current: [number, number] | null = null;
  private subpathStart: [number, number] | null = null;
  private readonly imageIds = new Map<string, string>();
  private readonly shadeFilterIds = new Map<string, string>();
  private readonly radialGradientIds = new Map<string, string>();

  constructor(
    private readonly writer: SvgDocumentWriter,
    private readonly resolveImage: SvgImageResolver,
    private readonly measure: SvgTextMeasure,
    private readonly measureMiddleBaseline?: SvgTextBaselineMeasure,
  ) {}

  // ---- paint state ------------------------------------------------------------------------------

  get fillStyle(): Paint {
    return this.state.fillStyle;
  }
  set fillStyle(value: unknown) {
    if (typeof value === 'string' || value instanceof SvgPatternToken || value instanceof SvgLinearGradientToken) this.state.fillStyle = value;
  }

  get strokeStyle(): Paint {
    return this.state.strokeStyle;
  }
  set strokeStyle(value: unknown) {
    if (typeof value === 'string' || value instanceof SvgPatternToken || value instanceof SvgLinearGradientToken) this.state.strokeStyle = value;
  }

  get lineWidth(): number {
    return this.state.lineWidth;
  }
  set lineWidth(value: number) {
    if (finite(value) && value > 0) this.state.lineWidth = value;
  }

  get lineJoin(): CanvasLineJoin {
    return this.state.lineJoin;
  }
  set lineJoin(value: CanvasLineJoin) {
    if (value === 'miter' || value === 'round' || value === 'bevel') this.state.lineJoin = value;
  }

  get lineCap(): CanvasLineCap {
    return this.state.lineCap;
  }
  set lineCap(value: CanvasLineCap) {
    if (value === 'butt' || value === 'round' || value === 'square') this.state.lineCap = value;
  }

  get globalAlpha(): number {
    return this.state.globalAlpha;
  }
  set globalAlpha(value: number) {
    if (finite(value) && value >= 0 && value <= 1) this.state.globalAlpha = value;
  }

  get font(): string {
    return this.state.font;
  }
  set font(value: string) {
    if (typeof value === 'string' && parseFont(value)) this.state.font = value;
  }

  get textAlign(): CanvasTextAlign {
    return this.state.textAlign;
  }
  set textAlign(value: CanvasTextAlign) {
    if (typeof value === 'string') this.state.textAlign = value;
  }

  get textBaseline(): CanvasTextBaseline {
    return this.state.textBaseline;
  }
  set textBaseline(value: CanvasTextBaseline) {
    if (typeof value === 'string') this.state.textBaseline = value;
  }

  get letterSpacing(): string {
    return this.state.letterSpacing;
  }
  set letterSpacing(value: string) {
    if (typeof value === 'string' && /^\s*-?\d*\.?\d+px\s*$/.test(value)) this.state.letterSpacing = value.trim();
  }

  setLineDash(segments: readonly number[]): void {
    if (!Array.isArray(segments) || !segments.every((s) => finite(s) && s >= 0)) return;
    this.state.dash = segments.slice();
  }

  save(): void {
    this.stack.push({ ...this.state, dash: this.state.dash.slice() });
  }

  restore(): void {
    const previous = this.stack.pop();
    if (previous) this.state = previous;
  }

  // ---- transform --------------------------------------------------------------------------------

  translate(x: number, y: number): void {
    if (finite(x, y)) this.state.matrix = multiply(this.state.matrix, [1, 0, 0, 1, x, y]);
  }

  scale(x: number, y: number): void {
    if (finite(x, y)) this.state.matrix = multiply(this.state.matrix, [x, 0, 0, y, 0, 0]);
  }

  rotate(angle: number): void {
    if (!finite(angle)) return;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    this.state.matrix = multiply(this.state.matrix, [c, s, -s, c, 0, 0]);
  }

  // ---- path -------------------------------------------------------------------------------------

  beginPath(): void {
    this.path = [];
    this.current = null;
    this.subpathStart = null;
  }

  moveTo(x: number, y: number): void {
    if (!finite(x, y)) return;
    const p = this.toRoot(x, y);
    this.path.push({ op: 'M', pts: p });
    this.current = p;
    this.subpathStart = p;
  }

  lineTo(x: number, y: number): void {
    if (!finite(x, y)) return;
    if (!this.current) {
      this.moveTo(x, y);
      return;
    }
    const p = this.toRoot(x, y);
    this.path.push({ op: 'L', pts: p });
    this.current = p;
  }

  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    if (!finite(cpx, cpy, x, y)) return;
    if (!this.current) this.moveTo(cpx, cpy);
    const p = this.toRoot(x, y);
    this.path.push({ op: 'Q', pts: [...this.toRoot(cpx, cpy), ...p] });
    this.current = p;
  }

  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void {
    if (!finite(c1x, c1y, c2x, c2y, x, y)) return;
    if (!this.current) this.moveTo(c1x, c1y);
    const p = this.toRoot(x, y);
    this.path.push({ op: 'C', pts: [...this.toRoot(c1x, c1y), ...this.toRoot(c2x, c2y), ...p] });
    this.current = p;
  }

  closePath(): void {
    if (!this.current || !this.subpathStart) return;
    this.path.push({ op: 'Z', pts: [] });
    this.current = this.subpathStart;
  }

  rect(x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    this.moveTo(x, y);
    this.lineTo(x + w, y);
    this.lineTo(x + w, y + h);
    this.lineTo(x, y + h);
    this.closePath();
    // A canvas starts a new subpath at the rectangle's origin.
    this.moveTo(x, y);
    this.path.pop();
  }

  arc(x: number, y: number, radius: number, start: number, end: number, counterclockwise = false): void {
    if (!finite(x, y, radius, start, end) || radius < 0) return;
    const full = Math.PI * 2;
    let sweep = end - start;
    if (!counterclockwise) {
      if (sweep >= full) sweep = full;
      else {
        sweep %= full;
        if (sweep < 0) sweep += full;
      }
    } else if (-sweep >= full) sweep = -full;
    else {
      sweep %= full;
      if (sweep > 0) sweep -= full;
    }
    const sx = x + radius * Math.cos(start);
    const sy = y + radius * Math.sin(start);
    if (this.current) this.lineTo(sx, sy);
    else this.moveTo(sx, sy);
    const segments = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-9));
    const step = sweep / segments;
    const k = (4 / 3) * Math.tan(step / 4);
    let a = start;
    for (let i = 0; i < segments; i++) {
      const b = a + step;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const cb = Math.cos(b);
      const sb = Math.sin(b);
      this.bezierCurveTo(
        x + radius * (ca - k * sa),
        y + radius * (sa + k * ca),
        x + radius * (cb + k * sb),
        y + radius * (sb - k * cb),
        x + radius * cb,
        y + radius * sb,
      );
      a = b;
    }
  }

  clip(rule?: unknown): void {
    const id = this.writer.nextId('c');
    const attrs: SvgAttribute[] = [['d', this.pathData(null)]];
    if (rule === 'evenodd') attrs.push(['clip-rule', 'evenodd']);
    const child = svgElement('path', attrs);
    this.writer.addDefinition(svgElement('clipPath', [['id', id], ['clipPathUnits', 'userSpaceOnUse']], { children: child }));
    this.state.clips = [...this.state.clips, id];
  }

  // ---- painting ---------------------------------------------------------------------------------

  fill(rule?: unknown): void {
    const placed = this.placement();
    if (!placed) return;
    const attrs: SvgAttribute[] = [['d', this.pathData(placed.inverse)], ...placed.transform, ['fill', this.paint(this.state.fillStyle)]];
    if (rule === 'evenodd') attrs.push(['fill-rule', 'evenodd']);
    this.pushOpacity(attrs);
    this.emit(svgElement('path', attrs));
  }

  stroke(): void {
    const placed = this.placement();
    if (!placed) return;
    const attrs: SvgAttribute[] = [['d', this.pathData(placed.inverse)], ...placed.transform, ['fill', 'none'], ...this.strokeAttributes(true)];
    this.pushOpacity(attrs);
    this.emit(svgElement('path', attrs));
  }

  /** Draws the current path at several widths while storing its coordinates once in the SVG. */
  strokeBands(bands: readonly { readonly width: number; readonly opacity: number }[]): void {
    const placed = this.placement();
    if (!placed || !this.path.length) return;
    const id = this.writer.nextId('s');
    this.writer.addDefinition(svgElement('path', [['id', id], ['d', this.pathData(placed.inverse)]]));
    for (const { width, opacity } of bands) {
      this.emit(svgElement('use', [
        ['href', `#${id}`], ['xlink:href', `#${id}`], ...placed.transform,
        ['fill', 'none'], ...this.strokeAttributes(true, width), ['opacity', opacity],
      ]));
    }
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    const attrs = [...this.rectAttributes(x, y, w, h), ['fill', this.paint(this.state.fillStyle)] as SvgAttribute];
    this.pushOpacity(attrs);
    this.emit(svgElement('rect', attrs));
  }

  strokeRect(x: number, y: number, w: number, h: number): void {
    if (!finite(x, y, w, h)) return;
    const attrs = [...this.rectAttributes(x, y, w, h), ['fill', 'none'] as SvgAttribute, ...this.strokeAttributes(true)];
    this.pushOpacity(attrs);
    this.emit(svgElement('rect', attrs));
  }

  fillText(text: string, x: number, y: number): void {
    this.text(String(text), x, y, false);
  }

  strokeText(text: string, x: number, y: number): void {
    this.text(String(text), x, y, true);
  }

  /** The width from the measuring callback, or NaN without one (label-render then uses its estimate). */
  measureText(text: string): { width: number } {
    const width = this.measure(String(text), this.state.font, this.state.letterSpacing);
    return { width: typeof width === 'number' && Number.isFinite(width) ? width : Number.NaN };
  }

  /** drawImage(image, dx, dy) or drawImage(image, dx, dy, dw, dh); the image is embedded once in <defs>. */
  drawImage(image: unknown, ...args: number[]): void {
    this.emitImage(image, args);
  }

  drawShadedImage(
    image: unknown, x: number, y: number, width: number, height: number,
    transform: SymbolShadeTransform,
  ): void {
    const { slope, offset } = transform;
    const key = `${slope},${offset}`;
    let id = this.shadeFilterIds.get(key);
    if (!id) {
      id = this.writer.nextId('f');
      const values = [
        slope, 0, 0, 0, offset,
        0, slope, 0, 0, offset,
        0, 0, slope, 0, offset,
        0, 0, 0, 1, 0,
      ].join(' ');
      this.writer.addDefinition(svgElement('filter', [
        ['id', id], ['color-interpolation-filters', 'sRGB'],
      ], { children: svgElement('feColorMatrix', [['type', 'matrix'], ['values', values]]) }));
      this.shadeFilterIds.set(key, id);
    }
    this.emitImage(image, [x, y, width, height], id);
  }

  private emitImage(image: unknown, args: number[], filterId?: string): void {
    const source = this.resolveImage(image);
    if (!source) throw new Error('the image cannot be embedded in the SVG');
    let dx: number;
    let dy: number;
    let dw: number;
    let dh: number;
    if (args.length === 2) [dx, dy, dw, dh] = [args[0], args[1], source.width, source.height];
    else if (args.length === 4) [dx, dy, dw, dh] = [args[0], args[1], args[2], args[3]];
    else throw new Error('this form of drawImage is not supported in the SVG export');
    if (!finite(dx, dy, dw, dh)) return;
    let id = this.imageIds.get(source.href);
    if (!id) {
      id = this.writer.nextId('i');
      // The definition is built first: svgElement throws for an unsafe href, and the id is remembered only
      // once its definition exists, so a repeated unsafe draw throws again instead of using a missing id.
      const definition = svgElement('image', [
        ['id', id],
        ['x', 0],
        ['y', 0],
        ['width', 1],
        ['height', 1],
        ['preserveAspectRatio', 'none'],
        ['xlink:href', source.href],
      ]);
      this.writer.addDefinition(definition);
      this.imageIds.set(source.href, id);
    }
    const m = multiply(this.state.matrix, [dw, 0, 0, dh, dx, dy]);
    const attrs: SvgAttribute[] = [['xlink:href', `#${id}`], ['transform', matrixText(m)]];
    if (filterId) attrs.push(['filter', `url(#${filterId})`]);
    this.pushOpacity(attrs);
    this.emit(svgElement('use', attrs));
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    if (!finite(x0, y0, x1, y1)) throw new Error('invalid linear gradient axis');
    return new SvgLinearGradientToken([x0, y0, x1, y1], [...this.state.matrix]);
  }

  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CanvasGradient {
    if (!finite(x0, y0, r0, x1, y1, r1) || x0 !== x1 || y0 !== y1 || r0 !== 0 || r1 <= 0)
      throw new Error('SVG radial gradients require concentric circles with zero inner radius and positive outer radius');
    return new SvgRadialGradientToken([x1, y1, r1], [...this.state.matrix]);
  }

  /** A repeating pattern anchored at the user-space origin; null for other repetitions or unknown images. */
  createPattern(image: unknown, repetition: string | null): SvgPatternToken | null {
    if (repetition !== 'repeat') return null;
    const source = this.resolveImage(image);
    return source ? this.createScaledPattern(image, source.width, source.height) : null;
  }

  createScaledPattern(image: unknown, width: number, height: number): SvgPatternToken | null {
    const source = this.resolveImage(image);
    if (!source || !finite(width, height) || width <= 0 || height <= 0) return null;
    const id = this.writer.nextId('p');
    const size: SvgAttribute[] = [
      ['x', 0],
      ['y', 0],
      ['width', width],
      ['height', height],
    ];
    const picture = svgElement('image', [...size, ['preserveAspectRatio', 'none'], ['xlink:href', source.href]]);
    this.writer.addDefinition(svgElement('pattern', [['id', id], ['patternUnits', 'userSpaceOnUse'], ...size], { children: picture }));
    return new SvgPatternToken(id);
  }

  /** A grid-resolution, nearest-neighbour coverage mask for the current origin-anchored fill. */
  fillRasterMask(href: string, width: number, height: number): void {
    const id = this.writer.nextId('c');
    const size: SvgAttribute[] = [['x', 0], ['y', 0], ['width', width], ['height', height]];
    const image = svgElement('image', [
      ...size, ['preserveAspectRatio', 'none'], ['image-rendering', 'optimizeSpeed'],
      ['style', 'image-rendering:pixelated'], ['xlink:href', href],
    ]);
    this.writer.addDefinition(svgElement('mask', [
      ['id', id], ['maskUnits', 'userSpaceOnUse'], ['maskContentUnits', 'userSpaceOnUse'], ...size,
    ], { children: image }));
    const attrs: SvgAttribute[] = [
      ...this.rectAttributes(0, 0, width, height),
      ['fill', this.paint(this.state.fillStyle)], ['mask', `url(#${id})`],
    ];
    this.pushOpacity(attrs);
    this.emit(svgElement('rect', attrs));
  }

  /** The terrain raster (not a canvas call): one image at the given box, with a nearest-neighbour hint. */
  drawEmbeddedImage(href: string, x: number, y: number, width: number, height: number, options: { pixelated?: boolean } = {}): void {
    const attrs: SvgAttribute[] = [
      ['x', x],
      ['y', y],
      ['width', width],
      ['height', height],
      ['preserveAspectRatio', 'none'],
    ];
    if (options.pixelated) {
      attrs.push(['image-rendering', 'optimizeSpeed'], ['style', 'image-rendering:pixelated']);
    }
    attrs.push(['xlink:href', href]);
    this.emit(svgElement('image', attrs));
  }

  // ---- helpers ----------------------------------------------------------------------------------

  private emit(markup: string): void {
    this.writer.addDrawn(markup, this.state.clips);
  }

  private toRoot(x: number, y: number): [number, number] {
    const m = this.state.matrix;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  /** How a painted path is placed: as stored, or in the current user space with a transform. Null for a singular transform. */
  private placement(): { inverse: Matrix | null; transform: SvgAttribute[] } | null {
    const m = this.state.matrix;
    if (isIdentity(m)) return { inverse: null, transform: [] };
    const inverse = invert(m);
    if (!inverse) return null;
    return { inverse, transform: [['transform', matrixText(m)]] };
  }

  private pathData(inverse: Matrix | null): string {
    let d = '';
    for (const command of this.path) {
      d += command.op;
      const pts = command.pts;
      for (let i = 0; i + 1 < pts.length; i += 2) {
        let x = pts[i];
        let y = pts[i + 1];
        if (inverse) {
          const ux = inverse[0] * x + inverse[2] * y + inverse[4];
          y = inverse[1] * x + inverse[3] * y + inverse[5];
          x = ux;
        }
        d += `${i === 0 ? '' : ' '}${formatSvgNumber(x)} ${formatSvgNumber(y)}`;
      }
    }
    return d;
  }

  private paint(value: Paint): string {
    if (value instanceof SvgLinearGradientToken) {
      const [x1, y1, x2, y2] = value.axis;
      const children = [...value.stops].sort((a, b) => a.offset - b.offset)
        .map((stop) => svgElement('stop', [
          ['offset', stop.offset], ['stop-color', stop.color],
          ...(stop.opacity === undefined ? [] : [['stop-opacity', stop.opacity] satisfies SvgAttribute]),
        ])).join('');
      const attrs: SvgAttribute[] = [
        ['gradientUnits', 'userSpaceOnUse'],
        ...(value instanceof SvgRadialGradientToken
          ? [['cx', x1], ['cy', y1], ['r', x2]] satisfies SvgAttribute[]
          : [['x1', x1], ['y1', y1], ['x2', x2], ['y2', y2]] satisfies SvgAttribute[]),
      ];
      const inverse = invert(this.state.matrix);
      if (inverse && !(value instanceof SvgRadialGradientToken &&
        value.matrix.every((component, index) => component === this.state.matrix[index]))) {
        const relative = multiply(inverse, value.matrix);
        if (!isIdentity(relative)) attrs.push(['gradientTransform', matrixText(relative)]);
      }
      const radial = value instanceof SvgRadialGradientToken;
      const key = radial ? JSON.stringify([attrs, children]) : null;
      const existing = key === null ? undefined : this.radialGradientIds.get(key);
      if (existing) return `url(#${existing})`;
      const id = this.writer.nextId('g');
      this.writer.addDefinition(svgElement(radial ? 'radialGradient' : 'linearGradient', [['id', id], ...attrs], { children }));
      if (key !== null) this.radialGradientIds.set(key, id);
      return `url(#${id})`;
    }
    return value instanceof SvgPatternToken ? `url(#${value.id})` : value;
  }

  private strokeAttributes(withCap: boolean, width = this.state.lineWidth): SvgAttribute[] {
    const s = this.state;
    const attrs: SvgAttribute[] = [
      ['stroke', this.paint(s.strokeStyle)],
      ['stroke-width', width],
      ['stroke-linejoin', s.lineJoin],
    ];
    if (withCap) attrs.push(['stroke-linecap', s.lineCap]);
    if (s.lineJoin === 'miter') attrs.push(['stroke-miterlimit', 10]);
    if (s.dash.length > 0 && s.dash.some((v) => v > 0)) attrs.push(['stroke-dasharray', s.dash.map(formatSvgNumber).join(' ')]);
    return attrs;
  }

  private rectAttributes(x: number, y: number, w: number, h: number): SvgAttribute[] {
    const left = w < 0 ? x + w : x;
    const top = h < 0 ? y + h : y;
    const attrs: SvgAttribute[] = [
      ['x', left],
      ['y', top],
      ['width', Math.abs(w)],
      ['height', Math.abs(h)],
    ];
    if (!isIdentity(this.state.matrix)) attrs.push(['transform', matrixText(this.state.matrix)]);
    return attrs;
  }

  private pushOpacity(attrs: SvgAttribute[]): void {
    if (this.state.globalAlpha < 1) attrs.push(['opacity', this.state.globalAlpha]);
  }

  private text(text: string, x: number, y: number, stroked: boolean): void {
    if (!finite(x, y)) return;
    const s = this.state;
    const font = parseFont(s.font) ?? parseFont(DEFAULT_FONT);
    const offset = s.textBaseline === 'middle' ? this.measureMiddleBaseline?.(text, s.font) : null;
    const measuredBaseline = typeof offset === 'number' && Number.isFinite(offset);
    const attrs: SvgAttribute[] = [
      ['x', x],
      ['y', measuredBaseline ? y + offset : y],
    ];
    if (!isIdentity(s.matrix)) attrs.push(['transform', matrixText(s.matrix, font?.family.startsWith('"FMG ') ?? false)]);
    if (font) {
      attrs.push(['font-family', font.family], ['font-size', font.size]);
      if (font.bold) attrs.push(['font-weight', 'bold']);
      if (font.italic) attrs.push(['font-style', 'italic']);
    }
    const spacing = parseFloat(s.letterSpacing);
    if (Number.isFinite(spacing) && spacing !== 0) attrs.push(['letter-spacing', spacing]);
    const anchor = TEXT_ANCHORS[s.textAlign];
    if (anchor) attrs.push(['text-anchor', anchor]);
    const baseline = measuredBaseline ? undefined : BASELINES[s.textBaseline];
    if (baseline) attrs.push(['dominant-baseline', baseline]);
    attrs.push(['xml:space', 'preserve']);
    if (stroked) attrs.push(['fill', 'none'], ...this.strokeAttributes(false));
    else attrs.push(['fill', this.paint(s.fillStyle)]);
    this.pushOpacity(attrs);
    this.emit(svgElement('text', attrs, { text }));
  }
}
