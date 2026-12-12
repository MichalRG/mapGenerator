import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  EditorStore, type DetailDialogState, type MapDetailsChoice, type PathEditing,
} from '../editor-store';
import { DETAIL_BUILD_CLIENT, type DetailBuildClient } from '../detail-map/detail-build-client';
import type { DetailBuildRequest, DetailBuildResult } from '../detail-map/detail-build-protocol';
import { FileDownload } from '../file-download';
import { SeedSource } from '../seed-source';
import { Toolbar } from '../toolbar/toolbar';
import { MapCanvas } from '../map-canvas/map-canvas';
import { MapEditor } from './map-editor';
import { createMapProject, MAX_MAP_DIMENSION } from '../../map/map-project';
import { buildDetailProject } from '../../map/detail-project';
import { visibleDetailArea, fitDetailArea } from '../../map/detail-options';
import { serializeProject, parseProjectFile, MAX_PROJECT_NAME_LENGTH } from '../../map/project-file';

interface DetailDownloadRecord { blob: Blob; fileName: string }
interface DetailPointerSeam {
  onPointerDown(event: PointerEvent): void;
  onPointerMove(event: PointerEvent): void;
  onPointerEnd(event: PointerEvent): void;
  onWheel(event: WheelEvent): void;
}

function textFile(text: string): Blob {
  const blob = new Blob([text], { type: 'application/json' });
  Object.defineProperty(blob, 'text', { value: () => Promise.resolve(text), configurable: true });
  return blob;
}

function readDownload(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('DT1 download could not be read'));
    reader.readAsText(blob);
  });
}

