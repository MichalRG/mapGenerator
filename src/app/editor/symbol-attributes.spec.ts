import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { CLASSIC_ROOF, settlementRoofColour } from '../map/settlement-roof';
import { CLASSIC_SAIL, SAIL_STRIPE, shipSailColour } from '../map/ship-sail';
import { FRUIT_LOOKS } from '../map/fruit-tree-art';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';
import { Toolbar } from './toolbar/toolbar';

/** Roof colour, sail colour and fruit (spec-mapgen-symbol-attributes): placing, editing, the file and the panel. */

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

describe('Symbol attributes: roof, sail and fruit in the store and the project file', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    store.selectTool('place-symbol');
  });

  it('places settlements, ships and fruit trees with the remembered values and writes them', () => {
    store.setSymbolAttribute('roof', 'blue');
    store.setSymbolAttribute('sail', 'red');
    store.setSymbolAttribute('fruit', 'pear');
    for (const [kind, x] of [['village', 40], ['iso-town', 80], ['ship', 120], ['iso-sailing-ship', 160], ['fruit-trees', 200], ['camp', 230], ['harbour-town', 20]] as const) {
      store.selectSymbolKind(kind);
      store.placeSymbol({ x, y: 80 });
    }
    expect(store.project.symbols).toEqual([
      { kind: 'village', x: 40, y: 80, scale: 1, roof: 'blue' },
      { kind: 'iso-town', x: 80, y: 80, scale: 1, roof: 'blue' },
      { kind: 'ship', x: 120, y: 80, scale: 1, sail: 'red' },
      { kind: 'iso-sailing-ship', x: 160, y: 80, scale: 1, sail: 'red' },
      { kind: 'fruit-trees', x: 200, y: 80, scale: 1, fruit: 'pear' },
      { kind: 'camp', x: 230, y: 80, scale: 1 },
      // The boat in a port keeps white sails: a port carries a roof colour, never a sail colour.
      { kind: 'harbour-town', x: 20, y: 80, scale: 1, roof: 'blue' },
    ]);
    const fills = paintedFills(store);
    expect(fills).toContain(settlementRoofColour('blue'));
    expect(fills).toContain(shipSailColour('red'));
    expect(fills).toContain(FRUIT_LOOKS.pear.fill);
    expect(fills).toContain(CLASSIC_SAIL);
    const reopened = parseProjectFile(serializeProject(store.project));
    expect(reopened.ok && reopened.project.symbols).toEqual(store.project.symbols);
  });

  it('places the default looks without fields, and ignores unknown values', () => {
    expect(store.symbolAttributes()).toMatchObject({ roof: 'default', sail: 'white', fruit: 'apple' });
    store.setSymbolAttribute('roof', 'pink');
    store.setSymbolAttribute('sail', 'gold');
    store.setSymbolAttribute('fruit', 'banana');
    expect(store.symbolAttributes()).toMatchObject({ roof: 'default', sail: 'white', fruit: 'apple' });
    for (const kind of ['town', 'sailing-ship', 'fruit-tree'] as const) {
      store.selectSymbolKind(kind);
      store.placeSymbol({ x: 100, y: 80 });
    }
    const written = serializeProject(store.project);
    for (const key of ['"roof"', '"sail"', '"fruit"']) expect(written).not.toContain(key);
    const fills = paintedFills(store);
    expect(fills).toContain(CLASSIC_ROOF);
    expect(fills).toContain(CLASSIC_SAIL);
    expect(fills).toContain(FRUIT_LOOKS.apple.fill);
  });

  it('scatters with the remembered roof colour', () => {
    store.selectSymbolKind('hamlet');
    store.setSymbolAttribute('roof', 'green');
    store.setSymbolPlacementMode('scatter');
    store.setScatterOnlyOnLand(false);
    store.beginScatterStroke({ x: 128, y: 96 });
    store.extendScatterStroke({ x: 160, y: 96 });
    store.endScatterStroke();
    expect(store.project.symbols.length).toBeGreaterThan(0);
    expect(store.project.symbols.every((symbol) => symbol.roof === 'green')).toBe(true);
  });

  it('edits the selected item as one undo step, back to the default removing the field', () => {
    store.project.symbols.push({ kind: 'castle-town', x: 60, y: 80, scale: 1 }, { kind: 'iso-ship', x: 140, y: 80, scale: 1 }, { kind: 'fruit-tree', x: 210, y: 80, scale: 1 });
    store.selectTool('select-symbol');
    for (const [x, key, value, defaultValue] of [[60, 'roof', 'ochre', 'default'], [140, 'sail', 'striped', 'white'], [210, 'fruit', 'cherry', 'apple']] as const) {
      store.selectSymbolAt({ x, y: 80 });
      store.endSymbolDrag();
      expect(store.selectedSymbolAttributes()).toEqual({ [key]: defaultValue });
      expect(store.setSelectedSymbolAttribute(key, value)).toBe(true);
      expect(store.setSelectedSymbolAttribute(key, value)).toBe(false);
      expect(store.setSelectedSymbolAttribute(key, 'nonsense')).toBe(false);
      expect(store.setSelectedSymbolAttribute(key === 'roof' ? 'sail' : 'roof', 'red')).toBe(false);
    }
    expect(store.project.symbols.map((symbol) => [symbol.roof, symbol.sail, symbol.fruit])).toEqual([['ochre', undefined, undefined], [undefined, 'striped', undefined], [undefined, undefined, 'cherry']]);
    store.undo();
    expect(store.project.symbols[2]).toEqual({ kind: 'fruit-tree', x: 210, y: 80, scale: 1 });
    store.undo();
    expect(store.project.symbols[1]).toEqual({ kind: 'iso-ship', x: 140, y: 80, scale: 1 });
    store.redo();
    expect(store.project.symbols[1].sail).toBe('striped');
    store.selectSymbolAt({ x: 60, y: 80 });
    store.endSymbolDrag();
    store.setSelectedSymbolAttribute('roof', 'default');
    expect(store.project.symbols[0]).not.toHaveProperty('roof');
  });

  it('accepts each field only on the kinds that carry it, with a known value', () => {
    const accepted = parseProjectFile(fileWith([
      { kind: 'iso-castle', x: 10, y: 10, scale: 1, roof: 'black' },
      { kind: 'port', x: 20, y: 10, scale: 1, roof: 'default' },
      { kind: 'sailing-ship', x: 30, y: 10, scale: 1, sail: 'white' },
      { kind: 'iso-ship', x: 40, y: 10, scale: 1, sail: 'cream' },
      { kind: 'fruit-trees', x: 50, y: 10, scale: 1, fruit: 'plum' },
      { kind: 'fruit-tree', x: 60, y: 10, scale: 1, fruit: 'apple' },
    ]));
    expect(accepted.ok && accepted.project.symbols).toEqual([
      { kind: 'iso-castle', x: 10, y: 10, scale: 1, roof: 'black' },
      { kind: 'port', x: 20, y: 10, scale: 1 },
      { kind: 'sailing-ship', x: 30, y: 10, scale: 1 },
      { kind: 'iso-ship', x: 40, y: 10, scale: 1, sail: 'cream' },
      { kind: 'fruit-trees', x: 50, y: 10, scale: 1, fruit: 'plum' },
      { kind: 'fruit-tree', x: 60, y: 10, scale: 1 },
    ]);
    for (const [symbol, error] of [
      [{ kind: 'town', x: 1, y: 1, scale: 1, roof: 'pink' }, 'symbols[0].roof must be one of default, red, blue, slate, green, brown, ochre, purple, black'],
      [{ kind: 'camp', x: 1, y: 1, scale: 1, roof: 'red' }, 'symbols[0].roof is valid only on a settlement with roofs'],
      [{ kind: 'castle', x: 1, y: 1, scale: 1, roof: 'red' }, 'symbols[0].roof is valid only on a settlement with roofs'],
      [{ kind: 'dot', x: 1, y: 1, scale: 1, roof: 'red' }, 'symbols[0].roof is valid only on a settlement with roofs'],
      [{ kind: 'ship', x: 1, y: 1, scale: 1, sail: 'purple' }, 'symbols[0].sail must be one of white, cream, red, black, blue, green, striped'],
      [{ kind: 'port', x: 1, y: 1, scale: 1, sail: 'red' }, 'symbols[0].sail is valid only on a ship'],
      [{ kind: 'fruit-tree', x: 1, y: 1, scale: 1, fruit: 'banana' }, 'symbols[0].fruit must be one of apple, pear, citrus, lemon, cherry, plum'],
      [{ kind: 'deciduous', x: 1, y: 1, scale: 1, fruit: 'apple' }, 'symbols[0].fruit is valid only on a fruit tree'],
      [{ kind: 'fruit-tree', x: 1, y: 1, scale: 1, skin: 'dark' }, 'symbols[0].skin is valid only on a person'],
    ] as const) {
      expect(parseProjectFile(fileWith([symbol]))).toEqual({ ok: false, error });
    }
  });

  it('paints striped sails over white ones, in every format the same', () => {
    store.setSymbolAttribute('sail', 'striped');
    store.selectSymbolKind('ship');
    store.placeSymbol({ x: 100, y: 80 });
    const fills = paintedFills(store);
    expect(fills).toContain(CLASSIC_SAIL);
    expect(fills).toContain(SAIL_STRIPE);
  });
});

