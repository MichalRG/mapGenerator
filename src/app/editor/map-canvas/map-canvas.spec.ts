import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

const FALLBACK = 'Canvas rendering is not available in this browser.';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('MapCanvas without a 2D canvas context (jsdom)', () => {
  let getContext: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [EditorStore],
    }).compileComponents();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders without throwing and shows the fallback text', async () => {
    const fixture = TestBed.createComponent(MapCanvas);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(FALLBACK);
  });

  it('probes for a 2D context before creating any stage', async () => {
    const fixture = TestBed.createComponent(MapCanvas);
    await settle(fixture);
    expect(getContext).toHaveBeenCalledWith('2d');
    expect((fixture.nativeElement as HTMLElement).querySelector('.konvajs-content')).toBeNull();
  });

  it('can be destroyed cleanly', async () => {
    const fixture = TestBed.createComponent(MapCanvas);
    await settle(fixture);
    expect(() => fixture.destroy()).not.toThrow();
  });

  it('does not change the store when it falls back', async () => {
    const fixture = TestBed.createComponent(MapCanvas);
    const store = TestBed.inject(EditorStore);
    await settle(fixture);
    expect(store.canUndo()).toBe(false);
    expect(store.project.terrain.every((v) => v === 0)).toBe(true);
  });
});
