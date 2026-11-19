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
 * P1 DEBT D2 (AC21, AC24): an Open that stops after it decoded images (a later asset or texture cannot be
 * decoded, a texture is too large, or a newer Open started) removes the icons and textures that it loaded
 * from the editor's caches before it returns, unless the current project uses the same data. A successful
 * Open leaves its images cached. Eviction is observed through the decoder's call count: a later load of
 * evicted data calls it again. Decoding is a fake IconDecoder (the only Image user); file reads use Blobs
 * whose text() is replaced on the instance. The Toolbar is mounted alone on a plain <div> host.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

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

describe('Toolbar Open evicts the images of an aborted Open (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let icons: IconImages;
  let textures: TextureImages;
  let decodeLog: string[];
  let failing: Set<string>;
  let sizes: Map<string, { width: number; height: number }>;
  let holdUrls: Map<string, Promise<void>>;

  beforeEach(async () => {
    decodeLog = [];
    failing = new Set();
    sizes = new Map();
    holdUrls = new Map();
    const decoder = {
      decode: vi.fn(async (url: string) => {
        decodeLog.push(url);
        await holdUrls.get(url);
        if (failing.has(url)) throw new Error('cannot decode');
        const size = sizes.get(url) ?? { width: 8, height: 8 };
        return { image: { url } as unknown as CanvasImageSource, ...size };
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
    await settle(fixture);
  });

  const decodesOf = (data: string): number => decodeLog.filter((url) => url === data).length;

  it('evicts the icons and the textures that were decoded when a texture is too large', async () => {
    const icon = iconOf(1);
    const land = textureOf(2);
    const sea = textureOf(3);
    sizes.set(sea.data, { width: 64, height: 1025 });
    const current = store.project;
    await toolbar.openFile(fileWithText(projectText([icon], { land, sea })));
    await settle(fixture);
    expect(store.project).toBe(current);
    expect(decodeLog).toEqual([icon.data, land.data, sea.data]);
    await icons.load(icon);
    await textures.decode(land);
    await textures.decode(sea);
    expect(decodesOf(icon.data)).toBe(2);
    expect(decodesOf(land.data)).toBe(2);
    expect(decodesOf(sea.data)).toBe(2);
  });

  it('evicts the icons that were decoded when a later icon cannot be decoded', async () => {
    const first = iconOf(4);
    const second = iconOf(5);
    failing.add(second.data);
    const current = store.project;
    await toolbar.openFile(fileWithText(projectText([first, second])));
    await settle(fixture);
    expect(store.project).toBe(current);
    expect(decodesOf(first.data)).toBe(1);
    await icons.load(first);
    expect(decodesOf(first.data)).toBe(2);
  });

  it('evicts the icons and the first texture when the second texture cannot be decoded', async () => {
    const icon = iconOf(6);
    const land = textureOf(7);
    const sea = textureOf(8);
    failing.add(sea.data);
    await toolbar.openFile(fileWithText(projectText([icon], { land, sea })));
    await settle(fixture);
    await icons.load(icon);
    await textures.decode(land);
    expect(decodesOf(icon.data)).toBe(2);
    expect(decodesOf(land.data)).toBe(2);
  });

  it('evicts the decoded images when a newer Open started while they were being decoded', async () => {
    const icon = iconOf(9);
    let release!: () => void;
    holdUrls.set(
      icon.data,
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    );
    const first = toolbar.openFile(fileWithText(projectText([icon])));
    await flush();
    expect(decodesOf(icon.data)).toBe(1);
    await toolbar.openFile(fileWithText(projectText([])));
    await settle(fixture);
    expect(store.project.settings.name).toBe('Loaded map');
    expect(store.project.assets).toBeUndefined();
    release();
    await first;
    await settle(fixture);
    expect(store.project.assets).toBeUndefined();
    holdUrls.clear();
    await icons.load(icon);
    expect(decodesOf(icon.data)).toBe(2);
  });

  it('keeps an image that the current project still uses when an Open is aborted', async () => {
    const icon = iconOf(10);
    const land = textureOf(11);
    const choice = store as unknown as IconChoice & TextureChoice;
    expect(choice.addIcons(store.project, [{ name: icon.name, data: icon.data }]).length).toBe(1);
    expect(choice.setTexture(store.project, 'land', land)).toBe(true);
    sizes.set(land.data, { width: 2000, height: 64 });
    const current = store.project;
    await toolbar.openFile(fileWithText(projectText([icon], { land })));
    await settle(fixture);
    expect(store.project).toBe(current);
    expect(decodesOf(icon.data)).toBe(1);
    expect(decodesOf(land.data)).toBe(1);
    await icons.load({ id: 'probe', name: 'probe', data: icon.data });
    await textures.decode(land);
    expect(decodesOf(icon.data)).toBe(1);
    expect(decodesOf(land.data)).toBe(1);
  });

  it('keeps the icons and the textures of a successful Open cached', async () => {
    const icon = iconOf(12);
    const land = textureOf(13);
    await toolbar.openFile(fileWithText(projectText([icon], { land })));
    await settle(fixture);
    expect(store.project.assets).toEqual([icon]);
    expect(decodeLog).toEqual([icon.data, land.data]);
    await icons.load(icon);
    await textures.decode(land);
    expect(icons.icon(icon)).not.toBeNull();
    expect(decodeLog).toEqual([icon.data, land.data]);
  });
});
