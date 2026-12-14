import { BiomeCode, TerrainCode } from './catalog';
import { rasterizeSegment } from './brush';
import { DEFAULT_LAKES, crestsModeOf, validateGenerationOptions, type CoastBrushShape, type Coastline, type GenerationOptions, type LandmassStyle, type MountainStyle, type SeaCoverage } from './generation-options';
import { hasOpenSeaClearance, qualifiesForOasis, selectLandDecorationKind } from './landmass-decoration-policy';
import { CELL_SIZE, MAX_MAP_DIMENSION } from './map-project';
import { createNoise2D, fractalNoise2D, type Noise2D } from './noise';
import { createPrng, hash2, type Prng } from './prng';
import { ISO_KIND_OF } from './symbol-categories';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, isInsideMap, type PlacedSymbol, type SymbolKind } from './symbols';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from './world-relief';
import { assignWorldClimateBiomes } from './world-biomes';
import { addRiverWetness, buildWorldClimateFields } from './world-climate-fields';
import { buildWorldRivers, type WorldRiverNetwork } from './world-rivers';
import { MAX_PATHS, type GeneratedPath } from './paths';
import type { PlacedLabel } from './labels';
import { planWorldSettlements, clearSettlementDecorations, materializeWorldSettlements, SETTLEMENT_CLEARANCE, type WorldSettlementGrid } from './world-settlements';
import type { SettlementNameBounds } from './world-settlement-name-runs';
import type { GeneratedRoadLink } from './world-road-network';
import { buildWorldRoads } from './world-roads';
import { generateCliffs } from './generated-cliffs';
import { generateWilds } from './generated-wilds';
import { placePirateShips, placeSeaCreatures, placeSeaWaves } from './generated-sea-creatures';
import { placeResources, placeSettlementResources, type ResourceSettlement } from './generated-resources';
import { placeCrests, placeRegionCrests, type RegionAnchor } from './generated-crests';
import { placeTerrainRelief } from './generated-terrain-relief';
import { generateLakes } from './generated-lakes';
import { carveCentralSea } from './regional-sea';
import { carvePirateCove, connectedIslandCells, DRAGON_ISLE_NAME, paintIslandChain, PIRATE_HARBOUR_NAME } from './island-chain';
import { lakeDecorationClearance, riverDecorationClearance, type DecorationClearance } from './land-decoration-clearance';
import { mapToCellIndex, type Point } from './coordinates';
import type { GeneratedCliff } from './paths';

/**
 * Deterministic landmass generator: terrain (Sea, Water for inland lakes, Land), biomes on Land
 * and spaced biome and open-sea decoration symbols. Pure TypeScript: no DOM, Angular, Konva or
 * Worker globals, so S5a2 can run it in a Web Worker.
 *
 * Determinism rule: everything that decides the output uses integer hashing, + - * /,
 * Math.floor, Math.round, Math.min, Math.max and Math.sqrt only (all IEEE correctly rounded).
 * Elevation and moisture are quantized to integers and only compared afterwards, so the same
 * options and size give the same bytes in every engine. Decorations come from their own PRNG
 * stream, drawn only after the rasters are final, so `decorate` never changes the rasters.
 */

/** Least distance between two decoration centres, in map units. */
export const DECORATION_MIN_SPACING = 24;
/** Most decoration symbols one generation adds (within MAX_SYMBOLS). */
export const MAX_DECORATIONS = 3000;

export interface GeneratedLandmass {
  columns: number;
  rows: number;
  /** Row-major terrain codes, columns * rows long, with its own buffer. */
  terrain: Uint8Array;
  /** Row-major biome codes (None on Sea and Water), columns * rows long, with its own buffer. */
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths?: GeneratedPath[];
  labels?: PlacedLabel[];
  settlementCount?: number;
  roadSpanCounts?: number[];
  roadCapacityOmitted?: boolean;
  roadLinks?: GeneratedRoadLink[];
  /** Generated cliffs (options.cliffs), after the rivers and roads in path capacity; absent when none. */
  cliffs?: GeneratedCliff[];
  /** The generated Wilds raster (options.wilds), non-zero only on Land; absent when every cell is 0. */
  wilds?: Uint8Array;
  /** Generated resource badges (options.resources) for the Resources layer; absent when none. */
  resources?: PlacedSymbol[];
  /** Generated crests (options.crests) by the largest settlements or per region, for the Crests layer; absent when none. */
  crests?: PlacedSymbol[];
}

interface StyleShape {
  /** Base noise frequency across the longer map side. */
  readonly frequency: number;
  readonly octaves: number;
  readonly persistence: number;
  /** Weight of the blob mask against the noise. */
  readonly maskWeight: number;
  /**
   * 'random': minBlobs + floor(PRNG * blobSpread) blobs anywhere inside the margin.
   * 'grid': one blob per cell of a jittered grid with gridCells cells along the longer side,
   * each cell left empty with skipChance, so neighbouring islands stay apart.
   */
  readonly layout: 'random' | 'grid';
  readonly minBlobs: number;
  readonly blobSpread: number;
  /** 'random': radius range as a share of the shorter map side; 'grid': as a share of the grid cell. */
  readonly minRadius: number;
  readonly maxRadius: number;
  /** 'random': blob centres stay this share of each side away from the edges. */
  readonly margin: number;
  readonly gridCells: number;
  readonly skipChance: number;
  /** 'grid': how far a centre may move from its cell centre, as a share of the cell. */
  readonly jitter: number;
}

const SHAPES: Readonly<Record<LandmassStyle, StyleShape>> = {
  pangaea: {
    frequency: 3,
    octaves: 5,
    persistence: 0.5,
    maskWeight: 0.7,
    layout: 'random',
    minBlobs: 1,
    blobSpread: 1,
    minRadius: 0.5,
    maxRadius: 0.55,
    margin: 0.45,
    gridCells: 0,
    skipChance: 0,
    jitter: 0,
  },
  continents: {
    frequency: 2.5,
    octaves: 5,
    persistence: 0.45,
    maskWeight: 0.6,
    layout: 'random',
    minBlobs: 2,
    blobSpread: 3,
    minRadius: 0.24,
    maxRadius: 0.32,
    margin: 0.25,
    gridCells: 0,
    skipChance: 0,
    jitter: 0,
  },
  islands: {
    frequency: 4,
    octaves: 5,
    persistence: 0.5,
    maskWeight: 0.7,
    layout: 'grid',
    minBlobs: 0,
    blobSpread: 0,
    minRadius: 0.32,
    maxRadius: 0.45,
    margin: 0,
    gridCells: 4,
    skipChance: 0.15,
    jitter: 0.2,
  },
  archipelago: {
    frequency: 12,
    octaves: 4,
    persistence: 0.5,
    maskWeight: 0.7,
    layout: 'grid',
    minBlobs: 0,
    blobSpread: 0,
    minRadius: 0.3,
    maxRadius: 0.45,
    margin: 0,
    gridCells: 11,
    skipChance: 0.2,
    jitter: 0.2,
  },
};

