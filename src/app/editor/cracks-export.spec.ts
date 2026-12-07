import { createMapProject, type MapProject } from '../map/map-project';
import { TerrainCode, BiomeCode } from '../map/catalog';
import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { buildMapLayers, drawMapLayers, type MapLayersContext, snapshotProject, PngEncoder } from './png-export';
import { TileEncoder } from './tile-encoder';
import { SvgDocumentWriter } from '../map/svg-writer';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { MAP_THEMES } from '../map/themes';
import { SvgEncoder } from './svg-encoder';

type Cracked = MapProject & { cracks?: Uint8Array };
function fixture(): Cracked {
  const p = createMapProject({ width: EXPORT_TILE_SIZES[0] + 128, height: 64 }) as Cracked;
  p.terrain.fill(TerrainCode.Land); p.biome.fill(BiomeCode.Grass);
  p.cracks = new Uint8Array(p.terrain.length).fill(1); p.wilds = new Uint8Array(p.terrain.length).fill(2);
  return p;
}
function read(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsText(blob); });
}

it('captured export state owns cracks and Wilds independently of later document edits', () => {
  const p = fixture(), snapshot = snapshotProject(p) as Cracked;
  expect(snapshot.cracks).toEqual(p.cracks); expect(snapshot.cracks).not.toBe(p.cracks);
  p.cracks!.fill(0); p.wilds!.fill(0);
  expect(snapshot.cracks?.every(v => v === 1)).toBe(true); expect(snapshot.wilds?.every(v => v === 2)).toBe(true);
});

it('PNG JPEG SVG and adjacent tiles include cracks through their actual encoders', async () => {
  const traces = new WeakMap<HTMLCanvasElement, string[]>();
  const context = (canvas: HTMLCanvasElement) => {
    const log: string[] = []; traces.set(canvas, log); const target: Record<string, unknown> = {};
    return new Proxy(target, {
      get(t, key: string) {
        if (key in t) return t[key];
        if (key === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        if (key === 'measureText') return () => ({ width: 0 });
        return (...a: unknown[]) => { log.push(`${key}(${a})`); return { addColorStop() {}, setTransform() {} }; };
      }, set(t, key: string, v) { t[key] = v; log.push(`${key}=${v}`); return true; },
    });
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function(this: HTMLCanvasElement) {
    return context(this);
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function(this: HTMLCanvasElement, callback, type) {
    callback(new Blob([JSON.stringify(traces.get(this))], { type }));
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
  try {
    const p = fixture(), plain = snapshotProject(p) as Cracked; delete plain.cracks;
    // Wilds remain in the comparison: only the fissures distinguish these documents.
    for (const format of ['png', 'jpeg'] as const) {
      const a = await new PngEncoder().encode(p, undefined, undefined, { format, scale: 1 });
      const b = await new PngEncoder().encode(plain, undefined, undefined, { format, scale: 1 });
      expect(a.type).toBe(format === 'png' ? 'image/png' : 'image/jpeg');
      expect(await read(a), format).not.toBe(await read(b));
    }
    const svg = await read(await new SvgEncoder().encode(p));
    const bareSvg = await read(await new SvgEncoder().encode(plain));
    expect(svg).not.toBe(bareSvg); expect(svg).toContain('<path');
    const encoder = new TileEncoder();
    const job = await encoder.prepareSnapshot(snapshotProject(p), undefined, undefined, { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] });
    const bare = await encoder.prepareSnapshot(plain, undefined, undefined, { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] });
    try {
      expect(job.grid.tiles.map(t => t.x)).toEqual([0, EXPORT_TILE_SIZES[0]]);
      const vectorTraces: string[][] = [];
      for (const tile of job.grid.tiles) {
        const rendered = await read(await job.encodeTile(tile));
        expect(rendered).not.toBe(await read(await bare.encodeTile(tile)));
        const operations = JSON.parse(rendered) as string[];
        expect(operations).toContain(`translate(${-tile.x},${-tile.y})`);
        vectorTraces.push(operations.filter(s => /^(moveTo|lineTo|quadraticCurveTo|bezierCurveTo)\(/.test(s)));
      }
      expect(vectorTraces[0].length).toBeGreaterThan(0);
      expect(vectorTraces[1]).toEqual(vectorTraces[0]);
    } finally { job.release(); bare.release(); }
  } finally { vi.restoreAllMocks(); }
});

it('crack paint lies above ground textures and below paths symbols and labels', () => {
  const p = fixture(); delete p.wilds;
  p.paths.push({ kind: 'road', width: 4, points: [{ x: 8, y: 20 }, { x: 100, y: 20 }] });
  p.symbols.push({ kind: 'castle', x: 100, y: 32, scale: 1 });
  p.labels.push({ text: 'Above cracks', x: 150, y: 32, size: 12, font: 'serif', bold: false, italic: false, color: 'ink', halo: false, letterSpacing: 0 });
  const bare = snapshotProject(p) as Cracked; delete bare.cracks;
  for (const theme of MAP_THEMES) {
    const render = (project: MapProject) => {
      const writer = new SvgDocumentWriter(project.width, project.height, 'Order');
      const ctx = new SvgRecordingContext(writer, () => null, () => 10);
      const texture = (c: unknown) => {
        const context = c as CanvasRenderingContext2D;
        context.fillStyle = '#123456'; context.fillRect(0, 0, project.width, project.height);
      };
      const layers = buildMapLayers(project, theme);
      // A prepared biome texture at the public drawing boundary, exercising the normal paint callback.
      const biomes = { coverage: { paint: () => ({ draw: texture, preserveBase: true }) }, tiles: null, selective: false };
      drawMapLayers(ctx as unknown as MapLayersContext, { project, theme, visibility: null, lookup: null, loaded: null, ...layers,
        biomes: biomes as unknown as NonNullable<Parameters<typeof drawMapLayers>[1]['biomes']> });
      const document = new DOMParser().parseFromString(writer.finish().join(''), 'image/svg+xml');
      expect(document.querySelector('parsererror')).toBeNull();
      return [...document.querySelectorAll('path,rect,text')].filter(e => !e.closest('defs'));
    };
    const before = render(bare), after = render(p);
    const old = new Set(before.map(e => e.outerHTML));
    const added = after.map((e, i) => ({ e, i })).filter(({ e }) => !old.has(e.outerHTML));
    expect(added.length, `${theme}: fissure artwork`).toBeGreaterThan(0);
    const textureIndex = after.findIndex(e => e.getAttribute('fill') === '#123456');
    const labelIndex = after.findIndex(e => e.textContent === 'Above cracks');
    expect(textureIndex).toBeGreaterThanOrEqual(0); expect(labelIndex).toBeGreaterThan(textureIndex);
    // Existing item artwork forms the tail after the terrain painting. Keep the entire item tail intact.
    const firstItem = before.findIndex((e, i) => i > before.findIndex(x => x.getAttribute('fill') === '#123456') && e.tagName === 'path');
    expect(firstItem).toBeGreaterThanOrEqual(0);
    const tail = before.slice(firstItem).map(e => e.outerHTML);
    expect(after.slice(-tail.length).map(e => e.outerHTML)).toEqual(tail);
    for (const { i } of added) {
      expect(i).toBeGreaterThan(textureIndex); expect(i).toBeLessThan(after.length - tail.length);
    }
  }
});
