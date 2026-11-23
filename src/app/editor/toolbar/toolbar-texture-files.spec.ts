import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import { createMapProject, type MapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import type { MapTexture, ProjectTextures } from '../../map/textures';
import { EditorStore, type TextureChoice } from '../editor-store';
import { FileDownload } from '../file-download';
import { IconDecoder } from '../icon-decoder';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

/**
 * A2 T8 (AC19, AC29): Open with textures decodes every texture before loading, land then sea, and
 * rejects the file with a located message when one cannot be decoded or is too large; Export PNG hands
 * the editor's texture source to the encoder as the third argument. Decoding is a fake IconDecoder (the
 * only Image user); file reads use Blobs whose text() is replaced on the instance.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
async function completeNew(fixture: ComponentFixture<unknown>, dirty: boolean): Promise<void> {
  await settle(fixture);
  const root = fixture.nativeElement as HTMLElement;
  const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
  expect(dialog, 'New size picker').not.toBeNull();
  const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
    .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(b.textContent?.trim() ?? '') && !b.disabled);
  expect(create).toBeDefined();
  create!.click();
  await settle(fixture);
  if (dirty) {
    const discard = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'))
      .find((b) => /^(?:Discard|Replace)\b/i.test(b.textContent?.trim() ?? '') && !b.disabled);
    expect(discard).toBeDefined();
    discard!.click();
    await settle(fixture);
  }
}
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));
const tex = (name: string, n: number): MapTexture => ({ name, data: pngData(n) });

function projectText(textures: ProjectTextures | undefined, icon?: { id: string; name: string; data: string }): string {
  const project = createMapProject({ width: 1000, height: 600 });
  project.settings.name = 'Loaded map';
  if (textures) (project as unknown as { textures?: ProjectTextures }).textures = textures;
  if (icon) project.assets = [icon];
  return serializeProject(project);
}

function fileWithText(content: string): Blob {
  const file = new Blob(['placeholder']);
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content), configurable: true });
  Object.defineProperty(file, 'size', { value: content.length, configurable: true });
  return file;
}

describe('Toolbar Open and Export PNG with textures (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let choice: TextureChoice;
  let root: HTMLElement;
  let encodeSpy: Mock<(project: MapProject, icons?: unknown, textures?: unknown) => Promise<Blob>>;
  let downloadSpy: Mock<(blob: Blob, fileName: string) => void>;
  let decodeLog: string[];
  let failing: Set<string>;
  let sizes: Map<string, { width: number; height: number }>;
  let gate: Promise<void>;
  let openGate: () => void;
  let replaced: MapProject[];

  beforeEach(async () => {
    decodeLog = [];
    failing = new Set();
    sizes = new Map();
    gate = Promise.resolve();
    openGate = () => undefined;
    const decoder = {
      decode: vi.fn(async (url: string) => {
        decodeLog.push(url);
        await gate;
        if (failing.has(url)) throw new Error('cannot decode');
        const size = sizes.get(url) ?? { width: 8, height: 8 };
        return { image: { url } as unknown as CanvasImageSource, ...size };
      }),
    };
    encodeSpy = vi.fn<(project: MapProject, icons?: unknown, textures?: unknown) => Promise<Blob>>(() =>
      Promise.resolve(new Blob(['png'])),
    );
    downloadSpy = vi.fn<(blob: Blob, fileName: string) => void>();
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: IconDecoder, useValue: decoder },
        { provide: FileDownload, useValue: { download: downloadSpy } },
        { provide: PngEncoder, useValue: { encode: encodeSpy } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    choice = store as unknown as TextureChoice;
    root = fixture.nativeElement as HTMLElement;
    replaced = [];
    store.projectReplaced.subscribe((p) => replaced.push(p));
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const alerts = (): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('[role="alert"]'));
  const button = (label: string): HTMLButtonElement => {
    const found = Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar button')).filter((b) => text(b) === label);
    expect(found.length, `exactly one ${label} button`).toBe(1);
    return found[0];
  };

  describe('Open', () => {
    it('loads a file with textures after decoding each one, land first, and shows its textures', async () => {
      const land = tex('Grass', 1);
      const sea = tex('Waves', 2);
      await toolbar.openFile(fileWithText(projectText({ land, sea })));
      await settle(fixture);
      expect(alerts()).toEqual([]);
      expect(decodeLog).toEqual([land.data, sea.data]);
      expect(choice.textures()).toEqual({ land, sea });
      expect(store.project.settings.name).toBe('Loaded map');
    });

    it('decodes only the textures that the file holds', async () => {
      const sea = tex('Waves', 2);
      await toolbar.openFile(fileWithText(projectText({ sea })));
      await settle(fixture);
      expect(decodeLog).toEqual([sea.data]);
      expect(choice.textures()).toEqual({ sea });
    });

    it('replaces the textures of the current project with exactly those of the file', async () => {
      choice.setTexture(store.project, 'land', tex('Old', 9));
      choice.setTexture(store.project, 'sea', tex('OldSea', 8));
      await toolbar.openFile(fileWithText(projectText({ land: tex('Grass', 1) })));
      await settle(fixture);
      expect(choice.textures()).toEqual({ land: tex('Grass', 1) });
    });

    it('opens a file without textures with no textures and decodes nothing', async () => {
      choice.setTexture(store.project, 'land', tex('Old', 9));
      await toolbar.openFile(fileWithText(projectText(undefined)));
      await flush();
      await settle(fixture);
      expect(choice.textures()).toEqual({});
      expect('textures' in store.project).toBe(false);
      expect(decodeLog).toEqual([]);
    });

    it('decodes the icons and the textures of one file', async () => {
      const icon = { id: 'icon-1', name: 'Dragon', data: pngData(5) };
      await toolbar.openFile(fileWithText(projectText({ land: tex('Grass', 1) }, icon)));
      await settle(fixture);
      expect([...decodeLog].sort()).toEqual([icon.data, tex('Grass', 1).data].sort());
      expect(choice.textures()).toEqual({ land: tex('Grass', 1) });
      expect(store.project.assets).toEqual([icon]);
    });

    it('rejects the file and changes nothing when a texture cannot be decoded, naming its area', async () => {
      for (const [area, textures] of [
        ['land', { land: tex('Grass', 1), sea: tex('Waves', 2) }],
        ['sea', { land: tex('Grass', 3), sea: tex('Waves', 4) }],
      ] as const) {
        failing.clear();
        failing.add(textures[area].data);
        const current = store.project;
        choice.setTexture(current, 'land', tex('Old', 9));
        replaced.length = 0;
        await toolbar.openFile(fileWithText(projectText(textures)));
        await settle(fixture);
        expect(alerts().length, area).toBe(1);
        expect(text(alerts()[0]), area).toBe(`Could not open file: textures.${area} could not be decoded as an image.`);
        expect(store.project, area).toBe(current);
        expect(replaced, area).toEqual([]);
        expect(choice.textures(), area).toEqual({ land: tex('Old', 9) });
      }
    });

    it('rejects the file when a decoded texture is wider or higher than 1024 pixels, naming its area', async () => {
      const land = tex('Grass', 1);
      const sea = tex('Waves', 2);
      sizes.set(sea.data, { width: 64, height: 1025 });
      const current = store.project;
      await toolbar.openFile(fileWithText(projectText({ land, sea })));
      await settle(fixture);
      expect(alerts().length).toBe(1);
      expect(text(alerts()[0])).toBe('Could not open file: textures.sea must be 1 to 1024 pixels wide and high.');
      expect(store.project).toBe(current);
      expect(choice.textures()).toEqual({});
      expect(replaced).toEqual([]);
    });

    it('accepts a texture of exactly 1024 x 1024 pixels', async () => {
      const land = tex('Grass', 1);
      sizes.set(land.data, { width: 1024, height: 1024 });
      await toolbar.openFile(fileWithText(projectText({ land })));
      await settle(fixture);
      expect(alerts()).toEqual([]);
      expect(choice.textures()).toEqual({ land });
    });

    it('discards a file whose textures finish decoding after New', async () => {
      gate = new Promise<void>((resolve) => {
        openGate = resolve;
      });
      const pending = toolbar.openFile(fileWithText(projectText({ land: tex('Grass', 1) })));
      await flush();
      expect(decodeLog.length).toBe(1);
      button('New').click();
      await completeNew(fixture, store.documentDirty());
      await settle(fixture);
      const fresh = store.project;
      openGate();
      await pending;
      await settle(fixture);
      expect(store.project).toBe(fresh);
      expect(choice.textures()).toEqual({});
      expect(alerts()).toEqual([]);
    });
  });

  describe('Export PNG', () => {
    it('passes the project first, the icon source second and a texture source that can load textures third', async () => {
      choice.setTexture(store.project, 'land', tex('Grass', 1));
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(encodeSpy).toHaveBeenCalledTimes(1);
      expect(encodeSpy.mock.calls[0][0]).toBe(store.project);
      const icons = encodeSpy.mock.calls[0][1] as { load?: unknown } | undefined;
      expect(typeof icons?.load).toBe('function');
      const textures = encodeSpy.mock.calls[0][2] as { load?: unknown } | undefined;
      expect(typeof textures?.load).toBe('function');
      expect(downloadSpy).toHaveBeenCalledTimes(1);
    });

    it('shows an encoder failure about a texture in the menu-bar alert and starts no download', async () => {
      choice.setTexture(store.project, 'sea', tex('Waves', 2));
      encodeSpy.mockRejectedValueOnce(new Error('the sea texture could not be drawn'));
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(alerts().length).toBe(1);
      expect(text(alerts()[0])).toBe('Could not export PNG: the sea texture could not be drawn.');
      expect(downloadSpy).not.toHaveBeenCalled();
    });
  });
});
