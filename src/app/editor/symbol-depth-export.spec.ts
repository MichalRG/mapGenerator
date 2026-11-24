import { TestBed } from '@angular/core/testing';
import { iconDataUrl, type MapAsset } from '../map/assets';
import { tileGrid } from '../map/export-tiles';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { drawSymbols, type SymbolIcon } from '../map/symbol-render';
import { hitTestSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import type { IconSource } from './icon-images';
import { GazetteerIndex } from './places-panel/gazetteer';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type ExportDepthOp = [string, ...unknown[]];
interface ExportDepthRecording {
  canvas: HTMLCanvasElement;
  log: ExportDepthOp[];
  ctx: CanvasRenderingContext2D;
}

const EXPECTED = ['upper', 'castle', 'left', 'tie-first', 'tie-last'];
const TILE_SIZE = 128;

function mixedMap(): MapProject {
  const project = createMapProject({ width: TILE_SIZE * 2, height: TILE_SIZE });
  project.assets = ['tie-first', 'tie-last', 'upper', 'left'].map((id, index): MapAsset => ({
    id,
    name: id,
    data: iconDataUrl(
      'svg',
      new TextEncoder().encode(
        `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${['red', 'blue', 'green', 'black'][index]}"/></svg>`,
      ),
    ),
  }));
  project.symbols.push(
    { kind: 'custom', asset: 'tie-first', x: TILE_SIZE, y: 120, scale: 1, name: 'Zulu' },
    { kind: 'castle', x: 120, y: 100, scale: 2, name: 'Alpha' },
    { kind: 'custom', asset: 'tie-last', x: TILE_SIZE, y: 120, scale: 1 },
    { kind: 'custom', asset: 'upper', x: TILE_SIZE, y: 80, scale: 2 },
    { kind: 'custom', asset: 'left', x: 110, y: 120, scale: 1 },
  );
  return project;
}

function readText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('O1 could not read exported SVG'));
    reader.readAsText(blob);
  });
}

