import { ComponentFixture, TestBed } from '@angular/core/testing';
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

describe('MapEditor', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
  });

  function paint(x: number, y: number): void {
    store.selectTool('land');
    store.beginStroke({ x, y });
    store.endStroke();
  }

  describe('composition', () => {
    it('contains the toolbar and the map canvas', () => {
      expect(root.querySelector('app-toolbar')).toBeTruthy();
      expect(root.querySelector('app-map-canvas')).toBeTruthy();
    });

    it('shows the initial status and coordinates', () => {
      expect(root.querySelector('[data-testid="status"]')?.textContent?.trim()).toBe(
        'Terrain brush: Land · Size 32',
      );
      expect(root.querySelector('[data-testid="coordinates"]')?.textContent?.trim()).toBe('—');
    });

    it('updates the status and coordinates from the store', async () => {
      store.selectTool('forest');
      store.setBrushRadius(80);
      store.setPointer({ x: 100.7, y: 5.2 });
      await settle(fixture);
      expect(root.querySelector('[data-testid="status"]')?.textContent?.trim()).toBe(
        'Biome brush: Forest · Size 80',
      );
      expect(root.querySelector('[data-testid="coordinates"]')?.textContent?.trim()).toBe(
        'x: 100, y: 5',
      );
      store.selectTool('pan');
      store.setPointer(null);
      await settle(fixture);
      expect(root.querySelector('[data-testid="status"]')?.textContent?.trim()).toBe('Pan');
      expect(root.querySelector('[data-testid="coordinates"]')?.textContent?.trim()).toBe('—');
    });

    it('renders the canvas fallback under jsdom without throwing', () => {
      expect(root.textContent).toContain('Canvas rendering is not available in this browser.');
    });

    it('provides its own store per editor', () => {
      const other = TestBed.createComponent(MapEditor);
      const otherStore = other.debugElement.injector.get(EditorStore);
      expect(otherStore).not.toBe(store);
      expect(otherStore.project).not.toBe(store.project);
    });
  });

  describe('keyboard shortcuts', () => {
    it('undoes with Ctrl+Z and prevents the default', () => {
      paint(1000, 1000);
      const event = key({ key: 'z', ctrlKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      expect(store.project.terrain.every((v) => v === 0)).toBe(true);
    });

    it('undoes with Cmd+Z', () => {
      paint(1000, 1000);
      const event = key({ key: 'z', metaKey: true });
      expect(event.defaultPrevented).toBe(true);
      expect(store.canUndo()).toBe(false);
    });

    it('redoes with Ctrl+Shift+Z, Cmd+Shift+Z and Ctrl+Y', () => {
      paint(1000, 1000);
      const painted = new Uint8Array(store.project.terrain);

      for (const init of [
        { key: 'Z', ctrlKey: true, shiftKey: true },
        { key: 'Z', metaKey: true, shiftKey: true },
        { key: 'y', ctrlKey: true },
      ] as KeyboardEventInit[]) {
        key({ key: 'z', ctrlKey: true });
        expect(store.canRedo()).toBe(true);
        const event = key(init);
        expect(event.defaultPrevented).toBe(true);
        expect(store.canRedo()).toBe(false);
        expect(store.canUndo()).toBe(true);
        expect(new Uint8Array(store.project.terrain)).toEqual(painted);
      }
    });

    it('ignores plain keys, other shortcuts and does not prevent them', () => {
      paint(1000, 1000);
      for (const init of [
        { key: 'z' },
        { key: 'Z', shiftKey: true },
        { key: 'y' },
        { key: 's', ctrlKey: true },
        { key: 'Enter' },
      ] as KeyboardEventInit[]) {
        const event = key(init);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
    });

    it('ignores shortcuts typed into the brush size input', () => {
      paint(1000, 1000);
      const input = root.querySelector('#brush-size') as HTMLInputElement;
      const event = key({ key: 'z', ctrlKey: true }, input);
      expect(event.defaultPrevented).toBe(false);
      expect(store.canUndo()).toBe(true);
    });

    it('ignores shortcuts typed into other text fields', () => {
      paint(1000, 1000);
      for (const tag of ['input', 'textarea', 'select']) {
        const el = document.createElement(tag);
        document.body.appendChild(el);
        const event = key({ key: 'z', ctrlKey: true }, el);
        el.remove();
        expect(event.defaultPrevented).toBe(false);
      }
      expect(store.canUndo()).toBe(true);
    });

    it('stops listening once the editor is destroyed', () => {
      paint(1000, 1000);
      fixture.destroy();
      const event = key({ key: 'z', ctrlKey: true });
      expect(event.defaultPrevented).toBe(false);
      expect(store.canUndo()).toBe(true);
    });
  });
});
