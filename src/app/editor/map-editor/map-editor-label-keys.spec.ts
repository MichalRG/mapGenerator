import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import type { PlacedLabel } from '../../map/labels';
import type { PlacedPath } from '../../map/paths';
import type { PlacedSymbol } from '../../map/symbols';
import { EditorStore, type LabelEditing, type PathEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { MapEditor } from './map-editor';

/**
 * S4b2b: Delete and Backspace for the selected label, and the rule that no document shortcut acts while
 * the keydown target is one of the label controls in the Properties panel. Document keydown events are
 * dispatched on document.body or on a real control inside the mounted MapEditor. Selections are made
 * through selectLabelAt followed by endLabelDrag, so no drag is open when a key is dispatched.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function key(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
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

const ROAD: PlacedPath = { kind: 'road', width: 6, points: [pt(100, 100), pt(300, 100)] };
const MOUNTAIN: PlacedSymbol = { kind: 'mountain', x: 800, y: 800, scale: 1 };

describe('MapEditor label keys (Delete, Backspace, and shortcuts inside label controls)', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let ed: LabelEditing;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    ed = store as unknown as LabelEditing;
    root = fixture.nativeElement as HTMLElement;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function useTool(id: string): Promise<void> {
    store.selectTool(tid(id));
    await settle(fixture);
  }

  async function selectLabel(): Promise<void> {
    store.project.labels.push(lab('Port', 500, 500));
    await useTool('select-label');
    ed.selectLabelAt(pt(500, 500));
    ed.endLabelDrag();
    expect(ed.selectedLabelIndex()).toBe(0);
    expect(store.canUndo()).toBe(false);
    await settle(fixture);
  }

  describe('Delete and Backspace', () => {
    it('deletes the selected label on Delete as one undo step and prevents the default', async () => {
      await selectLabel();
      const event = key({ key: 'Delete' });
      expect(event.defaultPrevented).toBe(true);
      expect(store.project.labels).toEqual([]);
      expect(ed.selectedLabelIndex()).toBe(-1);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.labels).toEqual([lab('Port', 500, 500)]);
      expect(store.canUndo()).toBe(false);
    });

    it('deletes the selected label on Backspace as one undo step and prevents the default', async () => {
      await selectLabel();
      const event = key({ key: 'Backspace' });
      expect(event.defaultPrevented).toBe(true);
      expect(store.project.labels).toEqual([]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.labels).toEqual([lab('Port', 500, 500)]);
      expect(store.canUndo()).toBe(false);
    });

    it('does not prevent Delete or Backspace under Select label with no label selected', async () => {
      store.project.labels.push(lab('Port', 500, 500));
      await useTool('select-label');
      expect(ed.selectedLabelIndex()).toBe(-1);
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(false);
      expect(key({ key: 'Backspace' }).defaultPrevented).toBe(false);
      expect(store.project.labels.length).toBe(1);
      expect(store.canUndo()).toBe(false);
    });

    it('does not prevent Delete or Backspace under other tools with no symbol or path selected, and keeps the labels', async () => {
      store.project.labels.push(lab('Port', 500, 500));
      for (const id of ['land', 'add-label', 'erase-label', 'select-symbol', 'select-path']) {
        await useTool(id);
        expect(key({ key: 'Delete' }).defaultPrevented, id).toBe(false);
        expect(key({ key: 'Backspace' }).defaultPrevented, id).toBe(false);
      }
      expect(store.project.labels.length).toBe(1);
      expect(store.canUndo()).toBe(false);
    });

    it('still deletes a selected symbol first and prevents the default', async () => {
      store.project.symbols.push({ ...MOUNTAIN });
      store.project.labels.push(lab('Port', 500, 500));
      await useTool('select-symbol');
      store.selectSymbolAt(pt(800, 800));
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(key({ key: 'Delete' }).defaultPrevented).toBe(true);
      expect(store.project.symbols).toEqual([]);
      expect(store.project.labels.length).toBe(1);
    });

    it('still deletes a selected path and prevents the default', async () => {
      store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
      store.project.labels.push(lab('Port', 500, 500));
      await useTool('select-path');
      const paths = store as unknown as PathEditing;
      paths.selectPathAt(pt(200, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
      expect(key({ key: 'Backspace' }).defaultPrevented).toBe(true);
      expect(store.project.paths).toEqual([]);
      expect(store.project.labels.length).toBe(1);
    });
  });

  describe('shortcuts are blocked while the target is a label control', () => {
    /**
     * Selects a label, makes one undoable edit, then fires Delete, Backspace and undo shortcuts at the
     * control, undoes the edit through the store and fires the redo shortcuts at the control. Nothing may
     * change and nothing may be prevented.
     */
    async function expectShortcutsBlocked(selector: string): Promise<void> {
      await selectLabel();
      ed.setLabelBold(true);
      await settle(fixture);
      expect(store.canUndo()).toBe(true);
      const found = root.querySelectorAll<HTMLElement>(`aside.properties ${selector}`);
      expect(found.length, `exactly one ${selector} in the Properties panel`).toBe(1);
      const control = found[0];

      const before = JSON.stringify(store.project.labels);
      for (const init of [
        { key: 'Delete' },
        { key: 'Backspace' },
        { key: 'z', ctrlKey: true },
        { key: 'z', metaKey: true },
      ]) {
        const event = key(init, control);
        expect(event.defaultPrevented, `${JSON.stringify(init)} on ${selector}`).toBe(false);
        expect(JSON.stringify(store.project.labels), `${JSON.stringify(init)} on ${selector}`).toBe(before);
        expect(store.canUndo(), `${JSON.stringify(init)} on ${selector}`).toBe(true);
        expect(store.canRedo(), `${JSON.stringify(init)} on ${selector}`).toBe(false);
      }
      expect(store.project.labels.length).toBe(1);
      expect(store.project.labels[0].bold).toBe(true);

      store.undo();
      expect(store.canRedo()).toBe(true);
      const undone = JSON.stringify(store.project.labels);
      for (const init of [
        { key: 'y', ctrlKey: true },
        { key: 'z', ctrlKey: true, shiftKey: true },
        { key: 'z', metaKey: true, shiftKey: true },
      ]) {
        const event = key(init, control);
        expect(event.defaultPrevented, `${JSON.stringify(init)} on ${selector}`).toBe(false);
        expect(JSON.stringify(store.project.labels), `${JSON.stringify(init)} on ${selector}`).toBe(undone);
        expect(store.canRedo(), `${JSON.stringify(init)} on ${selector}`).toBe(true);
        expect(store.canUndo(), `${JSON.stringify(init)} on ${selector}`).toBe(false);
      }
    }

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-text', async () => {
      await expectShortcutsBlocked('#label-text');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-size', async () => {
      await expectShortcutsBlocked('#label-size');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-letter-spacing', async () => {
      await expectShortcutsBlocked('#label-letter-spacing');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-font', async () => {
      await expectShortcutsBlocked('#label-font');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-color', async () => {
      await expectShortcutsBlocked('#label-color input[type="radio"][value="red"]');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-bold', async () => {
      await expectShortcutsBlocked('#label-bold');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-italic', async () => {
      await expectShortcutsBlocked('#label-italic');
    });

    it('blocks Delete, Backspace, undo and redo shortcuts in #label-background', async () => {
      await expectShortcutsBlocked('#label-background');
    });
  });
});
