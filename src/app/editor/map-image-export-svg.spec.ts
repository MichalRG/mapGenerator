import { TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../map/map-project';
import { EditorStore, type ExportDialogState, type ExportRunState } from './editor-store';
import { FileDownload } from './file-download';
import { MapImageExporter } from './map-image-export';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

/**
 * The export runner for the SVG format (P1 EXPORT X3, AC8, AC9, AC10): with SVG chosen the runner shows
 * 'Exporting…' at once, lets one macrotask pass, encodes a snapshot of the project taken at the press with
 * the SVG encoder, downloads one image/svg+xml blob under the .svg name and reports the map size. It
 * never reaches the PNG or the tile encoder, whatever scale or layout the store remembers. Failures become
 * 'Could not export image: <reason>.' and nothing is downloaded. The three encoders and the download
 * service are test doubles; no browser API is assumed.
 */

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function until(condition: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await tick();
  }
  throw new Error(`timed out waiting for ${label}`);
}

interface ChoiceSetters {
  setExportFormat(input: unknown): void;
  setExportScale(input: unknown): void;
  setExportLayout(input: unknown): void;
  setExportQuality(input: unknown): void;
}

interface TiledRunShape {
  readonly exportTiled: () => boolean;
}

const svgBlob = (): Blob => new Blob(['<svg/>'], { type: 'image/svg+xml' });

