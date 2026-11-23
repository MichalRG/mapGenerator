import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { type DesktopApi, type DesktopDocumentState, type DesktopFileRef } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import { MapImageExporter } from '../map-image-export';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TileEncoder, type TiledExportOptions } from '../tile-encoder';
import { Toolbar } from '../toolbar/toolbar';
import { DetailMapDialog } from '../detail-map/detail-map-dialog';
import { DETAIL_BUILD_CLIENT } from '../detail-map/detail-build-client';
import { type DetailBuildRequest } from '../detail-map/detail-build-protocol';
import { MapEditor } from './map-editor';
import { createMapProject, type MapProject } from '../../map/map-project';
import { buildDetailProject } from '../../map/detail-project';
import { serializeProject, projectFileName } from '../../map/project-file';
import { exportFileName } from '../../map/export-options';
import { svgExportFileName } from '../../map/svg-export';
import { tileArchiveName, tileGrid } from '../../map/export-tiles';

interface Dk1DeliveryPending {
  promise: Promise<unknown>;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

function holdDelivery(): Dk1DeliveryPending {
  let resolve!: (value: unknown) => void, reject!: (error: unknown) => void;
  const promise = new Promise<unknown>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

interface Dk1DeliverySaving {
  saveDesktop(saveAs?: boolean): Promise<string>;
}

describe('DK1 native export and detail delivery', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let toolbar: Toolbar;
  let state: DesktopDocumentState;
  let api: ReturnType<typeof makeApi>;
  const worldRef = 'native-world' as DesktopFileRef;
  const detailRef = 'native-detail' as DesktopFileRef;

  function makeApi() {
    return {
      openProject: vi.fn<() => Promise<unknown>>(),
      writeProject: vi.fn<(...args: unknown[]) => Promise<unknown>>(async (...args) =>
        ({ status: 'saved', file: args[2] ?? detailRef })),
      writeExport: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ status: 'saved' })),
      releaseFile: vi.fn(), onMenuCommand: vi.fn(() => vi.fn()), onCloseRequest: vi.fn(() => vi.fn()),
      setDocumentState: vi.fn(), editText: vi.fn(), ready: vi.fn(),
      requestCloseDecision: vi.fn(async () => 'cancel'), completeClose: vi.fn(),
    };
  }

  async function until(predicate: () => boolean): Promise<void> {
    for (let i = 0; i < 80; i++) {
      fixture.detectChanges();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('DK1 expected native delivery or dialog did not appear');
  }

  beforeEach(async () => {
    const NativeBlob = Blob;
    class Dk1DeliveryBlob extends NativeBlob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('DK1 delivery Blob could not be read'));
          reader.readAsArrayBuffer(this);
        });
      }
      override async text(): Promise<string> {
        return new TextDecoder().decode(await this.arrayBuffer());
      }
    }
    vi.stubGlobal('Blob', Dk1DeliveryBlob);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    api = makeApi();
    vi.stubGlobal('mapGeneratorDesktop', api as unknown as DesktopApi);
    const encode = vi.fn(async () => new Blob(['encoded image'], { type: 'image/png' }));
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [
        { provide: PngEncoder, useValue: { encode } },
        { provide: SvgEncoder, useValue: { encode } },
        { provide: TileEncoder, useValue: {
          prepareSnapshot: async (project: MapProject, _icons: unknown, _textures: unknown, options: TiledExportOptions) => {
            const grid = tileGrid(project.width, project.height, options.scale, options.tileSize);
            if (!grid.ok) throw new Error(grid.reason);
            return { grid, encodeTile: encode, release: vi.fn() };
          },
        } },
        { provide: DETAIL_BUILD_CLIENT, useValue: {
          build: async (request: DetailBuildRequest) => {
            const project = buildDetailProject(request.source, request.options);
            return { project, blob: new Blob([serializeProject(project)], { type: 'application/json' }) };
          },
          dispose: vi.fn(),
        } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    store = fixture.componentInstance.store;
    toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    state = store as unknown as DesktopDocumentState;
    const world = createMapProject({ width: 128, height: 128 });
    world.settings.name = 'Northreach';
    api.openProject.mockResolvedValueOnce({ status: 'opened', file: worldRef,
      bytes: new TextEncoder().encode(serializeProject(world)).buffer });
    toolbar.openPicker();
    await until(() => store.project.settings.name === 'Northreach');
    store.setViewportSize(128, 128);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 64, y: 64 });
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function save(): Promise<string> {
    return (toolbar as unknown as Dk1DeliverySaving).saveDesktop();
  }

  async function detail(openNow: boolean): Promise<DetailMapDialog> {
    store.openDetailDialog();
    await until(() => !!fixture.debugElement.query(By.directive(DetailMapDialog)));
    const component = fixture.debugElement.query(By.directive(DetailMapDialog)).componentInstance as DetailMapDialog;
    component.area.set({ x: '16', y: '16', width: '64', height: '64' });
    component.scale.set('2');
    component.name.set('North Coast');
    component.roughness.set(false);
    component.openNow.set(openNow);
    return component;
  }

  it('DK1 quick PNG and dialog PNG JPEG ZIP and SVG wait for native writes and retain world association', async () => {
    const before = serializeProject(store.project), revision = state.documentRevision();
    const quick = holdDelivery();
    api.writeExport.mockReturnValueOnce(quick.promise);
    let quickFinished = false;
    const quickJob = toolbar.exportPng().then(() => { quickFinished = true; });
    await until(() => api.writeExport.mock.calls.length === 1);
    expect(api.writeExport.mock.calls[0]).toEqual([expect.any(ArrayBuffer), projectFileName('Northreach', 'png')]);
    expect(quickFinished).toBe(false);
    quick.resolve({ status: 'saved' });
    await quickJob;
    const exporter = TestBed.inject(MapImageExporter);
    for (const format of ['png', 'jpeg', 'svg', 'zip'] as const) {
      store.setExportFormat(format === 'zip' ? 'png' : format);
      store.setExportLayout(format === 'zip' ? 'tiles' : 'single');
      store.setExportScale(1);
      const expectedName = format === 'zip' ? tileArchiveName('Northreach', 1)
        : format === 'svg' ? svgExportFileName('Northreach') : exportFileName('Northreach', format, 1);
      const write = holdDelivery();
      api.writeExport.mockReturnValueOnce(write.promise);
      const count = api.writeExport.mock.calls.length;
      const run = exporter.run(store);
      await until(() => api.writeExport.mock.calls.length === count + 1);
      expect(api.writeExport.mock.calls.at(-1)).toEqual([expect.any(ArrayBuffer), expectedName]);
      expect(store.exporting()).toBe(true);
      expect(store.exportStatus()).not.toMatch(/^Exported /);
      write.resolve({ status: 'saved' });
      await run;
      expect(store.exportStatus()).toContain(`Exported ${expectedName}`);
    }
    expect(serializeProject(store.project)).toBe(before);
    expect(state.documentRevision()).toBe(revision);
    expect(state.documentDirty()).toBe(true);
    expect(api.writeProject).not.toHaveBeenCalled();
    await save();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(worldRef);
  });

  it('DK1 cancelled exports are not successful and failed native writes reach existing export messages', async () => {
    const exporter = TestBed.inject(MapImageExporter);
    for (const format of ['png', 'jpeg', 'svg', 'zip'] as const) {
      store.setExportFormat(format === 'zip' ? 'png' : format);
      store.setExportLayout(format === 'zip' ? 'tiles' : 'single');
      const before = api.writeExport.mock.calls.length;
      api.writeExport.mockResolvedValueOnce({ status: 'cancelled' });
      await exporter.run(store);
      expect(api.writeExport.mock.calls.length).toBe(before + 1);
      expect(store.exporting()).toBe(false);
      expect(store.exportStatus()).not.toMatch(/^Exported /);
      api.writeExport.mockRejectedValueOnce(new Error('disk full'));
      await exporter.run(store);
      expect(store.exportStatus()).toMatch(/Could not export image:.*disk full/i);
    }
    api.writeExport.mockRejectedValueOnce(new Error('disk full'));
    await toolbar.exportPng();
    expect(toolbar.message()).toMatch(/Could not export PNG:.*disk full/i);
    expect(state.documentDirty()).toBe(true);
  });

  it('DK1 native detail delivery preserves the world when closed and adopts a clean saved detail when opened', async () => {
    const world = store.project, bytes = serializeProject(world), view = { ...store.view() };
    const revision = state.documentRevision(), history = [store.canUndo(), store.canRedo()];
    const downloadOnly = await detail(false);
    await downloadOnly.create();
    expect(api.writeProject.mock.calls.at(-1)?.[1]).toBe(projectFileName('North Coast', 'json'));
    expect(store.project).toBe(world);
    expect(serializeProject(store.project)).toBe(bytes);
    expect(store.view()).toEqual(view);
    expect([store.canUndo(), store.canRedo()]).toEqual(history);
    expect(state.documentRevision()).toBe(revision);
    expect(state.documentDirty()).toBe(true);
    await save();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(worldRef);
    const install = await detail(true);
    const write = holdDelivery();
    api.writeProject.mockReturnValueOnce(write.promise);
    const count = api.writeProject.mock.calls.length;
    const job = install.create();
    await until(() => api.writeProject.mock.calls.length === count + 1);
    expect(store.project).toBe(world);
    write.resolve({ status: 'saved', file: detailRef });
    await job;
    expect(store.project).not.toBe(world);
    expect(store.project.settings.name).toBe('North Coast');
    expect(state.documentDirty()).toBe(false);
    await save();
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(detailRef);
  });

  it('DK1 cancelled failed or stale detail writes never replace the active world', async () => {
    const world = store.project;
    let component = await detail(true);
    api.writeProject.mockResolvedValueOnce({ status: 'cancelled' });
    await component.create();
    expect(api.writeProject).toHaveBeenCalled();
    expect(store.project).toBe(world);
    expect(state.documentDirty()).toBe(true);
    component = await detail(true);
    api.writeProject.mockRejectedValueOnce(new Error('disk full'));
    await component.create();
    expect(component.message()).toMatch(/Could not create detail map:.*disk full/i);
    expect(store.project).toBe(world);
    for (const replacement of [false, true]) {
      component = await detail(true);
      const write = holdDelivery(), count = api.writeProject.mock.calls.length;
      api.writeProject.mockReturnValueOnce(write.promise);
      const job = component.create();
      await until(() => api.writeProject.mock.calls.length === count + 1);
      if (replacement) store.newProject();
      else store.setTheme('parchment');
      const active = store.project, revision = state.documentRevision();
      write.resolve({ status: 'saved', file: detailRef });
      await job;
      expect(store.project).toBe(active);
      expect(state.documentRevision()).toBe(revision);
      if (!replacement) {
        expect(state.documentDirty()).toBe(true);
        await save();
        expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe(worldRef);
      }
    }
  });
});
