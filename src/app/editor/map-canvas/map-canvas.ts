import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import Konva from 'konva/lib/Core';
import { Image as KonvaImage } from 'konva/lib/shapes/Image';
import { ZOOM_STEP, screenToMap, type Point } from '../../map/coordinates';
import type { CellRect } from '../../map/map-project';
import { renderCells } from '../../map/raster-renderer';
import { EditorStore } from '../editor-store';
import { isTypingTarget } from '../shortcuts';

type Stage = InstanceType<typeof Konva.Stage>;

function isSpace(e: KeyboardEvent): boolean {
  return e.key === ' ' || e.code === 'Space';
}

// Space activates a focused button on keyup. Cancelling it would break keyboard activation,
// and treating it as the pan modifier would re-fire the button after a Space+drag.
function isSpaceActivated(target: EventTarget | null): boolean {
  if (typeof target !== 'object' || target === null) return false;
  const el = target as { tagName?: unknown; getAttribute?: unknown };
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
  return typeof el.getAttribute === 'function' && (target as Element).getAttribute('role') === 'button';
}

@Component({
  selector: 'app-map-canvas',
  templateUrl: './map-canvas.html',
  styleUrl: './map-canvas.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'onKeyup($event)',
    '(window:blur)': 'onBlur()',
  },
})
export class MapCanvas {
  private readonly store = inject(EditorStore);
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');

  readonly unsupported = signal(false);
  private readonly ready = signal(false);

  private stage: Stage | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private subscription: Subscription | null = null;
  private readonly removers: (() => void)[] = [];
  private destroyed = false;

  private spaceHeld = false;
  private panning = false;
  private stroking = false;
  private lastScreen: Point | null = null;
  // Only the pointer that started a pan or stroke drives it; other pointers (multi-touch, pen + mouse) are ignored.
  private activePointerId: number | null = null;

  constructor() {
    afterNextRender(() => this.init());

    effect(() => {
      const view = this.store.view();
      if (!this.ready() || !this.stage) return;
      this.stage.position({ x: view.x, y: view.y });
      this.stage.scale({ x: view.scale, y: view.scale });
      this.stage.batchDraw();
    });

    inject(DestroyRef).onDestroy(() => this.teardown());
  }

  onKeydown(e: KeyboardEvent): void {
    if (!isSpace(e) || isTypingTarget(e.target) || isSpaceActivated(e.target)) return;
    this.spaceHeld = true;
    e.preventDefault();
  }

  onKeyup(e: KeyboardEvent): void {
    if (isSpace(e)) this.spaceHeld = false;
  }

  onBlur(): void {
    this.spaceHeld = false;
    this.stopInteraction();
  }

  private init(): void {
    if (this.destroyed) return;
    // Under jsdom there is no 2D context and the Konva.Stage constructor throws, so probe first.
    const probe = document.createElement('canvas').getContext('2d');
    if (!probe) {
      this.unsupported.set(true);
      return;
    }
    const host = this.container().nativeElement;
    const project = this.store.project;

    const offscreen = document.createElement('canvas');
    offscreen.width = project.columns;
    offscreen.height = project.rows;
    const ctx = offscreen.getContext('2d');
    if (!ctx) {
      this.unsupported.set(true);
      return;
    }
    const imageData = ctx.createImageData(project.columns, project.rows);
    renderCells(project, imageData);
    ctx.putImageData(imageData, 0, 0);

    const stage = new Konva.Stage({
      container: host,
      width: host.clientWidth,
      height: host.clientHeight,
    });
    const layer = new Konva.Layer({ imageSmoothingEnabled: false, listening: false });
    layer.add(
      new KonvaImage({ image: offscreen, width: project.width, height: project.height }),
    );
    stage.add(layer);
    this.stage = stage;

    this.subscription = this.store.regionChanged.subscribe((rect: CellRect) => {
      renderCells(project, imageData, rect);
      ctx.putImageData(
        imageData,
        0,
        0,
        rect.minCol,
        rect.minRow,
        rect.maxCol - rect.minCol + 1,
        rect.maxRow - rect.minRow + 1,
      );
      layer.batchDraw();
    });

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        stage.size({ width: host.clientWidth, height: host.clientHeight });
        this.store.setViewportSize(host.clientWidth, host.clientHeight);
      });
      this.resizeObserver.observe(host);
    }

    this.listen(host, 'wheel', (e) => this.onWheel(e as WheelEvent), { passive: false });
    this.listen(host, 'mousedown', (e) => {
      if ((e as MouseEvent).button === 1) e.preventDefault();
    });
    this.listen(host, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.listen(host, 'pointermove', (e) => this.onPointerMove(e as PointerEvent));
    this.listen(host, 'pointerup', (e) => this.onPointerEnd(e as PointerEvent));
    this.listen(host, 'pointercancel', (e) => this.onPointerEnd(e as PointerEvent));
    this.listen(host, 'pointerleave', (e) => {
      this.onPointerEnd(e as PointerEvent);
      this.store.setPointer(null);
    });

    this.store.setViewportSize(host.clientWidth, host.clientHeight);
    this.store.resetView();
    this.ready.set(true);
  }

  private listen(
    target: HTMLElement,
    type: string,
    handler: (e: Event) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.removers.push(() => target.removeEventListener(type, handler, options));
  }

  private localPoint(e: MouseEvent): Point | null {
    const rect = this.container().nativeElement.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return;
    const p = this.localPoint(e);
    if (!p) return;
    this.store.zoomAt(p, e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP);
  }

  private isOtherPointer(e: PointerEvent): boolean {
    return this.activePointerId !== null && e.pointerId !== this.activePointerId;
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.button === 1) e.preventDefault();
    if (this.isOtherPointer(e)) return;
    const p = this.localPoint(e);
    if (!p) return;
    if (e.button === 1 || (e.button === 0 && (this.spaceHeld || this.store.activeToolId() === 'pan'))) {
      this.stopInteraction();
      this.panning = true;
      this.lastScreen = p;
      this.activePointerId = e.pointerId;
      return;
    }
    if (e.button !== 0) return;
    this.stopInteraction();
    this.stroking = true;
    this.activePointerId = e.pointerId;
    this.store.beginStroke(screenToMap(this.store.view(), p));
  }

  private onPointerEnd(e: PointerEvent): void {
    if (!this.isOtherPointer(e)) this.stopInteraction();
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.isOtherPointer(e)) return;
    const p = this.localPoint(e);
    if (!p) return;
    if (this.panning && this.lastScreen) {
      this.store.panBy(p.x - this.lastScreen.x, p.y - this.lastScreen.y);
      this.lastScreen = p;
    }
    const mapPoint = screenToMap(this.store.view(), p);
    this.store.setPointer(mapPoint);
    if (this.stroking) this.store.extendStroke(mapPoint);
  }

  private stopInteraction(): void {
    this.panning = false;
    this.lastScreen = null;
    this.activePointerId = null;
    if (this.stroking) {
      this.stroking = false;
      this.store.endStroke();
    }
  }

  private teardown(): void {
    this.destroyed = true;
    for (const remove of this.removers) remove();
    this.removers.length = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.stage?.destroy();
    this.stage = null;
  }
}
