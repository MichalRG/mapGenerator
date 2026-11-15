import { Injectable, computed, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { DEFAULT_BRUSH_RADIUS, normalizeBrushRadius, rasterizeSegment, type Brush } from '../map/brush';
import {
  ZOOM_STEP,
  fitView,
  formatMapCoordinates,
  zoomAt,
  type Point,
  type ViewTransform,
} from '../map/coordinates';
import { EditHistory, StrokeRecorder } from '../map/history';
import { createMapProject, type CellRect } from '../map/map-project';
import { DEFAULT_TOOL_ID, TOOLS, type ToolDef, type ToolId } from './tools';

function isFinitePoint(p: Point | null | undefined): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Editor state for one map. No constructor dependencies, so specs can use `new EditorStore()`. */
@Injectable()
export class EditorStore {
  readonly project = createMapProject();
  private readonly history = new EditHistory();

  private recorder: StrokeRecorder | null = null;
  // Captured at beginStroke so a tool or size change mid-stroke cannot switch brushes or widths.
  private strokeBrush: Brush | null = null;
  private strokeRadius = DEFAULT_BRUSH_RADIUS;
  private lastPoint: Point | null = null;

  private readonly regionSubject = new Subject<CellRect>();
  readonly regionChanged: Observable<CellRect> = this.regionSubject.asObservable();

  private readonly activeToolIdState = signal<ToolId>(DEFAULT_TOOL_ID);
  readonly activeToolId = this.activeToolIdState.asReadonly();
  readonly activeTool = computed<ToolDef>(
    () => TOOLS.find((t) => t.id === this.activeToolId()) ?? TOOLS[0],
  );

  private readonly brushRadiusState = signal(DEFAULT_BRUSH_RADIUS);
  readonly brushRadius = this.brushRadiusState.asReadonly();

  private readonly viewState = signal<ViewTransform>({ x: 0, y: 0, scale: 1 });
  readonly view = this.viewState.asReadonly();
  /** Zoom percentage: screen pixels per map unit, rounded to a whole percent. */
  readonly zoomText = computed(() => `${Math.round(this.view().scale * 100)}%`);
  private viewportWidth = 0;
  private viewportHeight = 0;

  private readonly pointerState = signal<Point | null>(null);
  readonly pointerMapPosition = this.pointerState.asReadonly();
  readonly coordinateText = computed(() =>
    formatMapCoordinates(this.pointerState(), this.project.width, this.project.height),
  );

  // EditHistory is not reactive, so these are refreshed by syncHistory() after each mutation.
  private readonly canUndoState = signal(false);
  private readonly canRedoState = signal(false);
  readonly canUndo = this.canUndoState.asReadonly();
  readonly canRedo = this.canRedoState.asReadonly();

  readonly statusText = computed(() => {
    const tool = this.activeTool();
    const size = this.brushRadius();
    if (tool.group === 'view') return tool.label;
    const kind = tool.group === 'terrain' ? 'Terrain brush' : 'Biome brush';
    return `${kind}: ${tool.label} · Size ${size}`;
  });

  selectTool(id: ToolId): void {
    const tool = TOOLS.find((t) => t.id === id);
    if (tool) this.activeToolIdState.set(tool.id);
  }

  setBrushRadius(input: number | string | null | undefined): void {
    this.brushRadiusState.set(normalizeBrushRadius(input, this.brushRadius()));
  }

  setViewportSize(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) return;
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  resetView(): void {
    this.viewState.set(
      fitView(this.project.width, this.project.height, this.viewportWidth, this.viewportHeight),
    );
  }

  zoomAt(screenPoint: Point, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0 || !isFinitePoint(screenPoint)) return;
    const view = this.view();
    // coordinates.zoomAt takes an absolute scale, not a factor.
    this.viewState.set(zoomAt(view, screenPoint, view.scale * factor));
  }

  zoomIn(): void {
    this.zoomAt(this.viewportCentre(), ZOOM_STEP);
  }

  zoomOut(): void {
    this.zoomAt(this.viewportCentre(), 1 / ZOOM_STEP);
  }

  panBy(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const view = this.view();
    this.viewState.set({ x: view.x + dx, y: view.y + dy, scale: view.scale });
  }

  setPointer(p: Point | null): void {
    this.pointerState.set(isFinitePoint(p) ? { x: p.x, y: p.y } : null);
  }

  beginStroke(p: Point): void {
    const brush = this.activeTool().brush;
    if (!brush || !isFinitePoint(p)) return;
    this.endStroke();
    this.recorder = new StrokeRecorder(this.project);
    this.strokeBrush = brush;
    this.strokeRadius = this.brushRadius();
    this.lastPoint = { x: p.x, y: p.y };
    this.paintSegment(this.lastPoint, this.lastPoint);
  }

  extendStroke(p: Point): void {
    if (!this.recorder || !this.lastPoint || !isFinitePoint(p)) return;
    const next = { x: p.x, y: p.y };
    this.paintSegment(this.lastPoint, next);
    this.lastPoint = next;
  }

  endStroke(): void {
    const recorder = this.recorder;
    if (!recorder) return;
    const patch = recorder.finish();
    if (patch) this.history.push(patch);
    this.recorder = null;
    this.strokeBrush = null;
    this.lastPoint = null;
    this.syncHistory();
  }

  undo(): void {
    this.endStroke();
    this.emit(this.history.undo(this.project));
    this.syncHistory();
  }

  redo(): void {
    this.endStroke();
    this.emit(this.history.redo(this.project));
    this.syncHistory();
  }

  private paintSegment(from: Point, to: Point): void {
    if (!this.recorder || !this.strokeBrush) return;
    const indices = rasterizeSegment(this.project, from, to, this.strokeRadius);
    this.emit(this.recorder.paint(this.strokeBrush, indices));
  }

  private emit(rect: CellRect | null): void {
    if (rect) this.regionSubject.next(rect);
  }

  private syncHistory(): void {
    this.canUndoState.set(this.history.canUndo);
    this.canRedoState.set(this.history.canRedo);
  }

  private viewportCentre(): Point {
    return { x: this.viewportWidth / 2, y: this.viewportHeight / 2 };
  }
}