describe('MapImageExporter with SVG', () => {
  let store: EditorStore;
  let ex: ExportDialogState;
  let state: ExportRunState;
  let exporter: MapImageExporter;
  let svgEncode: ReturnType<typeof vi.fn>;
  let pngEncode: ReturnType<typeof vi.fn>;
  let prepareSnapshot: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    svgEncode = vi.fn();
    pngEncode = vi.fn();
    prepareSnapshot = vi.fn();
    download = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: SvgEncoder, useValue: { encode: svgEncode } },
        { provide: PngEncoder, useValue: { encode: pngEncode } },
        { provide: TileEncoder, useValue: { prepareSnapshot } },
        { provide: FileDownload, useValue: { download } },
      ],
    });
    exporter = TestBed.inject(MapImageExporter);
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    ex = store as unknown as ExportDialogState;
    state = store as unknown as ExportRunState;
    (store as unknown as ChoiceSetters).setExportFormat('svg');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('a successful export', () => {
    it('shows Exporting… at once, draws only after a macrotask, and encodes the project as it was at the press', async () => {
      store.project.settings.name = 'Alpha';
      svgEncode.mockResolvedValue(svgBlob());
      const finished = exporter.run(store);

      expect(state.exporting()).toBe(true);
      expect(state.exportStatus()).toBe('Exporting…');
      expect(svgEncode).not.toHaveBeenCalled();
      for (let i = 0; i < 5; i++) await Promise.resolve();
      expect(svgEncode).not.toHaveBeenCalled();

      // An edit between the press and the drawing is not part of the picture.
      store.project.settings.name = 'Beta';
      await until(() => svgEncode.mock.calls.length > 0, 'the SVG encoder call');
      await finished;

      expect(svgEncode).toHaveBeenCalledTimes(1);
      const [project, icons, textures] = svgEncode.mock.calls[0] as [MapProject, { load?: unknown }, { load?: unknown }];
      expect(project.settings.name).toBe('Alpha');
      expect(project.width).toBe(256);
      expect(project.height).toBe(192);
      expect(typeof icons.load).toBe('function');
      expect(typeof textures.load).toBe('function');
    });

    it('downloads one image/svg+xml blob under the .svg name and reports the file name and the map size', async () => {
      store.project.settings.name = 'My Kingdom';
      svgEncode.mockResolvedValue(svgBlob());
      await exporter.run(store);
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][0]).toBeInstanceOf(Blob);
      expect((download.mock.calls[0][0] as Blob).type).toBe('image/svg+xml');
      expect(download.mock.calls[0][1]).toBe('my-kingdom.svg');
      expect(state.exporting()).toBe(false);
      expect(state.exportStatus()).toBe('Exported my-kingdom.svg (256 × 192 px).');
    });

    it('names an unnamed map untitled-map.svg', async () => {
      svgEncode.mockResolvedValue(svgBlob());
      await exporter.run(store);
      expect(download.mock.calls[0][1]).toBe('untitled-map.svg');
      expect(state.exportStatus()).toBe('Exported untitled-map.svg (256 × 192 px).');
    });

    it('ignores a remembered 8x, Tiles layout and JPEG quality: no PNG, tile or progress call, and the map size in the status', async () => {
      const s = store as unknown as ChoiceSetters;
      s.setExportFormat('jpeg');
      s.setExportLayout('tiles');
      s.setExportScale(8);
      s.setExportQuality(0.6);
      s.setExportFormat('svg');
      const begin = vi.spyOn(store, 'beginTiledExport');
      const progress = vi.spyOn(store, 'reportExportProgress');
      const held = deferred<Blob>();
      svgEncode.mockReturnValue(held.promise);

      const finished = exporter.run(store);
      await until(() => svgEncode.mock.calls.length > 0, 'the SVG encoder call');
      // Mid-run: a plain export, not a tiled one.
      expect(state.exporting()).toBe(true);
      expect((store as unknown as TiledRunShape).exportTiled()).toBe(false);
      expect(state.exportStatus()).toBe('Exporting…');
      held.resolve(svgBlob());
      await finished;

      expect(svgEncode).toHaveBeenCalledTimes(1);
      expect(pngEncode).not.toHaveBeenCalled();
      expect(prepareSnapshot).not.toHaveBeenCalled();
      expect(begin).not.toHaveBeenCalled();
      expect(progress).not.toHaveBeenCalled();
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][1]).toBe('untitled-map.svg');
      expect(state.exportStatus()).toBe('Exported untitled-map.svg (256 × 192 px).');
    });

    it('starts no second SVG export for a second press while one is running, and downloads once', async () => {
      const held = deferred<Blob>();
      svgEncode.mockReturnValue(held.promise);
      const first = exporter.run(store);
      const second = exporter.run(store);
      await until(() => svgEncode.mock.calls.length > 0, 'the SVG encoder call');
      await tick();
      await second;
      expect(svgEncode).toHaveBeenCalledTimes(1);
      expect(state.exporting()).toBe(true);
      held.resolve(svgBlob());
      await first;
      expect(svgEncode).toHaveBeenCalledTimes(1);
      expect(download).toHaveBeenCalledTimes(1);
      expect(state.exporting()).toBe(false);
    });

    it('keeps the SVG export running and its outcome in the store when the dialog is closed meanwhile', async () => {
      const held = deferred<Blob>();
      svgEncode.mockReturnValue(held.promise);
      ex.openExportDialog();
      const finished = exporter.run(store);
      await until(() => svgEncode.mock.calls.length > 0, 'the SVG encoder call');
      ex.closeExportDialog();
      expect(state.exporting()).toBe(true);
      held.resolve(svgBlob());
      await finished;
      expect(download).toHaveBeenCalledTimes(1);
      ex.openExportDialog();
      expect(state.exporting()).toBe(false);
      expect(state.exportStatus()).toBe('Exported untitled-map.svg (256 × 192 px).');
    });
  });

  describe('a failed export', () => {
    it('reports an encoder failure as Could not export image, never rejects, downloads nothing and ends the running state', async () => {
      svgEncode.mockRejectedValue(new Error('the SVG would be larger than 16 MiB'));
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Could not export image: the SVG would be larger than 16 MiB.');
      expect(state.exporting()).toBe(false);
      expect(download).not.toHaveBeenCalled();
      expect(pngEncode).not.toHaveBeenCalled();
    });

    it('formats the other kinds of failure like the image export does', async () => {
      interface FailureCase {
        name: string;
        fail(): void;
        status: string;
        downloaded: boolean;
      }
      const cases: FailureCase[] = [
        { name: 'a blank message', fail: () => svgEncode.mockRejectedValue(new Error('   ')), status: 'Could not export image: unknown error.', downloaded: false },
        { name: 'a rejection that is not an Error', fail: () => svgEncode.mockRejectedValue('no memory'), status: 'Could not export image: no memory.', downloaded: false },
        {
          name: 'an encoder that throws at once',
          fail: () =>
            svgEncode.mockImplementation(() => {
              throw new Error('this browser cannot draw the image');
            }),
          status: 'Could not export image: this browser cannot draw the image.',
          downloaded: false,
        },
        {
          name: 'a download that fails',
          fail: () => {
            svgEncode.mockResolvedValue(svgBlob());
            download.mockImplementation(() => {
              throw new Error('this browser cannot download files');
            });
          },
          status: 'Could not export image: this browser cannot download files.',
          downloaded: true,
        },
      ];
      for (const c of cases) {
        svgEncode.mockReset();
        download.mockReset();
        c.fail();
        await exporter.run(store);
        expect(state.exportStatus(), c.name).toBe(c.status);
        expect(state.exporting(), c.name).toBe(false);
        expect(download.mock.calls.length > 0, `${c.name}: download attempted`).toBe(c.downloaded);
      }
    });

    it('allows the next SVG export after a failure and replaces the failure status', async () => {
      svgEncode.mockRejectedValueOnce(new Error('boom'));
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Could not export image: boom.');
      svgEncode.mockResolvedValue(svgBlob());
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Exported untitled-map.svg (256 × 192 px).');
      expect(download).toHaveBeenCalledTimes(1);
    });
  });
});
