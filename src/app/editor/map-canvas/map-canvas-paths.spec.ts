import { ComponentFixture, TestBed } from '@angular/core/testing';
import { screenToMap, type Point } from '../../map/coordinates';
import type { PlacedPath } from '../../map/paths';
import { EditorStore, type PathEditing } from '../editor-store';
import { PATH_TOOLS, SYMBOL_TOOLS, type ToolId } from '../tools';
import { MapCanvas } from './map-canvas';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/**
 * Pointer handlers are attached to the container only when a 2D context exists, so they are not
 * wired under jsdom. They are private, so these specs call them by name with minimal event doubles,
 * as map-canvas-symbols.spec does. The container reports a zero bounding rect under jsdom, so a
 * pointer at (clientX, clientY) is at that same point in local screen space. The Konva path layer
 * itself cannot be built under jsdom and is covered by the manual browser check only.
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
const ROAD: PlacedPath = { kind: 'road', width: 6, points: [pt(100, 200), pt(400, 200)] };
const RIVER: PlacedPath = { kind: 'river', width: 4, points: [pt(100, 600), pt(400, 600)] };

describe('MapCanvas path tool routing (jsdom, no 2D context)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let p: PathEditing;
  let canvas: MapCanvas;
  let handlers: CanvasHandlers;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    canvas = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    p = store as unknown as PathEditing;
    handlers = canvas as unknown as CanvasHandlers;
    await settle(fixture);
  });

  afterEach(() => {
    // A held Space would leak into the next spec through the document listeners.
    spaceKey('keyup');
    vi.restoreAllMocks();
  });

  function seed(...paths: PlacedPath[]): void {
    store.project.paths.push(...paths.map((q) => JSON.parse(JSON.stringify(q)) as PlacedPath));
  }

  function listed(): PlacedPath[] {
    return JSON.parse(JSON.stringify(store.project.paths)) as PlacedPath[];
  }

  function use(id: string): void {
    store.selectTool(tid(id));
  }

  describe('Draw path', () => {
    it('adds a draft point at the map point of a primary press and never begins a stroke', () => {
      store.panBy(100, 50);
      use('draw-path');
      const add = vi.spyOn(p, 'addPathPoint');
      const begin = vi.spyOn(store, 'beginStroke');
      handlers.onPointerDown(pointer(0, 300, 250));
      expect(add).toHaveBeenCalledTimes(1);
      expect(add).toHaveBeenCalledWith({ x: 200, y: 200 });
      expect(begin).not.toHaveBeenCalled();
      expect(p.draftPath()).toEqual([pt(200, 200)]);
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('converts the press through screenToMap for a zoomed and panned view', () => {
      store.panBy(37, -12);
      store.zoomAt({ x: 10, y: 10 }, 2);
      const view = store.view();
      use('draw-path');
      const add = vi.spyOn(p, 'addPathPoint');
      handlers.onPointerDown(pointer(0, 400, 300));
      const expected = screenToMap(view, { x: 400, y: 300 });
      expect(add).toHaveBeenCalledWith(expected);
      const draft = p.draftPath();
      expect(draft?.length).toBe(1);
      expect(draft?.[0].x).toBeCloseTo(expected.x, 9);
      expect(draft?.[0].y).toBeCloseTo(expected.y, 9);
    });

    it('adds one point per press and nothing for moves and releases', () => {
      use('draw-path');
      const add = vi.spyOn(p, 'addPathPoint');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerMove(pointer(0, 340, 320));
      handlers.onPointerMove(pointer(0, 380, 340));
      handlers.onPointerEnd(pointer(0, 380, 340));
      expect(add).toHaveBeenCalledTimes(1);
      handlers.onPointerDown(pointer(0, 500, 300));
      handlers.onPointerEnd(pointer(0, 500, 300));
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(add).toHaveBeenCalledTimes(3);
      expect(p.draftPath()).toEqual([pt(300, 300), pt(500, 300), pt(500, 500)]);
    });

    it('adds nothing for a press outside the map', () => {
      use('draw-path');
      handlers.onPointerDown(pointer(0, -50, -50));
      handlers.onPointerEnd(pointer(0, -50, -50));
      handlers.onPointerDown(pointer(0, store.project.width + 10, 100));
      handlers.onPointerEnd(pointer(0, 0, 0));
      expect(p.draftPath()).toBeNull();
      expect(store.canUndo()).toBe(false);
    });

    it('keeps the draft through further presses, releases, a window blur: nothing finishes or cancels it', () => {
      use('draw-path');
      const finish = vi.spyOn(p, 'finishPath');
      const cancel = vi.spyOn(p, 'cancelPath');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      handlers.onPointerDown(pointer(0, 500, 300));
      handlers.onBlur();
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(finish).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
      expect(p.draftPath()?.length).toBe(3);
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('keeps the draft when Draw path is chosen again before the next press', () => {
      use('draw-path');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      use('draw-path');
      handlers.onPointerDown(pointer(0, 500, 300));
      handlers.onPointerEnd(pointer(0, 500, 300));
      expect(p.draftPath()).toEqual([pt(300, 300), pt(500, 300)]);
    });
  });

  describe('double-click', () => {
    function twoPointDraft(): void {
      use('draw-path');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerEnd(pointer(0, 300, 300));
      handlers.onPointerDown(pointer(0, 500, 300));
      handlers.onPointerEnd(pointer(0, 500, 300));
    }

    it('finishes the draft on a primary double-click under Draw path', () => {
      twoPointDraft();
      const finish = vi.spyOn(p, 'finishPath');
      handlers.onDoubleClick(dblclick(0));
      expect(finish).toHaveBeenCalledTimes(1);
      expect(p.draftPath()).toBeNull();
      expect(listed()).toEqual([{ kind: 'river', width: 4, points: [pt(300, 300), pt(500, 300)] }]);
      expect(store.canUndo()).toBe(true);
    });

    it('absorbs the repeated presses of a double-click so the path ends at the last distinct point', () => {
      use('draw-path');
      for (const x of [300, 500, 500]) {
        handlers.onPointerDown(pointer(0, x, 300));
        handlers.onPointerEnd(pointer(0, x, 300));
      }
      handlers.onDoubleClick(dblclick(0, 500, 300));
      expect(listed()).toEqual([{ kind: 'river', width: 4, points: [pt(300, 300), pt(500, 300)] }]);
    });

    it('does nothing for a double-click when there is no draft', () => {
      use('draw-path');
      const finish = vi.spyOn(p, 'finishPath');
      handlers.onDoubleClick(dblclick(0));
      expect(finish.mock.results.every((r) => r.value === false)).toBe(true);
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('does not finish for a double-click under any other tool', () => {
      seed(ROAD);
      const finish = vi.spyOn(p, 'finishPath');
      for (const id of ['land', 'pan', 'select-path', 'erase-path', 'place-symbol', 'select-symbol']) {
        use(id);
        handlers.onDoubleClick(dblclick(0, 250, 200));
      }
      expect(finish).not.toHaveBeenCalled();
      expect(listed()).toEqual([ROAD]);
    });

    it('does not finish for a middle-button or secondary-button double-click', () => {
      twoPointDraft();
      const finish = vi.spyOn(p, 'finishPath');
      handlers.onDoubleClick(dblclick(1));
      handlers.onDoubleClick(dblclick(2));
      expect(finish).not.toHaveBeenCalled();
      expect(p.draftPath()?.length).toBe(2);
      expect(store.project.paths).toEqual([]);
    });

    it('does not finish for a double-click while Space is held, and finishes again after the release', () => {
      twoPointDraft();
      const finish = vi.spyOn(p, 'finishPath');
      spaceKey('keydown');
      handlers.onDoubleClick(dblclick(0));
      expect(finish).not.toHaveBeenCalled();
      expect(p.draftPath()?.length).toBe(2);
      spaceKey('keyup');
      handlers.onDoubleClick(dblclick(0));
      expect(finish).toHaveBeenCalledTimes(1);
      expect(store.project.paths.length).toBe(1);
    });
  });

  describe('Select path', () => {
    it('selects on press, drags on move and ends the drag on release as one undo step', () => {
      seed(ROAD, RIVER);
      use('select-path');
      const select = vi.spyOn(p, 'selectPathAt');
      const drag = vi.spyOn(p, 'dragPath');
      const begin = vi.spyOn(store, 'beginStroke');

      handlers.onPointerDown(pointer(0, 250, 200));
      expect(select).toHaveBeenCalledTimes(1);
      expect(select).toHaveBeenCalledWith({ x: 250, y: 200 });
      expect(p.selectedPathIndex()).toBe(0);
      // Created after the press: selectPathAt may end an earlier drag through the store itself.
      const end = vi.spyOn(p, 'endPathDrag');

      handlers.onPointerMove(pointer(0, 300, 230));
      expect(drag).toHaveBeenCalledWith({ x: 300, y: 230 });
      expect(listed()[0].points).toEqual([pt(150, 230), pt(450, 230)]);
      handlers.onPointerMove(pointer(0, 310, 240));
      expect(listed()[0].points).toEqual([pt(160, 240), pt(460, 240)]);

      handlers.onPointerEnd(pointer(0, 310, 240));
      expect(end).toHaveBeenCalledTimes(1);
      expect(begin).not.toHaveBeenCalled();
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(listed()).toEqual([ROAD, RIVER]);
      expect(store.canUndo()).toBe(false);
    });

    it('drags with the grab offset taken from the press point in a panned view', () => {
      seed(ROAD);
      store.panBy(100, 50);
      use('select-path');
      // Screen (350, 250) is map (250, 200), on the path; the move below is 100 right and 50 down.
      handlers.onPointerDown(pointer(0, 350, 250));
      expect(p.selectedPathIndex()).toBe(0);
      handlers.onPointerMove(pointer(0, 450, 300));
      expect(listed()[0].points).toEqual([pt(200, 250), pt(500, 250)]);
      handlers.onPointerEnd(pointer(0, 450, 300));
    });

    it('deselects on a press on empty map and drags nothing', () => {
      seed(ROAD);
      use('select-path');
      handlers.onPointerDown(pointer(0, 250, 200));
      handlers.onPointerEnd(pointer(0, 250, 200));
      expect(p.selectedPathIndex()).toBe(0);
      handlers.onPointerDown(pointer(0, 1500, 1500));
      handlers.onPointerMove(pointer(0, 1600, 1600));
      handlers.onPointerEnd(pointer(0, 1600, 1600));
      expect(p.selectedPathIndex()).toBe(-1);
      expect(listed()).toEqual([ROAD]);
      expect(store.canUndo()).toBe(false);
    });

    it('adds no history when a click selects a path without moving it', () => {
      seed(ROAD);
      use('select-path');
      handlers.onPointerDown(pointer(0, 250, 200));
      handlers.onPointerEnd(pointer(0, 250, 200));
      expect(p.selectedPathIndex()).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('does not drag further after the release', () => {
      seed(ROAD);
      use('select-path');
      const drag = vi.spyOn(p, 'dragPath');
      handlers.onPointerDown(pointer(0, 250, 200));
      handlers.onPointerEnd(pointer(0, 250, 200));
      handlers.onPointerMove(pointer(0, 700, 700));
      expect(drag).not.toHaveBeenCalled();
      expect(listed()).toEqual([ROAD]);
    });

    it('ends the drag and commits one edit when the window loses focus', () => {
      seed(ROAD);
      use('select-path');
      handlers.onPointerDown(pointer(0, 250, 200));
      handlers.onPointerMove(pointer(0, 300, 220));
      handlers.onBlur();
      expect(store.canUndo()).toBe(true);
      expect(listed()[0].points).toEqual([pt(150, 220), pt(450, 220)]);
      const drag = vi.spyOn(p, 'dragPath');
      handlers.onPointerMove(pointer(0, 600, 600));
      expect(drag).not.toHaveBeenCalled();
      store.undo();
      expect(listed()).toEqual([ROAD]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores moves and ends from a different pointer id during a path drag', () => {
      seed(ROAD);
      use('select-path');
      handlers.onPointerDown(pointer(0, 250, 200, 1));
      const drag = vi.spyOn(p, 'dragPath');
      const end = vi.spyOn(p, 'endPathDrag');
      handlers.onPointerMove(pointer(0, 400, 400, 2));
      handlers.onPointerEnd(pointer(0, 400, 400, 2));
      expect(drag).not.toHaveBeenCalled();
      expect(end).not.toHaveBeenCalled();
      expect(listed()).toEqual([ROAD]);
      handlers.onPointerMove(pointer(0, 300, 200, 1));
      expect(drag).toHaveBeenCalledTimes(1);
      handlers.onPointerEnd(pointer(0, 300, 200, 1));
      expect(end).toHaveBeenCalledTimes(1);
      expect(store.canUndo()).toBe(true);
    });

    it('drops a drag when the project is replaced and pushes nothing to the new history', () => {
      seed(ROAD);
      use('select-path');
      handlers.onPointerDown(pointer(0, 250, 200, 1));
      handlers.onPointerMove(pointer(0, 300, 220, 1));
      store.newProject();
      expect(store.canUndo()).toBe(false);
      const drag = vi.spyOn(p, 'dragPath');
      handlers.onPointerMove(pointer(0, 600, 600, 1));
      handlers.onPointerEnd(pointer(0, 600, 600, 1));
      expect(drag).not.toHaveBeenCalled();
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('does not finish or cancel any draft while a path is selected and dragged', () => {
      seed(ROAD);
      use('select-path');
      const finish = vi.spyOn(p, 'finishPath');
      const cancel = vi.spyOn(p, 'cancelPath');
      handlers.onPointerDown(pointer(0, 250, 200));
      handlers.onPointerMove(pointer(0, 280, 200));
      handlers.onPointerEnd(pointer(0, 280, 200));
      handlers.onBlur();
      expect(finish).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
    });
  });

  describe('Erase path', () => {
    it('erases once on press and nothing more while the pointer moves', () => {
      seed(ROAD, RIVER);
      use('erase-path');
      const erase = vi.spyOn(p, 'erasePathAt');
      const begin = vi.spyOn(store, 'beginStroke');

      handlers.onPointerDown(pointer(0, 250, 200));
      expect(erase).toHaveBeenCalledTimes(1);
      expect(erase).toHaveBeenCalledWith({ x: 250, y: 200 });
      expect(listed()).toEqual([RIVER]);

      handlers.onPointerMove(pointer(0, 250, 600));
      handlers.onPointerMove(pointer(0, 300, 600));
      expect(erase).toHaveBeenCalledTimes(1);
      expect(store.project.paths.length).toBe(1);

      handlers.onPointerEnd(pointer(0, 300, 600));
      expect(begin).not.toHaveBeenCalled();
      expect(store.project.paths.length).toBe(1);
    });

    it('makes each erase one undo step', () => {
      seed(ROAD, RIVER);
      use('erase-path');
      handlers.onPointerDown(pointer(0, 250, 200));
      handlers.onPointerEnd(pointer(0, 250, 200));
      handlers.onPointerDown(pointer(0, 250, 600));
      handlers.onPointerEnd(pointer(0, 250, 600));
      expect(store.project.paths).toEqual([]);
      store.undo();
      expect(listed()).toEqual([RIVER]);
      store.undo();
      expect(listed()).toEqual([ROAD, RIVER]);
      expect(store.canUndo()).toBe(false);
    });

    it('erases nothing on a press on empty map', () => {
      seed(ROAD);
      use('erase-path');
      handlers.onPointerDown(pointer(0, 1500, 1500));
      handlers.onPointerEnd(pointer(0, 1500, 1500));
      expect(listed()).toEqual([ROAD]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('never paints with a path tool', () => {
    it('does not call beginStroke or extendStroke and leaves the rasters alone', () => {
      seed(ROAD);
      const begin = vi.spyOn(store, 'beginStroke');
      const extend = vi.spyOn(store, 'extendStroke');
      expect(PATH_TOOLS.length).toBe(3);
      for (const tool of PATH_TOOLS) {
        use(tool.id);
        handlers.onPointerDown(pointer(0, 250, 200));
        handlers.onPointerMove(pointer(0, 300, 250));
        handlers.onPointerEnd(pointer(0, 300, 250));
      }
      expect(begin).not.toHaveBeenCalled();
      expect(extend).not.toHaveBeenCalled();
      expect(store.project.terrain.every((v) => v === store.project.terrain[0])).toBe(true);
    });

    it('still paints with a brush tool after path tools were used', () => {
      use('draw-path');
      handlers.onPointerDown(pointer(0, 700, 700));
      handlers.onPointerEnd(pointer(0, 700, 700));
      use('land');
      const begin = vi.spyOn(store, 'beginStroke');
      handlers.onPointerDown(pointer(0, 1000, 1000));
      handlers.onPointerEnd(pointer(0, 1000, 1000));
      expect(begin).toHaveBeenCalledTimes(1);
      expect(store.project.terrain.some((v) => v !== store.project.terrain[0])).toBe(true);
      expect(p.draftPath()).toBeNull();
    });

    it('does not route symbol tools to the path operations', () => {
      seed(ROAD);
      const add = vi.spyOn(p, 'addPathPoint');
      const select = vi.spyOn(p, 'selectPathAt');
      const erase = vi.spyOn(p, 'erasePathAt');
      expect(PATH_TOOLS.length).toBe(3);
      for (const tool of SYMBOL_TOOLS) {
        use(tool.id);
        handlers.onPointerDown(pointer(0, 250, 200));
        handlers.onPointerEnd(pointer(0, 250, 200));
      }
      expect(add).not.toHaveBeenCalled();
      expect(select).not.toHaveBeenCalled();
      expect(erase).not.toHaveBeenCalled();
    });
  });

  describe('panning with a path tool', () => {
    it('pans with the middle button and edits nothing, for every path tool', () => {
      seed(ROAD);
      expect(PATH_TOOLS.length).toBe(3);
      for (const tool of PATH_TOOLS) {
        use(tool.id);
        const before = store.view();
        handlers.onPointerDown(pointer(1, 250, 200));
        handlers.onPointerMove(pointer(1, 280, 245));
        handlers.onPointerEnd(pointer(1, 280, 245));
        expect(store.view().x, tool.id).toBe(before.x + 30);
        expect(store.view().y, tool.id).toBe(before.y + 45);
        expect(listed(), tool.id).toEqual([ROAD]);
        expect(store.canUndo(), tool.id).toBe(false);
        expect(p.selectedPathIndex(), tool.id).toBe(-1);
        expect(p.draftPath(), tool.id).toBeNull();
      }
    });

    it('pans with Space held and the primary button, and edits nothing, for every path tool', () => {
      seed(ROAD);
      expect(PATH_TOOLS.length).toBe(3);
      for (const tool of PATH_TOOLS) {
        use(tool.id);
        const before = store.view();
        spaceKey('keydown');
        handlers.onPointerDown(pointer(0, 250, 200));
        handlers.onPointerMove(pointer(0, 265, 190));
        handlers.onPointerEnd(pointer(0, 265, 190));
        spaceKey('keyup');
        expect(store.view().x, tool.id).toBe(before.x + 15);
        expect(store.view().y, tool.id).toBe(before.y - 10);
        expect(listed(), tool.id).toEqual([ROAD]);
        expect(store.canUndo(), tool.id).toBe(false);
        expect(p.selectedPathIndex(), tool.id).toBe(-1);
        expect(p.draftPath(), tool.id).toBeNull();
      }
    });

    it('does not call the path operations while panning', () => {
      seed(ROAD);
      const add = vi.spyOn(p, 'addPathPoint');
      const select = vi.spyOn(p, 'selectPathAt');
      const erase = vi.spyOn(p, 'erasePathAt');
      const drag = vi.spyOn(p, 'dragPath');
      expect(PATH_TOOLS.length).toBe(3);
      for (const tool of PATH_TOOLS) {
        use(tool.id);
        handlers.onPointerDown(pointer(1, 250, 200));
        handlers.onPointerMove(pointer(1, 290, 240));
        handlers.onPointerEnd(pointer(1, 290, 240));
      }
      expect(add).not.toHaveBeenCalled();
      expect(select).not.toHaveBeenCalled();
      expect(erase).not.toHaveBeenCalled();
      expect(drag).not.toHaveBeenCalled();
    });

    it('does nothing for a secondary-button press with each path tool', () => {
      seed(ROAD);
      expect(PATH_TOOLS.length).toBe(3);
      for (const tool of PATH_TOOLS) {
        use(tool.id);
        const before = store.view();
        handlers.onPointerDown(pointer(2, 250, 200));
        handlers.onPointerMove(pointer(2, 300, 260));
        handlers.onPointerEnd(pointer(2, 300, 260));
        expect(store.view(), tool.id).toEqual(before);
        expect(listed(), tool.id).toEqual([ROAD]);
        expect(store.canUndo(), tool.id).toBe(false);
        expect(p.selectedPathIndex(), tool.id).toBe(-1);
        expect(p.draftPath(), tool.id).toBeNull();
      }
    });
  });
});
