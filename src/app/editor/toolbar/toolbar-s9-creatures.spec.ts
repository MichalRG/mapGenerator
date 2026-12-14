import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory, rootSymbolCategoryNames, SYMBOL_LIBRARY_ROOT_LABELS } from './symbol-picker-test-helpers';

const names = [
  'Deer',
  'Wolf',
  'Brown bear',
  'Polar bear',
  'Camel',
  'Horse',
  'Wild horses',
  'Woolly sheep',
  'Cow',
  'Beaver',
  'Flying dragon',
  'Griffin',
  'Eagle',
  'Sea serpent',
  'Sea snake',
];
const kinds = [
  'deer',
  'wolf',
  'brown-bear',
  'polar-bear',
  'camel',
  'horse',
  'horse-herd',
  'sheep',
  'cow',
  'beaver',
  'flying-dragon',
  'griffin',
  'eagle',
  'sea-serpent',
  'sea-snake',
];
const wildlife = kinds.filter((kind) => !['flying-dragon', 'griffin', 'sea-serpent', 'sea-snake'].includes(kind));
const wildlifeNames = wildlife.map((kind) => names[kinds.indexOf(kind)]);

describe('S9 creature palette', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function palette() {
    const result = root.querySelector<HTMLElement>(
      '[aria-label="Symbol palette"]',
    );
    expect(result, 'Place symbol palette exists').not.toBeNull();
    return result!;
  }
  const name = (element: Element) =>
    element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';
  function button(label: string | RegExp) {
    revealSymbolCategory(fixture, label);
    const result = [
      ...palette().querySelectorAll<HTMLButtonElement>('button'),
    ].find((element) =>
      typeof label === 'string'
        ? name(element) === label
        : label.test(name(element)),
    );
    expect(result, `palette button ${String(label)}`).toBeDefined();
    return result!;
  }
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 2048, height: 2048 }));
    store.selectTool('place-symbol');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
  });

  it('S9 Wildlife exposes ordered keyboard selectable previews and Custom stays last', async () => {
    expect(rootSymbolCategoryNames(palette())).toEqual(
      SYMBOL_LIBRARY_ROOT_LABELS,
    );
    store.addIcons(store.project, [
      {
        name: 'Original test triangle',
        data:
          'data:image/svg+xml;base64,' +
          btoa(
            '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0L8 8L0 8Z"/></svg>',
          ),
      },
    ]);
    await settle();
    expect(rootSymbolCategoryNames(palette())).toEqual([
      ...SYMBOL_LIBRARY_ROOT_LABELS,
      'Custom',
    ]);
    button('Wildlife').click();
    await settle();
    const radios = () => [
      ...palette().querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    ];
    expect(radios().map(name)).toEqual(wildlifeNames);
    for (const radio of radios()) {
      expect(radio.querySelector('svg')?.getAttribute('viewBox')).toBe(
        '0 0 64 64',
      );
      expect(radio.querySelector('svg path')?.getAttribute('d')).toBeTruthy();
    }
    button('Deer').click();
    await settle();
    button('Deer').focus();
    for (let i = 1; i <= wildlifeNames.length; i++) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          bubbles: true,
          cancelable: true,
        }),
      );
      await settle();
      const index = i % wildlifeNames.length;
      expect(document.activeElement).toBe(radios()[index]);
      expect(store.activeSymbolKind()).toBe(wildlife[index]);
      expect(
        radios()
          .filter((radio) => radio.getAttribute('aria-checked') === 'true')
          .map(name),
      ).toEqual([wildlifeNames[index]]);
    }
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('S9 browsing another category without selecting retains the full Creatures variant pool in Single and Scatter', async () => {
    for (const mode of ['single', 'scatter'] as const) {
      store.loadProject(createMapProject({ width: 2048, height: 2048 }));
      store.project.terrain.fill(TerrainCode.Sea);
      store.selectTool('place-symbol');
      await settle();
      button('Wildlife').click();
      await settle();
      button('Deer').click();
      await settle();
      button(/back|categories/i).click();
      await settle();
      button('Trees').click();
      await settle();
      expect(
        palette()
          .querySelector('[role="radiogroup"]')
          ?.getAttribute('aria-label'),
      ).toContain('Trees');
      expect(store.activeSymbolKind()).toBe('deer');
      store.setSymbolPlacementMode(mode);
      store.setScatterOnlyOnLand(false);
      store.setScatterRadius(4);
      store.setScatterDensity(1);
      store.setSymbolRandomisation('variant', true);
      for (let i = 0; i < 120; i++) {
        const point = {
          x: 64 + (i % 12) * 144,
          y: 64 + Math.floor(i / 12) * 144,
        };
        if (mode === 'single') store.placeSymbol(point);
        else {
          expect(store.beginScatterStroke(point)).toBe(true);
          store.endScatterStroke();
        }
      }
      expect(store.project.symbols).toHaveLength(120);
      expect(
        new Set(store.project.symbols.map((record) => record.kind)),
      ).toEqual(new Set(kinds));
      expect(store.scatterOnlyOnLand()).toBe(false);
    }
  });
});