const STYLE_INDEX: Readonly<Record<LandmassStyle, number>> = {
  continents: 0,
  islands: 1,
  archipelago: 2,
  pangaea: 3,
};

const ELEVATION_LEVELS = 65536;
const MOISTURE_LEVELS = 1024;
/** Decoration kinds each non-classic mountain style swaps in after placement. */
const MOUNTAIN_STYLE_KINDS: Readonly<Partial<Record<MountainStyle, Partial<Record<SymbolKind, SymbolKind>>>>> = {
  blended: { mountain: 'blended-peak', 'mountain-trio': 'blended-range', 'mountain-range': 'blended-range', hill: 'foothills' },
  sketched: { mountain: 'sketched-peak', 'mountain-trio': 'sketched-range', 'mountain-range': 'sketched-range', hill: 'sketched-ridge' },
  '3d': { mountain: 'iso-peak', 'snowy-peak': 'iso-snowy-peak', 'mountain-trio': 'iso-range', 'mountain-range': 'iso-range', hill: 'iso-hill', foothills: 'iso-foothills' },
  '3d-outlined': { mountain: 'iso-peak-outlined', 'snowy-peak': 'iso-snowy-peak-outlined', 'mountain-trio': 'iso-range-outlined', 'mountain-range': 'iso-range-outlined',
    hill: 'iso-hill-outlined', foothills: 'iso-foothills-outlined' },
};
/** Tree kinds the 'flat' tree style swaps in after placement. */
const FLAT_TREE_KINDS: Readonly<Partial<Record<SymbolKind, SymbolKind>>> = {
  conifer: 'flat-conifer',
  'conifer-group': 'flat-conifer-group',
  deciduous: 'flat-deciduous',
  'deciduous-group': 'flat-deciduous-group',
};
/** Tree kinds the '3d' tree style swaps in after placement. */
const ISO_TREE_KINDS: Readonly<Partial<Record<SymbolKind, SymbolKind>>> = {
  conifer: 'iso-conifer',
  'conifer-group': 'iso-conifer-group',
  deciduous: 'iso-deciduous',
  'deciduous-group': 'iso-deciduous-group',
};

/** Width of the band along the map frame where elevation fades out, as a share of the longer side. */
const EDGE_FADE = 0.08;

/** Shares of Land, ranked by height from the top, that become Snow, Rocks and Hills. */
const SNOW_SHARE = 0.03;
const ROCKS_SHARE = 0.07;
const HILLS_SHARE = 0.12;
/** Shares of the remaining Land, ranked by moisture, for the wet and dry biomes. */
const FOREST_SHARE = 0.35;
const SWAMP_SHARE = 0.08;
const DESERT_SHARE = 0.1;
/** Coast cells in the lowest share of Land heights become beach Sand. */
const BEACH_HEIGHT_SHARE = 0.25;
/** Swamps only form in the lowest share of Land heights. */
const SWAMP_HEIGHT_SHARE = 0.3;

/** Decoration candidates: one per square of this many cells (DECORATION_MIN_SPACING / CELL_SIZE). */
const DECORATION_SQUARE_CELLS = DECORATION_MIN_SPACING / CELL_SIZE;
const SEA_DECORATION_KINDS = ['ship', 'sailing-ship', 'big-fish', 'whirlpool'] as const;
const MAX_SEA_DECORATIONS = 5;

interface Blob {
  x: number;
  y: number;
  radius: number;
}

function checkSize(size: unknown): { width: number; height: number } {
  if (typeof size !== 'object' || size === null) {
    throw new RangeError('Invalid map size: expected an object with width and height');
  }
  const record = size as Record<string, unknown>;
  return { width: checkDimension('width', record['width']), height: checkDimension('height', record['height']) };
}

function checkDimension(name: 'width' | 'height', value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > MAX_MAP_DIMENSION) {
    throw new RangeError(
      `Invalid map ${name}: ${String(value)} (expected an integer from 1 to ${MAX_MAP_DIMENSION})`,
    );
  }
  return value;
}

/**
 * Generates terrain, biomes and (when options.decorate) decorations for a map of the given
 * size. Invalid options or size throw a RangeError. Every call returns fresh arrays.
 * `regionAnchors` are the visual centres of the regions the generation keeps, for 'regions' crests.
 */
export function generateLandmass(
  options: GenerationOptions,
  size: { width: number; height: number },
  nameBounds?: readonly SettlementNameBounds[],
  regionAnchors?: readonly RegionAnchor[],
): GeneratedLandmass {
  const result = generate2dLandmass(options, size, nameBounds, regionAnchors);
  // Remapped last, so the 3D switch changes only symbol kinds; markers, creatures and the rest have no 3D kind.
  if (options.symbols3d !== true) return result;
  return { ...result, symbols: result.symbols.map((symbol) => {
    const kind = symbol.kind === 'custom' ? undefined : ISO_KIND_OF[symbol.kind];
    return kind ? { ...symbol, kind } : symbol;
  }) };
}

