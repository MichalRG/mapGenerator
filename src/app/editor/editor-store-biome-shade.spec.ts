import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { buildShadedBiomeTextureTile } from '../map/biome-textures';
import { shadeChannel } from '../map/biome-looks';
import { mapThemePalette } from '../map/themes';
import { BiomeLookProperties } from './biome-look-properties/biome-look-properties';
import { EditorStore } from './editor-store';
import { TEXTURE_MESSAGE_SINK } from './texture-message';

describe('Biome look Shade edits', () => {
  let store: EditorStore;
  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
  });
  afterEach(() => vi.restoreAllMocks());

  const shade = (biome: BiomeCode, value: number) =>
    store.setBiomeLook(store.project, biome, { type: 'shade', shade: value });
  const look = (biome: BiomeCode) => store.project.settings.biomeLooks?.[biome];

  it('is one undo step that marks the document dirty, and Reset removes it as another', () => {
    const before = serializeProject(store.project);
    expect(shade(BiomeCode.Forest, -0.2)).toBe(true);
    expect(store.documentDirty()).toBe(true);
    expect(look(BiomeCode.Forest)).toEqual({ mode: 'built-in', shade: -0.2 });
    expect(shade(BiomeCode.Forest, -0.2)).toBe(false);
    expect(shade(BiomeCode.Forest, 0)).toBe(true);
    expect(look(BiomeCode.Forest)).toBeUndefined();
    store.undo();
    expect(look(BiomeCode.Forest)).toEqual({ mode: 'built-in', shade: -0.2 });
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
  });

  it('keeps the shade through Manual colour and restores it on Built-in', () => {
    shade(BiomeCode.Forest, -0.2);
    store.setBiomeLook(store.project, BiomeCode.Forest, { type: 'select', mode: 'manual' });
    expect(look(BiomeCode.Forest)).toMatchObject({ mode: 'manual', shade: -0.2 });
    expect(shade(BiomeCode.Forest, 0.1)).toBe(false);
    store.setBiomeLook(store.project, BiomeCode.Forest, { type: 'select', mode: 'built-in' });
    expect(look(BiomeCode.Forest)).toMatchObject({ mode: 'built-in', shade: -0.2 });
  });

  it('starts Manual colour at the shaded built-in colour', () => {
    shade(BiomeCode.Forest, -0.2);
    store.setBiomeLook(store.project, BiomeCode.Forest, { type: 'select', mode: 'manual' });
    const base = mapThemePalette(store.theme()).biomeColors[BiomeCode.Forest];
    const expected = '#' + [1, 3, 5]
      .map((i) => shadeChannel(parseInt(base.slice(i, i + 2), 16), -0.2).toString(16).padStart(2, '0'))
      .join('');
    expect(look(BiomeCode.Forest)).toMatchObject({ mode: 'manual', color: expected });
    expect(expected).not.toBe(base);
  });

  it('rejects invalid shades and None', () => {
    for (const value of [0.6, -0.55, 0.123, Number.NaN]) expect(shade(BiomeCode.Grass, value)).toBe(false);
    expect(shade(BiomeCode.None, 0.2)).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  // Shared by the tile cases: cached tiles keep the canvas registered by whichever case built them.
  const pixels = new WeakMap<HTMLCanvasElement, Uint8ClampedArray>();
  const fakeCanvas = () =>
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const canvas = this;
      return {
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (image: { data: Uint8ClampedArray }) => pixels.set(canvas, image.data),
      } as unknown as RenderingContext;
    } as typeof HTMLCanvasElement.prototype.getContext);

  it('prepares the shaded built-in tile pixels for drawing', async () => {
    fakeCanvas();
    const { loadShadedBiomeTextureTile } = await import('./biome-texture-tiles');
    const tile = await loadShadedBiomeTextureTile('coloured', 2, BiomeCode.Rocks, -0.45);
    expect(Array.from(pixels.get(tile)!)).toEqual(
      Array.from(buildShadedBiomeTextureTile(BiomeCode.Rocks, 'coloured', 2, -0.45).data),
    );
    expect(await loadShadedBiomeTextureTile('coloured', 2, BiomeCode.Rocks, -0.45)).toBe(tile);
    expect(await loadShadedBiomeTextureTile('coloured', 2, BiomeCode.Rocks, -0.4)).not.toBe(tile);
  });

  it('draws the shaded tile for a shaded Built-in look and the family tile for unshaded biomes', async () => {
    fakeCanvas();
    const project = createMapProject({ width: 128, height: 128 });
    project.settings.biomeTextures = true;
    project.settings.biomeLooks = {
      [BiomeCode.Rocks]: { mode: 'built-in', builtInVariant: 2, shade: -0.45 },
      [BiomeCode.Grass]: { mode: 'built-in', builtInVariant: 2 },
    };
    const { loadBiomeLooks } = await import('./biome-texture-drawing');
    const { loadBiomeTextureTiles } = await import('./biome-texture-tiles');
    const { tiles } = await loadBiomeLooks(project, 'coloured');
    expect(Array.from(pixels.get(tiles.get(BiomeCode.Rocks)!)!)).toEqual(
      Array.from(buildShadedBiomeTextureTile(BiomeCode.Rocks, 'coloured', 2, -0.45).data),
    );
    expect(tiles.get(BiomeCode.Grass)).toBe((await loadBiomeTextureTiles('coloured', 2)).get(BiomeCode.Grass));
  });
});

describe('Biome look Shade slider', () => {
  let fixture: ComponentFixture<BiomeLookProperties>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BiomeLookProperties],
      providers: [EditorStore, { provide: TEXTURE_MESSAGE_SINK, useValue: { showTextureMessage: vi.fn() } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    fixture = TestBed.createComponent(BiomeLookProperties);
    fixture.componentRef.setInput('biome', BiomeCode.Forest);
    root = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());

  const slider = () => root.querySelector<HTMLInputElement>('#biome-shade');
  const value = () => root.querySelector('.biome-shade-value')?.textContent?.trim();
  const reset = () => root.querySelector<HTMLButtonElement>('.biome-shade-reset')!;

  it('labels while dragging, commits on release and resets', () => {
    expect(slider()!.min).toBe('-50');
    expect(slider()!.max).toBe('50');
    expect(slider()!.step).toBe('5');
    expect(value()).toBe('0 %');
    expect(reset().disabled).toBe(true);
    slider()!.value = '-20';
    slider()!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(value()).toBe('\u221220 %');
    expect(slider()!.getAttribute('aria-valuetext')).toBe('\u221220 %');
    expect(store.project.settings.biomeLooks).toBeUndefined();
    slider()!.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(store.project.settings.biomeLooks?.[BiomeCode.Forest]).toEqual({ mode: 'built-in', shade: -0.2 });
    expect(reset().disabled).toBe(false);
    reset().click();
    fixture.detectChanges();
    expect(store.project.settings.biomeLooks).toBeUndefined();
    expect(value()).toBe('0 %');
  });

  it('is shown only for a Built-in look of a paintable biome', () => {
    store.setBiomeLook(store.project, BiomeCode.Forest, { type: 'select', mode: 'manual' });
    fixture.detectChanges();
    expect(slider()).toBeNull();
    fixture.componentRef.setInput('biome', BiomeCode.None);
    fixture.detectChanges();
    expect(slider()).toBeNull();
  });
});
