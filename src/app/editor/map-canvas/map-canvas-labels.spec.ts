import { ComponentFixture, TestBed } from '@angular/core/testing';
import { screenToMap, type Point } from '../../map/coordinates';
import type { PlacedLabel } from '../../map/labels';
import { clampToMap } from '../../map/symbols';
import { EditorStore, type LabelEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { MapCanvas } from './map-canvas';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/**
 * Pointer handlers are attached to the container only when a 2D context exists, so they are not wired
 * under jsdom. They are private, so these specs call them by name with minimal event doubles, as
 * map-canvas-paths.spec does. The container reports a zero bounding rect under jsdom, so a pointer at
 * (clientX, clientY) is at that same point in local screen space; the default view has scale 1 and a
 * zero offset, so it is also the map point. The Konva label layer itself cannot be built under jsdom
 * and is covered by the manual browser check only.
 *
 * A 32 px serif label 'Port' is about 70 x 38 map units, centred on its anchor, so a press at the
 * anchor always hits. No undo, redo or selectTool call is made while a drag is open.
 */
interface CanvasHandlers {
  onPointerDown(e: unknown): void;
  onPointerMove(e: unknown): void;
  onPointerEnd(e: unknown): void;
  onBlur(): void;
  onDoubleClick(e: unknown): void;
}

function pointer(button: number, x: number, y: number, pointerId = 1) {
  return { button, clientX: x, clientY: y, pointerId, preventDefault: () => undefined };
}

function dblclick(button: number, x = 300, y = 300) {
  return { button, clientX: x, clientY: y, detail: 2, preventDefault: () => undefined };
}

function spaceKey(type: 'keydown' | 'keyup'): void {
  document.body.dispatchEvent(
    new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
  );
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

describe('MapCanvas label tool routing (jsdom, no 2D context)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let ed: LabelEditing;
  let canvas: MapCanvas;
  let handlers: CanvasHandlers;
  const added: HTMLElement[] = [];

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    canvas = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    ed = store as unknown as LabelEditing;
    handlers = canvas as unknown as CanvasHandlers;
    await settle(fixture);
  });

  afterEach(() => {
    // A held Space would leak into the next spec through the document listeners.
    spaceKey('keyup');
    for (const el of added.splice(0)) el.remove();
    vi.restoreAllMocks();
  });

  function attach<T extends HTMLElement>(el: T): T {
    document.body.appendChild(el);
    added.push(el);
    return el;
  }

  function seed(...labels: PlacedLabel[]): void {
    store.project.labels.push(...labels.map((l) => ({ ...l })));
  }

  function listed(): PlacedLabel[] {
    return JSON.parse(JSON.stringify(store.project.labels)) as PlacedLabel[];
  }

  function use(id: string): void {
    store.selectTool(tid(id));
  }

  function focusedInput(): HTMLInputElement {
    const input = attach(document.createElement('input'));
    input.type = 'text';
    input.focus();
    expect(document.activeElement).toBe(input);
    return input;
  }

  describe('Add label', () => {
    it('places one label at the map point of a primary press with the current text, as one undo step, and does not select it', () => {
      store.panBy(100, 50);
      use('add-label');
      const place = vi.spyOn(ed, 'placeLabel');
      handlers.onPointerDown(pointer(0, 300, 250));
      expect(place).toHaveBeenCalledTimes(1);
      expect(place).toHaveBeenCalledWith({ x: 200, y: 200 });
      expect(listed()).toEqual([lab('New label', 200, 200)]);
      expect(ed.selectedLabelIndex()).toBe(-1);
      expect(store.canUndo()).toBe(true);
      handlers.onPointerEnd(pointer(0, 300, 250));
      store.undo();
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('converts the press through screenToMap for a zoomed and panned view', () => {
      store.panBy(37, -12);
      store.zoomAt({ x: 10, y: 10 }, 2);
      const view = store.view();
      use('add-label');
      handlers.onPointerDown(pointer(0, 400, 300));
      const expected = screenToMap(view, { x: 400, y: 300 });
      expect(store.project.labels.length).toBe(1);
      expect(store.project.labels[0].x).toBeCloseTo(expected.x, 9);
      expect(store.project.labels[0].y).toBeCloseTo(expected.y, 9);
    });

    it('places the label with the current style', () => {
      use('add-label');
      ed.setLabelText('Harbor');
      ed.setLabelSize(48);
      ed.setLabelFont('sans');
      ed.setLabelBold(true);
      ed.setLabelItalic(true);
      ed.setLabelColor('red');
      ed.setLabelHalo(false);
      ed.setLabelLetterSpacing(5);
      handlers.onPointerDown(pointer(0, 300, 300));
      expect(listed()).toEqual([
        lab('Harbor', 300, 300, {
          size: 48,
          font: 'sans',
          bold: true,
          italic: true,
          color: 'red',
          halo: false,
          letterSpacing: 5,
        }),
      ]);
    });

    it('adds no further label or step for pointer moves and the release', () => {
      use('add-label');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerMove(pointer(0, 340, 320));
      handlers.onPointerMove(pointer(0, 380, 340));
      handlers.onPointerEnd(pointer(0, 380, 340));
      expect(listed()).toEqual([lab('New label', 300, 300)]);
      store.undo();
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores presses outside the map, and still places a following press inside it', () => {
      use('add-label');
      handlers.onPointerDown(pointer(0, -50, -50));
      handlers.onPointerEnd(pointer(0, -50, -50));
      handlers.onPointerDown(pointer(0, store.project.width + 10, 100));
      handlers.onPointerEnd(pointer(0, store.project.width + 10, 100));
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(false);
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      expect(store.project.labels.length).toBe(1);
    });

    it('places nothing and records the reason for an unusable text', () => {
      use('add-label');
      ed.setLabelText('   ');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      expect(store.project.labels).toEqual([]);
      expect(ed.labelMessage()).toBe('Label not placed: enter a label text first.');
    });
  });

  describe('Select label', () => {
    it('selects the label under the press and loads its values into the controls', () => {
      seed(lab('Port', 500, 500, { size: 48, font: 'sans', bold: true, color: 'red' }));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      expect(ed.selectedLabelIndex()).toBe(0);
      expect(ed.labelText()).toBe('Port');
      expect(ed.labelSize()).toBe(48);
      expect(ed.labelFont()).toBe('sans');
      expect(ed.labelBold()).toBe(true);
      expect(ed.labelColor()).toBe('red');
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(store.canUndo()).toBe(false);
    });

    it('selects the topmost of overlapping labels', () => {
      seed(lab('Under', 500, 500), lab('Over', 500, 500));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      expect(ed.selectedLabelIndex()).toBe(1);
      handlers.onPointerEnd(pointer(0, 500, 500));
    });

    it('moves the selected label by the pointer delta and ends the drag as exactly one undo step at the release', () => {
      seed(lab('Port', 500, 500));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerMove(pointer(0, 540, 520));
      expect(store.project.labels[0].x).toBe(540);
      expect(store.project.labels[0].y).toBe(520);
      handlers.onPointerMove(pointer(0, 560, 530));
      expect(store.project.labels[0].x).toBe(560);
      expect(store.project.labels[0].y).toBe(530);
      handlers.onPointerEnd(pointer(0, 560, 530));
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.labels[0].x).toBe(500);
      expect(store.project.labels[0].y).toBe(500);
      expect(store.canUndo()).toBe(false);
    });

    it('clamps the dragged label into the map', () => {
      seed(lab('Port', 500, 500));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerMove(pointer(0, -900, -900));
      const low = clampToMap(store.project, pt(-400, -400));
      expect(store.project.labels[0].x).toBe(low.x);
      expect(store.project.labels[0].y).toBe(low.y);
      handlers.onPointerMove(pointer(0, store.project.width + 900, store.project.height + 900));
      expect(store.project.labels[0].x).toBe(store.project.width);
      expect(store.project.labels[0].y).toBe(store.project.height);
      handlers.onPointerEnd(pointer(0, 0, 0));
    });

    it('adds no undo step for a press and release without movement', () => {
      seed(lab('Port', 500, 500));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(ed.selectedLabelIndex()).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('clears the selection with a press on empty map', () => {
      seed(lab('Port', 500, 500));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(ed.selectedLabelIndex()).toBe(0);
      handlers.onPointerDown(pointer(0, 1500, 1500));
      handlers.onPointerEnd(pointer(0, 1500, 1500));
      expect(ed.selectedLabelIndex()).toBe(-1);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('drag termination', () => {
    function startDrag(): void {
      seed(lab('Port', 500, 500));
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerMove(pointer(0, 540, 520));
      expect(ed.selectedLabelIndex()).toBe(0);
      expect(store.project.labels[0].x).toBe(540);
    }

    function expectEnded(): void {
      handlers.onPointerMove(pointer(0, 700, 700));
      expect(store.project.labels[0].x).toBe(540);
      expect(store.project.labels[0].y).toBe(520);
    }

    it('ends the drag as one undo step on pointercancel and moves nothing afterwards', () => {
      startDrag();
      handlers.onPointerEnd({ ...pointer(0, 540, 520), type: 'pointercancel' });
      expect(store.canUndo()).toBe(true);
      expectEnded();
      handlers.onPointerEnd(pointer(0, 700, 700));
      store.undo();
      expect(store.project.labels[0].x).toBe(500);
      expect(store.canUndo()).toBe(false);
    });

    it('ends the drag as one undo step on pointerleave and moves nothing afterwards', () => {
      startDrag();
      handlers.onPointerEnd({ ...pointer(0, 540, 520), type: 'pointerleave' });
      expect(store.canUndo()).toBe(true);
      expectEnded();
      handlers.onPointerEnd(pointer(0, 700, 700));
      store.undo();
      expect(store.project.labels[0].x).toBe(500);
      expect(store.canUndo()).toBe(false);
    });

    it('ends the drag as one undo step on window blur and moves nothing afterwards', () => {
      startDrag();
      handlers.onBlur();
      expect(store.canUndo()).toBe(true);
      expectEnded();
      handlers.onPointerEnd(pointer(0, 700, 700));
      store.undo();
      expect(store.project.labels[0].x).toBe(500);
      expect(store.canUndo()).toBe(false);
    });

    it('drops the drag silently when the project is replaced and moves no label afterwards', () => {
      startDrag();
      store.newProject();
      expect(store.canUndo()).toBe(false);
      expect(store.project.labels).toEqual([]);
      seed(lab('Fresh', 500, 500));
      handlers.onPointerMove(pointer(0, 700, 700));
      expect(store.project.labels[0].x).toBe(500);
      expect(store.project.labels[0].y).toBe(500);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('Erase label', () => {
    it('removes the topmost label under the press as one undo step', () => {
      seed(lab('Under', 500, 500), lab('Over', 500, 500));
      use('erase-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(listed().map((l) => l.text)).toEqual(['Under']);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(listed().map((l) => l.text)).toEqual(['Under', 'Over']);
      expect(store.canUndo()).toBe(false);
    });

    it('removes nothing and adds no step for a press on empty map, then erases a label with the next press', () => {
      seed(lab('Port', 500, 500));
      use('erase-label');
      handlers.onPointerDown(pointer(0, 1500, 1500));
      handlers.onPointerEnd(pointer(0, 1500, 1500));
      expect(store.project.labels.length).toBe(1);
      expect(store.canUndo()).toBe(false);
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(store.project.labels.length).toBe(0);
    });
  });

  describe('SpacePan precedence', () => {
    it('calls no label operation for a press while Space is held, and pans instead', () => {
      seed(lab('Port', 500, 500));
      const place = vi.spyOn(ed, 'placeLabel');
      const select = vi.spyOn(ed, 'selectLabelAt');
      const erase = vi.spyOn(ed, 'eraseLabelAt');
      spaceKey('keydown');
      for (const id of ['add-label', 'select-label', 'erase-label']) {
        use(id);
        handlers.onPointerDown(pointer(0, 500, 500));
        handlers.onPointerMove(pointer(0, 520, 540));
        handlers.onPointerEnd(pointer(0, 520, 540));
      }
      expect(place).not.toHaveBeenCalled();
      expect(select).not.toHaveBeenCalled();
      expect(erase).not.toHaveBeenCalled();
      expect(listed()).toEqual([lab('Port', 500, 500)]);
      expect(ed.selectedLabelIndex()).toBe(-1);
      expect(store.view().x).not.toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('calls no label operation for a middle-button press', () => {
      seed(lab('Port', 500, 500));
      const place = vi.spyOn(ed, 'placeLabel');
      const select = vi.spyOn(ed, 'selectLabelAt');
      const erase = vi.spyOn(ed, 'eraseLabelAt');
      for (const id of ['add-label', 'select-label', 'erase-label']) {
        use(id);
        handlers.onPointerDown(pointer(1, 500, 500));
        handlers.onPointerEnd(pointer(1, 500, 500));
      }
      expect(place).not.toHaveBeenCalled();
      expect(select).not.toHaveBeenCalled();
      expect(erase).not.toHaveBeenCalled();
      expect(listed()).toEqual([lab('Port', 500, 500)]);
      expect(ed.selectedLabelIndex()).toBe(-1);
    });

    it('calls no label operation for a press under the Pan tool', () => {
      seed(lab('Port', 500, 500));
      const place = vi.spyOn(ed, 'placeLabel');
      const select = vi.spyOn(ed, 'selectLabelAt');
      const erase = vi.spyOn(ed, 'eraseLabelAt');
      use('pan');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerMove(pointer(0, 520, 540));
      handlers.onPointerEnd(pointer(0, 520, 540));
      expect(place).not.toHaveBeenCalled();
      expect(select).not.toHaveBeenCalled();
      expect(erase).not.toHaveBeenCalled();
      expect(store.view().x).toBe(20);
    });

    it('changes nothing for a button 2 press under a label tool, and routes the next primary press', () => {
      use('add-label');
      handlers.onPointerDown(pointer(2, 300, 300));
      handlers.onPointerEnd(pointer(2, 300, 300));
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(false);
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      expect(store.project.labels.length).toBe(1);
    });
  });

  describe('which presses blur the focused typing field', () => {
    it('blurs a focused typing field on a primary paint press', () => {
      const input = focusedInput();
      const blurred = vi.fn();
      input.addEventListener('blur', blurred);
      use('add-label');
      handlers.onPointerDown(pointer(0, 300, 300));
      expect(blurred).toHaveBeenCalledTimes(1);
      expect(document.activeElement).not.toBe(input);
    });

    it('blurs a focused typing field on a middle-button press that pans', () => {
      const input = focusedInput();
      handlers.onPointerDown(pointer(1, 300, 300));
      expect(document.activeElement).not.toBe(input);
    });

    it('blurs a focused typing field on a press that Space turns into a pan', () => {
      const input = focusedInput();
      spaceKey('keydown');
      handlers.onPointerDown(pointer(0, 300, 300));
      expect(document.activeElement).not.toBe(input);
    });

    it('does not blur the field for a button 2 press, but blurs it for the next primary press', () => {
      const input = focusedInput();
      handlers.onPointerDown(pointer(2, 300, 300));
      expect(document.activeElement).toBe(input);
      handlers.onPointerEnd(pointer(2, 300, 300));
      handlers.onPointerDown(pointer(0, 300, 300));
      expect(document.activeElement).not.toBe(input);
    });

    it('does not blur the field for a press from a second pointer while another pointer is active', () => {
      use('add-label');
      handlers.onPointerDown(pointer(0, 300, 300, 1));
      const input = focusedInput();
      handlers.onPointerDown(pointer(0, 400, 400, 2));
      expect(document.activeElement).toBe(input);
      expect(store.project.labels.length).toBe(1);
      handlers.onPointerEnd(pointer(0, 300, 300, 1));
      handlers.onPointerDown(pointer(0, 500, 500, 1));
      expect(document.activeElement).not.toBe(input);
    });

    it('does not blur the field for a press with a non-finite local point, but blurs it for the next valid press', () => {
      const input = focusedInput();
      handlers.onPointerDown(pointer(0, Number.NaN, 300));
      expect(document.activeElement).toBe(input);
      handlers.onPointerDown(pointer(0, 300, 300));
      expect(document.activeElement).not.toBe(input);
    });

    it('leaves a focused button alone on a paint press, and blurs a typing field focused afterwards', () => {
      const button = attach(document.createElement('button'));
      button.type = 'button';
      button.textContent = 'Land';
      button.focus();
      expect(document.activeElement).toBe(button);
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      expect(document.activeElement).toBe(button);
      const input = focusedInput();
      handlers.onPointerDown(pointer(0, 300, 300));
      expect(document.activeElement).not.toBe(input);
    });
  });

  describe('no in-canvas text editing', () => {
    it('leaves labels, selection and history alone for a double-click under every label tool', () => {
      seed(lab('Port', 500, 500));
      for (const id of ['add-label', 'select-label', 'erase-label']) {
        use(id);
        handlers.onDoubleClick(dblclick(0, 500, 500));
        handlers.onDoubleClick(dblclick(2, 500, 500));
      }
      use('select-label');
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      handlers.onDoubleClick(dblclick(0, 500, 500));
      expect(listed()).toEqual([lab('Port', 500, 500)]);
      expect(ed.selectedLabelIndex()).toBe(0);
      expect(store.canUndo()).toBe(false);
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelectorAll('[contenteditable="true"], input, textarea').length).toBe(0);
      expect(root.querySelector('canvas')?.isContentEditable ?? false).toBe(false);
    });
  });

  describe('jsdom without a 2D context', () => {
    it('builds no Konva objects and throws nothing on labelsChanged, projectReplaced and destroy', () => {
      use('add-label');
      expect(() => {
        handlers.onPointerDown(pointer(0, 300, 300));
        handlers.onPointerEnd(pointer(0, 300, 300));
        store.newProject();
        store.loadProject(store.project);
        fixture.destroy();
      }).not.toThrow();
    });
  });
});
