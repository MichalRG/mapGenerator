import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore, type ExportDialogState } from '../editor-store';
import { MapCanvas } from './map-canvas';

/**
 * While the Export dialog is open the canvas ignores input (P1 EXPORT X1, AC7): no Space pan hold, no
 * wheel zoom and no pointer press. Pointer and wheel handlers are attached only when a 2D context exists,
 * so, like map-canvas-space.spec.ts, these specs call the private handlers with minimal event doubles.
 * Each case is anchored: the same input works once the dialog is closed again.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

interface CanvasHandlers {
  onPointerDown(e: unknown): void;
  onPointerMove(e: unknown): void;
  onPointerEnd(e: unknown): void;
  onWheel(e: unknown): void;
}

function pointer(button: number, x: number, y: number, pointerId = 1): Record<string, unknown> {
  return { button, clientX: x, clientY: y, pointerId, preventDefault: () => undefined };
}

function wheel(deltaY: number, x: number, y: number): Record<string, unknown> {
  return { deltaY, ctrlKey: true, clientX: x, clientY: y, preventDefault: () => undefined };
}

function space(type: 'keydown' | 'keyup'): KeyboardEvent {
  return new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true });
}

describe('MapCanvas with editor panels open', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let ex: ExportDialogState;
  let handlers: CanvasHandlers;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    ex = store as unknown as ExportDialogState;
    handlers = fixture.componentInstance as unknown as CanvasHandlers;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const anyPainted = (): boolean => store.project.terrain.some((v: number) => v !== 0) || store.project.biome.some((v: number) => v !== 0);

  it('does not arm a Space pan hold on keydown, and arms it again once the dialog is closed', () => {
    ex.openExportDialog();
    const blocked = space('keydown');
    document.body.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(false);
    document.body.dispatchEvent(space('keyup'));
    ex.closeExportDialog();
    const armed = space('keydown');
    document.body.dispatchEvent(armed);
    expect(armed.defaultPrevented).toBe(true);
    document.body.dispatchEvent(space('keyup'));
  });

  it('does not paint on a pointer press, and paints once the dialog is closed', () => {
    ex.openExportDialog();
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerMove(pointer(0, 120, 110));
    handlers.onPointerEnd(pointer(0, 120, 110));
    expect(anyPainted()).toBe(false);
    expect(store.canUndo()).toBe(false);

    ex.closeExportDialog();
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerEnd(pointer(0, 100, 100));
    expect(anyPainted()).toBe(true);
    expect(store.canUndo()).toBe(true);
  });

  it('does not zoom on the wheel, and zooms once the dialog is closed', () => {
    const before = store.view().scale;
    ex.openExportDialog();
    handlers.onWheel(wheel(-100, 100, 100));
    expect(store.view().scale).toBe(before);

    ex.closeExportDialog();
    handlers.onWheel(wheel(-100, 100, 100));
    expect(store.view().scale).toBeGreaterThan(before);
  });
  it('pans and zooms without painting while reviewing a generated map', () => {
    store.openGenerateDialog();
    const before = store.view();
    handlers.onPointerDown(pointer(0, 100, 100));
    handlers.onPointerMove(pointer(0, 130, 120));
    handlers.onPointerEnd(pointer(0, 130, 120));
    expect(store.view().x).toBe(before.x + 30);
    expect(store.view().y).toBe(before.y + 20);
    expect(anyPainted()).toBe(false);
    expect(store.canUndo()).toBe(false);
    handlers.onWheel(wheel(-100, 100, 100));
    expect(store.view().scale).toBeGreaterThan(before.scale);
  });

});
