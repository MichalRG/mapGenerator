import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SYMBOL_CATALOG } from '../../map/symbols';
import { symbolThumbnail } from '../../map/symbol-render';
import { EditorStore } from '../editor-store';
import { SYMBOL_TOOLS, TOOLS } from '../tools';
import { Toolbar } from './toolbar';

/**
 * Toolbar-only fixture. TestBed mounts Toolbar on a plain div host, so nothing here asserts an
 * app-toolbar ancestor. The range input is only given valid in-range values, because jsdom
 * sanitizes invalid range strings to the midpoint; rejected values go through the number box.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar symbol tools, palette and scale (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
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
  const symbolsGroup = (): HTMLElement => {
    const found = all('[role="group"][aria-label="Symbols"]', toolsStrip());
    expect(found.length, 'one Symbols group in the Tools strip').toBe(1);
    return found[0];
  };
  const scaleRange = (): HTMLInputElement | null => properties().querySelector<HTMLInputElement>('#symbol-scale');
  const scaleBox = (): HTMLInputElement | null =>
    properties().querySelector<HTMLInputElement>('input[aria-label="Symbol scale value"]');
  const palette = (): HTMLElement | null =>
    properties().querySelector<HTMLElement>('[role="radiogroup"][aria-label="Symbol palette"]');
  const radios = (): HTMLButtonElement[] => all<HTMLButtonElement>('[role="radio"]', palette() ?? properties());

  async function useTool(id: Parameters<EditorStore['selectTool']>[0]): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
  }

  async function changeBox(value: string): Promise<void> {
    const box = scaleBox();
    if (!box) throw new Error('no Symbol scale value box');
    box.value = value;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  async function inputRange(value: string): Promise<void> {
    const range = scaleRange();
    if (!range) throw new Error('no #symbol-scale');
    range.value = value;
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await settle(fixture);
  }

  describe('Symbols group in the Tools strip', () => {
    it('has one Symbols group holding the three symbol tool buttons in order', () => {
      const buttons = all<HTMLButtonElement>('button', symbolsGroup());
      expect(buttons.map(text)).toEqual(SYMBOL_TOOLS.map((t) => t.label));
      expect(buttons.map(text)).toEqual(['Place symbol', 'Select symbol', 'Erase symbol']);
      for (const b of buttons) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.hasAttribute('aria-pressed')).toBe(true);
      }
    });

    it('puts the Symbols group after View, Terrain and Biomes inside the Tools strip', () => {
      const labels = all('[role="group"]', toolsStrip()).map((g) => g.getAttribute('aria-label'));
      expect(labels.slice(0, 4)).toEqual(['View', 'Terrain', 'Biomes', 'Symbols']);
    });

    it('marks only the active symbol tool with aria-pressed true and is-active', async () => {
      for (const tool of SYMBOL_TOOLS) {
        await useTool(tool.id);
        for (const b of all<HTMLButtonElement>('button', symbolsGroup())) {
          const active = text(b) === tool.label;
          expect(b.getAttribute('aria-pressed'), `${tool.label} / ${text(b)}`).toBe(String(active));
          expect(b.classList.contains('is-active'), `${tool.label} / ${text(b)}`).toBe(active);
        }
      }
    });

    it('shows every symbol tool as not pressed while a terrain tool is active', () => {
      for (const b of all<HTMLButtonElement>('button', symbolsGroup())) {
        expect(b.getAttribute('aria-pressed')).toBe('false');
        expect(b.classList.contains('is-active')).toBe(false);
      }
    });

    it('selects the tool when its button is clicked', async () => {
      for (const tool of SYMBOL_TOOLS) {
        const button = all<HTMLButtonElement>('button', symbolsGroup()).find((b) => text(b) === tool.label);
        button?.click();
        await settle(fixture);
        expect(store.activeToolId()).toBe(tool.id);
        expect(button?.getAttribute('aria-pressed')).toBe('true');
      }
    });

    it('starts the aria-pressed buttons with the TOOLS then SYMBOL_TOOLS labels, all in the Tools strip', () => {
      const pressed = all<HTMLButtonElement>('button[aria-pressed]');
      const leading = [...TOOLS, ...SYMBOL_TOOLS].map((t) => t.label);
      expect(pressed.map(text).slice(0, leading.length)).toEqual(leading);
      const strip = toolsStrip();
      for (const b of pressed) expect(strip.contains(b), text(b)).toBe(true);
    });
  });

  describe('Properties panel content per tool', () => {
    it('shows only Brush size while the default Land tool is active', () => {
      const panel = properties();
      expect(all('#brush-size', panel).length).toBe(1);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
      expect(all('button', panel)).toEqual([]);
    });

    it('shows only Brush size for every terrain and biome tool', async () => {
      for (const tool of TOOLS.filter((t) => t.group !== 'view')) {
        await useTool(tool.id);
        const panel = properties();
        expect(all('#brush-size', panel).length, tool.id).toBe(1);
        expect(scaleRange(), tool.id).toBeNull();
        expect(scaleBox(), tool.id).toBeNull();
        expect(palette(), tool.id).toBeNull();
        expect(all('button', panel), tool.id).toEqual([]);
      }
    });

    it('shows neither Brush size nor symbol controls with the Pan tool', async () => {
      await useTool('pan');
      expect(all('#brush-size', properties()).length).toBe(0);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
    });

    it('shows neither Brush size nor symbol controls with Select symbol', async () => {
      await useTool('select-symbol');
      expect(all('#brush-size', properties()).length).toBe(0);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
    });

    it('shows neither Brush size nor symbol controls with Erase symbol', async () => {
      await useTool('erase-symbol');
      expect(all('#brush-size', properties()).length).toBe(0);
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
    });

    it('shows the Symbol scale controls and the palette, and no Brush size, with Place symbol', async () => {
      await useTool('place-symbol');
      const panel = properties();
      expect(all('#brush-size', panel).length).toBe(0);
      expect(scaleRange()).not.toBeNull();
      expect(scaleBox()).not.toBeNull();
      expect(palette()).not.toBeNull();
    });

    it('removes the Place symbol controls again when another tool is selected', async () => {
      await useTool('place-symbol');
      await useTool('land');
      expect(scaleRange()).toBeNull();
      expect(scaleBox()).toBeNull();
      expect(palette()).toBeNull();
      expect(all('#brush-size', properties()).length).toBe(1);
    });

    it('labels the range input Symbol scale and gives both inputs the same bounds', async () => {
      await useTool('place-symbol');
      const range = scaleRange()!;
      const box = scaleBox()!;
      const label = all<HTMLLabelElement>('label', properties()).filter((l) => l.getAttribute('for') === 'symbol-scale');
      expect(label.length).toBe(1);
      expect(text(label[0])).toBe('Symbol scale');
      expect(range.getAttribute('type')).toBe('range');
      expect(box.getAttribute('type')).toBe('number');
      for (const input of [range, box]) {
        expect(input.getAttribute('min')).toBe('0.25');
        expect(input.getAttribute('max')).toBe('4');
        expect(input.getAttribute('step')).toBe('0.05');
      }
    });

    it('shows the current scale in both inputs', async () => {
      await useTool('place-symbol');
      expect(scaleRange()!.value).toBe('1');
      expect(scaleBox()!.value).toBe('1');
      store.setSymbolScale(2.5);
      await settle(fixture);
      expect(scaleRange()!.value).toBe('2.5');
      expect(scaleBox()!.value).toBe('2.5');
    });
  });

  describe('Symbol palette', () => {
    beforeEach(async () => {
      await useTool('place-symbol');
    });

    it('is a radiogroup with one type=button role=radio button per catalog entry, in catalog order', () => {
      const group = palette();
      expect(group).not.toBeNull();
      const items = radios();
      expect(items.length).toBe(SYMBOL_CATALOG.length);
      expect(items.length).toBe(16);
      items.forEach((b, i) => {
        expect(b.tagName).toBe('BUTTON');
        expect(b.getAttribute('type')).toBe('button');
        expect(b.getAttribute('role')).toBe('radio');
        expect(b.getAttribute('aria-label')).toBe(SYMBOL_CATALOG[i].label);
      });
      expect(all('button', group!).length).toBe(items.length);
    });

    it('checks only the active kind and carries no aria-pressed', () => {
      const items = radios();
      items.forEach((b, i) => {
        expect(b.getAttribute('aria-checked'), SYMBOL_CATALOG[i].kind).toBe(String(i === 0));
        expect(b.hasAttribute('aria-pressed')).toBe(false);
      });
    });

    it('checks the button of a kind chosen through the store', async () => {
      store.selectSymbolKind('port');
      await settle(fixture);
      radios().forEach((b, i) => {
        expect(b.getAttribute('aria-checked'), SYMBOL_CATALOG[i].kind).toBe(String(SYMBOL_CATALOG[i].kind === 'port'));
      });
    });

    it('holds an aria-hidden inline svg with viewBox 0 0 64 64 in every button', () => {
      for (const b of radios()) {
        const svgs = all<SVGSVGElement>('svg', b);
        expect(svgs.length, b.getAttribute('aria-label') ?? '').toBe(1);
        expect(svgs[0].getAttribute('viewBox')).toBe('0 0 64 64');
        expect(svgs[0].getAttribute('aria-hidden')).toBe('true');
      }
    });

    it('renders the thumbnail paths of symbolThumbnail for every entry', () => {
      radios().forEach((b, i) => {
        const expected = symbolThumbnail(SYMBOL_CATALOG[i]);
        const paths = all<SVGPathElement>('svg path', b);
        expect(paths.length, SYMBOL_CATALOG[i].kind).toBe(expected.length);
        paths.forEach((p, j) => {
          expect(p.getAttribute('d'), `${SYMBOL_CATALOG[i].kind} #${j} d`).toBe(expected[j].d);
          expect(p.getAttribute('fill'), `${SYMBOL_CATALOG[i].kind} #${j} fill`).toBe(expected[j].fill);
          expect(p.getAttribute('stroke'), `${SYMBOL_CATALOG[i].kind} #${j} stroke`).toBe(expected[j].stroke);
          expect(p.getAttribute('stroke-width'), `${SYMBOL_CATALOG[i].kind} #${j} stroke-width`).toBe(
            String(expected[j].width),
          );
        });
      });
    });

    it('selects the kind when a palette button is clicked and shows its label in the status text', async () => {
      const target = SYMBOL_CATALOG.findIndex((e) => e.kind === 'castle');
      radios()[target].click();
      await settle(fixture);
      expect(store.activeSymbolKind()).toBe('castle');
      expect(store.statusText()).toBe('Place symbol: Castle · Scale 1');
      radios().forEach((b, i) => {
        expect(b.getAttribute('aria-checked')).toBe(String(i === target));
      });
    });

    it('selects every catalog kind in turn by clicking', async () => {
      for (let i = 0; i < SYMBOL_CATALOG.length; i++) {
        radios()[i].click();
        await settle(fixture);
        expect(store.activeSymbolKind()).toBe(SYMBOL_CATALOG[i].kind);
        expect(radios()[i].getAttribute('aria-checked')).toBe('true');
        expect(store.statusText()).toBe(`Place symbol: ${SYMBOL_CATALOG[i].label} · Scale 1`);
      }
    });

    it('changes nothing in the history or the symbols when a button is clicked', async () => {
      radios()[3].click();
      await settle(fixture);
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toEqual([]);
    });
  });

  describe('Symbol scale inputs', () => {
    beforeEach(async () => {
      await useTool('place-symbol');
    });

    it('applies an input event on the range with a valid value and updates both inputs', async () => {
      await inputRange('3');
      expect(store.symbolScale()).toBe(3);
      expect(scaleRange()!.value).toBe('3');
      expect(scaleBox()!.value).toBe('3');
      await inputRange('0.5');
      expect(store.symbolScale()).toBe(0.5);
      expect(scaleBox()!.value).toBe('0.5');
    });

    it('applies a change event on the number box and updates both inputs', async () => {
      await changeBox('2.5');
      expect(store.symbolScale()).toBe(2.5);
      expect(scaleBox()!.value).toBe('2.5');
      expect(scaleRange()!.value).toBe('2.5');
    });

    it('shows the snapped value for an off-step value in the number box', async () => {
      await changeBox('1.37');
      expect(store.symbolScale()).toBe(1.35);
      expect(scaleBox()!.value).toBe('1.35');
      expect(scaleRange()!.value).toBe('1.35');
    });

    it('shows the clamped value for out-of-range values in the number box', async () => {
      await changeBox('9');
      expect(store.symbolScale()).toBe(4);
      expect(scaleBox()!.value).toBe('4');
      expect(scaleRange()!.value).toBe('4');
      await changeBox('0.1');
      expect(store.symbolScale()).toBe(0.25);
      expect(scaleBox()!.value).toBe('0.25');
      expect(scaleRange()!.value).toBe('0.25');
    });

    it('keeps the previous scale and rewrites the number box for an empty value', async () => {
      await changeBox('2');
      await changeBox('');
      expect(store.symbolScale()).toBe(2);
      expect(scaleBox()!.value).toBe('2');
      expect(scaleRange()!.value).toBe('2');
    });

    it('keeps the previous scale and rewrites the number box for text that jsdom sanitizes away', async () => {
      await changeBox('2');
      await changeBox('abc');
      expect(store.symbolScale()).toBe(2);
      expect(scaleBox()!.value).toBe('2');
      expect(scaleRange()!.value).toBe('2');
    });

    it('shows the new scale in the status text', async () => {
      await changeBox('1.5');
      expect(store.statusText()).toBe('Place symbol: Mountain · Scale 1.5');
    });

    it('creates no history entry and places nothing when the scale changes', async () => {
      await changeBox('2');
      await inputRange('3');
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toEqual([]);
    });

    it('keeps the chosen scale and kind when Place symbol is selected again later', async () => {
      await changeBox('2.5');
      radios()[2].click();
      await settle(fixture);
      await useTool('pan');
      await useTool('place-symbol');
      expect(scaleBox()!.value).toBe('2.5');
      expect(scaleRange()!.value).toBe('2.5');
      expect(radios()[2].getAttribute('aria-checked')).toBe('true');
    });
  });
});
