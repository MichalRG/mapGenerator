import { ComponentFixture, TestBed } from '@angular/core/testing';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { mapToScreen } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import type { PlacedRegion } from '../map/regions';
import { greyscaleColor } from '../map/themes';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore } from './editor-store';
import type { IconSource } from './icon-images';
import { MapCanvas } from './map-canvas/map-canvas';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

const frames = vi.hoisted(() => {
  const callbacks = new Map<number, FrameRequestCallback>();
  let serial = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callbacks.set(++serial, callback);
    return serial;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => callbacks.delete(id));
  return {
    drain(): void {
      for (let turn = 0; turn < 40 && callbacks.size; turn++) {
        for (const [id, callback] of [...callbacks]) if (callbacks.delete(id)) callback(0);
      }
      expect(callbacks.size, 'RG1 redraw and teardown frames drain').toBe(0);
    },
  };
});

type DrawOperation = [string, ...unknown[]];
interface Paint {
  operation: string;
  color: string;
  alpha: number;
  width: number;
  dash: number[];
  cap: unknown;
  rule: unknown;
  geometry: DrawOperation[];
}
interface Recording {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  paints: Paint[];
  ops: DrawOperation[];
}

function record(canvas: HTMLCanvasElement): Recording {
  const paints: Paint[] = [], ops: DrawOperation[] = [];
  let geometry: DrawOperation[] = [], dash: number[] = [];
  let pixels = new Uint8ClampedArray(0);
  const state: Record<string, unknown> = {
    canvas, globalAlpha: 1, lineWidth: 1, fillStyle: '#000000', strokeStyle: '#000000',
  };
  const stack: Array<{ state: Record<string, unknown>; dash: number[] }> = [];
  const ensurePixels = (): void => {
    if (pixels.length !== canvas.width * canvas.height * 4) pixels = new Uint8ClampedArray(canvas.width * canvas.height * 4);
  };
  const context = new Proxy(state, {
    get(target, property): unknown {
      const key = String(property);
      if (key in target) return target[key];
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (key === 'getLineDash') return () => [...dash];
      if (key === 'createPattern') return () => ({ setTransform: () => undefined });
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
      if (key === 'createImageData') return (width: number, height: number) => ({
        width, height, data: new Uint8ClampedArray(width * height * 4),
      });
      if (key === 'putImageData') return (image: ImageData, x: number, y: number): void => {
        ensurePixels();
        for (let row = 0; row < image.height; row++) for (let col = 0; col < image.width; col++) {
          if (x + col < 0 || y + row < 0 || x + col >= canvas.width || y + row >= canvas.height) continue;
          const from = (row * image.width + col) * 4, to = ((y + row) * canvas.width + x + col) * 4;
          pixels.set(image.data.subarray(from, from + 4), to);
        }
      };
      if (key === 'getImageData') return (x: number, y: number, width: number, height: number) => {
        ensurePixels();
        const data = new Uint8ClampedArray(width * height * 4);
        for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
          if (x + col < 0 || y + row < 0 || x + col >= canvas.width || y + row >= canvas.height) continue;
          const from = ((y + row) * canvas.width + x + col) * 4;
          data.set(pixels.subarray(from, from + 4), (row * width + col) * 4);
        }
        return { width, height, data };
      };
      return (...args: unknown[]): void => {
        ops.push([key, ...args]);
        if (key === 'save') stack.push({ state: { ...state }, dash: [...dash] });
        if (key === 'restore') {
          const previous = stack.pop();
          if (!previous) throw new Error('Unbalanced export recording context');
          for (const name of Object.keys(state)) delete state[name];
          Object.assign(state, previous.state);
          dash = previous.dash;
        }
        if (key === 'beginPath') geometry = [];
        if (key === 'setLineDash') dash = [...args[0] as number[]];
        if (['moveTo', 'lineTo', 'bezierCurveTo', 'closePath', 'rect', 'arc'].includes(key)) geometry.push([key, ...args]);
        if (key === 'fill' || key === 'stroke') paints.push({
          operation: key, color: String(state[key === 'fill' ? 'fillStyle' : 'strokeStyle']),
          alpha: Number(state['globalAlpha']), width: Number(state['lineWidth']), cap: state['lineCap'],
          dash: [...dash], rule: args[0], geometry: geometry.map((op) => [...op]),
        });
      };
    },
    set(target, property, value): boolean {
      target[String(property)] = value;
      ops.push([`set:${String(property)}`, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { canvas, context, paints, ops };
}

function textOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('RG1 could not read SVG'));
    reader.readAsText(blob);
  });
}

