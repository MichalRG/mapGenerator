import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { ProjectTextures } from '../../map/textures';
import { EditorStore, type IconChoice, type TextureChoice } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { IconImages } from '../icon-images';
import { TextureImages } from '../texture-images';
import { Toolbar } from './toolbar';

/**
 * P1 DEBT D2b (AC5 to AC7): an Open whose store.loadProject throws synchronously counts as aborted. The
 * project is not replaced, the menu-bar message shows the failure, and the icons and textures that this
 * Open decoded leave the caches at once, unless the current project uses the same data. Eviction is
 * observed through the decoder's call count: a later load of evicted data calls it again. The throw is
 * forced with vi.spyOn(store, 'loadProject') and restored afterwards. Decoding is a fake IconDecoder (the
 * only Image user); file reads use Blobs whose text() is replaced on the instance. The Toolbar is mounted
 * alone on a plain <div> host.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));
const iconOf = (n: number): { id: string; name: string; data: string } => ({ id: `icon-${n}`, name: `Icon ${n}`, data: pngData(n) });
const textureOf = (n: number): { name: string; data: string } => ({ name: `Tex ${n}`, data: pngData(n) });

function projectText(icons: readonly { id: string; name: string; data: string }[], textures?: ProjectTextures): string {
  const project = createMapProject({ width: 1000, height: 600 });
  project.settings.name = 'Loaded map';
  if (icons.length > 0) project.assets = [...icons];
  if (textures) (project as unknown as { textures?: ProjectTextures }).textures = textures;
  return serializeProject(project);
}

function fileWithText(content: string): Blob {
  const file = new Blob(['placeholder']);
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content), configurable: true });
  Object.defineProperty(file, 'size', { value: content.length, configurable: true });
  return file;
}

describe('Toolbar Open whose project fails to load (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let icons: IconImages;
  let textures: TextureImages;
  let decodeLog: string[];
  let loadSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    decodeLog = [];
    const decoder = {
      decode: vi.fn(async (url: string) => {
        decodeLog.push(url);
        return { image: { url } as unknown as CanvasImageSource, width: 8, height: 8 };
      }),
    };
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore, { provide: IconDecoder, useValue: decoder }],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    icons = TestBed.inject(IconImages);
    textures = TestBed.inject(TextureImages);
    loadSpy = vi.spyOn(store, 'loadProject').mockImplementation(() => {
      throw new Error('boom');
    });
    await settle(fixture);
  });

  afterEach(() => {
    loadSpy.mockRestore();
  });

  const decodesOf = (data: string): number => decodeLog.filter((url) => url === data).length;

  it('evicts the icon and the texture that the Open decoded when the project fails to load', async () => {
    const icon = iconOf(1);
    const land = textureOf(2);
    const current = store.project;
    await toolbar.openFile(fileWithText(projectText([icon], { land })));
    await settle(fixture);
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(store.project).toBe(current);
    expect(decodesOf(icon.data)).toBe(1);
    expect(decodesOf(land.data)).toBe(1);
    await icons.load(icon);
    await textures.decode(land);
    expect(decodesOf(icon.data)).toBe(2);
    expect(decodesOf(land.data)).toBe(2);
  });

  it('keeps an icon and a texture that the current project uses when the project fails to load', async () => {
    const icon = iconOf(3);
    const land = textureOf(4);
    const choice = store as unknown as IconChoice & TextureChoice;
    expect(choice.addIcons(store.project, [{ name: icon.name, data: icon.data }]).length).toBe(1);
    expect(choice.setTexture(store.project, 'land', land)).toBe(true);
    const current = store.project;
    await toolbar.openFile(fileWithText(projectText([icon], { land })));
    await settle(fixture);
    expect(loadSpy).toHaveBeenCalledTimes(1);
    expect(store.project).toBe(current);
    expect(decodesOf(icon.data)).toBe(1);
    expect(decodesOf(land.data)).toBe(1);
    await icons.load({ id: 'probe', name: 'probe', data: icon.data });
    await textures.decode(land);
    expect(decodesOf(icon.data)).toBe(1);
    expect(decodesOf(land.data)).toBe(1);
  });

  it('shows the failure of the project load in the menu-bar alert', async () => {
    const icon = iconOf(5);
    await toolbar.openFile(fileWithText(projectText([icon])));
    await settle(fixture);
    expect(loadSpy).toHaveBeenCalledTimes(1);
    const alerts = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="alert"]'));
    expect(alerts.length).toBe(1);
    expect((alerts[0].textContent ?? '').trim()).toBe('Could not open file: boom.');
  });
});
