import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';
import type { MapAsset } from '../../map/assets';
import { createMapProject, type MapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../../map/symbols';
import { EditorStore, type IconChoice } from '../editor-store';
import { FileDownload } from '../file-download';
import { IconDecoder } from '../icon-decoder';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

/**
 * A1 T12 (AC19, AC22, AC23): Open with icons decodes every icon before loading and rejects the file
 * when one cannot be decoded; Export PNG hands the editor's icon source to the encoder. Decoding is a
 * fake IconDecoder; file reads use Blobs whose text() is replaced on the instance.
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
const asset = (id: string, name: string, n: number): MapAsset => ({ id, name, data: pngData(n) });
const custom = (id: string, x: number, y: number): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset: id, x, y, scale: 1 }) as unknown as PlacedSymbol;

function projectText(assets: MapAsset[], symbols: PlacedSymbol[] = []): string {
  const project = createMapProject({ width: 1000, height: 600 });
  project.settings.name = 'Loaded map';
  if (assets.length > 0) (project as unknown as { assets: MapAsset[] }).assets = assets;
  project.symbols.push(...symbols);
  return serializeProject(project);
}

function fileWithText(content: string): Blob {
  const file = new Blob(['placeholder']);
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(content), configurable: true });
  Object.defineProperty(file, 'size', { value: content.length, configurable: true });
  return file;
}

describe('Toolbar Open and Export PNG with icons (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let choice: IconChoice;
  let root: HTMLElement;
  let encodeSpy: Mock<(project: MapProject, icons?: unknown) => Promise<Blob>>;
  let downloadSpy: Mock<(blob: Blob, fileName: string) => void>;
  let decodeLog: string[];
  let failing: Set<string>;
  let gate: Promise<void>;
  let openGate: () => void;
  let replaced: MapProject[];

  beforeEach(async () => {
    decodeLog = [];
    failing = new Set();
    gate = Promise.resolve();
    openGate = () => undefined;
    const decoder = {
      decode: vi.fn(async (url: string) => {
        decodeLog.push(url);
        await gate;
        if (failing.has(url)) throw new Error('cannot decode');
        return { image: { url } as unknown as CanvasImageSource, width: 8, height: 8 };
      }),
    };
    encodeSpy = vi.fn<(project: MapProject, icons?: unknown) => Promise<Blob>>(() => Promise.resolve(new Blob(['png'])));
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
    choice = store as unknown as IconChoice;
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
  const slotOf = (p: MapProject): MapAsset[] | undefined => (p as unknown as { assets?: MapAsset[] }).assets;

  describe('Open', () => {
    it('loads a file with icons after decoding every icon, and shows its icons', async () => {
      const icons = [asset('icon-1', 'Dragon', 1), asset('icon-2', 'Tree', 2)];
      await toolbar.openFile(fileWithText(projectText(icons, [custom('icon-2', 100, 100)])));
      await settle(fixture);
      expect(alerts()).toEqual([]);
      expect(decodeLog).toEqual(icons.map((a: MapAsset) => a.data));
      expect(slotOf(store.project)).toEqual(icons);
      expect(choice.icons()).toEqual(icons);
      expect(store.project.symbols).toEqual([custom('icon-2', 100, 100)]);
      expect(store.project.settings.name).toBe('Loaded map');
    });

    it('replaces the icons of the current project and clears the active icon', async () => {
      choice.addIcons(store.project, [{ name: 'Old', data: pngData(9) }]);
      expect(choice.activeIconId()).toBe('icon-1');
      const opened = [asset('icon-1', 'Dragon', 1)];
      await toolbar.openFile(fileWithText(projectText(opened)));
      await settle(fixture);
      expect(choice.icons()).toEqual(opened);
      expect(choice.activeIconId()).toBeNull();
    });

    it('opens a file without icons with no icons in the project', async () => {
      choice.addIcons(store.project, [{ name: 'Old', data: pngData(9) }]);
      await toolbar.openFile(fileWithText(projectText([])));
      await flush();
      await settle(fixture);
      expect(choice.icons()).toEqual([]);
      expect('assets' in store.project).toBe(false);
      expect(decodeLog).toEqual([]);
    });

    it('rejects the file and changes nothing when an icon cannot be decoded', async () => {
      const icons = [asset('icon-1', 'Dragon', 1), asset('icon-2', 'Tree', 2)];
      failing.add(icons[1].data);
      const current = store.project;
      choice.addIcons(current, [{ name: 'Old', data: pngData(9) }]);
      await toolbar.openFile(fileWithText(projectText(icons)));
      await settle(fixture);
      expect(alerts().length).toBe(1);
      expect(text(alerts()[0])).toBe('Could not open file: assets[1] could not be decoded as an image.');
      expect(store.project).toBe(current);
      expect(replaced).toEqual([]);
      expect(choice.icons().map((a: MapAsset) => a.name)).toEqual(['Old']);
    });

    it('discards a file whose icons finish decoding after New', async () => {
      gate = new Promise<void>((resolve) => {
        openGate = resolve;
      });
      const pending = toolbar.openFile(fileWithText(projectText([asset('icon-1', 'Dragon', 1)])));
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
      expect(choice.icons()).toEqual([]);
      expect(alerts()).toEqual([]);
    });
  });

  describe('Export PNG', () => {
    it('passes the project first and an icon source that can load icons second', async () => {
      choice.addIcons(store.project, [{ name: 'Dragon', data: pngData(1) }]);
      button('Export PNG').click();
      await flush();
      await settle(fixture);
      expect(encodeSpy).toHaveBeenCalledTimes(1);
      expect(encodeSpy.mock.calls[0][0]).toBe(store.project);
      const source = encodeSpy.mock.calls[0][1] as { load?: unknown } | undefined;
      expect(typeof source?.load).toBe('function');
      expect(downloadSpy).toHaveBeenCalledTimes(1);
    });
  });
});
