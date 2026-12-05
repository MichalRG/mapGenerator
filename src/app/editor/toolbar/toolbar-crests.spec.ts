import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { Toolbar } from './toolbar';

/** The Crest tool in the Resources group and the selected crest's Opacity slider (Toolbar mounted alone). */
describe('Toolbar Crest tool and crest opacity', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Toolbar], providers: [EditorStore] }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 384 }));
    root = fixture.nativeElement as HTMLElement;
    await settle();
  });

  it('offers the Crest tool in the Resources group and shows the Crests picker while it is active', async () => {
    const group = root.querySelector('[role="group"][aria-label="Resources"]');
    const crest = [...(group?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === 'Crest');
    expect(crest).toBeDefined();
    expect(root.querySelector('app-crest-properties')).toBeNull();
    crest!.click();
    await settle();
    expect(store.activeToolId()).toBe('crest');
    expect(root.querySelector('[role="radiogroup"][aria-label="Crests"]')).not.toBeNull();
    expect(root.querySelector('#selected-crest-opacity')).toBeNull();
  });

  it('shows the Opacity of a selected crest and changes it as one undo step', async () => {
    store.project.symbols.push({ kind: 'castle', x: 400, y: 300, scale: 1 }, { kind: 'crest-wolf', x: 200, y: 200, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 400, y: 300 });
    store.endSymbolDrag();
    await settle();
    expect(root.querySelector('#selected-crest-opacity')).toBeNull();
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    await settle();
    const slider = root.querySelector<HTMLInputElement>('#selected-crest-opacity')!;
    expect(slider).not.toBeNull();
    expect(slider.value).toBe('100');
    slider.value = '40';
    slider.dispatchEvent(new Event('change'));
    await settle();
    expect(store.project.symbols[1].opacity).toBe(0.4);
    expect(root.querySelector<HTMLInputElement>('input[aria-label="Selected crest opacity value (%)"]')!.value).toBe('40');
    store.undo();
    await settle();
    expect(store.project.symbols[1].opacity).toBeUndefined();
    store.selectSymbolAt({ x: 200, y: 200 });
    store.endSymbolDrag();
    await settle();
    expect(root.querySelector<HTMLInputElement>('#selected-crest-opacity')!.value).toBe('100');
  });
});
