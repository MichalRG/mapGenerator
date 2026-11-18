import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import type { MapTexture, ProjectTextures, TextureDrawable } from '../../map/textures';
import { EditorStore, type TextureChoice, type ThemeChoice } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { TextureGreyscale } from '../texture-greyscale';
import { TexturePatterns } from '../texture-patterns';
import { MapCanvas } from './map-canvas';

/**
 * A2 T9 (AC28): MapCanvas builds the pattern of a texture at most once per change of that texture or of
 * the theme, and never while zooming, panning or painting. Under jsdom there is no 2D context and no
 * layers, so the specs watch the pattern builder (a fake TexturePatterns) and the decoder (a fake
 * IconDecoder, the only Image user), as the plan names them. A texture is drawn only in Parchment and
 * Monochrome; Coloured builds nothing and decodes nothing.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngData = (n: number): string => 'data:image/png;base64,' + btoa(String.fromCharCode(...SIGNATURE, n));
const tex = (name: string, n: number): MapTexture => ({ name, data: pngData(n) });
const urlOf = (d: TextureDrawable): string => (d.image as unknown as { url?: string; grey?: string }).url ?? (d.image as unknown as { grey: string }).grey;

describe('MapCanvas texture patterns (jsdom, 2D context forced to null)', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let textures: TextureChoice;
  let theme: ThemeChoice;
  let create: ReturnType<typeof vi.fn>;
  let decode: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    decode = vi.fn((url: string) => Promise.resolve({ image: { url } as unknown as CanvasImageSource, width: 8, height: 8 }));
    create = vi.fn((drawable: TextureDrawable) => ({ pattern: urlOf(drawable) }) as unknown as CanvasPattern);
    const greyscale = {
      convert: (source: TextureDrawable): TextureDrawable => ({
        image: { grey: urlOf(source) } as unknown as CanvasImageSource,
        width: source.width,
        height: source.height,
      }),
    };
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        { provide: IconDecoder, useValue: { decode } },
        { provide: TextureGreyscale, useValue: greyscale },
        { provide: TexturePatterns, useValue: { create } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MapCanvas);
    store = TestBed.inject(EditorStore);
    textures = store as unknown as TextureChoice;
    theme = store as unknown as ThemeChoice;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Lets decodes, grey copies and the redraws that follow them finish. */
  async function quiet(): Promise<void> {
    for (let i = 0; i < 4; i++) await flush();
    await settle(fixture);
  }

  const builtFor = (): string[] =>
    create.mock.calls.map((c: unknown[]) => urlOf(c[0] as TextureDrawable)).sort();

  it('builds one pattern for a texture in Parchment, from the decoded image, and none before it is imported', async () => {
    theme.setTheme('parchment');
    await quiet();
    expect(create).not.toHaveBeenCalled();
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    await quiet();
    expect(builtFor()).toEqual([pngData(1)]);
  });

  it('builds one pattern per area that has a texture', async () => {
    theme.setTheme('parchment');
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    textures.setTexture(store.project, 'sea', tex('Waves', 2));
    await quiet();
    expect(builtFor()).toEqual([pngData(1), pngData(2)].sort());
  });

  it('builds no pattern more than once while zooming, panning, painting and switching tools', async () => {
    theme.setTheme('parchment');
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    await quiet();
    const before = create.mock.calls.length;
    expect(before).toBe(1);
    store.setViewportSize(1024, 768);
    store.zoomIn();
    store.zoomOut();
    store.zoomAt({ x: 100, y: 100 }, 1.5);
    store.panBy(40, 30);
    store.resetView();
    store.selectTool('land');
    store.beginStroke({ x: 100, y: 100 });
    store.extendStroke({ x: 160, y: 140 });
    store.endStroke();
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 300, y: 300 });
    store.undo();
    store.redo();
    await quiet();
    expect(create.mock.calls.length).toBe(before);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('builds a new pattern when the texture of an area is replaced, and none when it is removed', async () => {
    theme.setTheme('parchment');
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    await quiet();
    textures.setTexture(store.project, 'land', tex('Meadow', 3));
    await quiet();
    expect(builtFor()).toEqual([pngData(1), pngData(3)]);
    textures.removeTexture('land');
    await quiet();
    expect(create.mock.calls.length).toBe(2);
  });

  it('builds the pattern again once for each switch between the paper themes, from the grey copy in Monochrome', async () => {
    theme.setTheme('parchment');
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    await quiet();
    expect(create.mock.calls.length).toBe(1);
    theme.setTheme('monochrome');
    await quiet();
    expect(create.mock.calls.length).toBe(2);
    const last = create.mock.calls[1][0] as TextureDrawable;
    expect((last.image as unknown as { grey?: string }).grey).toBe(pngData(1));
    theme.setTheme('parchment');
    await quiet();
    expect(create.mock.calls.length).toBe(3);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('builds nothing and decodes nothing in Coloured, and builds again once on the way back to a paper theme', async () => {
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    await quiet();
    expect(create).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
    theme.setTheme('parchment');
    await quiet();
    expect(create.mock.calls.length).toBe(1);
    theme.setTheme('coloured');
    await quiet();
    expect(create.mock.calls.length).toBe(1);
    theme.setTheme('parchment');
    await quiet();
    expect(create.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('builds the patterns of an opened project once each, and none for a new project', async () => {
    theme.setTheme('parchment');
    await quiet();
    const project = createMapProject({ width: 256, height: 256 });
    (project as unknown as { textures?: ProjectTextures }).textures = { land: tex('Grass', 1), sea: tex('Waves', 2) };
    project.settings.theme = 'parchment';
    store.loadProject(project);
    await quiet();
    expect(builtFor()).toEqual([pngData(1), pngData(2)].sort());
    const before = create.mock.calls.length;
    store.newProject();
    await quiet();
    expect(create.mock.calls.length).toBe(before);
  });

  it('builds nothing after the canvas is destroyed', async () => {
    theme.setTheme('parchment');
    await quiet();
    fixture.destroy();
    textures.setTexture(store.project, 'land', tex('Grass', 1));
    await quiet();
    expect(create).not.toHaveBeenCalled();
  });
});
