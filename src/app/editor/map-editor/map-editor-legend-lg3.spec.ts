import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { fitView, mapToScreen } from '../../map/coordinates';
import { EXPORT_TILE_SIZES } from '../../map/export-tile-choices';
import { layoutLegend, type LegendTextMeasure } from '../../map/legend-layout';
import {
  createLegend,
  legendAnchorRange,
  type LegendEdit,
  type MapLegend,
} from '../../map/map-legend';
import { createMapProject, type MapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { DesktopBridge } from '../desktop-bridge';
import { FileDownload } from '../file-download';
import { prepareLabelFonts } from '../label-fonts';
import { PngEncoder, snapshotProject } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TileEncoder } from '../tile-encoder';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

type Box = { x: number; y: number; width: number; height: number };
type TextPaint = {
  text: string;
  x: number;
  y: number;
  font: string;
  clips: Box[];
};
const viewport = { width: 1024, height: 768 };
const mapSize = { width: 640, height: 480 };

function legend(): MapLegend {
  return {
    visible: true,
    style: 'aged',
    title: 'The northern key',
    titleFont: 'serif',
    x: 20.25,
    y: 25.5,
    width: 250,
    height: 170,
    entries: [
      { kind: 'conifer', label: 'Forests' },
      { kind: 'city', label: 'Cities' },
    ],
  };
}
function read(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () =>
      reject(new Error('Cannot read public test download'));
    reader.readAsText(blob);
  });
}
function jsonFile(text: string): Blob {
  const file = new Blob([text], { type: 'application/json' });
  Object.defineProperty(file, 'text', { value: async () => text });
  return file;
}

