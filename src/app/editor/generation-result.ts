import { BiomeCode, TerrainCode } from '../map/catalog';
import type { MapProject } from '../map/map-project';
import { CELL_SIZE } from '../map/map-project';
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  MIN_PATH_POINTS,
  MIN_PATH_WIDTH,
  MAX_PATH_WIDTH,
  isPathColor,
  type GeneratedCliff,
  type GeneratedPath,
  type GeneratedRiver,
  type GeneratedRoad,
} from '../map/paths';
import {
  MAX_SYMBOLS,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  isInsideMap,
  isSymbolKind,
  type PlacedSymbol,
} from '../map/symbols';
import {
  MAX_LABELS,
  MAX_LABEL_SIZE,
  MIN_LABEL_SIZE,
  MAX_LABEL_LETTER_SPACING,
  MIN_LABEL_LETTER_SPACING,
  isLabelText,
  isLabelFont,
  isLabelColor,
  isLabelBackground,
  type PlacedLabel,
} from '../map/labels';
import { isLandSegment } from '../map/land-segment';
import { crestsModeOf, type GenerationOptions } from '../map/generation-options';
import {
  checkRoadLinks,
  admitRoadLinks,
  type GeneratedRoadLink,
} from '../map/world-road-network';
import { normalizeGeneratedRoads } from '../map/world-road-overlap';
import { MAX_WILDS_CODE, anyWilds } from '../map/wilds';
import { isResourceKind } from '../map/resources';
import { isCrestKind } from '../map/crests';
import { isNoteDescription, isNoteName } from '../map/place-notes';

/**
 * Strict check of a generation result before the store applies it. The result comes from a worker,
 * so it is untrusted. Does not import the generator, so it stays out of the worker-only code.
 */

export interface CheckedGenerationResult {
  terrain: Uint8Array;
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths: GeneratedPath[];
  labels: PlacedLabel[];
  settlementCount?: number;
  roadSpanCounts: number[];
  roadCapacityOmitted?: boolean;
  roadLinks?: GeneratedRoadLink[];
  /** Generated cliffs, admitted after the rivers and roads within the path capacity. */
  cliffs?: GeneratedCliff[];
  /** The generated Wilds raster (codes 0..3, non-zero only on Land). */
  wilds?: Uint8Array;
  /** Generated resources (Resources layer), admitted after the symbols within the symbol capacity. */
  resources?: PlacedSymbol[];
  /** Generated crests (Crests layer), admitted after the resources within the symbol capacity. */
  crests?: PlacedSymbol[];
}

export function generationResultMatchesRequest(
  result: CheckedGenerationResult,
  options: GenerationOptions,
): boolean {
  const world = options.generator === 'world';
  const settlements = world && options.settlements !== 'none';
  if (result.cliffs?.length && (options.cliffs ?? 'none') === 'none') return false;
  if (result.wilds && (options.wilds ?? 'none') === 'none') return false;
  if (result.resources?.length && ((options.resources ?? 'none') === 'none' ||
    (options.resourcePlacement === 'settlements' && !settlements))) return false;
  const crests = crestsModeOf(options);
  if (result.crests?.length && (crests === null || (crests === 'cities' && !settlements))) return false;
  if (!settlements && result.settlementCount !== undefined) return false;
  if (result.roadCapacityOmitted && (!settlements || options.roads === 'none'))
    return false;
  if (
    result.roadLinks?.some((link) => link.mode === 'track') &&
    (!settlements || options.roads !== 'all')
  )
    return false;
  if (
    (!settlements || options.nameSettlements === false) &&
    result.labels.length
  )
    return false;
  for (const path of result.paths) {
    if (path.kind === 'river' && (!world || options.rivers === 'none'))
      return false;
    if (
      path.kind === 'road' &&
      (!settlements ||
        options.roads === 'none' ||
        (options.roads !== 'all' && path.lineStyle === 'dashed'))
    )
      return false;
  }
  return true;
}

