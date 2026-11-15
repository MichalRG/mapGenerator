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
import { StrokeRecorder } from '../map/history';
import { createMapProject, type CellRect, type MapProject } from '../map/map-project';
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

function isFinitePoint(p: Point | null | undefined): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

/** Editor state for one map. No constructor dependencies, so specs can use `new EditorStore()`. */
@Injectable()
export class EditorStore {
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
    const kind = tool.group === 'terrain' ? 'Terrain brush' : 'Biome brush';
    return `${kind}: ${tool.label} · Size ${size}`;
  });

  selectTool(id: ToolId): void {
    const tool = ALL_TOOLS.find((t) => t.id === id);
    if (!tool) return;
    // A tool switch ends a drag like a release.
    this.endSymbolDrag();
    this.activeToolIdState.set(tool.id);
    if (tool.id !== 'select-symbol') this.setSelection(-1);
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
    this.endStroke();
    this.endSymbolDrag();
    this.setSelection(-1);
    this.applyEffect(this.history.undo(this.project));
    this.syncHistory();
  }

  redo(): void {
    this.endStroke();
    this.endSymbolDrag();
    this.setSelection(-1);
    this.applyEffect(this.history.redo(this.project));
    this.syncHistory();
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
    if (effect.type === 'region') this.regionSubject.next(effect.rect);
    else this.symbolsSubject.next();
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
