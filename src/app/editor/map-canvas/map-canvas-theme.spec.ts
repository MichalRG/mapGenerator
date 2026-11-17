import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type ThemeChoice } from '../editor-store';
import { MapEditor } from '../map-editor/map-editor';
import type { ToolId } from '../tools';
import { MapCanvas } from './map-canvas';

/**
 * Under jsdom the 2D context is null, so MapCanvas builds no layers and the pixels of a theme switch
 * cannot be checked here (the browser check covers them). These specs pin what jsdom can show: a theme
 * switch never throws, not even asynchronously, while a canvas is mounted or after it is torn down, and
 * the Theme select behaves as a typing target for editor shortcuts and canvas presses.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/** RxJS 7 reports a throwing subscriber on a later macrotask; the run fails on any unhandled error. */
const nextMacrotask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const tid = (id: string): ToolId => id as unknown as ToolId;

describe('MapCanvas with a theme switch (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let choice: ThemeChoice;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    choice = store as unknown as ThemeChoice;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('switches through every theme without throwing, synchronously or on a later tick', async () => {
    for (const theme of ['parchment', 'monochrome', 'coloured'] as const) {
      expect(() => choice.setTheme(theme), theme).not.toThrow();
      expect(choice.theme(), theme).toBe(theme);
    }
    await nextMacrotask();
    await settle(fixture);
  });

  it('switches while a path draft is open without throwing', async () => {
    store.selectTool(tid('draw-path'));
    store.addPathPoint({ x: 100, y: 100 });
    store.addPathPoint({ x: 300, y: 200 });
    expect(() => choice.setTheme('monochrome')).not.toThrow();
    await nextMacrotask();
    await settle(fixture);
    expect(choice.theme()).toBe('monochrome');
  });

  it('still switches after a project replacement and after the canvas is destroyed', async () => {
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    expect(() => choice.setTheme('parchment')).not.toThrow();
    fixture.destroy();
    expect(() => choice.setTheme('monochrome')).not.toThrow();
    expect(choice.theme()).toBe('monochrome');
    await nextMacrotask();
  });
});

describe('MapEditor with the Theme select focused (jsdom, 2D context forced to null)', () => {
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

  const themeSelect = (): HTMLSelectElement => {
    const found = root.querySelector<HTMLSelectElement>('nav.menu-bar select#map-theme');
    expect(found, 'the Theme select in the menu bar').not.toBeNull();
    return found as HTMLSelectElement;
  };

  function key(init: KeyboardEventInit, target: EventTarget): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  function placeAndSelectSymbol(): void {
    store.selectTool(tid('place-symbol'));
    store.placeSymbol({ x: 200, y: 200 });
    store.selectTool(tid('select-symbol'));
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    expect(store.selectedSymbolIndex()).toBe(0);
  }

  it('acts on no undo or redo shortcut while the select has focus', () => {
    placeAndSelectSymbol();
    const select = themeSelect();
    select.focus();
    expect(document.activeElement).toBe(select);
    key({ key: 'z', ctrlKey: true }, select);
    expect(store.project.symbols.length).toBe(1);
    expect(store.canUndo()).toBe(true);
  });

  it('does not redo on Ctrl+Y or Ctrl+Shift+Z while the select has focus', () => {
    placeAndSelectSymbol();
    store.undo();
    expect(store.project.symbols.length).toBe(0);
    expect(store.canRedo()).toBe(true);
    const select = themeSelect();
    select.focus();
    key({ key: 'y', ctrlKey: true }, select);
    key({ key: 'Z', ctrlKey: true, shiftKey: true }, select);
    expect(store.project.symbols.length).toBe(0);
    expect(store.canRedo()).toBe(true);
  });

  it('does not delete the selected symbol on Delete or Backspace while the select has focus', () => {
    placeAndSelectSymbol();
    const select = themeSelect();
    select.focus();
    key({ key: 'Delete' }, select);
    key({ key: 'Backspace' }, select);
    expect(store.project.symbols.length).toBe(1);
    expect(store.selectedSymbolIndex()).toBe(0);
  });

  it('blurs the focused select when the canvas is pressed, without changing the theme', async () => {
    const select = themeSelect();
    select.focus();
    expect(document.activeElement).toBe(select);
    const canvas = fixture.debugElement.query(By.directive(MapCanvas)).componentInstance as MapCanvas;
    const handlers = canvas as unknown as { onPointerDown(e: unknown): void; onPointerEnd(e: unknown): void };
    const press = { button: 0, clientX: 300, clientY: 300, pointerId: 1, preventDefault: () => undefined };
    handlers.onPointerDown(press);
    handlers.onPointerEnd(press);
    expect(document.activeElement).not.toBe(select);
    expect((store as unknown as ThemeChoice).theme()).toBe('coloured');
  });
});
