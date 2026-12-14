import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BEAST_LOOKS } from '../map/beastfolk-heads';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';
import { Toolbar } from './toolbar/toolbar';

/** Beastfolk symbols with a species (spec-mapgen-beastfolk-symbols): placing, editing, the file and the panel. */

function fileWith(symbols: unknown[]): string {
  const project = createMapProject({ width: 256, height: 192 });
  const file = JSON.parse(serializeProject(project)) as Record<string, unknown>;
  file['symbols'] = symbols;
  return JSON.stringify(file);
}

function paintedFills(store: EditorStore): string[] {
  const written: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => key in target ? target[key as string] : () => undefined,
    set: (target, key, value) => {
      if (key === 'fillStyle') written.push(String(value));
      target[key as string] = value;
      return true;
    },
  });
  drawSymbols(ctx as unknown as SymbolContext, store.project.symbols);
  return written;
}

describe('Beastfolk symbols: species in the store and the project file', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    store.selectTool('place-symbol');
  });

  it('places a beast of the chosen species and writes it to the file', () => {
    store.selectSymbolKind('beast-warrior-man');
    store.setBeastSpecies('bear');
    store.placeSymbol({ x: 100, y: 80 });
    expect(store.project.symbols).toEqual([{ kind: 'beast-warrior-man', x: 100, y: 80, scale: 1, species: 'bear' }]);
    expect(paintedFills(store)).toContain(BEAST_LOOKS.bear.fur);
    expect(paintedFills(store)).not.toContain(BEAST_LOOKS.wolf.fur);
    const written = JSON.parse(serializeProject(store.project)).symbols;
    expect(written).toEqual([{ kind: 'beast-warrior-man', x: 100, y: 80, scale: 1, species: 'bear' }]);
    const reopened = parseProjectFile(serializeProject(store.project));
    expect(reopened.ok && reopened.project.symbols).toEqual(store.project.symbols);
    // The species is remembered for the next beast, and never given to a person.
    store.selectSymbolKind('beast-chieftess');
    store.placeSymbol({ x: 140, y: 80 });
    store.selectSymbolKind('person-lady');
    store.placeSymbol({ x: 180, y: 80 });
    expect(store.project.symbols[1].species).toBe('bear');
    expect(store.project.symbols[2]).not.toHaveProperty('species');
  });

  it('places wolves by default and writes no species key', () => {
    expect(store.beastSpecies()).toBe('wolf');
    store.selectSymbolKind('beast-archer-woman');
    store.placeSymbol({ x: 100, y: 80 });
    expect(store.project.symbols[0]).not.toHaveProperty('species');
    expect(serializeProject(store.project)).not.toContain('"species"');
    expect(paintedFills(store)).toContain(BEAST_LOOKS.wolf.fur);
    store.setBeastSpecies('dragon');
    expect(store.beastSpecies()).toBe('wolf');
  });

  it('scatters beasts of the remembered species', () => {
    store.selectSymbolKind('beast-farmer-child');
    store.setBeastSpecies('fox');
    store.setSymbolPlacementMode('scatter');
    store.setScatterOnlyOnLand(false);
    store.beginScatterStroke({ x: 128, y: 96 });
    store.extendScatterStroke({ x: 160, y: 96 });
    store.endScatterStroke();
    expect(store.project.symbols.length).toBeGreaterThan(0);
    expect(store.project.symbols.every((symbol) => symbol.species === 'fox')).toBe(true);
  });

  it('edits the selected beast species as one undo step', () => {
    store.project.symbols.push({ kind: 'beast-chief', x: 100, y: 80, scale: 1 }, { kind: 'person-lord', x: 200, y: 80, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 80 });
    store.endSymbolDrag();
    expect(store.selectedBeastSpecies()).toBe('wolf');
    expect(store.setSelectedBeastSpecies('fox')).toBe(true);
    expect(store.project.symbols[0].species).toBe('fox');
    expect(store.selectedBeastSpecies()).toBe('fox');
    expect(store.setSelectedBeastSpecies('fox')).toBe(false);
    expect(store.setSelectedBeastSpecies('dragon')).toBe(false);
    store.undo();
    expect(store.project.symbols[0]).toEqual({ kind: 'beast-chief', x: 100, y: 80, scale: 1 });
    store.redo();
    expect(store.project.symbols[0].species).toBe('fox');
    // Back to wolf removes the field.
    store.selectSymbolAt({ x: 100, y: 80 });
    store.endSymbolDrag();
    store.setSelectedBeastSpecies('wolf');
    expect(store.project.symbols[0]).not.toHaveProperty('species');
    store.selectSymbolAt({ x: 200, y: 80 });
    store.endSymbolDrag();
    expect(store.selectedBeastSpecies()).toBeNull();
    expect(store.setSelectedBeastSpecies('cat')).toBe(false);
  });

  it('accepts species only on a beast with one of the six species, and no skin on a beast', () => {
    const accepted = parseProjectFile(fileWith([
      { kind: 'beast-chieftess', x: 10, y: 10, scale: 1, species: 'lizard' },
      { kind: 'beast-chief', x: 20, y: 10, scale: 1, species: 'wolf' },
    ]));
    expect(accepted.ok && accepted.project.symbols).toEqual([
      { kind: 'beast-chieftess', x: 10, y: 10, scale: 1, species: 'lizard' },
      { kind: 'beast-chief', x: 20, y: 10, scale: 1 },
    ]);
    for (const [symbol, error] of [
      [{ kind: 'beast-chief', x: 10, y: 10, scale: 1, species: 'dragon' }, 'symbols[0].species must be one of wolf, bear, fox, boar, cat, lizard'],
      [{ kind: 'beast-chief', x: 10, y: 10, scale: 1, species: 2 }, 'symbols[0].species must be one of wolf, bear, fox, boar, cat, lizard'],
      [{ kind: 'person-lord', x: 10, y: 10, scale: 1, species: 'bear' }, 'symbols[0].species is valid only on a beast'],
      [{ kind: 'wolf', x: 10, y: 10, scale: 1, species: 'wolf' }, 'symbols[0].species is valid only on a beast'],
      [{ kind: 'beast-chief', x: 10, y: 10, scale: 1, skin: 'dark' }, 'symbols[0].skin is valid only on a person'],
    ] as const) {
      expect(parseProjectFile(fileWith([symbol]))).toEqual({ ok: false, error });
    }
  });
});

