import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { PlacedSymbol } from '../../map/symbols';
import { EditorStore } from '../editor-store';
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

const A: PlacedSymbol = { kind: 'castle', x: 500, y: 500, scale: 1 };
const B: PlacedSymbol = { kind: 'tower', x: 1000, y: 1000, scale: 1 };
const C: PlacedSymbol = { kind: 'village', x: 1500, y: 1500, scale: 1 };

describe('MapEditor Delete and Backspace for the selected symbol', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  const added: HTMLElement[] = [];

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
  });

  afterEach(() => {
    for (const el of added.splice(0)) el.remove();
    vi.restoreAllMocks();
  });

  function listed(): PlacedSymbol[] {
    return store.project.symbols.map((s) => ({ ...s }));
  }

  /** Puts A, B and C on the map and selects the one at the given centre with Select symbol. */
  function selectSymbolAt(p: { x: number; y: number }): void {
    if (store.project.symbols.length === 0) store.project.symbols.push({ ...A }, { ...B }, { ...C });
    store.selectTool('select-symbol');
    store.selectSymbolAt(p);
  }

  function attach<T extends HTMLElement>(el: T): T {
    document.body.appendChild(el);
    added.push(el);
    return el;
  }

  it('resizes one or several selected symbols through Properties in one undo step per change', async () => {
    selectSymbolAt(A);
    await settle(fixture);
    const scaleInput = () => fixture.nativeElement.querySelector(
      'input[aria-label="Selected symbol scale value"]',
    ) as HTMLInputElement;
    const resize = (scale: string) => {
      const input = scaleInput();
      input.value = scale;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    resize('1.5');
    expect(listed()).toEqual([{ ...A, scale: 1.5 }, B, C]);
    store.selectSymbolAt(B, true);
    store.selectSymbolAt(C, true);
    await settle(fixture);
    expect(scaleInput().value).toBe('');
    resize('2');
    expect(listed()).toEqual([A, B, C].map((symbol) => ({ ...symbol, scale: 2 })));
    store.undo();
    expect(listed()).toEqual([{ ...A, scale: 1.5 }, B, C]);
    store.redo();
    expect(listed()).toEqual([A, B, C].map((symbol) => ({ ...symbol, scale: 2 })));
  });

  it('mirrors a selected symbol with M and restores it with Undo', () => {
    selectSymbolAt(A);
    expect(key({ key: 'm' }, attach(document.createElement('input'))).defaultPrevented).toBe(false);
    expect(key({ key: 'm' }).defaultPrevented).toBe(true);
    expect(store.project.symbols[0].mirror).toBe(true);
    expect(key({ key: 'm', repeat: true }).defaultPrevented).toBe(false);
    store.undo();
    expect(listed()).toEqual([A, B, C]);
    store.redo();
    expect(store.project.symbols[0].mirror).toBe(true);
  });

  it('updates the placement preview and places with the same manual mirror and scale', () => {
    store.selectTool('place-symbol');
    store.setSymbolScale(1.5);
    store.setSymbolRandomisation('mirror', true);
    expect(key({ key: 'm' }).defaultPrevented).toBe(true);
    expect(store.symbolRandomisation().mirror).toBe(false);
    const point = { x: 150, y: 120 };
    const preview = store.previewPlacedSymbol(point);
    expect(preview).toMatchObject({ ...point, scale: 1.5, mirror: true });
    expect(store.project.symbols).toEqual([]);
    store.placeSymbol(point);
    expect(listed()).toEqual([preview]);
  });

  describe('deleting', () => {
    it('deletes a noncontiguous selection in one undoable edit', () => {
      selectSymbolAt(C);
      store.selectSymbolAt(A, true);
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(true);
      expect(listed()).toEqual([B]);
      expect(store.selectedSymbolIndices()).toEqual([]);
      store.undo();
      expect(listed()).toEqual([A, B, C]);
      store.redo();
      expect(listed()).toEqual([B]);
    });

    it('deletes the selected symbol on Delete, prevents the default and clears the selection', () => {
      selectSymbolAt({ x: 1000, y: 1000 });
      expect(store.selectedSymbolIndex()).toBe(1);
      const event = key({ key: 'Delete' });
      expect(event.defaultPrevented).toBe(true);
      expect(listed()).toEqual([A, C]);
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('deletes the selected symbol on Backspace, prevents the default and clears the selection', () => {
      selectSymbolAt({ x: 500, y: 500 });
      const event = key({ key: 'Backspace' });
      expect(event.defaultPrevented).toBe(true);
      expect(listed()).toEqual([B, C]);
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('makes the deletion one undo entry that reinserts the symbol at its index', () => {
      selectSymbolAt({ x: 1000, y: 1000 });
      key({ key: 'Delete' });
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(listed()).toEqual([A, B, C]);
      expect(store.canUndo()).toBe(false);
    });

    it('deletes through a key event aimed at a non-typing element', () => {
      selectSymbolAt({ x: 1500, y: 1500 });
      const div = attach(document.createElement('div'));
      const event = key({ key: 'Delete' }, div);
      expect(event.defaultPrevented).toBe(true);
      expect(listed()).toEqual([A, B]);
    });

    it('lets Ctrl+Z bring the deleted symbol back and still prevents that shortcut', () => {
      selectSymbolAt({ x: 500, y: 500 });
      key({ key: 'Delete' });
      const undo = key({ key: 'z', ctrlKey: true });
      expect(undo.defaultPrevented).toBe(true);
      expect(listed()).toEqual([A, B, C]);
      const redo = key({ key: 'z', ctrlKey: true, shiftKey: true });
      expect(redo.defaultPrevented).toBe(true);
      expect(listed()).toEqual([B, C]);
    });
  });

  describe('doing nothing', () => {
    it('ignores Delete and Backspace with another tool active and does not prevent them', () => {
      selectSymbolAt({ x: 500, y: 500 });
      for (const id of ['place-symbol', 'erase-symbol', 'land', 'pan'] as const) {
        store.selectTool(id);
        for (const k of ['Delete', 'Backspace']) {
          const event = key({ key: k });
          expect(event.defaultPrevented, `${id} ${k}`).toBe(false);
        }
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores Delete and Backspace when nothing is selected and does not prevent them', () => {
      selectSymbolAt({ x: 1800, y: 100 });
      expect(store.selectedSymbolIndex()).toBe(-1);
      for (const k of ['Delete', 'Backspace']) {
        expect(key({ key: k }).defaultPrevented).toBe(false);
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores Delete and Backspace while Ctrl, Meta or Alt is held', () => {
      selectSymbolAt({ x: 500, y: 500 });
      for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
        for (const k of ['Delete', 'Backspace']) {
          const event = key({ key: k, ...mod });
          expect(event.defaultPrevented, `${k} ${JSON.stringify(mod)}`).toBe(false);
        }
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores other keys with a symbol selected', () => {
      selectSymbolAt({ x: 500, y: 500 });
      for (const k of ['a', 'Enter', 'x', 'ArrowLeft']) {
        expect(key({ key: k }).defaultPrevented, k).toBe(false);
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('returns to Pan from Select symbol without editing the map', () => {
      selectSymbolAt({ x: 500, y: 500 });
      expect(key({ key: 'Escape' }).defaultPrevented).toBe(true);
      expect(store.activeToolId()).toBe('pan');
      expect(listed()).toEqual([A, B, C]);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores Delete and Backspace typed into #brush-size', () => {
      selectSymbolAt({ x: 500, y: 500 });
      const input = attach(document.createElement('input'));
      input.id = 'brush-size';
      input.type = 'number';
      for (const k of ['Delete', 'Backspace']) {
        expect(key({ key: k }, input).defaultPrevented, k).toBe(false);
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('ignores Delete and Backspace typed into #symbol-scale', () => {
      selectSymbolAt({ x: 500, y: 500 });
      const input = attach(document.createElement('input'));
      input.id = 'symbol-scale';
      input.type = 'range';
      for (const k of ['Delete', 'Backspace']) {
        expect(key({ key: k }, input).defaultPrevented, k).toBe(false);
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('ignores Delete and Backspace typed into the Symbol scale value box', () => {
      selectSymbolAt({ x: 500, y: 500 });
      const input = attach(document.createElement('input'));
      input.type = 'number';
      input.setAttribute('aria-label', 'Symbol scale value');
      for (const k of ['Delete', 'Backspace']) {
        expect(key({ key: k }, input).defaultPrevented, k).toBe(false);
      }
      expect(listed()).toEqual([A, B, C]);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('ignores Delete and Backspace typed into a textarea or a select', () => {
      selectSymbolAt({ x: 500, y: 500 });
      for (const tag of ['textarea', 'select']) {
        const el = attach(document.createElement(tag));
        for (const k of ['Delete', 'Backspace']) {
          expect(key({ key: k }, el).defaultPrevented, `${tag} ${k}`).toBe(false);
        }
      }
      expect(listed()).toEqual([A, B, C]);
    });
  });

  describe('existing shortcuts', () => {
    it('still undoes and redoes strokes with Ctrl+Z and Ctrl+Y after symbol work', () => {
      store.selectTool('land');
      store.beginStroke({ x: 1000, y: 1000 });
      store.endStroke();
      expect(key({ key: 'z', ctrlKey: true }).defaultPrevented).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(key({ key: 'y', ctrlKey: true }).defaultPrevented).toBe(true);
      expect(store.canUndo()).toBe(true);
    });

    it('undoes and redoes a placed symbol with Ctrl+Z and Ctrl+Shift+Z', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 300, y: 300 });
      expect(key({ key: 'z', ctrlKey: true }).defaultPrevented).toBe(true);
      expect(store.project.symbols).toEqual([]);
      expect(key({ key: 'Z', ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true);
      expect(listed()).toEqual([{ kind: 'mountain', x: 300, y: 300, scale: 1 }]);
    });
  });
});
