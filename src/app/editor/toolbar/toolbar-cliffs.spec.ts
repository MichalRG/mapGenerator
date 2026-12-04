import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

describe('cliff path properties', () => {
  let fixture: ComponentFixture<Toolbar>, store: EditorStore, root: HTMLElement;
  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.selectTool('draw-path');
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
  });
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('offers Cliff as a path kind and shows Drop side instead of Line style', async () => {
    const kind = root.querySelector<HTMLSelectElement>('#path-kind')!;
    const option = [...kind.options].find((o) => o.textContent?.trim() === 'Cliff');
    expect(option).toBeDefined();
    kind.value = option!.value;
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(store.activePathKind()).toBe('cliff');
    expect(root.querySelector('#path-line-style')).toBeNull();
    expect((root.querySelector<HTMLInputElement>('#path-width')!).value).toBe('14');
    const fieldset = [...root.querySelectorAll('fieldset')].find((f) => f.querySelector('legend')?.textContent?.trim() === 'Drop side');
    expect(fieldset).toBeDefined();
    const radios = [...fieldset!.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.labels?.[0]?.textContent?.trim())).toEqual(['Right', 'Left']);
    expect(radios[0].checked).toBe(true);
    radios[1].click();
    await settle();
    expect(store.pathCliffSide()).toBe('left');
    expect(radios[1].checked).toBe(true);

    store.selectPathKind('road');
    await settle();
    expect(root.querySelector('#path-line-style')).not.toBeNull();
    expect([...root.querySelectorAll('legend')].some((l) => l.textContent?.trim() === 'Drop side')).toBe(false);
  });
});
