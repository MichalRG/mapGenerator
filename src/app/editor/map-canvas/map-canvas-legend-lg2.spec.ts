import { ComponentFixture, TestBed } from '@angular/core/testing';
import { fitView, mapToScreen } from '../../map/coordinates';
import { layoutLegend, type LegendTextMeasure } from '../../map/legend-layout';
import type { MapLegend } from '../../map/map-legend';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import * as legendMeasurement from '../legend-text-measure';
import { PngEncoder } from '../png-export';
import { MapCanvas } from './map-canvas';

type Lg2Legend = MapLegend & {
  columns?: 'auto' | 1 | 2 | 3 | 4;
  titleSize?: number;
  entrySize?: number;
};
type Box = { x: number; y: number; width: number; height: number };
type TextPaint = {
  text: string;
  x: number;
  y: number;
  font: string;
  clips: Box[];
};
const viewport = { width: 1024, height: 768 };
const measure: LegendTextMeasure = (text, font) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  const width = (text.length * size) / 2;
  return {
    width,
    left: 0,
    right: width,
    ascent: size * 0.75,
    descent: size * 0.25,
  };
};
function legacy(): Lg2Legend {
  return {
    visible: true,
    style: 'aged',
    title: 'Workspace key',
    titleFont: 'serif',
    x: 60,
    y: 40,
    width: 300,
    height: 160,
    entries: [{ kind: 'conifer', label: 'Forests' }],
  };
}
const frames = vi.hoisted(() => {
  const pending = new Map<number, FrameRequestCallback>();
  let serial = 0;
  return {
    install() {
      vi.stubGlobal(
        'requestAnimationFrame',
        (callback: FrameRequestCallback) => {
          pending.set(++serial, callback);
          return serial;
        },
      );
      vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
    },
    drain() {
      for (let turn = 0; turn < 40 && pending.size; turn++)
        for (const [id, callback] of [...pending])
          if (pending.delete(id)) callback(0);
      expect(pending.size, 'frame queue drained before restoring globals').toBe(
        0,
      );
    },
  };
});