function generate2dLandmass(
  options: GenerationOptions,
  size: { width: number; height: number },
  nameBounds?: readonly SettlementNameBounds[],
  regionAnchors?: readonly RegionAnchor[],
): GeneratedLandmass {
  const checked = validateGenerationOptions(options);
  if (!checked.ok) throw new RangeError('Invalid generation options: ' + checked.reason);
  const { seed, style, landAmount, decorate, treeStyle } = checked.options;
  const requestedSea = checked.options.seaCoverage ?? 'standard';
  const seaCoverage = requestedSea === 'varied'
    ? (hash2(seed, 55, 2) % 4 === 0 ? 'central' : 'standard')
    : requestedSea;
  // The Symbols 3D switch uses the blended 3D kinds, so a stored 3D outlined style counts as 3D there.
  const mountainStyle = checked.options.symbols3d === true && checked.options.mountainStyle === '3d-outlined' ? '3d' : checked.options.mountainStyle;
  const { width, height } = checkSize(size);

  const columns = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);
  const cells = columns * rows;
  const terrain = new Uint8Array(cells).fill(TerrainCode.Sea);
  const biome = new Uint8Array(cells).fill(BiomeCode.None);
  if (columns < 3 || rows < 3) {
    if (seaCoverage !== 'standard') {
      fillEdgeToEdgeTerrain(seed, terrain, columns, rows, seaCoverage);
      biome.forEach((_, i) => { if (terrain[i] === TerrainCode.Land) biome[i] = BiomeCode.Grass; });
    }
    return { columns, rows, terrain, biome, symbols: [] };
  }

  const world = checked.options.generator === 'world' ? checked.options : null;
  const edgeToEdge = seaCoverage !== 'standard';
  const coast = elevationField(seed, style, columns, rows, world?.coastline, edgeToEdge);
  let threshold = 0;
  const islandFeatures = edgeToEdge
    ? fillEdgeToEdgeTerrain(seed, terrain, columns, rows, seaCoverage, world?.coastline) : undefined;
  if (!edgeToEdge) threshold = classifyTerrain(coast, terrain, columns, rows, landAmount);
  const coastBrush = checked.options.coastBrushShape;
  if (seaCoverage !== 'none' && coastBrush) {
    paintCoastFringe(seed, terrain, columns, rows, coastBrush);
  }
  const cove = islandFeatures?.cove && carvePirateCove(terrain, columns, rows, islandFeatures.cove);
  const hideout = cove && decorate && world && world.settlements !== 'none' ? cove : undefined;
  const lakes = checked.options.lakes ?? DEFAULT_LAKES;
  generateLakes(seed, terrain, coast, columns, rows, lakes);
  const dragonSite = islandFeatures?.dragon;
  const dragonIndex = dragonSite
    ? mapToCellIndex({ width, height, columns, cellSize: CELL_SIZE }, dragonSite.x, dragonSite.y) : -1;
  const dragon = decorate && terrain[dragonIndex] === TerrainCode.Land ? dragonSite : undefined;
  const reservedSites = [...(hideout ? [hideout.harbour] : []), ...(dragon ? [dragon] : [])];
  const excludedSettlementCells = reservedSites.length
    ? connectedIslandCells(terrain, columns, rows, reservedSites) : undefined;
  const passCells: number[] = [];
  const elevation = world ? buildWorldRelief(seed, terrain, columns, rows, world, passCells) : coast;
  let rivers: WorldRiverNetwork = { paths: [] };
  let settlementGrid: WorldSettlementGrid | undefined;
  assignBiomes(seed, elevation, world ? 0 : threshold, terrain, biome, columns, rows, world ? WORLD_MOUNTAIN_MIN : 0);
  if (world) {
    const histogram = new Uint32Array(ELEVATION_LEVELS);
    let land = 0;
    for (let i = 0; i < cells; i++) {
      if (terrain[i] === TerrainCode.Land) {
        histogram[elevation[i]]++;
        land++;
      }
    }
    const beachLevel = levelForBottomShare(histogram, land, BEACH_HEIGHT_SHARE);
    for (let i = 0; i < cells; i++) {
      if (terrain[i] !== TerrainCode.Land) continue;
      if (biome[i] === BiomeCode.Rocks || biome[i] === BiomeCode.Hills)
        continue;
      if (
        biome[i] === BiomeCode.Sand &&
        elevation[i] < beachLevel &&
        touchesSea(terrain, i, columns, cells)
      )
        continue;
      biome[i] = BiomeCode.None;
    }
    const grid = { columns, rows, terrain, elevation, biome };
    const fields = buildWorldClimateFields(seed, grid, world.coldNorth ?? world.climatePreset === 'cold');
    rivers = buildWorldRivers(seed, { ...grid, width, height, cellSize: CELL_SIZE,
      wetness: fields.wetness, temperature: fields.temperature,
      ...(world.mountains !== 'none' ? { mountainPassCells: passCells } : {}) },
      { rivers: world.rivers ?? 'some', arid: world.climatePreset === 'arid',
        preferLakeInlets: lakes !== 'natural' && lakes !== 'none' });
    if (rivers.riverCells) addRiverWetness(fields, terrain, columns, rivers.riverCells);
    assignWorldClimateBiomes(
      seed,
      grid,
      world,
      fields,
    );
    if (world.settlements !== 'none') {
      settlementGrid = { ...grid, ...fields, width, height, cellSize: CELL_SIZE, beachLevel,
        rivers: rivers.paths, riverCells: rivers.riverCells,
        ...(seaCoverage === 'island-chain' ? { settlementMargin: 0.08 } : {}),
        ...(excludedSettlementCells ? { excludedSettlementCells } : {}) };
    }
  }
  const symbols = decorate ? placeDecorations(seed, elevation, terrain, biome, columns, rows, width, height, rivers.riverCells) : [];
  const mirrorDecorations = (decorations: PlacedSymbol[]): void => {
    if (!checked.options.mirrorDecorations) return;
    for (const symbol of decorations) {
      const cell = Math.floor(symbol.y / CELL_SIZE) * columns + Math.floor(symbol.x / CELL_SIZE);
      if (hash2(seed, 56, cell) < 0x80000000) symbol.mirror = true;
    }
  };
  for (const remap of [mountainStyle ? MOUNTAIN_STYLE_KINDS[mountainStyle] : undefined, treeStyle === 'flat' ? FLAT_TREE_KINDS : treeStyle === '3d' ? ISO_TREE_KINDS : undefined]) {
    if (!remap) continue;
    for (const symbol of symbols) {
      const kind = symbol.kind === 'custom' ? undefined : remap[symbol.kind];
      if (kind) symbol.kind = kind;
    }
  }
  if (decorate && checked.options.seaCreatures) {
    const room = Math.max(0, MAX_DECORATIONS - symbols.length);
    symbols.push(...placeSeaCreatures(seed, { columns, rows, terrain }, symbols).slice(0, room));
  }
  if (decorate && seaCoverage === 'island-chain') {
    const seaGrid = { columns, rows, terrain };
    symbols.push(...placePirateShips(seed, seaGrid, symbols).slice(0, MAX_DECORATIONS - symbols.length));
    symbols.push(...placeSeaWaves(seed, seaGrid, hideout ? [...symbols, ...hideout.fog] : symbols)
      .slice(0, MAX_DECORATIONS - symbols.length));
  }
  mirrorDecorations(symbols);
  // The extras come last, each from its own seed salt, so the outputs above never depend on them.
  const wilds = generateWilds(seed, { columns, rows, terrain, biome }, checked.options.wilds ?? 'none');
  const extras = (paths: readonly GeneratedPath[], sites: readonly Point[]): Pick<GeneratedLandmass, 'cliffs' | 'wilds'> => {
    const cliffs = generateCliffs(seed, { width, height, columns, rows, terrain, biome, elevation },
      checked.options.cliffs ?? 'none', { paths, sites }, MAX_PATHS - paths.length);
    return { ...(cliffs.length ? { cliffs } : {}), ...(wilds ? { wilds } : {}) };
  };
  const crestsMode = crestsModeOf(checked.options);
  const regionCrests = (settlements: readonly PlacedSymbol[], labels: readonly PlacedLabel[]): PlacedSymbol[] =>
    placeRegionCrests(seed, { width, height }, { columns, rows, terrain }, regionAnchors, settlements, labels);
  // Resources come after everything else, spaced from the final symbols (settlements and crests included).
  const withResources = (result: GeneratedLandmass, towns: readonly ResourceSettlement[] = []): GeneratedLandmass => {
    const grid = { width, height, columns, rows, terrain, biome, riverCells: rivers.riverCells,
      coldNorth: world ? world.coldNorth ?? world.climatePreset === 'cold' : false };
    const existing = result.crests ? [...result.symbols, ...result.crests] : result.symbols;
    const amount = checked.options.resources ?? 'none';
    const resources = checked.options.resourcePlacement === 'settlements'
      ? placeSettlementResources(seed, grid, existing, amount, towns)
      : placeResources(seed, grid, existing, amount);
    return resources.length ? { ...result, resources } : result;
  };
  const layout = settlementGrid && world
    ? planWorldSettlements(seed, settlementGrid, world.settlements ?? 'some', nameBounds) : { sites: [], labels: [] };
  const sites = layout.sites;
  const decorationSites = reservedSites.length ? [...sites, ...reservedSites] : sites;
  const clearsRiver = riverDecorationClearance(decorate ? rivers.paths : []);
  const clearsLake = decorate ? lakeDecorationClearance(terrain, columns, rows) : () => true;
  const clearsWater: DecorationClearance = (symbol) => clearsRiver(symbol) && clearsLake(symbol);
  // Filter after initial placement so other decorations don't shift. Resource eligibility must
  // see the remaining mountains and hills, but the optional accent pass must not move any badges.
  const visibleSymbols = clearSettlementDecorations(symbols.filter((symbol) => {
    const cell = Math.floor(symbol.y / CELL_SIZE) * columns + Math.floor(symbol.x / CELL_SIZE);
    if (dragon && Math.hypot(symbol.x - dragon.x, symbol.y - dragon.y) < 52) return false;
    return terrain[cell] !== TerrainCode.Land || clearsWater(symbol);
  }), decorationSites);
  const islandSymbols: PlacedSymbol[] = [];
  if (hideout) {
    const port: PlacedSymbol = {
      kind: world?.settlementStyle === '3d' ? 'iso-port' : 'harbour-town',
      ...hideout.harbour, scale: 0.9,
      name: PIRATE_HARBOUR_NAME,
      description: 'A pirate harbour behind two headlands. Crews wait for the fog to slip through the narrow entrance.',
    };
    islandSymbols.push(port, ...hideout.fog);
  }
  if (dragon) {
    islandSymbols.push({
      kind: 'flying-dragon', ...dragon, scale: 1.65,
      name: DRAGON_ISLE_NAME, description: 'Sailors give this island a wide berth. A dragon has made its home here.',
    });
  }
  if (islandSymbols.length) {
    // Keep island landmarks and the fog bank together at the decoration cap.
    visibleSymbols.length = Math.min(visibleSymbols.length, MAX_DECORATIONS - islandSymbols.length);
    visibleSymbols.push(...islandSymbols);
  }
  const withRelief = (result: GeneratedLandmass): GeneratedLandmass => {
    if (!decorate || !checked.options.terrainRelief) return result;
    const relief = placeTerrainRelief(seed, { width, height, columns, rows, terrain, biome, riverCells: rivers.riverCells },
      symbols, decorationSites, MAX_DECORATIONS - Math.max(symbols.length, visibleSymbols.length),
      DECORATION_MIN_SPACING, SETTLEMENT_CLEARANCE, clearsWater);
    mirrorDecorations(relief);
    return relief.length ? { ...result, symbols: [...result.symbols, ...relief] } : result;
  };
  if (!sites.length || !settlementGrid || !world) {
    const crests = crestsMode === 'regions' ? regionCrests([], []) : [];
    return withRelief(withResources({ columns, rows, terrain, biome, symbols: visibleSymbols, ...(rivers.paths.length ? { paths: rivers.paths } : {}),
      ...extras(rivers.paths, sites), ...(crests.length ? { crests } : {}) }));
  }
  const settlements = materializeWorldSettlements(seed, sites, world.settlementStyle ?? 'illustrated');
  const roads = buildWorldRoads(settlementGrid, sites, world.roads ?? 'main', MAX_PATHS - rivers.paths.length, seed);
  const paths: GeneratedPath[] = [...rivers.paths, ...roads.paths];
  const labels = world.nameSettlements !== false ? layout.labels : [];
  const crests = crestsMode === 'cities' ? placeCrests(seed, { width, height }, sites, settlements, labels)
    : crestsMode === 'regions' ? regionCrests(settlements, labels) : [];
  const towns = settlements.map((town, i) => ({ x: town.x, y: town.y, large: sites[i].tier === 'capital' || sites[i].tier === 'large' }));
  return withRelief(withResources({ columns, rows, terrain, biome,
    symbols: [...settlements, ...visibleSymbols],
    settlementCount: settlements.length,
    ...(paths.length ? { paths } : {}),
    ...extras(paths, sites),
    ...(world.nameSettlements !== false ? { labels: layout.labels } : {}),
    ...(roads.roadLinks ? { roadLinks: roads.roadLinks } : {}),
    ...(roads.roadSpanCounts ? { roadSpanCounts: roads.roadSpanCounts } : {}),
    ...(roads.roadCapacityOmitted ? { roadCapacityOmitted: true } : {}),
    ...(crests.length ? { crests } : {}),
  }, towns));
}

