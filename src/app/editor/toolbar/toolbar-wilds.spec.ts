import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('Toolbar Wilds tool and properties', () => {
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

  const panel = (): Element => root.querySelector('[aria-label="Properties"]')!;
  const radio = (selector: string): HTMLInputElement => panel().querySelector<HTMLInputElement>(selector)!;

  it('lists Wilds last in the Biomes group', () => {
    const biomes = root.querySelector('[role="group"][aria-label="Biomes"]')!;
    const labels = Array.from(biomes.querySelectorAll('button')).map((b) => b.textContent?.trim());
    expect(labels[labels.length - 1]).toBe('Wilds');
  });

  it('shows the Wilds fieldset with brush size and shape but no Paint mode', async () => {
    expect(panel().querySelector('fieldset.wilds')).toBeNull();
    store.setPaintMode('bucket');
    store.selectTool('wilds');
    await settle(fixture);
    expect(panel().querySelector('fieldset.wilds legend')?.textContent).toBe('Wilds');
    expect(panel().querySelector('#paint-mode')).toBeNull();
    expect(panel().querySelector<HTMLInputElement>('#brush-size')?.disabled).toBe(false);
    expect(panel().querySelector<HTMLFieldSetElement>('fieldset.brush-shapes')?.disabled).toBe(false);
    expect(panel().querySelector('.biome-look, app-biome-look-properties')).toBeNull();
  });

  it('sets the Mode and Style and disables Style in Erase mode', async () => {
    store.selectTool('wilds');
    await settle(fixture);
    expect(radio('.wilds-mode-add').checked).toBe(true);
    expect(radio('.wilds-style-1').checked).toBe(true);
    radio('.wilds-style-3').click();
    await settle(fixture);
    expect(store.wildsStyle()).toBe(3);
    radio('.wilds-mode-erase').click();
    await settle(fixture);
    expect(store.wildsMode()).toBe('erase');
    for (const value of [1, 2, 3]) expect(radio(`.wilds-style-${value}`).disabled).toBe(true);
  });
});
