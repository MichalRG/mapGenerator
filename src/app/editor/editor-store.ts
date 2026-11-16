import { Injectable, computed, signal, type Signal } from '@angular/core';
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
import { StrokeRecorder } from '../map/history';
import { createMapProject, type CellRect, type MapProject } from '../map/map-project';
import { hitTestHandle, hitTestPath } from '../map/path-geometry';
import {
  DEFAULT_PATH_KIND,
  DEFAULT_PATH_WIDTH,
  MAX_PATHS,
  MAX_PATH_POINTS,
  MIN_PATH_POINTS,
  PATH_MIN_POINT_SPACING_PX,
  isPathKind,
  normalizePathWidth,
  pathEntry,
  type PathKind,
  type PlacedPath,
} from '../map/paths';
import { ProjectHistory, type HistoryEffect } from '../map/project-history';
import {
  DEFAULT_SYMBOL_KIND,
  DEFAULT_SYMBOL_SCALE,
  MAX_SYMBOLS,
  clampToMap,
  hitTestSymbol,
  isInsideMap,
  isSymbolKind,
  normalizeSymbolScale,
  symbolEntry,
  type SymbolKind,
} from '../map/symbols';
// ALL_TOOLS is looked up with find, never through an object index, so names such as 'toString' never match.
import { ALL_TOOLS, DEFAULT_TOOL_ID, TOOLS, type ToolDef, type ToolId } from './tools';

/** A Select symbol drag: the symbol index, the press point and the symbol centre at the press. */
interface SymbolDrag {
  index: number;
  start: Point;
  origin: Point;
}

/** A Select path drag: one control point or the whole path, with a deep copy of the path at the press. */
interface PathDrag {
  mode: 'point' | 'whole';
  index: number;
  pointIndex: number;
  start: Point;
  before: PlacedPath;
}

/** The path editing members of EditorStore (S4a2). */
export interface PathEditing {
  /** The open Draw path draft (a new array on every change), or null. */
  readonly draftPath: Signal<readonly Point[] | null>;
  addPathPoint(p: Point): void;
  finishPath(): boolean;
  cancelPath(): boolean;
  selectPathAt(p: Point): void;
  dragPath(p: Point): void;
  endPathDrag(): void;
  erasePathAt(p: Point): void;
  deleteSelectedPath(): boolean;
  selectPathKind(kind: unknown): void;
  setPathWidth(input: unknown): void;
  readonly activePathKind: Signal<PathKind>;
  readonly pathWidth: Signal<number>;
  /** Index into project.paths of the selected path, or -1 for none. */
  readonly selectedPathIndex: Signal<number>;
  /** Emits after every path, draft, path-style or path-selection change. */
  readonly pathsChanged: Observable<void>;
}

/** Label change streams. S4b1 has no label operations; S4b2 adds the label edits that use them. */
export interface LabelStreams {
  /** Emits after a labels history effect (undo or redo of a label entry). */
  readonly labelsChanged: Observable<void>;
}

function copyPoints(points: readonly Point[]): Point[] {
  return points.map((q) => ({ x: q.x, y: q.y }));
}

function copyPath(p: PlacedPath): PlacedPath {
  return { kind: p.kind, width: p.width, points: copyPoints(p.points) };
}

function samePoints(a: readonly Point[], b: readonly Point[]): boolean {
  return a.length === b.length && a.every((q, i) => q.x === b[i].x && q.y === b[i].y);
}

function isFinitePoint(p: Point | null | undefined): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Editor state for one map. No constructor dependencies, so specs can use `new EditorStore()`. */
@Injectable()
export class EditorStore implements PathEditing, LabelStreams {
  // A signal, so computed values such as coordinateText follow a replaced project.
  private readonly projectState = signal<MapProject>(createMapProject());
  private history = new ProjectHistory();

  /** The current project. Replaced as a whole by newProject and loadProject. */
  get project(): MapProject {
    return this.projectState();
  }

  private recorder: StrokeRecorder | null = null;
  // Captured at beginStroke so a tool or size change mid-stroke cannot switch brushes or widths.
  private strokeBrush: Brush | null = null;
  private strokeRadius = DEFAULT_BRUSH_RADIUS;
  private lastPoint: Point | null = null;

  private readonly regionSubject = new Subject<CellRect>();
  readonly regionChanged: Observable<CellRect> = this.regionSubject.asObservable();

  private readonly projectReplacedSubject = new Subject<MapProject>();
  /** Emits once per replacement, after the store already reflects the new project and view. */
  readonly projectReplaced: Observable<MapProject> = this.projectReplacedSubject.asObservable();

