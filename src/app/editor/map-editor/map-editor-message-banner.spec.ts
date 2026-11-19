import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore, type CanvasProblemReport } from '../editor-store';
import { MapEditor } from './map-editor';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

const PROBLEM = 'Could not show the hidden Land layer: no memory.';

describe('MapEditor keeps the message banner on editor keys', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not dismiss the banner on Escape, Enter or Delete', async () => {
    (store as unknown as CanvasProblemReport).reportCanvasProblem(PROBLEM);
    await settle(fixture);
    const root = fixture.nativeElement as HTMLElement;
    const close = (): Element | null => root.querySelector('nav.menu-bar button[aria-label="Dismiss message"]');
    const alert = (): Element | null => root.querySelector('nav.menu-bar [role="alert"]');
    expect(close()).not.toBeNull();
    expect(alert()?.textContent?.trim()).toBe(PROBLEM);
    for (const k of ['Escape', 'Enter', 'Delete']) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      await settle(fixture);
    }
    expect(close()).not.toBeNull();
    expect(alert()?.textContent?.trim()).toBe(PROBLEM);
    expect((store as unknown as CanvasProblemReport).canvasMessage()).toBe(PROBLEM);
  });
});
