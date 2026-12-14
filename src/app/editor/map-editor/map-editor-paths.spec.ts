import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import type { PlacedPath } from '../../map/paths';
import { EditorStore, type PathEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { MapEditor } from './map-editor';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function key(init: KeyboardEventInit, target: EventTarget = document): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });
const ROAD: PlacedPath = { kind: 'road', width: 6, points: [pt(100, 100), pt(300, 100)] };

describe('MapEditor path keys (Enter, Escape, Delete, Backspace, Undo, Redo)', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let p: PathEditing;
  const added: HTMLElement[] = [];

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    p = store as unknown as PathEditing;
  });

  afterEach(() => {
    for (const el of added.splice(0)) el.remove();
    vi.restoreAllMocks();
  });

  function attach<T extends HTMLElement>(el: T): T {
    document.body.appendChild(el);
    added.push(el);
    return el;
  }

  function openDraft(...points: Point[]): void {
    store.selectTool(tid('draw-path'));
    for (const q of points) p.addPathPoint(q);
  }

  function selectRoad(): void {
    store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
    store.selectTool(tid('select-path'));
    p.selectPathAt(pt(200, 100));
    p.endPathDrag();
  }

  describe('Enter', () => {
    it('finishes the draft into a path and prevents the default', () => {
      openDraft(pt(100, 100), pt(300, 100));
      const event = key({ key: 'Enter' });
      expect(event.defaultPrevented).toBe(true);
      expect(p.draftPath()).toBeNull();
      expect(store.project.paths).toEqual([{ kind: 'river', width: 4, points: [pt(100, 100), pt(300, 100)] }]);
      expect(store.canUndo()).toBe(true);
    });

    it('discards a one-point draft and still prevents the default, because a draft existed', () => {
      openDraft(pt(100, 100));
      const event = key({ key: 'Enter' });
      expect(event.defaultPrevented).toBe(true);
      expect(p.draftPath()).toBeNull();
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('calls finishPath and does not prevent the default when there is no draft', () => {
      openDraft(pt(100, 100), pt(300, 100));
      const finish = vi.spyOn(p, 'finishPath');
      expect(key({ key: 'Enter' }).defaultPrevented).toBe(true);
      expect(finish).toHaveBeenCalledTimes(1);
      expect(key({ key: 'Enter' }).defaultPrevented).toBe(false);
      expect(finish).toHaveBeenCalledTimes(2);
      expect(store.project.paths.length).toBe(1);
    });

    it('is ignored with Ctrl, Meta or Alt held and leaves the draft open', () => {
      openDraft(pt(100, 100), pt(300, 100));
      for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
        const event = key({ key: 'Enter', [mod]: true });
        expect(event.defaultPrevented, mod).toBe(false);
      }
      expect(p.draftPath()?.length).toBe(2);
      expect(store.project.paths).toEqual([]);
    });

    it('is ignored when aimed at an input, a select or a textarea, and leaves the draft open', () => {
      openDraft(pt(100, 100), pt(300, 100));
      for (const tag of ['input', 'select', 'textarea']) {
        const el = attach(document.createElement(tag));
        expect(key({ key: 'Enter' }, el).defaultPrevented, tag).toBe(false);
      }
      expect(p.draftPath()?.length).toBe(2);
      expect(store.project.paths).toEqual([]);
    });

    it('finishes through a key event aimed at a non-typing element', () => {
      openDraft(pt(100, 100), pt(300, 100));
      const div = attach(document.createElement('div'));
      expect(key({ key: 'Enter' }, div).defaultPrevented).toBe(true);
      expect(store.project.paths.length).toBe(1);
    });
  });

  describe('Escape', () => {
    it('cancels the draft without adding a path and switches to Pan', () => {
      openDraft(pt(100, 100), pt(300, 100));
      const event = key({ key: 'Escape' });
      expect(event.defaultPrevented).toBe(true);
      expect(store.activeToolId()).toBe('pan');
      expect(p.draftPath()).toBeNull();
      expect(store.project.paths).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it.each(['draw-path', 'land', 'place-symbol', 'measure'] as const)('switches from %s to Pan without a draft', (tool) => {
      store.selectTool(tool);
      expect(key({ key: 'Escape' }).defaultPrevented).toBe(true);
      expect(store.activeToolId()).toBe('pan');
      expect(key({ key: 'Escape' }).defaultPrevented).toBe(false);
    });

    it('is ignored with Ctrl, Meta or Alt held and when aimed at typing elements', () => {
      openDraft(pt(100, 100), pt(300, 100));
      for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
        expect(key({ key: 'Escape', [mod]: true }).defaultPrevented, mod).toBe(false);
      }
      for (const tag of ['input', 'select', 'textarea']) {
        const el = attach(document.createElement(tag));
        expect(key({ key: 'Escape' }, el).defaultPrevented, tag).toBe(false);
      }
      expect(p.draftPath()?.length).toBe(2);
    });
  });

  describe('Delete and Backspace', () => {
    it('delete the selected path, prevent the default and clear the selection', () => {
      selectRoad();
      expect(p.selectedPathIndex()).toBe(0);
      const event = key({ key: 'Delete' });
      expect(event.defaultPrevented).toBe(true);
      expect(store.project.paths).toEqual([]);
      expect(p.selectedPathIndex()).toBe(-1);
      store.undo();
      expect(store.project.paths).toEqual([ROAD]);
    });

    it('delete the selected path with Backspace as well', () => {
      selectRoad();
      expect(key({ key: 'Backspace' }).defaultPrevented).toBe(true);
      expect(store.project.paths).toEqual([]);
    });

    it('do not prevent the default when no path is selected', () => {
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      store.selectTool(tid('select-path'));
      expect(p.selectedPathIndex()).toBe(-1);
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(false);
      expect(key({ key: 'Backspace' }).defaultPrevented).toBe(false);
      expect(store.project.paths.length).toBe(1);
    });

    it('try the selected symbol first and the selected path only when no symbol was deleted', () => {
      const deleteSymbol = vi.spyOn(store, 'deleteSelectedSymbol').mockReturnValue(true);
      const deletePath = vi.spyOn(p, 'deleteSelectedPath').mockReturnValue(true);
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(true);
      expect(deleteSymbol).toHaveBeenCalledTimes(1);
      expect(deletePath).not.toHaveBeenCalled();

      deleteSymbol.mockReturnValue(false);
      expect(key({ key: 'Backspace' }).defaultPrevented).toBe(true);
      expect(deletePath).toHaveBeenCalledTimes(1);

      deletePath.mockReturnValue(false);
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(false);
      expect(deletePath).toHaveBeenCalledTimes(2);
    });

    it('still delete the selected symbol when a path exists', () => {
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      store.project.symbols.push({ kind: 'castle', x: 800, y: 800, scale: 1 });
      store.selectTool('select-symbol');
      store.selectSymbolAt(pt(800, 800));
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(true);
      expect(store.project.symbols).toEqual([]);
      expect(store.project.paths.length).toBe(1);
      expect(p.selectedPathIndex()).toBe(-1);
    });

    it('are ignored when aimed at a typing element and with Ctrl, Meta or Alt held', () => {
      selectRoad();
      const input = attach(document.createElement('input'));
      expect(key({ key: 'Delete' }, input).defaultPrevented).toBe(false);
      for (const mod of ['ctrlKey', 'metaKey', 'altKey'] as const) {
        expect(key({ key: 'Delete', [mod]: true }).defaultPrevented, mod).toBe(false);
      }
      expect(store.project.paths.length).toBe(1);
      expect(p.selectedPathIndex()).toBe(0);
    });
  });

  describe('Undo and Redo shortcuts', () => {
    it('Ctrl+Z finishes a valid draft first and then undoes it', () => {
      openDraft(pt(100, 100), pt(300, 100));
      const event = key({ key: 'z', ctrlKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(p.draftPath()).toBeNull();
      expect(store.project.paths).toEqual([]);
      expect(store.canRedo()).toBe(true);
    });

    it('Cmd+Z works the same way', () => {
      openDraft(pt(100, 100), pt(300, 100));
      key({ key: 'z', metaKey: true });
      expect(store.project.paths).toEqual([]);
      expect(p.draftPath()).toBeNull();
      expect(store.canRedo()).toBe(true);
    });

    it('Ctrl+Y with a valid draft finishes it, which clears the redo stack', () => {
      store.selectTool('place-symbol');
      store.placeSymbol(pt(500, 500));
      key({ key: 'z', ctrlKey: true });
      expect(store.canRedo()).toBe(true);
      openDraft(pt(100, 100), pt(300, 100));
      const event = key({ key: 'y', ctrlKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(p.draftPath()).toBeNull();
      expect(store.project.paths.length).toBe(1);
      expect(store.project.symbols).toEqual([]);
      expect(store.canRedo()).toBe(false);
    });

    it('Ctrl+Z and Ctrl+Shift+Z undo and redo a finished path', () => {
      openDraft(pt(100, 100), pt(300, 100));
      key({ key: 'Enter' });
      expect(store.project.paths.length).toBe(1);
      key({ key: 'z', ctrlKey: true });
      expect(store.project.paths).toEqual([]);
      key({ key: 'z', ctrlKey: true, shiftKey: true });
      expect(store.project.paths.length).toBe(1);
    });
  });
});
