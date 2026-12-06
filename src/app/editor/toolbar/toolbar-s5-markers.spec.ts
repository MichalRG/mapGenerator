import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { INK } from '../../map/symbol-art';
import { PICTOGRAM_MARKER_KINDS } from '../../map/symbol-categories';
import { MAP_THEMES, themeSymbolColor } from '../../map/themes';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import { Toolbar } from './toolbar';

const kinds = ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'];
const labels = ['Dot', 'Big dot', 'Ringed dot', 'Double ring', 'Star circle', 'Square dot'];
// The pictogram markers follow the dots in the same radiogroup and variant pool.
const allLabels = [...labels, 'Battle', 'Skull', 'Pickaxe', 'Axe', 'Scythe', 'Hammer', 'Bow', 'Shield', 'Flag', 'Treasure',
  'X marks the spot', 'Campfire', 'Quest', 'Unknown'];

describe('S5 mounted marker palette', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function palette(): HTMLElement {
    const element = root.querySelector<HTMLElement>('[role="group"][aria-label="Symbol palette"]');
    expect(element, 'visible Symbol palette').not.toBeNull();
    if (!element) throw new Error('Missing Symbol palette');
    return element;
  }

  function button(label: string): HTMLButtonElement {
    const element = Array.from(palette().querySelectorAll<HTMLButtonElement>('button'))
      .find((item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label);
    expect(element, `palette control ${label}`).toBeDefined();
    if (!element) throw new Error(`Missing palette control ${label}`);
    return element;
  }

  async function click(label: string): Promise<void> {
    button(label).click();
    await settle();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar], providers: [EditorStore,
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 }],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    const project = createMapProject({ width: 512, height: 512 });
    project.terrain.fill(TerrainCode.Land);
    store.loadProject(project);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 80, y: 80 });
    store.undo();
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('S5 Markers palette preserves edits supports wrapping keyboard focus and retains its variant pool while browsing', async () => {
    expect(Array.from(palette().querySelectorAll('button')).map((element) => element.textContent?.trim()))
      .toEqual(['Mountains', 'Trees', 'Settlements', 'Markers', 'Fortifications', 'Landmarks', 'Sea', 'Weather', 'Creatures', 'People', 'Beastfolk']);
    const before = serializeProject(store.project);
    const history = [store.canUndo(), store.canRedo(), store.documentRevision()];
    const active = store.activeSymbolKind();
    button('Markers').focus();
    await click('Markers');
    expect(store.activeSymbolKind()).toBe(active);
    const group = palette().querySelector('[role="radiogroup"][aria-label="Markers"]');
    expect(group).not.toBeNull();
    expect(Array.from(group!.querySelectorAll('[role="radio"]')).map((element) => element.getAttribute('aria-label'))).toEqual(allLabels);
    const designs = new Set<string>();
    for (const [index, label] of labels.entries()) {
      await click(label);
      expect(button(label).getAttribute('aria-checked')).toBe('true');
      expect(store.activeSymbolKind()).toBe(kinds[index]);
      const paths = Array.from(button(label).querySelectorAll('svg path'));
      expect(paths.length, `${label} visible geometric preview`).toBeGreaterThan(0);
      designs.add(paths.map((path) => path.getAttribute('d')).join('|'));
      expect(serializeProject(store.project)).toBe(before);
      expect([store.canUndo(), store.canRedo(), store.documentRevision()]).toEqual(history);
    }
    expect(designs.size).toBe(labels.length);
    await click('Dot');
    button('Dot').focus();
    for (const [key, traversal] of [
      ['ArrowRight', [...allLabels.slice(1), allLabels[0]]],
      ['ArrowLeft', [...allLabels.slice(1).reverse(), allLabels[0]]],
      ['ArrowUp', [allLabels.at(-1)!]],
      ['ArrowDown', [allLabels[0]]],
    ] as const) {
      for (const label of traversal) {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        await settle();
        expect(document.activeElement).toBe(button(label));
        expect(button(label).getAttribute('aria-checked')).toBe('true');
      }
    }
    expect(serializeProject(store.project)).toBe(before);
    expect([store.canUndo(), store.canRedo(), store.documentRevision()]).toEqual(history);
    await click('Back to categories');
    expect(document.activeElement).toBe(button('Markers'));
    for (const theme of MAP_THEMES) {
      store.setTheme(theme);
      await settle();
      await click('Markers');
      for (const label of labels) {
        const paints = Array.from(button(label).querySelectorAll('svg path')).flatMap((path) =>
          ['fill', 'stroke'].flatMap((paint) => {
            const color = path.getAttribute(paint);
            return color && color !== 'none' ? [color] : [];
          }));
        expect(paints).toContain(themeSymbolColor(theme, INK));
        expect(paints.every((paint) => [themeSymbolColor(theme, INK),
          ...(label === 'Star circle' ? [themeSymbolColor(theme, '#efe6d0')] : [])].includes(paint))).toBe(true);
      }
      await click('Back to categories');
    }
    for (const mode of ['single', 'scatter'] as const) {
      await click('Markers');
      await click('Dot');
      await click('Back to categories');
      await click('Trees');
      expect(store.activeSymbolKind()).toBe('dot');
      store.setSymbolPlacementMode(mode);
      store.setSymbolRandomisation('variant', true);
      store.setScatterRadius(4);
      store.setScatterDensity(1);
      const count = store.project.symbols.length;
      if (mode === 'single') store.placeSymbol({ x: 128, y: 128 });
      else {
        expect(store.beginScatterStroke({ x: 256, y: 256 })).toBe(true);
        store.endScatterStroke();
      }
      expect(store.project.symbols.length).toBeGreaterThan(count);
      for (const symbol of store.project.symbols.slice(count)) expect([...kinds, ...PICTOGRAM_MARKER_KINDS]).toContain(symbol.kind);
      await click('Back to categories');
    }
    const project = store.project;
    const saved = serializeProject(project);
    const checkpoint = [store.canUndo(), store.canRedo(), store.documentRevision()];
    const file = JSON.parse(saved);
    file.symbols = [{ kind: 'double-ring', x: 128, y: 128, scale: 0 }];
    const text = JSON.stringify(file);
    const blob = new Blob([text], { type: 'application/json' });
    Object.defineProperty(blob, 'text', { value: async () => text });
    await fixture.componentInstance.openFile(blob);
    await settle();
    const alert = root.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert!.textContent).toContain('symbols[0].scale');
    expect(store.project).toBe(project);
    expect(serializeProject(project)).toBe(saved);
    expect([store.canUndo(), store.canRedo(), store.documentRevision()]).toEqual(checkpoint);
  });
});
