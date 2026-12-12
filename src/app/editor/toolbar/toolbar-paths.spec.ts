import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Point } from '../../map/coordinates';
import type { PlacedPath } from '../../map/paths';
import { EditorStore, type PathEditing } from '../editor-store';
import { PATH_TOOLS, RESOURCE_TOOLS, SYMBOL_TOOLS, TOOLS, WILDS_TOOLS, type ToolId } from '../tools';
import { Toolbar } from './toolbar';

/**
 * Toolbar-only fixture. TestBed mounts Toolbar on a plain div host, so nothing here asserts an
 * app-toolbar ancestor. The store is real; new members are read through PathEditing casts.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

describe('Toolbar Paths group and path controls (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let p: PathEditing;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    p = store as unknown as PathEditing;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const toolsStrip = (): HTMLElement => {
    const found = all('aside.tools[aria-label="Tools"]');
    expect(found.length, 'one Tools strip').toBe(1);
    return found[0];
  };
  const properties = (): HTMLElement => {
    const found = all('aside.properties[aria-label="Properties"]');
    expect(found.length, 'one Properties panel').toBe(1);
    return found[0];
  };
  const pathsGroup = (): HTMLElement => {
    const found = all('[role="group"][aria-label="Paths"]', toolsStrip());
    expect(found.length, 'one Paths group in the Tools strip').toBe(1);
    return found[0];
  };
  const kindSelect = (): HTMLSelectElement | null => properties().querySelector<HTMLSelectElement>('select#path-kind');
  const widthInput = (): HTMLInputElement | null => properties().querySelector<HTMLInputElement>('input#path-width');

  async function useTool(id: string): Promise<void> {
    store.selectTool(tid(id));
    await settle(fixture);
  }

  async function changeKind(value: string): Promise<void> {
    const select = kindSelect();
    if (!select) throw new Error('no #path-kind');
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  async function changeWidth(value: string): Promise<void> {
    const input = widthInput();
    if (!input) throw new Error('no #path-width');
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  describe('Paths group in the Tools strip', () => {
    it('has one Paths group holding Draw path, Select path and Erase path in order', () => {
      const buttons = all<HTMLButtonElement>('button', pathsGroup());
      expect(buttons.map(text)).toEqual(['Draw path', 'Select path', 'Erase path']);
      expect(buttons.map(text)).toEqual(PATH_TOOLS.map((t) => t.label));
      for (const b of buttons) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.hasAttribute('aria-pressed')).toBe(true);
      }
    });

    it('puts the Paths group after View, Terrain, Biomes, Symbols and Resources inside the Tools strip', () => {
      const labels = all('[role="group"]', toolsStrip()).map((g) => g.getAttribute('aria-label'));
      expect(labels.slice(0, 6)).toEqual(['View', 'Terrain', 'Biomes', 'Symbols', 'Resources', 'Paths']);
    });

    it('starts the aria-pressed buttons with the TOOLS, SYMBOL_TOOLS and PATH_TOOLS labels, all in the Tools strip', () => {
      const pressed = all<HTMLButtonElement>('button[aria-pressed]', toolsStrip());
      const leading = [...TOOLS, ...WILDS_TOOLS, ...SYMBOL_TOOLS, ...RESOURCE_TOOLS, ...PATH_TOOLS].map((t) => t.label);
      expect(pressed.map(text).slice(0, leading.length)).toEqual(leading);
      const strip = toolsStrip();
      for (const b of pressed) expect(strip.contains(b), text(b)).toBe(true);
    });

    it('marks only the active path tool with aria-pressed true and is-active', async () => {
      for (const tool of PATH_TOOLS) {
        await useTool(tool.id);
        for (const b of all<HTMLButtonElement>('button[aria-pressed]', toolsStrip())) {
          const active = text(b) === tool.label;
          expect(b.getAttribute('aria-pressed'), `${tool.label} / ${text(b)}`).toBe(String(active));
          expect(b.classList.contains('is-active'), `${tool.label} / ${text(b)}`).toBe(active);
        }
      }
    });

    it('shows every path tool as not pressed while a terrain tool is active', () => {
      expect(store.activeToolId()).toBe('land');
      const buttons = all<HTMLButtonElement>('button', pathsGroup());
      expect(buttons.length).toBe(3);
      for (const b of buttons) {
        expect(b.getAttribute('aria-pressed')).toBe('false');
        expect(b.classList.contains('is-active')).toBe(false);
      }
    });

    it('selects the tool through store.selectTool when its button is clicked', async () => {
      const select = vi.spyOn(store, 'selectTool');
      for (const tool of PATH_TOOLS) {
        const button = all<HTMLButtonElement>('button', pathsGroup()).find((b) => text(b) === tool.label);
        expect(button, tool.label).toBeDefined();
        button?.click();
        await settle(fixture);
        expect(select).toHaveBeenLastCalledWith(tool.id);
        expect(store.activeToolId()).toBe(tool.id);
        expect(button?.getAttribute('aria-pressed')).toBe('true');
      }
    });
  });

  describe('Path kind and Path width controls', () => {
    it('renders a labelled Path kind select with River, Road, Sea route and Cliff for every path tool', async () => {
      for (const tool of PATH_TOOLS) {
        await useTool(tool.id);
        const select = kindSelect();
        expect(select, tool.id).not.toBeNull();
        const labels = all<HTMLLabelElement>('label[for="path-kind"]', properties());
        expect(labels.length, tool.id).toBe(1);
        expect(text(labels[0]), tool.id).toBe('Path kind');
        const options = all<HTMLOptionElement>('option', select as HTMLSelectElement);
        expect(options.map(text), tool.id).toEqual(['River', 'Road', 'Sea route', 'Cliff']);
        expect(options.map((o) => o.value), tool.id).toEqual(['river', 'road', 'sea-route', 'cliff']);
        expect((select as HTMLSelectElement).value, tool.id).toBe('river');
        expect(options.filter((o) => o.selected).map((o) => o.value), tool.id).toEqual(['river']);
      }
    });

    it('renders a labelled Path width number input with min 1, max 32 and step 1 for every path tool', async () => {
      for (const tool of PATH_TOOLS) {
        await useTool(tool.id);
        const input = widthInput();
        expect(input, tool.id).not.toBeNull();
        const labels = all<HTMLLabelElement>('label[for="path-width"]', properties());
        expect(labels.length, tool.id).toBe(1);
        expect(text(labels[0]), tool.id).toBe('Path width');
        expect(input?.getAttribute('type'), tool.id).toBe('number');
        expect(input?.getAttribute('min'), tool.id).toBe('1');
        expect(input?.getAttribute('max'), tool.id).toBe('32');
        expect(input?.getAttribute('step'), tool.id).toBe('1');
        expect(input?.value, tool.id).toBe('4');
      }
    });

    it('reflects the store kind and width', async () => {
      await useTool('draw-path');
      p.selectPathKind('sea-route');
      p.setPathWidth(9);
      await settle(fixture);
      expect(kindSelect()?.value).toBe('sea-route');
      expect(all<HTMLOptionElement>('option', kindSelect() as HTMLSelectElement).filter((o) => o.selected).map((o) => o.value)).toEqual(['sea-route']);
      expect(widthInput()?.value).toBe('9');
      p.selectPathKind('road');
      await settle(fixture);
      expect(kindSelect()?.value).toBe('road');
    });

    it('calls selectPathKind with the chosen value when the select changes', async () => {
      await useTool('draw-path');
      const spy = vi.spyOn(p, 'selectPathKind');
      await changeKind('sea-route');
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith('sea-route');
      expect(p.activePathKind()).toBe('sea-route');
      expect(kindSelect()?.value).toBe('sea-route');
    });

    it('calls setPathWidth when the input changes and writes the normalised width back', async () => {
      await useTool('draw-path');
      const spy = vi.spyOn(p, 'setPathWidth');
      await changeWidth('12');
      expect(spy).toHaveBeenCalledTimes(1);
      expect(p.pathWidth()).toBe(12);
      expect(widthInput()?.value).toBe('12');
      await changeWidth('99');
      expect(p.pathWidth()).toBe(32);
      expect(widthInput()?.value).toBe('32');
      await changeWidth('3.6');
      expect(p.pathWidth()).toBe(4);
      expect(widthInput()?.value).toBe('4');
      await changeWidth('0');
      expect(p.pathWidth()).toBe(1);
      expect(widthInput()?.value).toBe('1');
    });

    it('reverts an invalid width entry to the previous width', async () => {
      await useTool('draw-path');
      await changeWidth('7');
      expect(widthInput()?.value).toBe('7');
      await changeWidth('');
      expect(p.pathWidth()).toBe(7);
      expect(widthInput()?.value).toBe('7');
    });

    it('applies both controls to the next path drawn with Draw path', async () => {
      await useTool('draw-path');
      await changeKind('road');
      await changeWidth('8');
      p.addPathPoint(pt(100, 100));
      p.addPathPoint(pt(300, 100));
      p.finishPath();
      expect(store.project.paths).toEqual([{ kind: 'road', width: 8, points: [pt(100, 100), pt(300, 100)] }]);
    });

    it('shows the selected path style under Select path and restyles it through the controls', async () => {
      const road: PlacedPath = { kind: 'road', width: 6, points: [pt(100, 100), pt(300, 100)] };
      store.project.paths.push(road);
      await useTool('select-path');
      p.selectPathAt(pt(200, 100));
      p.endPathDrag();
      await settle(fixture);
      expect(kindSelect()?.value).toBe('road');
      expect(widthInput()?.value).toBe('6');
      await changeKind('river');
      expect(store.project.paths[0].kind).toBe('river');
      expect(store.canUndo()).toBe(true);
      await changeWidth('10');
      expect(store.project.paths[0].width).toBe(10);
      store.undo();
      store.undo();
      expect(store.project.paths[0]).toEqual({ kind: 'road', width: 6, points: [pt(100, 100), pt(300, 100)] });
      expect(store.canUndo()).toBe(false);
    });

    it('hides both controls for non-path tools and shows them again for path tools', async () => {
      await useTool('draw-path');
      expect(kindSelect()).not.toBeNull();
      expect(widthInput()).not.toBeNull();
      for (const tool of [...TOOLS, ...SYMBOL_TOOLS]) {
        await useTool(tool.id);
        expect(kindSelect(), tool.id).toBeNull();
        expect(widthInput(), tool.id).toBeNull();
        expect(all('label[for="path-kind"], label[for="path-width"]', properties()).length, tool.id).toBe(0);
      }
      await useTool('erase-path');
      expect(kindSelect()).not.toBeNull();
      expect(widthInput()).not.toBeNull();
    });

    it('hides Brush size, Symbol scale and the symbol palette for path tools', async () => {
      await useTool('land');
      expect(properties().querySelector('#brush-size')).not.toBeNull();
      for (const tool of PATH_TOOLS) {
        await useTool(tool.id);
        const panel = properties();
        expect(kindSelect(), tool.id).not.toBeNull();
        expect(panel.querySelector('#brush-size'), tool.id).toBeNull();
        expect(panel.querySelector('#symbol-scale'), tool.id).toBeNull();
        expect(panel.querySelector('input[aria-label="Symbol scale value"]'), tool.id).toBeNull();
        expect(panel.querySelector('[role="radiogroup"]'), tool.id).toBeNull();
        expect(panel.querySelector('[role="radio"]'), tool.id).toBeNull();
      }
    });

    it('adds no button, checkbox, pressed radio or layer and visibility label to the panel', async () => {
      for (const tool of PATH_TOOLS) {
        await useTool(tool.id);
        const panel = properties();
        expect(kindSelect(), tool.id).not.toBeNull();
        expect(all('button', panel).length, tool.id).toBe(0);
        expect(all('input[type="checkbox"]', panel).length, tool.id).toBe(0);
        expect(all('[role="radio"][aria-pressed]', panel).length, tool.id).toBe(0);
        for (const el of all('*', panel)) {
          for (const attr of ['aria-label', 'data-testid', 'title']) {
            expect(el.getAttribute(attr) ?? '', `${tool.id} ${el.tagName} ${attr}`).not.toMatch(/layer|visib/i);
          }
        }
        expect(text(panel)).not.toMatch(/layer|visib/i);
      }
    });
  });
});
