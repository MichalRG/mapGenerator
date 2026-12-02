import {
  layoutLegend,
  type LegendInk,
  type LegendTextMeasure,
} from './legend-layout';
import { drawLegend, type LegendContext } from './legend-render';
import type { MapLegend } from './map-legend';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import { MAP_THEMES, type MapTheme } from './themes';

type Matrix = [number, number, number, number, number, number];
interface ProbePoint {
  x: number;
  y: number;
}
interface InkBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function fontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  if (!match)
    throw new Error(`Expected a map-unit pixel font, received ${font}`);
  return Number(match[1]);
}

const measure: LegendTextMeasure = (text, font): LegendInk => {
  const size = fontSize(font);
  const width = text.length * size * 0.55;
  const overhanging = text.startsWith('Overhanging');
  return {
    width,
    left: size * (overhanging ? 2 : 0.08),
    right: width + size * (overhanging ? 3 : 0.1),
    ascent: size * (overhanging ? 1.7 : 0.72),
    descent: text === 'H' ? 0 : size * (overhanging ? 0.9 : 0.22),
  };
};

function legend(): MapLegend {
  return {
    visible: true,
    style: 'aged',
    title: 'Legend',
    titleFont: 'serif',
    x: 40,
    y: 50,
    width: 1,
    height: 1,
    entries: [{ kind: 'conifer', label: 'Forests' }],
  };
}

