import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { App } from '../../app';
import type { Point } from '../../map/coordinates';
import type { MapLayer } from '../../map/layers';
import { EditorStore, type LabelEditing, type LayerVisibility, type PathEditing } from '../editor-store';
import type { ToolId } from '../tools';

/**
 * The Layers list inside the whole editor (P1 LAYERS L1, AC1, AC9, AC14, AC16): where it sits, that the
 * three landmarks stay single, that Delete and Backspace cannot remove an item of a hidden layer, that the
 * status line shows the hidden-layer note, and that the toggles follow New. Under jsdom MapCanvas builds no
 * layers, so nothing here looks at pixels. State is read from the store and the project arrays.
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

describe('Layers list in the editor', () => {
  let fixture: ComponentFixture<App>;
  let store: EditorStore;
  let vis: LayerVisibility;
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
    vis = store as unknown as LayerVisibility;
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

  describe('placement', () => {
    it('holds exactly one Layers list with the visible heading Layers', () => {
      const list = layersList();
      const headings = all('h1, h2, h3, h4, h5, h6, [role="heading"]', list).map(text);
      expect(headings).toContain('Layers');
    });

    it('sits before the Tools strip and outside the menu bar, the Tools strip and the Properties panel', () => {
      const list = layersList();
      const menuBar = one('[aria-label="Menu bar"]');
      const tools = one('[aria-label="Tools"]');
      const properties = one('[aria-label="Properties"]');
      for (const region of [menuBar, tools, properties]) {
        expect(region.contains(list), 'the list is not inside the region').toBe(false);
        expect(list.contains(region), 'the region is not inside the list').toBe(false);
      }
      // The list precedes the Tools strip in DOM order, so it is above it in the left column and before it in tab order.
      expect(Boolean(list.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
      expect(list.closest('app-toolbar')).toBeTruthy();
      // The eight eye toggles (P1 LAYERS L2 adds lock toggles, which layer-list-locks.spec.ts covers).
      expect(
        all<HTMLButtonElement>('button', list).filter((b) => /^(Hide|Show) /.test(b.getAttribute('aria-label') ?? '')).length,
      ).toBe(8);
    });

    it('leaves the Menu bar, Tools and Properties landmarks single', () => {
      expect(layersList()).toBeTruthy();
      expect(all('[aria-label="Menu bar"]').length).toBe(1);
      expect(all('[aria-label="Tools"]').length).toBe(1);
      expect(all('[aria-label="Properties"]').length).toBe(1);
    });

    it('adds no button to the menu bar and none without aria-pressed to the Tools strip', () => {
      expect(layersList()).toBeTruthy();
      const bar = one('[aria-label="Menu bar"]');
      const labelsInBar = all<HTMLButtonElement>('button', bar).map(text);
      expect(labelsInBar.slice(-6)).toEqual(['Undo', 'Redo', 'Move compass', 'Zoom out', 'Zoom in', 'Reset view']);
      expect(all('button[aria-label^="Hide"], button[aria-label^="Show"]', bar)).toEqual([]);
      for (const b of all<HTMLButtonElement>('button', one('[aria-label="Tools"]'))) {
        expect(b.hasAttribute('aria-pressed'), text(b)).toBe(true);
      }
    });
  });

  describe('clicking in the editor', () => {
    it('hides and shows Symbols through the toggle and renames it', async () => {
      const hide = toggle('Hide Symbols');
      expect(hide).toBeDefined();
      hide?.click();
      await settle(fixture);
      expect(vis.isLayerHidden('symbols')).toBe(true);
      expect(toggle('Hide Symbols')).toBeUndefined();
      const show = toggle('Show Symbols');
      expect(show).toBeDefined();
      show?.click();
      await settle(fixture);
      expect(vis.isLayerHidden('symbols')).toBe(false);
      expect(toggle('Hide Symbols')).toBeDefined();
    });

    it('shows every toggle as Hide after New', async () => {
      toggle('Hide Water')?.click();
      toggle('Hide Labels')?.click();
      await settle(fixture);
      expect([...vis.hiddenLayers()]).toEqual(['labels', 'water']);
      expect(toggle('Show Water')).toBeDefined();
      store.newProject();
      await settle(fixture);
      expect([...vis.hiddenLayers()]).toEqual([]);
      for (const layer of ['Labels', 'Symbols', 'Paths', 'Land', 'Water']) {
        expect(toggle(`Hide ${layer}`), layer).toBeDefined();
        expect(toggle(`Show ${layer}`), layer).toBeUndefined();
      }
    });
  });

  describe('the status line', () => {
    it('adds the hidden-layer note of the active tool and drops it when the layer is shown', async () => {
      const status = one('[data-testid="status"]');
      store.selectTool(tid('select-symbol'));
      await settle(fixture);
      expect(text(status)).toBe('Select symbol');
      toggle('Hide Symbols')?.click();
      await settle(fixture);
      expect(text(status)).toBe('Select symbol · Symbols layer hidden');
      store.selectTool(tid('land'));
      await settle(fixture);
      expect(text(status)).toBe('Terrain brush: Land · Size 32');
      toggle('Show Symbols')?.click();
      store.selectTool(tid('select-symbol'));
      await settle(fixture);
      expect(text(status)).toBe('Select symbol');
    });
  });

  describe('Delete and Backspace', () => {
    const KEYS = ['Delete', 'Backspace'];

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

    const counts = (): number[] => [store.project.symbols.length, store.project.paths.length, store.project.labels.length];

    it('removes no item of a hidden layer, and removes it again once the layer is shown', async () => {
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
          expect(vis.setLayerVisible(layer, false), `hide ${layer}`).toBe(true);
          await settle(fixture);
          key({ key: keyName });
          expect(counts()[slot], `${layer} ${keyName} hidden`).toBe(1);

          // The same keys do act again once the layer is shown and the item is selected again.
          expect(vis.setLayerVisible(layer, true), `show ${layer}`).toBe(true);
          await settle(fixture);
          placeAndSelectAgain(layer);
          key({ key: keyName });
          expect(counts()[slot], `${layer} ${keyName} shown`).toBe(0);
        }
      }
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
