import { BiomeCode, TerrainCode } from '../map/catalog';
import type { MapProject } from '../map/map-project';
import { CELL_SIZE } from '../map/map-project';
import { MAX_PATHS, MAX_PATH_POINTS, MIN_PATH_POINTS, MIN_PATH_WIDTH, MAX_PATH_WIDTH, type GeneratedRiver } from '../map/paths';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, isInsideMap, isSymbolKind, type PlacedSymbol } from '../map/symbols';

/**
 * Strict check of a generation result before the store applies it. The result comes from a worker,
 * so it is untrusted. Does not import the generator, so it stays out of the worker-only code.
 */

export interface CheckedGenerationResult {
  terrain: Uint8Array;
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths: GeneratedRiver[];
}

/** Applies the oasis quota before capacity, retaining the generator's legacy-first order. */
export function selectGenerationSymbols(
  symbols: readonly PlacedSymbol[],
  room: number,
  retained: readonly PlacedSymbol[],
): { accepted: PlacedSymbol[]; clipped: boolean } {
  let oases = retained.filter((symbol) => symbol.kind === 'oasis').length;
  const accepted: PlacedSymbol[] = [];
  let clipped = false;
  for (const symbol of symbols) {
    if (symbol.kind === 'oasis') {
      if (oases >= 2) continue;
      oases++;
    }
    if (accepted.length < room) accepted.push(symbol);
    else clipped = true;
  }
  return { accepted, clipped };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function checkSymbol(value: unknown, project: Pick<MapProject, 'width' | 'height'>): PlacedSymbol | null {
  if (typeof value !== 'object' || value === null) return null;
  const entry = value as Record<string, unknown>;
  const kind = entry['kind'];
  const x = entry['x'];
  const y = entry['y'];
  const scale = entry['scale'];
  if (!isSymbolKind(kind)) return null;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isInsideMap(project, { x, y })) return null;
  if (!isFiniteNumber(scale) || scale < MIN_SYMBOL_SCALE || scale > MAX_SYMBOL_SCALE) return null;
  return { kind, x, y, scale };
}

/**
 * Returns the rasters (the same references) and freshly rebuilt symbols of a valid result for the
 * project, or null when anything is wrong. Never throws.
 */
export function checkGenerationResult(
  value: unknown,
  project: Pick<MapProject, 'width' | 'height' | 'columns' | 'rows'>,
): CheckedGenerationResult | null {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const result = value as Record<string, unknown>;
    if (result['columns'] !== project.columns || result['rows'] !== project.rows) return null;
    const cells = project.columns * project.rows;
    const terrain = result['terrain'];
    const biome = result['biome'];
    if (!(terrain instanceof Uint8Array) || terrain.length !== cells) return null;
    if (!(biome instanceof Uint8Array) || biome.length !== cells) return null;
    for (let i = 0; i < cells; i++) {
      const t = terrain[i];
      const b = biome[i];
      if (t > TerrainCode.Land || b > BiomeCode.Hills) return null;
      if (t !== TerrainCode.Land && b !== BiomeCode.None) return null;
    }
    const rawSymbols = result['symbols'];
    if (!Array.isArray(rawSymbols)) return null;
    const symbols: PlacedSymbol[] = [];
    for (const raw of rawSymbols as unknown[]) {
      const symbol = checkSymbol(raw, project);
      if (!symbol) return null;
      symbols.push(symbol);
    }
    const paths: GeneratedRiver[] = [];
    if (Object.hasOwn(result, 'paths')) {
      const rawPaths = result['paths'];
      if (!Array.isArray(rawPaths) || rawPaths.length > MAX_PATHS) return null;
      for (const raw of rawPaths) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
        const entry = raw as Record<string, unknown>;
        if (entry['kind'] !== 'river' || entry['geometry'] !== 'linear') return null;
        const width = entry['width'], points = entry['points'];
        if (!isFiniteNumber(width) || width < MIN_PATH_WIDTH || width > MAX_PATH_WIDTH) return null;
        if (!Array.isArray(points) || points.length < MIN_PATH_POINTS || points.length > MAX_PATH_POINTS) return null;
        const river: GeneratedRiver = { kind: 'river', geometry: 'linear', width, points: [] };
        for (const point of points) {
          if (typeof point !== 'object' || point === null || Array.isArray(point)) return null;
          const x: unknown = point.x, y: unknown = point.y;
          if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isInsideMap(project, { x, y })) return null;
          river.points.push({ x, y });
        }
        paths.push(river);
      }
      const key = (point: { x: number; y: number }): string => `${point.x},${point.y}`;
      const endpoints = new Set(paths.map((path) => key(path.points[path.points.length - 1])));
      const connected = new Set<string>();
      for (const path of paths) {
        const end = path.points[path.points.length - 1];
        const cell = Math.min(project.rows - 1, Math.floor(end.y / CELL_SIZE)) * project.columns +
          Math.min(project.columns - 1, Math.floor(end.x / CELL_SIZE));
        if (terrain[cell] === TerrainCode.Land && !connected.has(key(end))) return null;
        for (const point of path.points) {
          const coordinate = key(point);
          if (endpoints.has(coordinate)) connected.add(coordinate);
        }
      }
    }
    return { terrain, biome, symbols, paths };
  } catch {
    return null;
  }
}