function makeBlobs(prng: Prng, shape: StyleShape, spanX: number, spanY: number): Blob[] {
  const blobs: Blob[] = [];
  if (shape.layout === 'random') {
    const count = shape.minBlobs + Math.floor(prng.next() * shape.blobSpread);
    const shorter = Math.min(spanX, spanY);
    for (let i = 0; i < count; i++) {
      const x = spanX * (shape.margin + prng.next() * (1 - 2 * shape.margin));
      const y = spanY * (shape.margin + prng.next() * (1 - 2 * shape.margin));
      const radius = shorter * (shape.minRadius + prng.next() * (shape.maxRadius - shape.minRadius));
      blobs.push({ x, y, radius });
    }
    return blobs;
  }
  const across = Math.max(1, Math.round(spanX * shape.gridCells));
  const down = Math.max(1, Math.round(spanY * shape.gridCells));
  const cellX = spanX / across;
  const cellY = spanY / down;
  const cell = Math.min(cellX, cellY);
  for (let gy = 0; gy < down; gy++) {
    for (let gx = 0; gx < across; gx++) {
      // Always draw four values per grid cell, so later cells do not depend on skipped ones.
      const skip = prng.next();
      const jx = prng.next();
      const jy = prng.next();
      const jr = prng.next();
      if (skip < shape.skipChance) continue;
      const x = cellX * (gx + 0.5 + (jx - 0.5) * 2 * shape.jitter);
      const y = cellY * (gy + 0.5 + (jy - 0.5) * 2 * shape.jitter);
      const radius = cell * (shape.minRadius + jr * (shape.maxRadius - shape.minRadius));
      blobs.push({ x, y, radius });
    }
  }
  return blobs;
}

