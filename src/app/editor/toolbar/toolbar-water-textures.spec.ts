import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar water textures', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore, { provide: FileDownload, useValue: { download: vi.fn() } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    fixture?.destroy();
    vi.restoreAllMocks();
  });

  const box = (): HTMLInputElement => root.querySelector<HTMLInputElement>('.menu-decorations #map-water-textures')!;
  const select = (id: string): HTMLSelectElement | null => root.querySelector<HTMLSelectElement>(`.menu-decorations #${id}`);

  it('offers a labelled checkbox after Biome textures, with the variant selects only while on', async () => {
    expect(box()).not.toBeNull();
    expect(box().type).toBe('checkbox');
    expect(box().checked).toBe(false);
    expect(root.querySelector('label[for=map-water-textures]')?.textContent?.trim()).toBe('Water textures');
    const biome = root.querySelector('#map-biome-textures')!;
    expect(biome.compareDocumentPosition(box()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(select('map-water-sea')).toBeNull();
    expect(select('map-water-lakes')).toBeNull();

    box().checked = true;
    box().dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(store.waterTextures()).toEqual({ sea: 'waves', water: 'ripples' });
    expect(root.querySelector('label[for=map-water-sea]')?.textContent?.trim()).toBe('Sea');
    expect(root.querySelector('label[for=map-water-lakes]')?.textContent?.trim()).toBe('Lakes');
    const sea = select('map-water-sea')!;
    expect(Array.from(sea.options).map((o) => o.textContent?.trim())).toEqual(['Waves', 'Ripples', 'Currents', 'Stipple']);
    expect(sea.value).toBe('waves');
    expect(select('map-water-lakes')!.value).toBe('ripples');
  });

  it('applies the chosen variants and turns the textures off again', async () => {
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    await settle(fixture);
    const sea = select('map-water-sea')!;
    sea.value = 'stipple';
    sea.dispatchEvent(new Event('change'));
    const lakes = select('map-water-lakes')!;
    lakes.value = 'currents';
    lakes.dispatchEvent(new Event('change'));
    expect(store.waterTextures()).toEqual({ sea: 'stipple', water: 'currents' });

    box().checked = false;
    box().dispatchEvent(new Event('change'));
    await settle(fixture);
    expect(store.waterTextures()).toBeNull();
    expect(select('map-water-sea')).toBeNull();
  });
});
