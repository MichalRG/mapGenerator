import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import type { PlacedLabel } from '../../map/labels';
import type { PlacedPath } from '../../map/paths';
import {
  EditorStore,
  type GenerateDialogState,
  type LabelEditing,
  type PathEditing,
} from '../editor-store';
import type { ToolId } from '../tools';
import { MapEditor } from './map-editor';

/**
 * While the Generate dialog is open no editor shortcut may act, wherever the focus is (owner S5b Q4).
 * The dialog is opened through the store; keys are dispatched on document.body, on a dialog button and
 * on a dialog field. State is read from the project arrays, draftPath(), canUndo() and canRedo().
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
const pt = (x: number, y: number): Point => ({ x, y });
const ROAD: PlacedPath = { kind: 'road', width: 6, points: [pt(100, 100), pt(300, 100)] };
const LABEL: PlacedLabel = {
  text: 'Anchor',
  x: 500,
  y: 500,
  size: 32,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
};

describe('MapEditor shortcuts while the Generate dialog is open', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let dlg: GenerateDialogState;
  let paths: PathEditing;
  let labels: LabelEditing;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    dlg = store as unknown as GenerateDialogState;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function openDialog(): Promise<void> {
    dlg.openGenerateDialog();
    await settle(fixture);
  }

  async function closeDialog(): Promise<void> {
    dlg.closeGenerateDialog();
    await settle(fixture);
  }

  function dialogButton(): HTMLElement {
    const button = document.querySelector<HTMLElement>('[role="dialog"] button');
    if (!button) throw new Error('the dialog has no button');
    return button;
  }

  function dialogField(): HTMLElement {
    const field = document.querySelector<HTMLElement>('[role="dialog"] input[type="number"]');
    if (!field) throw new Error('the dialog has no number field');
    return field;
  }

  function placeOneSymbol(): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol(pt(100, 100));
  }

  function selectOneSymbol(): void {
    store.project.symbols.push({ kind: 'castle', x: 500, y: 500, scale: 1 });
    store.selectTool(tid('select-symbol'));
    store.selectSymbolAt(pt(500, 500));
  }

  function selectOnePath(): void {
    store.project.paths.push(JSON.parse(JSON.stringify(ROAD)) as PlacedPath);
    store.selectTool(tid('select-path'));
    paths.selectPathAt(pt(200, 100));
    paths.endPathDrag();
  }

  function selectOneLabel(): void {
    store.project.labels.push({ ...LABEL });
    store.selectTool(tid('select-label'));
    labels.selectLabelAt(pt(500, 500));
    labels.endLabelDrag();
  }

  function openDraft(): void {
    store.selectTool(tid('draw-path'));
    paths.addPathPoint(pt(100, 100));
    paths.addPathPoint(pt(300, 100));
  }

  describe('undo and redo', () => {
    it('ignores Ctrl+Z dispatched on document.body', async () => {
      placeOneSymbol();
      await openDialog();
      key({ key: 'z', ctrlKey: true }, document.body);
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
    });

    it('ignores Ctrl+Z dispatched on a dialog button', async () => {
      placeOneSymbol();
      await openDialog();
      const button = dialogButton();
      button.focus();
      key({ key: 'z', ctrlKey: true }, button);
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);
    });

    it('ignores Ctrl+Z dispatched on a dialog field', async () => {
      placeOneSymbol();
      await openDialog();
      const field = dialogField();
      field.focus();
      key({ key: 'z', ctrlKey: true }, field);
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);
    });

    it('ignores Cmd+Z dispatched on document.body', async () => {
      placeOneSymbol();
      await openDialog();
      key({ key: 'z', metaKey: true }, document.body);
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);
    });

    it('ignores Ctrl+Y dispatched on document.body', async () => {
      placeOneSymbol();
      store.undo();
      await openDialog();
      key({ key: 'y', ctrlKey: true }, document.body);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
      expect(store.canUndo()).toBe(false);
    });

    it('ignores Ctrl+Y dispatched on a dialog button', async () => {
      placeOneSymbol();
      store.undo();
      await openDialog();
      const button = dialogButton();
      button.focus();
      key({ key: 'y', ctrlKey: true }, button);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
    });

    it('ignores Ctrl+Shift+Z dispatched on document.body', async () => {
      placeOneSymbol();
      store.undo();
      await openDialog();
      key({ key: 'Z', ctrlKey: true, shiftKey: true }, document.body);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
    });

    it('ignores Cmd+Shift+Z dispatched on a dialog button', async () => {
      placeOneSymbol();
      store.undo();
      await openDialog();
      const button = dialogButton();
      key({ key: 'z', metaKey: true, shiftKey: true }, button);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
    });
  });

  describe('Delete and Backspace', () => {
    it('keeps the selected symbol when Delete is dispatched on document.body', async () => {
      selectOneSymbol();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.symbols.length).toBe(1);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('keeps the selected symbol when Backspace is dispatched on a dialog button', async () => {
      selectOneSymbol();
      await openDialog();
      const button = dialogButton();
      button.focus();
      key({ key: 'Backspace' }, button);
      expect(store.project.symbols.length).toBe(1);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('keeps the selected symbol when Delete is dispatched on a dialog field', async () => {
      selectOneSymbol();
      await openDialog();
      const field = dialogField();
      field.focus();
      key({ key: 'Delete' }, field);
      expect(store.project.symbols.length).toBe(1);
    });

    it('keeps the selected path when Delete is dispatched on document.body', async () => {
      selectOnePath();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.paths.length).toBe(1);
      expect(paths.selectedPathIndex()).toBe(0);
    });

    it('keeps the selected path when Backspace is dispatched on a dialog button', async () => {
      selectOnePath();
      await openDialog();
      const button = dialogButton();
      key({ key: 'Backspace' }, button);
      expect(store.project.paths.length).toBe(1);
    });

    it('keeps the selected label when Delete is dispatched on document.body', async () => {
      selectOneLabel();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.labels.length).toBe(1);
      expect(labels.selectedLabelIndex()).toBe(0);
    });

    it('keeps the selected label when Backspace is dispatched on a dialog button', async () => {
      selectOneLabel();
      await openDialog();
      const button = dialogButton();
      key({ key: 'Backspace' }, button);
      expect(store.project.labels.length).toBe(1);
    });
  });

  describe('Enter and Escape for an open path draft', () => {
    it('keeps the draft when Enter is dispatched on document.body', async () => {
      openDraft();
      await openDialog();
      key({ key: 'Enter' }, document.body);
      expect(paths.draftPath()).not.toBeNull();
      expect(store.project.paths.length).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('keeps the draft when Enter is dispatched on a dialog button', async () => {
      openDraft();
      await openDialog();
      const button = dialogButton();
      button.focus();
      key({ key: 'Enter' }, button);
      expect(paths.draftPath()).not.toBeNull();
      expect(store.project.paths.length).toBe(0);
    });

    it('keeps the draft when Enter is dispatched on a dialog field', async () => {
      openDraft();
      await openDialog();
      const field = dialogField();
      field.focus();
      key({ key: 'Enter' }, field);
      expect(paths.draftPath()).not.toBeNull();
      expect(store.project.paths.length).toBe(0);
    });

    it('closes the dialog and keeps the draft when Escape is dispatched on document.body', async () => {
      openDraft();
      await openDialog();
      key({ key: 'Escape' }, document.body);
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(paths.draftPath()).not.toBeNull();
      await settle(fixture);
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(paths.draftPath()).not.toBeNull();
    });

    it('closes the dialog and keeps the draft when Escape is dispatched on a dialog button', async () => {
      openDraft();
      await openDialog();
      const button = dialogButton();
      button.focus();
      key({ key: 'Escape' }, button);
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(paths.draftPath()).not.toBeNull();
    });

    it('closes the dialog and keeps the draft when Escape is dispatched on a dialog field', async () => {
      openDraft();
      await openDialog();
      const field = dialogField();
      field.focus();
      key({ key: 'Escape' }, field);
      expect(dlg.generateDialogOpen()).toBe(false);
      expect(paths.draftPath()).not.toBeNull();
    });
  });

  describe('after the dialog closes', () => {
    it('handles Ctrl+Z again', async () => {
      placeOneSymbol();
      await openDialog();
      key({ key: 'z', ctrlKey: true }, document.body);
      expect(store.project.symbols.length).toBe(1);
      await closeDialog();
      const event = key({ key: 'z', ctrlKey: true }, document.body);
      expect(event.defaultPrevented).toBe(true);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
    });

    it('handles Ctrl+Y again', async () => {
      placeOneSymbol();
      store.undo();
      await openDialog();
      key({ key: 'y', ctrlKey: true }, document.body);
      expect(store.project.symbols.length).toBe(0);
      await closeDialog();
      key({ key: 'y', ctrlKey: true }, document.body);
      expect(store.project.symbols.length).toBe(1);
    });

    it('handles Delete again', async () => {
      selectOneSymbol();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.symbols.length).toBe(1);
      await closeDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.symbols.length).toBe(0);
    });

    it('handles Enter again by finishing the draft', async () => {
      openDraft();
      await openDialog();
      key({ key: 'Enter' }, document.body);
      expect(paths.draftPath()).not.toBeNull();
      await closeDialog();
      key({ key: 'Enter' }, document.body);
      expect(paths.draftPath()).toBeNull();
      expect(store.project.paths.length).toBe(1);
    });

    it('handles Escape again by cancelling the draft', async () => {
      openDraft();
      await openDialog();
      key({ key: 'Escape' }, document.body);
      await settle(fixture);
      expect(paths.draftPath()).not.toBeNull();
      key({ key: 'Escape' }, document.body);
      expect(paths.draftPath()).toBeNull();
      expect(store.project.paths.length).toBe(0);
    });
  });
});
