import { ComponentFixture, TestBed } from '@angular/core/testing';
import { setProjectLayerOrder } from '../../map/layer-order';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore, type LayerLocking, type LayerOrdering, type LayerVisibility } from '../editor-store';
import { LayerList } from './layer-list';

/**
 * The move controls of the Layers list (P1 LAYERS L3, AC26 to AC30), mounted alone with a real
 * EditorStore. It checks behaviour only: the rows in display order, 'Move <Layer> up' and
 * 'Move <Layer> down' buttons in the four item rows, disabled at the ends, a store that follows every
 * click and every change made elsewhere, focus kept after a move, and the eye and lock toggles that stay
 * in their row. It pins no markup, no class names and no glyph shapes.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

type Id = string;

const NAMES: Record<Id, string> = { labels: 'Labels', crests: 'Crests', resources: 'Resources', symbols: 'Symbols', paths: 'Paths', regions: 'Regions', land: 'Land', water: 'Water' };
const DEFAULT_ROWS: Id[] = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions', 'land', 'water'];
const ITEMS: Id[] = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions'];
const setStoredOrder = setProjectLayerOrder as unknown as (project: unknown, order: readonly string[]) => void;

describe('LayerList move controls (mounted alone)', () => {
  let fixture: ComponentFixture<LayerList>;
  let store: EditorStore;
  let ord: LayerOrdering;
  let vis: LayerVisibility;
  let locks: LayerLocking;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [LayerList], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(LayerList);
    store = TestBed.inject(EditorStore);
    ord = store as unknown as LayerOrdering;
    vis = store as unknown as LayerVisibility;
    locks = store as unknown as LayerLocking;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function list(): HTMLElement {
    const found = Array.from(root.querySelectorAll<HTMLElement>('[aria-label="Layers"]'));
    if (root.matches('[aria-label="Layers"]')) found.unshift(root);
    expect(found.length, 'exactly one element named Layers').toBe(1);
    return found[0];
  }

  const labelOf = (b: Element): string => b.getAttribute('aria-label') ?? '';
  const buttons = (scope: ParentNode = list()): HTMLButtonElement[] => Array.from(scope.querySelectorAll<HTMLButtonElement>('button'));
  const eyes = (scope: ParentNode = list()): HTMLButtonElement[] => buttons(scope).filter((b) => /^(Hide|Show) /.test(labelOf(b)));
  const lockToggles = (scope: ParentNode = list()): HTMLButtonElement[] => buttons(scope).filter((b) => /^(Lock|Unlock) /.test(labelOf(b)));
  const moveButtons = (scope: ParentNode = list()): HTMLButtonElement[] => buttons(scope).filter((b) => /^Move /.test(labelOf(b)));

  function idOfEye(eye: HTMLButtonElement): Id {
    const name = labelOf(eye).replace(/^(Hide|Show) /, '');
    const id = Object.keys(NAMES).find((key: string) => NAMES[key] === name);
    if (!id) throw new Error(`no layer named ${name}`);
    return id;
  }

  /** The widest ancestor of an eye toggle inside the list that holds no other eye toggle: its row. */
  function rowOf(eye: HTMLButtonElement): HTMLElement {
    const scope = list();
    let row: HTMLElement = eye;
    while (row.parentElement && row.parentElement !== scope && eyes(row.parentElement).length === 1) row = row.parentElement;
    return row;
  }

  /** The layer ids in the order of the rows, read from the eye toggles in DOM order. */
  const rowIds = (): Id[] => eyes().map((eye: HTMLButtonElement) => idOfEye(eye));

  function rowFor(id: Id): HTMLElement {
    const eye = eyes().find((e: HTMLButtonElement) => idOfEye(e) === id);
    if (!eye) throw new Error(`no row for ${id}`);
    return rowOf(eye);
  }

  function move(id: Id, direction: 'up' | 'down'): HTMLButtonElement {
    const button = moveButtons().find((b) => labelOf(b) === `Move ${NAMES[id]} ${direction}`);
    if (!button) throw new Error(`no button Move ${NAMES[id]} ${direction}`);
    return button;
  }

  async function press(id: Id, direction: 'up' | 'down'): Promise<void> {
    const button = move(id, direction);
    button.focus();
    button.click();
    await settle(fixture);
  }

  describe('the rows', () => {
    it('shows Labels, Symbols, Paths, Regions, Land and Water with the default order, the item rows holding their move buttons', () => {
      expect(moveButtons().length).toBeGreaterThan(0);
      expect(rowIds()).toEqual(DEFAULT_ROWS);
      for (const id of ITEMS) expect(moveButtons(rowFor(id)).length, `${id} row`).toBe(2);
    });

    it('shows the rows in the new order after each move, with Land and Water fixed at the bottom', async () => {
      await press('symbols', 'up');
      expect(rowIds()).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions', 'land', 'water']);
      await press('paths', 'up');
      expect(rowIds()).toEqual(['labels', 'crests', 'symbols', 'paths', 'resources', 'regions', 'land', 'water']);
      await press('symbols', 'down');
      expect(rowIds()).toEqual(['labels', 'crests', 'paths', 'symbols', 'resources', 'regions', 'land', 'water']);
      await press('paths', 'up');
      expect(rowIds()).toEqual(['labels', 'paths', 'crests', 'symbols', 'resources', 'regions', 'land', 'water']);
      expect([...ord.layerOrder()]).toEqual(['labels', 'paths', 'crests', 'symbols', 'resources', 'regions']);
    });

    it('follows a move that the store made elsewhere, and a move back to the default', async () => {
      expect(ord.moveLayer('paths', 'up')).toBe(true);
      await settle(fixture);
      expect(rowIds()).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions', 'land', 'water']);
      expect(ord.moveLayer('paths', 'down')).toBe(true);
      await settle(fixture);
      expect(rowIds()).toEqual(DEFAULT_ROWS);
    });

    it('shows the stored order of an opened file, and the default again after New', async () => {
      const source = createMapProject({ width: 64, height: 48 });
      setStoredOrder(source, ['paths', 'symbols', 'labels', 'regions']);
      const result = parseProjectFile(serializeProject(source));
      if (!result.ok) throw new Error(result.error);
      store.loadProject(result.project);
      await settle(fixture);
      expect(rowIds()).toEqual(['paths', 'crests', 'resources', 'symbols', 'labels', 'regions', 'land', 'water']);
      // The disabled ends follow the opened order too.
      expect(move('paths', 'up').disabled).toBe(true);
      expect(move('regions', 'down').disabled).toBe(true);
      expect(move('labels', 'down').disabled).toBe(false);
      expect(move('labels', 'up').disabled).toBe(false);
      store.newProject();
      await settle(fixture);
      expect(rowIds()).toEqual(DEFAULT_ROWS);
      expect(move('labels', 'up').disabled).toBe(true);
      expect(move('regions', 'down').disabled).toBe(true);
    });
  });

  describe('the move buttons', () => {
    it('are named Move <Layer> up and Move <Layer> down for Labels, Crests, Resources, Symbols, Paths and Regions, in the accessible name and the title', () => {
      const names = moveButtons().map((b) => labelOf(b));
      expect([...names].sort()).toEqual(
        ['Move Labels down', 'Move Labels up', 'Move Crests down', 'Move Crests up', 'Move Resources down', 'Move Resources up', 'Move Paths down', 'Move Paths up', 'Move Regions down', 'Move Regions up', 'Move Symbols down', 'Move Symbols up'].sort(),
      );
      for (const b of moveButtons()) {
        expect(b.getAttribute('title'), labelOf(b)).toBe(labelOf(b));
        expect(b.tagName).toBe('BUTTON');
        expect(b.getAttribute('type')).toBe('button');
      }
      for (const id of ITEMS) {
        const own = moveButtons(rowFor(id)).map((b) => labelOf(b));
        expect([...own].sort(), id).toEqual([`Move ${NAMES[id]} down`, `Move ${NAMES[id]} up`].sort());
      }
    });

    it('are in the item rows only: the Land and Water rows hold no move controls', () => {
      for (const id of ITEMS) expect(moveButtons(rowFor(id)).length, `${id} row has move buttons`).toBe(2);
      expect(eyes().length).toBe(8);
      for (const id of ['land', 'water']) {
        const row = rowFor(id);
        expect(row.textContent ?? '', `${id} row names its layer`).toContain(NAMES[id]);
        expect(moveButtons(row).length, `${id} row`).toBe(0);
      }
    });

    it('have no text, an aria-hidden glyph, no aria-pressed and no checkbox, radio or switch role', () => {
      const all = moveButtons();
      expect(all.length).toBe(12);
      for (const b of all) {
        expect((b.textContent ?? '').trim(), labelOf(b)).toBe('');
        const glyph = b.querySelector('svg');
        expect(glyph, `${labelOf(b)} has a glyph`).not.toBeNull();
        expect(glyph?.getAttribute('aria-hidden'), `${labelOf(b)} glyph`).toBe('true');
        expect(b.hasAttribute('aria-pressed'), labelOf(b)).toBe(false);
        expect(['radio', 'checkbox', 'switch']).not.toContain(b.getAttribute('role'));
      }
      expect(list().querySelectorAll('input[type="checkbox"], input[type="radio"], [role="radio"], [role="checkbox"], [role="switch"]').length).toBe(0);
      expect(list().querySelectorAll('[draggable="true"]').length).toBe(0);
    });

    it('are reachable by keyboard: enabled buttons are in the Tab order', () => {
      for (const b of moveButtons()) {
        if (!b.disabled) expect(b.tabIndex, labelOf(b)).toBeGreaterThanOrEqual(0);
      }
      expect(moveButtons().some((b) => !b.disabled)).toBe(true);
    });
  });

  describe('the disabled ends', () => {
    it('disables only the top item row up and the bottom item row down, with the native attribute', () => {
      expect(moveButtons().length).toBe(12);
      for (const b of moveButtons()) {
        const topUp = labelOf(b) === 'Move Labels up';
        const bottomDown = labelOf(b) === 'Move Regions down';
        expect(b.disabled, labelOf(b)).toBe(topUp || bottomDown);
        expect(b.hasAttribute('disabled'), labelOf(b)).toBe(topUp || bottomDown);
      }
    });

    it('recomputes the disabled ends after every move', async () => {
      await press('paths', 'up');
      // Order: Labels, Crests, Resources, Paths, Symbols, Regions.
      for (const b of moveButtons()) {
        const topUp = labelOf(b) === 'Move Labels up';
        const bottomDown = labelOf(b) === 'Move Regions down';
        expect(b.disabled, `after Paths up, ${labelOf(b)}`).toBe(topUp || bottomDown);
      }
      await press('paths', 'up');
      await press('paths', 'up');
      await press('paths', 'up');
      // Order: Paths, Labels, Crests, Resources, Symbols, Regions.
      for (const b of moveButtons()) {
        const topUp = labelOf(b) === 'Move Paths up';
        const bottomDown = labelOf(b) === 'Move Regions down';
        expect(b.disabled, `after Paths up twice, ${labelOf(b)}`).toBe(topUp || bottomDown);
      }
    });
  });

  describe('clicking', () => {
    it('calls the store move once and changes the order and the settings as the store does', async () => {
      const spy = vi.spyOn(store as unknown as LayerOrdering, 'moveLayer');
      move('symbols', 'up').click();
      await settle(fixture);
      expect(spy).toHaveBeenCalledTimes(1);
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
      expect((store.project.settings as unknown as Record<string, unknown>)['layerOrder']).toEqual(['labels', 'crests', 'symbols', 'resources', 'paths', 'regions']);
      expect(store.canUndo()).toBe(false);
    });

    it('does nothing for a disabled button', async () => {
      const spy = vi.spyOn(store as unknown as LayerOrdering, 'moveLayer');
      const top = move('labels', 'up');
      expect(top.disabled).toBe(true);
      top.click();
      await settle(fixture);
      expect(spy).not.toHaveBeenCalled();
      expect([...ord.layerOrder()]).toEqual(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions']);
      // Anchor: an enabled button of the same row does move the layer.
      move('labels', 'down').click();
      await settle(fixture);
      expect(spy).toHaveBeenCalledTimes(1);
      expect([...ord.layerOrder()]).toEqual(['crests', 'labels', 'resources', 'symbols', 'paths', 'regions']);
    });
  });

  describe('focus', () => {
    it('keeps the focus on the same-named button of the moved layer while it is still enabled', async () => {
      await press('paths', 'up');
      expect(rowIds()).toEqual(['labels', 'crests', 'resources', 'paths', 'symbols', 'regions', 'land', 'water']);
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).toBe(move('paths', 'up'));
      await press('labels', 'down');
      expect(rowIds()).toEqual(['crests', 'labels', 'resources', 'paths', 'symbols', 'regions', 'land', 'water']);
      expect(document.activeElement).toBe(move('labels', 'down'));
    });

    it('moves the focus to the other move button of the row when the pressed one became disabled', async () => {
      await press('paths', 'up');
      await press('paths', 'up');
      await press('paths', 'up');
      await press('paths', 'up');
      expect(rowIds()).toEqual(['paths', 'labels', 'crests', 'resources', 'symbols', 'regions', 'land', 'water']);
      expect(move('paths', 'up').disabled).toBe(true);
      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).toBe(move('paths', 'down'));
      await press('symbols', 'up');
      await press('symbols', 'down');
      await press('symbols', 'down');
      expect(rowIds()).toEqual(['paths', 'labels', 'crests', 'resources', 'regions', 'symbols', 'land', 'water']);
      expect(move('symbols', 'down').disabled).toBe(true);
      expect(document.activeElement).toBe(move('symbols', 'up'));
    });
  });

  describe('the eye and lock toggles stay in their row', () => {
    it('keeps exactly one eye and one lock toggle per row, the lock after the eye, in every order', async () => {
      const orders: Id[][] = [];
      for (const [layer, direction] of [['symbols', 'up'], ['labels', 'down'], ['paths', 'up'], ['symbols', 'down']] as const) {
        await press(layer, direction);
        orders.push(rowIds().slice(0, 6));
        for (const id of DEFAULT_ROWS) {
          const row = rowFor(id);
          expect(eyes(row).length, `${id} eyes`).toBe(1);
          expect(lockToggles(row).length, `${id} locks`).toBe(1);
          expect(
            Boolean(eyes(row)[0].compareDocumentPosition(lockToggles(row)[0]) & Node.DOCUMENT_POSITION_FOLLOWING),
            `${id} lock follows eye`,
          ).toBe(true);
          expect(labelOf(eyes(row)[0])).toMatch(new RegExp(`^(Hide|Show) ${NAMES[id]}$`));
          expect(labelOf(lockToggles(row)[0])).toMatch(new RegExp(`^(Lock|Unlock) ${NAMES[id]}$`));
        }
      }
      expect(new Set(orders.map((o: Id[]) => o.join())).size).toBe(4);
    });

    it('moves a hidden or locked layer with its toggles and its looks, and keeps both states', async () => {
      expect(vis.setLayerVisible('symbols', false)).toBe(true);
      expect(locks.setLayerLocked('paths', true)).toBe(true);
      await settle(fixture);
      const hiddenBefore = rowFor('symbols').outerHTML.replace(/<button[\s\S]*?<\/button>/g, '');
      await press('symbols', 'up');
      await press('paths', 'up');
      await press('paths', 'up');
      expect(rowIds()).toEqual(['labels', 'crests', 'paths', 'symbols', 'resources', 'regions', 'land', 'water']);
      expect(labelOf(eyes(rowFor('symbols'))[0])).toBe('Show Symbols');
      expect(labelOf(lockToggles(rowFor('symbols'))[0])).toBe('Lock Symbols');
      expect(labelOf(eyes(rowFor('paths'))[0])).toBe('Hide Paths');
      expect(labelOf(lockToggles(rowFor('paths'))[0])).toBe('Unlock Paths');
      expect(rowFor('symbols').outerHTML.replace(/<button[\s\S]*?<\/button>/g, '')).toBe(hiddenBefore);
      expect(vis.isLayerHidden('symbols')).toBe(true);
      expect(locks.isLayerLocked('paths')).toBe(true);
      expect(vis.isLayerHidden('paths')).toBe(false);
      expect(locks.isLayerLocked('symbols')).toBe(false);
    });

    it('still toggles visibility and lock from a moved row', async () => {
      await press('paths', 'up');
      await press('paths', 'up');
      eyes(rowFor('paths'))[0].click();
      lockToggles(rowFor('labels'))[0].click();
      await settle(fixture);
      expect(vis.isLayerHidden('paths')).toBe(true);
      expect(vis.isLayerHidden('labels')).toBe(false);
      expect(locks.isLayerLocked('labels')).toBe(true);
      expect(locks.isLayerLocked('paths')).toBe(false);
      expect(rowIds()).toEqual(['labels', 'crests', 'paths', 'resources', 'symbols', 'regions', 'land', 'water']);
    });
  });
});
