import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import type { PlacedLabel } from '../../map/labels';
import type { PlacedPath } from '../../map/paths';
import { EditorStore, type ExportDialogState, type LabelEditing, type PathEditing } from '../editor-store';
import type { ToolId } from '../tools';
import { MapEditor } from './map-editor';

/**
 * While the Export dialog is open no editor shortcut may act, wherever the focus is (P1 EXPORT X1, AC7):
 * undo and redo, Delete and Backspace, Enter and Escape for a path draft. MapEditor is mounted whole, so
 * the Toolbar renders the dialog (behind @defer) when the store flag is set; Escape must close the dialog
 * and leave an open path draft alone, and every shortcut works again after the dialog closes. Keys are
 * dispatched on document.body and on a dialog control. State is read from the project arrays, draftPath(),
 * canUndo(), canRedo() and the selection indices.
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

describe('MapEditor shortcuts while the Export dialog is open', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let ex: ExportDialogState;
  let paths: PathEditing;
  let labels: LabelEditing;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    ex = store as unknown as ExportDialogState;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const dialogElement = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="dialog"]');

  /** Opens the dialog through the store and waits until its deferred component is rendered. */
  async function openDialog(): Promise<void> {
    ex.openExportDialog();
    for (let i = 0; i < 40 && dialogElement() === null; i++) {
      await settle(fixture);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    await settle(fixture);
    if (dialogElement() === null) throw new Error('the Export dialog was not rendered');
  }

  async function closeDialog(): Promise<void> {
    ex.closeExportDialog();
    await settle(fixture);
  }

  function dialogButton(): HTMLElement {
    const button = dialogElement()?.querySelector<HTMLElement>('button');
    if (!button) throw new Error('the dialog has no button');
    return button;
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
    it('ignores Ctrl+Z and Cmd+Z dispatched on document.body and on a dialog button', async () => {
      placeOneSymbol();
      await openDialog();
      key({ key: 'z', ctrlKey: true }, document.body);
      key({ key: 'z', metaKey: true }, document.body);
      const button = dialogButton();
      button.focus();
      key({ key: 'z', ctrlKey: true }, button);
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
    });

    it('ignores Ctrl+Y and Ctrl+Shift+Z dispatched on document.body and on a dialog button', async () => {
      placeOneSymbol();
      store.undo();
      await openDialog();
      key({ key: 'y', ctrlKey: true }, document.body);
      key({ key: 'Z', ctrlKey: true, shiftKey: true }, document.body);
      const button = dialogButton();
      key({ key: 'y', ctrlKey: true }, button);
      expect(store.project.symbols.length).toBe(0);
      expect(store.canRedo()).toBe(true);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('Delete and Backspace', () => {
    it('keeps the selected symbol', async () => {
      selectOneSymbol();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      const button = dialogButton();
      button.focus();
      key({ key: 'Backspace' }, button);
      expect(store.project.symbols.length).toBe(1);
      expect(store.selectedSymbolIndex()).toBe(0);
    });

    it('keeps the selected path', async () => {
      selectOnePath();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      key({ key: 'Backspace' }, dialogButton());
      expect(store.project.paths.length).toBe(1);
      expect(paths.selectedPathIndex()).toBe(0);
    });

    it('keeps the selected label', async () => {
      selectOneLabel();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      key({ key: 'Backspace' }, dialogButton());
      expect(store.project.labels.length).toBe(1);
      expect(labels.selectedLabelIndex()).toBe(0);
    });
  });

  describe('Enter and Escape for an open path draft', () => {
    it('keeps the draft when Enter is dispatched on document.body or on a dialog button', async () => {
      openDraft();
      await openDialog();
      key({ key: 'Enter' }, document.body);
      expect(paths.draftPath()).not.toBeNull();
      const button = dialogButton();
      button.focus();
      key({ key: 'Enter' }, button);
      expect(paths.draftPath()).not.toBeNull();
      expect(store.project.paths.length).toBe(0);
      expect(store.canUndo()).toBe(false);
    });

    it('closes the dialog and keeps the draft with the same points when Escape is dispatched on document.body', async () => {
      openDraft();
      const before = JSON.stringify(paths.draftPath());
      expect(before).not.toBe('null');
      await openDialog();
      key({ key: 'Escape' }, document.body);
      expect(ex.exportDialogOpen()).toBe(false);
      await settle(fixture);
      expect(dialogElement()).toBeNull();
      expect(JSON.stringify(paths.draftPath())).toBe(before);
      expect(store.project.paths.length).toBe(0);
    });

    it('closes the Export dialog and keeps the draft when Escape is dispatched on a dialog button', async () => {
      openDraft();
      await openDialog();
      const button = dialogButton();
      button.focus();
      key({ key: 'Escape' }, button);
      expect(ex.exportDialogOpen()).toBe(false);
      expect(paths.draftPath()).not.toBeNull();
    });
  });

  describe('after the dialog closes', () => {
    it('handles Ctrl+Z again after the Export dialog closes', async () => {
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

    it('handles Delete again after the Export dialog closes', async () => {
      selectOneSymbol();
      await openDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.symbols.length).toBe(1);
      await closeDialog();
      key({ key: 'Delete' }, document.body);
      expect(store.project.symbols.length).toBe(0);
    });

    it('handles Enter again after the Export dialog closes, by finishing the draft', async () => {
      openDraft();
      await openDialog();
      key({ key: 'Enter' }, document.body);
      expect(paths.draftPath()).not.toBeNull();
      await closeDialog();
      key({ key: 'Enter' }, document.body);
      expect(paths.draftPath()).toBeNull();
      expect(store.project.paths.length).toBe(1);
    });

    it('handles Escape again after the Export dialog closes, by cancelling the draft', async () => {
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
