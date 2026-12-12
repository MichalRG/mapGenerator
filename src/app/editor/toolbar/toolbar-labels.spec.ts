import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  LABEL_COLORS,
  LABEL_COLOR_CATALOG,
  LABEL_FONT_CATALOG,
  MAX_LABEL_LETTER_SPACING,
  MAX_LABEL_SIZE,
  MAX_LABEL_TEXT_LENGTH,
  MIN_LABEL_LETTER_SPACING,
  MIN_LABEL_SIZE,
} from '../../map/labels';
import { EditorStore } from '../editor-store';
import { LABEL_TOOLS, PATH_TOOLS, REGION_TOOLS, RESOURCE_TOOLS, SYMBOL_TOOLS, TOOLS, WILDS_TOOLS, type ToolId } from '../tools';
import { Toolbar } from './toolbar';

/**
 * S4b2b: the Labels group in the Tools strip and the label controls in the Properties panel.
 * Toolbar-only fixture: TestBed mounts Toolbar on a plain div host, so nothing here asserts an
 * app-toolbar ancestor. The store is real.
 */
async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tid = (id: string): ToolId => id as unknown as ToolId;

const CONTROL_IDS = [
  '#label-text',
  '#label-size',
  '#label-font',
  '#label-bold',
  '#label-italic',
  '#label-color',
  '#label-background',
  '#label-letter-spacing',
];

