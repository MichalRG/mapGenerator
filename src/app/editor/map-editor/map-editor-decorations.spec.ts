import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore, type PathEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { MapEditor } from './map-editor';

/**
 * The Border frame and Compass rose checkboxes are typing targets, like the Theme select: while one has
 * focus, Space does not start Space-pan and Delete, Backspace, Enter, Escape, undo and redo do not act as
 * editor shortcuts. State is read directly (selections, the draft, the project arrays, canUndo and
 * canRedo); the closing step of each test shows that the same key does act when the focus is elsewhere.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function key(init: KeyboardEventInit, target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const BOX_IDS = ['map-frame', 'map-compass'];

describe('MapEditor with a decoration checkbox focused (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    root = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function focusBox(id: string): HTMLInputElement {
    const found = root.querySelector<HTMLInputElement>(`nav.menu-bar input[type="checkbox"]#${id}`);
    expect(found, `#${id} in the menu bar`).not.toBeNull();
    const el = found as HTMLInputElement;
    el.focus();
    expect(document.activeElement, `focus on #${id}`).toBe(el);
    return el;
  }

  function placeAndSelectSymbol(): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 200, y: 200 });
    store.selectTool(tid('select-symbol'));
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
  }

  it('does not delete the selected symbol on Delete or Backspace while a checkbox has focus', () => {
    for (const id of BOX_IDS) {
      store.newProject();
      placeAndSelectSymbol();
      const el = focusBox(id);
      expect(key({ key: 'Delete' }, el).defaultPrevented, id).toBe(false);
      expect(key({ key: 'Backspace' }, el).defaultPrevented, id).toBe(false);
      expect(store.project.symbols.length, id).toBe(1);
      expect(store.selectedSymbolIndex(), id).toBe(0);
      // The same key acts once the focus is on the page again.
      el.blur();
      expect(key({ key: 'Delete' }, document.body).defaultPrevented, id).toBe(true);
      expect(store.project.symbols.length, id).toBe(0);
    }
  });

  it('does not undo on Ctrl+Z or Cmd+Z while a checkbox has focus', () => {
    for (const id of BOX_IDS) {
      store.newProject();
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 200, y: 200 });
      expect(store.project.symbols.length).toBe(1);
      const el = focusBox(id);
      expect(key({ key: 'z', ctrlKey: true }, el).defaultPrevented, id).toBe(false);
      expect(key({ key: 'z', metaKey: true }, el).defaultPrevented, id).toBe(false);
      expect(store.project.symbols.length, id).toBe(1);
      expect(store.canUndo(), id).toBe(true);
      el.blur();
      key({ key: 'z', ctrlKey: true }, document.body);
      expect(store.project.symbols.length, id).toBe(0);
    }
  });

  it('does not redo on Ctrl+Y, Ctrl+Shift+Z or Cmd+Shift+Z while a checkbox has focus', () => {
    for (const id of BOX_IDS) {
      store.newProject();
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 200, y: 200 });
      store.undo();
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
      const el = focusBox(id);
      expect(key({ key: 'y', ctrlKey: true }, el).defaultPrevented, id).toBe(false);
      expect(key({ key: 'Z', ctrlKey: true, shiftKey: true }, el).defaultPrevented, id).toBe(false);
      expect(key({ key: 'Z', metaKey: true, shiftKey: true }, el).defaultPrevented, id).toBe(false);
      expect(store.project.symbols.length, id).toBe(0);
      expect(store.canRedo(), id).toBe(true);
      el.blur();
      key({ key: 'y', ctrlKey: true }, document.body);
      expect(store.project.symbols.length, id).toBe(1);
    }
  });

  it('does not finish or cancel an open path draft on Enter or Escape while a checkbox has focus', () => {
    const paths = store as unknown as PathEditing;
    for (const id of BOX_IDS) {
      store.newProject();
      store.selectTool(tid('draw-path'));
      store.addPathPoint({ x: 100, y: 100 });
      store.addPathPoint({ x: 300, y: 200 });
      expect(paths.draftPath()?.length).toBe(2);
      const el = focusBox(id);
      expect(key({ key: 'Enter' }, el).defaultPrevented, id).toBe(false);
      expect(key({ key: 'Escape' }, el).defaultPrevented, id).toBe(false);
      expect(paths.draftPath()?.length, id).toBe(2);
      expect(store.project.paths.length, id).toBe(0);
      // Escape from the page cancels the draft, which also leaves the next round clean.
      el.blur();
      expect(key({ key: 'Escape' }, document.body).defaultPrevented, id).toBe(true);
      expect(paths.draftPath(), id).toBeNull();
    }
  });

  it('does not start Space-pan while a checkbox has focus', () => {
    for (const id of BOX_IDS) {
      const el = focusBox(id);
      const space = (type: 'keydown' | 'keyup', target: EventTarget): KeyboardEvent => {
        const event = new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
      };
      // Space on a typing target is left alone, so it can toggle the checkbox.
      expect(space('keydown', el).defaultPrevented, id).toBe(false);
      expect(space('keyup', el).defaultPrevented, id).toBe(false);
      // Space on the page is claimed for panning.
      el.blur();
      expect(space('keydown', document.body).defaultPrevented, id).toBe(true);
      space('keyup', document.body);
    }
  });

  it('clears the Measure measurement on Escape and prevents the default', () => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    store.selectTool(tid('measure'));
    store.beginMeasure({ x: 10, y: 10 });
    store.extendMeasure({ x: 110, y: 10 });
    store.endMeasure();
    expect(store.measurement()).not.toBeNull();
    expect(key({ key: 'Escape' }, document.body).defaultPrevented).toBe(true);
    expect(store.measurement()).toBeNull();
    expect(key({ key: 'Escape' }, document.body).defaultPrevented).toBe(false);
  });
});