describe('Symbol attributes: the Roof colour, Sail colour and Fruit rows', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const rows = (): string[] =>
    [...root.querySelectorAll('app-symbol-attribute-properties')].map((row) => row.querySelector('legend')?.textContent?.trim() ?? '');
  const swatches = (key: string): HTMLInputElement[] =>
    [...root.querySelectorAll<HTMLInputElement>(`app-symbol-attribute-properties[data-attribute="${key}"] input[type="radio"]`)];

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

  it('shows each row only while its category is open and a kind carrying it is chosen', async () => {
    const open = async (category: 'settlements' | 'sea' | 'trees' | 'creatures', kind?: Parameters<EditorStore['selectSymbolKind']>[0]) => {
      fixture.componentInstance.symbolPicker()!.openCategory(category);
      if (kind) store.selectSymbolKind(kind);
      await settle();
      return rows();
    };
    expect(await open('settlements', 'village')).toEqual(['Roof colour']);
    expect(swatches('roof').map((input) => input.getAttribute('aria-label')))
      .toEqual(['Mixed (default)', 'Red', 'Blue', 'Slate', 'Green', 'Brown', 'Ochre', 'Purple', 'Black']);
    expect(swatches('roof').filter((input) => input.checked).map((input) => input.value)).toEqual(['default']);
    swatches('roof')[3].click();
    await settle();
    expect(store.symbolAttributes().roof).toBe('slate');
    // The camp's tents have no roof: no Roof colour row.
    expect(await open('settlements', 'camp')).toEqual([]);
    // The chosen kind stays the camp, but another category is open: no row until a ship is chosen.
    expect(await open('sea')).toEqual([]);
    expect(await open('sea', 'ship')).toEqual(['Sail colour']);
    expect(swatches('sail').map((input) => input.value)).toEqual(['white', 'cream', 'red', 'black', 'blue', 'green', 'striped']);
    swatches('sail')[6].click();
    await settle();
    expect(store.symbolAttributes().sail).toBe('striped');
    expect(await open('sea', 'big-fish')).toEqual([]);
    expect(await open('sea', 'whirlpool')).toEqual([]);
    expect(await open('sea', 'iso-sailing-ship')).toEqual(['Sail colour']);
    expect(await open('trees', 'deciduous')).toEqual([]);
    expect(await open('trees', 'fruit-trees')).toEqual(['Fruit']);
    expect(swatches('fruit').map((input) => input.getAttribute('aria-label'))).toEqual(['Apple', 'Pear', 'Citrus', 'Lemon', 'Cherry', 'Plum']);
    expect(root.querySelectorAll('app-symbol-attribute-properties[data-attribute="fruit"] svg path').length).toBeGreaterThan(6);
    swatches('fruit')[2].click();
    await settle();
    expect(store.symbolAttributes().fruit).toBe('citrus');
    expect(await open('creatures')).toEqual([]);
    fixture.componentInstance.symbolPicker()!.backToCategories();
    await settle();
    expect(rows()).toEqual([]);
  });

  it('shows the selected item’s row and edits it', async () => {
    store.project.symbols.push({ kind: 'iso-village', x: 60, y: 60, scale: 1 }, { kind: 'deer', x: 160, y: 60, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 160, y: 60 });
    store.endSymbolDrag();
    await settle();
    expect(rows()).toEqual([]);
    store.selectSymbolAt({ x: 60, y: 60 });
    store.endSymbolDrag();
    await settle();
    expect(rows()).toEqual(['Roof colour']);
    swatches('roof')[8].click();
    await settle();
    expect(store.project.symbols[0].roof).toBe('black');
    expect(store.symbolAttributes().roof).toBe('default');
    store.undo();
    expect(store.project.symbols[0]).not.toHaveProperty('roof');
  });
});