describe('LG2 public mounted workspace gestures', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let root: HTMLElement;
  let host: HTMLElement;
  let store: EditorStore;
  let texts: TextPaint[];
  let grips: Box[];
  beforeEach(async () => {
    frames.install();
    texts = [];
    grips = [];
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
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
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
                return (
                  x: number,
                  y: number,
                  width: number,
                  height: number,
                ) => {
                  rectangles.push({ x, y, width, height });
                };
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
                  texts.push({
                    text,
                    x,
                    y,
                    font: String(state['font']),
                    clips: [...(state['clips'] as Box[])],
                  });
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
    await TestBed.configureTestingModule({
      imports: [MapCanvas],
      providers: [
        EditorStore,
        ...('LEGEND_TEXT_MEASURE' in legendMeasurement
          ? [{ provide: legendMeasurement.LEGEND_TEXT_MEASURE, useValue: measure }]
          : []),
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
  });
  afterEach(async () => {
    fixture?.destroy();
    fixture = undefined;
    root?.remove();
    TestBed.resetTestingModule();
    await pump();
    frames.drain();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function pump(): Promise<void> {
    for (let turn = 0; turn < 4; turn++) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      frames.drain();
    }
  }
  async function load(value: Lg2Legend): Promise<void> {
    const map = createMapProject({ width: 512, height: 512 });
    map.legend = value;
    store.loadProject(map);
    await pump();
  }
  async function mount(value = legacy()): Promise<void> {
    await load(value);
    fixture = TestBed.createComponent(MapCanvas);
    root = fixture.nativeElement;
    document.body.appendChild(root);
    fixture.detectChanges();
    await fixture.whenStable();
    await pump();
    expect(fixture.componentInstance.unsupported()).toBe(false);
    host = root.querySelector<HTMLElement>('.stage')!;
    expect(host).not.toBeNull();
    expect(texts.some((run) => run.text === value.title)).toBe(true);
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
    const screen = mapToScreen(store.view(), point);
    const event = new MouseEvent(type, {
      clientX: screen.x,
      clientY: screen.y,
      button,
      buttons: type === 'pointerup' ? 0 : button === 1 ? 4 : 1,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperties(event, {
      pointerId: { value: 1 },
      isPrimary: { value: true },
    });
    host.dispatchEvent(event);
  }
  function drag(
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): void {
    pointer('pointerdown', from);
    pointer('pointermove', to);
    pointer('pointerup', to);
  }
  function body(value = store.project.legend!): { x: number; y: number } {
    return { x: value.x + 20, y: value.y + 20 };
  }
  function grip(value = store.project.legend!): { x: number; y: number } {
    const box = layoutLegend(value, measure);
    return {
      x: Math.min(512, value.x + box.width) - 1,
      y: Math.min(512, value.y + box.height) - 1,
    };
  }
  function titlePaint(): TextPaint {
    const run = [...texts]
      .reverse()
      .find((paint) => paint.text === store.project.legend!.title);
    expect(run, 'legend artwork was drawn').toBeDefined();
    return run!;
  }
  function usableBody(): { x: number; y: number } {
    const value = store.project.legend!;
    const layout = layoutLegend(value, measure);
    const topLeft = mapToScreen(store.view(), { x: value.x, y: value.y });
    const bottomRight = mapToScreen(store.view(), {
      x: value.x + layout.width,
      y: value.y + layout.height,
    });
    const left = Math.max(0, topLeft.x),
      top = Math.max(0, topLeft.y);
    const right = Math.min(viewport.width, bottomRight.x),
      bottom = Math.min(viewport.height, bottomRight.y);
    expect(right - left, 'recover visible panel body').toBeGreaterThan(0);
    expect(bottom - top).toBeGreaterThan(0);
    const screen = {
      x: left + Math.min(4, (right - left) / 4),
      y: top + Math.min(4, (bottom - top) / 4),
    };
    expect(
      screen.x < bottomRight.x - 12 || screen.y < bottomRight.y - 12,
      'the recovered target is outside the resize grip',
    ).toBe(true);
    return {
      x: (screen.x - store.view().x) / store.view().scale,
      y: (screen.y - store.view().y) / store.view().scale,
    };
  }

  it('LG3 dragging beyond edges and corners previews and commits one reversible flush move', async () => {
    await mount();
    for (const position of [
      { x: -340, y: 40 },
      { x: 550, y: 40 },
      { x: 60, y: -200 },
      { x: 60, y: 550 },
      { x: -340, y: -200 },
      { x: 550, y: -200 },
      { x: -340, y: 550 },
      { x: 550, y: 550 },
    ]) {
      await load(legacy());
      store.zoomAt({ x: viewport.width / 2, y: viewport.height / 2 }, 1 / 3);
      store.panBy(17, -11);
      store.setLegendEditing(true);
      const before = structuredClone(store.project.legend!);
      const terrain = store.project.terrain.slice();
      const view = { ...store.view() };
      const from = body(before);
      const to = {
        x: from.x + position.x - before.x,
        y: from.y + position.y - before.y,
      };
      const fitted = layoutLegend(before, measure);
      const expected = {
        x: Math.max(0, Math.min(position.x, Math.max(0, 512 - fitted.width))),
        y: Math.max(0, Math.min(position.y, Math.max(0, 512 - fitted.height))),
      };
      pointer('pointerdown', from);
      texts = [];
      pointer('pointermove', to);
      await pump();
      expect(store.project.legend).toEqual(before);
      const preview = titlePaint();
      expect.soft(preview.x).toBeCloseTo(fitted.title.x + expected.x - before.x);
      expect.soft(preview.y).toBeCloseTo(fitted.title.y + expected.y - before.y);
      pointer('pointerup', to);
      await pump();
      expect(titlePaint()).toEqual(preview);
      expect(store.project.legend).toEqual({ ...before, ...expected });
      expect(store.view()).toEqual(view);
      expect(store.project.terrain).toEqual(terrain);
      expect(store.project.symbols).toEqual([]);
      store.undo();
      expect(store.project.legend).toEqual(before);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(store.project.legend).toEqual({ ...before, ...expected });
      store.setLegendEditing(true);
      drag(body(), { x: body().x + 10, y: body().y + 10 });
      expect(store.project.legend).toMatchObject({
        x: Math.min(expected.x + 10, Math.max(0, 512 - fitted.width)),
        y: Math.min(expected.y + 10, Math.max(0, 512 - fitted.height)),
      });
    }
  });

  it('LG3 normalized artwork is map-clipped before and after Finish without hidden hit targets', async () => {
    await mount({ ...legacy(), x: -340 });
    store.zoomAt({ x: viewport.width / 2, y: viewport.height / 2 }, 1 / 3);
    store.selectTool('place-symbol');
    store.setLegendEditing(true);
    await pump();
    const run = titlePaint();
    expect.soft(store.project.legend!.x).toBe(0);
    expect.soft(run.x).toBeGreaterThanOrEqual(0);
    expect.soft(run.clips).toContainEqual({ x: 0, y: 0, width: 512, height: 512 });
    expect(
      run.clips.every(
        (clip) =>
          run.x >= clip.x &&
          run.x <= clip.x + clip.width &&
          run.y >= clip.y &&
          run.y <= clip.y + clip.height,
      ),
      'the normalized title is inside its clip',
    ).toBe(true);
    expect(grips.length).toBeGreaterThan(0);
    texts = [];
    grips = [];
    store.setLegendEditing(false);
    await pump();
    const finished = titlePaint();
    expect(finished.clips).toContainEqual({ x: 0, y: 0, width: 512, height: 512 });
    expect(finished.text).toBe(legacy().title);
    expect(
      finished.clips.every(
        (clip) =>
          finished.x >= clip.x &&
          finished.x <= clip.x + clip.width &&
          finished.y >= clip.y &&
          finished.y <= clip.y + clip.height,
      ),
    ).toBe(true);
    expect(grips).toEqual([]);
    const before = structuredClone(store.project.legend!);
    drag(body(), { x: body().x + 20, y: body().y + 20 });
    expect(store.project.legend).toEqual(before);
    store.applyLegendEdit({ type: 'position', x: 60, y: 40 });
    store.applyLegendEdit({ type: 'visibility', visible: false });
    texts = [];
    grips = [];
    await pump();
    expect(
      texts.some(
        (paint) => paint.text === before.title || paint.text === 'Forests',
      ),
    ).toBe(false);
    expect(grips).toEqual([]);
    const inside = body();
    const symbolCount = store.project.symbols.length;
    pointer('pointerdown', inside);
    pointer('pointerup', inside);
    expect(store.project.symbols).toHaveLength(symbolCount + 1);
  });

  it('LG3 legacy Open is in-map after Fit and panned-away editing recovery does not edit the document', async () => {
    await mount();
    const text = JSON.stringify({
      ...JSON.parse(serializeProject(store.project)),
      legend: { ...legacy(), x: 5000.25, y: -4000.5 },
    });
    const opened = parseProjectFile(text);
    expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    await pump();
    const fitted = layoutLegend(legacy(), measure);
    const expected = { x: Math.max(0, 512 - fitted.width), y: 0 };
    expect(store.project.legend).toMatchObject(expected);
    expect(store.canUndo()).toBe(false);
    expect(store.documentDirty()).toBe(false);
    for (const navigate of [
      () => store.resetView(),
      () => store.panBy(3000, -2500),
    ]) {
      store.setLegendEditing(false);
      navigate();
      const oldView = { ...store.view() };
      const before = checkpoint();
      store.setLegendEditing(true);
      await pump();
      expect(store.view().scale).toBe(oldView.scale);
      if (oldView.x > viewport.width) expect(store.view()).not.toEqual(oldView);
      expect(checkpoint()).toEqual(before);
      const start = usableBody();
      drag(start, { x: start.x - 8, y: start.y + 8 });
      expect(store.project.legend!.x).toBeCloseTo(Math.max(0, expected.x - 8));
      store.undo();
      expect(store.project.legend!.x).toBe(expected.x);
    }
    store.setLegendEditing(false);
    store.resetView();
    expect(store.view()).toEqual(
      fitView(512, 512, viewport.width, viewport.height),
    );
  });

  it('LG2 entering edit mode with usable artwork already visible does not change the view', async () => {
    await mount();
    const view = { ...store.view() };
    const before = checkpoint();
    store.setLegendEditing(true);
    await pump();
    usableBody();
    expect(store.view()).toEqual(view);
    expect(checkpoint()).toEqual(before);
  });

  it('LG3 vertical Auto resize fits the preview and commits size and anchor in one history step', async () => {
    const value: Lg2Legend = {
      ...legacy(),
      columns: 'auto',
      x: 200,
      y: 12,
      width: 170,
      height: 480,
      entries: Array.from({ length: 8 }, (_, index) => ({
        kind: 'conifer',
        label: `Forest ${index}`,
      })),
    };
    await mount(value);
    store.zoomAt({ x: viewport.width / 2, y: viewport.height / 2 }, 1 / 3);
    store.setLegendEditing(true);
    const original = structuredClone(store.project.legend!);
    const before = checkpoint();
    const floor = layoutLegend(
      { ...value, height: 1, entries: value.entries.slice(0, 1) },
      measure,
    ).height;
    const start = grip();
    const finish = {
      x: start.x,
      y: start.y + floor - layoutLegend(value, measure).height,
    };
    texts = [];
    pointer('pointerdown', start);
    pointer('pointermove', finish);
    await pump();
    expect(checkpoint()).toEqual(before);
    const previewRows = value.entries.map((entry) =>
      [...texts].reverse().find((run) => run.text === entry.label)!,
    );
    expect(previewRows.every(Boolean), 'all preview rows were rendered').toBe(
      true,
    );
    expect(new Set(previewRows.map((run) => run.x)).size).toBe(
      value.entries.length,
    );
    const resized = { ...original, height: floor };
    const fitted = layoutLegend(resized, measure);
    const expected = {
      ...resized,
      x: Math.max(0, Math.min(original.x, 512 - fitted.width)),
      y: Math.max(0, Math.min(original.y, 512 - fitted.height)),
    };
    const preview = titlePaint();
    const expectedTitle = layoutLegend(expected, measure).title;
    expect.soft(preview.x).toBeCloseTo(expectedTitle.x);
    expect.soft(preview.y).toBeCloseTo(expectedTitle.y);
    pointer('pointerup', finish);
    await pump();
    expect(titlePaint()).toEqual(preview);
    expect(store.project.legend).toEqual(expected);
    const short = layoutLegend(store.project.legend!, measure);
    expect(short.height).toBe(floor);
    store.undo();
    expect(store.project.legend).toEqual(original);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.legend).toEqual(expected);
    store.setLegendEditing(true);
    const next = grip();
    const screenGrip = mapToScreen(store.view(), next);
    store.panBy(viewport.width - 24 - screenGrip.x, 0);
    drag(next, { x: next.x, y: next.y + original.height - floor });
    expect(store.project.legend).toEqual({ ...original, x: expected.x, y: expected.y });
    expect(layoutLegend(store.project.legend!, measure).width).toBeLessThan(
      short.width,
    );
  });

  it('LG2 committed editor columns and lettering match full PNG map-space text', async () => {
    const value: Lg2Legend = {
      ...legacy(),
      columns: 3,
      titleSize: 45.5,
      entrySize: 28.25,
      entries: [
        { kind: 'conifer', label: 'Forests' },
        { kind: 'city', label: 'Cities' },
        { kind: 'dot', label: 'Waypoints' },
        { kind: 'port', label: 'Harbours' },
        { kind: 'mountain', label: 'Peaks' },
      ],
    };
    await mount(value);
    texts = [];
    store.setLegendEditing(true);
    await pump();
    const content = [value.title, ...value.entries.map((entry) => entry.label)];
    const editor = content.map((label) => {
      const paint = [...texts].reverse().find((run) => run.text === label);
      expect(paint, `mounted artwork for ${label}`).toBeDefined();
      const { clips, ...run } = paint!;
      return run;
    });
    expect(editor[0].font).toContain('45.5px');
    expect(editor.slice(1).every((run) => run.font.includes('28.25px'))).toBe(
      true,
    );
    expect(new Set(editor.slice(1).map((run) => run.x)).size).toBeGreaterThan(
      1,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback) =>
        callback(new Blob(['PNG contract recording'], { type: 'image/png' })),
    );
    texts = [];
    await new PngEncoder().encode(store.project);
    expect(
      texts
        .filter((run) => content.includes(run.text))
        .map(({ clips, ...run }) => run),
    ).toEqual(editor);
  });

  it('LG2 cancelled and out-and-back gestures preserve document revision and available Redo', async () => {
    await mount();
    store.applyLegendEdit({ type: 'title', title: 'Redo title' });
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    store.setLegendEditing(true);
    const before = checkpoint();
    for (const resize of [false, true]) {
      const start = resize ? grip() : body();
      const moved = { x: start.x + 40, y: start.y + 30 };
      pointer('pointerdown', start);
      pointer('pointermove', moved);
      pointer('pointercancel', moved);
      expect(checkpoint()).toEqual(before);
      pointer('pointerdown', start);
      pointer('pointermove', moved);
      pointer('pointermove', start);
      pointer('pointerup', start);
      expect(checkpoint()).toEqual(before);
    }
    store.redo();
    expect(store.project.legend!.title).toBe('Redo title');
  });
});