describe('LG3 composed editor acceptance', () => {
  let fixture: ComponentFixture<MapEditor>;
  let root: HTMLElement;
  let toolbar: Toolbar;
  let store: MapEditor['store'];
  let pendingFrames: Map<number, FrameRequestCallback>;
  let frameId: number;
  let texts: TextPaint[];
  let grips: Box[];
  let encodedTexts: TextPaint[][];
  let downloads: { blob: Blob; name: string }[];
  let desktopWrites: { blob: Blob; name: string; file: unknown }[];
  let desktop: boolean;
  let desktopIncoming: Blob;
  let fontDescriptor: PropertyDescriptor | undefined;
  let faces: DeferredFace[];
  let registered: Set<DeferredFace>;
  class DeferredFace {
    status = 'loading';
    readonly loaded: Promise<DeferredFace>;
    private resolve!: (face: DeferredFace) => void;
    constructor(readonly family: string) {
      this.loaded = new Promise((resolve) => {
        this.resolve = resolve;
      });
      faces.push(this);
    }
    load(): Promise<DeferredFace> {
      return this.loaded;
    }
    finish(): void {
      this.status = 'loaded';
      this.resolve(this);
    }
  }
  const measure: LegendTextMeasure = (text, font) => {
    const size = Number(/([\d.]+)px/.exec(font)![1]);
    const settled = [...registered].some(
      (face) => face.status === 'loaded' && font.includes(face.family),
    );
    const width = text.length * size * (settled ? 1 : 0.45);
    return {
      width,
      left: 0,
      right: width,
      ascent: size * 0.75,
      descent: size / 4,
    };
  };
  function drain(): void {
    for (let turn = 0; turn < 40 && pendingFrames.size; turn++) {
      for (const [id, callback] of [...pendingFrames])
        if (pendingFrames.delete(id)) callback(0);
    }
    expect(
      pendingFrames.size,
      'frame callbacks drained with mocks installed',
    ).toBe(0);
  }
  async function pump(): Promise<void> {
    fixture.detectChanges();
    for (let turn = 0; turn < 3; turn++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      drain();
    }
    fixture.detectChanges();
  }
  beforeEach(async () => {
    pendingFrames = new Map();
    frameId = 0;
    faces = [];
    registered = new Set();
    texts = [];
    grips = [];
    encodedTexts = [];
    downloads = [];
    desktopWrites = [];
    desktop = false;
    fontDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (face: DeferredFace) => {
          registered.add(face);
          return document.fonts;
        },
        has: (face: DeferredFace) => registered.has(face),
        check: () => [...registered].some((face) => face.status === 'loaded'),
      },
    });
    vi.stubGlobal('FontFace', DeferredFace);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([0, 1, 0, 0]))),
    );
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.set(++frameId, callback);
      return frameId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) =>
      pendingFrames.delete(id),
    );
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(
      viewport.width,
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
      viewport.height,
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: viewport.width,
      bottom: viewport.height,
      ...viewport,
      toJSON: () => ({}),
    });
    const canvasTexts = new WeakMap<HTMLCanvasElement, TextPaint[]>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        const local: TextPaint[] = [];
        canvasTexts.set(this, local);
        let state: Record<string, unknown> = {
          canvas: this,
          globalAlpha: 1,
          font: '10px serif',
          clips: [] as Box[],
        };
        const stack: Record<string, unknown>[] = [];
        let rectangles: Box[] = [];
        return new Proxy(
          {},
          {
            get: (_target, key) => {
              const name = String(key);
              if (name in state) return state[name];
              if (name === 'save') return () => stack.push({ ...state });
              if (name === 'restore')
                return () => {
                  state = stack.pop() ?? state;
                };
              if (name === 'beginPath')
                return () => {
                  rectangles = [];
                };
              if (name === 'rect')
                return (x: number, y: number, width: number, height: number) =>
                  rectangles.push({ x, y, width, height });
              if (name === 'clip')
                return () => {
                  state['clips'] = [
                    ...(state['clips'] as Box[]),
                    ...rectangles,
                  ];
                };
              if (name === 'fillRect')
                return (
                  x: number,
                  y: number,
                  width: number,
                  height: number,
                ) => {
                  if (state['fillStyle'] === '#ffd34d')
                    grips.push({ x, y, width, height });
                };
              if (name === 'fillText')
                return (text: string, x: number, y: number) => {
                  const paint = {
                    text,
                    x,
                    y,
                    font: String(state['font']),
                    clips: [...(state['clips'] as Box[])],
                  };
                  texts.push(paint);
                  local.push(paint);
                };
              if (name === 'measureText')
                return (text: string) => {
                  const ink = measure(text, String(state['font']));
                  return {
                    width: ink.width,
                    actualBoundingBoxLeft: ink.left,
                    actualBoundingBoxRight: ink.right,
                    actualBoundingBoxAscent: ink.ascent,
                    actualBoundingBoxDescent: ink.descent,
                    alphabeticBaseline: 0,
                  };
                };
              if (
                name === 'createLinearGradient' ||
                name === 'createRadialGradient'
              )
                return () => ({ addColorStop: () => undefined });
              if (name === 'createPattern')
                return () => ({ setTransform: () => undefined });
              if (name === 'getLineDash') return () => [];
              if (name === 'createImageData' || name === 'getImageData')
                return (...args: number[]) => {
                  const [width, height] = args.slice(-2);
                  return {
                    width,
                    height,
                    data: new Uint8ClampedArray(width * height * 4),
                  };
                };
              return () => undefined;
            },
            set: (_target, key, value) => {
              state[String(key)] = value;
              return true;
            },
          },
        ) as CanvasRenderingContext2D;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        encodedTexts.push([...(canvasTexts.get(this) ?? [])]);
        callback(new Blob(['recorded PNG'], { type: 'image/png' }));
      },
    );
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [
        {
          provide: FileDownload,
          useValue: {
            download: (blob: Blob, name: string) => {
              downloads.push({ blob, name });
            },
          },
        },
        {
          provide: DesktopBridge,
          useValue: {
            get available() {
              return desktop;
            },
            onMenuCommand: () => () => undefined,
            onCloseRequest: () => () => undefined,
            openProject: async () => ({
              status: 'opened',
              file: 'legacy-file',
              blob: desktopIncoming,
            }),
            writeProject: async (blob: Blob, name: string, file: unknown) => {
              desktopWrites.push({ blob, name, file });
              return { status: 'saved', file: 'legacy-file' };
            },
            releaseFile: () => undefined,
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = fixture.componentInstance.store;
    fixture.detectChanges();
    toolbar = fixture.debugElement.query(
      By.directive(Toolbar),
    ).componentInstance;
    await load(legend());
    expect(root.querySelector('.stage')).not.toBeNull();
  });
  afterEach(async () => {
    fixture?.destroy();
    for (const face of faces) face.finish();
    if (faces.length) {
      await vi.waitFor(
        () => {
          expect(
            faces.every((face) => registered.has(face)),
            'font callbacks settled before restoring globals',
          ).toBe(true);
        },
        { timeout: 10000 },
      );
    }
    for (let turn = 0; turn < 3; turn++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      drain();
    }
    root?.remove();
    TestBed.resetTestingModule();
    drain();
    if (fontDescriptor)
      Object.defineProperty(document, 'fonts', fontDescriptor);
    else Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function load(value: MapLegend, size = mapSize): Promise<void> {
    const project = createMapProject(size);
    project.legend = structuredClone(value);
    store.loadProject(project);
    await pump();
  }
  function fitted(
    value: MapLegend,
    project: Pick<MapProject, 'width' | 'height'> = store.project,
  ): MapLegend {
    const layout = layoutLegend(value, measure);
    return {
      ...value,
      x: Math.max(
        0,
        Math.min(value.x, Math.max(0, project.width - layout.width)),
      ),
      y: Math.max(
        0,
        Math.min(value.y, Math.max(0, project.height - layout.height)),
      ),
    };
  }
  function checkpoint(): unknown {
    return {
      file: serializeProject(store.project),
      revision: store.documentRevision(),
      dirty: store.documentDirty(),
      undo: store.canUndo(),
      redo: store.canRedo(),
    };
  }
  function pointer(
    type: string,
    point: { x: number; y: number },
    button = 0,
  ): void {
    const p = mapToScreen(store.view(), point);
    const event = new MouseEvent(type, {
      clientX: p.x,
      clientY: p.y,
      button,
      buttons: type === 'pointerup' ? 0 : button === 1 ? 4 : 1,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
    });
    root.querySelector('.stage')!.dispatchEvent(event);
  }
  function paint(title = store.project.legend!.title): TextPaint {
    const found = [...texts].reverse().find((run) => run.text === title);
    expect(found, 'the legend title was rendered').toBeDefined();
    return found!;
  }
  async function open(value: unknown): Promise<void> {
    const previous = store.project;
    const file = jsonFile(
      JSON.stringify({
        ...JSON.parse(serializeProject(createMapProject(mapSize))),
        legend: value,
      }),
    );
    if (desktop) {
      desktopIncoming = file;
      toolbar.openPicker();
    } else await toolbar.openFile(file);
    await pump();
    await vi.waitFor(
      () => {
        expect(store.project, 'Open installs a new document').not.toBe(
          previous,
        );
      },
      { timeout: 10000 },
    );
    expect(toolbar.message(), 'Open must complete without an error').toBeNull();
    await pump();
  }
  async function waitForFace(): Promise<DeferredFace> {
    await vi.waitFor(
      () => {
        expect(
          faces.some((face) => face.status === 'loading'),
          'bundled face requested',
        ).toBe(true);
      },
      { timeout: 10000 },
    );
    return faces.find((face) => face.status === 'loading')!;
  }
  async function finishFonts(): Promise<void> {
    const loading = faces.filter((face) => face.status === 'loading');
    expect(loading.length).toBeGreaterThan(0);
    loading.forEach((face) => face.finish());
    await vi.waitFor(
      () => {
        expect(
          loading.every((face) => registered.has(face)),
          'loaded faces installed',
        ).toBe(true);
      },
      { timeout: 10000 },
    );
    await pump();
  }

  it('LG3 growth edits fit only affected axes and share one Undo Redo step with their content', async () => {
    const original = legend();
    const dimensions = layoutLegend(original, measure);
    const edge = {
      ...original,
      x: mapSize.width - dimensions.width,
      y: mapSize.height - dimensions.height,
    };
    const cases: { change: LegendEdit; candidate: MapLegend }[] = [
      {
        change: { type: 'columns', columns: 2 },
        candidate: { ...edge, columns: 2 },
      },
      {
        change: { type: 'title-size', titleSize: 64.5 },
        candidate: { ...edge, titleSize: 64.5 },
      },
      {
        change: { type: 'entry-size', entrySize: 48.25 },
        candidate: { ...edge, entrySize: 48.25 },
      },
      {
        change: {
          type: 'title',
          title: 'The great northern and southern kingdoms',
        },
        candidate: {
          ...edge,
          title: 'The great northern and southern kingdoms',
        },
      },
      {
        change: {
          type: 'entry-add',
          entry: { kind: 'mountain', label: 'The highest mountain ranges' },
        },
        candidate: {
          ...edge,
          entries: [
            ...edge.entries,
            { kind: 'mountain', label: 'The highest mountain ranges' },
          ],
        },
      },
      {
        change: {
          type: 'entry-replace',
          index: 0,
          entry: {
            kind: 'conifer',
            label: 'The oldest forests of the northern realm',
          },
        },
        candidate: {
          ...edge,
          entries: [
            {
              kind: 'conifer',
              label: 'The oldest forests of the northern realm',
            },
            edge.entries[1],
          ],
        },
      },
    ];
    for (const { change, candidate } of cases) {
      await load(edge);
      const before = structuredClone(store.project.legend!);
      const expected = fitted(candidate);
      expect(
        expected.x < before.x || expected.y < before.y,
        'fixture exercises growth past an edge',
      ).toBe(true);
      expect(store.applyLegendEdit(change).status).toBe('changed');
      await pump();
      expect.soft(store.project.legend).toEqual(expected);
      const output = layoutLegend(expected, measure);
      expect.soft(paint().x).toBeCloseTo(output.title.x);
      expect.soft(paint().y).toBeCloseTo(output.title.y);
      store.undo();
      expect.soft(store.project.legend).toEqual(before);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect.soft(store.project.legend).toEqual(expected);
      expect(store.canRedo()).toBe(false);
    }
    await load({ ...legend(), x: 17.25, y: 19.5 });
    const before = structuredClone(store.project.legend!);
    store.applyLegendEdit({ type: 'title', title: 'A key' });
    expect(store.project.legend).toEqual({ ...before, title: 'A key' });
  });

  it('LG3 deferred title metrics refit cleanly and history restores with settled metrics', async () => {
    const value = { ...legend(), titleFont: 'almendra' as const };
    const fallback = layoutLegend(value, measure);
    await load({ ...value, x: mapSize.width - fallback.width, y: 60.5 });
    await waitForFace();
    const before = structuredClone(store.project.legend!);
    const fallbackPaint = paint();
    expect.soft(fallbackPaint.clips).toContainEqual({ x: 0, y: 0, ...mapSize });
    store.applyLegendEdit({ type: 'style', style: 'torn' });
    store.markDocumentSaved(store.documentRevision());
    const revision = store.documentRevision();
    await pump();
    await vi.waitFor(
      () => expect(root.querySelector('#legend-title')).not.toBeNull(),
      { timeout: 10000 },
    );
    const draft = root.querySelector<HTMLInputElement>('#legend-title')!;
    expect(draft).not.toBeNull();
    draft.value = 'Uncommitted title draft';
    draft.dispatchEvent(new Event('input', { bubbles: true }));
    await finishFonts();
    const expected = fitted({ ...before, style: 'torn' });
    expect(expected.x).toBeLessThan(before.x);
    expect.soft(store.project.legend).toEqual(expected);
    const output = layoutLegend(expected, measure);
    expect.soft(paint().x).toBeCloseTo(output.title.x);
    expect.soft(paint().clips).toContainEqual({ x: 0, y: 0, ...mapSize });
    expect(draft.value).toBe('Uncommitted title draft');
    expect(store.documentRevision()).toBe(revision);
    expect(store.documentDirty()).toBe(false);
    store.undo();
    expect.soft(store.project.legend).toEqual(fitted(before));
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect.soft(store.project.legend).toEqual(expected);
    expect(store.documentDirty()).toBe(true);
  });

  it('LG3 Save and PNG requested during font loading use settled request-time content', async () => {
    for (const { route, visible, titleFont } of [
      { route: 'web', visible: true, titleFont: 'almendra' },
      { route: 'desktop', visible: true, titleFont: 'pirata-one' },
      { route: 'web', visible: false, titleFont: 'cinzel-decorative' },
      { route: 'desktop', visible: false, titleFont: 'medieval-sharp' },
    ] as const) {
      desktop = route === 'desktop';
      const value: MapLegend = {
        ...legend(),
        titleFont,
        visible,
      };
      const fallback = layoutLegend(value, measure);
      await load({ ...value, x: mapSize.width - fallback.width, y: 30.25 });
      store.setMapTitle('Request time map');
      const preparing = prepareLabelFonts([
        { font: titleFont, bold: false, italic: false },
      ]);
      await waitForFace();
      const captured = structuredClone(store.project.legend!);
      const deliveries = downloads.length;
      const writes = desktopWrites.length;
      const saving = desktop
        ? toolbar.saveDesktop()
        : (toolbar.save(), Promise.resolve());
      const exporting = toolbar.exportPng();
      store.applyLegendEdit({
        type: 'title',
        title: 'Later title must not be saved',
      });
      store.setMapTitle('Later map name');
      const laterRevision = store.documentRevision();
      await finishFonts();
      await preparing;
      await saving;
      await exporting;
      await vi.waitFor(
        () => {
          expect(
            downloads
              .slice(deliveries)
              .some((item) => item.blob.type === 'image/png'),
          ).toBe(true);
          expect(
            desktop
              ? desktopWrites.length > writes
              : downloads
                  .slice(deliveries)
                  .some((item) => item.blob.type === 'application/json'),
          ).toBe(true);
        },
        { timeout: 10000 },
      );
      const saved = desktop
        ? desktopWrites.at(-1)!
        : downloads
            .slice(deliveries)
            .find((item) => item.blob.type === 'application/json')!;
      expect(saved.name).toMatch(/Request.time.map.*\.json$/i);
      const parsed = parseProjectFile(await read(saved.blob));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      const expected = fitted(captured);
      expect.soft(parsed.project.legend).toEqual(expected);
      const expectedLayout = layoutLegend(expected, measure);
      const output = encodedTexts.at(-1);
      expect(output, 'PNG reached its encoding boundary').toBeDefined();
      const pngTitle = output!.find((run) => run.text === captured.title);
      if (visible) {
        expect(pngTitle).toBeDefined();
        expect.soft(pngTitle!.x).toBeCloseTo(expectedLayout.title.x);
        expect.soft(pngTitle!.y).toBeCloseTo(expectedLayout.title.y);
      } else {
        expect(parsed.project.legend!.visible).toBe(false);
        expect(pngTitle).toBeUndefined();
      }
      expect(store.project.legend!.title).toBe('Later title must not be saved');
      expect(store.documentRevision()).toBe(laterRevision);
      expect(store.documentDirty()).toBe(true);
    }
  });

  it('LG3 late font completion cannot deliver a stale Save or move a replacement document', async () => {
    for (const route of ['web', 'desktop'] as const) {
      desktop = route === 'desktop';
      await load({
        ...legend(),
        titleFont: desktop ? 'pirata-one' : 'almendra',
        x: 250,
      });
      await waitForFace();
      const deliveries = downloads.length;
      const writes = desktopWrites.length;
      const saving = desktop
        ? toolbar.saveDesktop()
        : (toolbar.save(), Promise.resolve());
      const replacement = createMapProject(mapSize);
      replacement.legend = legend();
      store.loadProject(replacement);
      store.setMapTitle('Unsaved replacement');
      const before = checkpoint();
      await finishFonts();
      await saving;
      await pump();
      expect(store.project).toBe(replacement);
      expect(checkpoint()).toEqual(before);
      expect(downloads.length).toBe(deliveries);
      expect(desktopWrites.length).toBe(writes);
    }
  });

  it('LG3 legacy Open and both Save routes normalize shown and hidden legends without migration edits', async () => {
    for (const route of ['web', 'desktop'] as const) {
      desktop = route === 'desktop';
      for (const visible of [true, false]) {
        for (const position of [
          { x: -40.25, y: 470.75 },
          { x: mapSize.width + 90.5, y: -200.25 },
          { x: 17.25, y: 23.5 },
        ]) {
          const incoming: MapLegend = {
            ...legend(),
            ...position,
            visible,
            ...(position.x < 0
              ? { columns: 2, titleSize: 31.5, entrySize: 18.25 }
              : {}),
          };
          await open(incoming);
          const expected = fitted(incoming);
          expect.soft(store.project.legend).toEqual(expected);
          expect(store.canUndo()).toBe(false);
          expect(store.canRedo()).toBe(false);
          expect(store.documentDirty()).toBe(false);
          if (visible) {
            const expectedLayout = layoutLegend(expected, measure);
            expect.soft(paint().x).toBeCloseTo(expectedLayout.title.x);
          }
          const count = downloads.length;
          const writes = desktopWrites.length;
          if (desktop) await toolbar.saveDesktop();
          else toolbar.save();
          await vi.waitFor(() =>
            expect(
              desktop ? desktopWrites.length : downloads.length,
            ).toBeGreaterThan(desktop ? writes : count),
          );
          const saved = desktop ? desktopWrites.at(-1)! : downloads.at(-1)!;
          const text = await read(saved.blob);
          expect.soft(JSON.parse(text).legend).toEqual(expected);
          if (desktop)
            expect(
              desktopWrites.at(-1)!.file,
              'Open retains the desktop target',
            ).toBe('legacy-file');
          await toolbar.openFile(jsonFile(text));
          await pump();
          expect.soft(store.project.legend).toEqual(expected);
          expect(store.canUndo()).toBe(false);
          expect(store.documentDirty()).toBe(false);
        }
      }
    }
  });

  it('LG3 invalid legacy fields are rejected before clamping and preserve both history directions', async () => {
    store.applyLegendEdit({ type: 'title', title: 'Unsaved title' });
    store.applyLegendEdit({ type: 'style', style: 'torn' });
    store.undo();
    const identity = store.project;
    const before = checkpoint();
    expect(store.documentDirty()).toBe(true);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(true);
    for (const [field, value] of [
      ['x', legendAnchorRange(mapSize.width).max + 0.25],
      ['y', legendAnchorRange(mapSize.height).min - 0.25],
      ['x', '24'],
      ['y', null],
      ['width', 0],
      ['columns', 2.5],
    ]) {
      await toolbar.openFile(
        jsonFile(
          JSON.stringify({
            ...JSON.parse(serializeProject(createMapProject(mapSize))),
            legend: { ...legend(), [String(field)]: value },
          }),
        ),
      );
      await pump();
      expect(toolbar.message()).toContain(`legend.${field}`);
      expect(store.project).toBe(identity);
      expect(checkpoint()).toEqual(before);
    }
    store.undo();
    expect(store.project.legend!.title).toBe(legend().title);
    store.redo();
    expect(store.project.legend!.title).toBe('Unsaved title');
    store.redo();
    expect(store.project.legend!.style).toBe('torn');
  });

  it('LG3 oversized panels expose a visible grip but clipped overflow cannot start a legend gesture', async () => {
    const value = {
      ...legend(),
      width: mapSize.width + 120,
      height: mapSize.height + 80,
      x: 0,
      y: 0,
    };
    await load(value);
    store.applyLegendEdit({ type: 'title', title: 'Redo title' });
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    store.selectTool('place-symbol');
    store.setLegendEditing(true);
    store.zoomAt({ x: viewport.width / 2, y: viewport.height / 2 }, 0.5);
    await pump();
    expect(paint().clips).toContainEqual({ x: 0, y: 0, ...mapSize });
    const grip = grips.at(-1);
    expect(grip).toBeDefined();
    expect.soft(grip!.x + grip!.width).toBeLessThanOrEqual(mapSize.width);
    expect.soft(grip!.y + grip!.height).toBeLessThanOrEqual(mapSize.height);
    const before = checkpoint();
    pointer('pointerdown', { x: mapSize.width + 30, y: 40 });
    pointer('pointermove', { x: mapSize.width - 80, y: 50 });
    pointer('pointerup', { x: mapSize.width - 80, y: 50 });
    expect(checkpoint()).toEqual(before);
    const count = store.project.symbols.length;
    pointer('pointerdown', { x: 25, y: 25 });
    pointer('pointermove', { x: 45, y: 50 });
    pointer('pointerup', { x: 45, y: 50 });
    expect(store.project.symbols.length).toBe(count);
    expect(checkpoint()).toEqual(before);
    const start = { x: mapSize.width - 1, y: mapSize.height - 1 };
    const layout = layoutLegend(value, measure);
    const delta = { x: -50, y: -30 };
    pointer('pointerdown', start);
    pointer('pointermove', { x: start.x + delta.x, y: start.y + delta.y });
    pointer('pointerup', { x: start.x + delta.x, y: start.y + delta.y });
    expect(store.project.legend).toEqual({
      ...value,
      width: layout.width + delta.x,
      height: layout.height + delta.y,
    });
    store.undo();
    expect(store.project.legend).toEqual(value);
  });

  it('LG3 a newly shown oversized default legend keeps defaults and map-only Fit with edit-mode panning', async () => {
    const size = { width: 96, height: 80 };
    store.loadProject(createMapProject(size));
    await pump();
    const toggle = root.querySelector<HTMLInputElement>('#map-legend')!;
    expect(toggle).not.toBeNull();
    toggle.click();
    await pump();
    const defaults = createLegend(size);
    expect.soft(store.project.legend).toEqual({ ...defaults, x: 0, y: 0 });
    store.resetView();
    expect(store.view()).toEqual(
      fitView(size.width, size.height, viewport.width, viewport.height),
    );
    store.setLegendEditing(true);
    const before = structuredClone(store.project.legend);
    const view = { ...store.view() };
    pointer('pointerdown', { x: 25, y: 25 }, 1);
    pointer('pointermove', { x: 35, y: 30 }, 1);
    pointer('pointerup', { x: 35, y: 30 }, 1);
    expect(store.view()).not.toEqual(view);
    expect(store.project.legend).toEqual(before);
    store.resetView();
    expect(store.view()).toEqual(
      fitView(size.width, size.height, viewport.width, viewport.height),
    );
  });

  it('LG3 settled editor text agrees with full PNG adjacent tiles and SVG at flush and oversized edges', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    const size = { width: EXPORT_TILE_SIZES[0] + 256, height: 256 };
    for (const oversized of [false, true]) {
      const base = { ...legend(), style: 'torn' as const, x: 0, y: 0 };
      const dimensions = layoutLegend(base, measure);
      const value = oversized
        ? { ...base, width: size.width + 100, height: size.height + 80 }
        : {
            ...base,
            x: size.width - dimensions.width,
            y: size.height - dimensions.height,
          };
      await load(value, size);
      store.setLegendEditing(true);
      await pump();
      const content = [
        value.title,
        ...value.entries.map((entry) => entry.label),
      ];
      const editor = content.map((title) => {
        const run = paint(title);
        expect.soft(run.clips).toContainEqual({ x: 0, y: 0, ...size });
        return { text: run.text, x: run.x, y: run.y, font: run.font };
      });
      const expected = layoutLegend(fitted(value, size), measure);
      expect(editor).toEqual([
        {
          text: expected.title.text,
          x: expected.title.x,
          y: expected.title.y,
          font: expected.title.font,
        },
        ...expected.rows.map((row) => row.text),
      ]);
      const captured = snapshotProject(store.project);
      await new PngEncoder().encode({ snapshot: captured });
      const png = encodedTexts.at(-1)!;
      expect(png.map(({ clips, ...run }) => run)).toEqual(editor);
      for (const run of png)
        expect(run.clips).toContainEqual({ x: 0, y: 0, ...size });
      const tiles = await new TileEncoder().prepareSnapshot(
        captured,
        undefined,
        undefined,
        { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
      );
      try {
        expect(tiles.grid.tiles.map((tile) => tile.x)).toEqual([
          0,
          EXPORT_TILE_SIZES[0],
        ]);
        for (const tile of tiles.grid.tiles) {
          await tiles.encodeTile(tile);
          const runs = encodedTexts.at(-1)!;
          expect(runs.map(({ clips, ...run }) => run)).toEqual(editor);
          for (const run of runs)
            expect(run.clips).toContainEqual({ x: 0, y: 0, ...size });
        }
      } finally {
        tiles.release();
      }
      const svg = new DOMParser().parseFromString(
        await read(await new SvgEncoder().encode(captured)),
        'image/svg+xml',
      );
      expect(svg.querySelector('parsererror')).toBeNull();
      const runs = [...svg.querySelectorAll('text')];
      expect(runs.map((run) => run.textContent)).toEqual(content);
      runs.forEach((run, index) => {
        expect(Number(run.getAttribute('x'))).toBeCloseTo(editor[index].x, 3);
        expect(Number(run.getAttribute('y'))).toBeCloseTo(editor[index].y, 3);
        expect(
          run.closest('[clip-path]'),
          'SVG title and rows remain map-clipped',
        ).not.toBeNull();
      });
    }
  });
});
