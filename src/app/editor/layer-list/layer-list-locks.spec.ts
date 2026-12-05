import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAP_LAYERS, MAP_LAYER_CATALOG, setProjectLayerLocked, type MapLayer } from '../../map/layers';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore, type LayerLocking, type LayerVisibility } from '../editor-store';
import { LayerList } from './layer-list';

/**
 * The lock toggles of the Layers list (P1 LAYERS L2, AC1 to AC4, AC22, AC26), mounted alone with a real
 * EditorStore. It checks behaviour only: one native button per row after the eye toggle, a name and a
 * tooltip that say what a click does ('Lock Symbols' / 'Unlock Symbols'), a state that is not shown by
 * colour alone, no interference with the guards of the tool and menu buttons, and a store that follows
 * every click and every change made elsewhere. It pins no markup, no class names and no glyph shapes.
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
const TOOL_GROUPS = ['View', 'Terrain', 'Biomes', 'Symbols', 'Paths', 'Regions', 'Labels'];

describe('LayerList lock toggles (mounted alone)', () => {
  let fixture: ComponentFixture<LayerList>;
  let store: EditorStore;
  let locks: LayerLocking;
  let vis: LayerVisibility;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LayerList],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(LayerList);
    store = TestBed.inject(EditorStore);
    locks = store as unknown as LayerLocking;
    vis = store as unknown as LayerVisibility;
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

  const nameOf = (layer: MapLayer): string => MAP_LAYER_CATALOG.find((e: CatalogShape) => e.id === layer)?.label as string;
  const labelOf = (b: Element): string => b.getAttribute('aria-label') ?? '';

  function buttons(): HTMLButtonElement[] {
    return Array.from(list().querySelectorAll<HTMLButtonElement>('button'));
  }

  function eyes(): HTMLButtonElement[] {
    return buttons().filter((b) => /^(Hide|Show) /.test(labelOf(b)));
  }

  function lockToggles(): HTMLButtonElement[] {
    return buttons().filter((b) => /^(Lock|Unlock) /.test(labelOf(b)));
  }

  /** The lock toggle of one layer: the toggles come in the order of the rows. */
  function lockFor(layer: MapLayer): HTMLButtonElement {
    return lockToggles()[MAP_LAYERS.indexOf(layer)];
  }

  function eyeFor(layer: MapLayer): HTMLButtonElement {
    return eyes()[MAP_LAYERS.indexOf(layer)];
  }

  /** The smallest ancestor of a toggle that also holds the eye toggle of its row. */
  function rowOf(lockToggle: HTMLButtonElement): HTMLElement {
    const scope = list();
    let row: HTMLElement | null = lockToggle.parentElement;
    while (row && row !== scope && row.querySelectorAll('button').length < 2) row = row.parentElement;
    if (!row || row === scope) throw new Error('the lock toggle has no row');
    return row;
  }

  describe('the toggles and their rows', () => {
    it('has eight lock toggles, one native button per row in the order Labels, Crests, Resources, Symbols, Paths, Regions, Land, Water', () => {
      const toggles = lockToggles();
      expect(toggles.length).toBe(8);
      const rows = toggles.map((t) => rowOf(t));
      expect(new Set(rows).size).toBe(8);
      const names = rows.map((row) => {
        const text = row.textContent ?? '';
        const present = LABELS.filter((label) => text.includes(label));
        expect(present.length, `row text "${text}" names exactly one layer`).toBe(1);
        return present[0];
      });
      expect(names).toEqual(LABELS);
      for (const t of toggles) {
        expect(t.tagName).toBe('BUTTON');
        expect(t.getAttribute('type')).toBe('button');
      }
    });

    it('puts each lock toggle in the row of its eye toggle, after it in DOM order', () => {
      for (const layer of MAP_LAYERS) {
        const lockToggle = lockFor(layer);
        const eye = eyeFor(layer);
        const row = rowOf(lockToggle);
        expect(row.contains(eye), `${layer} row holds its eye toggle`).toBe(true);
        // L3: the item rows also hold their move buttons, so count only the eye and the lock toggles.
        const rowButtons = Array.from(row.querySelectorAll<HTMLButtonElement>('button'));
        const rowEyes = rowButtons.filter((b) => /^(Hide|Show) /.test(labelOf(b)));
        const rowLocks = rowButtons.filter((b) => /^(Lock|Unlock) /.test(labelOf(b)));
        expect(rowEyes.length, `${layer} row holds exactly one eye toggle`).toBe(1);
        expect(rowEyes[0], `${layer} row holds its own eye toggle`).toBe(eye);
        expect(rowLocks.length, `${layer} row holds exactly one lock toggle`).toBe(1);
        expect(rowLocks[0], `${layer} row holds its own lock toggle`).toBe(lockToggle);
        expect(Boolean(eye.compareDocumentPosition(lockToggle) & Node.DOCUMENT_POSITION_FOLLOWING), `${layer} lock follows eye`).toBe(true);
      }
    });

    it('reads Lock <Layer> in its accessible name and its title in a new editor', () => {
      for (const layer of MAP_LAYERS) {
        expect(lockFor(layer).getAttribute('aria-label'), layer).toBe(`Lock ${nameOf(layer)}`);
        expect(lockFor(layer).getAttribute('title'), layer).toBe(`Lock ${nameOf(layer)}`);
        expect(locks.isLayerLocked(layer), layer).toBe(false);
      }
    });
  });

  describe('clicking', () => {
    it('locks Symbols on Lock Symbols and unlocks it again on Unlock Symbols', async () => {
      const toggle = lockToggles().find((b) => labelOf(b) === 'Lock Symbols');
      expect(toggle).toBeDefined();
      (toggle as HTMLButtonElement).click();
      await settle(fixture);
      expect(locks.isLayerLocked('symbols')).toBe(true);
      expect([...locks.lockedLayers()]).toEqual(['symbols']);
      const again = lockToggles().find((b) => labelOf(b) === 'Unlock Symbols');
      expect(again).toBeDefined();
      expect(again?.getAttribute('title')).toBe('Unlock Symbols');
      (again as HTMLButtonElement).click();
      await settle(fixture);
      expect(locks.isLayerLocked('symbols')).toBe(false);
      expect(lockFor('symbols').getAttribute('aria-label')).toBe('Lock Symbols');
      expect(lockFor('symbols').getAttribute('title')).toBe('Lock Symbols');
    });

    it('locks each of the six layers independently of the others', async () => {
      for (const layer of MAP_LAYERS) {
        lockFor(layer).click();
        await settle(fixture);
        for (const other of MAP_LAYERS) {
          expect(locks.isLayerLocked(other), `${layer} locked, ${other}`).toBe(other === layer);
          expect(lockFor(other).getAttribute('aria-label'), `${layer} locked, ${other} name`).toBe(
            `${other === layer ? 'Unlock' : 'Lock'} ${nameOf(other)}`,
          );
        }
        lockFor(layer).click();
        await settle(fixture);
        expect([...locks.lockedLayers()], `${layer} unlocked again`).toEqual([]);
      }
    });

    it('keeps several locks at once and names each toggle after its own state', async () => {
      lockFor('labels').click();
      lockFor('water').click();
      await settle(fixture);
      expect([...locks.lockedLayers()]).toEqual(['labels', 'water']);
      expect(lockFor('labels').getAttribute('aria-label')).toBe('Unlock Labels');
      expect(lockFor('symbols').getAttribute('aria-label')).toBe('Lock Symbols');
      expect(lockFor('water').getAttribute('aria-label')).toBe('Unlock Water');
    });

    it('adds no undo step when a layer is locked', async () => {
      lockFor('land').click();
      await settle(fixture);
      expect(locks.isLayerLocked('land')).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });
  });

  describe('the state is not shown by colour alone', () => {
    it('changes the toggle content when a layer is locked and restores exactly the unlocked content after unlocking', async () => {
      for (const layer of MAP_LAYERS) {
        const unlockedContent = lockFor(layer).innerHTML;
        lockFor(layer).click();
        await settle(fixture);
        expect(locks.isLayerLocked(layer)).toBe(true);
        expect(lockFor(layer).innerHTML, `${layer} locked content`).not.toBe(unlockedContent);
        lockFor(layer).click();
        await settle(fixture);
        expect(lockFor(layer).innerHTML, `${layer} content restored`).toBe(unlockedContent);
      }
    });
  });

  describe('no interference with the tool and menu guards', () => {
    it('gives the lock toggles no aria-pressed, no radio, checkbox or switch role and no checkbox', () => {
      const toggles = lockToggles();
      expect(toggles.length).toBe(8);
      for (const t of toggles) {
        expect(t.hasAttribute('aria-pressed'), labelOf(t)).toBe(false);
        expect(['radio', 'checkbox', 'switch']).not.toContain(t.getAttribute('role'));
        expect(t.getAttribute('type')).not.toBe('checkbox');
      }
      expect(list().querySelectorAll('input[type="checkbox"], input[type="radio"], [role="radio"], [role="checkbox"], [role="switch"]').length).toBe(0);
    });

    it('gives the lock toggles no text and an aria-hidden glyph, in both states', async () => {
      const check = (when: string): void => {
        for (const t of lockToggles()) {
          expect((t.textContent ?? '').trim(), `${when}: ${labelOf(t)}`).toBe('');
          const glyph = t.querySelector('svg');
          expect(glyph, `${when}: ${labelOf(t)} has a glyph`).not.toBeNull();
          expect(glyph?.getAttribute('aria-hidden'), `${when}: ${labelOf(t)} glyph`).toBe('true');
        }
      };
      check('unlocked');
      for (const layer of MAP_LAYERS) lockFor(layer).click();
      await settle(fixture);
      expect([...locks.lockedLayers()].length).toBe(8);
      check('locked');
    });

    it('uses no group landmark named after a tool group and adds no group at all', () => {
      expect(lockToggles().length).toBe(8);
      for (const group of Array.from(list().querySelectorAll('[role="group"]'))) {
        expect(TOOL_GROUPS).not.toContain(group.getAttribute('aria-label'));
      }
      expect(list().querySelectorAll('[role="group"]').length).toBe(0);
    });
  });

  describe('the eye toggles stay as they were', () => {
    it('keeps the Hide and Show names, and an eye click never changes a lock and a lock click never changes visibility', async () => {
      for (const layer of MAP_LAYERS) {
        expect(eyeFor(layer).getAttribute('aria-label'), layer).toBe(`Hide ${nameOf(layer)}`);
        expect(eyeFor(layer).getAttribute('title'), layer).toBe(`Hide ${nameOf(layer)}`);
      }
      eyeFor('symbols').click();
      await settle(fixture);
      expect(vis.isLayerHidden('symbols')).toBe(true);
      expect(locks.isLayerLocked('symbols')).toBe(false);
      expect(eyeFor('symbols').getAttribute('aria-label')).toBe('Show Symbols');
      expect(lockFor('symbols').getAttribute('aria-label')).toBe('Lock Symbols');

      lockFor('symbols').click();
      await settle(fixture);
      expect(locks.isLayerLocked('symbols')).toBe(true);
      expect(vis.isLayerHidden('symbols')).toBe(true);
      expect(eyeFor('symbols').getAttribute('aria-label')).toBe('Show Symbols');
      expect(lockFor('symbols').getAttribute('aria-label')).toBe('Unlock Symbols');

      eyeFor('symbols').click();
      await settle(fixture);
      expect(vis.isLayerHidden('symbols')).toBe(false);
      expect(locks.isLayerLocked('symbols')).toBe(true);
      expect(eyeFor('symbols').getAttribute('aria-label')).toBe('Hide Symbols');
      expect(lockFor('symbols').getAttribute('aria-label')).toBe('Unlock Symbols');

      lockFor('symbols').click();
      await settle(fixture);
      expect(locks.isLayerLocked('symbols')).toBe(false);
      expect(vis.isLayerHidden('symbols')).toBe(false);
    });
  });

  describe('following the store', () => {
    it('reads the names from a lock that the store changed elsewhere', async () => {
      expect(locks.setLayerLocked('paths', true)).toBe(true);
      await settle(fixture);
      expect(lockFor('paths').getAttribute('aria-label')).toBe('Unlock Paths');
      expect(lockFor('paths').getAttribute('title')).toBe('Unlock Paths');
      expect(locks.setLayerLocked('paths', false)).toBe(true);
      await settle(fixture);
      expect(lockFor('paths').getAttribute('aria-label')).toBe('Lock Paths');
    });

    it('shows every layer unlocked again after New', async () => {
      locks.setLayerLocked('symbols', true);
      locks.setLayerLocked('water', true);
      await settle(fixture);
      expect(lockFor('symbols').getAttribute('aria-label')).toBe('Unlock Symbols');
      store.newProject();
      await settle(fixture);
      for (const layer of MAP_LAYERS) expect(lockFor(layer).getAttribute('aria-label'), layer).toBe(`Lock ${nameOf(layer)}`);
    });

    it('locks exactly the layers of an opened file', async () => {
      const source = createMapProject({ width: 64, height: 48 });
      setProjectLayerLocked(source, 'labels', true);
      setProjectLayerLocked(source, 'land', true);
      const result = parseProjectFile(serializeProject(source));
      if (!result.ok) throw new Error(result.error);
      store.loadProject(result.project);
      await settle(fixture);
      for (const layer of MAP_LAYERS) {
        const locked = layer === 'labels' || layer === 'land';
        expect(lockFor(layer).getAttribute('aria-label'), layer).toBe(`${locked ? 'Unlock' : 'Lock'} ${nameOf(layer)}`);
        expect(lockFor(layer).getAttribute('title'), layer).toBe(`${locked ? 'Unlock' : 'Lock'} ${nameOf(layer)}`);
      }
    });
  });
});