/** Quantized elevation 0..65535 per cell. The outer ring is 0. */
function elevationField(seed: number, style: LandmassStyle, columns: number, rows: number, coastline?: Coastline, edgeToEdge = false): Uint16Array {
  const shape = SHAPES[style];
  const noise: Noise2D = createNoise2D(hash2(seed, 1, STYLE_INDEX[style]));
  const layout = createPrng(hash2(seed, 4, STYLE_INDEX[style]));
  const longer = Math.max(columns, rows);
  const spanX = columns / longer;
  const spanY = rows / longer;
  const blobs = makeBlobs(layout, shape, spanX, spanY);
  const mixed = coastline === 'mixed';
  const noiseWeight = (1 - shape.maskWeight) * (coastline === 'smooth' ? 0.3 : coastline === 'rugged' ? 1.4 : 1);
  const frequency = shape.frequency * (coastline === 'smooth' ? 0.65 : coastline === 'normal' ? 1.25 : coastline === 'rugged' ? 3 : 1);
  const persistence = mixed ? 0.7 * shape.persistence : shape.persistence;
  const out = new Uint16Array(columns * rows);
  const margin = edgeToEdge ? 0 : 1;
  for (let r = margin; r < rows - margin; r++) {
    const v = (r + 0.5) / longer;
    for (let c = margin; c < columns - margin; c++) {
      const u = (c + 0.5) / longer;
      let e =
        noiseWeight *
        fractalNoise2D(noise, u * frequency, v * frequency, shape.octaves, persistence);
      let x = u;
      let y = v;
      if (mixed) {
        const nx = u * frequency;
        const ny = v * frequency;
        // Broad warps break up the round blob silhouettes. Rough detail comes and goes
        // along one shore, with gradual changes between sheltered and craggy stretches.
        x += (noise(nx + 23, ny) - 0.5) * 0.85 / frequency;
        y += (noise(nx, ny + 37) - 0.5) * 0.85 / frequency;
        const fringe = coastlineRoughness(noise, nx, ny);
        e += fringe * (
          0.13 * (noise(nx * 8 + 3, ny * 8 + 5) - 0.5) +
          0.07 * (noise(nx * 19 + 59, ny * 19 + 41) - 0.5)
        );
      }
      let mask = 0;
      for (const b of blobs) {
        const dx = x - b.x;
        const dy = y - b.y;
        if (dx >= b.radius || -dx >= b.radius || dy >= b.radius || -dy >= b.radius) continue;
        const m = 1 - Math.sqrt(dx * dx + dy * dy) / b.radius;
        if (m > mask) mask = m;
      }
      if (mixed) mask = mask * mask * (3 - 2 * mask);
      e += shape.maskWeight * mask;
      const edge = Math.min(u, v, spanX - u, spanY - v) / EDGE_FADE;
      if (!edgeToEdge && edge < 1) e *= edge;
      out[r * columns + c] = Math.min(ELEVATION_LEVELS - 1, Math.max(0, Math.floor(e * (ELEVATION_LEVELS - 1))));
    }
  }
  return out;
}

/** Patches of the same coast share a smooth or rough profile, with a gradual blend between them. */
function coastlineRoughness(noise: Noise2D, x: number, y: number): number {
  const patch = noise(x * 2 + 11, y * 2 + 29);
  const weight = Math.min(1, Math.max(0, (patch - 0.35) / 0.3));
  return weight * weight * (3 - 2 * weight);
}

