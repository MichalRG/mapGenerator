import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { mapThemePalette } from '../../map/themes';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { Toolbar } from './toolbar';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const VARIANTS = ['None', 'Waves', 'Ripples', 'Currents', 'Stipple'];

describe('Toolbar water textures in the Properties panel', () => {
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
    store?.setGenerationClient(null);
    fixture?.destroy();
    vi.restoreAllMocks();
  });

  async function tool(id: Parameters<EditorStore['selectTool']>[0]): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
  }

  const fieldset = (): HTMLFieldSetElement | null =>
    root.querySelector<HTMLFieldSetElement>('[aria-label=Properties] app-water-texture-properties fieldset');
  const radios = (): HTMLInputElement[] => Array.from(fieldset()?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? []);
  const radio = (label: string): HTMLInputElement => radios().find((r) => r.getAttribute('aria-label') === label)!;

  it('has no water or biome texture controls in the menu bar', () => {
    const bar = root.querySelector('nav.menu-bar')!;
    for (const id of ['map-biome-textures', 'map-water-textures', 'map-water-sea', 'map-water-lakes']) {
      expect(bar.querySelector(`#${id}`), id).toBeNull();
    }
    expect(bar.textContent).not.toMatch(/Biome textures|Water textures|Lakes/);
  });

  it('shows Sea texture swatches for the Sea brush, None checked while off', async () => {
    await tool('sea');
    expect(fieldset()?.querySelector('legend')?.textContent?.trim()).toBe('Sea texture');
    expect(radios().map((r) => r.getAttribute('aria-label'))).toEqual(VARIANTS.map((v) => `Sea texture: ${v}`));
    expect(Array.from(fieldset()!.querySelectorAll('.caption')).map((c) => c.textContent?.trim())).toEqual(VARIANTS);
    expect(radios().filter((r) => r.checked).map((r) => r.value)).toEqual(['none']);
    expect(new Set(radios().map((r) => r.name)).size).toBe(1);
  });

  it('picks a sea variant without touching the lakes, and None removes only the sea', async () => {
    store.setWaterTexture('water', 'ripples');
    await tool('sea');
    store.markDocumentSaved(store.documentRevision());
    radio('Sea texture: Waves').click();
    await settle(fixture);
    expect(store.waterTextures()).toEqual({ sea: 'waves', water: 'ripples' });
    expect(store.documentDirty()).toBe(true);
    expect(radio('Sea texture: Waves').checked).toBe(true);

    radio('Sea texture: None').click();
    await settle(fixture);
    expect(store.waterTextures()).toEqual({ water: 'ripples' });
    expect(radio('Sea texture: None').checked).toBe(true);
  });

  it('removes the setting when the last textured area goes to None', async () => {
    store.setWaterTexture('sea', 'currents');
    await tool('sea');
    expect(radio('Sea texture: Currents').checked).toBe(true);
    radio('Sea texture: None').click();
    await settle(fixture);
    expect(store.waterTextures()).toBeNull();
    expect(Object.hasOwn(store.project.settings, 'waterTextures')).toBe(false);
  });

  it('shows Lake texture swatches for the Water brush that set the lakes', async () => {
    store.setWaterTexture('sea', 'waves');
    await tool('water');
    expect(fieldset()?.querySelector('legend')?.textContent?.trim()).toBe('Lake texture');
    expect(radios().map((r) => r.getAttribute('aria-label'))).toEqual(VARIANTS.map((v) => `Lake texture: ${v}`));
    expect(radio('Lake texture: None').checked).toBe(true);
    radio('Lake texture: Stipple').click();
    await settle(fixture);
    expect(store.waterTextures()).toEqual({ sea: 'waves', water: 'stipple' });
    expect(radio('Lake texture: Stipple').checked).toBe(true);
  });

  it('shows no water texture fieldset for other tools', async () => {
    for (const id of ['land', 'forest', 'grass', 'place-symbol', 'select-symbol', 'pan'] as const) {
      await tool(id);
      expect(root.querySelector('app-water-texture-properties'), id).toBeNull();
    }
  });

  it('keeps the swatches keyboard reachable radios that Enter and Space select', async () => {
    await tool('sea');
    for (const r of radios()) {
      expect(r.type).toBe('radio');
      expect(r.tabIndex).toBeGreaterThanOrEqual(0);
    }
    const press = (target: HTMLInputElement, key: string): KeyboardEvent => {
      target.focus();
      expect(document.activeElement).toBe(target);
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    expect(press(radio('Sea texture: Ripples'), 'Enter').defaultPrevented).toBe(true);
    await settle(fixture);
    expect(store.waterTextures()).toEqual({ sea: 'ripples' });
    expect(radio('Sea texture: Ripples').checked).toBe(true);

    expect(press(radio('Sea texture: Stipple'), ' ').defaultPrevented).toBe(true);
    await settle(fixture);
    expect(store.waterTextures()).toEqual({ sea: 'stipple' });
    expect(radio('Sea texture: Stipple').checked).toBe(true);

    press(radio('Sea texture: None'), 'Enter');
    await settle(fixture);
    expect(store.waterTextures()).toBeNull();
  });

  it('is disabled while a generation runs', async () => {
    await tool('sea');
    store.setGenerationClient({ generate: () => new Promise(() => undefined), dispose() {} });
    void store.generateMap({ seed: 9, style: 'islands', landAmount: 0.4, decorate: false });
    await settle(fixture);
    expect(store.generating()).toBe(true);
    expect(fieldset()!.disabled).toBe(true);
  });

  it('falls back to the terrain colour without a canvas and redraws the previews with the theme', async () => {
    await tool('sea');
    const preview = (): HTMLElement => fieldset()!.querySelectorAll<HTMLElement>('.swatch')[1];
    const sea = (theme: Parameters<typeof mapThemePalette>[0]): string => mapThemePalette(theme).terrainColors[TerrainCode.Sea];
    expect(preview().style.getPropertyValue('--color')).toBe(sea(store.theme()));

    const pixels = new WeakMap<HTMLCanvasElement, string>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const canvas = this;
      return {
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (image: { data: Uint8ClampedArray }) => pixels.set(canvas, Array.from(image.data.slice(0, 3)).join('-')),
      } as never;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      return `data:image/png;base64,${btoa(pixels.get(this) ?? '')}`;
    });
    store.setTheme('parchment');
    await settle(fixture);
    const parchment = preview().querySelector<HTMLElement>('.preview')!.style.backgroundImage;
    expect(parchment).toContain('data:image/png');
    expect(preview().style.getPropertyValue('--color')).toBe(sea('parchment'));
    store.setTheme('monochrome');
    await settle(fixture);
    const monochrome = preview().querySelector<HTMLElement>('.preview')!.style.backgroundImage;
    expect(monochrome).toContain('data:image/png');
    expect(monochrome).not.toBe(parchment);
    expect(preview().style.getPropertyValue('--color')).toBe(sea('monochrome'));
    // None never has a tile.
    expect(fieldset()!.querySelector<HTMLElement>('.swatch .preview')!.style.backgroundImage).toBe('');
  });
});
