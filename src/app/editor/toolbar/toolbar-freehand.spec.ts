import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

describe('W1 native drawing preferences', () => {
  let fixture: ComponentFixture<Toolbar>, store: EditorStore, root: HTMLElement;
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.selectTool('draw-path');
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });
  afterEach(() => { fixture.destroy(); TestBed.resetTestingModule(); });
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  function labelled(name: string): HTMLSelectElement | null {
    const properties = root.querySelector('aside[aria-label="Properties"]');
    expect(properties).not.toBeNull();
    expect(properties!.textContent).toContain('Path kind');
    const label = [...properties!.querySelectorAll('label')].find((el) => {
      const copy = el.cloneNode(true) as HTMLLabelElement;
      copy.querySelectorAll('select,input').forEach((child) => child.remove());
      return copy.textContent?.trim() === name;
    });
    const control = label?.control ?? properties!.querySelector(`[aria-label="${name}"]`);
    if (!control) return null;
    for (let node: Element | null = control; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hasAttribute('hidden') || style.display === 'none' || style.visibility === 'hidden') return null;
    }
    expect(control, `${name} is a labelled native select`).toBeInstanceOf(HTMLSelectElement);
    return control as HTMLSelectElement;
  }
  async function choose(name: string, text: string): Promise<void> {
    const select = labelled(name);
    expect(select, `W1 ${name} control exists`).not.toBeNull();
    expect(select!.disabled).toBe(false);
    expect(select!.tabIndex).toBeGreaterThanOrEqual(0);
    const option = [...select!.options].find((el) => el.textContent?.trim() === text);
    expect(option).toBeDefined();
    select!.value = option!.value;
    select!.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  it('W1 Drawing and conditional Wobble expose native choices defaults and labels', async () => {
    const drawing = labelled('Drawing');
    expect(drawing, 'W1 Drawing is available in Draw path Properties').not.toBeNull();
    expect([...drawing!.options].map((o) => o.textContent?.trim())).toEqual(['Click points', 'Freehand']);
    expect(drawing!.selectedOptions[0].textContent?.trim()).toBe('Click points');
    expect(labelled('Wobble')).toBeNull();
    await choose('Drawing', 'Freehand');
    const wobble = labelled('Wobble');
    expect(wobble).not.toBeNull();
    expect([...wobble!.options].map((o) => o.textContent?.trim())).toEqual(['Off', 'Low', 'High']);
    expect(wobble!.selectedOptions[0].textContent?.trim()).toBe('Off');
    const unchanged = [store.documentRevision(), store.documentDirty(), store.canUndo()];
    await choose('Wobble', 'High');
    await choose('Drawing', 'Click points');
    expect(labelled('Wobble')).toBeNull();
    await choose('Drawing', 'Freehand');
    expect(labelled('Wobble')!.selectedOptions[0].textContent?.trim()).toBe('High');
    expect([store.documentRevision(), store.documentDirty(), store.canUndo()]).toEqual(unchanged);
  });
});
