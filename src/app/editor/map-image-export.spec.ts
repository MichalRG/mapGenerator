import { TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../map/map-project';
import { EditorStore, type ExportDialogState, type ExportRunState } from './editor-store';
import { FileDownload } from './file-download';
import { MapImageExporter } from './map-image-export';
import { PngEncoder, snapshotProject } from './png-export';

/**
 * The export runner behind the Export dialog (P1 EXPORT X1, AC18 to AC22): pressing Export sets the
 * status to 'Exporting…' at once and lets one macrotask pass before it draws; it encodes the current
 * project with the remembered choices, downloads once under the right name, and reports the outcome in
 * the store (so closing the dialog cannot lose it). Every failure becomes 'Could not export image: ...'
 * and nothing is downloaded. The encoder and the download service are test doubles; no browser API is
 * assumed.
 */

interface EncodeCall {
  project: MapProject;
  options: { format?: unknown; scale?: unknown; quality?: unknown };
}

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

describe('MapImageExporter', () => {
  let store: EditorStore;
  let ex: ExportDialogState;
  let state: ExportRunState;
  let exporter: MapImageExporter;
  let encode: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;
  let encodeCalls: EncodeCall[];

  const callsOf = (): EncodeCall[] =>
    encode.mock.calls.map((c: unknown[]) => {
      const input = c[0] as MapProject | { snapshot: MapProject };
      return { project: 'snapshot' in input ? input.snapshot : input, options: (c[3] ?? {}) as EncodeCall['options'] };
    });

  beforeEach(() => {
    encode = vi.fn();
    download = vi.fn();
    encodeCalls = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: PngEncoder, useValue: { encode } },
        { provide: FileDownload, useValue: { download } },
      ],
    });
    exporter = TestBed.inject(MapImageExporter);
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    ex = store as unknown as ExportDialogState;
    state = store as unknown as ExportRunState;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const setChoices = (format: unknown, scale: unknown, quality?: unknown): void => {
    const setters = ex as unknown as {
      setExportFormat(i: unknown): void;
      setExportScale(i: unknown): void;
      setExportQuality(i: unknown): void;
    };
    setters.setExportFormat(format);
    setters.setExportScale(scale);
    if (quality !== undefined) setters.setExportQuality(quality);
  };

  describe('a successful export', () => {
    it('shows Exporting… at once, draws only after a macrotask, and encodes the project with the remembered choices', async () => {
      setChoices('jpeg', 2, 0.8);
      const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
      encode.mockResolvedValue(blob);
      store.selectTool('add-label');
      store.setLabelText('Export-start lettering');
      store.placeLabel({ x: 100, y: 80 });
      const atPress = snapshotProject(store.project);
      const finished = exporter.run(store);
      store.project.labels[0].text = 'Changed during the task yield';
      store.setLayerVisible('labels', false);

      // Synchronously after the press: the status is set, nothing is drawn yet.
      expect(state.exporting()).toBe(true);
      expect(state.exportStatus()).toBe('Exporting…');
      expect(encode).not.toHaveBeenCalled();
      for (let i = 0; i < 5; i++) await Promise.resolve();
      expect(encode).not.toHaveBeenCalled();

      await until(() => encode.mock.calls.length > 0, 'the encoder call');
      await finished;
      encodeCalls = callsOf();
      expect(encodeCalls.length).toBe(1);
      expect(encodeCalls[0].project).not.toBe(store.project);
      expect(encodeCalls[0].project).toEqual(atPress);
      expect(encodeCalls[0].options.format).toBe('jpeg');
      expect(encodeCalls[0].options.scale).toBe(2);
      expect(encodeCalls[0].options.quality as number).toBeCloseTo(0.8, 8);
    });

    it('downloads the blob once under the file name of the choices and reports the file name and the pixel size', async () => {
      store.project.settings.name = 'My Kingdom';
      setChoices('jpeg', 2, 0.8);
      const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
      encode.mockResolvedValue(blob);
      await exporter.run(store);
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][0]).toBe(blob);
      expect(download.mock.calls[0][1]).toBe('my-kingdom@2x.jpg');
      expect(state.exporting()).toBe(false);
      expect(state.exportStatus()).toBe('Exported my-kingdom@2x.jpg (512 × 384 px).');
    });

    it('uses the plain project name for a PNG at 1x and the @4x suffix for 4x', async () => {
      encode.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
      await exporter.run(store);
      expect(download.mock.calls[0][1]).toBe('untitled-map.png');
      expect(state.exportStatus()).toBe('Exported untitled-map.png (256 × 192 px).');
      expect(callsOf()[0].options.format).toBe('png');
      expect(callsOf()[0].options.scale).toBe(1);

      setChoices('png', 4);
      await exporter.run(store);
      expect(download.mock.calls[1][1]).toBe('untitled-map@4x.png');
      expect(state.exportStatus()).toBe('Exported untitled-map@4x.png (1024 × 768 px).');
    });

    it('starts nothing for a second press while an export is running, and downloads once', async () => {
      const held = deferred<Blob>();
      encode.mockReturnValue(held.promise);
      const first = exporter.run(store);
      const second = exporter.run(store);
      await until(() => encode.mock.calls.length > 0, 'the encoder call');
      await tick();
      await second;
      expect(encode).toHaveBeenCalledTimes(1);
      expect(state.exporting()).toBe(true);
      expect(state.exportStatus()).toBe('Exporting…');
      held.resolve(new Blob(['png'], { type: 'image/png' }));
      await first;
      expect(download).toHaveBeenCalledTimes(1);
      expect(state.exporting()).toBe(false);
    });

    it('keeps running and keeps the outcome in the store when the dialog is closed meanwhile', async () => {
      const held = deferred<Blob>();
      encode.mockReturnValue(held.promise);
      ex.openExportDialog();
      const finished = exporter.run(store);
      await until(() => encode.mock.calls.length > 0, 'the encoder call');
      ex.closeExportDialog();
      expect(state.exporting()).toBe(true);
      held.resolve(new Blob(['png'], { type: 'image/png' }));
      await finished;
      expect(download).toHaveBeenCalledTimes(1);
      ex.openExportDialog();
      expect(state.exporting()).toBe(false);
      expect(state.exportStatus()).toBe('Exported untitled-map.png (256 × 192 px).');
    });
  });

  describe('a failed export', () => {
    interface FailureCase {
      name: string;
      fail(): void;
      status: string;
      downloaded: boolean;
    }

    const cases: FailureCase[] = [
      {
        name: 'an encoder error without a final period',
        fail: () => encode.mockRejectedValue(new Error('the map is too large to encode')),
        status: 'Could not export image: the map is too large to encode.',
        downloaded: false,
      },
      {
        name: 'an encoder error that already ends with a period',
        fail: () => encode.mockRejectedValue(new Error('the icon Dragon could not be loaded.')),
        status: 'Could not export image: the icon Dragon could not be loaded.',
        downloaded: false,
      },
      {
        name: 'a blank error message',
        fail: () => encode.mockRejectedValue(new Error('   ')),
        status: 'Could not export image: unknown error.',
        downloaded: false,
      },
      {
        name: 'a rejection that is not an Error',
        fail: () => encode.mockRejectedValue('no memory'),
        status: 'Could not export image: no memory.',
        downloaded: false,
      },
      {
        name: 'an encoder that throws at once',
        fail: () =>
          encode.mockImplementation(() => {
            throw new Error('this browser cannot draw the image');
          }),
        status: 'Could not export image: this browser cannot draw the image.',
        downloaded: false,
      },
      {
        name: 'a download that fails',
        fail: () => {
          encode.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
          download.mockImplementation(() => {
            throw new Error('this browser cannot download files');
          });
        },
        status: 'Could not export image: this browser cannot download files.',
        downloaded: true,
      },
    ];

    it('reports every failure in the store as Could not export image, never rejects, and ends the running state', async () => {
      for (const c of cases) {
        encode.mockReset();
        download.mockReset();
        c.fail();
        await exporter.run(store);
        expect(state.exportStatus(), c.name).toBe(c.status);
        expect(state.exporting(), c.name).toBe(false);
        expect(download.mock.calls.length > 0, `${c.name}: download attempted`).toBe(c.downloaded);
      }
    });

    it('allows the next export after a failure and replaces the failure status', async () => {
      encode.mockRejectedValue(new Error('the map is too large to encode'));
      await exporter.run(store);
      expect(state.exportStatus()).toContain('Could not export image');
      encode.mockReset();
      encode.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
      await exporter.run(store);
      expect(state.exportStatus()).toBe('Exported untitled-map.png (256 × 192 px).');
      expect(download).toHaveBeenCalledTimes(1);
    });
  });
});
