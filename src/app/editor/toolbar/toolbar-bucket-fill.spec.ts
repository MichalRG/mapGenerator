import { ComponentFixture, TestBed } from '@angular/core/testing';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { ALL_TOOLS, toolSupportsBucket } from '../tools';
import { Toolbar } from './toolbar';

describe('F1 Bucket Properties', () => {
  let fixture: ComponentFixture<Toolbar>, store: EditorStore, root: HTMLElement;

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function modeControls(): HTMLSelectElement[] {
    const properties = root.querySelector('aside[aria-label="Properties"]');
    expect(properties, 'painting Properties is mounted').not.toBeNull();
    return [
      ...properties!.querySelectorAll<HTMLSelectElement>('select'),
    ].filter((select) => {
      const name =
        select.getAttribute('aria-label') ??
        select.labels?.[0]?.textContent?.trim();
      return name === 'Paint mode';
    });
  }

  function mode(): HTMLSelectElement {
    const selects = modeControls();
    expect(
      selects.length,
      'F1 exposes a labelled native Paint mode selector',
    ).toBeGreaterThan(0);
    return selects[0];
  }

  async function choose(value: string): Promise<void> {
    const select = mode();
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('F1 a focusable native Brush Bucket selector appears only for paint tools without changing Tools or material', async () => {
    const buttons = () => [
      ...root.querySelectorAll(
        'aside[aria-label="Tools"] button[aria-pressed]',
      ),
    ];
    const order = buttons().map((button) => button.textContent?.trim());
    const initial = mode();
    expect(initial.value).toBe('brush');
    expect(initial.disabled).toBe(false);
    expect(initial.tabIndex).toBeGreaterThanOrEqual(0);
    initial.focus();
    expect(document.activeElement).toBe(initial);
    expect(
      [...initial.options].map((option) => [
        option.value,
        option.textContent?.trim(),
      ]),
    ).toEqual([
      ['brush', 'Brush'],
      ['bucket', 'Bucket fill'],
    ]);
    const before = serializeProject(store.project),
      revision = store.documentRevision();
    await choose('bucket');
    for (const tool of ALL_TOOLS) {
      store.selectTool(tool.id);
      await settle();
      expect(buttons().map((button) => button.textContent?.trim())).toEqual(
        order,
      );
      expect(
        buttons()
          .filter((button) => button.getAttribute('aria-pressed') === 'true')
          .map((button) => button.textContent?.trim()),
      ).toEqual([tool.label]);
      // Wilds paint with the brush only, so they show no Paint mode selector.
      if (toolSupportsBucket(tool)) {
        expect(mode().value).toBe('bucket');
        expect(mode().disabled).toBe(false);
      } else {
        expect(store.activeToolId()).toBe(tool.id);
        expect(modeControls()).toEqual([]);
      }
    }
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  it('F1 Bucket status names the material and disables retained brush settings until Brush is restored', async () => {
    store.setBrushRadius(57);
    store.setBrushShape('rough');
    await settle();
    const ordinaryStatus = store.statusText();
    await choose('bucket');
    for (const id of ['land', 'forest'] as const) {
      store.selectTool(id);
      await settle();
      expect(store.statusText()).toMatch(/bucket/i);
      expect(store.statusText()).toContain(store.activeTool().label);
      const input = root.querySelector<HTMLInputElement>('#brush-size');
      expect(input).not.toBeNull();
      expect(input!.value).toBe('57');
      expect(input!.matches(':disabled')).toBe(true);
      const shapes = [
        ...root.querySelectorAll<HTMLInputElement>('input[name="brush-shape"]'),
      ];
      expect(shapes.map((shape) => shape.value)).toEqual([
        'hard',
        'soft',
        'rough',
      ]);
      expect(shapes.every((shape) => shape.matches(':disabled'))).toBe(true);
      expect(
        shapes.filter((shape) => shape.checked).map((shape) => shape.value),
      ).toEqual(['rough']);
    }
    store.setLayerVisible('land', false);
    store.setLayerLocked('land', true);
    await settle();
    expect(store.statusText()).toMatch(/hidden/i);
    expect(store.statusText()).toMatch(/locked/i);
    await choose('brush');
    expect(
      root.querySelector<HTMLInputElement>('#brush-size')!.matches(':disabled'),
    ).toBe(false);
    expect(
      [
        ...root.querySelectorAll<HTMLInputElement>('input[name="brush-shape"]'),
      ].every((shape) => !shape.matches(':disabled')),
    ).toBe(true);
    expect(store.brushRadius()).toBe(57);
    expect(store.brushShape()).toBe('rough');
    store.setLayerLocked('land', false);
    store.setLayerVisible('land', true);
    store.selectTool('land');
    expect(store.statusText()).toBe(ordinaryStatus);
  });
});
