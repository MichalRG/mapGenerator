import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { PERSON_SKIN_COLORS } from '../map/person-skin';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';
import { Toolbar } from './toolbar/toolbar';

/** People symbols with a skin tone (spec-mapgen-people-symbols): placing, editing, the file and the panel. */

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

describe('People symbols: skin tone in the store and the project file', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    store.selectTool('place-symbol');
  });

  it('places a person in the chosen tone and writes it to the file', () => {
    store.selectSymbolKind('person-farmer-woman');
    store.setPersonSkin('dark');
    store.placeSymbol({ x: 100, y: 80 });
    expect(store.project.symbols).toEqual([{ kind: 'person-farmer-woman', x: 100, y: 80, scale: 1, skin: 'dark' }]);
    expect(paintedFills(store)).toContain(PERSON_SKIN_COLORS.dark);
    const written = JSON.parse(serializeProject(store.project)).symbols;
    expect(written).toEqual([{ kind: 'person-farmer-woman', x: 100, y: 80, scale: 1, skin: 'dark' }]);
    const reopened = parseProjectFile(serializeProject(store.project));
    expect(reopened.ok && reopened.project.symbols).toEqual(store.project.symbols);
    // The tone is remembered for the next person.
    store.selectSymbolKind('person-lord');
    store.placeSymbol({ x: 140, y: 80 });
    expect(store.project.symbols[1].skin).toBe('dark');
  });

  it('places medium by default and writes no skin key', () => {
    expect(store.personSkin()).toBe('medium');
    store.selectSymbolKind('person-archer-man');
    store.placeSymbol({ x: 100, y: 80 });
    expect(store.project.symbols[0]).not.toHaveProperty('skin');
    expect(serializeProject(store.project)).not.toContain('"skin"');
    expect(paintedFills(store)).toContain(PERSON_SKIN_COLORS.medium);
    store.setPersonSkin('green');
    expect(store.personSkin()).toBe('medium');
  });

  it('never gives the siege engine or other kinds a tone', () => {
    store.setPersonSkin('olive');
    for (const kind of ['siege-engine', 'castle'] as const) {
      store.selectSymbolKind(kind);
      store.placeSymbol({ x: 100, y: 80 });
    }
    expect(store.project.symbols.every((symbol) => !('skin' in symbol))).toBe(true);
  });

  it('scatters people in the remembered tone', () => {
    store.selectSymbolKind('person-farmer-child');
    store.setPersonSkin('brown');
    store.setSymbolPlacementMode('scatter');
    store.setScatterOnlyOnLand(false);
    store.beginScatterStroke({ x: 128, y: 96 });
    store.extendScatterStroke({ x: 160, y: 96 });
    store.endScatterStroke();
    expect(store.project.symbols.length).toBeGreaterThan(0);
    expect(store.project.symbols.every((symbol) => symbol.skin === 'brown')).toBe(true);
  });

  it('edits the selected person tone as one undo step', () => {
    store.project.symbols.push({ kind: 'person-lord', x: 100, y: 80, scale: 1 }, { kind: 'castle', x: 200, y: 80, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 80 });
    store.endSymbolDrag();
    expect(store.selectedPersonSkin()).toBe('medium');
    expect(store.setSelectedPersonSkin('olive')).toBe(true);
    expect(store.project.symbols[0].skin).toBe('olive');
    expect(store.selectedPersonSkin()).toBe('olive');
    expect(store.setSelectedPersonSkin('olive')).toBe(false);
    expect(store.setSelectedPersonSkin('green')).toBe(false);
    store.undo();
    expect(store.project.symbols[0]).toEqual({ kind: 'person-lord', x: 100, y: 80, scale: 1 });
    store.redo();
    expect(store.project.symbols[0].skin).toBe('olive');
    // Back to medium removes the field.
    store.selectSymbolAt({ x: 100, y: 80 });
    store.endSymbolDrag();
    store.setSelectedPersonSkin('medium');
    expect(store.project.symbols[0]).not.toHaveProperty('skin');
    store.selectSymbolAt({ x: 200, y: 80 });
    store.endSymbolDrag();
    expect(store.selectedPersonSkin()).toBeNull();
    expect(store.setSelectedPersonSkin('dark')).toBe(false);
  });

  it('accepts skin only on a person with one of the six tones', () => {
    const accepted = parseProjectFile(fileWith([
      { kind: 'person-lady', x: 10, y: 10, scale: 1, skin: 'fair' },
      { kind: 'person-lord', x: 20, y: 10, scale: 1, skin: 'medium' },
    ]));
    expect(accepted.ok && accepted.project.symbols).toEqual([
      { kind: 'person-lady', x: 10, y: 10, scale: 1, skin: 'fair' },
      { kind: 'person-lord', x: 20, y: 10, scale: 1 },
    ]);
    for (const [symbol, error] of [
      [{ kind: 'person-lady', x: 10, y: 10, scale: 1, skin: 'green' }, 'symbols[0].skin must be one of light, fair, medium, olive, brown, dark'],
      [{ kind: 'person-lady', x: 10, y: 10, scale: 1, skin: 3 }, 'symbols[0].skin must be one of light, fair, medium, olive, brown, dark'],
      [{ kind: 'castle', x: 10, y: 10, scale: 1, skin: 'dark' }, 'symbols[0].skin is valid only on a person'],
      [{ kind: 'siege-engine', x: 10, y: 10, scale: 1, skin: 'dark' }, 'symbols[0].skin is valid only on a person'],
    ] as const) {
      expect(parseProjectFile(fileWith([symbol]))).toEqual({ ok: false, error });
    }
  });
});

