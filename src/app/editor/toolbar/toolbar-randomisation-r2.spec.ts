import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { SYMBOL_CATEGORIES } from '../../map/symbol-categories';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

describe('R2 Place symbol Properties', () => {
  let fixture: ComponentFixture<Toolbar>;
  let root: HTMLElement;
  let store: EditorStore;
  const names = [
    'Random size',
    'Random rotation',
    'Random mirror',
    'Random variant',
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    store.selectSymbolKind('conifer');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function panel(): HTMLElement {
    const element = root.querySelector<HTMLElement>(
      '[aria-label="Properties"]',
    );
    expect(element).not.toBeNull();
    expect(element!.textContent).toContain('Symbol scale');
    return element!;
  }

  function nameOf(input: HTMLInputElement): string {
    return (
      input.getAttribute('aria-label') ??
      Array.from(input.labels ?? [])
        .map((label) => label.textContent?.trim())
        .join(' ')
    );
  }

  function checkbox(name: string): HTMLInputElement {
    const input = Array.from(
      panel().querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find((candidate) => nameOf(candidate) === name);
    expect(
      input,
      `Properties exposes the native ${name} checkbox`,
    ).toBeDefined();
    return input!;
  }

  async function clickButton(name: string): Promise<HTMLButtonElement> {
    revealSymbolCategory(fixture, name);
    const button = Array.from(
      panel().querySelectorAll<HTMLButtonElement>('button'),
    ).find(
      (candidate) =>
        (candidate.getAttribute('aria-label') ??
          candidate.textContent?.trim()) === name,
    );
    expect(button, `palette contains ${name}`).toBeDefined();
    button!.click();
    await settle();
    return button!;
  }

  it('R2 native controls toggle independently and explain custom variants without changing the pool or preview', async () => {
    const labels = Array.from(
      panel().querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).map(nameOf);
    expect(labels).not.toContain('Randomise');
    expect(labels).not.toContain('Vary variant');
    for (const name of names) {
      expect(checkbox(name).checked).toBe(false);
      expect(checkbox(name).disabled).toBe(false);
      expect(checkbox(name).tabIndex).toBeGreaterThanOrEqual(0);
    }
    for (const name of names) {
      const before = names.map((entry) => checkbox(entry).checked);
      checkbox(name).focus();
      expect(document.activeElement).toBe(checkbox(name));
      checkbox(name).click();
      await settle();
      expect(names.map((entry) => checkbox(entry).checked)).toEqual(
        names.map((entry, index) =>
          entry === name ? !before[index] : before[index],
        ),
      );
    }
    for (const name of names.slice(0, -1)) checkbox(name).click();
    await settle();
    expect(names.map((name) => checkbox(name).checked)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    store.setSymbolScale(1.35);
    await clickButton('Mountains');
    expect(panel().textContent).toContain('Mountain');
    for (let i = 0; i < 120; i++) store.placeSymbol({ x: 128, y: 128 });
    const kinds = SYMBOL_CATEGORIES.find(
      (category) => category.id === 'trees',
    )!.kinds;
    expect(
      [...new Set(store.project.symbols.map((symbol) => symbol.kind))].sort(),
    ).toEqual([...kinds].sort());
    for (const symbol of store.project.symbols) {
      expect(symbol.scale).toBe(1.35);
      expect(Object.hasOwn(symbol, 'rotation')).toBe(false);
      expect(Object.hasOwn(symbol, 'mirror')).toBe(false);
    }
    expect(store.activeSymbolKind()).toBe('conifer');
    expect(store.symbolScale()).toBe(1.35);
    await clickButton('Back to categories');
    await clickButton('Trees');
    const preview = panel().querySelector<HTMLButtonElement>(
      'button[aria-label="Conifer tree"]',
    );
    expect(preview).not.toBeNull();
    expect(preview!.getAttribute('aria-checked')).toBe('true');
    const artwork = preview!.querySelector('svg')!.innerHTML;
    store.placeSymbol({ x: 256, y: 256 });
    await settle();
    expect(preview!.getAttribute('aria-checked')).toBe('true');
    expect(preview!.querySelector('svg')!.innerHTML).toBe(artwork);
    store.addIcons(store.project, [
      {
        name: 'Arrow',
        data:
          'data:image/svg+xml;base64,' +
          btoa(
            '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
          ),
      },
    ]);
    const asset = store.activeIconId();
    expect(asset).not.toBeNull();
    for (const remembered of [true, false]) {
      store.selectSymbolKind('conifer');
      await settle();
      if (checkbox('Random variant').checked !== remembered)
        checkbox('Random variant').click();
      store.selectIcon(asset!);
      await settle();
      expect(checkbox('Random variant').disabled).toBe(true);
      expect(checkbox('Random variant').checked).toBe(remembered);
      const ids = checkbox('Random variant').getAttribute('aria-describedby');
      expect(ids?.trim()).toBeTruthy();
      const reasons = ids!
        .trim()
        .split(/\s+/)
        .map((id) => document.getElementById(id));
      for (const reason of reasons) {
        expect(reason).not.toBeNull();
        expect(reason!.closest('[hidden], [aria-hidden="true"]')).toBeNull();
        expect(getComputedStyle(reason!).display).not.toBe('none');
        expect(getComputedStyle(reason!).visibility).not.toBe('hidden');
      }
      const explanation = reasons
        .map((reason) => reason!.textContent)
        .join(' ');
      expect(explanation).toMatch(/custom icons?/i);
      expect(explanation).toMatch(/variants?/i);
      expect(explanation).toMatch(
        /\b(?:no|not|cannot|don't|unavailable|unsupported|without)\b/i,
      );
      expect(nameOf(checkbox('Random variant'))).toBe('Random variant');
      for (const name of names.slice(0, -1)) {
        expect(checkbox(name).disabled).toBe(false);
        const before = checkbox(name).checked;
        checkbox(name).click();
        await settle();
        expect(checkbox(name).checked).toBe(!before);
        expect(checkbox('Random variant').checked).toBe(remembered);
      }
      store.selectSymbolKind('conifer');
      await settle();
      expect(checkbox('Random variant').disabled).toBe(false);
      expect(checkbox('Random variant').checked).toBe(remembered);
    }
  });
});
