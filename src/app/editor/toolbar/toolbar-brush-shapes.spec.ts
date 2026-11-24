import { ComponentFixture, TestBed } from '@angular/core/testing';
import { serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { ALL_TOOLS } from '../tools';
import { Toolbar } from './toolbar';

describe('B1 toolbar brush shapes', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function group(): HTMLElement | undefined {
    return Array.from(
      root.querySelectorAll<HTMLElement>('fieldset,[role="radiogroup"]'),
    ).find(
      (element) =>
        (
          element.getAttribute('aria-label') ??
          element.querySelector('legend')?.textContent
        )?.trim() === 'Brush shape',
    );
  }

  function radios(): HTMLInputElement[] {
    const control = group();
    expect(
      control,
      'a named Brush shape group exists in Properties',
    ).toBeDefined();
    return Array.from(
      control!.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    );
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
    fixture.destroy();
    TestBed.resetTestingModule();
  });

  it('B1 Properties exposes three named native shape choices for every painting tool only', async () => {
    for (const tool of ALL_TOOLS.filter((tool) => tool.brush)) {
      store.selectTool(tool.id);
      await settle();
      const inputs = radios();
      expect(
        inputs.map(
          (input) =>
            input.getAttribute('aria-label') ??
            input.labels?.[0]?.textContent?.trim(),
        ),
      ).toEqual(['Hard circle', 'Soft', 'Rough']);
      expect(new Set(inputs.map((input) => input.name)).size).toBe(1);
      expect(inputs[0].name).not.toBe('');
      expect(
        inputs.every((input) => !input.disabled && input.tabIndex >= 0),
      ).toBe(true);
      expect(
        inputs.filter((input) => input.checked).map((input) => input.value),
      ).toEqual(['hard']);
      expect(root.querySelector('input#brush-size')).not.toBeNull();
    }
    for (const tool of ALL_TOOLS.filter((tool) => !tool.brush)) {
      store.selectTool(tool.id);
      await settle();
      const properties = root.querySelector('aside[aria-label="Properties"]');
      expect(properties).not.toBeNull();
      expect(store.activeToolId()).toBe(tool.id);
      expect(group()).toBeUndefined();
    }
  });

  it('B1 shape swatch activation shares selection across brushes without editing the document', async () => {
    const saved = serializeProject(store.project);
    const dirty = store.documentDirty();
    for (const value of ['soft', 'rough', 'hard']) {
      const choice = radios().find((input) => input.value === value);
      expect(choice).toBeDefined();
      choice!.focus();
      expect(document.activeElement).toBe(choice);
      choice!.click();
      await settle();
      expect(
        radios()
          .filter((input) => input.checked)
          .map((input) => input.value),
      ).toEqual([value]);
      store.selectTool('forest');
      await settle();
      expect(
        radios()
          .filter((input) => input.checked)
          .map((input) => input.value),
      ).toEqual([value]);
      store.selectTool('land');
      await settle();
    }
    expect(serializeProject(store.project)).toBe(saved);
    expect(store.documentDirty()).toBe(dirty);
    expect(store.canUndo()).toBe(false);
  });
});
