import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor-store';
import { SYMBOL_TOOLS, TOOLS, WILDS_TOOLS } from '../tools';
import { revealSymbolCategory } from '../toolbar/symbol-picker-test-helpers';
import { MapEditor } from './map-editor';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Editor layout with the symbol tools (MapEditor mounted, no 2D context)', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element): string => el.textContent?.trim() ?? '';
  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const one = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T => {
    const found = all<T>(selector, scope);
    expect(found.length, `expected exactly one ${selector}`).toBe(1);
    return found[0];
  };
  const tools = (): HTMLElement => one('[aria-label="Tools"]');
  const properties = (): HTMLElement => one('[aria-label="Properties"]');
  const pressed = (): HTMLButtonElement[] => all<HTMLButtonElement>('button[aria-pressed]', tools());
  const palettes = (): HTMLElement[] => all('[role="group"][aria-label="Symbol palette"]');
  async function openFortifications(): Promise<void> {
    revealSymbolCategory(fixture, 'Fortifications');
    const category = all<HTMLButtonElement>('button', palettes()[0]).find(
      (b) => (b.getAttribute('aria-label') ?? text(b)) === 'Fortifications',
    );
    expect(category).toBeDefined();
    category!.click();
    await settle(fixture);
  }

  async function useTool(id: Parameters<EditorStore['selectTool']>[0]): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
  }

  describe('Tools strip', () => {
    it('starts the Tools strip buttons with the TOOLS then SYMBOL_TOOLS labels', () => {
      const leading = [...TOOLS, ...WILDS_TOOLS, ...SYMBOL_TOOLS].map((t) => t.label);
      expect(pressed().map(text).slice(0, leading.length)).toEqual(leading);
    });

    it('keeps the tool buttons inside the Tools strip', () => {
      const strip = tools();
      for (const b of pressed()) {
        expect(b.closest('[aria-label="Tools"]'), text(b)).toBe(strip);
      }
    });

    it('gives every button in the Tools strip an aria-pressed attribute', () => {
      for (const b of all<HTMLButtonElement>('button', tools())) {
        expect(b.hasAttribute('aria-pressed'), text(b)).toBe(true);
      }
    });

    it('holds one Symbols group after the View, Terrain and Biomes groups', () => {
      const strip = tools();
      const labels = all('[role="group"]', strip).map((g) => g.getAttribute('aria-label'));
      expect(labels.slice(0, 4)).toEqual(['View', 'Terrain', 'Biomes', 'Symbols']);
      const group = one('[role="group"][aria-label="Symbols"]', strip);
      expect(all<HTMLButtonElement>('button', group).map(text)).toEqual([
        'Place symbol',
        'Select symbol',
        'Erase symbol',
      ]);
      for (const b of all<HTMLButtonElement>('button', group)) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.closest('app-toolbar'), text(b)).toBeTruthy();
      }
    });

    it('renders each symbol tool label exactly once app-wide', () => {
      for (const tool of SYMBOL_TOOLS) {
        expect(all<HTMLButtonElement>('button').filter((b) => text(b) === tool.label).length, tool.label).toBe(1);
      }
    });

    it('marks only the active tool pressed after a click on a symbol tool button', async () => {
      const button = all<HTMLButtonElement>('button', tools()).find((b) => text(b) === 'Erase symbol');
      button?.click();
      await settle(fixture);
      expect(store.activeToolId()).toBe('erase-symbol');
      expect(pressed().filter((b) => b.getAttribute('aria-pressed') === 'true').map(text)).toEqual(['Erase symbol']);
    });
  });

  describe('Properties panel and status bar', () => {
    it('renders the palette only inside the Properties panel and only while Place symbol is active', async () => {
      expect(palettes().length).toBe(0);
      await useTool('place-symbol');
      expect(palettes().length).toBe(1);
      expect(palettes()[0].closest('[aria-label="Properties"]')).toBe(properties());
      expect(palettes()[0].closest('[aria-label="Tools"]')).toBeNull();
      await useTool('select-symbol');
      expect(palettes().length).toBe(0);
      await useTool('erase-symbol');
      expect(palettes().length).toBe(0);
      await useTool('pan');
      expect(palettes().length).toBe(0);
      await useTool('place-symbol');
      expect(palettes().length).toBe(1);
      await useTool('forest');
      expect(palettes().length).toBe(0);
    });

    it('keeps Brush size exactly once for brush tools and removes it for the symbol tools and Pan', async () => {
      expect(all('#brush-size').length).toBe(1);
      for (const id of ['place-symbol', 'select-symbol', 'erase-symbol', 'pan'] as const) {
        await useTool(id);
        expect(all('#brush-size').length, id).toBe(0);
      }
      await useTool('hills');
      expect(all('#brush-size').length).toBe(1);
    });

    it('does not count the palette radios as aria-pressed buttons', async () => {
      await useTool('place-symbol');
      expect(palettes().length).toBe(1);
      expect(all('[role="radio"]')).toEqual([]);
      await openFortifications();
      expect(all('[role="radio"]').map((radio) => radio.getAttribute('aria-label'))).toEqual([
        'Castle', 'Bastion', 'Tower', 'Stone watchtower',
        'Castle (black and white)', 'Bastion (black and white)', 'Tower (black and white)', 'Stone watchtower (black and white)',
        '3D tower (black and white)', '3D bastion (black and white)', '3D tower', '3D bastion',
      ]);
      expect(pressed().length).toBeGreaterThanOrEqual(TOOLS.length + SYMBOL_TOOLS.length);
      for (const radio of all('[role="radio"]')) {
        expect(radio.hasAttribute('aria-pressed')).toBe(false);
      }
    });

    it('shows the symbol status texts in the status bar', async () => {
      const status = (): string => text(one('[data-testid="status"]'));
      await useTool('place-symbol');
      expect(status()).toBe('Place symbol: Mountain · Scale 1');
      await useTool('select-symbol');
      expect(status()).toBe('Select symbol');
      await useTool('erase-symbol');
      expect(status()).toBe('Erase symbol');
    });

    it('updates the status bar when a palette button and the scale box change', async () => {
      await useTool('place-symbol');
      await openFortifications();
      const radio = all<HTMLButtonElement>('[role="radio"]').find((b) => b.getAttribute('aria-label') === 'Tower');
      expect(radio).toBeDefined();
      radio?.click();
      await settle(fixture);
      const box = one<HTMLInputElement>('input[aria-label="Symbol scale value"]');
      box.value = '2.5';
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);
      expect(text(one('[data-testid="status"]'))).toBe('Place symbol: Tower · Scale 2.5');
    });

    it('does not duplicate Tools or Menu bar commands in brush Properties', async () => {
      const name = (el: Element) => el.getAttribute('aria-label') ?? text(el);
      const commands = (scope: ParentNode) =>
        all('button, a[href], [role="button"], [role="menuitem"]', scope);
      const menu = one('[aria-label="Menu bar"]');
      const commandNames = [...commands(tools()), ...commands(menu)].map(name);
      expect(commandNames).toContain('Land');
      expect(commandNames).toContain('Undo');
      for (const tool of TOOLS.filter((tool) => tool.group === 'terrain' || tool.group === 'biome')) {
        await useTool(tool.id);
        const panel = properties();
        expect(panel.querySelector('#brush-size')).not.toBeNull();
        for (const control of commands(panel)) expect(commandNames).not.toContain(name(control));
      }
    });
  });
});