  private readonly symbolsSubject = new Subject<void>();
  /**
   * Emits after every symbol change (place, each drag step, delete, erase, undo or redo of a
   * symbol entry, and a selection change), once project.symbols and the selection reflect it.
   * Project replacement is signalled only by projectReplaced.
   */
  readonly symbolsChanged: Observable<void> = this.symbolsSubject.asObservable();

  private readonly activeToolIdState = signal<ToolId>(DEFAULT_TOOL_ID);
  readonly activeToolId = this.activeToolIdState.asReadonly();
  readonly activeTool = computed<ToolDef>(
    () => ALL_TOOLS.find((t) => t.id === this.activeToolId()) ?? TOOLS[0],
  );

  private readonly activeSymbolKindState = signal<SymbolKind>(DEFAULT_SYMBOL_KIND);
  readonly activeSymbolKind = this.activeSymbolKindState.asReadonly();
  private readonly symbolScaleState = signal(DEFAULT_SYMBOL_SCALE);
  readonly symbolScale = this.symbolScaleState.asReadonly();
  /** Index into project.symbols of the selected symbol, or -1 for none. */
  private readonly selectedSymbolIndexState = signal(-1);
  readonly selectedSymbolIndex = this.selectedSymbolIndexState.asReadonly();
  private symbolDrag: SymbolDrag | null = null;

  private readonly pathsSubject = new Subject<void>();
  readonly pathsChanged: Observable<void> = this.pathsSubject.asObservable();
  private readonly labelsSubject = new Subject<void>();
  readonly labelsChanged: Observable<void> = this.labelsSubject.asObservable();
  private readonly activePathKindState = signal<PathKind>(DEFAULT_PATH_KIND);
  readonly activePathKind = this.activePathKindState.asReadonly();
  private readonly pathWidthState = signal(DEFAULT_PATH_WIDTH);
  readonly pathWidth = this.pathWidthState.asReadonly();
  private readonly selectedPathIndexState = signal(-1);
  readonly selectedPathIndex = this.selectedPathIndexState.asReadonly();
  private readonly draftPathState = signal<readonly Point[] | null>(null);
  readonly draftPath = this.draftPathState.asReadonly();
  private pathDrag: PathDrag | null = null;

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

  // ProjectHistory is not reactive, so these are refreshed by syncHistory() after each mutation.
  private readonly canUndoState = signal(false);
  private readonly canRedoState = signal(false);
  readonly canUndo = this.canUndoState.asReadonly();
  readonly canRedo = this.canRedoState.asReadonly();

  readonly statusText = computed(() => {
    const tool = this.activeTool();
    const size = this.brushRadius();
    if (tool.group === 'view') return tool.label;
    if (tool.group === 'symbol') {
      if (tool.id !== 'place-symbol') return tool.label;
      const label = symbolEntry(this.activeSymbolKind())?.label ?? this.activeSymbolKind();
      return `${tool.label}: ${label} · Scale ${String(this.symbolScale())}`;
    }
    if (tool.group === 'path') {
      if (tool.id !== 'draw-path') return tool.label;
      const label = pathEntry(this.activePathKind())?.label ?? this.activePathKind();
      return `${tool.label}: ${label} · Width ${String(this.pathWidth())}`;
    }
    const kind = tool.group === 'terrain' ? 'Terrain brush' : 'Biome brush';
    return `${kind}: ${tool.label} · Size ${size}`;
  });

  selectTool(id: ToolId): void {
    const tool = ALL_TOOLS.find((t) => t.id === id);
    if (!tool) return;
    // A tool switch ends a drag like a release, and finishes a draft unless Draw path stays active.
    this.endSymbolDrag();
    this.endPathDrag();
    if (tool.id !== 'draw-path' && this.draftPath()) this.finishPath();
    this.activeToolIdState.set(tool.id);
    if (tool.id !== 'select-symbol') this.setSelection(-1);
    if (tool.id !== 'select-path') this.setPathSelection(-1);
  }