describe('Toolbar Labels group and label controls (Toolbar mounted alone)', () => {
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
  const labelsGroup = (): HTMLElement => {
    const found = all('[role="group"][aria-label="Labels"]', toolsStrip());
    expect(found.length, 'one Labels group in the Tools strip').toBe(1);
    return found[0];
  };

  async function useTool(id: string): Promise<void> {
    store.selectTool(tid(id));
    await settle(fixture);
  }

  /** Exactly one control matching the selector in the panel, typed as T. */
  function one<T extends Element>(selector: string): T {
    const found = all<T>(selector, properties());
    expect(found.length, `exactly one ${selector} in the Properties panel`).toBe(1);
    return found[0];
  }

  function labelFor(id: string): string {
    const found = all(`label[for="${id}"]`, properties());
    expect(found.length, `exactly one <label for="${id}">`).toBe(1);
    return text(found[0]);
  }

  function expectControls(): void {
    const t = one<HTMLInputElement>('input#label-text');
    expect(t.getAttribute('type')).toBe('text');
    expect(t.getAttribute('maxlength')).toBe(String(MAX_LABEL_TEXT_LENGTH));
    expect(MAX_LABEL_TEXT_LENGTH).toBe(100);
    expect(labelFor('label-text')).toBe('Label text');

    const s = one<HTMLInputElement>('input#label-size');
    expect(s.getAttribute('type')).toBe('number');
    expect(s.getAttribute('min')).toBe(String(MIN_LABEL_SIZE));
    expect(s.getAttribute('max')).toBe(String(MAX_LABEL_SIZE));
    expect(s.getAttribute('step')).toBe('1');
    expect(labelFor('label-size')).toBe('Size');

    const f = one<HTMLSelectElement>('select#label-font');
    expect(Array.from(f.options).map((o) => o.value)).toEqual(LABEL_FONT_CATALOG.map((e) => e.id));
    expect(Array.from(f.options).map((o) => text(o))).toEqual([
      'Serif', 'Sans-serif', 'Uncial Antiqua', 'MedievalSharp', 'IM FELL DW Pica', 'Cinzel Decorative', 'Pirata One', 'Almendra',
    ]);
    expect(labelFor('label-font')).toMatch(/^font$/i);

    for (const [id, caption] of [
      ['label-bold', 'Bold'],
      ['label-italic', 'Italic'],
    ] as const) {
      const box = one<HTMLInputElement>(`input#${id}`);
      expect(box.getAttribute('type')).toBe('checkbox');
      expect(labelFor(id)).toBe(caption);
    }
    const background = one<HTMLSelectElement>('select#label-background');
    expect(labelFor('label-background')).toBe('Background');
    expect(background.tabIndex).toBeGreaterThanOrEqual(0);
    expect(Array.from(background.options).map((option) => text(option))).toEqual([
      'None', 'Halo', 'Ribbon', 'Scroll', 'Plaque',
    ]);

    // C2: the Colour control is a fieldset of native radio swatches with a legend.
    const c = one<HTMLFieldSetElement>('fieldset#label-color');
    expect(text(c.querySelector('legend'))).toMatch(/^colou?r$/i);
    const swatches = all<HTMLInputElement>('input[type="radio"]', c);
    expect(swatches.map((r) => r.value)).toEqual([...LABEL_COLORS]);
    expect(swatches.map((r) => r.getAttribute('aria-label'))).toEqual(LABEL_COLOR_CATALOG.map((e) => e.label));

    const l = one<HTMLInputElement>('input#label-letter-spacing');
    expect(l.getAttribute('type')).toBe('number');
    expect(l.getAttribute('min')).toBe(String(MIN_LABEL_LETTER_SPACING));
    expect(l.getAttribute('max')).toBe(String(MAX_LABEL_LETTER_SPACING));
    expect(l.getAttribute('step')).toBe('1');
    expect(labelFor('label-letter-spacing')).toBe('Letter spacing');

    one('[role="status"][data-testid="label-message"]');
  }

  describe('Labels group in the Tools strip', () => {
    it('has one Labels group holding Add label, Select label and Erase label in order', () => {
      const group = labelsGroup();
      const buttons = all<HTMLButtonElement>('button', group);
      expect(buttons.map(text)).toEqual(['Add label', 'Select label', 'Erase label']);
      expect(buttons.map(text)).toEqual(LABEL_TOOLS.map((t) => t.label));
      for (const b of buttons) {
        expect(b.getAttribute('type')).toBe('button');
        expect(b.hasAttribute('aria-pressed')).toBe(true);
      }
      expect(text(all('.group-label', group)[0])).toBe('Labels');
    });

    it('puts the Regions group directly after Paths and before Labels in the group sequence View, Terrain, Biomes, Symbols, Resources, Paths, Regions, Labels', () => {
      const labels = all('[role="group"]', toolsStrip()).map((g) => g.getAttribute('aria-label'));
      expect(labels.slice(0, 8)).toEqual(['View', 'Terrain', 'Biomes', 'Symbols', 'Resources', 'Paths', 'Regions', 'Labels']);
    });

    it('lists the aria-pressed buttons as TOOLS, SYMBOL_TOOLS, PATH_TOOLS, REGION_TOOLS and then LABEL_TOOLS, all in the Tools strip', () => {
      const pressed = all<HTMLButtonElement>('button[aria-pressed]', toolsStrip());
      const expected = [...TOOLS, ...WILDS_TOOLS, ...SYMBOL_TOOLS, ...RESOURCE_TOOLS, ...PATH_TOOLS, ...REGION_TOOLS, ...LABEL_TOOLS].map((t) => t.label);
      expect(pressed.map(text).slice(0, expected.length)).toEqual(expected);
      const strip = toolsStrip();
      for (const b of pressed) expect(strip.contains(b), text(b)).toBe(true);
    });

    it('shows every label tool as not pressed while the default Land tool is active', () => {
      expect(store.activeToolId()).toBe('land');
      const buttons = all<HTMLButtonElement>('button', labelsGroup());
      expect(buttons.length).toBe(3);
      for (const b of buttons) {
        expect(b.getAttribute('aria-pressed')).toBe('false');
        expect(b.classList.contains('is-active')).toBe(false);
      }
    });

    it('activates a label tool on click and marks only that button aria-pressed true and is-active', async () => {
      for (const tool of LABEL_TOOLS) {
        const button = all<HTMLButtonElement>('button', labelsGroup()).find((b) => text(b) === tool.label);
        expect(button, tool.label).toBeDefined();
        button?.click();
        await settle(fixture);
        expect(store.activeToolId()).toBe(tool.id);
        for (const b of all<HTMLButtonElement>('button[aria-pressed]', toolsStrip())) {
          const active = text(b) === tool.label;
          expect(b.getAttribute('aria-pressed'), `${tool.label} / ${text(b)}`).toBe(String(active));
          expect(b.classList.contains('is-active'), `${tool.label} / ${text(b)}`).toBe(active);
        }
      }
    });
  });

  describe('label controls in the Properties panel', () => {
    it('shows every label control once, with its label text and limits, under Add label', async () => {
      await useTool('add-label');
      expectControls();
    });

    it('shows every label control once, with its label text and limits, under Select label', async () => {
      await useTool('select-label');
      expectControls();
    });

    it('shows every label control once, with its label text and limits, under Erase label', async () => {
      await useTool('erase-label');
      expectControls();
    });

    it('shows the store values in the controls on a fresh store under Add label', async () => {
      await useTool('add-label');
      expect(one<HTMLInputElement>('#label-text').value).toBe('New label');
      expect(one<HTMLInputElement>('#label-size').value).toBe('32');
      expect(one<HTMLSelectElement>('#label-font').value).toBe('serif');
      const checkedSwatches = all<HTMLInputElement>('#label-color input[type="radio"]', properties()).filter(
        (r) => r.checked,
      );
      expect(checkedSwatches.map((r) => r.value)).toEqual(['ink']);
      expect(one<HTMLInputElement>('#label-letter-spacing').value).toBe('0');
      expect(one<HTMLInputElement>('#label-bold').checked).toBe(false);
      expect(one<HTMLInputElement>('#label-italic').checked).toBe(false);
      expect(one<HTMLSelectElement>('#label-background').value).toBe('halo');
      expect(text(one('[data-testid="label-message"]'))).toBe('');
    });

    it('shows no label control under the Land tool', () => {
      expect(store.activeToolId()).toBe('land');
      for (const id of CONTROL_IDS) expect(all(id).length, id).toBe(0);
      expect(all('[data-testid="label-message"]').length).toBe(0);
    });

    it('shows no label control under any tool in TOOLS', async () => {
      for (const tool of TOOLS) {
        await useTool(tool.id);
        for (const id of CONTROL_IDS) expect(all(id).length, `${tool.id} ${id}`).toBe(0);
        expect(all('[data-testid="label-message"]').length, tool.id).toBe(0);
      }
    });

    it('shows no label control under any tool in SYMBOL_TOOLS', async () => {
      for (const tool of SYMBOL_TOOLS) {
        await useTool(tool.id);
        for (const id of CONTROL_IDS) expect(all(id).length, `${tool.id} ${id}`).toBe(0);
        expect(all('[data-testid="label-message"]').length, tool.id).toBe(0);
      }
    });

    it('shows no label control under any tool in PATH_TOOLS', async () => {
      for (const tool of PATH_TOOLS) {
        await useTool(tool.id);
        for (const id of CONTROL_IDS) expect(all(id).length, `${tool.id} ${id}`).toBe(0);
        expect(all('[data-testid="label-message"]').length, tool.id).toBe(0);
      }
    });

    it('shows no brush, symbol or path control under a label tool, and Brush size again after switching back to Land', async () => {
      for (const tool of LABEL_TOOLS) {
        await useTool(tool.id);
        expect(all('#label-text').length, tool.id).toBe(1);
        for (const sel of [
          '#brush-size',
          '#symbol-scale',
          'input[aria-label="Symbol scale value"]',
          '[role="radiogroup"]',
          '#path-kind',
          '#path-width',
        ]) {
          expect(all(sel).length, `${tool.id} ${sel}`).toBe(0);
        }
      }
      await useTool('land');
      expect(all('#brush-size').length).toBe(1);
      expect(all('#label-text').length).toBe(0);
    });

    it('keeps the label controls free of buttons, radios, alerts and layer or visibility names', async () => {
      for (const tool of LABEL_TOOLS) {
        await useTool(tool.id);
        const panel = properties();
        expect(all('#label-text', panel).length, `${tool.id} controls rendered`).toBe(1);
        expect(all('button', panel).length, `${tool.id} buttons`).toBe(0);
        expect(all('[role="radio"]', panel).length, `${tool.id} radios`).toBe(0);
        expect(all('[role="alert"]', panel).length, `${tool.id} alerts`).toBe(0);
        for (const el of all('*', panel)) {
          for (const attr of ['aria-label', 'data-testid', 'title']) {
            expect(el.getAttribute(attr) ?? '', `${tool.id} ${attr}`).not.toMatch(/layer|visib/i);
          }
        }
        expect(all('[aria-label="Properties"]').length).toBe(1);
        expect(all('[role="alert"]').length, `${tool.id} document alerts`).toBe(0);
      }
    });
  });
});
