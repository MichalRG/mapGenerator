import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EditorStore, type MapScaleGridChoice } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar scale bar and grid controls', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let choice: MapScaleGridChoice;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: { download: vi.fn() } },
        { provide: PngEncoder, useValue: { encode: vi.fn(() => Promise.resolve(new Blob(['png']))) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    choice = store as unknown as MapScaleGridChoice;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  const scaleBarBox = (): HTMLInputElement => root.querySelector<HTMLInputElement>('nav.menu-bar input[type="checkbox"]#map-scale-bar')!;
  const gridSelect = (): HTMLSelectElement => root.querySelector<HTMLSelectElement>('nav.menu-bar select#map-grid')!;
  const sizeInput = (): HTMLInputElement | null => root.querySelector<HTMLInputElement>('nav.menu-bar input#map-grid-size');

  async function choose(select: HTMLSelectElement, value: string): Promise<void> {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  async function typeSize(value: string): Promise<void> {
    const input = sizeInput()!;
    input.value = value;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
  }

  it('labels the Scale bar box and disables it until the map has a scale', async () => {
    expect(root.querySelector('nav.menu-bar label[for="map-scale-bar"]')?.textContent?.trim()).toBe('Scale bar');
    expect(scaleBarBox().disabled).toBe(true);
    choice.setMapScale({ distance: 512, unit: 'km' });
    await settle(fixture);
    expect(scaleBarBox().disabled).toBe(false);
    scaleBarBox().click();
    await settle(fixture);
    expect(choice.scaleBar()).toBe(true);
    expect(store.project.settings.scaleBar).toBe(true);
  });

  it('offers None, Square and Hex, and shows the size only while a grid is on', async () => {
    expect(root.querySelector('nav.menu-bar label[for="map-grid"]')?.textContent?.trim()).toBe('Grid');
    expect(Array.from(gridSelect().options).map((o) => o.textContent?.trim())).toEqual(['None', 'Square', 'Hex']);
    expect(sizeInput()).toBeNull();
    await choose(gridSelect(), 'hex');
    expect(choice.grid()).toEqual({ shape: 'hex', size: 64 });
    expect(sizeInput()?.value).toBe('64');
    await choose(gridSelect(), 'square');
    expect(choice.grid()).toEqual({ shape: 'square', size: 64 });
    await choose(gridSelect(), 'none');
    expect(choice.grid()).toBeNull();
    expect(sizeInput()).toBeNull();
    expect(store.canUndo()).toBe(false);
  });

  it('clamps a typed size to 16 and 1024 and puts back a non-number', async () => {
    await choose(gridSelect(), 'square');
    await typeSize('5');
    expect(choice.grid()?.size).toBe(16);
    expect(sizeInput()?.value).toBe('16');
    await typeSize('5000');
    expect(choice.grid()?.size).toBe(1024);
    expect(sizeInput()?.value).toBe('1024');
    await typeSize('abc');
    expect(choice.grid()?.size).toBe(1024);
    expect(sizeInput()?.value).toBe('1024');
  });

  it('lists Measure in the View group and selects it', async () => {
    const view = root.querySelector<HTMLElement>('[role="group"][aria-label="View"]')!;
    const measure = Array.from(view.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === 'Measure');
    expect(measure).toBeDefined();
    measure!.click();
    await settle(fixture);
    expect(store.activeToolId()).toBe('measure');
    expect(measure!.getAttribute('aria-pressed')).toBe('true');
  });
});
