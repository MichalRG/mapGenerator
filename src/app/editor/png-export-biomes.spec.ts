import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { BiomeBorders } from '../map/biome-borders';
import { buildCoastline, type CoastlineGeometry } from '../map/coastline';
import { coastlineFillStyle, drawCoastline, type CoastlineContext } from '../map/coastline-render';
import { CELL_SIZE, createMapProject, type MapProject } from '../map/map-project';
import { cellColor } from '../map/raster-renderer';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

// P1 DEBT D5 (AC13, AC17): Export PNG at scales 1, 2 and 4, the tiles and the SVG draw the biome-fill
// run that drawCoastline produces for buildCoastline of the project. The map is all Land with two
// biomes, so the only fills built from rings are the biome fills (there is no coast and no fringe).
// Every canvas gets its own recording context, keyed by the canvas element.

type BiomeOp = [string, ...unknown[]];

interface BiomeCanvasRecord {
  readonly canvas: HTMLCanvasElement;
  readonly log: BiomeOp[];
}

const COLUMNS = 16;
const ROWS = 12;
const FOREST = BiomeCode.Forest;
const GRASS = BiomeCode.Grass;

function twoBiomeLand(): MapProject {
  const p = createMapProject({ width: COLUMNS * CELL_SIZE, height: ROWS * CELL_SIZE });
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLUMNS; col++) {
      p.terrain[row * COLUMNS + col] = TerrainCode.Land;
      p.biome[row * COLUMNS + col] = col < 8 ? FOREST : GRASS;
    }
  }
  return p;
}

const biomesOf = (g: CoastlineGeometry): BiomeBorders | undefined => (g as unknown as { biomes?: BiomeBorders }).biomes;

/** The fill styles of the fills whose path was built with moveTo (the biome fills here), in order. */
function ringFillStyles(log: readonly BiomeOp[]): string[] {
  const out: string[] = [];
  let moved = false;
  let style = '';
  for (const op of log) {
    if (op[0] === 'beginPath') moved = false;
    else if (op[0] === 'moveTo') moved = true;
    else if (op[0] === 'set:fillStyle') style = String(op[1]);
    else if (op[0] === 'fill' && moved) out.push(style);
  }
  return out;
}

function expectedStyles(project: MapProject): string[] {
  const log: BiomeOp[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(_t, key): unknown {
      const name = String(key);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
      };
    },
    set(_t, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  drawCoastline(ctx as unknown as CoastlineContext, buildCoastline(project, 'coloured'), 'coloured');
  return ringFillStyles(log);
}

describe('biome fills in the exports', () => {
  let records: BiomeCanvasRecord[];
  let throwOnRingFill: boolean;

  function contextFor(record: BiomeCanvasRecord): Record<string, unknown> {
    let moved = false;
    const target: Record<string, unknown> = {};
    return new Proxy(target, {
      get(_t, key): unknown {
        const name = String(key);
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => {
            record.log.push(['createImageData', w, h]);
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        return (...args: unknown[]): void => {
          record.log.push([name, ...args]);
          if (name === 'beginPath') moved = false;
          else if (name === 'moveTo') moved = true;
          else if (name === 'fill' && moved && throwOnRingFill) throw new Error('fill failed');
        };
      },
      set(_t, key, value): boolean {
        record.log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
  }

  beforeEach(() => {
    records = [];
    throwOnRingFill = false;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const record: BiomeCanvasRecord = { canvas: this, log: [] };
      records.push(record);
      return contextFor(record);
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      callback(new Blob(['x'], { type: 'image/png' }));
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      (() => 'data:image/png;base64,AAAA') as unknown as HTMLCanvasElement['toDataURL'],
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function exportPng(project: MapProject, scale: number): Promise<void> {
    const encoder = TestBed.inject(PngEncoder);
    await encoder.encode(project, undefined, undefined, { format: 'png', scale } as never);
  }

  function expectPngRun(scale: number): () => Promise<void> {
    return async (): Promise<void> => {
      const project = twoBiomeLand();
      const expected = expectedStyles(project);
      expect(expected.length).toBeGreaterThanOrEqual(2);
      expect(new Set(expected)).toEqual(
        new Set([coastlineFillStyle(cellColor(TerrainCode.Land, FOREST)), coastlineFillStyle(cellColor(TerrainCode.Land, GRASS))]),
      );
      await exportPng(project, scale);
      // The export canvas asks for its context first.
      expect(ringFillStyles(records[0].log)).toEqual(expected);
    };
  }

  it('draws the biome-fill run in Export PNG at scale 1', expectPngRun(1));
  it('draws the biome-fill run in Export PNG at scale 2', expectPngRun(2));
  it('draws the biome-fill run in Export PNG at scale 4', expectPngRun(4));

  it('draws the biome-fill run on every tile of a tiled export', async () => {
    const project = twoBiomeLand();
    const expected = expectedStyles(project);
    expect(expected.length).toBeGreaterThanOrEqual(2);
    const job = await TestBed.inject(TileEncoder).prepareSnapshot(project, undefined, undefined, {
      format: 'png',
      scale: 1,
      tileSize: 2048,
    });
    await job.encodeTile(job.grid.tiles[0]);
    job.release();
    const tile = records.find((r) => r.log.some((op) => op[0] === 'translate'));
    expect(tile).toBeDefined();
    expect(ringFillStyles(tile?.log ?? [])).toEqual(expected);
  });

  it('writes the biome fills into the SVG as path elements in the region colours', async () => {
    const project = twoBiomeLand();
    const expected = expectedStyles(project);
    expect(expected.length).toBeGreaterThanOrEqual(2);
    const blob = await TestBed.inject(SvgEncoder).encode(project);
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (): void => resolve(String(reader.result));
      reader.onerror = (): void => reject(new Error('could not read the blob'));
      reader.readAsText(blob);
    });
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    expect(doc.getElementsByTagName('parsererror').length).toBe(0);
    const fills = Array.from(doc.getElementsByTagName('path'))
      .map((el) => (el.getAttribute('fill') ?? '').trim().toLowerCase())
      .filter((fill) => expected.includes(fill));
    // Each region colour is filled by at least one path.
    for (const style of expected) expect(fills).toContain(style);
    expect(biomesOf(buildCoastline(project, 'coloured'))?.regions.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects Export PNG with the coastline message when a biome fill throws', async () => {
    const project = twoBiomeLand();
    // Anchor: without the failure the biome fills are drawn.
    await exportPng(project, 1);
    expect(ringFillStyles(records[0].log).length).toBeGreaterThanOrEqual(2);
    records = [];
    throwOnRingFill = true;
    let message = '';
    try {
      await exportPng(project, 1);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message.endsWith('the coastline could not be drawn')).toBe(true);
    const log = records[0].log;
    expect(log.filter((op) => op[0] === 'save').length).toBe(log.filter((op) => op[0] === 'restore').length);
  });
});