  /** Draw path: appends a point inside the map to the draft, starting one if needed. */
  addPathPoint(p: Point): void {
    if (this.activeToolId() !== 'draw-path' || !isFinitePoint(p)) return;
    if (!isInsideMap(this.project, p)) return;
    const draft = this.draftPath();
    const point = { x: p.x, y: p.y };
    if (!draft) {
      if (this.project.paths.length >= MAX_PATHS) return;
      this.draftPathState.set([point]);
      this.pathsSubject.next();
      return;
    }
    if (draft.length >= MAX_PATH_POINTS) return;
    const last = draft[draft.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) <= PATH_MIN_POINT_SPACING_PX / this.viewScale()) return;
    this.draftPathState.set([...draft, point]);
    this.pathsSubject.next();
  }

  /** Ends the draft: a valid one becomes a path (one undo entry). Returns whether a draft existed. */
  finishPath(): boolean {
    const draft = this.draftPath();
    if (!draft) return false;
    this.draftPathState.set(null);
    const paths = this.project.paths;
    if (draft.length >= MIN_PATH_POINTS && paths.length < MAX_PATHS) {
      const path: PlacedPath = {
        kind: this.activePathKind(),
        width: this.pathWidth(),
        points: copyPoints(draft),
      };
      paths.push(path);
      this.history.push({ type: 'path-add', index: paths.length - 1, path });
      this.syncHistory();
    }
    this.pathsSubject.next();
    return true;
  }

  /** Discards the draft. Returns whether a draft existed. */
  cancelPath(): boolean {
    if (!this.draftPath()) return false;
    this.draftPathState.set(null);
    this.pathsSubject.next();
    return true;
  }

  /** Select path: drags a handle of the selected path, or selects the topmost path under the point. */
  selectPathAt(p: Point): void {
    if (this.activeToolId() !== 'select-path' || !isFinitePoint(p)) return;
    this.endPathDrag();
    const scale = this.viewScale();
    const start = { x: p.x, y: p.y };
    const selectedIndex = this.selectedPathIndex();
    const selected = this.project.paths[selectedIndex];
    if (selected) {
      const pointIndex = hitTestHandle(selected.points, p, scale);
      if (pointIndex >= 0) {
        this.pathDrag = { mode: 'point', index: selectedIndex, pointIndex, start, before: copyPath(selected) };
        return;
      }
    }
    const index = hitTestPath(this.project.paths, p, scale);
    this.setPathSelection(index);
    if (index < 0) return;
    const path = this.project.paths[index];
    // Selecting loads the path's style into the controls (no history entry).
    this.activePathKindState.set(path.kind);
    this.pathWidthState.set(normalizePathWidth(path.width, this.pathWidth()));
    this.pathDrag = { mode: 'whole', index, pointIndex: -1, start, before: copyPath(path) };
  }

  /** Moves the dragged control point or the whole path by the pointer delta, kept inside the map. */
  dragPath(p: Point): void {
    const drag = this.pathDrag;
    if (!drag || !isFinitePoint(p)) return;
    const path = this.project.paths[drag.index];
    if (!path) return;
    const dx = p.x - drag.start.x;
    const dy = p.y - drag.start.y;
    const before = drag.before.points;
    if (drag.mode === 'point') {
      const origin = before[drag.pointIndex];
      if (!origin || !path.points[drag.pointIndex]) return;
      path.points[drag.pointIndex] = clampToMap(this.project, { x: origin.x + dx, y: origin.y + dy });
    } else {
      const xs = before.map((q) => q.x);
      const ys = before.map((q) => q.y);
      const cx = Math.min(Math.max(dx, -Math.min(...xs)), this.project.width - Math.max(...xs));
      const cy = Math.min(Math.max(dy, -Math.min(...ys)), this.project.height - Math.max(...ys));
      path.points = before.map((q) => ({ x: q.x + cx, y: q.y + cy }));
    }
    this.pathsSubject.next();
  }

  /** Ends a path drag, committing one edit entry only if a point changed. */
  endPathDrag(): void {
    const drag = this.pathDrag;
    if (!drag) return;
    this.pathDrag = null;
    const path = this.project.paths[drag.index];
    if (!path || samePoints(path.points, drag.before.points)) return;
    this.history.push({ type: 'path-edit', index: drag.index, before: drag.before, after: copyPath(path) });
    this.syncHistory();
  }

  /** Erase path: removes the topmost path under the point as one undo entry. */
  erasePathAt(p: Point): void {
    if (this.activeToolId() !== 'erase-path' || !isFinitePoint(p)) return;
    const index = hitTestPath(this.project.paths, p, this.viewScale());
    if (index < 0) return;
    this.removePath(index);
  }

  /** Deletes the selected path while Select path is active. Returns whether it deleted one. */
  deleteSelectedPath(): boolean {
    if (this.activeToolId() !== 'select-path') return false;
    const index = this.selectedPathIndex();
    if (!this.project.paths[index]) return false;
    this.endPathDrag();
    this.selectedPathIndexState.set(-1);
    this.removePath(index);
    return true;
  }

  /** Sets the path kind default; under Select path it also restyles the selected path. */
  selectPathKind(kind: unknown): void {
    if (!isPathKind(kind)) return;
    this.endPathDrag();
    const changed = this.activePathKind() !== kind;
    this.activePathKindState.set(kind);
    this.applyPathStyle({ kind }, changed);
  }

  /** Sets the path width default; under Select path it also restyles the selected path. */
  setPathWidth(input: unknown): void {
    const width = normalizePathWidth(input, NaN);
    if (Number.isNaN(width)) return;
    this.endPathDrag();
    const changed = this.pathWidth() !== width;
    this.pathWidthState.set(width);
    this.applyPathStyle({ width }, changed);
  }

  private applyPathStyle(style: { kind?: PathKind; width?: number }, defaultChanged: boolean): void {
    const tool = this.activeToolId();
    if (tool === 'draw-path') {
      if (defaultChanged && this.draftPath()) this.pathsSubject.next();
      return;
    }
    if (tool !== 'select-path') return;
    const index = this.selectedPathIndex();
    const path = this.project.paths[index];
    if (!path) return;
    const kind = style.kind ?? path.kind;
    const width = style.width ?? path.width;
    if (kind === path.kind && width === path.width) return;
    const before = copyPath(path);
    const after: PlacedPath = { ...copyPath(path), kind, width };
    this.project.paths[index] = after;
    this.history.push({ type: 'path-edit', index, before, after });
    this.syncHistory();
    this.pathsSubject.next();
  }

  selectSymbolKind(kind: unknown): void {
    if (isSymbolKind(kind)) this.activeSymbolKindState.set(kind);
  }

  setSymbolScale(input: unknown): void {
    this.symbolScaleState.set(normalizeSymbolScale(input, this.symbolScale()));
  }

  /** Place symbol: appends one symbol of the active kind and scale at a point inside the map. */
  placeSymbol(p: Point): void {
    // isInsideMap also rejects non-finite coordinates; only a missing point needs a separate guard.
    if (this.activeToolId() !== 'place-symbol' || !p) return;
    const symbols = this.project.symbols;
    if (!isInsideMap(this.project, p) || symbols.length >= MAX_SYMBOLS) return;
    const symbol = { kind: this.activeSymbolKind(), x: p.x, y: p.y, scale: this.symbolScale() };
    symbols.push(symbol);
    this.history.push({ type: 'symbol-add', index: symbols.length - 1, symbol });
    this.syncHistory();
    this.symbolsSubject.next();
  }

  /** Select symbol: selects the topmost symbol under the point (or none) and starts a drag on a hit. */
  selectSymbolAt(p: Point): void {
    if (this.activeToolId() !== 'select-symbol' || !isFinitePoint(p)) return;
    this.endSymbolDrag();
    const index = hitTestSymbol(this.project.symbols, p);
    this.setSelection(index);
    if (index >= 0) {
      const s = this.project.symbols[index];
      this.symbolDrag = { index, start: { x: p.x, y: p.y }, origin: { x: s.x, y: s.y } };
    }
  }

  /** Moves the dragged symbol to its press-time centre plus the pointer delta, clamped to the map. */
  dragSymbol(p: Point): void {
    const drag = this.symbolDrag;
    if (!drag || !isFinitePoint(p)) return;
    const symbol = this.project.symbols[drag.index];
    if (!symbol) return;
    const next = clampToMap(this.project, {
      x: drag.origin.x + (p.x - drag.start.x),
      y: drag.origin.y + (p.y - drag.start.y),
    });
    symbol.x = next.x;
    symbol.y = next.y;
    this.symbolsSubject.next();
  }

  /** Ends a drag, committing one move entry only if the position changed. */
  endSymbolDrag(): void {
    const drag = this.symbolDrag;
    if (!drag) return;
    this.symbolDrag = null;
    const symbol = this.project.symbols[drag.index];
    if (!symbol || (symbol.x === drag.origin.x && symbol.y === drag.origin.y)) return;
    this.history.push({
      type: 'symbol-move',
      index: drag.index,
      from: drag.origin,
      to: { x: symbol.x, y: symbol.y },
    });
    this.syncHistory();
  }

  /** Erase symbol: removes the topmost symbol under the point as one undo entry. */
  eraseSymbolAt(p: Point): void {
    if (this.activeToolId() !== 'erase-symbol' || !isFinitePoint(p)) return;
    const index = hitTestSymbol(this.project.symbols, p);
    if (index < 0) return;
    this.removeSymbol(index);
  }

  /** Deletes the selected symbol while Select symbol is active. Returns whether it deleted one. */
  deleteSelectedSymbol(): boolean {
    if (this.activeToolId() !== 'select-symbol' || this.selectedSymbolIndex() < 0) return false;
    this.endSymbolDrag();
    const index = this.selectedSymbolIndex();
    this.selectedSymbolIndexState.set(-1);
    this.removeSymbol(index);
    return true;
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
    if (patch) this.history.push({ type: 'stroke', patch });
    this.recorder = null;
    this.strokeBrush = null;
    this.lastPoint = null;
    this.syncHistory();
  }

  undo(): void {
    this.prepareHistoryStep();
    this.applyEffect(this.history.undo(this.project));
    this.syncHistory();
  }

  redo(): void {
    this.prepareHistoryStep();
    this.applyEffect(this.history.redo(this.project));
    this.syncHistory();
  }

  /** Finishes a draft and ends every interaction before one undo or redo step. */
  private prepareHistoryStep(): void {
    if (this.draftPath()) this.finishPath();
    this.endStroke();
    this.endSymbolDrag();
    this.endPathDrag();
    this.setSelection(-1);
    this.setPathSelection(-1);
  }

  /** Replaces the map with a fresh default all-Sea map and a fresh undo history. */
  newProject(): void {
    this.replaceProject(createMapProject());
  }

  /** Installs an already validated project as-is, with a fresh undo history. */
  loadProject(project: MapProject): void {
    this.replaceProject(project);
  }

  private replaceProject(project: MapProject): void {
    // Drop an in-progress stroke without pushing it: its recorder is bound to the old project.
    this.recorder = null;
    this.strokeBrush = null;
    this.lastPoint = null;
    // Likewise drop a symbol drag and the selection silently; projectReplaced tells the canvas.
    this.symbolDrag = null;
    this.selectedSymbolIndexState.set(-1);
    // The path draft, drag and selection too, without pathsChanged.
    this.draftPathState.set(null);
    this.pathDrag = null;
    this.selectedPathIndexState.set(-1);
    this.projectState.set(project);
    this.history = new ProjectHistory();
    this.syncHistory();
    this.setPointer(null);
    this.resetView();
    this.projectReplacedSubject.next(project);
  }

  private paintSegment(from: Point, to: Point): void {
    if (!this.recorder || !this.strokeBrush) return;
    const indices = rasterizeSegment(this.project, from, to, this.strokeRadius);
    this.emit(this.recorder.paint(this.strokeBrush, indices));
  }

  private emit(rect: CellRect | null): void {
    if (rect) this.regionSubject.next(rect);
  }

  private applyEffect(effect: HistoryEffect): void {
    if (!effect) return;
    switch (effect.type) {
      case 'region':
        this.regionSubject.next(effect.rect);
        return;
      case 'symbols':
        this.symbolsSubject.next();
        return;
      case 'paths':
        this.pathsSubject.next();
        return;
      case 'labels':
        this.labelsSubject.next();
        return;
    }
  }

  /** Sets the path selection, emitting pathsChanged only if it changed. */
  private setPathSelection(index: number): void {
    if (this.selectedPathIndex() === index) return;
    this.selectedPathIndexState.set(index);
    this.pathsSubject.next();
  }

  private removePath(index: number): void {
    const [path] = this.project.paths.splice(index, 1);
    this.history.push({ type: 'path-delete', index, path });
    this.syncHistory();
    this.pathsSubject.next();
  }

  /** The view scale, or 1 when it is not a usable positive number. */
  private viewScale(): number {
    const scale = this.view().scale;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  /** Sets the selection, emitting symbolsChanged only if it changed. */
  private setSelection(index: number): void {
    if (this.selectedSymbolIndex() === index) return;
    this.selectedSymbolIndexState.set(index);
    this.symbolsSubject.next();
  }

  private removeSymbol(index: number): void {
    const [symbol] = this.project.symbols.splice(index, 1);
    this.history.push({ type: 'symbol-delete', index, symbol });
    this.syncHistory();
    this.symbolsSubject.next();
  }

  private syncHistory(): void {
    this.canUndoState.set(this.history.canUndo);
    this.canRedoState.set(this.history.canRedo);
  }

  private viewportCentre(): Point {
    return { x: this.viewportWidth / 2, y: this.viewportHeight / 2 };
  }
}
