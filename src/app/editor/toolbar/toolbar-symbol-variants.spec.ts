import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { symbolEntry } from '../../map/symbols';
import { symbolThumbnail } from '../../map/symbol-render';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

const categories = [
  {
    label: 'Mountains',
    legacy: ['Mountain', 'Mountain range'],
    variants: [
      ['mountain-trio', 'Mountain trio'],
      ['snowy-peak', 'Snowy peak'],
      ['ice-mountains', 'Ice Mountains'],
      ['rock-mountains', 'Rock Mountains'],
      ['hill', 'Hill'],
    ],
  },
  {
    label: 'Trees',
    legacy: ['Conifer tree', 'Deciduous tree'],
    variants: [
      ['conifer-group', 'Conifer group'],
      ['deciduous-group', 'Deciduous group'],
      ['dead-tree', 'Dead tree'],
    ],
  },
  {
    label: 'Settlements',
    legacy: ['City', 'Village', 'Camp', 'Port'],
    variants: [
      ['hamlet', 'Hamlet'],
      ['town', 'Town'],
    ],
  },
];

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
function previewPaint(path: Element) {
  const value = path.getAttribute('fill');
  const id = /^url\(#([^)]+)\)$/.exec(value ?? '')?.[1];
  if (!id) return { fill: value };
  const svg = path.closest('svg')!;
  const definition = [...svg.querySelectorAll('linearGradient')].find((gradient) => gradient.id === id)!;
  expect(definition, 'preview gradient resolves locally').toBeDefined();
  const stops = [...definition.querySelectorAll('stop')];
  const paints = stops.map((stop) => {
    const colour = stop.getAttribute('stop-color')!;
    const rgba = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1].split(',').map(Number);
    return {
      colour: rgba ? '#' + rgba.slice(0, 3).map((channel) => channel.toString(16).padStart(2, '0')).join('') : colour,
      alpha: (rgba?.[3] ?? 1) * Number(stop.getAttribute('stop-opacity') ?? 1),
    };
  });
  expect(stops.map((stop) => parseFloat(stop.getAttribute('offset')!) /
    (stop.getAttribute('offset')!.endsWith('%') ? 100 : 1))).toEqual([0, 1]);
  expect(paints.map((paint) => paint.alpha)).toEqual([1, 0]);
  expect(paints[1].colour).toBe(paints[0].colour);
  expect(definition.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
  expect(Number(definition.getAttribute('x1'))).toBe(Number(definition.getAttribute('x2')));
  return {
    fill: paints[0].colour,
    fade: { from: Number(definition.getAttribute('y1')), to: Number(definition.getAttribute('y2')) },
  };
}

describe('S2 expanded symbol palette public behavior', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    store.selectTool('place-symbol');
    await settle(fixture);
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
    vi.restoreAllMocks();
  });

  function button(label: string): HTMLButtonElement {
    revealSymbolCategory(fixture, label);
    const found = Array.from(
      root.querySelectorAll<HTMLButtonElement>('button'),
    ).filter(
      (entry) =>
        (entry.getAttribute('aria-label') ?? entry.textContent?.trim()) ===
        label,
    );
    expect(found.length, `named control ${label}`).toBe(1);
    return found[0];
  }
  const radios = (): HTMLButtonElement[] =>
    Array.from(root.querySelectorAll('[role="radio"]'));
  async function click(label: string): Promise<void> {
    button(label).click();
    await settle(fixture);
  }
  async function previewCategory(index: number): Promise<void> {
    const category = categories[index];
    const additions = category.label === 'Mountains' ? [
      ['blended-peak', 'Blended peak'], ['blended-range', 'Blended range'],
      ['foothills', 'Foothills'], ['shaded-peak', 'Shaded peak'],
      ['sketched-peak', 'Sketched peak'], ['sketched-range', 'Sketched range'], ['sketched-ridge', 'Sketched ridge'],
      ['hill-pair', 'Hill pair'],
      ['hill-range', 'Hill range'],
      ['desert-hill', 'Desert hill'],
      ['dune', 'Dune'],
      ['dune-pair', 'Dune pair'],
      ['dune-field', 'Dune field'],
      ['mountain-hills', 'Mountains and hills'],
      ['mountain-dunes', 'Mountains and dunes'],
      ['iso-peak', '3D peak'], ['iso-peak-outlined', '3D peak (outlined)'],
      ['iso-snowy-peak', '3D snowy peak'], ['iso-snowy-peak-outlined', '3D snowy peak (outlined)'],
      ['iso-range', '3D mountain range'], ['iso-range-outlined', '3D mountain range (outlined)'],
      ['iso-hill', '3D hill'], ['iso-hill-outlined', '3D hill (outlined)'],
      ['iso-foothills', '3D foothills'], ['iso-foothills-outlined', '3D foothills (outlined)'],
      ['iso-snowy-hill', '3D snowy hill'], ['iso-snowy-foothills', '3D snowy foothills'],
    ] : [];
    await click(category.label);
    expect(radios().map((entry) => entry.getAttribute('aria-label'))).toEqual([
      ...category.legacy,
      ...category.variants.map(([, label]) => label),
      ...additions.map(([, label]) => label),
      ...(category.label === 'Trees' ? ['Jungle tree', 'Palm tree', 'Bush', 'Desert bush', 'Fruit tree', 'Orchard', 'Flat conifer', 'Flat conifer group', 'Flat deciduous tree', 'Flat deciduous group', '3D deciduous tree', '3D deciduous trees', '3D conifer', '3D conifers'] : []),
      ...(category.label === 'Settlements' ? ['Walled town', 'Castle town', 'Cathedral city', 'Market town', 'Manor', 'Harbour town', 'Stone cottages', 'Round walled town', 'City (black and white)', 'Village (black and white)', 'Camp (black and white)', 'Port (black and white)', 'Hamlet (black and white)', 'Town (black and white)', 'Walled town (black and white)', 'Castle town (black and white)', 'Cathedral city (black and white)', 'Market town (black and white)', 'Manor (black and white)', 'Harbour town (black and white)', 'Stone cottages (black and white)', 'Round walled town (black and white)', '3D hamlet (black and white)', '3D village (black and white)', '3D town (black and white)', '3D city (black and white)', '3D castle (black and white)', '3D port (black and white)', '3D hamlet', '3D village', '3D town', '3D city', '3D castle', '3D port'] : []),
    ]);
    for (const [id, label] of [...category.variants, ...additions]) {
      const radio = button(label);
      const entry = symbolEntry(id);
      expect(entry, `registered art for ${id}`).toBeDefined();
      if (!entry) throw new Error(`Missing ${id}`);
      const preview = radio.querySelector('svg');
      expect(preview?.getAttribute('viewBox')).toBe('0 0 64 64');
      expect(
        Array.from(preview!.querySelectorAll('path')).map((path) => ({
          d: path.getAttribute('d'),
          ...previewPaint(path),
          stroke: path.getAttribute('stroke'),
          width: Number(path.getAttribute('stroke-width')),
          ...(path.hasAttribute('fill-opacity') ? { opacity: Number(path.getAttribute('fill-opacity')) } : {}),
        })),
      ).toEqual(symbolThumbnail(entry));
      for (const [index, path] of Array.from(preview!.querySelectorAll('path')).entries()) {
        expect(path.getAttribute('fill-opacity')).toBe(entry.art[index].opacity === undefined ? null : String(entry.art[index].opacity));
        expect(path.getAttribute('stroke-opacity')).toBe(entry.art[index].opacity === undefined ? null : String(entry.art[index].opacity));
      }
      await click(label);
      expect(store.activeSymbolKind()).toBe(id);
      expect(radio.getAttribute('aria-checked')).toBe('true');
    }
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
  }

  it('S2 Mountains exposes selectable labeled previews for each mountain variant', async () => {
    await previewCategory(0);
  });

  it('filters mountain terrain types and places a dune at the current scale', async () => {
    await click('Mountains');
    const filter = async (label: string) => {
      const filters = root.querySelector('[aria-label="Mountain symbol types"]')!;
      const choice = [...filters.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
      expect(choice).toBeDefined();
      choice!.click();
      await settle(fixture);
    };
    const labels = () => radios().map((entry) => entry.getAttribute('aria-label'));
    await filter('Dunes');
    expect(labels()).toEqual(['Dune', 'Dune pair', 'Dune field']);
    await click('Dune field');
    store.setSymbolScale(1.5);
    store.placeSymbol({ x: 100, y: 120 });
    expect(store.project.symbols.at(-1)).toMatchObject({ kind: 'dune-field', scale: 1.5 });

    await filter('Mixed');
    expect(labels()).toEqual(['Mountains and hills', 'Mountains and dunes']);
    await filter('Hills');
    expect(labels()).toContain('Desert hill');
    expect(labels()).not.toContain('Dune');
    await filter('Peaks');
    expect(labels()).toContain('Snowy peak');
    expect(labels()).not.toContain('Hill pair');
    await filter('All');
    expect(labels()).toContain('Dune field');
    expect(button('Dune field').getAttribute('aria-checked')).toBe('true');
  });
  it('S2 Trees exposes selectable labeled previews for each mountain variant', async () => {
    await previewCategory(1);
  });
  it('S2 Settlements exposes selectable labeled previews for both new variants', async () => {
    await previewCategory(2);
  });

  it('S2 browsing preserves placement state and expanded arrow navigation wraps with category focus restoration', async () => {
    store.setSymbolScale(1.75);
    const before = serializeProject(store.project);
    for (const category of categories) {
      await click(category.label);
      expect(store.activeSymbolKind()).toBe('mountain');
      expect(store.symbolScale()).toBe(1.75);
      await click('Back to categories');
      expect(document.activeElement).toBe(button(category.label));
    }
    expect(serializeProject(store.project)).toBe(before);
    await click('Trees');
    const expected = [
      ...categories[1].legacy,
      ...categories[1].variants.map(([, label]) => label),
      'Jungle tree', 'Palm tree', 'Bush', 'Desert bush', 'Fruit tree', 'Orchard',
      'Flat conifer', 'Flat conifer group', 'Flat deciduous tree', 'Flat deciduous group',
      '3D deciduous tree', '3D deciduous trees', '3D conifer', '3D conifers',
    ];
    expect(radios().map((entry) => entry.getAttribute('aria-label'))).toEqual(
      expected,
    );
    radios()[0].focus();
    for (const [key, label] of [
      ['ArrowLeft', '3D conifers'],
      ['ArrowRight', 'Conifer tree'],
      ['ArrowUp', '3D conifers'],
      ['ArrowDown', 'Conifer tree'],
    ]) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await settle(fixture);
      expect(document.activeElement).toBe(button(label));
      expect(button(label).getAttribute('aria-checked')).toBe('true');
    }
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
  });

  it('S2 pointer and arrow selections feed one placement per map point at the current scale', async () => {
    store.setSymbolScale(1.75);
    let placed = 0;
    for (const category of categories) {
      await click(category.label);
      for (const [id, label] of category.variants) {
        if (placed % 2 === 0) {
          await click(label);
        } else {
          const target = button(label);
          const list = radios();
          const index = list.indexOf(target);
          list[index - 1].focus();
          list[index - 1].dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'ArrowRight',
              bubbles: true,
              cancelable: true,
            }),
          );
          await settle(fixture);
          expect(document.activeElement).toBe(target);
        }
        expect(store.activeSymbolKind()).toBe(id);
        expect(store.project.symbols.length).toBe(placed);
        const point = { x: 40 + placed * 20, y: 200 - placed * 15 };
        store.placeSymbol(point);
        placed++;
        expect(store.project.symbols.length).toBe(placed);
        expect(store.project.symbols.at(-1)).toEqual({
          kind: id,
          ...point,
          scale: 1.75,
        });
      }
      await click('Back to categories');
    }
    store.undo();
    expect(store.project.symbols.length).toBe(placed - 1);
    store.redo();
    expect(store.project.symbols.length).toBe(placed);
  });

  it('S2 malformed recognized-symbol Open shows the indexed field error and retains the loaded map', async () => {
    const current = store.project;
    const before = serializeProject(current);
    const file = JSON.parse(before);
    file.symbols = [{ kind: 'town', x: -1, y: 20, scale: 1 }];
    const blob = new Blob(['fixture']);
    Object.defineProperty(blob, 'text', {
      value: async () => JSON.stringify(file),
    });
    await fixture.componentInstance.openFile(blob);
    await settle(fixture);
    const alert = root.querySelector('[role="alert"]');
    expect(alert, 'Open error alert exists').not.toBeNull();
    expect(alert!.textContent).toContain('Could not open file');
    expect(alert!.textContent).toContain('symbols[0].x');
    expect(store.project).toBe(current);
    expect(serializeProject(store.project)).toBe(before);
  });
});
