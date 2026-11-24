import type { PaperLookContext } from '../map/paper-look-render';

/** Canvas-only path batching for the shared coastline renderer. */
export class CoastlineCanvasContext implements PaperLookContext {
  constructor(private readonly context: CanvasRenderingContext2D) {}

  save(): void {
    this.context.save();
  }
  restore(): void {
    this.context.restore();
  }
  setLineDash(segments: number[]): void {
    this.context.setLineDash(segments);
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    this.context.fillRect(x, y, width, height);
  }

  get fillStyle() {
    return this.context.fillStyle;
  }
  set fillStyle(value) {
    this.context.fillStyle = value;
  }
  get strokeStyle() {
    return this.context.strokeStyle;
  }
  set strokeStyle(value) {
    this.context.strokeStyle = value;
  }
  get lineWidth() {
    return this.context.lineWidth;
  }
  set lineWidth(value) {
    this.context.lineWidth = value;
  }
  get lineJoin() {
    return this.context.lineJoin;
  }
  set lineJoin(value) {
    this.context.lineJoin = value;
  }
  get lineCap() {
    return this.context.lineCap;
  }
  set lineCap(value) {
    this.context.lineCap = value;
  }
  get globalAlpha() {
    return this.context.globalAlpha;
  }
  set globalAlpha(value) {
    this.context.globalAlpha = value;
  }

  beginPath(): void {
    this.compound = new Path2D();
    this.subpath = null;
  }

  moveTo(x: number, y: number): void {
    this.flushSubpath();
    this.subpath = new Path2D();
    this.subpath.moveTo(x, y);
  }

  lineTo(x: number, y: number): void {
    this.subpath ??= new Path2D();
    this.subpath.lineTo(x, y);
  }

  closePath(): void {
    this.subpath?.closePath();
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.flushSubpath();
    this.compound.rect(x, y, width, height);
  }

  clip(pathOrRule?: Path2D | CanvasFillRule, rule?: CanvasFillRule): void {
    if (typeof pathOrRule === 'object') this.context.clip(pathOrRule, rule);
    else this.context.clip(this.path(), pathOrRule);
  }

  fill(pathOrRule?: Path2D | CanvasFillRule, rule?: CanvasFillRule): void {
    if (typeof pathOrRule === 'object') this.context.fill(pathOrRule, rule);
    else this.context.fill(this.path(), pathOrRule);
  }

  stroke(path?: Path2D): void {
    this.context.stroke(path ?? this.path());
  }

  private compound = new Path2D();
  private subpath: Path2D | null = null;

  private flushSubpath(): void {
    if (!this.subpath) return;
    // Close each ring before combining: native closePath on thousands of accumulated rings is costly.
    this.compound.addPath(this.subpath);
    this.subpath = null;
  }

  private path(): Path2D {
    this.flushSubpath();
    return this.compound;
  }
}
