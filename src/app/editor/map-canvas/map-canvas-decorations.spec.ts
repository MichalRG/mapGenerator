import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen } from '../../map/coordinates';
import { compassLayout, setProjectBorderFrame, setProjectCompassRose } from '../../map/map-decorations';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type MapDecorationsChoice } from '../editor-store';
import type { ToolId } from '../tools';
import { MapCanvas } from './map-canvas';

/**
 * Under jsdom the 2D context is null, so MapCanvas builds no layers and the pixels of the frame and
 * compass cannot be checked here (the browser check covers them, with the layer order). These specs pin
 * what jsdom can show: a toggle redraws through the shared routine and never throws, not even
 * asynchronously, while a canvas is mounted, after a project replacement and after it is torn down.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/** RxJS 7 reports a throwing subscriber on a later macrotask; the run fails on any unhandled error. */
const nextMacrotask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const tid = (id: string): ToolId => id as unknown as ToolId;

interface RedrawSurface {
  redrawWholeMap(): void;
}

describe('MapCanvas with the border frame and compass rose (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let choice: MapDecorationsChoice;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    choice = store as unknown as MapDecorationsChoice;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toggles both decorations on and off without throwing, synchronously or on a later tick', async () => {
    for (const on of [true, false]) {
      expect(() => choice.setBorderFrame(on), `frame ${on}`).not.toThrow();
      expect(() => choice.setCompassRose(on), `compass ${on}`).not.toThrow();
      expect(choice.borderFrame()).toBe(on);
      expect(choice.compassRose()).toBe(on);
    }
    await nextMacrotask();
    await settle(fixture);
  });

  it('redraws the whole map through the shared routine once for each accepted toggle', () => {
    const redraw = vi.spyOn(fixture.componentInstance as unknown as RedrawSurface, 'redrawWholeMap');
    choice.setBorderFrame(true);
    expect(redraw).toHaveBeenCalledTimes(1);
    choice.setCompassRose(true);
    expect(redraw).toHaveBeenCalledTimes(2);
    choice.setBorderFrame(false);
    expect(redraw).toHaveBeenCalledTimes(3);
  });

  it('does not redraw for a rejected toggle', () => {
    const redraw = vi.spyOn(fixture.componentInstance as unknown as RedrawSurface, 'redrawWholeMap');
    expect(choice.setBorderFrame('yes')).toBe(false);
    expect(choice.setCompassRose(false)).toBe(false);
    expect(redraw).not.toHaveBeenCalled();
  });

  it('moves the compass using map coordinates and commits only on pointer release', () => {
    const canvas = fixture.componentInstance as unknown as {
      onPointerDown(event: PointerEvent): void;
      onPointerMove(event: PointerEvent): void;
      onPointerEnd(event: PointerEvent): void;
    };
    const project = createMapProject({ width: 400, height: 300 });
    store.loadProject(project);
    store.setCompassRose(true);
    store.selectTool('pan');
    store.setMovingCompass(true);
    const compass = compassLayout(project, false)!;
    const start = mapToScreen(store.view(), { x: compass.centerX, y: compass.centerY });
    const end = mapToScreen(store.view(), { x: 120, y: 80 });
    const pointer = (type: string, point: { x: number; y: number }) => ({
      type, clientX: point.x, clientY: point.y, button: 0, buttons: 1, pointerId: 1, isPrimary: true,
    }) as PointerEvent;
    canvas.onPointerDown(pointer('pointerdown', start));
    canvas.onPointerMove(pointer('pointermove', end));
    expect(project.settings.compassPosition).toBeUndefined();
    canvas.onPointerEnd(pointer('pointercancel', end));
    expect(project.settings.compassPosition).toBeUndefined();
    canvas.onPointerDown(pointer('pointerdown', start));
    canvas.onPointerEnd(pointer('pointerup', end));
    expect(project.settings.compassPosition).toEqual({ x: 120, y: 80 });
    expect(store.movingCompass()).toBe(false);
  });

  it('toggles while a path draft is open and while a symbol is selected without throwing', async () => {
    store.selectTool(tid('draw-path'));
    store.addPathPoint({ x: 100, y: 100 });
    store.addPathPoint({ x: 300, y: 200 });
    expect(() => choice.setBorderFrame(true)).not.toThrow();
    await nextMacrotask();
    await settle(fixture);
    expect(choice.borderFrame()).toBe(true);

    store.cancelPath();
    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 200, y: 200 });
    store.selectTool(tid('select-symbol'));
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
    expect(() => choice.setCompassRose(true)).not.toThrow();
    await nextMacrotask();
    await settle(fixture);
    expect(store.selectedSymbolIndex()).toBe(0);
  });

  it('replaces the project with and without decorations without throwing, and without an extra toggle redraw', async () => {
    const redraw = vi.spyOn(fixture.componentInstance as unknown as RedrawSurface, 'redrawWholeMap');
    const decorated = createMapProject({ width: 256, height: 256 });
    setProjectBorderFrame(decorated, true);
    setProjectCompassRose(decorated, true);
    expect(() => store.loadProject(decorated)).not.toThrow();
    expect(choice.borderFrame()).toBe(true);
    expect(choice.compassRose()).toBe(true);
    // One redraw for the replacement itself; a resync is not a toggle.
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(() => store.newProject()).not.toThrow();
    expect(choice.borderFrame()).toBe(false);
    expect(redraw).toHaveBeenCalledTimes(2);
    await nextMacrotask();
    await settle(fixture);
  });

  it('still toggles after a project replacement and after the canvas is destroyed', async () => {
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    expect(() => choice.setBorderFrame(true)).not.toThrow();
    fixture.destroy();
    expect(() => choice.setBorderFrame(false)).not.toThrow();
    expect(() => choice.setCompassRose(true)).not.toThrow();
    expect(choice.borderFrame()).toBe(false);
    expect(choice.compassRose()).toBe(true);
    await nextMacrotask();
  });
});
