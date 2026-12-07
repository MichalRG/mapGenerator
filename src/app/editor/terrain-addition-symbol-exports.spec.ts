import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { createMapProject } from '../map/map-project';
import { isSymbolKind } from '../map/symbols';
import { SvgDocumentWriter } from '../map/svg-writer';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { MAP_THEMES } from '../map/themes';
import { buildMapLayers, drawMapLayers, snapshotProject, type MapLayersContext } from './png-export';
import { setProjectLayerHidden } from '../map/layers';

it('shared export drawing preserves both transformed symbols themes and Symbols visibility', () => {
  const p = createMapProject({ width: 256, height: 128 });
  for (const [i, kind] of ['sea-waves', 'crater'].entries()) {
    expect(isSymbolKind(kind), kind).toBe(true); if (!isSymbolKind(kind)) throw new Error(`Missing ${kind}`);
    p.symbols.push({ kind, x: 64 + i * 128, y: 64, scale: 1.5, rotation: 37, mirror: true });
  }
  const snapshot = snapshotProject(p); p.symbols[0].rotation = 0;
  expect(snapshot.symbols[0].rotation).toBe(37);
  for (const theme of MAP_THEMES) {
    const render = () => {
      const writer = new SvgDocumentWriter(p.width, p.height, 'Export');
      const ctx = new SvgRecordingContext(writer, () => null, () => 0);
      drawMapLayers(ctx as unknown as MapLayersContext, { project: snapshot, theme, visibility: null, lookup: null, loaded: null, ...buildMapLayers(snapshot, theme) });
      return writer.finish().join('');
    };
    setProjectLayerHidden(snapshot, 'symbols', false); const shown = render();
    expect(new DOMParser().parseFromString(shown, 'image/svg+xml').querySelector('path')).not.toBeNull();
    setProjectLayerHidden(snapshot, 'symbols', true); const hidden = render();
    expect(shown, theme).not.toEqual(hidden);
    setProjectLayerHidden(snapshot, 'symbols', false); expect(render()).toBe(shown);
  }
});

it('actual PNG JPEG SVG and tiled exports retain both symbols and captured transforms', async () => {
  const p = createMapProject({ width: EXPORT_TILE_SIZES[0] + 128, height: 64 });
  for (const kind of ['sea-waves', 'crater']) {
    expect(isSymbolKind(kind), kind).toBe(true); if (!isSymbolKind(kind)) throw new Error(`Missing ${kind}`);
    p.symbols.push({ kind, x: EXPORT_TILE_SIZES[0], y: 32, scale: 1.5, rotation: 37, mirror: true });
  }
  const logs = new WeakMap<HTMLCanvasElement, string[]>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function(this: HTMLCanvasElement) {
    const log: string[] = []; logs.set(this, log);
    return new Proxy({} as Record<string, unknown>, {
      get(t, key: string) {
        if (key in t) return t[key];
        if (key === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        if (key === 'measureText') return () => ({ width: 0 });
        return (...args: unknown[]) => { log.push(`${key}(${args})`); return { addColorStop() {}, setTransform() {} }; };
      }, set(t, key: string, value) { t[key] = value; log.push(`${key}=${value}`); return true; },
    });
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function(this: HTMLCanvasElement, callback, type) {
    callback(new Blob([JSON.stringify(logs.get(this))], { type }));
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  const read = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsText(blob);
  });
  try {
    const captured = snapshotProject(p), empty = snapshotProject(p); empty.symbols = [];
    for (const format of ['png', 'jpeg'] as const) {
      const pending = new PngEncoder().encode(p, undefined, undefined, { format, scale: 1 });
      const old = p.symbols; p.symbols = [];
      const result = await read(await pending);
      expect(result).toBe(await read(await new PngEncoder().encode(captured, undefined, undefined, { format, scale: 1 })));
      expect(result).not.toBe(await read(await new PngEncoder().encode(empty, undefined, undefined, { format, scale: 1 })));
      p.symbols = old;
    }
    expect(await read(await new SvgEncoder().encode(p))).not.toBe(await read(await new SvgEncoder().encode(empty)));
    const tiles = new TileEncoder();
    const job = await tiles.prepareSnapshot(captured, undefined, undefined, { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] });
    const bare = await tiles.prepareSnapshot(empty, undefined, undefined, { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] });
    try {
      expect(job.grid.tiles.map(tile => tile.x)).toEqual([0, EXPORT_TILE_SIZES[0]]);
      for (const tile of job.grid.tiles) expect(await read(await job.encodeTile(tile))).not.toBe(await read(await bare.encodeTile(tile)));
    } finally { job.release(); bare.release(); }
  } finally { vi.restoreAllMocks(); }
});
