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

  it('offers Randomise texture under the swatches, greyed while the area has no texture, as an undo step', async () => {
    await tool('sea');
    const randomise = (): HTMLInputElement => fieldset()!.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(randomise().getAttribute('aria-label')).toBe('Randomise sea texture');
    expect(randomise().disabled).toBe(true);
    expect(randomise().checked).toBe(false);
    radio('Sea texture: Waves').click();
    await settle(fixture);
    expect(randomise().disabled).toBe(false);
    randomise().click();
    await settle(fixture);
    expect(store.waterTextureRandomise()).toEqual({ sea: true });
    expect(randomise().checked).toBe(true);
    store.undo();
    await settle(fixture);
    expect(store.waterTextureRandomise()).toBeNull();
    expect(randomise().checked).toBe(false);

    store.redo();
    await tool('water');
    expect(randomise().getAttribute('aria-label')).toBe('Randomise lake texture');
    expect(randomise().disabled).toBe(true);
    expect(randomise().checked).toBe(false);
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
  describe('Sea colour and Lake colour', () => {
    const row = (): HTMLElement | null => root.querySelector<HTMLElement>('[aria-label=Properties] app-water-texture-properties .color');
    const picker = (): HTMLInputElement => row()!.querySelector<HTMLInputElement>('input[type=color]')!;
    const reset = (): HTMLButtonElement => row()!.querySelector<HTMLButtonElement>('button')!;
    const pick = async (value: string): Promise<void> => {
      picker().value = value;
      picker().dispatchEvent(new Event('change'));
      await settle(fixture);
    };

    it('shows a Sea colour row above the Sea texture swatches with the theme colour and Reset disabled', async () => {
      await tool('sea');
      expect(row()!.querySelector('label')!.textContent!.trim()).toBe('Sea colour');
      expect(row()!.compareDocumentPosition(fieldset()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(picker().value).toBe(mapThemePalette(store.theme()).terrainColors[TerrainCode.Sea]);
      expect(reset().disabled).toBe(true);
    });

    it('commits a picked Sea colour on change, marks the document dirty and resets to the theme colour', async () => {
      await tool('sea');
      store.markDocumentSaved(store.documentRevision());
      picker().value = '#1e6fa8';
      picker().dispatchEvent(new Event('input'));
      expect(store.waterColors()).toBeNull();
      await pick('#1e6fa8');
      expect(store.waterColors()).toEqual({ sea: '#1e6fa8' });
      expect(store.documentDirty()).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(reset().disabled).toBe(false);
      expect(fieldset()!.querySelectorAll<HTMLElement>('.swatch')[1].style.getPropertyValue('--color')).toBe('#1e6fa8');
      store.setTheme('monochrome');
      await settle(fixture);
      expect(picker().value).toBe('#1e6fa8');
      reset().click();
      await settle(fixture);
      expect(store.waterColors()).toBeNull();
      expect(picker().value).toBe(mapThemePalette('monochrome').terrainColors[TerrainCode.Sea]);
      expect(reset().disabled).toBe(true);
    });

    it('disables the colour input and Reset while a generation runs', async () => {
      store.setWaterColor('sea', '#1e6fa8');
      await tool('sea');
      expect(picker().disabled).toBe(false);
      expect(reset().disabled).toBe(false);
      store.setGenerationClient({ generate: () => new Promise(() => undefined), dispose() {} });
      void store.generateMap({ seed: 9, style: 'islands', landAmount: 0.4, decorate: false });
      await settle(fixture);
      expect(store.generating()).toBe(true);
      expect(picker().disabled).toBe(true);
      expect(reset().disabled).toBe(true);
    });

    it('redraws the texture previews in a picked Sea colour and back after Reset', async () => {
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
      store.setTheme('parchment-tinted');
      await tool('sea');
      const image = (): string => fieldset()!.querySelectorAll<HTMLElement>('.swatch .preview')[1].style.backgroundImage;
      const theme = image();
      expect(theme).toContain('data:image/png');
      await pick('#1e6fa8');
      expect(image()).toContain('data:image/png');
      expect(image()).not.toBe(theme);
      reset().click();
      await settle(fixture);
      expect(image()).toBe(theme);
    });

    it('shows a Lake colour row for the Water brush that sets only the lakes', async () => {
      store.setWaterColor('sea', '#1e6fa8');
      await tool('water');
      expect(row()!.querySelector('label')!.textContent!.trim()).toBe('Lake colour');
      expect(picker().value).toBe(mapThemePalette(store.theme()).terrainColors[TerrainCode.Water]);
      await pick('#7fc8e0');
      expect(store.waterColors()).toEqual({ sea: '#1e6fa8', water: '#7fc8e0' });
      expect(reset().getAttribute('aria-label')).toBe('Reset Lake colour');
    });
  });
});