function transform(matrix: Matrix, x: number, y: number): ProbePoint {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

function bounds(points: readonly ProbePoint[]): InkBounds {
  if (!points.length) throw new Error('Expected actual painted geometry');
  return {
    left: Math.min(...points.map((point) => point.x)),
    right: Math.max(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    bottom: Math.max(...points.map((point) => point.y)),
  };
}

function union(items: readonly InkBounds[]): InkBounds {
  if (!items.length)
    throw new Error('Expected visible symbol ink, not an empty icon slot');
  return {
    left: Math.min(...items.map((item) => item.left)),
    right: Math.max(...items.map((item) => item.right)),
    top: Math.min(...items.map((item) => item.top)),
    bottom: Math.max(...items.map((item) => item.bottom)),
  };
}

class ProbeGradient implements CanvasGradient {
  readonly stops: { offset: number; alpha: number }[] = [];
  constructor(
    readonly radial: boolean,
    readonly coordinates: number[],
    readonly matrix: Matrix,
  ) {}
  addColorStop(offset: number, color: string): void {
    const alpha = /rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(color);
    this.stops.push({ offset, alpha: alpha ? Number(alpha[1]) : 1 });
  }

  support(): InkBounds | undefined {
    const sorted = [...this.stops].sort((a, b) => a.offset - b.offset);
    const lastVisible = sorted.reduce(
      (last, stop, index) => (stop.alpha > 0 ? index : last),
      -1,
    );
    if (lastVisible < 0) return undefined;
    // The first zero stop after visible ink is its support boundary, not its last opaque stop.
    const end = sorted[Math.min(lastVisible + 1, sorted.length - 1)].offset;
    if (this.radial) {
      const [x0, y0, r0, x1, y1, r1] = this.coordinates;
      if (x0 !== x1 || y0 !== y1)
        throw new Error('Probe requires concentric radial gradients');
      const center = transform(this.matrix, x1, y1);
      const radius = r0 + (r1 - r0) * end;
      const rx = radius * Math.hypot(this.matrix[0], this.matrix[2]);
      const ry = radius * Math.hypot(this.matrix[1], this.matrix[3]);
      return {
        left: center.x - rx,
        right: center.x + rx,
        top: center.y - ry,
        bottom: center.y + ry,
      };
    }
    const [x0, y0, x1, y1] = this.coordinates;
    if (x0 !== x1 || y1 <= y0 || this.matrix[1] !== 0 || this.matrix[2] !== 0)
      throw new Error('Probe requires an axis-aligned downward fade');
    const edge = transform(this.matrix, x0, y0 + (y1 - y0) * end);
    return { left: -Infinity, right: Infinity, top: -Infinity, bottom: edge.y };
  }
}

interface ProbeState {
  matrix: Matrix;
  globalAlpha: number;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  font: string;
}
interface PaintedText {
  text: string;
  font: string;
  mapFontSize: number;
  ink: InkBounds;
  precedingArt: InkBounds[];
}

class LegendInkProbe implements LegendContext {
  private state: ProbeState = {
    matrix: [1, 0, 0, 1, 0, 0],
    globalAlpha: 1,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '10px serif',
  };
  private stack: ProbeState[] = [];
  private path: ProbePoint[] = [];
  private current: ProbePoint = { x: 0, y: 0 };
  private start: ProbePoint = { x: 0, y: 0 };
  private paints: InkBounds[] = [];
  readonly texts: PaintedText[] = [];
  lineJoin: CanvasLineJoin = 'round';
  lineCap: CanvasLineCap = 'round';
  textAlign: CanvasTextAlign = 'left';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  letterSpacing = '0px';

  get globalAlpha(): number {
    return this.state.globalAlpha;
  }
  set globalAlpha(value: number) {
    this.state.globalAlpha = value;
  }
  get fillStyle(): string | CanvasGradient | CanvasPattern {
    return this.state.fillStyle;
  }
  set fillStyle(value: string | CanvasGradient | CanvasPattern) {
    this.state.fillStyle = value;
  }
  get strokeStyle(): string | CanvasGradient | CanvasPattern {
    return this.state.strokeStyle;
  }
  set strokeStyle(value: string | CanvasGradient | CanvasPattern) {
    this.state.strokeStyle = value;
  }
  get lineWidth(): number {
    return this.state.lineWidth;
  }
  set lineWidth(value: number) {
    this.state.lineWidth = value;
  }
  get font(): string {
    return this.state.font;
  }
  set font(value: string) {
    this.state.font = value;
  }

  save(): void {
    this.stack.push({ ...this.state, matrix: [...this.state.matrix] });
  }
  restore(): void {
    const saved = this.stack.pop();
    if (!saved) throw new Error('Unbalanced Canvas restore');
    this.state = saved;
  }
  translate(x: number, y: number): void {
    const matrix = this.state.matrix;
    matrix[4] += matrix[0] * x + matrix[2] * y;
    matrix[5] += matrix[1] * x + matrix[3] * y;
  }
  scale(x: number, y: number): void {
    const matrix = this.state.matrix;
    matrix[0] *= x;
    matrix[1] *= x;
    matrix[2] *= y;
    matrix[3] *= y;
  }
  rotate(angle: number): void {
    const [a, b, c, d, e, f] = this.state.matrix;
    const cosine = Math.cos(angle),
      sine = Math.sin(angle);
    this.state.matrix = [
      a * cosine + c * sine,
      b * cosine + d * sine,
      c * cosine - a * sine,
      d * cosine - b * sine,
      e,
      f,
    ];
  }
  beginPath(): void {
    this.path = [];
  }
  moveTo(x: number, y: number): void {
    this.current = this.start = transform(this.state.matrix, x, y);
    this.path.push(this.current);
  }
  lineTo(x: number, y: number): void {
    this.current = transform(this.state.matrix, x, y);
    this.path.push(this.current);
  }
  closePath(): void {
    this.path.push(this.start);
    this.current = this.start;
  }
  rect(x: number, y: number, width: number, height: number): void {
    this.moveTo(x, y);
    this.lineTo(x + width, y);
    this.lineTo(x + width, y + height);
    this.lineTo(x, y + height);
    this.closePath();
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    const first = this.current,
      control = transform(this.state.matrix, cx, cy);
    const last = transform(this.state.matrix, x, y);
    const times = [0, 1];
    for (const axis of ['x', 'y'] as const) {
      const denominator = first[axis] - 2 * control[axis] + last[axis];
      if (denominator !== 0)
        times.push((first[axis] - control[axis]) / denominator);
    }
    for (const t of times.filter((time) => time >= 0 && time <= 1)) {
      const s = 1 - t;
      this.path.push({
        x: s * s * first.x + 2 * s * t * control.x + t * t * last.x,
        y: s * s * first.y + 2 * s * t * control.y + t * t * last.y,
      });
    }
    this.current = last;
  }
  bezierCurveTo(
    cx1: number,
    cy1: number,
    cx2: number,
    cy2: number,
    x: number,
    y: number,
  ): void {
    const first = this.current,
      one = transform(this.state.matrix, cx1, cy1);
    const two = transform(this.state.matrix, cx2, cy2),
      last = transform(this.state.matrix, x, y);
    const times = [0, 1];
    for (const axis of ['x', 'y'] as const) {
      const a = -first[axis] + 3 * one[axis] - 3 * two[axis] + last[axis];
      const b = 2 * (first[axis] - 2 * one[axis] + two[axis]);
      const c = one[axis] - first[axis];
      if (Math.abs(a) < 1e-12) {
        if (Math.abs(b) >= 1e-12) times.push(-c / b);
      } else {
        const discriminant = b * b - 4 * a * c;
        if (discriminant >= 0)
          times.push(
            (-b + Math.sqrt(discriminant)) / (2 * a),
            (-b - Math.sqrt(discriminant)) / (2 * a),
          );
      }
    }
    for (const t of times.filter((time) => time >= 0 && time <= 1)) {
      const s = 1 - t;
      this.path.push({
        x:
          s ** 3 * first.x +
          3 * s * s * t * one.x +
          3 * s * t * t * two.x +
          t ** 3 * last.x,
        y:
          s ** 3 * first.y +
          3 * s * s * t * one.y +
          3 * s * t * t * two.y +
          t ** 3 * last.y,
      });
    }
    this.current = last;
  }
  fill(): void {
    this.paint(false);
  }
  stroke(): void {
    this.paint(true);
  }
  // Readability is measured before deliberate map-edge clipping.
  clip(): void {}
  drawImage(): void {
    throw new Error(
      'Built-in legend artwork must not require an imported image',
    );
  }
  createLinearGradient(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): CanvasGradient {
    return new ProbeGradient(false, [x0, y0, x1, y1], [...this.state.matrix]);
  }
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): CanvasGradient {
    return new ProbeGradient(
      true,
      [x0, y0, r0, x1, y1, r1],
      [...this.state.matrix],
    );
  }
  fillText(text: string, x: number, y: number): void {
    const ink = this.measurer(text, this.font);
    const topLeft = transform(this.state.matrix, x - ink.left, y - ink.ascent);
    const bottomRight = transform(
      this.state.matrix,
      x + ink.right,
      y + ink.descent,
    );
    this.texts.push({
      text,
      font: this.font,
      mapFontSize:
        fontSize(this.font) *
        Math.hypot(this.state.matrix[2], this.state.matrix[3]),
      ink: bounds([topLeft, bottomRight]),
      precedingArt: this.paints,
    });
    this.paints = [];
  }
  constructor(private readonly measurer: LegendTextMeasure) {}
  private paint(stroke: boolean): void {
    if (this.globalAlpha <= 0 || !this.path.length) return;
    let painted = bounds(this.path);
    const style = stroke ? this.strokeStyle : this.fillStyle;
    if (style instanceof ProbeGradient) {
      const support = style.support();
      if (!support) return;
      painted = {
        left: Math.max(painted.left, support.left),
        right: Math.min(painted.right, support.right),
        top: Math.max(painted.top, support.top),
        bottom: Math.min(painted.bottom, support.bottom),
      };
    }
    if (stroke) {
      const matrix = this.state.matrix;
      const dx = (this.lineWidth / 2) * Math.hypot(matrix[0], matrix[2]);
      const dy = (this.lineWidth / 2) * Math.hypot(matrix[1], matrix[3]);
      painted = {
        left: painted.left - dx,
        right: painted.right + dx,
        top: painted.top - dy,
        bottom: painted.bottom + dy,
      };
    }
    if (painted.right > painted.left && painted.bottom > painted.top)
      this.paints.push(painted);
  }
}

function paintedLegend(value: MapLegend, theme: MapTheme = 'coloured') {
  const layout = layoutLegend(value, measure);
  const probe = new LegendInkProbe(measure);
  drawLegend(probe, value, layout, { width: 8192, height: 8192 }, theme);
  expect(probe.texts.map((run) => run.text)).toEqual([
    value.title,
    ...value.entries.map((entry) => entry.label),
  ]);
  return { layout, title: probe.texts[0], rows: probe.texts.slice(1) };
}

function inside(ink: InkBounds, panel: InkBounds): void {
  expect(ink.left).toBeGreaterThanOrEqual(panel.left);
  expect(ink.right).toBeLessThanOrEqual(panel.right);
  expect(ink.top).toBeGreaterThanOrEqual(panel.top);
  expect(ink.bottom).toBeLessThanOrEqual(panel.bottom);
}

describe('LG1b legend readability and measured fitting', () => {
  it('LG1b the shared painter uses readable Serif rows at least 22 units and 60 to 75 percent of the title', () => {
    const painted = paintedLegend(legend());
    const rowSize = painted.rows[0].mapFontSize;
    const titleSize = painted.title.mapFontSize;
    expect(painted.rows[0].font).toMatch(/\bserif\b/i);
    expect(rowSize).toBeGreaterThanOrEqual(22);
    expect(rowSize / titleSize).toBeGreaterThanOrEqual(0.6);
    expect(rowSize / titleSize).toBeLessThanOrEqual(0.75);
  });

  it('LG1b every built-in icon paints at least the row cap height in every theme before clipping', () => {
    const violations: string[] = [];
    for (const theme of MAP_THEMES) {
      for (const category of SYMBOL_CATEGORIES) {
        for (const kind of category.kinds) {
          const value = { ...legend(), entries: [{ kind, label: 'H' }] };
          const { rows } = paintedLegend(value, theme);
          const icon = union(rows[0].precedingArt);
          const cap = rows[0].ink.bottom - rows[0].ink.top;
          if (icon.bottom - icon.top + 1e-8 < cap)
            violations.push(
              `${theme}/${kind}: painted height ${icon.bottom - icon.top}, cap height ${cap}`,
            );
        }
      }
    }
    expect(
      violations,
      'actual fill/stroke extents, including compact markers and translucent art, must clear the capitals',
    ).toEqual([]);
  });

  it('LG1b measured overhanging ink and icons fit without overlap and shortening restores requested dimensions', () => {
    const value = {
      ...legend(),
      entries: [
        { kind: 'dot' as const, label: 'Ports' },
        { kind: 'conifer' as const, label: 'Woods' },
      ],
    };
    const short = layoutLegend(value, measure);
    const requested = {
      ...value,
      width: short.width + 20,
      height: short.height + 20,
    };
    const before = structuredClone(requested);
    const long = {
      ...requested,
      title:
        'Overhanging northern trading realms and their ancient settlements',
      entries: [
        {
          kind: 'dot' as const,
          label: 'Overhanging harbours and waypoints with deep descenders gyp',
        },
        {
          kind: 'conifer' as const,
          label: 'Overhanging forests with deep descenders gyp',
        },
      ],
    };
    const painted = paintedLegend(long);
    expect(painted.layout.width).toBeGreaterThan(requested.width);
    expect(painted.layout.height).toBeGreaterThan(requested.height);
    const panel = {
      left: long.x,
      right: long.x + painted.layout.width,
      top: long.y,
      bottom: long.y + painted.layout.height,
    };
    inside(painted.title.ink, panel);
    let previousBottom = painted.title.ink.bottom;
    for (const row of painted.rows) {
      const icon = union(row.precedingArt);
      inside(icon, panel);
      inside(row.ink, panel);
      expect(
        icon.right,
        'icon artwork must not collide with the label overhang',
      ).toBeLessThan(row.ink.left);
      expect(
        Math.min(icon.top, row.ink.top),
        'adjacent title and row ink must not overlap',
      ).toBeGreaterThan(previousBottom);
      previousBottom = Math.max(icon.bottom, row.ink.bottom);
    }
    const restored = paintedLegend(requested);
    expect({
      width: restored.layout.width,
      height: restored.layout.height,
    }).toEqual({ width: requested.width, height: requested.height });
    expect(requested).toEqual(before);
    expect(long.width).toBe(requested.width);
    expect(long.height).toBe(requested.height);
  });
});