describe('O1 independent export and storage contracts', () => {
  let recordings: Map<HTMLCanvasElement, ExportDepthRecording>;
  let encoded: HTMLCanvasElement[];
  let icons: Map<string, SymbolIcon>;
  let source: IconSource;
  let png: PngEncoder;
  let svg: SvgEncoder;
  let tiles: TileEncoder;

  beforeEach(() => {
    recordings = new Map();
    encoded = [];
    icons = new Map();
    source = {
      load: async (asset) => {
        let ready = icons.get(asset.id);
        if (!ready) {
          ready = { image: document.createElement('img'), width: 64, height: 64 };
          icons.set(asset.id, ready);
        }
        return ready;
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const known = recordings.get(this);
      if (known) return known.ctx;
      const log: ExportDepthOp[] = [];
      const ctx = new Proxy(
        {},
        {
          get: (_target, key) => {
            if (key === 'createImageData')
              return (width: number, height: number) => ({
                width,
                height,
                data: new Uint8ClampedArray(width * height * 4),
              });
            if (key === 'measureText') return () => ({ width: 8 });
            return (...args: unknown[]) => {
              log.push([String(key), ...args]);
            };
          },
          set: (_target, key, value) => {
            log.push([`set:${String(key)}`, value]);
            return true;
          },
        },
      ) as CanvasRenderingContext2D;
      recordings.set(this, { canvas: this, log, ctx });
      return ctx;
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      encoded.push(this);
      callback(new Blob(['O1 encoded raster'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AAAA');
    png = TestBed.inject(PngEncoder);
    svg = TestBed.inject(SvgEncoder);
    tiles = TestBed.inject(TileEncoder);
  });

  afterEach(() => vi.restoreAllMocks());

  function sequence(log: readonly ExportDepthOp[]): string[] {
    const result: string[] = [];
    for (const op of log) {
      if (op[0] === 'drawImage') {
        for (const [id, ready] of icons) if (op[1] === ready.image) result.push(id);
      }
      // The fixture contains one built-in and no other vector item; tile-origin translations are
      // outside its save/translate/scale drawing block.
      if (op[0] === 'scale' && op[1] === 2 && op[2] === 2) result.push('castle');
    }
    return result;
  }

  function outputSequence(): string[] {
    const canvas = encoded[encoded.length - 1];
    const recording = recordings.get(canvas);
    if (!recording) throw new Error('O1 encoded output canvas was not recorded');
    return sequence(recording.log);
  }

  it('O1 PNG independently paints the unsorted mixed overlap in depth and tie order', async () => {
    await png.encode(mixedMap(), source);
    expect(outputSequence()).toEqual(EXPECTED);
  });

  it('O1 adjoining tiles independently preserve the same mixed overlap foreground', async () => {
    const project = mixedMap();
    const grid = tileGrid(project.width, project.height, 1, TILE_SIZE);
    if (!grid.ok) throw new Error(grid.reason);
    const job = await tiles.prepareSnapshot(snapshotProject(project), source, undefined, {
      format: 'png',
      scale: 1,
      tileSize: TILE_SIZE,
    });
    try {
      expect(job.grid.tiles).toEqual(grid.tiles);
      const seam = job.grid.tiles.find((tile) => tile.column === 2)?.x;
      expect(seam).toBe(TILE_SIZE);
      for (const symbol of project.symbols) {
        expect(hitTestSymbol([symbol], { x: TILE_SIZE - 0.01, y: 110 })).toBe(0);
        expect(hitTestSymbol([symbol], { x: TILE_SIZE + 0.01, y: 110 })).toBe(0);
      }
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        expect(outputSequence(), `tile ${tile.column},${tile.row}`).toEqual(EXPECTED);
      }
    } finally {
      job.release();
    }
  });

  it('O1 SVG document independently paints built-in marks and icon identities in depth order', async () => {
    const project = mixedMap();
    const text = await readText(await svg.encode(project, source));
    const document = new DOMParser().parseFromString(text, 'image/svg+xml');
    expect(document.documentElement.localName).toBe('svg');
    const sequence: string[] = [];
    for (const element of Array.from(document.getElementsByTagName('*'))) {
      if (element.closest('defs, pattern, clipPath')) continue;
      if (element.localName === 'image' || element.localName === 'use') {
        let href = element.getAttribute('href') ?? element.getAttribute('xlink:href');
        if (href?.startsWith('#')) {
          const definition = document.getElementById(href.slice(1));
          expect(definition, 'painted image reference resolves').not.toBeNull();
          href = definition?.getAttribute('href') ?? definition?.getAttribute('xlink:href') ?? null;
        }
        const asset = project.assets?.find((entry) => entry.data === href);
        if (asset) sequence.push(asset.id);
      } else if (element.localName === 'path' && sequence[sequence.length - 1] !== 'castle') {
        sequence.push('castle');
      }
    }
    expect(sequence).toEqual(EXPECTED);
  });

  it('O1 old mixed files retain records version and Places identity after drawing hits and exports', async () => {
    const original = serializeProject(mixedMap());
    const opened = parseProjectFile(original);
    expect(opened.ok).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    const store = new EditorStore();
    store.loadProject(opened.project);
    const project = store.project;
    const references = project.symbols.slice();
    expect(project.symbols.map((symbol) => symbol.asset ?? symbol.kind)).toEqual([
      'tie-first',
      'castle',
      'tie-last',
      'upper',
      'left',
    ]);
    const rows = new GazetteerIndex().rows(project);
    expect(rows.map((row) => row.name)).toEqual(['Alpha', 'Zulu']);
    const retained = rows[1];
    await Promise.all(project.assets!.map((asset) => source.load(asset)));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('O1 drawing context missing');
    drawSymbols(ctx, project.symbols, undefined, (id) => icons.get(id));
    hitTestSymbol(project.symbols, { x: TILE_SIZE, y: 110 });
    await png.encode(project, source);
    await svg.encode(project, source);
    const job = await tiles.prepareSnapshot(snapshotProject(project), source, undefined, {
      format: 'png',
      scale: 1,
      tileSize: TILE_SIZE,
    });
    try {
      for (const tile of job.grid.tiles) await job.encodeTile(tile);
    } finally {
      job.release();
    }
    project.symbols.forEach((symbol, index) => expect(symbol).toBe(references[index]));
    expect(serializeProject(project)).toBe(original);
    expect(store.goToPlace(retained.target)).toBe('selected');
    expect(project.symbols[store.selectedSymbolIndex()]).toBe(references[0]);
    store.setSelectedItemDescription('Notes after export');
    expect(references[0].description).toBe('Notes after export');
    expect(references[1].description).toBeUndefined();
    for (const change of [{ x: -1 }, { scale: 0 }, { asset: 'missing' }]) {
      const invalid = JSON.parse(original);
      Object.assign(invalid.symbols[0], change);
      expect(parseProjectFile(JSON.stringify(invalid)).ok).toBe(false);
    }
  });

  it('O1 export failures keep stored first-use priority despite reversed depth and rejection timing', async () => {
    const exporters = [
      (project: MapProject, source: IconSource) => png.encode(project, source),
      (project: MapProject, source: IconSource) => svg.encode(project, source),
      async (project: MapProject, source: IconSource) => {
        const job = await tiles.prepareSnapshot(snapshotProject(project), source, undefined, {
          format: 'png',
          scale: 1,
          tileSize: TILE_SIZE,
        });
        job.release();
      },
    ];
    for (const exportMap of exporters) {
      const project = mixedMap();
      project.symbols = [project.symbols[0], project.symbols[3]];
      let rejectFirst!: (error: Error) => void;
      const first = new Promise<SymbolIcon>((_resolve, reject) => {
        rejectFirst = reject;
      });
      const failing: IconSource = {
        load: (asset) => (asset.id === 'tie-first' ? first : Promise.reject(new Error('upper failed sooner'))),
      };
      const assertion = expect(exportMap(project, failing)).rejects.toThrow('the icon "tie-first" could not be drawn');
      await Promise.resolve();
      rejectFirst(new Error('tie-first failed later'));
      await assertion;
    }
  });
});