/** A regional map fills the frame with land around the selected sea layout. */
function fillEdgeToEdgeTerrain(
  seed: number, terrain: Uint8Array, columns: number, rows: number,
  coverage: Exclude<SeaCoverage, 'standard' | 'varied'>, coastline?: Coastline,
): ReturnType<typeof paintIslandChain> | undefined {
  if (coverage === 'island-chain') {
    return paintIslandChain(seed, terrain, columns, rows);
  }
  if (coverage === 'central') {
    carveCentralSea(seed, terrain, columns, rows, coastline);
    floodSea(terrain, columns, rows, new Int32Array(terrain.length));
    return;
  }
  terrain.fill(TerrainCode.Land);
  if (coverage === 'none') return;
  const edge = hash2(seed, 52, 0) % 4;
  const horizontal = edge < 2;
  const length = horizontal ? columns : rows;
  const depth = horizontal ? rows : columns;
  const shorter = Math.min(rows, columns);
  if (depth < 2) return;
  const noise = createNoise2D(hash2(seed, 52, 1));
  for (let along = 0; along < length; along++) {
    const position = along / shorter;
    const shape = coastline === 'normal' || coastline === undefined
      ? fractalNoise2D(noise, along * 7 / shorter, 0.6, 3, 0.5)
      : narrowCoastProfile(noise, position, coastline);
    const width = Math.min(depth - 1, Math.max(1, Math.round(shorter * (0.015 + shape * 0.075))));
    for (let offset = 0; offset < width; offset++) {
      const across = edge % 2 ? depth - 1 - offset : offset;
      terrain[horizontal ? across * columns + along : along * columns + across] = TerrainCode.Sea;
    }
  }
  return undefined;
}

function narrowCoastProfile(noise: Noise2D, position: number, coastline: 'smooth' | 'mixed' | 'rugged'): number {
  const curve = noise(position * 4, 0.6);
  if (coastline === 'smooth') return curve;
  const roughness = coastline === 'rugged' ? 1 : coastlineRoughness(noise, position * 2.5, 0.6);
  const detail = 0.6 * (noise(position * 24 + 11, 0.6) - 0.5) +
    0.3 * (noise(position * 62 + 79, 0.6) - 0.5);
  return Math.min(1, Math.max(0, curve + roughness * detail));
}

/** Stamps the editor's land brush along the original shore, before lakes and river routing. */
function paintCoastFringe(
  seed: number, terrain: Uint8Array, columns: number, rows: number,
  brush: CoastBrushShape,
): void {
  const original = terrain.slice();
  const grid = { columns, rows, cellSize: CELL_SIZE };
  const radius = 2.25 * CELL_SIZE;
  const patches = createNoise2D(hash2(seed, 53, 0));
  const patchSize = Math.max(12, Math.min(columns, rows) / 8);
  const dabs: number[] = [];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < columns - 1; c++) {
      const i = r * columns + c;
      if (original[i] === TerrainCode.Land && hash2(seed, 53, i) % 4 === 0 &&
          touchesSea(original, i, columns, original.length)) dabs.push(i);
    }
  }
  if (!dabs.length) return;
  // Reduce the dab density on maps with many small islands to keep the gain in land area modest.
  const density = Math.min(1, terrain.length * 0.015 / (dabs.length * 4));
  for (const i of dabs) {
    if (hash2(seed, 54, i) / 4294967296 >= density) continue;
    const c = i % columns;
    const r = Math.floor(i / columns);
    const at = { x: (c + 0.5) * CELL_SIZE, y: (r + 0.5) * CELL_SIZE };
    const shape = brush === 'mixed' ? (patches(c / patchSize, r / patchSize) < 0.5 ? 'soft' : 'rough') : brush;
    for (const cell of rasterizeSegment(grid, at, at, radius, shape)) {
      const col = cell % columns;
      const row = Math.floor(cell / columns);
      if (original[cell] === TerrainCode.Sea && col > 0 && col < columns - 1 && row > 0 && row < rows - 1) {
        terrain[cell] = TerrainCode.Land;
      }
    }
  }
  // A dab can close a narrow inlet. Reclassify enclosed water before routing rivers.
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] === TerrainCode.Sea) terrain[i] = TerrainCode.Water;
  }
  floodSea(terrain, columns, rows, new Int32Array(terrain.length));
}

/**
 * Picks the Land threshold whose non-Sea count (Land plus enclosed lakes) is closest to
 * landAmount of all cells, then marks Land, Sea (non-Land connected to the outer ring) and
 * Water (enclosed lakes). Returns the threshold.
 *
 * At threshold t a cell is Sea exactly when some 4-connected path from the outer ring reaches
 * it through cells whose elevation is below t. So each cell's spill level (the lowest possible
 * highest elevation on such a path) decides it for every t at once: the cell is non-Sea exactly
 * when its spill level is at least t. One priority flood computes the spill levels, a histogram
 * of them gives the non-Sea count of every threshold, and a single final pass marks the terrain.
 */
function classifyTerrain(
  elevation: Uint16Array,
  terrain: Uint8Array,
  columns: number,
  rows: number,
  landAmount: number,
): number {
  const cells = columns * rows;
  const goal = Math.round(landAmount * cells);
  const histogram = spillHistogram(elevation, columns, rows);
  // nonSea[t] = number of cells whose spill level is at least t (t in 1..ELEVATION_LEVELS).
  const nonSea = new Float64Array(ELEVATION_LEVELS + 1);
  let above = 0;
  for (let level = ELEVATION_LEVELS - 1; level >= 0; level--) {
    above += histogram[level];
    nonSea[level] = above;
  }
  const count = (threshold: number): number => (threshold >= ELEVATION_LEVELS ? 0 : nonSea[threshold]);
  // Smallest threshold in [1, ELEVATION_LEVELS] whose non-Sea count is at most the goal.
  let lo = 1;
  let hi = ELEVATION_LEVELS;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (count(mid) <= goal) hi = mid;
    else lo = mid + 1;
  }
  let threshold = lo;
  if (threshold > 1 && count(threshold - 1) - goal < goal - count(threshold)) threshold -= 1;
  markTerrain(elevation, terrain, columns, rows, threshold, new Int32Array(cells));
  return threshold;
}

/**
 * Histogram of spill levels over all cells: a priority flood from the outer ring with a bucket
 * queue over the 65536 elevation levels (iterative, memory linear in the cell count). The ring
 * cells are never Land, so they start at level 0.
 */