describe('People symbols: the Skin tone row', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const swatches = (): HTMLInputElement[] =>
    [...root.querySelectorAll<HTMLInputElement>('app-symbol-attribute-properties[data-attribute="skin"] input[type="radio"]')];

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

  it('shows six named swatches for a person to place, sets the remembered tone, and hides for other kinds', async () => {
    fixture.componentInstance.symbolPicker()!.openCategory('people');
    store.selectSymbolKind('person-warrior-woman');
    await settle();
    expect(root.querySelector('app-symbol-attribute-properties[data-attribute="skin"] legend')?.textContent?.trim()).toBe('Skin tone');
    expect(swatches().map((input) => input.getAttribute('aria-label'))).toEqual(['Light', 'Fair', 'Medium', 'Olive', 'Brown', 'Dark']);
    expect(swatches().filter((input) => input.checked).map((input) => input.value)).toEqual(['medium']);
    swatches()[5].click();
    await settle();
    expect(store.personSkin()).toBe('dark');
    expect(swatches().filter((input) => input.checked).map((input) => input.value)).toEqual(['dark']);
    for (const kind of ['siege-engine', 'deer'] as const) {
      store.selectSymbolKind(kind);
      await settle();
      expect(swatches()).toEqual([]);
    }
  });

  it('shows only while People is the open picker category, though the chosen kind stays a person', async () => {
    fixture.componentInstance.symbolPicker()!.openCategory('people');
    store.selectSymbolKind('person-lady');
    await settle();
    expect(swatches().length).toBe(6);
    fixture.componentInstance.symbolPicker()!.openCategory('creatures');
    await settle();
    expect(store.activeSymbolKind()).toBe('person-lady');
    expect(swatches()).toEqual([]);
    fixture.componentInstance.symbolPicker()!.backToCategories();
    await settle();
    expect(swatches()).toEqual([]);
    fixture.componentInstance.symbolPicker()!.openCategory('people');
    await settle();
    expect(swatches().length).toBe(6);
  });

  it('edits the selected person, and is absent for a selected siege engine', async () => {
    store.project.symbols.push({ kind: 'person-lady', x: 60, y: 60, scale: 1 }, { kind: 'siege-engine', x: 160, y: 60, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 160, y: 60 });
    store.endSymbolDrag();
    await settle();
    expect(swatches()).toEqual([]);
    store.selectSymbolAt({ x: 60, y: 60 });
    store.endSymbolDrag();
    await settle();
    swatches()[3].click();
    await settle();
    expect(store.project.symbols[0].skin).toBe('olive');
    expect(store.personSkin()).toBe('medium');
    store.undo();
    expect(store.project.symbols[0]).not.toHaveProperty('skin');
  });
});
