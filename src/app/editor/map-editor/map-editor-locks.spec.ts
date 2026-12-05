import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { App } from '../../app';
import type { Point } from '../../map/coordinates';
import type { MapLayer } from '../../map/layers';
import { EditorStore, type LabelEditing, type LayerLocking, type PathEditing } from '../editor-store';
import type { ToolId } from '../tools';

/**
 * Layer locks inside the whole editor (P1 LAYERS L2, AC12, AC20): Delete and Backspace remove nothing
 * of a locked layer but still reach an unlocked kind further down the chain, the lock toggles live
 * only in the Layers list, and the status bar shows the lock note and follows tool and lock changes.
 * Under jsdom MapCanvas builds no layers, so nothing here looks at pixels. State is read from the store
 * and the project arrays. Undo depth is read last in a test (owner rule 7).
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

describe('Layer locks in the editor', () => {
  let fixture: ComponentFixture<App>;
  let store: EditorStore;
  let locks: LayerLocking;
  let paths: PathEditing;
  let labels: LabelEditing;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
    locks = store as unknown as LayerLocking;
    paths = store as unknown as PathEditing;
    labels = store as unknown as LabelEditing;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const one = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T => {
    const found = all<T>(selector, scope);
    expect(found.length, `expected exactly one ${selector}`).toBe(1);
    return found[0];
  };
  const text = (el: Element): string => el.textContent?.trim() ?? '';
  const layersList = (): HTMLElement => one('[aria-label="Layers"]');
  const toggle = (name: string): HTMLButtonElement | undefined =>
    all<HTMLButtonElement>('button', layersList()).find((b) => b.getAttribute('aria-label') === name);

  function undoDepth(): number {
    let steps = 0;
    while (store.canUndo()) {
      store.undo();
      steps++;
    }
    for (let i = 0; i < steps; i++) store.redo();
    return steps;
  }

  const counts = (): number[] => [store.project.symbols.length, store.project.paths.length, store.project.labels.length];

  function placeAndSelect(kind: MapLayer): void {
    if (kind === 'symbols') {
      store.selectTool(tid('place-symbol'));
      store.placeSymbol(pt(500, 500));
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt(pt(500, 500));
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(0);
    } else if (kind === 'paths') {
      store.selectTool(tid('draw-path'));
      paths.addPathPoint(pt(100, 100));
      paths.addPathPoint(pt(400, 100));
      paths.finishPath();
      store.selectTool(tid('select-path'));
      paths.selectPathAt(pt(250, 100));
      paths.endPathDrag();
      expect(paths.selectedPathIndex()).toBe(0);
    } else {
      store.selectTool(tid('add-label'));
      labels.placeLabel(pt(500, 500));
      store.selectTool(tid('select-label'));
      labels.selectLabelAt(pt(500, 500));
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(0);
    }
  }

  describe('the lock toggles in the document', () => {
    it('puts one Lock toggle per layer inside the Layers list and none anywhere else', () => {
      const list = layersList();
      const inList = all<HTMLButtonElement>('button', list).filter((b) => /^(Lock|Unlock) /.test(b.getAttribute('aria-label') ?? ''));
      expect(inList.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Lock Labels',
        'Lock Crests',
        'Lock Resources',
        'Lock Symbols',
        'Lock Paths',
        'Lock Regions',
        'Lock Land',
        'Lock Water',
      ]);
      const everywhere = all<HTMLButtonElement>('button').filter((b) => /^(Lock|Unlock) /.test(b.getAttribute('aria-label') ?? ''));
      expect(everywhere.length).toBe(8);
    });

    it('locks and unlocks Symbols through the toggle in the editor and renames it', async () => {
      toggle('Lock Symbols')?.click();
      await settle(fixture);
      expect(locks.isLayerLocked('symbols')).toBe(true);
      expect(toggle('Lock Symbols')).toBeUndefined();
      toggle('Unlock Symbols')?.click();
      await settle(fixture);
      expect(locks.isLayerLocked('symbols')).toBe(false);
      expect(toggle('Lock Symbols')).toBeDefined();
    });
  });

  describe('the status line', () => {
    it('adds the lock note of the active tool and drops it when the layer is unlocked', async () => {
      const status = one('[data-testid="status"]');
      store.selectTool(tid('select-symbol'));
      await settle(fixture);
      expect(text(status)).toBe('Select symbol');
      toggle('Lock Symbols')?.click();
      await settle(fixture);
      expect(text(status)).toBe('Select symbol · Symbols layer locked');
      store.selectTool(tid('land'));
      await settle(fixture);
      expect(text(status)).toBe('Terrain brush: Land · Size 32');
      toggle('Lock Land')?.click();
      await settle(fixture);
      expect(text(status)).toBe('Terrain brush: Land · Size 32 · Land layer locked');
      toggle('Lock Water')?.click();
      await settle(fixture);
      expect(text(status)).toBe('Terrain brush: Land · Size 32 · Land layer locked · Water layer locked');
      toggle('Unlock Land')?.click();
      toggle('Unlock Water')?.click();
      toggle('Unlock Symbols')?.click();
      store.selectTool(tid('select-symbol'));
      await settle(fixture);
      expect(text(status)).toBe('Select symbol');
    });

    it('shows the hidden note before the locked note in the status bar', async () => {
      const status = one('[data-testid="status"]');
      store.selectTool(tid('select-symbol'));
      toggle('Hide Symbols')?.click();
      toggle('Lock Symbols')?.click();
      await settle(fixture);
      expect(text(status)).toBe('Select symbol · Symbols layer hidden · Symbols layer locked');
    });
  });

  describe('Delete and Backspace', () => {
    const KEYS = ['Delete', 'Backspace'];

    it('remove no item of a locked layer, and add no undo step', async () => {
      const cases: Array<[MapLayer, number]> = [
        ['symbols', 0],
        ['paths', 1],
        ['labels', 2],
      ];
      for (const [layer, slot] of cases) {
        for (const keyName of KEYS) {
          store.newProject();
          await settle(fixture);
          placeAndSelect(layer);
          expect(counts()[slot], `${layer} ${keyName} before`).toBe(1);
          expect(locks.setLayerLocked(layer, true), `lock ${layer}`).toBe(true);
          expect(locks.isLayerLocked(layer)).toBe(true);
          await settle(fixture);
          key({ key: keyName });
          expect(counts()[slot], `${layer} ${keyName} locked`).toBe(1);

          // The item can be selected again only after the unlock, and then the same keys act again.
          expect(locks.setLayerLocked(layer, false), `unlock ${layer}`).toBe(true);
          await settle(fixture);
          placeAndSelectAgain(layer);
          key({ key: keyName });
          expect(counts()[slot], `${layer} ${keyName} unlocked`).toBe(0);
        }
      }
    });

    it('keep the one setup step of a locked layer in the history, with no step for the key', async () => {
      placeAndSelect('symbols');
      locks.setLayerLocked('symbols', true);
      await settle(fixture);
      key({ key: 'Delete' });
      key({ key: 'Backspace' });
      expect(counts()).toEqual([1, 0, 0]);
      expect(undoDepth()).toBe(1);
    });

    it('still delete the selected path when only Symbols is locked, and when only Labels is locked', async () => {
      for (const other of ['symbols', 'labels'] as MapLayer[]) {
        for (const keyName of KEYS) {
          store.newProject();
          await settle(fixture);
          store.selectTool(tid('place-symbol'));
          store.placeSymbol(pt(700, 300));
          placeAndSelect('paths');
          expect(locks.setLayerLocked(other, true), `lock ${other}`).toBe(true);
          expect(locks.isLayerLocked(other)).toBe(true);
          await settle(fixture);
          expect(paths.selectedPathIndex()).toBe(0);
          key({ key: keyName });
          expect(store.project.paths.length, `${other} locked, ${keyName}`).toBe(0);
          expect(store.project.symbols.length).toBe(1);
        }
      }
    });

    it('still delete the selected symbol when only Paths and Labels are locked', async () => {
      placeAndSelect('symbols');
      locks.setLayerLocked('paths', true);
      locks.setLayerLocked('labels', true);
      await settle(fixture);
      key({ key: 'Delete' });
      expect(store.project.symbols.length).toBe(0);
    });

    /** Reselects the one existing item through its Select tool (the item stays; only the selection returns). */
    function placeAndSelectAgain(kind: MapLayer): void {
      if (kind === 'symbols') {
        store.selectTool(tid('select-symbol'));
        store.selectSymbolAt(pt(500, 500));
        store.endSymbolDrag();
        expect(store.selectedSymbolIndex()).toBe(0);
      } else if (kind === 'paths') {
        store.selectTool(tid('select-path'));
        paths.selectPathAt(pt(250, 100));
        paths.endPathDrag();
        expect(paths.selectedPathIndex()).toBe(0);
      } else {
        store.selectTool(tid('select-label'));
        labels.selectLabelAt(pt(500, 500));
        labels.endLabelDrag();
        expect(labels.selectedLabelIndex()).toBe(0);
      }
    }
  });
});
