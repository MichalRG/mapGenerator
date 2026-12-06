import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { ResourceProperties } from './resource-properties';

/** The Resources picker and Size of the Properties panel (Resource tool), mounted alone. */
describe('ResourceProperties', () => {
  let fixture: ComponentFixture<ResourceProperties>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ResourceProperties], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    store.selectTool('resource');
    fixture = TestBed.createComponent(ResourceProperties);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  const radios = (): HTMLButtonElement[] => [...root.querySelectorAll<HTMLButtonElement>('[role="radiogroup"][aria-label="Resources"] [role="radio"]')];

  it('lists the fifteen resources with icons and names, Wood chosen first', () => {
    expect(radios().map((r) => r.getAttribute('aria-label'))).toEqual(
      ['Wood', 'Stone', 'Iron', 'Gold', 'Coal', 'Diamond', 'Wheat', 'Rice', 'Fish', 'Salt', 'Grapes', 'Horses', 'Pigs', 'Cattle', 'Sheep']);
    for (const radio of radios()) {
      expect(radio.querySelector('svg path')).not.toBeNull();
      expect(radio.textContent?.trim()).toBe(radio.getAttribute('aria-label'));
    }
    expect(radios().filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.getAttribute('aria-label'))).toEqual(['Wood']);
  });

  it('chooses the clicked resource, moves with the arrow keys and sets the Size of the next placement', async () => {
    radios()[3].click();
    fixture.detectChanges();
    expect(store.activeResourceKind()).toBe('resource-gold');
    expect(radios()[3].getAttribute('aria-checked')).toBe('true');
    expect(radios()[3].tabIndex).toBe(0);
    radios()[3].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    fixture.detectChanges();
    expect(store.activeResourceKind()).toBe('resource-coal');
    const size = root.querySelector<HTMLInputElement>('input[type="number"][aria-label="Resource size value"]')!;
    size.value = '1.5';
    size.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(store.resourceScale()).toBe(1.5);
    size.value = 'abc';
    size.dispatchEvent(new Event('change'));
    expect(size.value).toBe('1.5');
    store.placeResource({ x: 50, y: 60 });
    expect(store.project.symbols).toEqual([{ kind: 'resource-coal', x: 50, y: 60, scale: 1.5 }]);
  });
});
