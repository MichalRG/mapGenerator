import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { LIBRARY_CATEGORIES } from '../symbol-library';
import { SYMBOL_CATEGORIES } from '../../map/symbol-categories';
import { MIN_SYMBOL_SCALE } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

const additions = [
  ['walled-town', 'Walled town'],
  ['castle-town', 'Castle town'],
  ['cathedral-city', 'Cathedral city'],
  ['market-town', 'Market town'],
  ['manor', 'Manor'],
  ['harbour-town', 'Harbour town'],
  ['stone-cottages', 'Stone cottages'],
  ['round-walled-town', 'Round walled town'],
  ['harbour-town-monochrome', 'Harbour town (black and white)'],
] as const;
const settlementLabels = [
  'City', 'Village', 'Camp', 'Port', 'Hamlet', 'Town', ...additions.slice(0, -1).map(([, label]) => label),
];
const isoLabels = ['3D hamlet', '3D village', '3D town', '3D city', '3D castle', '3D port'];
const labels = [
  ...settlementLabels,
  ...[...settlementLabels, ...isoLabels].map((label) => `${label} (black and white)`),
  ...isoLabels,
];

describe('S6 visible settlement palette and rejected Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }
  function button(label: string): HTMLButtonElement {
    revealSymbolCategory(fixture, label);
    const palette = root.querySelector(
      '[role="group"][aria-label="Symbol palette"]',
    );
    expect(palette, 'visible palette').not.toBeNull();
    const found = Array.from(
      palette!.querySelectorAll<HTMLButtonElement>('button'),
    ).find(
      (element) =>
        (element.getAttribute('aria-label') ?? element.textContent?.trim()) ===
        label,
    );
    expect(found, label).toBeDefined();
    if (!found) throw new Error(`Missing palette control ${label}`);
    return found;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('S6 Settlements exposes distinct selectable previews and bidirectional keyboard wraparound while failed Open preserves history', async () => {
    button('Settlements').click();
    await settle();
    const group = root.querySelector(
      '[role="radiogroup"][aria-label="Settlements"]',
    );
    expect(group).not.toBeNull();
    expect(
      Array.from(group!.querySelectorAll('[role="radio"]')).map((element) =>
        element.getAttribute('aria-label'),
      ),
    ).toEqual(labels);
    const previews = new Set<string>();
    for (const [kind, label] of additions) {
      const radio = button(label);
      const paths = Array.from(radio.querySelectorAll('svg path'));
      expect(paths.length, `${label} has visible vector art`).toBeGreaterThan(
        0,
      );
      expect(
        paths.some(
          (path) =>
            path.getAttribute('fill') !== 'none' ||
            path.getAttribute('stroke') !== 'none',
        ),
      ).toBe(true);
      previews.add(paths.map((path) => ['d', 'fill', 'stroke'].map((key) => path.getAttribute(key)).join(':')).join(' '));
      radio.click();
      await settle();
      expect(store.activeSymbolKind()).toBe(kind);
      expect(radio.getAttribute('aria-checked')).toBe('true');
    }
    expect(previews.size).toBe(additions.length);
    for (const direction of ['ArrowRight', 'ArrowLeft']) {
      button(labels[0]).click();
      button(labels[0]).focus();
      await settle();
      const traversal =
        direction === 'ArrowRight'
          ? [...labels.slice(1), labels[0]]
          : [...labels.slice(1).reverse(), labels[0]];
      for (const label of traversal) {
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: direction,
            bubbles: true,
            cancelable: true,
          }),
        );
        await settle();
        expect(document.activeElement).toBe(button(label));
        expect(button(label).getAttribute('aria-checked')).toBe('true');
      }
    }
    button('Back to categories').click();
    await settle();
    for (const category of LIBRARY_CATEGORIES.filter(
      (entry) => entry.id !== 'settlements',
    )) {
      button(category.label).click();
      await settle();
      const other = root.querySelector(
        `[role="radiogroup"][aria-label="${category.label}"]`,
      );
      expect(other).not.toBeNull();
      const names = Array.from(other!.querySelectorAll('[role="radio"]')).map(
        (element) => element.getAttribute('aria-label'),
      );
      for (const [, label] of additions) expect(names).not.toContain(label);
      button('Back to categories').click();
      await settle();
    }
    // Browsing another category must not redirect either placement mode's variant pool.
    button('Settlements').click();
    await settle();
    button('Manor').click();
    await settle();
    button('Back to categories').click();
    await settle();
    button('Trees').click();
    await settle();
    expect(store.activeSymbolKind()).toBe('manor');
    store.project.terrain.fill(TerrainCode.Land);
    store.setSymbolRandomisation('variant', true);
    store.setSymbolScale(MIN_SYMBOL_SCALE);
    for (const mode of ['single', 'scatter'] as const) {
      store.setSymbolPlacementMode(mode);
      if (mode === 'single') store.placeSymbol({ x: 80, y: 80 });
      else {
        store.setScatterRadius(16);
        store.setScatterOnlyOnLand(true);
        expect(store.beginScatterStroke({ x: 200, y: 200 })).toBe(true);
        store.extendScatterStroke({ x: 400, y: 200 });
        store.endScatterStroke();
      }
      expect(store.project.symbols.length).toBeGreaterThan(0);
      for (const symbol of store.project.symbols)
        expect(
          SYMBOL_CATEGORIES.find((category) => category.id === 'settlements')!
            .kinds,
        ).toContain(symbol.kind);
    }
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.setSymbolPlacementMode('single');
    store.setSymbolRandomisation('variant', false);
    store.placeSymbol({ x: 80, y: 90 });
    store.placeSymbol({ x: 180, y: 190 });
    const both = store.project.symbols.map((symbol) => ({ ...symbol }));
    store.undo();
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    const project = store.project;
    const before = serializeProject(project);
    const revision = store.documentRevision();
    for (const [kind] of additions) {
      const file = JSON.parse(before);
      file.symbols = [
        { kind: 'castle', x: 10, y: 10, scale: 1 },
        { kind, x: 100, y: 100, scale: 1, shade: 1.01 },
      ];
      const text = JSON.stringify(file);
      const blob = new Blob([text], { type: 'application/json' });
      Object.defineProperty(blob, 'text', { value: async () => text });
      await fixture.componentInstance.openFile(blob);
      await settle();
      const alert = root.querySelector<HTMLElement>('[role="alert"]');
      expect(alert).not.toBeNull();
      expect(alert!.hidden).toBe(false);
      expect(alert!.textContent).toContain('symbols[1].shade');
      expect(store.project).toBe(project);
      expect(serializeProject(project)).toBe(before);
      expect(store.documentRevision()).toBe(revision);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(true);
    }
    store.redo();
    expect(project.symbols).toEqual(both);
    store.undo();
    expect(serializeProject(project)).toBe(before);
    store.undo();
    expect(project.symbols).toEqual([]);
  });
});
