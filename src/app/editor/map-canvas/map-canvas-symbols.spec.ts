import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { screenToMap } from '../../map/coordinates';
import type { PlacedSymbol } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { SYMBOL_TOOLS } from '../tools';
import { MapCanvas } from './map-canvas';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/**
 * Pointer handlers are attached to the container only when a 2D context exists, so they are not
 * wired under jsdom. They are private, so these specs call them by name with minimal event doubles,
 * as map-canvas-space.spec does. The container reports a zero bounding rect under jsdom, so a
 * pointer at (clientX, clientY) is at that same point in local screen space.
 */
interface PointerHandlers {
  onPointerDown(e: unknown): void;
  onPointerMove(e: unknown): void;
  onPointerEnd(e: unknown): void;
  onBlur(): void;
}

function pointer(button: number, x: number, y: number, pointerId = 1) {
  return { button, clientX: x, clientY: y, pointerId, preventDefault: () => undefined };
}

function spaceKey(type: 'keydown' | 'keyup'): void {
  document.body.dispatchEvent(
    new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true }),
  );
}

const A: PlacedSymbol = { kind: 'castle', x: 200, y: 200, scale: 1 };
const B: PlacedSymbol = { kind: 'tower', x: 800, y: 800, scale: 1 };

describe('MapCanvas symbol tool routing (jsdom, no 2D context)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let canvas: MapCanvas;
  let handlers: PointerHandlers;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    canvas = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    handlers = canvas as unknown as PointerHandlers;
    await settle(fixture);
  });

  afterEach(() => {
    // A held Space would leak into the next spec through the document listeners.
    spaceKey('keyup');
    vi.restoreAllMocks();
  });

  function seed(...symbols: PlacedSymbol[]): void {
    store.project.symbols.push(...symbols.map((s) => ({ ...s })));
  }

  function listed(): PlacedSymbol[] {
    return store.project.symbols.map((s) => ({ ...s }));
  }

  it('paints a single straight segment from the last freehand point when Shift is held', () => {
    store.selectTool('land');
    store.setBrushRadius(4);
    const press = pointer(0, 100, 100);
    handlers.onPointerDown(press);
    handlers.onPointerMove(pointer(0, 120, 100));
    handlers.onPointerMove({ ...pointer(0, 180, 130), shiftKey: true });
    handlers.onPointerMove({ ...pointer(0, 160, 200), shiftKey: true });
    handlers.onPointerEnd({ ...pointer(0, 120, 220), shiftKey: true, type: 'pointerup' });
    const project = store.project;
    const cell = (x: number, y: number) => project.terrain[
      Math.floor(y / project.cellSize) * project.columns + Math.floor(x / project.cellSize)
    ];
    expect(cell(120, 160)).toBe(TerrainCode.Land);
    expect(cell(180, 130)).toBe(TerrainCode.Sea);
    expect(cell(160, 200)).toBe(TerrainCode.Sea);
    store.undo();
    expect(cell(100, 100)).toBe(TerrainCode.Sea);
    expect(cell(120, 160)).toBe(TerrainCode.Sea);
    expect(store.canUndo()).toBe(false);
  });

  describe('unsupported canvas', () => {
    it('reports the canvas as unsupported when no 2D context exists and keeps working', () => {
      expect(canvas.unsupported()).toBe(true);
      expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalled();
      store.selectTool('place-symbol');
      expect(() => store.placeSymbol({ x: 10, y: 10 })).not.toThrow();
      expect(() => store.undo()).not.toThrow();
      expect(() => store.newProject()).not.toThrow();
    });
  });

  describe('Place symbol', () => {
    it('places at the map point of the press and never begins a stroke', () => {
      store.panBy(100, 50);
      store.selectTool('place-symbol');
      const place = vi.spyOn(store, 'placeSymbol');
      const begin = vi.spyOn(store, 'beginStroke');
      handlers.onPointerDown(pointer(0, 300, 250));
      expect(place).toHaveBeenCalledTimes(1);
      expect(place).toHaveBeenCalledWith({ x: 200, y: 200 });
      expect(begin).not.toHaveBeenCalled();
      expect(listed()).toEqual([{ kind: 'mountain', x: 200, y: 200, scale: 1 }]);
      expect(store.canUndo()).toBe(true);
    });

    it('converts the press through screenToMap for a zoomed and panned view', () => {
      store.panBy(37, -12);
      store.zoomAt({ x: 10, y: 10 }, 2);
      const view = store.view();
      store.selectTool('place-symbol');
      const place = vi.spyOn(store, 'placeSymbol');
      handlers.onPointerDown(pointer(0, 400, 300));
      const expected = screenToMap(view, { x: 400, y: 300 });
      expect(place).toHaveBeenCalledWith(expected);
      expect(store.project.symbols.length).toBe(1);
      expect(store.project.symbols[0].x).toBeCloseTo(expected.x, 9);
      expect(store.project.symbols[0].y).toBeCloseTo(expected.y, 9);
    });

    it('places one symbol per press: moving and releasing place nothing more', () => {
      store.selectTool('place-symbol');
      handlers.onPointerDown(pointer(0, 300, 300));
      handlers.onPointerMove(pointer(0, 330, 310));
      handlers.onPointerMove(pointer(0, 360, 320));
      handlers.onPointerEnd(pointer(0, 360, 320));
      expect(store.project.symbols.length).toBe(1);
      handlers.onPointerDown(pointer(0, 500, 500));
      handlers.onPointerEnd(pointer(0, 500, 500));
      expect(listed().map((s) => [s.x, s.y])).toEqual([
        [300, 300],
        [500, 500],
      ]);
    });

    it('uses the active kind and scale', () => {
      store.selectSymbolKind('ship');
      store.setSymbolScale(2);
      store.selectTool('place-symbol');
      handlers.onPointerDown(pointer(0, 640, 480));
      expect(listed()).toEqual([{ kind: 'ship', x: 640, y: 480, scale: 2 }]);
    });

    it('places nothing for a press outside the map', () => {
      store.selectTool('place-symbol');
      handlers.onPointerDown(pointer(0, -50, -50));
      handlers.onPointerEnd(pointer(0, -50, -50));
      handlers.onPointerDown(pointer(0, store.project.width + 10, 100));
      handlers.onPointerEnd(pointer(0, 0, 0));
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores a second pointer while the first interaction is active', () => {
      store.selectTool('place-symbol');
      const place = vi.spyOn(store, 'placeSymbol');
      handlers.onPointerDown(pointer(0, 300, 300, 1));
      handlers.onPointerDown(pointer(0, 400, 400, 2));
      expect(place).toHaveBeenCalledTimes(1);
      handlers.onPointerEnd(pointer(0, 300, 300, 2));
      handlers.onPointerDown(pointer(0, 450, 450, 2));
      expect(place).toHaveBeenCalledTimes(1);
      handlers.onPointerEnd(pointer(0, 300, 300, 1));
      handlers.onPointerDown(pointer(0, 450, 450, 2));
      expect(place).toHaveBeenCalledTimes(2);
    });
  });

  describe('Select symbol', () => {
    it('toggles additional selections with Command and Control without starting a drag', () => {
      seed(A, B, { ...B, x: 900, y: 200 });
      store.selectTool('select-symbol');
      handlers.onPointerDown(pointer(0, A.x, A.y));
      handlers.onPointerEnd(pointer(0, A.x, A.y));
      handlers.onPointerDown({ ...pointer(0, B.x, B.y), metaKey: true });
      handlers.onPointerMove(pointer(0, B.x + 30, B.y));
      handlers.onPointerEnd(pointer(0, B.x, B.y));
      handlers.onPointerDown({ ...pointer(2, 900, 200), ctrlKey: true });
      handlers.onPointerEnd(pointer(2, 900, 200));
      expect(store.selectedSymbolIndices()).toEqual([0, 1, 2]);
      expect(listed()[1]).toEqual(B);
      handlers.onPointerDown({ ...pointer(0, B.x, B.y), ctrlKey: true });
      expect(store.selectedSymbolIndices()).toEqual([0, 2]);
      expect(store.canUndo()).toBe(false);
    });

    it('selects on press, drags on move and ends the drag on release as one undo step', () => {
      seed(A, B);
      store.selectTool('select-symbol');
      const select = vi.spyOn(store, 'selectSymbolAt');
      const drag = vi.spyOn(store, 'dragSymbol');
      const begin = vi.spyOn(store, 'beginStroke');

      handlers.onPointerDown(pointer(0, 210, 190));
      expect(select).toHaveBeenCalledTimes(1);
      expect(select).toHaveBeenCalledWith({ x: 210, y: 190 });
      expect(store.selectedSymbolIndex()).toBe(0);
      // Created after the press: selectSymbolAt may end an earlier drag through the store itself.
      const end = vi.spyOn(store, 'endSymbolDrag');

      handlers.onPointerMove(pointer(0, 260, 240));
      expect(drag).toHaveBeenCalledWith({ x: 260, y: 240 });
      expect(listed()[0]).toEqual({ ...A, x: 250, y: 250 });
      handlers.onPointerMove(pointer(0, 310, 290));
      expect(listed()[0]).toEqual({ ...A, x: 300, y: 300 });

      handlers.onPointerEnd(pointer(0, 310, 290));
      expect(end).toHaveBeenCalledTimes(1);
      expect(begin).not.toHaveBeenCalled();
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(listed()).toEqual([A, B]);
      expect(store.canUndo()).toBe(false);
    });

    it('drags with the grab offset taken from the press point', () => {
      seed(A);
      store.panBy(100, 50);
      store.selectTool('select-symbol');
      // Screen (350, 300) is map (250, 250): the press is 50 units right and below the centre.
      handlers.onPointerDown(pointer(0, 350, 300));
      expect(store.selectedSymbolIndex()).toBe(-1);
      handlers.onPointerEnd(pointer(0, 350, 300));
      handlers.onPointerDown(pointer(0, 330, 270));
      expect(store.selectedSymbolIndex()).toBe(0);
      handlers.onPointerMove(pointer(0, 430, 370));
      expect(listed()[0]).toEqual({ ...A, x: 300, y: 300 });
      handlers.onPointerEnd(pointer(0, 430, 370));
    });

    it('deselects on a press on empty map and drags nothing', () => {
      seed(A);
      store.selectTool('select-symbol');
      handlers.onPointerDown(pointer(0, 200, 200));
      handlers.onPointerEnd(pointer(0, 200, 200));
      expect(store.selectedSymbolIndex()).toBe(0);
      handlers.onPointerDown(pointer(0, 1500, 1500));
      handlers.onPointerMove(pointer(0, 1600, 1600));
      handlers.onPointerEnd(pointer(0, 1600, 1600));
      expect(store.selectedSymbolIndex()).toBe(-1);
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
    });

    it('adds no history when a canvas click selects a symbol without moving it', () => {
      seed(A);
      store.selectTool('select-symbol');
      handlers.onPointerDown(pointer(0, 200, 200));
      handlers.onPointerEnd(pointer(0, 200, 200));
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('does not drag further after the release', () => {
      seed(A);
      store.selectTool('select-symbol');
      const drag = vi.spyOn(store, 'dragSymbol');
      handlers.onPointerDown(pointer(0, 200, 200));
      handlers.onPointerEnd(pointer(0, 200, 200));
      handlers.onPointerMove(pointer(0, 700, 700));
      expect(drag).not.toHaveBeenCalled();
      expect(listed()).toEqual([A]);
    });
  });

  describe('Erase symbol', () => {
    it('erases once on press and nothing more while the pointer moves', () => {
      seed(A, { ...A, x: 400, y: 200, kind: 'tower' }, B);
      store.selectTool('erase-symbol');
      const erase = vi.spyOn(store, 'eraseSymbolAt');
      const begin = vi.spyOn(store, 'beginStroke');

      handlers.onPointerDown(pointer(0, 200, 200));
      expect(erase).toHaveBeenCalledTimes(1);
      expect(erase).toHaveBeenCalledWith({ x: 200, y: 200 });
      expect(listed().map((s) => s.kind)).toEqual(['tower', 'tower']);

      handlers.onPointerMove(pointer(0, 300, 200));
      handlers.onPointerMove(pointer(0, 400, 200));
      handlers.onPointerMove(pointer(0, 800, 800));
      expect(erase).toHaveBeenCalledTimes(1);
      expect(store.project.symbols.length).toBe(2);

      handlers.onPointerEnd(pointer(0, 800, 800));
      expect(begin).not.toHaveBeenCalled();
      expect(store.project.symbols.length).toBe(2);
    });

    it('makes each erase one undo step', () => {
      seed(A, B);
      store.selectTool('erase-symbol');
      handlers.onPointerDown(pointer(0, 200, 200));
      handlers.onPointerEnd(pointer(0, 200, 200));
      handlers.onPointerDown(pointer(0, 800, 800));
      handlers.onPointerEnd(pointer(0, 800, 800));
      expect(store.project.symbols).toEqual([]);
      store.undo();
      expect(listed()).toEqual([B]);
      store.undo();
      expect(listed()).toEqual([A, B]);
      expect(store.canUndo()).toBe(false);
    });

    it('erases nothing on a press on empty map', () => {
      seed(A);
      store.selectTool('erase-symbol');
      handlers.onPointerDown(pointer(0, 1500, 1500));
      handlers.onPointerEnd(pointer(0, 1500, 1500));
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('never paints with a symbol tool', () => {
    it('does not call beginStroke or extendStroke and leaves the rasters alone', () => {
      seed(A);
      const begin = vi.spyOn(store, 'beginStroke');
      const extend = vi.spyOn(store, 'extendStroke');
      for (const tool of SYMBOL_TOOLS) {
        store.selectTool(tool.id);
        handlers.onPointerDown(pointer(0, 200, 200));
        handlers.onPointerMove(pointer(0, 250, 250));
        handlers.onPointerEnd(pointer(0, 250, 250));
      }
      expect(begin).not.toHaveBeenCalled();
      expect(extend).not.toHaveBeenCalled();
      expect(store.project.terrain.every((v) => v === store.project.terrain[0])).toBe(true);
    });

    it('still paints with a brush tool after symbol tools were used', () => {
      store.selectTool('place-symbol');
      handlers.onPointerDown(pointer(0, 700, 700));
      handlers.onPointerEnd(pointer(0, 700, 700));
      store.selectTool('land');
      const begin = vi.spyOn(store, 'beginStroke');
      handlers.onPointerDown(pointer(0, 1000, 1000));
      handlers.onPointerEnd(pointer(0, 1000, 1000));
      expect(begin).toHaveBeenCalledTimes(1);
      expect(store.project.symbols.length).toBe(1);
      expect(store.project.terrain.some((v) => v !== 0)).toBe(true);
    });
  });

  describe('panning with a symbol tool', () => {
    it('pans with the middle button and edits nothing, for every symbol tool', () => {
      seed(A);
      for (const tool of SYMBOL_TOOLS) {
        store.selectTool(tool.id);
        const before = store.view();
        handlers.onPointerDown(pointer(1, 200, 200));
        handlers.onPointerMove(pointer(1, 230, 245));
        handlers.onPointerEnd(pointer(1, 230, 245));
        expect(store.view().x, tool.id).toBe(before.x + 30);
        expect(store.view().y, tool.id).toBe(before.y + 45);
        expect(listed(), tool.id).toEqual([A]);
        expect(store.canUndo(), tool.id).toBe(false);
        expect(store.selectedSymbolIndex(), tool.id).toBe(-1);
      }
    });

    it('pans with Space held and the primary button, and edits nothing, for every symbol tool', () => {
      seed(A);
      for (const tool of SYMBOL_TOOLS) {
        store.selectTool(tool.id);
        const before = store.view();
        spaceKey('keydown');
        handlers.onPointerDown(pointer(0, 200, 200));
        handlers.onPointerMove(pointer(0, 215, 190));
        handlers.onPointerEnd(pointer(0, 215, 190));
        spaceKey('keyup');
        expect(store.view().x, tool.id).toBe(before.x + 15);
        expect(store.view().y, tool.id).toBe(before.y - 10);
        expect(listed(), tool.id).toEqual([A]);
        expect(store.canUndo(), tool.id).toBe(false);
        expect(store.selectedSymbolIndex(), tool.id).toBe(-1);
      }
    });

    it('does not call the symbol operations while panning', () => {
      seed(A);
      const place = vi.spyOn(store, 'placeSymbol');
      const select = vi.spyOn(store, 'selectSymbolAt');
      const erase = vi.spyOn(store, 'eraseSymbolAt');
      const drag = vi.spyOn(store, 'dragSymbol');
      for (const tool of SYMBOL_TOOLS) {
        store.selectTool(tool.id);
        handlers.onPointerDown(pointer(1, 200, 200));
        handlers.onPointerMove(pointer(1, 240, 240));
        handlers.onPointerEnd(pointer(1, 240, 240));
      }
      expect(place).not.toHaveBeenCalled();
      expect(select).not.toHaveBeenCalled();
      expect(erase).not.toHaveBeenCalled();
      expect(drag).not.toHaveBeenCalled();
    });

    it('does nothing for a secondary-button press with each symbol tool', () => {
      seed(A);
      for (const tool of SYMBOL_TOOLS) {
        store.selectTool(tool.id);
        const before = store.view();
        handlers.onPointerDown(pointer(2, 200, 200));
        handlers.onPointerMove(pointer(2, 260, 260));
        handlers.onPointerEnd(pointer(2, 260, 260));
        expect(store.view(), tool.id).toEqual(before);
        expect(listed(), tool.id).toEqual([A]);
        expect(store.canUndo(), tool.id).toBe(false);
        expect(store.selectedSymbolIndex(), tool.id).toBe(-1);
      }
    });
  });

  describe('which pointer drives a symbol interaction', () => {
    function startDrag(): void {
      seed(A);
      store.selectTool('select-symbol');
      handlers.onPointerDown(pointer(0, 200, 200, 1));
    }

    it('ignores moves and ends from a different pointer id', () => {
      startDrag();
      const drag = vi.spyOn(store, 'dragSymbol');
      const end = vi.spyOn(store, 'endSymbolDrag');
      handlers.onPointerMove(pointer(0, 400, 400, 2));
      handlers.onPointerEnd(pointer(0, 400, 400, 2));
      expect(drag).not.toHaveBeenCalled();
      expect(end).not.toHaveBeenCalled();
      expect(listed()).toEqual([A]);

      handlers.onPointerMove(pointer(0, 250, 250, 1));
      expect(drag).toHaveBeenCalledTimes(1);
      expect(listed()).toEqual([{ ...A, x: 250, y: 250 }]);
      handlers.onPointerEnd(pointer(0, 250, 250, 1));
      expect(end).toHaveBeenCalledTimes(1);
      expect(store.canUndo()).toBe(true);
    });

    it('ends the drag and commits one move when the window loses focus', () => {
      startDrag();
      handlers.onPointerMove(pointer(0, 300, 320, 1));
      handlers.onBlur();
      expect(store.canUndo()).toBe(true);
      expect(listed()).toEqual([{ ...A, x: 300, y: 320 }]);
      const drag = vi.spyOn(store, 'dragSymbol');
      handlers.onPointerMove(pointer(0, 600, 600, 1));
      expect(drag).not.toHaveBeenCalled();
      expect(listed()).toEqual([{ ...A, x: 300, y: 320 }]);
      store.undo();
      expect(listed()).toEqual([A]);
      expect(store.canUndo()).toBe(false);
    });

    it('calls endSymbolDrag when the matching pointer ends the interaction, as for cancel and leave', () => {
      startDrag();
      const end = vi.spyOn(store, 'endSymbolDrag');
      handlers.onPointerMove(pointer(0, 260, 260, 1));
      handlers.onPointerEnd(pointer(0, 260, 260, 1));
      expect(end).toHaveBeenCalled();
      expect(store.canUndo()).toBe(true);
    });

    it('drops a drag when the project is replaced and pushes nothing to the new history', () => {
      startDrag();
      handlers.onPointerMove(pointer(0, 300, 320, 1));
      store.newProject();
      expect(store.canUndo()).toBe(false);
      const drag = vi.spyOn(store, 'dragSymbol');
      handlers.onPointerMove(pointer(0, 600, 600, 1));
      handlers.onPointerEnd(pointer(0, 600, 600, 1));
      expect(drag).not.toHaveBeenCalled();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('drops a drag when a file is loaded, leaving the loaded symbol untouched', () => {
      startDrag();
      handlers.onPointerMove(pointer(0, 300, 320, 1));
      const loaded = { ...store.project, symbols: [{ ...B }] };
      store.loadProject(loaded);
      handlers.onPointerMove(pointer(0, 900, 900, 1));
      handlers.onPointerEnd(pointer(0, 900, 900, 1));
      expect(listed()).toEqual([B]);
      expect(store.canUndo()).toBe(false);
    });

    it('starts a fresh interaction after a replacement', () => {
      startDrag();
      store.newProject();
      seed(A);
      store.selectTool('select-symbol');
      handlers.onPointerDown(pointer(0, 200, 200, 3));
      handlers.onPointerMove(pointer(0, 240, 260, 3));
      handlers.onPointerEnd(pointer(0, 240, 260, 3));
      expect(listed()).toEqual([{ ...A, x: 240, y: 260 }]);
      expect(store.canUndo()).toBe(true);
    });
  });
});
