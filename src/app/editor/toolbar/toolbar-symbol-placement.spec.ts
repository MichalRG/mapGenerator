import { type InjectionToken } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { SYMBOL_CATEGORIES } from '../../map/symbol-categories';
import * as storeModule from '../editor-store';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

describe('R1 placement properties controls', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    const token: unknown = Reflect.get(storeModule, 'SYMBOL_PLACEMENT_SEED_SOURCE');
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        ...(token
          ? [{ provide: token as InjectionToken<() => number>, useValue: () => 918273 }]
          : []),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.selectTool('place-symbol');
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

  function checkbox(name: string): HTMLInputElement {
    const panel = root.querySelector('[aria-label="Properties"]');
    expect(panel, 'Place symbol Properties exists').not.toBeNull();
    const input = Array.from(
      panel!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find(
      (candidate) =>
        (candidate.getAttribute('aria-label') ??
          Array.from(candidate.labels ?? [])
            .map((label) => label.textContent?.trim())
            .join(' ')) === name,
    );
    expect(input, `R1 Properties exposes the labelled ${name} checkbox`).toBeDefined();
    return input!;
  }

  async function toggle(name: string): Promise<void> {
    checkbox(name).click();
    await settle();
  }

  async function click(name: string): Promise<void> {
    revealSymbolCategory(fixture, name);
    const button = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[aria-label="Properties"] button'),
    ).find((item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === name);
    expect(button, `palette button ${name}`).toBeDefined();
    button!.click();
    await settle();
  }

  it('R1 labelled native checkboxes expose defaults and preserve state while disabled', async () => {
    for (const name of ['Random size', 'Random rotation', 'Random mirror', 'Random variant']) {
      expect(checkbox(name).checked).toBe(false);
      expect(checkbox(name).disabled).toBe(false);
      checkbox(name).focus();
      expect(document.activeElement).toBe(checkbox(name));
      expect(checkbox(name).tabIndex).toBeGreaterThanOrEqual(0);
    }
    await toggle('Random size');
    expect(checkbox('Random rotation').checked).toBe(false);
    expect(checkbox('Random mirror').checked).toBe(false);
    expect(checkbox('Random variant').checked).toBe(false);
    await toggle('Random variant');
    expect(checkbox('Random variant').checked).toBe(true);
    await toggle('Random size');
    expect(checkbox('Random variant').disabled).toBe(false);
    expect(checkbox('Random variant').checked).toBe(true);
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
    const icon = store.activeIconId();
    expect(icon).not.toBeNull();
    await settle();
    expect(checkbox('Random variant').disabled).toBe(true);
    expect(checkbox('Random variant').checked).toBe(true);
    store.selectSymbolKind('conifer');
    await settle();
    expect(checkbox('Random variant').disabled).toBe(false);
    expect(checkbox('Random variant').checked).toBe(true);
    expect(checkbox('Random size').checked).toBe(false);
    await toggle('Random variant');
    store.selectIcon(icon!);
    await settle();
    expect(checkbox('Random variant').disabled).toBe(true);
    expect(checkbox('Random variant').checked).toBe(false);
    store.selectSymbolKind('conifer');
    await settle();
    expect(checkbox('Random variant').disabled).toBe(false);
    expect(checkbox('Random variant').checked).toBe(false);
  });

  it('R1 browsing another palette category never changes the random variant pool or chosen preview', async () => {
    store.selectSymbolKind('conifer');
    store.setSymbolScale(1.35);
    const selected = store.activeSymbolKind(),
      scale = store.symbolScale();
    await toggle('Random variant');
    await click('Mountains');
    const group = root.querySelector('[role="radiogroup"][aria-label="Mountains"]');
    expect(group).not.toBeNull();
    const mountain = group!.querySelector('[role="radio"][aria-label="Mountain"]');
    expect(mountain).not.toBeNull();
    expect(mountain!.getAttribute('aria-checked')).toBe('false');
    expect(selected).toBe('conifer');
    expect(scale).toBe(1.35);
    expect(store.activeSymbolKind()).toBe(selected);
    expect(store.symbolScale()).toBe(scale);
    for (let i = 0; i < 160; i++) store.placeSymbol({ x: 64, y: 64 });
    const treeKinds = SYMBOL_CATEGORIES.find((category) => category.id === 'trees')!.kinds;
    expect([...new Set(store.project.symbols.map((symbol) => symbol.kind))].sort()).toEqual(
      [...treeKinds].sort(),
    );
    expect(store.activeSymbolKind()).toBe(selected);
    expect(store.symbolScale()).toBe(scale);
    await toggle('Random variant');
    store.placeSymbol({ x: 64, y: 64 });
    expect(store.project.symbols.at(-1)?.kind).toBe('conifer');
  });
});
