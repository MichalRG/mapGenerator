import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAP_LAYERS, MAP_LAYER_CATALOG, setProjectLayerHidden, type MapLayer } from '../../map/layers';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore, type LayerVisibility } from '../editor-store';
import { ALL_TOOLS } from '../tools';
import { LayerList } from './layer-list';

/**
 * The Layers list component (P1 LAYERS L1, AC1 to AC6), mounted alone with a real EditorStore. It
 * checks behaviour only: six rows in order, one native button per row whose name and tooltip say what a
 * click does, a state that is not shown by colour alone, no interference with the tool and menu
 * guards, and a store that follows every click. It pins no markup, no class names and no glyphs.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

/** The shape of a layer catalog entry that this spec reads. */
interface CatalogShape {
  id: string;
  label: string;
}

const LABELS: string[] = ['Labels', 'Crests', 'Resources', 'Symbols', 'Paths', 'Regions', 'Land', 'Water'];
const MENU_LABELS = ['New', 'Open', 'Save', 'Export PNG', 'Generate…', 'Undo', 'Redo', 'Zoom out', 'Zoom in', 'Reset view'];
const TOOL_GROUPS = ['View', 'Terrain', 'Biomes', 'Symbols', 'Paths', 'Regions', 'Labels'];

describe('LayerList (mounted alone)', () => {
  let fixture: ComponentFixture<LayerList>;
  let store: EditorStore;
  let vis: LayerVisibility;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayerList],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(LayerList);
    store = TestBed.inject(EditorStore);
    vis = store as unknown as LayerVisibility;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The element named 'Layers', wherever the component puts the label (its host or an inner element). */
  function lists(): HTMLElement[] {
    const found = Array.from(root.querySelectorAll<HTMLElement>('[aria-label="Layers"]'));
    return root.matches('[aria-label="Layers"]') ? [root, ...found] : found;
  }

  function list(): HTMLElement {
    const found = lists();
    expect(found.length, 'exactly one element named Layers').toBe(1);
    return found[0];
  }

  /** The eye toggles only (P1 LAYERS L2: a row also holds a lock toggle, which the lock specs cover). */
  function toggles(): HTMLButtonElement[] {
    return Array.from(list().querySelectorAll<HTMLButtonElement>('button')).filter((b) => isEye(b));
  }

  function isEye(button: Element): boolean {
    const name = button.getAttribute('aria-label') ?? '';
    return name.startsWith('Hide ') || name.startsWith('Show ');
  }

  /** The widest ancestor of a toggle inside the list that holds no other toggle: its row. */
  function rowOf(button: HTMLButtonElement): HTMLElement {
    const scope = list();
    let row: HTMLElement = button;
    while (
      row.parentElement &&
      row.parentElement !== scope &&
      Array.from(row.parentElement.querySelectorAll('button')).filter((b) => isEye(b)).length === 1
    ) {
      row = row.parentElement;
    }
    return row;
  }

  /** The row without its toggle, so a change of the row's own markup shows up but a glyph change does not. */
  function rowMarkup(row: HTMLElement): string {
    const clone = row.cloneNode(true) as HTMLElement;
    for (const button of Array.from(clone.querySelectorAll('button'))) button.remove();
    return clone.outerHTML;
  }

  function toggleFor(layer: MapLayer): HTMLButtonElement {
    const index = MAP_LAYERS.indexOf(layer);
    return toggles()[index];
  }

  const nameOf = (layer: MapLayer): string => MAP_LAYER_CATALOG.find((e: CatalogShape) => e.id === layer)?.label as string;

  describe('the list and its rows', () => {
    it('is one element named Layers that shows the visible heading Layers', () => {
      const element = list();
      const headings = Array.from(element.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [role="heading"]'));
      expect(headings.map((h) => h.textContent?.trim())).toContain('Layers');
    });

    it('has exactly eight rows, each with one native button, in the order Labels, Crests, Resources, Symbols, Paths, Regions, Land, Water', () => {
      // One eye toggle per row (the lock toggles of L2 are covered by layer-list-locks.spec.ts).
      const buttons = toggles();
      expect(buttons.length).toBe(8);
      const rows = buttons.map((b) => rowOf(b));
      expect(new Set(rows).size).toBe(8);
      const names = rows.map((row) => {
        const text = row.textContent ?? '';
        const present = LABELS.filter((label) => text.includes(label));
        expect(present.length, `row text "${text}" names exactly one layer`).toBe(1);
        return present[0];
      });
      expect(names).toEqual(LABELS);
      for (const b of buttons) {
        expect(b.tagName).toBe('BUTTON');
        expect(b.getAttribute('type')).toBe('button');
      }
    });
  });

  describe('the toggle names', () => {
    it('reads Hide <Layer> in its accessible name and its title while every layer is visible', () => {
      for (const layer of MAP_LAYERS) {
        const button = toggleFor(layer);
        expect(button.getAttribute('aria-label'), layer).toBe(`Hide ${nameOf(layer)}`);
        expect(button.getAttribute('title'), layer).toBe(`Hide ${nameOf(layer)}`);
      }
    });

    it('reads Show <Layer> in both while the layer is hidden, and Hide again after showing it', async () => {
      for (const layer of MAP_LAYERS) {
        toggleFor(layer).click();
        await settle(fixture);
        expect(toggleFor(layer).getAttribute('aria-label'), layer).toBe(`Show ${nameOf(layer)}`);
        expect(toggleFor(layer).getAttribute('title'), layer).toBe(`Show ${nameOf(layer)}`);
        toggleFor(layer).click();
        await settle(fixture);
        expect(toggleFor(layer).getAttribute('aria-label'), layer).toBe(`Hide ${nameOf(layer)}`);
        expect(toggleFor(layer).getAttribute('title'), layer).toBe(`Hide ${nameOf(layer)}`);
      }
    });
  });

  describe('clicking', () => {
    it('hides Symbols on Hide Symbols and shows it again on Show Symbols', async () => {
      const button = toggles().find((b) => b.getAttribute('aria-label') === 'Hide Symbols');
      expect(button).toBeDefined();
      (button as HTMLButtonElement).click();
      await settle(fixture);
      expect(vis.isLayerHidden('symbols')).toBe(true);
      expect([...vis.hiddenLayers()]).toEqual(['symbols']);
      const again = toggles().find((b) => b.getAttribute('aria-label') === 'Show Symbols');
      expect(again).toBeDefined();
      (again as HTMLButtonElement).click();
      await settle(fixture);
      expect(vis.isLayerHidden('symbols')).toBe(false);
      expect([...vis.hiddenLayers()]).toEqual([]);
    });

    it('toggles each of the six layers independently of the others', async () => {
      for (const layer of MAP_LAYERS) {
        toggleFor(layer).click();
        await settle(fixture);
        for (const other of MAP_LAYERS) expect(vis.isLayerHidden(other), `${layer} hidden, ${other}`).toBe(other === layer);
        toggleFor(layer).click();
        await settle(fixture);
        expect([...vis.hiddenLayers()], `${layer} shown again`).toEqual([]);
      }
    });

    it('keeps several hidden layers hidden and names each toggle after its own state', async () => {
      toggleFor('labels').click();
      toggleFor('water').click();
      await settle(fixture);
      expect([...vis.hiddenLayers()]).toEqual(['labels', 'water']);
      expect(toggleFor('labels').getAttribute('aria-label')).toBe('Show Labels');
      expect(toggleFor('symbols').getAttribute('aria-label')).toBe('Hide Symbols');
      expect(toggleFor('water').getAttribute('aria-label')).toBe('Show Water');
    });

    it('adds no undo step', async () => {
      toggleFor('land').click();
      await settle(fixture);
      expect(vis.isLayerHidden('land')).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });
  });

  describe('the state is not shown by colour alone', () => {
    it('changes the toggle content and the row markup when a layer is hidden', async () => {
      for (const layer of MAP_LAYERS) {
        const shownContent = toggleFor(layer).innerHTML;
        const shownRow = rowMarkup(rowOf(toggleFor(layer)));
        toggleFor(layer).click();
        await settle(fixture);
        expect(vis.isLayerHidden(layer)).toBe(true);
        expect(toggleFor(layer).innerHTML, `${layer} toggle content`).not.toBe(shownContent);
        expect(rowMarkup(rowOf(toggleFor(layer))), `${layer} row`).not.toBe(shownRow);
        toggleFor(layer).click();
        await settle(fixture);
        expect(toggleFor(layer).innerHTML, `${layer} toggle content restored`).toBe(shownContent);
        expect(rowMarkup(rowOf(toggleFor(layer))), `${layer} row restored`).toBe(shownRow);
      }
    });
  });

  describe('no interference with the tool and menu guards', () => {
    it('gives the toggles no aria-pressed, no radio or checkbox role and no checkbox', () => {
      const buttons = toggles();
      expect(buttons.length).toBe(8);
      for (const b of buttons) {
        expect(b.hasAttribute('aria-pressed'), b.getAttribute('aria-label') ?? '').toBe(false);
        expect(['radio', 'checkbox', 'switch']).not.toContain(b.getAttribute('role'));
        expect(b.getAttribute('type')).not.toBe('checkbox');
      }
      expect(list().querySelectorAll('input[type="checkbox"], input[type="radio"], [role="radio"], [role="checkbox"]').length).toBe(0);
    });

    it('never gives a toggle the text of a tool or a menu button', () => {
      const labels = new Set<string>([...ALL_TOOLS.map((t) => t.label), ...MENU_LABELS, ...LABELS]);
      const buttons = toggles();
      expect(buttons.length).toBe(8);
      for (const b of buttons) expect(labels.has(b.textContent?.trim() ?? ''), `button text "${b.textContent}"`).toBe(false);
    });

    it('uses no group landmark named after a tool group', () => {
      expect(toggles().length).toBe(8);
      for (const group of Array.from(list().querySelectorAll('[role="group"]'))) {
        expect(TOOL_GROUPS).not.toContain(group.getAttribute('aria-label'));
      }
    });
  });

  describe('following the store', () => {
    it('reads the names from a visibility that the store changed elsewhere', async () => {
      vis.setLayerVisible('paths', false);
      await settle(fixture);
      expect(toggleFor('paths').getAttribute('aria-label')).toBe('Show Paths');
      expect(toggleFor('paths').getAttribute('title')).toBe('Show Paths');
      vis.setLayerVisible('paths', true);
      await settle(fixture);
      expect(toggleFor('paths').getAttribute('aria-label')).toBe('Hide Paths');
    });

    it('shows every layer again after New', async () => {
      vis.setLayerVisible('symbols', false);
      vis.setLayerVisible('water', false);
      await settle(fixture);
      expect(toggleFor('symbols').getAttribute('aria-label')).toBe('Show Symbols');
      store.newProject();
      await settle(fixture);
      for (const layer of MAP_LAYERS) expect(toggleFor(layer).getAttribute('aria-label'), layer).toBe(`Hide ${nameOf(layer)}`);
    });

    it('hides exactly the layers of an opened file', async () => {
      const source = createMapProject({ width: 64, height: 48 });
      setProjectLayerHidden(source, 'labels', true);
      setProjectLayerHidden(source, 'land', true);
      const result = parseProjectFile(serializeProject(source));
      if (!result.ok) throw new Error(result.error);
      store.loadProject(result.project);
      await settle(fixture);
      for (const layer of MAP_LAYERS) {
        const hidden = layer === 'labels' || layer === 'land';
        expect(toggleFor(layer).getAttribute('aria-label'), layer).toBe(`${hidden ? 'Show' : 'Hide'} ${nameOf(layer)}`);
        expect(toggleFor(layer).getAttribute('title'), layer).toBe(`${hidden ? 'Show' : 'Hide'} ${nameOf(layer)}`);
      }
    });
  });
});