describe('DT1 regional detail dialog in MapEditor', () => {
  let fixture: ComponentFixture<MapEditor>;
  let root: HTMLElement;
  let store: EditorStore;
  let detailState: DetailDialogState;
  let requests: DetailBuildRequest[];
  let downloads: DetailDownloadRecord[];
  let build: ReturnType<typeof vi.fn<(request: DetailBuildRequest) => Promise<DetailBuildResult>>>;
  let download: ReturnType<typeof vi.fn<(blob: Blob, fileName: string) => void>>;
  let pendingResolve: ((value: DetailBuildResult) => void) | undefined;
  let client: DetailBuildClient;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    requests = [];
    downloads = [];
    pendingResolve = undefined;
    build = vi.fn(async (request: DetailBuildRequest): Promise<DetailBuildResult> => {
      requests.push(request);
      const project = buildDetailProject(request.source, request.options);
      return { blob: textFile(serializeProject(project)), project };
    });
    download = vi.fn((blob: Blob, fileName: string) => { downloads.push({ blob, fileName }); });
    client = { build, dispose: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [
        { provide: DETAIL_BUILD_CLIENT, useValue: client },
        { provide: FileDownload, useValue: { download } },
        { provide: SeedSource, useValue: { next: () => 12345 } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    root = fixture.nativeElement as HTMLElement;
    store = fixture.debugElement.injector.get(EditorStore);
    detailState = store as unknown as DetailDialogState;
    const world = createMapProject({ width: 256, height: 256 });
    world.settings.name = 'Northreach';
    world.symbols.push({ kind: 'castle', x: 100, y: 100, scale: 1, name: 'North Castle', description: 'North watch' });
    store.loadProject(world);
    store.setViewportSize(256, 256);
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function waitFor(predicate: () => boolean): Promise<void> {
    for (let attempt = 0; attempt < 60; attempt++) {
      await settle();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('DT1 expected dialog or asynchronous result was not displayed');
  }

  function button(scope: HTMLElement, name: string): HTMLButtonElement {
    const element = Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
      .find((entry) => {
        const label = entry.getAttribute('aria-label') ?? entry.textContent?.trim() ?? '';
        return label === name || (name === 'Create' && /^creat(?:e|ing)(?:\s|…|$)/i.test(label));
      });
    if (!element) throw new Error(`DT1 button ${name} missing`);
    return element;
  }

  function dialog(): HTMLElement {
    const element = root.querySelector<HTMLElement>('[role="dialog"]');
    if (!element) throw new Error('DT1 dialog missing');
    return element;
  }

  function control(name: string): HTMLInputElement | HTMLSelectElement {
    const scope = dialog();
    const matches = (text: string | null | undefined): boolean =>
      new RegExp(`(?:^|\\s)${name}(?:$|\\s|\\()`, 'i').test(text?.trim() ?? '');
    const label = Array.from(scope.querySelectorAll<HTMLLabelElement>('label'))
      .find((entry) => matches(entry.textContent));
    const element = label?.control ?? Array.from(scope.querySelectorAll('input, select'))
      .find((entry) => matches(entry.getAttribute('aria-label')));
    if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement)) {
      throw new Error(`DT1 labelled control ${name} missing`);
    }
    return element;
  }

  async function setField(name: string, value: string): Promise<void> {
    const element = control(name);
    element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  }

  async function check(name: string, value: boolean): Promise<void> {
    const element = control(name);
    if (!(element instanceof HTMLInputElement) || element.type !== 'checkbox') throw new Error(`DT1 ${name} is not a checkbox`);
    if (element.checked !== value) element.click();
    await settle();
    expect(element.checked).toBe(value);
  }

  async function open(): Promise<void> {
    button(root, 'Detail map…').click();
    await waitFor(() => !!root.querySelector('[role="dialog"]'));
    expect(detailState.detailDialogOpen()).toBe(true);
  }

  function areaValues() {
    return { x: Number(control('X').value), y: Number(control('Y').value),
      width: Number(control('Width').value), height: Number(control('Height').value) };
  }

  function outputShown(width: number, height: number): void {
    expect(dialog().textContent).toMatch(new RegExp(`${width}\\s*[×x]\\s*${height}`));
  }

  async function create(): Promise<void> {
    button(dialog(), 'Create').click();
    await settle();
  }

  function resultFor(request: DetailBuildRequest): DetailBuildResult {
    const project = buildDetailProject(request.source, request.options);
    return { blob: textFile(serializeProject(project)), project };
  }

  function holdBuild(): void {
    build.mockImplementation((request) => {
      requests.push(request);
      return new Promise<DetailBuildResult>((resolve) => { pendingResolve = resolve; });
    });
  }

  it('DT1 launches before the menu suffix buttons and traps focus ignores backdrop and restores the launcher', async () => {
    const launcher = button(root, 'Detail map…');
    const menu = root.querySelector<HTMLElement>('[aria-label="Menu bar"]');
    if (!menu) throw new Error('DT1 menu landmark missing');
    const names = Array.from(menu.querySelectorAll('button')).map((entry) => entry.textContent?.trim());
    expect(names.indexOf('Detail map…')).toBeLessThan(names.indexOf('Undo'));
    expect(names.slice(-6)).toEqual(['Undo', 'Redo', 'Move compass', 'Zoom out', 'Zoom in', 'Reset view']);
    await open();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    const controls = Array.from(dialog().querySelectorAll<HTMLElement>('input, select, button, [tabindex]'))
      .filter((entry) => !entry.hasAttribute('disabled') && entry.tabIndex >= 0);
    const first = controls[0], last = controls[controls.length - 1];
    if (!first || !last) throw new Error('DT1 modal has no focusable controls');
    last.focus();
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(first);
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(last);
    const backdrop = root.querySelector<HTMLElement>('.backdrop');
    if (!backdrop) throw new Error('DT1 modal backdrop missing');
    backdrop.click();
    await settle();
    expect(detailState.detailDialogOpen()).toBe(true);
    button(dialog(), 'Close').click();
    await waitFor(() => !root.querySelector('[role="dialog"]'));
    expect(document.activeElement).toBe(launcher);
    await open();
    dialog().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await waitFor(() => !root.querySelector('[role="dialog"]'));
    expect(document.activeElement).toBe(launcher);
  });

  it('DT1 blocks document shortcuts and canvas pointer and wheel input without committing an idle draft', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 120, y: 120 });
    store.selectTool('draw-path');
    const paths = store as unknown as PathEditing;
    paths.addPathPoint({ x: 80, y: 80 });
    paths.addPathPoint({ x: 120, y: 120 });
    const draft = paths.draftPath(), before = serializeProject(store.project), view = { ...store.view() };
    const canUndo = store.canUndo(), canRedo = store.canRedo();
    expect(canUndo).toBe(true);
    expect(draft).not.toBeNull();
    await open();
    for (const options of [
      { key: 'z', ctrlKey: true }, { key: 'y', ctrlKey: true }, { key: 'Delete' }, { key: 'Backspace' }, { key: 'Enter' },
    ]) document.dispatchEvent(new KeyboardEvent('keydown', { ...options, bubbles: true, cancelable: true }));
    const canvas = fixture.debugElement.query(By.directive(MapCanvas)).componentInstance as unknown as DetailPointerSeam;
    const pointer = new MouseEvent('pointerdown', { clientX: 100, clientY: 100, button: 0 }) as unknown as PointerEvent;
    canvas.onPointerDown(pointer);
    canvas.onPointerMove(pointer);
    canvas.onPointerEnd(pointer);
    canvas.onWheel(new WheelEvent('wheel', { clientX: 100, clientY: 100, deltaY: -100 }));
    await settle();
    expect(store.modalDialogOpen()).toBe(true);
    expect(paths.draftPath()).toEqual(draft);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.view()).toEqual(view);
    expect(store.canUndo()).toBe(canUndo);
    expect(store.canRedo()).toBe(canRedo);
  });

  it('DT1 refreshes visible-area defaults at each pan and zoom and fits the selected smoothed region', async () => {
    store.zoomAt({ x: 0, y: 0 }, 2);
    store.panBy(-21, -31);
    await open();
    expect(areaValues()).toEqual(visibleDetailArea(store.view(), { width: 256, height: 256 }, store.project));
    button(dialog(), 'Close').click();
    await settle();
    store.panBy(300, 300);
    await open();
    expect(dialog().textContent).toMatch(/area|region/i);
    expect(button(dialog(), 'Create').disabled || /must be|outside|visible/i.test(dialog().textContent ?? '')).toBe(true);
    button(dialog(), 'Close').click();
    await settle();
    const world = createMapProject({ width: 256, height: 256 });
    world.regions.push({
      kind: 'kingdom', color: 'gold', borderStyle: 'dashed', name: 'Amber Kingdom',
      points: [{ x: 80, y: 80 }, { x: 176, y: 80 }, { x: 176, y: 176 }, { x: 80, y: 176 }],
    });
    store.loadProject(world);
    await open();
    const select = control('Fit to region');
    if (!(select instanceof HTMLSelectElement)) throw new Error('DT1 Fit to region is not a select');
    const option = Array.from(select.options).find((entry) => entry.textContent?.includes('Amber Kingdom'));
    if (!option) throw new Error('DT1 Kingdom fit option missing');
    await setField('Fit to region', option.value);
    expect(areaValues()).toEqual(fitDetailArea(world.regions[0], world));
  });

  it('DT1 defaults to twofold output roughness open-now and a bounded nonblank detail title', async () => {
    store.project.settings.name = 'n'.repeat(MAX_PROJECT_NAME_LENGTH);
    await open();
    expect(control('Name').value).toHaveLength(MAX_PROJECT_NAME_LENGTH);
    expect(control('Name').value.endsWith(' – detail')).toBe(true);
    expect(control('Scale').value).toBe('2');
    expect((control('Add coastline detail') as HTMLInputElement).checked).toBe(true);
    expect((control('Open the detail map now') as HTMLInputElement).checked).toBe(true);
    outputShown(areaValues().width * 2, areaValues().height * 2);
    await setField('Width', '80');
    await setField('Height', '96');
    await setField('Scale', '4');
    outputShown(320, 384);
    button(dialog(), 'Close').click();
    await settle();
    store.project.settings.name = ' ';
    await open();
    expect(control('Name').value).toBe('Untitled map – detail');
  });

  it('DT1 refuses invalid dialog fields without a build or download and accepts exact size limits', async () => {
    await open();
    for (const { field, value } of [
      { field: 'X', value: '-1' }, { field: 'Y', value: '0.5' }, { field: 'Width', value: '' },
      { field: 'Height', value: '63' }, { field: 'X', value: '257' },
      { field: 'Name', value: ' ' }, { field: 'Name', value: 'n'.repeat(MAX_PROJECT_NAME_LENGTH + 1) },
    ]) {
      const old = control(field).value;
      await setField(field, value);
      await create();
      expect(build).not.toHaveBeenCalled();
      expect(download).not.toHaveBeenCalled();
      expect(dialog().textContent?.toLowerCase()).toContain(field.toLowerCase());
      expect(dialog().textContent).toContain('must be');
      await setField(field, old);
    }
    button(dialog(), 'Close').click();
    await settle();
    // A short strip reaches the output-side limit with only a small, valid source raster.
    store.loadProject(createMapProject({ width: MAX_MAP_DIMENSION / 4 + 1, height: 64 }));
    await open();
    await setField('X', '0');
    await setField('Y', '0');
    await setField('Scale', '4');
    await setField('Width', String(MAX_MAP_DIMENSION / 4 + 1));
    await setField('Height', '64');
    await create();
    expect(build).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain(String(MAX_MAP_DIMENSION));
    await setField('Width', String(MAX_MAP_DIMENSION / 4));
    holdBuild();
    await create();
    expect(build).toHaveBeenCalledTimes(1);
    expect(requests[0].options.area.width * requests[0].options.scale).toBe(MAX_MAP_DIMENSION);
  });

  it('DT1 Save first downloads the world then creates one slugged detail without replacing world view or history when open-now is off', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 140, y: 140 });
    store.panBy(-12, -10);
    const source = store.project, before = serializeProject(source), view = { ...store.view() };
    const undo = store.canUndo(), redo = store.canRedo();
    await open();
    expect(dialog().textContent).toMatch(/replac/i);
    button(dialog(), 'Save first').click();
    await settle();
    expect(downloads.map((entry) => entry.fileName)).toEqual(['northreach.json']);
    expect(await readDownload(downloads[0].blob)).toBe(before);
    expect(build).not.toHaveBeenCalled();
    expect(detailState.detailDialogOpen()).toBe(true);
    await check('Open the detail map now', false);
    await setField('Name', 'Amber Coast');
    await create();
    await waitFor(() => !detailState.detailDialogOpen());
    expect(downloads.map((entry) => entry.fileName)).toEqual(['northreach.json', 'amber-coast.json']);
    const result = parseProjectFile(await readDownload(downloads[1].blob));
    if (!result.ok) throw new Error(result.error);
    expect(result.project.settings.name).toBe('Amber Coast');
    expect(result.project.settings).toMatchObject({ detailSeed: 12345, detailOf: { parentTitle: 'Northreach' } });
    expect(store.project).toBe(source);
    expect(serializeProject(source)).toBe(before);
    expect(store.view()).toEqual(view);
    expect(store.canUndo()).toBe(undo);
    expect(store.canRedo()).toBe(redo);
  });

  it('DT1 opens one downloaded detail with empty history and displays read-only immediate provenance after reopening', async () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 140, y: 140 });
    const source = store.project, before = serializeProject(source);
    await open();
    await setField('Name', 'Amber Coast');
    await setField('X', '64');
    await setField('Y', '64');
    await setField('Width', '128');
    await setField('Height', '128');
    await create();
    await waitFor(() => !detailState.detailDialogOpen());
    expect(downloads.map((entry) => entry.fileName)).toEqual(['amber-coast.json']);
    expect(store.project).not.toBe(source);
    expect(store.project.width).toBe(256);
    expect(store.project.symbols[0]).toMatchObject({ x: 72, y: 72, scale: 2, name: 'North Castle', description: 'North watch' });
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    const saved = serializeProject(store.project);
    const toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    await toolbar.openFile(textFile(saved));
    await settle();
    expect(serializeProject(store.project)).toBe(saved);
    button(root, 'Map details…').click();
    await waitFor(() => !!root.querySelector('[role="dialog"]')?.textContent?.includes('Detail of Northreach'));
    expect(dialog().textContent).toMatch(/Detail of Northreach.*64.*64.*128\s*[×x]\s*128.*2\s*[×x]/s);
    for (const input of dialog().querySelectorAll<HTMLInputElement>('input:not([readonly]):not([disabled])')) {
      expect(input.value).not.toBe('Northreach');
    }
    (store as unknown as MapDetailsChoice).closeMapDetails();
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 150, y: 150 });
    expect(serializeProject(source)).toBe(before);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    await settle();
    button(root, 'Map details…').click();
    await waitFor(() => !!root.querySelector('[role="dialog"]'));
    expect(dialog().textContent).toContain('Map details');
    expect(dialog().textContent).toContain('Title');
    expect(dialog().textContent).not.toContain('Detail of');
  });

  it('DT1 blocks duplicate creation during a delayed build and discards a late result for a replaced world', async () => {
    holdBuild();
    await open();
    await create();
    expect(/creating|building|working|busy|progress/i.test(dialog().textContent ?? '') ||
      dialog().getAttribute('aria-busy') === 'true').toBe(true);
    expect(button(dialog(), 'Create').disabled || dialog().getAttribute('aria-busy') === 'true').toBe(true);
    button(dialog(), 'Create').click();
    await settle();
    expect(build).toHaveBeenCalledTimes(1);
    const response = resultFor(requests[0]);
    const replacement = createMapProject({ width: 128, height: 128 });
    replacement.settings.name = 'Different world';
    store.loadProject(replacement);
    if (!pendingResolve) throw new Error('DT1 delayed client was not invoked');
    pendingResolve(response);
    await settle();
    expect(download).not.toHaveBeenCalled();
    expect(store.project).toBe(replacement);
    expect(store.project.settings.name).toBe('Different world');
  });

  it('DT1 surfaces construction and file-size refusals without downloads or world replacement and permits retry', async () => {
    const world = store.project, before = serializeProject(world);
    await open();
    for (const reason of ['source coastline limit exceeded', 'the file is larger than 16 MiB']) {
      build.mockRejectedValueOnce(new Error(reason));
      await create();
      await waitFor(() => !!dialog().textContent?.includes(reason));
      expect(download).not.toHaveBeenCalled();
      expect(store.project).toBe(world);
      expect(serializeProject(world)).toBe(before);
      expect(detailState.detailDialogOpen()).toBe(true);
    }
    await create();
    await waitFor(() => !detailState.detailDialogOpen());
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('DT1 reports a forced download failure and never installs the otherwise valid detail', async () => {
    const world = store.project, before = serializeProject(world);
    download.mockImplementationOnce(() => { throw new Error('download blocked'); });
    await open();
    await create();
    await waitFor(() => !!dialog().textContent?.includes('download blocked'));
    expect(store.project).toBe(world);
    expect(serializeProject(world)).toBe(before);
    expect(downloads).toEqual([]);
    expect(detailState.detailDialogOpen()).toBe(true);
  });
});