describe('Beastfolk symbols: the Species row', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const swatches = (): HTMLInputElement[] =>
    [...root.querySelectorAll<HTMLInputElement>('app-symbol-attribute-properties[data-attribute="species"] input[type="radio"]')];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore, { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 4242 }],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    store.selectTool('place-symbol');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
  });

  it('shows six named head swatches for a beast to place, sets the remembered species, and hides for other kinds', async () => {
    fixture.componentInstance.symbolPicker()!.openCategory('beastfolk');
    store.selectSymbolKind('beast-warrior-woman');
    await settle();
    expect(root.querySelector('app-symbol-attribute-properties[data-attribute="species"] legend')?.textContent?.trim()).toBe('Species');
    expect(swatches().map((input) => input.getAttribute('aria-label'))).toEqual(['Wolf', 'Bear', 'Fox', 'Boar', 'Cat', 'Lizard']);
    expect([...root.querySelectorAll('app-symbol-attribute-properties[data-attribute="species"] label')].map((label) => label.getAttribute('title')))
      .toEqual(['Wolf', 'Bear', 'Fox', 'Boar', 'Cat', 'Lizard']);
    expect(root.querySelectorAll('app-symbol-attribute-properties[data-attribute="species"] label svg path').length).toBeGreaterThan(30);
    expect(swatches().filter((input) => input.checked).map((input) => input.value)).toEqual(['wolf']);
    expect(root.querySelector('app-symbol-attribute-properties[data-attribute="skin"]')).toBeNull();
    swatches()[5].click();
    await settle();
    expect(store.beastSpecies()).toBe('lizard');
    expect(swatches().filter((input) => input.checked).map((input) => input.value)).toEqual(['lizard']);
    for (const kind of ['person-lord', 'wolf'] as const) {
      store.selectSymbolKind(kind);
      await settle();
      expect(swatches()).toEqual([]);
    }
  });

  it('shows only while Beastfolk is the open picker category, though the chosen kind stays a beast', async () => {
    fixture.componentInstance.symbolPicker()!.openCategory('beastfolk');
    store.selectSymbolKind('beast-chief');
    await settle();
    expect(swatches().length).toBe(6);
    for (const category of ['people', 'settlements', 'trees'] as const) {
      fixture.componentInstance.symbolPicker()!.openCategory(category);
      await settle();
      expect(store.activeSymbolKind()).toBe('beast-chief');
      expect(swatches()).toEqual([]);
    }
    fixture.componentInstance.symbolPicker()!.backToCategories();
    await settle();
    expect(swatches()).toEqual([]);
  });

  it('edits the selected beast, and is absent for a selected person', async () => {
    store.project.symbols.push({ kind: 'beast-chieftess', x: 60, y: 60, scale: 1 }, { kind: 'person-lady', x: 160, y: 60, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 160, y: 60 });
    store.endSymbolDrag();
    await settle();
    expect(swatches()).toEqual([]);
    store.selectSymbolAt({ x: 60, y: 60 });
    store.endSymbolDrag();
    await settle();
    swatches()[2].click();
    await settle();
    expect(store.project.symbols[0].species).toBe('fox');
    expect(store.beastSpecies()).toBe('wolf');
    store.undo();
    expect(store.project.symbols[0]).not.toHaveProperty('species');
  });
});
