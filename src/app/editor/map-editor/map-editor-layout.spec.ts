import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { App } from '../../app';
import { fitView } from '../../map/coordinates';
import { EditorStore } from '../editor-store';
import { TOOLS, WILDS_TOOLS } from '../tools';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const MENU_LABELS = ['Undo', 'Redo', 'Move compass', 'Zoom out', 'Zoom in', 'Reset view'];

describe('Reference layout: menu bar, Tools strip and Properties panel', () => {
  let fixture: ComponentFixture<App>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element): string => el.textContent?.trim() ?? '';
  const name = (el: Element): string =>
    el.getAttribute('aria-label') ??
    (el.getAttribute('aria-labelledby')?.split(/\s+/).map((id) =>
      root.querySelector(`[id="${id}"]`)?.textContent?.trim() ?? '').join(' ')) ??
    ('labels' in el && (el as HTMLInputElement).labels?.length
      ? Array.from((el as HTMLInputElement).labels ?? []).map(text).join(' ')
      : text(el));
  const commands = (scope: ParentNode): Element[] =>
    all('button, a[href], [role="button"], [role="menuitem"]', scope);
  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const buttonsByText = (label: string): HTMLButtonElement[] =>
    all<HTMLButtonElement>('button').filter((b) => text(b) === label);
  const one = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T => {
    const found = all<T>(selector, scope);
    expect(found.length, `expected exactly one ${selector}`).toBe(1);
    return found[0];
  };
  const menuBar = (): HTMLElement => one('[aria-label="Menu bar"]');
  const tools = (): HTMLElement => one('[aria-label="Tools"]');
  const properties = (): HTMLElement => one('[aria-label="Properties"]');
  const toolButtons = (): HTMLButtonElement[] => all<HTMLButtonElement>('button[aria-pressed]', tools());
  const group = (label: string): HTMLElement =>
    one(`[role="group"][aria-label="${label}"]`);
  const labelsIn = (scope: ParentNode): string[] =>
    all<HTMLButtonElement>('button[aria-pressed]', scope).map(text);

  function paint(): void {
    store.selectTool('land');
    store.beginStroke({ x: 1000, y: 1000 });
    store.endStroke();
  }

  describe('menu bar', () => {
    it('exposes one navigation landmark named Menu bar and its accessible controls', () => {
      const bars = all('nav:not([role]), [role="navigation"]').filter((el) => name(el) === 'Menu bar');
      expect(bars.length).toBe(1);
      const bar = bars[0];
      for (const label of ['New', 'Open', 'Save', 'Export PNG', 'Export…', 'Generate…', 'Map details…', 'Places…', 'Detail map…', 'Export settlements', ...MENU_LABELS]) {
        expect(commands(bar).filter((el) => name(el) === label).length, label).toBe(1);
      }
      expect(all('select, [role="combobox"]', bar).filter((el) => name(el) === 'Theme').length).toBe(1);
      for (const label of ['Border frame', 'Compass rose']) {
        expect(all('input[type="checkbox"], [role="checkbox"]', bar).filter((el) => name(el) === label).length, label).toBe(1);
      }
      // The texture and coast settings sit in the Properties panel next to their brushes, not in the menu bar.
      for (const label of ['Biome textures', 'Water textures', 'Soft coast']) {
        expect(all('input[type="checkbox"], [role="checkbox"]', bar).filter((el) => name(el) === label).length, label).toBe(0);
      }
      for (const id of ['map-biome-textures', 'map-water-textures', 'map-water-sea', 'map-water-lakes', 'map-soft-coast']) {
        expect(bar.querySelector(`#${id}`), id).toBeNull();
      }
    });

    it('ends with Undo, Redo, Move compass, Zoom out, Zoom in, Reset view in this DOM order', () => {
      const labels = all<HTMLButtonElement>('button', menuBar()).map(text);
      expect(labels.slice(-MENU_LABELS.length)).toEqual(MENU_LABELS);
    });

    it('uses native buttons and exposes the compass toggle state', () => {
      for (const b of all<HTMLButtonElement>('button', menuBar())) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.hasAttribute('aria-pressed')).toBe(b.classList.contains('compass-move'));
      }
    });

    it('shows the zoom percentage once and keeps it in step with the store', async () => {
      const zoom = one('[data-testid="zoom"]', menuBar());
      expect(one('[data-testid="zoom"]')).toBe(zoom);
      expect(text(zoom)).toBe(store.zoomText());
      expect(text(zoom)).toBe('100%');

      store.setViewportSize(800, 600);
      store.zoomIn();
      await settle(fixture);
      expect(text(zoom)).toBe(store.zoomText());
      expect(text(zoom)).toBe('125%');

      store.zoomOut();
      store.zoomOut();
      await settle(fixture);
      expect(text(zoom)).toBe('80%');
    });

    it('does not make the zoom percentage a button or a tool', () => {
      const zoom = one('[data-testid="zoom"]');
      expect(zoom.closest('button')).toBeNull();
      expect(zoom.hasAttribute('aria-pressed')).toBe(false);
    });

    it('disables Undo and Redo in a new editor', () => {
      expect(buttonsByText('Undo')[0].disabled).toBe(true);
      expect(buttonsByText('Redo')[0].disabled).toBe(true);
    });

    it('enables Undo after a stroke that changes cells', async () => {
      paint();
      await settle(fixture);
      expect(buttonsByText('Undo')[0].disabled).toBe(false);
      expect(buttonsByText('Redo')[0].disabled).toBe(true);
    });

    it('does not contain the tool groups or the brush size', () => {
      const bar = menuBar();
      expect(all('[role="group"]', bar)).toEqual([]);
      expect(bar.querySelector('#brush-size')).toBeNull();
    });
  });

  describe('menu bar actions', () => {
    it('Zoom in and Zoom out change the scale like store.zoomIn() and store.zoomOut()', async () => {
      store.setViewportSize(800, 600);
      store.resetView();
      const reference = new EditorStore();
      reference.setViewportSize(800, 600);
      reference.resetView();

      buttonsByText('Zoom in')[0].click();
      reference.zoomIn();
      await settle(fixture);
      expect(store.view().scale).toBe(reference.view().scale);

      buttonsByText('Zoom out')[0].click();
      reference.zoomOut();
      await settle(fixture);
      expect(store.view().scale).toBe(reference.view().scale);
    });

    it('Reset view fits the map to the viewport', async () => {
      store.setViewportSize(800, 600);
      store.panBy(200, 100);
      store.zoomIn();
      buttonsByText('Reset view')[0].click();
      await settle(fixture);
      expect(store.view()).toEqual(fitView(store.project.width, store.project.height, 800, 600));
      expect(text(one('[data-testid="zoom"]'))).toBe(store.zoomText());
    });

    it('Undo and Redo perform store.undo() and store.redo()', async () => {
      paint();
      await settle(fixture);
      expect(store.project.terrain.some((v) => v !== 0)).toBe(true);

      buttonsByText('Undo')[0].click();
      await settle(fixture);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      expect(store.project.terrain.every((v) => v === 0)).toBe(true);

      buttonsByText('Redo')[0].click();
      await settle(fixture);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);
      expect(store.project.terrain.some((v) => v !== 0)).toBe(true);
    });
  });

  describe('Tools strip', () => {
    it('is one aside.tools inside app-toolbar', () => {
      const strip = tools();
      expect(strip.matches('aside.tools')).toBe(true);
      expect(strip.closest('app-toolbar')).toBeTruthy();
    });

    it('contains the View, Terrain and Biomes groups, each once, and nowhere else', () => {
      for (const label of ['View', 'Terrain', 'Biomes']) {
        expect(group(label).closest('[aria-label="Tools"]')).toBe(tools());
      }
    });

    it('keeps View to Pan and Measure only, with no zoom or reset buttons', () => {
      expect(labelsIn(group('View'))).toEqual(['Pan', 'Measure']);
      expect(all('button', group('View')).map(text)).toEqual(['Pan', 'Measure']);
    });

    it('lists Land, Water and Sea under Terrain and the biome tools under Biomes in TOOLS order', () => {
      expect(labelsIn(group('Terrain'))).toEqual(['Land', 'Water', 'Sea']);
      expect(labelsIn(group('Biomes'))).toEqual(
        [...TOOLS, ...WILDS_TOOLS].filter((t) => t.group === 'biome').map((t) => t.label),
      );
    });

    it('holds only tool buttons, starting with TOOLS: no Undo, Redo or zoom buttons and no brush size', () => {
      const buttons = all<HTMLButtonElement>('button', tools());
      const labels = buttons.map(text);
      expect(labels.slice(0, TOOLS.length)).toEqual(TOOLS.map((t) => t.label));
      for (const b of buttons) {
        expect(b.hasAttribute('aria-pressed'), text(b)).toBe(true);
      }
      for (const action of ['Undo', 'Redo', 'Zoom in', 'Zoom out', 'Reset view']) {
        expect(labels).not.toContain(action);
      }
      expect(tools().querySelector('#brush-size')).toBeNull();
    });

    it('starts the aria-pressed buttons with the TOOLS labels in order, all inside the Tools strip', () => {
      expect(toolButtons().map(text).slice(0, TOOLS.length)).toEqual(TOOLS.map((t) => t.label));
      for (const b of toolButtons()) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.closest('[aria-label="Tools"]')).toBe(tools());
      }
    });

    it('presses exactly one tool, initially Land, with the is-active class on the same button', () => {
      const pressed = toolButtons().filter((b) => b.getAttribute('aria-pressed') === 'true');
      expect(pressed.map(text)).toEqual(['Land']);
      expect(toolButtons().filter((b) => b.classList.contains('is-active'))).toEqual(pressed);
    });

    it('selects a tool on click and moves the pressed state', async () => {
      for (const tool of TOOLS) {
        const button = toolButtons().find((b) => text(b) === tool.label) as HTMLButtonElement;
        button.click();
        await settle(fixture);
        expect(store.activeToolId()).toBe(tool.id);
        const pressed = toolButtons().filter((b) => b.getAttribute('aria-pressed') === 'true');
        expect(pressed.map(text)).toEqual([tool.label]);
        expect(toolButtons().filter((b) => b.classList.contains('is-active'))).toEqual(pressed);
      }
    });
  });

  describe('Properties panel', () => {
    function input(): HTMLInputElement {
      return one<HTMLInputElement>('input#brush-size');
    }

    function type(value: string): void {
      const el = input();
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    it('is one aside.properties inside app-toolbar', () => {
      const panel = properties();
      expect(panel.matches('aside.properties')).toBe(true);
      expect(panel.closest('app-toolbar')).toBeTruthy();
    });

    it('contains the Brush size label and the bounded number input showing 32', () => {
      const panel = properties();
      expect(text(one('label[for="brush-size"]', panel))).toBe('Brush size');
      const el = one<HTMLInputElement>('input#brush-size', panel);
      expect(el.type).toBe('number');
      expect(el.getAttribute('step')).toBe('1');
      expect(el.getAttribute('min')).toBe('4');
      expect(el.getAttribute('max')).toBe('256');
      expect(el.value).toBe('32');
    });

    it('does not duplicate Tools or Menu bar commands in Properties', () => {
      const panel = properties();
      expect(panel.querySelector('#brush-size')).not.toBeNull();
      const commandNames = [...commands(tools()), ...commands(menuBar())].map(name);
      expect(commandNames).toContain('Land');
      expect(commandNames).toContain('Undo');
      for (const control of commands(panel)) expect(commandNames).not.toContain(name(control));
    });

    it('applies a valid value and shows it in the status bar', async () => {
      type('100');
      await settle(fixture);
      expect(store.brushRadius()).toBe(100);
      expect(input().value).toBe('100');
      expect(text(one('[data-testid="status"]'))).toBe('Terrain brush: Land · Size 100');
    });

    it('clamps above the maximum and below the minimum, writing the value back', async () => {
      type('1000');
      await settle(fixture);
      expect(store.brushRadius()).toBe(256);
      expect(input().value).toBe('256');
      type('1');
      await settle(fixture);
      expect(store.brushRadius()).toBe(4);
      expect(input().value).toBe('4');
    });

    it('restores the previous value for empty or invalid input', async () => {
      type('50');
      await settle(fixture);
      type('');
      await settle(fixture);
      expect(store.brushRadius()).toBe(50);
      expect(input().value).toBe('50');
      type('abc');
      await settle(fixture);
      expect(store.brushRadius()).toBe(50);
      expect(input().value).toBe('50');
    });
  });

  describe('single instances and out-of-scope controls', () => {
    it('renders each control, tool and landmark exactly once', () => {
      for (const label of [...MENU_LABELS, ...TOOLS.map((t) => t.label)]) {
        expect(buttonsByText(label).length, `button ${label}`).toBe(1);
      }
      expect(all('#brush-size').length).toBe(1);
      expect(all('h1').length).toBe(1);
      expect(all('[data-testid="zoom"]').length).toBe(1);
      expect(all('[data-testid="status"]').length).toBe(1);
      expect(all('[data-testid="coordinates"]').length).toBe(1);
      expect(all('app-toolbar').length).toBe(1);
      expect(all('app-map-canvas').length).toBe(1);
    });

    it('keeps Theme unique in Menu bar and Import icons in the Place symbol flow', async () => {
      const theme = all('button, input, select, a, [role="button"], [role="combobox"], [role="menuitem"]')
        .filter((el) => name(el) === 'Theme');
      expect(theme.length).toBe(1);
      expect(menuBar().contains(theme[0])).toBe(true);
      const isImport = (el: Element) => /^Import icons(?:…|\.\.\.)?$/.test(name(el));
      const imports = () => commands(root).filter(isImport);
      for (const tool of ['land', 'forest', 'pan', 'select-symbol', 'erase-symbol', 'place-symbol'] as const) {
        store.selectTool(tool);
        await settle(fixture);
        expect(commands(menuBar()).filter(isImport)).toEqual([]);
        if (tool === 'place-symbol') {
          expect(imports().length).toBe(1);
          expect(properties().contains(imports()[0])).toBe(true);
        } else {
          expect(properties()).toBeTruthy();
          expect(imports()).toEqual([]);
        }
      }
    });

    it('has no checkbox outside the menu bar and no layer or visibility name outside the Layers list', () => {
      // Only the named map-setting checkboxes of the menu bar are allowed.
      for (const box of all<HTMLInputElement>('input[type="checkbox"]')) {
        if (box.closest('[aria-label="Properties"]') &&
            (box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent?.trim()) === 'Randomise texture') continue;
        // The Soft coast checkbox sits in the Coast fieldset of the Properties panel.
        if (box.matches('[aria-label="Properties"] fieldset.coast #map-soft-coast')) continue;
        expect(['map-frame', 'map-compass', 'map-legend', 'map-scale-bar'], `unexpected checkbox #${box.id}`).toContain(box.id);
        expect(box.closest('nav.menu-bar'), `#${box.id} must sit in the menu bar`).not.toBeNull();
      }
      // P1 LAYERS L1: the one Layers list may carry layer and visibility names, on itself and inside it.
      const layers = one('[aria-label="Layers"]');
      const outside = (el: Element): boolean => el !== layers && !layers.contains(el);
      for (const el of all('[aria-label]').filter(outside)) {
        expect(el.getAttribute('aria-label') ?? '').not.toMatch(/layer|visib/i);
      }
      for (const el of all('[data-testid]').filter(outside)) {
        expect(el.getAttribute('data-testid')).not.toMatch(/layer|visib/i);
      }
    });

    it('does not duplicate the Tools or Properties landmarks', () => {
      expect(all('[aria-label="Menu bar"]').length).toBe(1);
      expect(all('[aria-label="Tools"]').length).toBe(1);
      expect(all('[aria-label="Properties"]').length).toBe(1);
    });
  });

  describe('shell and status bar', () => {
    it('keeps the h1, the editor and its three child components', () => {
      expect(text(one('h1'))).toContain('Fantasy Map Generator');
      one('app-map-editor');
      one('app-toolbar');
      one('app-map-canvas');
    });

    it('shows the initial status and coordinates and keeps following the store', async () => {
      expect(text(one('[data-testid="status"]'))).toBe('Terrain brush: Land · Size 32');
      expect(text(one('[data-testid="coordinates"]'))).toBe('—');
      store.selectTool('forest');
      store.setBrushRadius(80);
      store.setPointer({ x: 100.7, y: 5.2 });
      await settle(fixture);
      expect(text(one('[data-testid="status"]'))).toBe('Biome brush: Forest · Size 80');
      expect(text(one('[data-testid="coordinates"]'))).toBe('x: 100, y: 5');
    });

    it('places the status bar and the canvas outside the menu bar, Tools strip and Properties panel', () => {
      const status = one('[data-testid="status"]');
      const canvas = one('app-map-canvas');
      for (const region of [menuBar(), tools(), properties()]) {
        expect(region.contains(status)).toBe(false);
        expect(region.contains(canvas)).toBe(false);
      }
    });

    it('renders the canvas fallback under jsdom without throwing', () => {
      expect(root.textContent).toContain('Canvas rendering is not available in this browser.');
    });
  });
});
