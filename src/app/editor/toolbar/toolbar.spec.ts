import { ComponentFixture, TestBed } from '@angular/core/testing';
import { fitView } from '../../map/coordinates';
import { EditorStore } from '../editor-store';
import { TOOLS, WILDS_TOOLS } from '../tools';
import { Toolbar } from './toolbar';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar', () => {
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

  function toolButtons(): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll<HTMLButtonElement>('[aria-label="Tools"] button[aria-pressed]'));
  }

  function actionButton(label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    );
    if (!found) throw new Error(`No button labelled ${label}`);
    return found;
  }

  function paint(): void {
    store.selectTool('land');
    store.beginStroke({ x: 1000, y: 1000 });
    store.endStroke();
  }

  describe('tool buttons', () => {
    it('renders one button per tool, starting in TOOLS order with the tool label as text', () => {
      const buttons = toolButtons();
      expect(buttons.slice(0, TOOLS.length).map((b) => b.textContent?.trim())).toEqual(
        TOOLS.map((t) => t.label),
      );
      for (const b of buttons) {
        expect(b.getAttribute('type')).toBe('button');
      }
    });

    it('groups the tools into View, Terrain and Biomes', () => {
      const groups = Array.from(root.querySelectorAll<HTMLElement>('[role="group"]'));
      const byLabel = (label: string) => groups.find((g) => g.getAttribute('aria-label') === label);
      const labelsIn = (g: HTMLElement | undefined) =>
        Array.from(g?.querySelectorAll('button[aria-pressed]') ?? []).map((b) => b.textContent?.trim());
      expect(labelsIn(byLabel('View'))).toEqual(['Pan', 'Measure']);
      expect(labelsIn(byLabel('Terrain'))).toEqual(['Land', 'Water', 'Sea']);
      expect(labelsIn(byLabel('Biomes'))).toEqual(
        [...TOOLS, ...WILDS_TOOLS].filter((t) => t.group === 'biome').map((t) => t.label),
      );
    });

    it('marks exactly one tool as pressed and active, initially Land', () => {
      const buttons = toolButtons();
      const pressed = buttons.filter((b) => b.getAttribute('aria-pressed') === 'true');
      expect(pressed.map((b) => b.textContent?.trim())).toEqual(['Land']);
      expect(buttons.filter((b) => b.classList.contains('is-active'))).toEqual(pressed);
      for (const b of buttons.filter((x) => !pressed.includes(x))) {
        expect(b.getAttribute('aria-pressed')).toBe('false');
      }
    });

    it('selects a tool when its button is clicked and moves the pressed state', async () => {
      for (const tool of TOOLS) {
        const button = toolButtons().find((b) => b.textContent?.trim() === tool.label);
        button?.click();
        await settle(fixture);
        expect(store.activeToolId()).toBe(tool.id);
        const pressed = toolButtons().filter((b) => b.getAttribute('aria-pressed') === 'true');
        expect(pressed.map((b) => b.textContent?.trim())).toEqual([tool.label]);
        expect(toolButtons().filter((b) => b.classList.contains('is-active'))).toEqual(pressed);
      }
    });

    it('follows tool changes made through the store', async () => {
      store.selectTool('forest');
      await settle(fixture);
      const pressed = toolButtons().filter((b) => b.getAttribute('aria-pressed') === 'true');
      expect(pressed.map((b) => b.textContent?.trim())).toEqual(['Forest']);
    });
  });

  describe('view buttons', () => {
    it('renders plain buttons labelled Zoom in, Zoom out, Reset view, Undo and Redo', () => {
      for (const label of ['Zoom in', 'Zoom out', 'Reset view', 'Undo', 'Redo']) {
        expect(actionButton(label).getAttribute('type')).toBe('button');
      }
    });

    it('zooms in and out through the store', async () => {
      store.setViewportSize(800, 600);
      store.resetView();
      const scale = store.view().scale;
      actionButton('Zoom in').click();
      await settle(fixture);
      expect(store.view().scale).toBeGreaterThan(scale);
      actionButton('Zoom out').click();
      await settle(fixture);
      expect(store.view().scale).toBeCloseTo(scale, 9);
    });

    it('resets the view through the store', async () => {
      store.setViewportSize(800, 600);
      store.panBy(200, 100);
      store.zoomIn();
      actionButton('Reset view').click();
      await settle(fixture);
      expect(store.view()).toEqual(fitView(2048, 2048, 800, 600));
    });
  });

  describe('undo and redo buttons', () => {
    it('disables both in a new editor', () => {
      expect(actionButton('Undo').disabled).toBe(true);
      expect(actionButton('Redo').disabled).toBe(true);
    });

    it('enables Undo after a stroke and swaps the state after undoing', async () => {
      const before = new Uint8Array(store.project.terrain);
      paint();
      await settle(fixture);
      expect(actionButton('Undo').disabled).toBe(false);
      expect(actionButton('Redo').disabled).toBe(true);

      actionButton('Undo').click();
      await settle(fixture);
      expect(actionButton('Undo').disabled).toBe(true);
      expect(actionButton('Redo').disabled).toBe(false);
      expect(new Uint8Array(store.project.terrain)).toEqual(before);

      actionButton('Redo').click();
      await settle(fixture);
      expect(actionButton('Undo').disabled).toBe(false);
      expect(actionButton('Redo').disabled).toBe(true);
      expect(store.project.terrain.some((v) => v !== 0)).toBe(true);
    });
  });

  describe('brush size control', () => {
    function input(): HTMLInputElement {
      return root.querySelector<HTMLInputElement>('input#brush-size') as HTMLInputElement;
    }

    function type(value: string): void {
      const el = input();
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    it('has a Brush size label bound to a bounded number input showing the radius', () => {
      const label = root.querySelector('label[for="brush-size"]');
      expect(label?.textContent?.trim()).toBe('Brush size');
      const el = input();
      expect(el).toBeTruthy();
      expect(el.type).toBe('number');
      expect(el.getAttribute('step')).toBe('1');
      expect(el.getAttribute('min')).toBe('4');
      expect(el.getAttribute('max')).toBe('256');
      expect(el.value).toBe('32');
    });

    it('applies a valid value', async () => {
      type('100');
      await settle(fixture);
      expect(store.brushRadius()).toBe(100);
      expect(input().value).toBe('100');
      expect(store.statusText()).toBe('Terrain brush: Land · Size 100');
    });

    it('clamps values above the maximum and writes the normalized value back', async () => {
      type('1000');
      await settle(fixture);
      expect(store.brushRadius()).toBe(256);
      expect(input().value).toBe('256');
    });

    it('clamps values below the minimum', async () => {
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
});
