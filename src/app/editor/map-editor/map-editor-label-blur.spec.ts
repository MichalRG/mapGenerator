import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { Point } from '../../map/coordinates';
import type { PlacedLabel } from '../../map/labels';
import { EditorStore, type LabelEditing } from '../editor-store';
import { MapCanvas } from '../map-canvas/map-canvas';
import type { ToolId } from '../tools';
import { MapEditor } from './map-editor';

/**
 * S4b2b: the blur-before-press rule and the drag/commit ordering, with the real Properties field and
 * the real MapCanvas handlers in one mounted MapEditor. The canvas handlers are private and not wired
 * under jsdom, so they are called through a cast with plain pointer doubles. The default view has scale
 * 1 and a zero offset, so a pointer at (x, y) presses map point (x, y).
 *
 * Geometry: a 32 px serif label 'Port' is about 70 x 38 map units and 'Bay' about 53 x 38, centred on
 * their anchors, so presses at the anchors hit and (1800, 1800) is empty map.
 *
 * Every undo comes after the release (rule 7): no undo, redo or selectTool call runs while a drag is open.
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
}

function pointer(button: number, x: number, y: number, pointerId = 1) {
  return { button, clientX: x, clientY: y, pointerId, preventDefault: () => undefined };
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

function lab(text: string, x: number, y: number, extra: Partial<PlacedLabel> = {}): PlacedLabel {
  return {
    text,
    x,
    y,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...extra,
  };
}

describe('MapEditor blur-before-press for the label tools', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let ed: LabelEditing;
  let handlers: CanvasHandlers;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    ed = store as unknown as LabelEditing;
    const canvas = fixture.debugElement.query(By.directive(MapCanvas)).componentInstance as MapCanvas;
    handlers = canvas as unknown as CanvasHandlers;
    root = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const field = (): HTMLInputElement => {
    const found = root.querySelectorAll<HTMLInputElement>('aside.properties input#label-text');
    expect(found.length, 'one #label-text in the Properties panel').toBe(1);
    return found[0];
  };

  async function useTool(id: string): Promise<void> {
    store.selectTool(tid(id));
    await settle(fixture);
  }

  /** Seeds A 'Port' at (400, 400) and B 'Bay' at (1200, 1200), selects A under Select label and ends the select drag. */
  async function selectA(): Promise<void> {
    store.project.labels.push(lab('Port', 400, 400), lab('Bay', 1200, 1200));
    await useTool('select-label');
    ed.selectLabelAt(pt(400, 400));
    ed.endLabelDrag();
    expect(ed.selectedLabelIndex()).toBe(0);
    expect(store.canUndo()).toBe(false);
    await settle(fixture);
  }

  function typePending(value: string): HTMLInputElement {
    const input = field();
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.activeElement).toBe(input);
    return input;
  }

  function pressAndRelease(x: number, y: number): void {
    handlers.onPointerDown(pointer(0, x, y));
    handlers.onPointerEnd(pointer(0, x, y));
  }

  it('places the text just typed under Add label and leaves the field', async () => {
    await useTool('add-label');
    const input = typePending('Harbor');
    expect(ed.labelText()).toBe('New label');
    handlers.onPointerDown(pointer(0, 300, 300));
    handlers.onPointerEnd(pointer(0, 300, 300));
    expect(store.project.labels.length).toBe(1);
    expect(store.project.labels[0].text).toBe('Harbor');
    expect(ed.labelText()).toBe('Harbor');
    expect(document.activeElement).not.toBe(input);
  });

  it('commits the pending text to the previously selected label before selecting another one', async () => {
    await selectA();
    typePending('Alpha');
    pressAndRelease(1200, 1200);
    expect(store.project.labels[0].text).toBe('Alpha');
    expect(store.project.labels[1].text).toBe('Bay');
    expect(ed.selectedLabelIndex()).toBe(1);
    await settle(fixture);
    expect(field().value).toBe('Bay');
    store.undo();
    expect(store.project.labels[0].text).toBe('Port');
    expect(store.project.labels[1].text).toBe('Bay');
    expect(store.canUndo()).toBe(false);
  });

  it('commits the pending text to the selected label and then clears the selection for a press on empty map', async () => {
    await selectA();
    typePending('Alpha');
    pressAndRelease(1800, 1800);
    expect(store.project.labels[0].text).toBe('Alpha');
    expect(store.project.labels[1].text).toBe('Bay');
    expect(ed.selectedLabelIndex()).toBe(-1);
    store.undo();
    expect(store.project.labels[0].text).toBe('Port');
    expect(store.canUndo()).toBe(false);
  });

  it('commits the pending text before a drag starts, so the moves still drag the label and give two undo steps', async () => {
    await selectA();
    typePending('Alpha');
    handlers.onPointerDown(pointer(0, 400, 400));
    expect(store.project.labels[0].text).toBe('Alpha');
    expect(ed.selectedLabelIndex()).toBe(0);
    handlers.onPointerMove(pointer(0, 440, 430));
    expect(store.project.labels[0].x).toBe(440);
    expect(store.project.labels[0].y).toBe(430);
    handlers.onPointerMove(pointer(0, 460, 450));
    expect(store.project.labels[0].x).toBe(460);
    expect(store.project.labels[0].y).toBe(450);
    handlers.onPointerEnd(pointer(0, 460, 450));
    store.undo();
    expect(store.project.labels[0].x).toBe(400);
    expect(store.project.labels[0].y).toBe(400);
    expect(store.project.labels[0].text).toBe('Alpha');
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.project.labels[0].text).toBe('Port');
    expect(store.canUndo()).toBe(false);
  });

  it('records only the move step for the same press and drag without a pending edit', async () => {
    await selectA();
    await settle(fixture);
    handlers.onPointerDown(pointer(0, 400, 400));
    handlers.onPointerMove(pointer(0, 440, 430));
    handlers.onPointerEnd(pointer(0, 440, 430));
    expect(store.project.labels[0].x).toBe(440);
    store.undo();
    expect(store.project.labels[0].x).toBe(400);
    expect(store.project.labels[0].y).toBe(400);
    expect(store.project.labels[0].text).toBe('Port');
    expect(store.canUndo()).toBe(false);
  });

  it('keeps the move made so far as its own step when a keyboard commit lands in a held drag, and moves nothing afterwards', async () => {
    await selectA();
    handlers.onPointerDown(pointer(0, 400, 400));
    handlers.onPointerMove(pointer(0, 430, 420));
    expect(store.project.labels[0].x).toBe(430);
    expect(store.project.labels[0].y).toBe(420);
    const input = field();
    input.focus();
    input.value = 'Zed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(store.project.labels[0].text).toBe('Zed');
    expect(store.canUndo()).toBe(true);
    handlers.onPointerMove(pointer(0, 600, 600));
    expect(store.project.labels[0].x).toBe(430);
    expect(store.project.labels[0].y).toBe(420);
    handlers.onPointerEnd(pointer(0, 600, 600));
    expect(store.project.labels[0].x).toBe(430);
    expect(store.project.labels[0].y).toBe(420);
    store.undo();
    expect(store.project.labels[0].text).toBe('Port');
    expect(store.project.labels[0].x).toBe(430);
    expect(store.project.labels[0].y).toBe(420);
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.project.labels[0].x).toBe(400);
    expect(store.project.labels[0].y).toBe(400);
    expect(store.canUndo()).toBe(false);
  });
});
