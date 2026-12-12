import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { PlacedRegion } from '../../map/regions';
import {
  EditorStore, type PlaceNavigation, type ItemNotes, type RegionEditing,
  type LayerVisibility, type LayerLocking, type PathEditing, type GenerateKeepChoice, type MapGeneration,
} from '../editor-store';
import type { GenerationClient } from '../generation-client';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

function panelRegion(): PlacedRegion {
  return {
    kind: 'kingdom', color: 'gold', borderStyle: 'dashed', name: 'West Kingdom',
    points: [{ x: 60, y: 60 }, { x: 180, y: 60 }, { x: 180, y: 180 }, { x: 60, y: 180 }],
  };
}

describe('M3 Places panel in the editor', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let root: HTMLElement;
  let navigation: PlaceNavigation;
  let notes: ItemNotes;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols.push(
      { kind: 'castle', x: 100, y: 100, scale: 1, name: 'Amber Keep', description: 'Old Observatory' },
      { kind: 'city', x: 300, y: 300, scale: 1, name: 'Bronze City', description: 'Market' },
    );
    project.labels.push({
      text: 'Drawn text', x: 250, y: 250, size: 16, font: 'serif', color: 'ink',
      bold: false, italic: false, halo: true, letterSpacing: 0, name: 'Coast Label', description: 'Observatory coast',
    });
    project.regions.push(panelRegion());
    store.loadProject(project);
    navigation = store as unknown as PlaceNavigation;
    notes = store as unknown as ItemNotes;
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  async function waitFor(predicate: () => boolean): Promise<void> {
    for (let i = 0; i < 60; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('M3 deferred Places or Properties did not become ready');
  }

  function button(scope: HTMLElement, name: string): HTMLButtonElement {
    const found = Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name);
    if (!found) throw new Error(`M3 button ${name} missing`);
    return found;
  }

  function panel(): HTMLElement {
    const found = root.querySelector<HTMLElement>('[aria-label="Places"]');
    if (!found) throw new Error('M3 Places panel missing');
    return found;
  }

  async function open(): Promise<void> {
    button(root, 'Places…').click();
    await waitFor(() => !!root.querySelector('[aria-label="Places"]'));
  }

  function row(name: string): HTMLButtonElement {
    const found = Array.from(panel().querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => element.textContent?.includes(name));
    if (!found) throw new Error(`M3 place row ${name} missing`);
    return found;
  }

  function search(): HTMLInputElement {
    const found = panel().querySelector<HTMLInputElement>('input[type="search"]') ??
      Array.from(panel().querySelectorAll<HTMLInputElement>('input'))
        .find((input) => /search/i.test(input.labels?.[0]?.textContent ?? input.getAttribute('aria-label') ?? ''));
    if (!found) throw new Error('M3 labelled search missing');
    return found;
  }

  function kind(): HTMLSelectElement {
    const found = Array.from(panel().querySelectorAll<HTMLSelectElement>('select'))
      .find((select) => Array.from(select.options).some((option) => option.textContent?.trim() === 'Symbols'));
    if (!found) throw new Error('M3 kind filter missing');
    return found;
  }

  async function query(value: string): Promise<void> {
    search().value = value;
    search().dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function filter(label: string): Promise<void> {
    const select = kind();
    const option = Array.from(select.options).find((entry) => entry.textContent?.trim() === label);
    if (!option) throw new Error(`M3 filter ${label} missing`);
    select.value = option.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('M3 opens a non-modal Places dock while preserving editor landmarks and the menu suffix with an alert', async () => {
    await open();
    expect(panel().textContent).toContain('Amber Keep');
    expect(store.modalDialogOpen()).toBe(false);
    expect(root.querySelector('[aria-label="Layers"]')?.textContent).toContain('Layers');
    expect(root.querySelector('[aria-label="Tools"]')?.textContent).toContain('Land');
    expect(root.querySelector('[aria-label="Properties"]')).not.toBeNull();
    store.reportCanvasProblem('M3 test canvas notice');
    await waitFor(() => !!root.querySelector('[role="alert"]')?.textContent?.includes('M3 test canvas notice'));
    const menu = root.querySelector('[aria-label="Menu bar"]');
    expect(menu).not.toBeNull();
    expect(Array.from(menu!.querySelectorAll<HTMLButtonElement>('button')).map((element) => element.textContent?.trim()).slice(-6))
      .toEqual(['Undo', 'Redo', 'Move compass', 'Zoom out', 'Zoom in', 'Reset view']);
    expect(button(root, 'Places…').hasAttribute('aria-pressed')).toBe(false);
  });

  it('M3 combines live case-insensitive name and description search with kind and an anchored empty result', async () => {
    await open();
    expect(row('Amber Keep').textContent).toContain('Castle');
    expect(row('Amber Keep').textContent).toContain('West Kingdom');
    expect(Array.from(kind().options).map((option) => option.textContent?.trim())).toEqual(['All', 'Symbols', 'Labels', 'Regions']);
    await query('oBsErVaToRy');
    expect(row('Amber Keep')).toBeDefined();
    expect(row('Coast Label')).toBeDefined();
    expect(panel().textContent).not.toContain('Bronze City');
    await filter('Symbols');
    expect(row('Amber Keep')).toBeDefined();
    expect(panel().textContent).not.toContain('Coast Label');
    await query('bRoNzE');
    expect(row('Bronze City')).toBeDefined();
    await query('not a saved place');
    expect(panel().textContent).toContain('No places match');
    await query('');
    expect(row('Amber Keep')).toBeDefined();
    expect(row('Bronze City')).toBeDefined();
    expect(panel().textContent).not.toContain('Coast Label');
  });

  it('M3 paging keeps all matching places reachable and filters before taking a page', async () => {
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols = Array.from({ length: 120 }, (_unused, i) => ({
      kind: 'castle', x: 100, y: 100, scale: 1, name: `Keep ${String(i + 1).padStart(3, '0')}`,
    }));
    store.loadProject(project);
    await open();
    expect(row('Keep 001')).toBeDefined();
    expect(panel().textContent).not.toContain('Keep 120');
    button(panel(), 'Next').click();
    await waitFor(() => !!panel().textContent?.includes('Keep 051'));
    button(panel(), 'Next').click();
    await waitFor(() => !!panel().textContent?.includes('Keep 120'));
    row('Keep 120').click();
    expect(store.selectedSymbolIndex()).toBe(project.symbols.findIndex((item) => item.name === 'Keep 120'));
    await query('keep 120');
    expect(row('Keep 120')).toBeDefined();
    await query('keep 001');
    expect(row('Keep 001')).toBeDefined();
    expect(panel().textContent).not.toContain('Keep 120');
  });

  it('M3 row clicks expose exact notes and hidden rows remain searchable without unhiding them', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 450, y: 450 });
    store.undo();
    expect(store.canRedo()).toBe(true);
    const before = serializeProject(store.project);
    await open();
    await query('aMbEr');
    row('Amber Keep').click();
    expect(store.selectedSymbolIndex()).toBe(0);
    await waitFor(() => !!root.querySelector<HTMLInputElement>('#place-name'));
    expect(root.querySelector<HTMLInputElement>('#place-name')?.value).toBe('Amber Keep');
    expect(root.querySelector<HTMLTextAreaElement>('#place-description')?.value).toBe('Old Observatory');
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    (store as unknown as LayerVisibility).setLayerVisible('symbols', false);
    await waitFor(() => /hidden/i.test(row('Amber Keep').textContent ?? row('Amber Keep').getAttribute('aria-label') ?? ''));
    const tool = store.activeToolId(), selected = store.selectedSymbolIndex();
    row('Amber Keep').click();
    expect(store.isLayerHidden('symbols')).toBe(true);
    expect(store.activeToolId()).toBe(tool);
    expect(store.selectedSymbolIndex()).toBe(selected);
  });

  it('M3 locked place notes and selected label and region properties are visibly read-only', async () => {
    await open();
    const cases = [
      { layer: 'symbols', name: 'Amber Keep' },
      { layer: 'labels', name: 'Coast Label' },
      { layer: 'regions', name: 'West Kingdom' },
    ] as const;
    for (const entry of cases) {
      (store as unknown as LayerLocking).setLayerLocked(entry.layer, true);
      if (entry.layer === 'regions') await filter('Regions');
      row(entry.name).click();
      await waitFor(() => root.querySelector<HTMLInputElement>('#place-name')?.value === entry.name);
      const name = root.querySelector<HTMLInputElement>('#place-name')!;
      const description = root.querySelector<HTMLTextAreaElement>('#place-description')!;
      expect(name.readOnly).toBe(true);
      expect(description.readOnly).toBe(true);
      if (entry.layer !== 'symbols') {
        const controls = root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('aside[aria-label="Properties"] input:not(#place-name), aside[aria-label="Properties"] select');
        expect(Array.from(controls).some((control) => control.disabled)).toBe(true);
        for (const control of controls) expect(control.disabled).toBe(true);
      }
    }
  });

  it('M3 clicking and pressing Enter on rows during either draft preserves it and shows a finish-or-cancel hint', async () => {
    await open();
    const paths = store as unknown as PathEditing, regions = store as unknown as RegionEditing;
    for (const draftKind of ['path', 'region'] as const) {
      store.selectTool(draftKind === 'path' ? 'draw-path' : 'draw-region');
      for (const point of [{ x: 20, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 60 }]) {
        if (draftKind === 'path') paths.addPathPoint(point);
        else regions.addRegionPoint(point);
      }
      const draft = draftKind === 'path' ? paths.draftPath() : regions.draftRegion();
      expect(draft).not.toBeNull();
      const view = { ...store.view() }, tool = store.activeToolId(), before = serializeProject(store.project);
      const selected = [store.selectedSymbolIndex(), store.selectedLabelIndex(), regions.selectedRegionIndex()];
      row('Amber Keep').click();
      await waitFor(() => /finish.*cancel|cancel.*finish/i.test(panel().textContent ?? ''));
      const target = row('Amber Keep');
      target.focus();
      // jsdom has no native keyboard click; emit it after the bubbling keydown.
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      target.click();
      expect(draftKind === 'path' ? paths.draftPath() : regions.draftRegion()).toEqual(draft);
      expect(store.view()).toEqual(view);
      expect(store.activeToolId()).toBe(tool);
      expect([store.selectedSymbolIndex(), store.selectedLabelIndex(), regions.selectedRegionIndex()]).toEqual(selected);
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      if (draftKind === 'path') paths.cancelPath();
      else regions.cancelRegion();
    }
  });

  it('M3 open Places follows committed names descriptions moves boundaries deletion visibility undo and redo', async () => {
    await open();
    row('Amber Keep').click();
    notes.setSelectedItemName('Renamed Keep');
    notes.setSelectedItemDescription('Astronomy');
    await waitFor(() => !!panel().textContent?.includes('Renamed Keep'));
    await query('astronomy');
    expect(row('Renamed Keep')).toBeDefined();
    notes.setSelectedItemDescription('Other lore');
    await waitFor(() => !!panel().textContent?.includes('No places match'));
    await query('');
    store.selectSymbolAt({ x: 100, y: 100 });
    store.dragSymbol({ x: 300, y: 100 });
    store.endSymbolDrag();
    await waitFor(() => !row('Renamed Keep').textContent?.includes('West Kingdom'));
    expect(row('Renamed Keep').textContent).toContain('Castle');
    store.undo();
    await waitFor(() => !!row('Renamed Keep').textContent?.includes('West Kingdom'));
    store.redo();
    await waitFor(() => !row('Renamed Keep').textContent?.includes('West Kingdom'));
    const regions = store as unknown as RegionEditing;
    navigation.goToPlace({ kind: 'region', item: store.project.regions[0] });
    regions.selectRegionAt({ x: 180, y: 60 });
    regions.dragRegionPoint({ x: 440, y: 40 });
    regions.endRegionDrag();
    regions.selectRegionAt({ x: 180, y: 180 });
    regions.dragRegionPoint({ x: 440, y: 200 });
    regions.endRegionDrag();
    await waitFor(() => !!row('Renamed Keep').textContent?.includes('West Kingdom'));
    navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
    expect(store.deleteSelectedSymbol()).toBe(true);
    await waitFor(() => !panel().textContent?.includes('Renamed Keep'));
    store.undo();
    await waitFor(() => !!panel().textContent?.includes('Renamed Keep'));
    store.redo();
    await waitFor(() => !panel().textContent?.includes('Renamed Keep'));
    store.selectTool('place-symbol');
    store.selectSymbolKind('tower');
    store.placeSymbol({ x: 400, y: 400 });
    navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[store.project.symbols.length - 1] });
    notes.setSelectedItemName('New Tower');
    await waitFor(() => !!panel().textContent?.includes('New Tower'));
    (store as unknown as LayerVisibility).setLayerVisible('symbols', false);
    await waitFor(() => /hidden/i.test(row('New Tower').textContent ?? row('New Tower').getAttribute('aria-label') ?? ''));
  });

  it('M3 New successful Open and applied Generate replace or retain the live Places source as specified', async () => {
    await open();
    const original = serializeProject(store.project);
    store.newProject();
    await waitFor(() => !!panel().textContent?.includes('No places match'));
    const toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    const blob = new Blob([original], { type: 'application/json' });
    Object.defineProperty(blob, 'text', { value: async () => original });
    await toolbar.openFile(blob);
    await waitFor(() => !!panel().textContent?.includes('Amber Keep'));
    const kingdomRow = Array.from(panel().querySelectorAll<HTMLButtonElement>('button'))
      .find((element) => element.querySelector('strong')?.textContent?.trim() === 'West Kingdom');
    expect(kingdomRow).toBeDefined();
    expect(kingdomRow?.querySelector('strong')?.textContent?.trim()).toBe('West Kingdom');
    expect(kingdomRow?.querySelector('span')?.textContent?.trim()).toBe('Kingdom');
    expect(JSON.parse(serializeProject(store.project)).version).toBe(3);
    const client: GenerationClient = {
      generate: async () => {
        const project = store.project;
        const terrain = project.terrain.slice(), biome = project.biome.slice();
        terrain[0] = 2;
        biome[0] = 1;
        return { columns: project.columns, rows: project.rows, terrain, biome, symbols: [] };
      },
      dispose: () => undefined,
    };
    (store as unknown as MapGeneration).setGenerationClient(client);
    const generation = store as unknown as GenerateKeepChoice;
    const options = { seed: 7, style: 'islands', landAmount: 0.4, decorate: false };
    expect(await generation.generateMapFromDialog(options, true)).toBe('applied');
    await waitFor(() => !!panel().textContent?.includes('Amber Keep'));
    expect(row('West Kingdom')).toBeDefined();
    expect(await generation.generateMapFromDialog(options, false)).toBe('applied');
    await waitFor(() => !!panel().textContent?.includes('No places match'));
    store.undo();
    await waitFor(() => !!panel().textContent?.includes('Amber Keep'));
    expect(row('Coast Label')).toBeDefined();
    expect(row('West Kingdom')).toBeDefined();
    store.redo();
    await waitFor(() => !!panel().textContent?.includes('No places match'));
  });
});