describe('RG1 shared canvas and image output', () => {
  let fixture: ComponentFixture<MapCanvas> | undefined;
  let store: EditorStore;
  let records: Map<HTMLCanvasElement, Recording>;
  let encoded: HTMLCanvasElement[];
  const fillColor = '#1259a3', borderColor = '#e53572', width = 3.125, opacity = 37.5;

  beforeEach(async () => {
    records = new Map();
    encoded = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let found = records.get(this);
      if (!found) { found = record(this); records.set(this, found); }
      return found.context;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['RG1 recording'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(256);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
  });

  afterEach(() => {
    if (fixture) {
      const root = fixture.nativeElement as HTMLElement;
      fixture.destroy();
      root.remove();
      fixture = undefined;
    }
    frames.drain();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  async function settle(): Promise<void> {
    fixture!.detectChanges();
    await fixture!.whenStable();
    fixture!.detectChanges();
    frames.drain();
  }

  function assertPaints(recording: Recording, monochrome: boolean, points: PlacedRegion['points']): Paint {
    const fill = recording.paints.find((p) => p.operation === 'fill' && p.color.toLowerCase() === (monochrome ? greyscaleColor(fillColor) : fillColor));
    const stroke = recording.paints.find((p) => p.operation === 'stroke' && p.color.toLowerCase() === (monochrome ? greyscaleColor(borderColor) : borderColor));
    expect(fill, 'region custom fill reaches this output').toBeDefined();
    expect(stroke, 'region custom border reaches this output').toBeDefined();
    expect(fill).toMatchObject({ alpha: opacity / 100, rule: 'evenodd' });
    expect(stroke).toMatchObject({ alpha: 1, width, cap: 'round', dash: [3 * width, 2 * width, 0, 2 * width] });
    expect(fill!.geometry).toEqual(stroke!.geometry);
    expect(fill!.geometry.filter((op) => op[0] === 'closePath')).toHaveLength(2);
    expect(fill!.geometry.filter((op) => op[0] === 'moveTo')).toEqual([
      ['moveTo', points[0].x, points[0].y], ['moveTo', points[4].x, points[4].y],
    ]);
    for (const point of points) {
      expect(fill!.geometry.some((op) => op[0] === 'bezierCurveTo' && op[op.length - 2] === point.x && op[op.length - 1] === point.y)).toBe(true);
    }
    expect(recording.ops).toContainEqual(['rect', 0, 0, store.project.width, store.project.height]);
    expect(recording.ops.some((op) => op[0] === 'clip')).toBe(true);
    return fill!;
  }

  it('RG1 preserves styled ring artwork across mounted canvas PNG adjacent tiles SVG and pending snapshots', async () => {
    const tileSize = EXPORT_TILE_SIZES[0];
    const project = createMapProject({ width: tileSize + 4, height: 64 });
    const points = [
      { x: 0, y: 8 }, { x: project.width, y: 8 }, { x: project.width, y: 56 }, { x: 0, y: 56 },
      { x: tileSize - 20, y: 20 }, { x: tileSize - 4, y: 20 }, { x: tileSize - 4, y: 44 }, { x: tileSize - 20, y: 44 },
    ];
    const item: PlacedRegion = Object.assign({
      kind: 'region' as const, color: 'violet' as const, borderStyle: 'solid' as const,
      points, ringStarts: [0, 4], name: 'Strait realm',
    }, { borderStyle: 'dash-dot', fillColor, borderColor, borderWidth: width, fillOpacity: opacity });
    project.regions.push(item);
    store.loadProject(project);
    store.selectTool('select-region');
    fixture = TestBed.createComponent(MapCanvas);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    await settle();
    expect(fixture.componentInstance.unsupported()).toBe(false);

    for (const theme of ['coloured', 'monochrome', 'coloured'] as const) {
      for (const recording of records.values()) { recording.paints.length = 0; recording.ops.length = 0; }
      if (store.theme() === theme) {
        store.setTheme(theme === 'coloured' ? 'parchment' : 'coloured');
        await settle();
        for (const recording of records.values()) { recording.paints.length = 0; recording.ops.length = 0; }
      }
      store.setTheme(theme);
      await settle();
      expect(store.canvasMessage()).toBe('');
      expect(Array.from(records.values()).some((r) => r.paints.some((p) =>
        p.rule === 'evenodd' && p.geometry.filter((op) => op[0] === 'closePath').length === project.regions[0].ringStarts!.length)),
      'mounted canvas paints the committed ring geometry').toBe(true);
      const monochrome = theme === 'monochrome';
      const live = Array.from(records.values()).find((r) =>
        r.paints.some((p) => p.operation === 'fill' && p.alpha === opacity / 100));
      expect(live, 'mounted canvas drew the styled region').toBeDefined();
      assertPaints(live!, monochrome, points);
      encoded.length = 0;
      await TestBed.inject(PngEncoder).encode(project, undefined, undefined, { format: 'png', scale: 1 });
      expect(encoded).toHaveLength(1);
      const png = records.get(encoded[0])!;
      const pngFill = assertPaints(png, monochrome, points);
      expect(pngFill.geometry).toEqual(live!.paints.find((p) => p.operation === 'fill' && p.alpha === opacity / 100)?.geometry);

      const tiles = await TestBed.inject(TileEncoder).prepareSnapshot(project, undefined, undefined, { format: 'png', scale: 1, tileSize });
      try {
        expect(tiles.grid.tiles.map((tile) => tile.x)).toEqual([0, tileSize]);
        for (const tile of tiles.grid.tiles) {
          encoded.length = 0;
          await tiles.encodeTile(tile);
          expect(encoded).toHaveLength(1);
          const drawing = records.get(encoded[0])!;
          expect(assertPaints(drawing, monochrome, points).geometry).toEqual(pngFill.geometry);
          expect(drawing.ops.some((op) => op[0] === 'translate' && Number(op[1]) + 0 === -tile.x + 0 && Number(op[2]) + 0 === -tile.y + 0)).toBe(true);
        }
      } finally { tiles.release(); }

      const xml = new DOMParser().parseFromString(await textOf(await TestBed.inject(SvgEncoder).encode(project)), 'image/svg+xml');
      expect(xml.querySelector('parsererror')).toBeNull();
      const fill = Array.from(xml.querySelectorAll('path')).find((path) =>
        path.getAttribute('fill')?.toLowerCase() === (monochrome ? greyscaleColor(fillColor) : fillColor));
      const stroke = Array.from(xml.querySelectorAll('path')).find((path) =>
        path.getAttribute('stroke')?.toLowerCase() === (monochrome ? greyscaleColor(borderColor) : borderColor));
      expect(fill, 'SVG retains a vector custom fill').toBeDefined();
      expect(stroke, 'SVG retains a vector custom border').toBeDefined();
      expect(Number(fill!.getAttribute('fill-opacity') ?? fill!.getAttribute('opacity'))).toBe(opacity / 100);
      expect(fill!.getAttribute('fill-rule')).toBe('evenodd');
      expect(Number(stroke!.getAttribute('stroke-width'))).toBe(width);
      expect(stroke!.getAttribute('stroke-linecap')).toBe('round');
      expect(stroke!.getAttribute('stroke-dasharray')?.split(/[ ,]+/).map(Number)).toEqual([3 * width, 2 * width, 0, 2 * width]);
      expect((fill!.getAttribute('d')?.match(/M/g) ?? [])).toHaveLength(2);
      expect(fill!.closest('[clip-path]')).not.toBeNull();
    }

    const root = fixture.nativeElement as HTMLElement;
    const host = root.querySelector<HTMLElement>('.stage');
    expect(host).not.toBeNull();
    vi.spyOn(host!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 256));
    for (const style of [
      { border: 'dashed', opacity: 20 }, { border: 'solid', opacity: 0 },
      { border: 'none', opacity: 20 }, { border: 'none', opacity: 0 },
    ]) {
      for (const recording of records.values()) { recording.paints.length = 0; recording.ops.length = 0; }
      store.selectTool('select-region');
      store.selectRegionAt({ x: 30, y: 32 });
      store.endRegionDrag();
      expect(store.selectedRegion()?.name).toBe('Strait realm');
      store.setRegionBorderStyle(style.border);
      (store as EditorStore & { setRegionFillOpacity(value: unknown): boolean }).setRegionFillOpacity(style.opacity);
      await settle();
      const pointer = mapToScreen(store.view(), { x: 30, y: 32 });
      host!.dispatchEvent(new MouseEvent('pointermove', { clientX: pointer.x, clientY: pointer.y, bubbles: true }));
      await settle();
      expect(root.querySelector('[role="tooltip"]')?.textContent).toBe('Strait realm');
      for (const point of points) {
        expect(Array.from(records.values()).some((recording) => recording.ops.some((op) =>
          op[0] === 'arc' && op[1] === point.x && op[2] === point.y))).toBe(true);
      }
    }
    store.setRegionBorderStyle('dash-dot');
    (store as EditorStore & { setRegionFillOpacity(value: unknown): boolean }).setRegionFillOpacity(opacity);
    store.selectTool('draw-region');
    const draw = store as EditorStore & {
      setRegionFillColor(value: unknown): boolean;
      setRegionFillOpacity(value: unknown): boolean;
      setRegionBorderColor(value: unknown): boolean;
    };
    const draftColor = '#36a729';
    draw.setRegionFillColor(draftColor);
    draw.setRegionFillOpacity(55);
    for (const point of [{ x: 200, y: 16 }, { x: 300, y: 16 }, { x: 250, y: 48 }]) store.addRegionPoint(point);
    await settle();
    expect(Array.from(records.values()).some((recording) =>
      recording.paints.some((p) => p.operation === 'fill' && p.color === draftColor && p.alpha === 0.55))).toBe(true);
    for (const recording of records.values()) { recording.paints.length = 0; recording.ops.length = 0; }
    draw.setRegionBorderColor('#192ab3');
    store.setRegionBorderStyle('dotted');
    await settle();
    expect(Array.from(records.values()).some((recording) => recording.paints.some((p) =>
      p.operation === 'stroke' && p.color.toLowerCase() === '#192ab3' && p.cap === 'round' &&
      p.dash.length === 2 && p.dash[0] === 0 && p.dash[1] === 2 * p.width))).toBe(true);
    encoded.length = 0;
    await TestBed.inject(PngEncoder).encode(project, undefined, undefined, { format: 'png', scale: 1 });
    expect(encoded).toHaveLength(1);
    const withoutDraft = records.get(encoded[0])!;
    assertPaints(withoutDraft, false, points);
    expect(withoutDraft.paints.some((p) => p.color === draftColor)).toBe(false);
    const draftlessSvg = new DOMParser().parseFromString(await textOf(await TestBed.inject(SvgEncoder).encode(project)), 'image/svg+xml');
    expect(draftlessSvg.querySelector(`path[fill="${fillColor}"]`)).not.toBeNull();
    expect(draftlessSvg.querySelector(`path[fill="${draftColor}"]`)).toBeNull();
    expect(store.cancelRegion()).toBe(true);
    await settle();

    project.assets = [{ id: 'icon-1', name: 'Owner icon', data: 'data:image/png;base64,AA==' }];
    project.symbols.push({ kind: 'custom', asset: 'icon-1', x: 20, y: 20, scale: 1 });
    let resolveIcon: ((icon: SymbolIcon) => void) | undefined;
    const icons: IconSource = { load: () => new Promise<SymbolIcon>((resolve) => { resolveIcon = resolve; }) };
    encoded.length = 0;
    const pending = TestBed.inject(PngEncoder).encode(project, icons);
    Object.assign(project.regions[0], { fillColor: '#fefefe', borderColor: '#010101', borderWidth: 8, fillOpacity: 100 });
    expect(resolveIcon).toBeDefined();
    resolveIcon!({ image: document.createElement('canvas'), width: 4, height: 4 });
    await pending;
    expect(encoded).toHaveLength(1);
    assertPaints(records.get(encoded[0])!, false, points);
  });
});
