import { TestBed } from '@angular/core/testing';
import { EXPORT_FORMATS, EXPORT_SCALES } from '../map/export-options';
import { EXPORT_TILE_SIZES, TILED_EXPORT_SCALES } from '../map/export-tile-choices';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildRegionOutline } from '../map/region-geometry';
import { drawRegion, type RegionContext } from '../map/region-render';
import type { PlacedRegion } from '../map/regions';
import { MAP_THEMES, setProjectTheme, type MapTheme } from '../map/themes';
import type { SymbolIcon } from '../map/symbol-render';
import { EditorStore } from './editor-store';
import { FileDownload } from './file-download';
import type { IconSource } from './icon-images';
import { MapImageExporter } from './map-image-export';
import { PngEncoder, buildMapLayers, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type RegionExportOperation = [string, ...unknown[]];
interface RegionExportPaint {
  operation: string;
  alpha: unknown;
  color: unknown;
}
interface RegionExportRecording {
  width: number;
  height: number;
  log: RegionExportOperation[];
  paints: RegionExportPaint[];
  context: Record<string, unknown>;
}

const regionsOf = (project: MapProject): PlacedRegion[] =>
  (project as unknown as { regions: PlacedRegion[] }).regions;

function fixtureProject(): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  Object.assign(project, { regions: [{
    kind: 'province', color: 'berry', borderStyle: 'dashed',
    points: [{ x: 12, y: 12 }, { x: 52, y: 12 }, { x: 32, y: 40 }],
    name: 'Unpainted region name', description: 'Unpainted region description',
  }] });
  return project;
}

function record(width = 0, height = 0, failCurve = false): RegionExportRecording {
  const log: RegionExportOperation[] = [];
  const paints: RegionExportPaint[] = [];
  const state: Record<string, unknown> = { globalAlpha: 1 };
  const stack: Record<string, unknown>[] = [];
  const context = new Proxy(state, {
    get(target, key): unknown {
      if (key in target) return target[String(key)];
      const name = String(key);
      if (name === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      if (name === 'measureText') return (text: string) => ({ width: text.length * 8 });
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        if (name === 'save') stack.push({ ...state });
        if (name === 'restore') {
          const saved = stack.pop();
          if (saved) {
            for (const property of Object.keys(state)) delete state[property];
            Object.assign(state, saved);
          }
        }
        if (name === 'fill' || name === 'stroke') paints.push({
          operation: name, alpha: state['globalAlpha'],
          color: state[name === 'fill' ? 'fillStyle' : 'strokeStyle'],
        });
        if (failCurve && name === 'bezierCurveTo') throw new Error('test-owned region drawing failure');
      };
    },
    set(target, key, value): boolean {
      target[String(key)] = value;
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { width, height, log, paints, context };
}

const curves = (recording: RegionExportRecording): RegionExportOperation[] =>
  recording.log.filter((op) => op[0] === 'bezierCurveTo');

function pure(project: MapProject, theme: MapTheme): RegionExportRecording {
  const recording = record();
  for (const region of regionsOf(project)) drawRegion(recording.context as unknown as RegionContext, region, buildRegionOutline(region.points), theme);
  expect(curves(recording).length).toBeGreaterThan(0);
  return recording;
}

function textOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read export'));
    reader.readAsText(blob);
  });
}

