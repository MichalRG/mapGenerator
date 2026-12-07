import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { exceedsCoastlineCap } from './coastline-cap';
import { exceedsBiomeBorderCap } from './biome-borders';
import { CELL_SIZE, type MapProject } from './map-project';
import { createNoise2D } from './noise';
import { validateDetailOptions, type DetailOptions } from './detail-options';

export interface DetailTerrain {
  columns: number;
  rows: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  /** Resampled from the source's Wilds; present only when some detail cell holds Wilds. */
  wilds?: Uint8Array;
  cracks?: Uint8Array;
}

export function buildDetailTerrain(source: MapProject, options: DetailOptions): DetailTerrain {
  const checked = validateDetailOptions(options, source);
  if (!checked.ok) throw new RangeError(checked.reason);
  if (exceedsCoastlineCap(source)) throw new RangeError('Source coastline exceeds the geometry limit');
  if (exceedsBiomeBorderCap(source)) throw new RangeError('Source biome borders exceed the geometry limit');
  const geometry = buildCoastline(source);
  const width = options.area.width * options.scale, height = options.area.height * options.scale;
  const columns = Math.ceil(width / CELL_SIZE), rows = Math.ceil(height / CELL_SIZE);
  const terrain = new Uint8Array(columns * rows), biome = new Uint8Array(terrain.length);
  const ys = Array.from({ length: rows }, (_, row) =>
    options.area.y + (row * CELL_SIZE + Math.min(CELL_SIZE, height - row * CELL_SIZE) / 2) / options.scale);
  const landRows = indexedIntervals(geometry.fillRings, ys);
  const biomeRows = geometry.biomes?.regions.map((region) => ({ biome: region.biome, rows: indexedIntervals(region.rings, ys) })) ?? [];
  const band = CELL_SIZE / options.scale;
  const coastRows: Segment[][] = Array.from({ length: rows }, () => []);
  if (options.addCoastlineDetail) for (const contour of geometry.contours) {
    const points = contour.points;
    const count = points.length / 2;
    for (let i = 0; i < count - (contour.closed ? 0 : 1); i++) {
      const j = (i + 1) % count;
      const segment = { ax: points[i * 2], ay: points[i * 2 + 1], bx: points[j * 2], by: points[j * 2 + 1] };
      const start = Math.max(0, Math.floor((Math.min(segment.ay, segment.by) - band - options.area.y) * options.scale / CELL_SIZE));
      const end = Math.min(rows - 1, Math.ceil((Math.max(segment.ay, segment.by) + band - options.area.y) * options.scale / CELL_SIZE));
      for (let row = start; row <= end; row++) coastRows[row].push(segment);
    }
  }
  const noise = createNoise2D(options.seed ?? 0);
  const sourceWilds = source.wilds && source.wilds.length === source.terrain.length ? source.wilds : null;
  let wilds: Uint8Array | null = null;
  let cracks: Uint8Array | null = null;
  for (let row = 0; row < rows; row++) {
    const y = ys[row];
    for (let col = 0; col < columns; col++) {
      const x = options.area.x + (col * CELL_SIZE + Math.min(CELL_SIZE, width - col * CELL_SIZE) / 2) / options.scale;
      const index = row * columns + col;
      const sc = Math.min(source.columns - 1, Math.floor(x / CELL_SIZE));
      const sr = Math.min(source.rows - 1, Math.floor(y / CELL_SIZE));
      const sourceIndex = sr * source.columns + sc;
      let land = geometry.fillRings.length ? inIntervals(landRows[row], x) : source.terrain[sourceIndex] === TerrainCode.Land;
      if (options.addCoastlineDetail) {
        let distance = band + 1;
        for (const seg of coastRows[row]) {
          if (x < Math.min(seg.ax, seg.bx) - band || x > Math.max(seg.ax, seg.bx) + band) continue;
          distance = Math.min(distance, segmentDistance(x, y, seg));
        }
        if (distance <= band) land = (land ? distance : -distance) + (noise(x / band / 3, y / band / 3) * 2 - 1) * band > 0;
      }
      if (!land) {
        terrain[index] = source.terrain[sourceIndex] === TerrainCode.Land ?
          adjacent(source, sc, sr, false, false) : source.terrain[sourceIndex];
        biome[index] = BiomeCode.None;
        continue;
      }
      terrain[index] = TerrainCode.Land;
      const region = biomeRows.find((entry) => inIntervals(entry.rows[row], x));
      biome[index] = region ? region.biome : source.terrain[sourceIndex] === TerrainCode.Land ?
        source.biome[sourceIndex] : adjacent(source, sc, sr, true, true);
      // Wilds follow the nearest source cell, like the biome raster, and only onto detail Land.
      const w = sourceWilds && source.terrain[sourceIndex] === TerrainCode.Land ? sourceWilds[sourceIndex] : 0;
      if (w !== 0) (wilds ??= new Uint8Array(terrain.length))[index] = w;
      if (source.cracks?.[sourceIndex] === 1 && source.terrain[sourceIndex] === TerrainCode.Land)
        (cracks ??= new Uint8Array(terrain.length))[index] = 1;
    }
  }
  const result: DetailTerrain = { columns, rows, terrain, biome, ...(wilds ? { wilds } : {}), ...(cracks ? { cracks } : {}) };
  const capSource = { ...result, width, height };
  if (exceedsCoastlineCap(capSource) || exceedsBiomeBorderCap(capSource)) throw new RangeError('Detail geometry exceeds the rendering limit');
  return result;
}

interface Segment { ax: number; ay: number; bx: number; by: number }

function indexedIntervals(rings: readonly Float64Array[], ys: readonly number[]): number[][] {
  const result: number[][] = Array.from({ length: ys.length }, () => []);
  // Bin edge intersections once; sampling each cell only searches the sorted scan line.
  for (const ring of rings) for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const ax = ring[j], ay = ring[j + 1], bx = ring[i], by = ring[i + 1];
    if (ay === by) continue;
    const low = Math.min(ay, by), high = Math.max(ay, by);
    let first = lowerBound(ys, low), last = lowerBound(ys, high);
    for (; first < last; first++) result[first].push(ax + (ys[first] - ay) * (bx - ax) / (by - ay));
  }
  for (const row of result) row.sort((a, b) => a - b);
  return result;
}

function lowerBound(values: readonly number[], value: number): number {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] < value) low = middle + 1; else high = middle;
  }
  return low;
}

function inIntervals(values: readonly number[], x: number): boolean {
  let low = 0, high = values.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (values[middle] <= x) low = middle + 1; else high = middle;
  }
  return (low & 1) === 1;
}

function adjacent(source: MapProject, col: number, row: number, land: boolean, wantBiome: boolean): number {
  for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = col + dx, y = row + dy;
    if (x < 0 || y < 0 || x >= source.columns || y >= source.rows) continue;
    const i = y * source.columns + x;
    if ((source.terrain[i] === TerrainCode.Land) === land) return wantBiome ? source.biome[i] : source.terrain[i];
  }
  return wantBiome ? BiomeCode.None : TerrainCode.Sea;
}

function segmentDistance(x: number, y: number, s: Segment): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / length)) : 0;
  const ex = x - s.ax - t * dx, ey = y - s.ay - t * dy;
  return Math.sqrt(ex * ex + ey * ey);
}