function spillHistogram(elevation: Uint16Array, columns: number, rows: number): Uint32Array {
  const cells = columns * rows;
  const histogram = new Uint32Array(ELEVATION_LEVELS);
  const visited = new Uint8Array(cells);
  const next = new Int32Array(cells);
  const heads = new Int32Array(ELEVATION_LEVELS).fill(-1);
  let level = 0;
  const push = (i: number, spill: number): void => {
    visited[i] = 1;
    histogram[spill]++;
    next[i] = heads[spill];
    heads[spill] = i;
  };
  for (let c = 0; c < columns; c++) {
    if (!visited[c]) push(c, 0);
    const bottom = (rows - 1) * columns + c;
    if (!visited[bottom]) push(bottom, 0);
  }
  for (let r = 0; r < rows; r++) {
    const left = r * columns;
    if (!visited[left]) push(left, 0);
    const right = left + columns - 1;
    if (!visited[right]) push(right, 0);
  }
  while (level < ELEVATION_LEVELS) {
    const i = heads[level];
    if (i < 0) {
      level++;
      continue;
    }
    heads[level] = next[i];
    const c = i % columns;
    if (c > 0 && !visited[i - 1]) push(i - 1, Math.max(level, elevation[i - 1]));
    if (c < columns - 1 && !visited[i + 1]) push(i + 1, Math.max(level, elevation[i + 1]));
    if (i >= columns && !visited[i - columns]) push(i - columns, Math.max(level, elevation[i - columns]));
    if (i < cells - columns && !visited[i + columns]) push(i + columns, Math.max(level, elevation[i + columns]));
  }
  return histogram;
}

/** Writes Land, Sea and Water for one threshold and returns the non-Sea count. */
function markTerrain(
  elevation: Uint16Array,
  terrain: Uint8Array,
  columns: number,
  rows: number,
  threshold: number,
  queue: Int32Array,
): number {
  const cells = columns * rows;
  for (let i = 0; i < cells; i++) terrain[i] = TerrainCode.Water;
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < columns - 1; c++) {
      const i = r * columns + c;
      if (elevation[i] >= threshold) terrain[i] = TerrainCode.Land;
    }
  }
  return floodSea(terrain, columns, rows, queue);
}