describe('M2 region image export contract', () => {
  let recordings: RegionExportRecording[];
  let failCurve: boolean;

  beforeEach(() => {
    recordings = [];
    failCurve = false;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const recording = record(this.width, this.height, failCurve);
      recordings.push(recording);
      return recording.context;
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, type) => callback(new Blob(['encoded'], { type: type ?? 'image/png' })));
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  });

  afterEach(() => vi.restoreAllMocks());

  it('M2 PNG and JPEG at every single scale use the pure region curves paints and map clip', async () => {
    const encoder = TestBed.inject(PngEncoder);
    for (const theme of MAP_THEMES) {
      const project = fixtureProject();
      setProjectTheme(project, theme);
      const expected = pure(project, theme);
      for (const format of EXPORT_FORMATS) {
        for (const scale of EXPORT_SCALES) {
          recordings = [];
          await encoder.encode(project, undefined, undefined, { format, scale });
          const drawing = recordings.find((r) => curves(r).length > 0);
          expect(drawing, `${theme} ${format} ${scale}`).toBeDefined();
          if (!drawing) throw new Error('Regions not drawn');
          expect(drawing.width).toBe(project.width * scale);
          expect(drawing.height).toBe(project.height * scale);
          expect(curves(drawing)).toEqual(curves(expected));
          expect(drawing.paints.filter((p) => p.operation === 'fill' && p.alpha === 0.2)).toEqual(expected.paints.filter((p) => p.operation === 'fill'));
          const regionStroke = expected.paints.find((p) => p.operation === 'stroke');
          expect(drawing.paints).toContainEqual(regionStroke);
          expect(drawing.log).toContainEqual(['rect', 0, 0, project.width, project.height]);
          expect(drawing.log.some((op) => op[0] === 'clip')).toBe(true);
          expect(drawing.log.filter((op) => op[0] === 'setLineDash')).toContainEqual(['setLineDash', [1, 5]]);
          expect(drawing.log.filter((op) => ['fillText', 'strokeText'].includes(op[0]))).toEqual([]);
        }
      }
    }
  });

  it('M2 tiled PNG and JPEG preserve full map-space curves on both sides of a tile seam at every scale', async () => {
    const encoder = TestBed.inject(TileEncoder);
    const tileSize = EXPORT_TILE_SIZES[0];
    for (const format of EXPORT_FORMATS) {
      for (const scale of TILED_EXPORT_SCALES) {
        const project = createMapProject({ width: tileSize / scale + 4, height: 16 });
        const seam = tileSize / scale;
        Object.assign(project, { regions: [{
          kind: 'region', color: 'violet', borderStyle: 'solid',
          points: [{ x: seam - 8, y: 2 }, { x: seam + 2, y: 2 }, { x: seam + 2, y: 14 }, { x: seam - 8, y: 14 }],
        }] });
        const expected = pure(project, 'coloured');
        recordings = [];
        const job = await encoder.prepareSnapshot(snapshotProject(project), undefined, undefined, { format, scale, tileSize });
        try {
          expect(job.grid.columns).toBeGreaterThan(1);
          for (const tile of job.grid.tiles) await job.encodeTile(tile);
          const drawn = recordings.filter((r) => curves(r).length > 0);
          expect(drawn.length).toBe(job.grid.tiles.length);
          for (const recording of drawn) expect(curves(recording)).toEqual(curves(expected));
          for (const tile of job.grid.tiles) expect(drawn.some((r) => r.log.some((op) => op[0] === 'translate' && Number(op[1]) + 0 === -tile.x + 0 && Number(op[2]) + 0 === -tile.y + 0))).toBe(true);
        } finally {
          job.release();
        }
      }
    }
  });

  it('M2 SVG keeps region fills and borders vector and honours visibility without painting notes', async () => {
    const project = fixtureProject();
    const encoder = TestBed.inject(SvgEncoder);
    const visible = new DOMParser().parseFromString(await textOf(await encoder.encode(project)), 'image/svg+xml');
    const paths = Array.from(visible.querySelectorAll('path')).filter((p) => /C/i.test(p.getAttribute('d') ?? ''));
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.some((p) => Number(p.getAttribute('fill-opacity') ?? p.getAttribute('opacity')) === 0.2)).toBe(true);
    expect(paths.some((p) => p.hasAttribute('stroke-dasharray'))).toBe(true);
    expect(visible.documentElement.textContent).not.toContain('Unpainted region name');
    expect(visible.documentElement.textContent).not.toContain('Unpainted region description');
    Object.assign(project.settings, { lockedLayers: ['regions'] });
    expect(await textOf(await encoder.encode(project))).toBe(await textOf(await encoder.encode(fixtureProject())));
    Object.assign(project.settings, { hiddenLayers: ['regions'] });
    const hidden = new DOMParser().parseFromString(await textOf(await encoder.encode(project)), 'image/svg+xml');
    expect(hidden.documentElement.nodeName.toLowerCase()).toBe('svg');
    expect(Array.from(hidden.querySelectorAll('path')).some((p) => /C/i.test(p.getAttribute('d') ?? ''))).toBe(false);
  });

  it('M2 exports retain copied region points styles and notes while icon decoding is pending', async () => {
    const project = fixtureProject();
    project.assets = [{ id: 'icon-1', name: 'Owner icon', data: 'data:image/png;base64,AA==' }];
    project.symbols.push({ kind: 'custom', asset: 'icon-1', x: 20, y: 20, scale: 1 });
    const expected = pure(project, 'coloured');
    let resolve!: (icon: SymbolIcon) => void;
    const icons: IconSource = { load: () => new Promise<SymbolIcon>((done) => { resolve = done; }) };
    const pending = TestBed.inject(PngEncoder).encode(project, icons);
    const snapshot = snapshotProject(project);
    regionsOf(project)[0].points[0].x = 4;
    regionsOf(project)[0].color = 'gold';
    regionsOf(project)[0].name = 'Changed';
    expect(regionsOf(snapshot)[0].points[0].x).toBe(12);
    expect(regionsOf(snapshot)[0].name).toBe('Unpainted region name');
    resolve({ image: document.createElement('canvas'), width: 4, height: 4 });
    await pending;
    const drawing = recordings.find((r) => curves(r).length > 0);
    expect(drawing).toBeDefined();
    if (!drawing) throw new Error('Missing region drawing');
    expect(curves(drawing)).toEqual(curves(expected));
    expect(drawing.paints).toContainEqual(expected.paints.find((p) => p.operation === 'fill'));
    expect(curves(pure(project, 'coloured'))).not.toEqual(curves(expected));
  });

  it('M2 region build and draw failures report the region reason without downloading partial exports', async () => {
    const download = vi.fn();
    TestBed.configureTestingModule({ providers: [EditorStore, { provide: FileDownload, useValue: { download } }] });
    const store = TestBed.inject(EditorStore);
    const exporter = TestBed.inject(MapImageExporter);
    store.loadProject(fixtureProject());
    const encoder = TestBed.inject(PngEncoder);
    const buildProject = fixtureProject();
    Object.defineProperty(regionsOf(buildProject)[0], 'points', {
      get: () => { throw new Error('test-owned region building failure'); },
    });
    const buildSeam = vi.spyOn(encoder, 'encode').mockImplementation(async () => {
      buildMapLayers(buildProject, 'coloured');
      return new Blob(['must not be delivered']);
    });
    await exporter.run(store);
    expect(store.exportStatus()).toContain('the regions could not be drawn');
    expect(download).not.toHaveBeenCalled();
    buildSeam.mockRestore();
    failCurve = true;
    for (const layout of ['single', 'tiles']) {
      store.setExportLayout(layout);
      for (const format of EXPORT_FORMATS) {
        store.setExportFormat(format);
        await exporter.run(store);
        expect(store.exportStatus()).toContain('the regions could not be drawn');
        expect(download).not.toHaveBeenCalled();
      }
    }
  });
});