export function admitGenerationItems(
  checked: CheckedGenerationResult,
  retained: Pick<MapProject, 'symbols' | 'paths' | 'labels'>,
): {
  symbols: PlacedSymbol[];
  paths: (GeneratedPath | GeneratedCliff)[];
  labels: PlacedLabel[];
  message: string;
} {
  const { accepted: symbols, clipped } = selectGenerationSymbols(
    checked.symbols,
    Math.max(0, MAX_SYMBOLS - retained.symbols.length),
    retained.symbols,
  );
  const admittedCount = Math.min(checked.settlementCount ?? 0, symbols.length);
  const admitted = new Set(symbols.slice(0, admittedCount).map(coordinateKey));
  const pathRoom = Math.max(0, MAX_PATHS - retained.paths.length);
  const riverCount = checked.paths.filter((p) => p.kind === 'river').length;
  const paths = checked.paths.slice(0, Math.min(riverCount, pathRoom));
  let roadsOmitted = false;
  if (checked.roadLinks) {
    const roads = admitRoadLinks(
      checked.paths.slice(riverCount) as GeneratedRoad[],
      checked.roadLinks,
      admittedCount,
      pathRoom - paths.length,
    );
    paths.push(...roads.paths);
    roadsOmitted = roads.omitted;
  }
  let start = riverCount;
  for (const count of checked.roadLinks ? [] : checked.roadSpanCounts) {
    const spans = checked.paths.slice(start, start + count);
    const first = spans[0].points[0],
      last = spans[count - 1].points[spans[count - 1].points.length - 1];
    if (
      admitted.has(coordinateKey(first)) &&
      admitted.has(coordinateKey(last)) &&
      paths.length + count <= pathRoom
    )
      paths.push(...spans);
    start += count;
  }
  const labels = checked.labels.slice(
    0,
    Math.min(admittedCount, Math.max(0, MAX_LABELS - retained.labels.length)),
  );
  const pathPointsOmitted =
    paths.reduce((sum, p) => sum + p.points.length - 1, 0) <
    checked.paths.reduce((sum, p) => sum + p.points.length - 1, 0);
  const cliffs = (checked.cliffs ?? []).slice(0, Math.max(0, pathRoom - paths.length));
  const cliffsOmitted = cliffs.length < (checked.cliffs?.length ?? 0);
  const resources = (checked.resources ?? []).slice(0, Math.max(0, MAX_SYMBOLS - retained.symbols.length - symbols.length));
  const resourcesOmitted = resources.length < (checked.resources?.length ?? 0);
  const crests = (checked.crests ?? []).slice(0, Math.max(0, MAX_SYMBOLS - retained.symbols.length - symbols.length - resources.length));
  const crestsOmitted = crests.length < (checked.crests?.length ?? 0);
  const message = [
    clipped
      ? checked.settlementCount
        ? `Some generated settlements or decorations were omitted because of the ${MAX_SYMBOLS} symbol limit.`
        : `Map generated without some decorations: the map already has ${MAX_SYMBOLS} symbols.`
      : '',
    pathPointsOmitted || roadsOmitted || checked.roadCapacityOmitted
      ? checked.settlementCount
        ? `Some generated roads or rivers were omitted because of settlement or path capacity (${MAX_PATHS} paths).`
        : `Some generated rivers could not fit: the map has a ${MAX_PATHS} path limit.`
      : '',
    labels.length < checked.labels.length
      ? `Some settlement labels were omitted because of settlement or label capacity (${MAX_LABELS} labels).`
      : '',
    cliffsOmitted ? `Some generated cliffs were omitted because of the ${MAX_PATHS} path limit.` : '',
    resourcesOmitted ? `Some generated resources were omitted because of the ${MAX_SYMBOLS} symbol limit.` : '',
    crestsOmitted ? `Some generated crests were omitted because of the ${MAX_SYMBOLS} symbol limit.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  const extra = [...resources, ...crests];
  return { symbols: extra.length ? [...symbols, ...extra] : symbols, paths: cliffs.length ? [...paths, ...cliffs] : paths, labels, message };
}

/** A generated 3D oasis (generation option symbols3d) is the same oasis under the same quota. */
const isOasis = (symbol: PlacedSymbol): boolean => symbol.kind === 'oasis' || symbol.kind === 'iso-oasis';

/** Applies the oasis quota before capacity, retaining the generator's legacy-first order. */
export function selectGenerationSymbols(
  symbols: readonly PlacedSymbol[],
  room: number,
  retained: readonly PlacedSymbol[],
): { accepted: PlacedSymbol[]; clipped: boolean } {
  let oases = retained.filter(isOasis).length;
  const accepted: PlacedSymbol[] = [];
  let clipped = false;
  for (const symbol of symbols) {
    if (isOasis(symbol)) {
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

function checkSymbol(
  value: unknown,
  project: Pick<MapProject, 'width' | 'height'>,
): PlacedSymbol | null {
  if (typeof value !== 'object' || value === null) return null;
  const entry = value as Record<string, unknown>;
  const kind = entry['kind'];
  const x = entry['x'];
  const y = entry['y'];
  const scale = entry['scale'];
  if (!isSymbolKind(kind)) return null;
  if (
    !isFiniteNumber(x) ||
    !isFiniteNumber(y) ||
    !isInsideMap(project, { x, y })
  )
    return null;
  if (
    !isFiniteNumber(scale) ||
    scale < MIN_SYMBOL_SCALE ||
    scale > MAX_SYMBOL_SCALE
  )
    return null;
  const mirror = entry['mirror'];
  if (mirror !== undefined && typeof mirror !== 'boolean') return null;
  const name = entry['name'];
  const description = entry['description'];
  if (name !== undefined && !isNoteName(name)) return null;
  if (description !== undefined && !isNoteDescription(description)) return null;
  return { kind, x, y, scale, ...(mirror ? { mirror } : {}),
    ...(name ? { name } : {}), ...(description ? { description } : {}) };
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
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return null;
    const result = value as Record<string, unknown>;
    if (
      result['columns'] !== project.columns ||
      result['rows'] !== project.rows
    )
      return null;
    const cells = project.columns * project.rows;
    const terrain = result['terrain'];
    const biome = result['biome'];
    if (!(terrain instanceof Uint8Array) || terrain.length !== cells)
      return null;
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
      // Resources and crests come only in their own lists.
      if (!symbol || isResourceKind(symbol.kind) || isCrestKind(symbol.kind)) return null;
      symbols.push(symbol);
    }
    let settlementCount: number | undefined;
    if (Object.hasOwn(result, 'settlementCount')) {
      const count = result['settlementCount'];
      if (
        typeof count !== 'number' ||
        !Number.isInteger(count) ||
        count <= 0 ||
        count > symbols.length ||
        count > 20
      )
        return null;
      const seen = new Set<string>();
      for (const symbol of symbols.slice(0, count)) {
        if (
          !SETTLEMENT_KINDS.has(symbol.kind) ||
          terrain[cellIndex(symbol, project)] !== TerrainCode.Land ||
          seen.has(coordinateKey(symbol))
        )
          return null;
        seen.add(coordinateKey(symbol));
      }
      settlementCount = count;
    }
    const labels: PlacedLabel[] = [];
    if (Object.hasOwn(result, 'labels')) {
      const rawLabels = result['labels'];
      if (
        !Array.isArray(rawLabels) ||
        !settlementCount ||
        rawLabels.length !== settlementCount
      )
        return null;
      for (const raw of rawLabels) {
        const label = checkLabel(raw, project);
        if (!label) return null;
        labels.push(label);
      }
    }
    const paths: GeneratedPath[] = [];
    if (Object.hasOwn(result, 'paths')) {
      const rawPaths = result['paths'];
      if (!Array.isArray(rawPaths) || rawPaths.length > MAX_PATHS) return null;
      for (const raw of rawPaths) {
        if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
          return null;
        const entry = raw as Record<string, unknown>;
        const kind = entry['kind'];
        if (
          (kind !== 'river' && kind !== 'road') ||
          entry['geometry'] !== 'linear'
        )
          return null;
        const width = entry['width'],
          points = entry['points'];
        if (
          !isFiniteNumber(width) ||
          width < MIN_PATH_WIDTH ||
          width > MAX_PATH_WIDTH
        )
          return null;
        if (
          !Array.isArray(points) ||
          points.length < MIN_PATH_POINTS ||
          points.length > MAX_PATH_POINTS
        )
          return null;
        const path: GeneratedPath = {
          kind,
          geometry: 'linear',
          width,
          points: [],
        };
        if (kind === 'road' && Object.hasOwn(entry, 'lineStyle')) {
          if (entry['lineStyle'] !== 'solid' && entry['lineStyle'] !== 'dashed')
            return null;
          if (entry['lineStyle'] === 'dashed') path.lineStyle = 'dashed';
        }
        if (kind === 'road' && Object.hasOwn(entry, 'color')) {
          const color = entry['color'];
          if (!isPathColor(color)) return null;
          path.color = color.toLowerCase();
        }
        for (const point of points) {
          if (
            typeof point !== 'object' ||
            point === null ||
            Array.isArray(point)
          )
            return null;
          const x: unknown = point.x,
            y: unknown = point.y;
          if (
            !isFiniteNumber(x) ||
            !isFiniteNumber(y) ||
            !isInsideMap(project, { x, y })
          )
            return null;
          path.points.push({ x, y });
        }
        if (kind === 'road') {
          if (!settlementCount) return null;
          const grid = { ...project, terrain, cellSize: CELL_SIZE };
          let length = 0;
          for (let i = 1; i < path.points.length; i++) {
            const a = path.points[i - 1],
              b = path.points[i];
            if (!isLandSegment(grid, a, b)) return null;
            length += Math.hypot(b.x - a.x, b.y - a.y);
          }
          if (!length) return null;
        }
        paths.push(path);
      }
      const key = (point: { x: number; y: number }): string =>
        `${point.x},${point.y}`;
      const rivers = paths.filter(
        (path): path is GeneratedRiver => path.kind === 'river',
      );
      const endpoints = new Set(
        rivers.map((path) => key(path.points[path.points.length - 1])),
      );
      const connected = new Set<string>();
      for (const path of rivers) {
        const end = path.points[path.points.length - 1];
        const cell =
          Math.min(project.rows - 1, Math.floor(end.y / CELL_SIZE)) *
            project.columns +
          Math.min(project.columns - 1, Math.floor(end.x / CELL_SIZE));
        if (terrain[cell] === TerrainCode.Land && !connected.has(key(end)))
          return null;
        for (const point of path.points) {
          const coordinate = key(point);
          if (endpoints.has(coordinate)) connected.add(coordinate);
        }
      }
    }
    const riverCount = paths.filter((p) => p.kind === 'river').length;
    if (paths.slice(0, riverCount).some((p) => p.kind !== 'river')) return null;
    const roadCount = paths.length - riverCount;
    let roadSpanCounts = Array.from({ length: roadCount }, () => 1);
    if (Object.hasOwn(result, 'roadSpanCounts')) {
      const counts = result['roadSpanCounts'];
      if (
        !Array.isArray(counts) ||
        !counts.length ||
        counts.some(
          (n) =>
            typeof n !== 'number' ||
            !Number.isInteger(n) ||
            n < 1 ||
            n > MAX_PATHS,
        ) ||
        counts.reduce((sum: number, n: number) => sum + n, 0) !== roadCount
      )
        return null;
      roadSpanCounts = counts.slice();
    }
    const anchors = new Set(
      symbols.slice(0, settlementCount ?? 0).map(coordinateKey),
    );
    const pairs = new Set<string>();
    let roadLinks: GeneratedRoadLink[] | undefined;
    if (Object.hasOwn(result, 'roadLinks')) {
      const checked = checkRoadLinks(
        result['roadLinks'],
        paths.slice(riverCount) as GeneratedRoad[],
        symbols.slice(0, settlementCount ?? 0),
      );
      if (!checked) return null;
      roadLinks = checked;
    }
    let start = riverCount,
      tracks = false;
    const legacyLinks: GeneratedRoadLink[] = [];
    for (const count of roadLinks ? [] : roadSpanCounts) {
      const spans = paths.slice(start, start + count),
        first = spans[0],
        last = spans[count - 1];
      const a = coordinateKey(first.points[0]),
        b = coordinateKey(last.points[last.points.length - 1]);
      if (!anchors.has(a) || !anchors.has(b) || a === b) return null;
      const pair = [a, b].sort().join('|');
      if (pairs.has(pair)) return null;
      pairs.add(pair);
      const dashed = first.lineStyle === 'dashed';
      if (tracks && !dashed) return null;
      tracks ||= dashed;
      for (let i = 0; i < spans.length; i++) {
        if (
          (spans[i].lineStyle === 'dashed') !== dashed ||
          spans[i].width !== first.width ||
          (i &&
            coordinateKey(spans[i].points[0]) !==
              coordinateKey(
                spans[i - 1].points[spans[i - 1].points.length - 1],
              ))
        )
          return null;
      }
      legacyLinks.push({
        fromSettlement: symbols
          .slice(0, settlementCount ?? 0)
          .findIndex((p) => coordinateKey(p) === a),
        toSettlement: symbols
          .slice(0, settlementCount ?? 0)
          .findIndex((p) => coordinateKey(p) === b),
        mode: dashed ? 'track' : 'main',
        legs: spans.map((span, i) => ({
          pathIndex: start - riverCount + i,
          startVertex: 0,
          endVertex: span.points.length - 1,
        })),
      });
      start += count;
    }
    if (
      Object.hasOwn(result, 'roadCapacityOmitted') &&
      typeof result['roadCapacityOmitted'] !== 'boolean'
    )
      return null;
    let cliffs: GeneratedCliff[] | undefined;
    if (Object.hasOwn(result, 'cliffs')) {
      cliffs = checkCliffs(result['cliffs'], project, MAX_PATHS - paths.length) ?? undefined;
      if (!cliffs) return null;
    }
    let wilds: Uint8Array | undefined;
    if (Object.hasOwn(result, 'wilds')) {
      wilds = checkWilds(result['wilds'], terrain) ?? undefined;
      if (!wilds) return null;
    }
    let resources: PlacedSymbol[] | undefined;
    if (Object.hasOwn(result, 'resources')) {
      const rawResources = result['resources'];
      if (!Array.isArray(rawResources) || rawResources.length > MAX_SYMBOLS) return null;
      resources = [];
      for (const raw of rawResources as unknown[]) {
        const resource = checkSymbol(raw, project);
        if (!resource || !isResourceKind(resource.kind)) return null;
        resources.push(resource);
      }
    }
    let crests: PlacedSymbol[] | undefined;
    if (Object.hasOwn(result, 'crests')) {
      const rawCrests = result['crests'];
      if (!Array.isArray(rawCrests) || rawCrests.length > MAX_SYMBOLS) return null;
      crests = [];
      for (const raw of rawCrests as unknown[]) {
        const crest = checkSymbol(raw, project);
        if (!crest || !isCrestKind(crest.kind)) return null;
        crests.push(crest);
      }
    }
    if (!roadLinks && roadCount) {
      roadLinks = legacyLinks;
    }
    if (roadLinks) {
      const normalized = normalizeGeneratedRoads(
        paths.slice(riverCount) as GeneratedRoad[],
        roadLinks,
        { ...project, terrain, cellSize: CELL_SIZE },
      );
      if (!normalized) return null;
      if (
        Object.hasOwn(result, 'roadLinks') &&
        !checkRoadLinks(
          normalized.links,
          normalized.paths,
          symbols.slice(0, settlementCount ?? 0),
        )
      )
        return null;
      paths.splice(riverCount, roadCount, ...normalized.paths);
      roadLinks = normalized.links;
      roadSpanCounts = [];
    }
    return {
      terrain,
      biome,
      symbols,
      paths,
      labels,
      roadSpanCounts,
      ...(roadLinks ? { roadLinks } : {}),
      ...(settlementCount !== undefined ? { settlementCount } : {}),
      ...(result['roadCapacityOmitted'] === true
        ? { roadCapacityOmitted: true }
        : {}),
      ...(cliffs?.length ? { cliffs } : {}),
      ...(wilds ? { wilds } : {}),
      ...(resources?.length ? { resources } : {}),
      ...(crests?.length ? { crests } : {}),
    };
  } catch {
    return null;
  }
}

const SETTLEMENT_KINDS = new Set<string>([
  'cathedral-city',
  'castle-town',
  'market-town',
  'walled-town',
  'town',
  'village',
  'hamlet',
  'manor',
  'harbour-town',
  'port',
  'iso-hamlet',
  'iso-village',
  'iso-town',
  'iso-city',
  'iso-port',
  'star-circle',
  'ringed-dot',
  'big-dot',
  'dot',
]);

function coordinateKey(p: { x: number; y: number }): string {
  return `${p.x},${p.y}`;
}

function cellIndex(
  p: { x: number; y: number },
  project: Pick<MapProject, 'columns'>,
): number {
  return (
    Math.floor(p.y / CELL_SIZE) * project.columns + Math.floor(p.x / CELL_SIZE)
  );
}

function checkLabel(
  value: unknown,
  project: Pick<MapProject, 'width' | 'height'>,
): PlacedLabel | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null;
  const entry = value as Record<string, unknown>;
  const text = entry['text'],
    x = entry['x'],
    y = entry['y'],
    size = entry['size'],
    font = entry['font'],
    color = entry['color'],
    bold = entry['bold'],
    italic = entry['italic'],
    halo = entry['halo'],
    letterSpacing = entry['letterSpacing'];
  if (
    !isLabelText(text) ||
    !isFiniteNumber(x) ||
    !isFiniteNumber(y) ||
    !isInsideMap(project, { x, y }) ||
    !isFiniteNumber(size) ||
    size < MIN_LABEL_SIZE ||
    size > MAX_LABEL_SIZE ||
    !Number.isInteger(size) ||
    !isLabelFont(font) ||
    !isLabelColor(color) ||
    typeof bold !== 'boolean' ||
    typeof italic !== 'boolean' ||
    typeof halo !== 'boolean' ||
    !isFiniteNumber(letterSpacing) ||
    !Number.isInteger(letterSpacing) ||
    letterSpacing < MIN_LABEL_LETTER_SPACING ||
    letterSpacing > MAX_LABEL_LETTER_SPACING
  )
    return null;
  if (Object.hasOwn(entry, 'curve') && entry['curve'] !== 0) return null;
  const label: PlacedLabel = {
    text,
    x,
    y,
    size,
    font,
    bold,
    italic,
    color,
    halo,
    letterSpacing,
  };
  if (Object.hasOwn(entry, 'background')) {
    const background = entry['background'];
    if (!isLabelBackground(background)) return null;
    label.background = background;
  }
  return label;
}

/** Freshly rebuilt generated cliffs, or null when any is invalid or they exceed `room` paths. */
function checkCliffs(
  value: unknown,
  project: Pick<MapProject, 'width' | 'height'>,
  room: number,
): GeneratedCliff[] | null {
  if (!Array.isArray(value) || value.length > room) return null;
  const cliffs: GeneratedCliff[] = [];
  for (const raw of value as unknown[]) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const entry = raw as Record<string, unknown>;
    for (const key of Object.keys(entry)) {
      if (key !== 'kind' && key !== 'width' && key !== 'points' && key !== 'cliffSide') return null;
    }
    const width = entry['width'],
      points = entry['points'];
    if (entry['kind'] !== 'cliff') return null;
    if (!isFiniteNumber(width) || width < MIN_PATH_WIDTH || width > MAX_PATH_WIDTH) return null;
    if (!Array.isArray(points) || points.length < MIN_PATH_POINTS || points.length > MAX_PATH_POINTS) return null;
    if (Object.hasOwn(entry, 'cliffSide') && entry['cliffSide'] !== 'left') return null;
    const cliff: GeneratedCliff = { kind: 'cliff', width, points: [] };
    for (const point of points as unknown[]) {
      if (typeof point !== 'object' || point === null || Array.isArray(point)) return null;
      const { x, y } = point as { x?: unknown; y?: unknown };
      if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isInsideMap(project, { x, y })) return null;
      cliff.points.push({ x, y });
    }
    if (entry['cliffSide'] === 'left') cliff.cliffSide = 'left';
    cliffs.push(cliff);
  }
  return cliffs;
}

/** The Wilds raster when it matches the grid, holds only codes 0..3, is non-zero only on Land and somewhere. */
function checkWilds(value: unknown, terrain: Uint8Array): Uint8Array | null {
  if (!(value instanceof Uint8Array) || value.length !== terrain.length || !anyWilds(value)) return null;
  for (let i = 0; i < value.length; i++) {
    if (value[i] > MAX_WILDS_CODE) return null;
    if (value[i] !== 0 && terrain[i] !== TerrainCode.Land) return null;
  }
  return value;
}