/** Reclassifies Water connected to the map frame as Sea and returns the non-Sea count. */
function floodSea(terrain: Uint8Array, columns: number, rows: number, queue: Int32Array): number {
  const cells = terrain.length;
  let head = 0;
  let tail = 0;
  const visit = (i: number): void => {
    if (terrain[i] === TerrainCode.Water) {
      terrain[i] = TerrainCode.Sea;
      queue[tail++] = i;
    }
  };
  for (let c = 0; c < columns; c++) {
    visit(c);
    visit((rows - 1) * columns + c);
  }
  for (let r = 0; r < rows; r++) {
    visit(r * columns);
    visit(r * columns + columns - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    const c = i % columns;
    if (c > 0) visit(i - 1);
    if (c < columns - 1) visit(i + 1);
    if (i >= columns) visit(i - columns);
    if (i < cells - columns) visit(i + columns);
  }
  return cells - tail;
}

/** Lowest level L such that the cells at or above L hold at most `share` of `total` (L >= 0). */
function levelForTopShare(histogram: Uint32Array, total: number, share: number): number {
  const limit = share * total;
  let above = 0;
  for (let level = histogram.length - 1; level >= 0; level--) {
    above += histogram[level];
    if (above > limit) return level + 1;
  }
  return 0;
}

/** Level L such that the cells below L hold about `share` of `total`. */
function levelForBottomShare(histogram: Uint32Array, total: number, share: number): number {
  const limit = share * total;
  let below = 0;
  for (let level = 0; level < histogram.length; level++) {
    below += histogram[level];
    if (below > limit) return level;
  }
  return histogram.length;
}

function assignBiomes(
  seed: number,
  elevation: Uint16Array,
  threshold: number,
  terrain: Uint8Array,
  biome: Uint8Array,
  columns: number,
  rows: number,
  mountainMin = 0,
): void {
  const cells = columns * rows;
  const moistureNoise = createNoise2D(hash2(seed, 2, 0));
  const longer = Math.max(columns, rows);
  const moisture = new Uint16Array(cells);
  const heightHistogram = new Uint32Array(ELEVATION_LEVELS);
  let land = 0;
  for (let i = 0; i < cells; i++) {
    if (terrain[i] !== TerrainCode.Land) continue;
    const c = i % columns;
    const r = (i - c) / columns;
    const m = fractalNoise2D(moistureNoise, ((c + 0.5) / longer) * 4, ((r + 0.5) / longer) * 4, 4, 0.5);
    moisture[i] = Math.min(MOISTURE_LEVELS - 1, Math.floor(m * MOISTURE_LEVELS));
    heightHistogram[elevation[i]]++;
    land++;
  }
  if (land === 0) return;

  const snowLevel = Math.max(threshold, mountainMin, levelForTopShare(heightHistogram, land, SNOW_SHARE));
  const rocksLevel = Math.max(threshold, mountainMin, levelForTopShare(heightHistogram, land, SNOW_SHARE + ROCKS_SHARE));
  const hillsLevel = Math.max(
    threshold,
    levelForTopShare(heightHistogram, land, SNOW_SHARE + ROCKS_SHARE + HILLS_SHARE),
  );
  const beachLevel = levelForBottomShare(heightHistogram, land, BEACH_HEIGHT_SHARE);
  const swampLevel = levelForBottomShare(heightHistogram, land, SWAMP_HEIGHT_SHARE);

  // Moisture bands over the Land below the hills.
  const moistureHistogram = new Uint32Array(MOISTURE_LEVELS);
  let lowland = 0;
  for (let i = 0; i < cells; i++) {
    if (terrain[i] === TerrainCode.Land && elevation[i] < hillsLevel) {
      moistureHistogram[moisture[i]]++;
      lowland++;
    }
  }
  const swampMoisture = levelForTopShare(moistureHistogram, lowland, SWAMP_SHARE);
  const forestMoisture = levelForTopShare(moistureHistogram, lowland, FOREST_SHARE);
  const desertMoisture = levelForBottomShare(moistureHistogram, lowland, DESERT_SHARE);

  for (let i = 0; i < cells; i++) {
    if (terrain[i] !== TerrainCode.Land) continue;
    const e = elevation[i];
    const m = moisture[i];
    let b: number;
    if (e >= snowLevel) b = BiomeCode.Snow;
    else if (e >= rocksLevel) b = BiomeCode.Rocks;
    else if (e >= hillsLevel) b = BiomeCode.Hills;
    else if (e < beachLevel && touchesSea(terrain, i, columns, cells)) b = BiomeCode.Sand;
    else if (e < swampLevel && m >= swampMoisture) b = BiomeCode.Swamp;
    else if (m >= forestMoisture) b = BiomeCode.Forest;
    else if (m < desertMoisture) b = BiomeCode.Sand;
    else b = BiomeCode.Grass;
    biome[i] = b;
  }
}

function touchesSea(terrain: Uint8Array, i: number, columns: number, cells: number): boolean {
  const c = i % columns;
  return (
    (c > 0 && terrain[i - 1] === TerrainCode.Sea) ||
    (c < columns - 1 && terrain[i + 1] === TerrainCode.Sea) ||
    (i >= columns && terrain[i - columns] === TerrainCode.Sea) ||
    (i < cells - columns && terrain[i + columns] === TerrainCode.Sea)
  );
}

/** A scale that is a multiple of 0.05 inside the symbol scale range, so normalizeSymbolScale keeps it. */
function stepScale(steps: number): number {
  const scale = Number((steps * 0.05).toFixed(2));
  return Math.min(MAX_SYMBOL_SCALE, Math.max(MIN_SYMBOL_SCALE, scale));
}

/**
 * Biome variants and sparse open-sea symbols: one jittered candidate per
 * DECORATION_MIN_SPACING square, at cell centres, kept at least DECORATION_MIN_SPACING apart
 * through a bucket grid, and capped at MAX_DECORATIONS.
 */
function placeDecorations(
  seed: number,
  elevation: Uint16Array,
  terrain: Uint8Array,
  biome: Uint8Array,
  columns: number,
  rows: number,
  width: number,
  height: number,
  riverCells?: Uint8Array,
): PlacedSymbol[] {
  const prng = createPrng(hash2(seed, 3, 0));
  const map = { width, height };
  const squaresX = Math.ceil(columns / DECORATION_SQUARE_CELLS);
  const squaresY = Math.ceil(rows / DECORATION_SQUARE_CELLS);
  const seaChance = Math.min(1, 8 / (squaresX * squaresY));
  let seaCount = 0;
  // Bucket side equals the spacing, so any too-close pair lies in the 3 x 3 neighbourhood.
  const buckets = new Map<number, number[]>();
  const symbols: PlacedSymbol[] = [];
  const sand: { x: number; y: number; scale: number; bush: boolean; oasis: boolean }[] = [];
  const grid = { width, height, columns, rows, terrain, biome };
  const minSquared = DECORATION_MIN_SPACING * DECORATION_MIN_SPACING;

  const isCrowded = (x: number, y: number): boolean => {
    const bx = Math.floor(x / DECORATION_MIN_SPACING);
    const by = Math.floor(y / DECORATION_MIN_SPACING);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = buckets.get((by + dy) * (squaresX + 2) + (bx + dx));
        if (!list) continue;
        for (const j of list) {
          const o = symbols[j];
          const ddx = o.x - x;
          const ddy = o.y - y;
          if (ddx * ddx + ddy * ddy < minSquared) return true;
        }
      }
    }
    return false;
  };

  for (let sy = 0; sy < squaresY; sy++) {
    for (let sx = 0; sx < squaresX; sx++) {
      if (symbols.length >= MAX_DECORATIONS) return symbols;
      // Always draw four values per square, so later squares do not depend on earlier outcomes.
      const jx = prng.next();
      const jy = prng.next();
      const chance = prng.next();
      const variant = prng.next();
      const col = sx * DECORATION_SQUARE_CELLS + Math.floor(jx * DECORATION_SQUARE_CELLS);
      const row = sy * DECORATION_SQUARE_CELLS + Math.floor(jy * DECORATION_SQUARE_CELLS);
      if (col >= columns || row >= rows) continue;
      const i = row * columns + col;
      if (riverCells?.[i]) continue;
      const b = biome[i];
      let symbol: PlacedSymbol;
      const x = (col + 0.5) * CELL_SIZE;
      const y = (row + 0.5) * CELL_SIZE;
      if (!isInsideMap(map, { x, y })) continue;
      // Sand is accepted after the legacy scan, so it cannot displace existing decorations.
      if (terrain[i] === TerrainCode.Land && b === BiomeCode.Sand) {
        const bush = selectLandDecorationKind(b, chance, variant) !== null;
        const oasis = qualifiesForOasis(grid, col, row, variant, squaresX * squaresY);
        if (bush || oasis) sand.push({ x, y, scale: stepScale(14 + Math.floor(variant * 3)), bush, oasis });
        continue;
      }
      if (isCrowded(x, y)) continue;
      const sea = terrain[i] === TerrainCode.Sea;
      if (sea) {
        if (seaCount >= MAX_SEA_DECORATIONS || chance >= seaChance) continue;
        if (!hasOpenSeaClearance(terrain, columns, rows, col, row)) continue;
        symbol = { kind: SEA_DECORATION_KINDS[Math.floor(variant * SEA_DECORATION_KINDS.length)], x, y, scale: stepScale(13) };
      } else if (terrain[i] === TerrainCode.Land) {
        const kind = selectLandDecorationKind(b, chance, variant);
        if (!kind) continue;
        const steps = b === BiomeCode.Snow ? 20 : b === BiomeCode.Rocks ? 18 : 14;
        const scale = b === BiomeCode.Forest || b === BiomeCode.Swamp
          ? stepScale(8 + Math.floor(elevation[i] % 5))
          : stepScale(steps + Math.floor(variant * 3));
        symbol = { kind, x, y, scale };
      } else {
        continue;
      }
      const key = Math.floor(y / DECORATION_MIN_SPACING) * (squaresX + 2) + Math.floor(x / DECORATION_MIN_SPACING);
      const list = buckets.get(key);
      if (list) list.push(symbols.length);
      else buckets.set(key, [symbols.length]);
      symbols.push(symbol);
      if (sea) seaCount++;
    }
  }
  let oases = 0;
  for (const candidate of sand) {
    if (symbols.length >= MAX_DECORATIONS) break;
    const { x, y, scale } = candidate;
    if (isCrowded(x, y)) continue;
    const oasis = candidate.oasis && oases < 2;
    if (!oasis && !candidate.bush) continue;
    const key = Math.floor(y / DECORATION_MIN_SPACING) * (squaresX + 2) + Math.floor(x / DECORATION_MIN_SPACING);
    const list = buckets.get(key);
    if (list) list.push(symbols.length);
    else buckets.set(key, [symbols.length]);
    symbols.push({ kind: oasis ? 'oasis' : 'desert-bush', x, y, scale });
    if (oasis) oases++;
  }
  return symbols;
}
