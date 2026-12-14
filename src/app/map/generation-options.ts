import { parseNumericInput } from './numeric-input';
import type { BrushShape } from './brush';
import {
  validateWorldClimateOptions,
  type WorldClimateOptions,
} from './world-climate-options';
export type {
  ClimatePreset,
  ClimateAreaCount,
  ClimateShares,
  WorldClimateOptions,
} from './world-climate-options';

/**
 * Landmass generation options: the style catalog, limits and defaults, the normalizers for
 * editor inputs and strict validation of untrusted options. Pure TypeScript: no DOM, Angular,
 * Konva or Worker globals. Must not import landmass.ts (landmass.ts imports this module).
 */

export const LANDMASS_STYLES = ['continents', 'islands', 'archipelago', 'pangaea'] as const;
export type LandmassStyle = (typeof LANDMASS_STYLES)[number];
export type SeaCoverage = 'standard' | 'narrow' | 'central' | 'varied' | 'island-chain' | 'none';
export type CoastBrushShape = BrushShape | 'mixed';
export type CoastBrushChoice = CoastBrushShape | 'original';

export function isCoastBrushChoice(value: unknown): value is CoastBrushChoice {
  return value === 'original' || value === 'hard' || value === 'soft' || value === 'rough' || value === 'mixed';
}

export function isSeaCoverage(value: unknown): value is SeaCoverage {
  return value === 'standard' || value === 'narrow' || value === 'central' || value === 'varied' ||
    value === 'island-chain' || value === 'none';
}

export type MountainStyle = 'classic' | 'blended' | 'sketched' | '3d' | '3d-outlined';

export function isMountainStyle(value: unknown): value is MountainStyle {
  return value === 'classic' || value === 'blended' || value === 'sketched' || value === '3d' || value === '3d-outlined';
}

/** Generated Cliff paths along high coasts and the edges of hills ('none' is the absent behaviour). */
export type Cliffs = 'none' | 'few' | 'some' | 'many';
/** Generated Wilds patches on Land ('none' is the absent behaviour). */
export type WildsAmount = 'none' | 'light' | 'heavy';
/** 'flat' and '3d' swap generated trees for the flat banner or 3D trees ('classic' is the absent behaviour). */
export type TreeStyle = 'classic' | 'flat' | '3d';
/** Generated resources on matching terrain, on the Resources layer ('none' is the absent behaviour). */
export type ResourceAmount = 'none' | 'few' | 'some' | 'many';
/** Where generated resources go: scattered over the whole map ('map', the absent behaviour) or around settlements. */
export type ResourcePlacement = 'map' | 'settlements';
/** Where generated crests go: by the largest settlements or one per region (or landmass). */
export type CrestsMode = 'cities' | 'regions';
/** The Generate dialog's Crests choice: off or a crests mode. */
export type CrestsChoice = 'off' | CrestsMode;

/** The Generate dialog's Extras defaults for a fresh editor (the options' absent behaviour is none/classic/false). */
export const DEFAULT_DIALOG_CLIFFS: Cliffs = 'some';
export const DEFAULT_DIALOG_WILDS: WildsAmount = 'light';
export const DEFAULT_DIALOG_TREE_STYLE: TreeStyle = 'classic';
export const DEFAULT_DIALOG_SEA_CREATURES = true;
export const DEFAULT_DIALOG_SYMBOLS_3D = false;
export const DEFAULT_DIALOG_RESOURCES: ResourceAmount = 'some';
export const DEFAULT_DIALOG_RESOURCE_PLACEMENT: ResourcePlacement = 'map';
export const DEFAULT_DIALOG_CRESTS: CrestsChoice = 'cities';

export function isCliffs(value: unknown): value is Cliffs {
  return value === 'none' || value === 'few' || value === 'some' || value === 'many';
}

export function isWildsAmount(value: unknown): value is WildsAmount {
  return value === 'none' || value === 'light' || value === 'heavy';
}

export function isResourceAmount(value: unknown): value is ResourceAmount {
  return value === 'none' || value === 'few' || value === 'some' || value === 'many';
}

export function isResourcePlacement(value: unknown): value is ResourcePlacement {
  return value === 'map' || value === 'settlements';
}

export function isCrestsMode(value: unknown): value is CrestsMode {
  return value === 'cities' || value === 'regions';
}

export function isCrestsChoice(value: unknown): value is CrestsChoice {
  return value === 'off' || isCrestsMode(value);
}

/** The crests mode of (possibly unvalidated) options: legacy `crests: true` means 'cities'. */
export function crestsModeOf(options: { readonly crests?: unknown }): CrestsMode | null {
  const value = options.crests;
  if (value === true) return 'cities';
  return isCrestsMode(value) ? value : null;
}

export function isTreeStyle(value: unknown): value is TreeStyle {
  return value === 'classic' || value === 'flat' || value === '3d';
}

export interface LandmassStyleEntry {
  readonly id: LandmassStyle;
  readonly label: string;
}

const STYLE_LABELS: Readonly<Record<LandmassStyle, string>> = {
  continents: 'Continents',
  islands: 'Islands',
  archipelago: 'Archipelago',
  pangaea: 'Pangaea',
};

export const LANDMASS_STYLE_CATALOG: readonly LandmassStyleEntry[] = Object.freeze(
  LANDMASS_STYLES.map((id) => Object.freeze({ id, label: STYLE_LABELS[id] })),
);

// A Map, so lookups never reach Object.prototype names such as 'toString' or '__proto__'.
const BY_ID: ReadonlyMap<string, LandmassStyleEntry> = new Map(LANDMASS_STYLE_CATALOG.map((e) => [e.id, e]));

export function landmassStyleEntry(id: unknown): LandmassStyleEntry | undefined {
  return typeof id === 'string' ? BY_ID.get(id) : undefined;
}

export function isLandmassStyle(value: unknown): value is LandmassStyle {
  return landmassStyleEntry(value) !== undefined;
}

/** Share of the map that becomes non-Sea (Land plus inland Water). */
export const MIN_LAND_AMOUNT = 0.1;
export const MAX_LAND_AMOUNT = 0.7;
export const DEFAULT_LAND_AMOUNT = 0.4;
export const LAND_AMOUNT_STEP = 0.05;
export const MIN_SEED = 0;
export const MAX_SEED = 4294967295;
export const DEFAULT_LANDMASS_STYLE: LandmassStyle = 'continents';
export const DEFAULT_DECORATE = true;

export type GenerationGenerator = 'classic' | 'world';
export type Mountains = 'none' | 'few' | 'normal' | 'many';
export type MountainPasses = 'none' | 'some' | 'many';
export type Coastline = 'smooth' | 'normal' | 'rugged' | 'mixed';
export type Rivers = 'none' | 'few' | 'some' | 'many';
export const LAKE_AMOUNTS = ['natural', 'none', 'few', 'some', 'many'] as const;
export type Lakes = (typeof LAKE_AMOUNTS)[number];
export const DEFAULT_LAKES: Lakes = 'natural';

export function isLakes(value: unknown): value is Lakes {
  return LAKE_AMOUNTS.some((amount) => amount === value);
}
export type SettlementDensity = 'none' | 'few' | 'some' | 'many';
export type SettlementStyle = 'illustrated' | 'markers' | '3d';
export type Roads = 'none' | 'main' | 'all';
export const DEFAULT_WORLD_SETTLEMENTS: SettlementDensity = 'some';
export const DEFAULT_WORLD_SETTLEMENT_STYLE: SettlementStyle = 'illustrated';
export const DEFAULT_WORLD_ROADS: Roads = 'main';
export const DEFAULT_WORLD_NAME_SETTLEMENTS = true;

export function isSettlementDensity(value: unknown): value is SettlementDensity {
  return value === 'none' || value === 'few' || value === 'some' || value === 'many';
}

export function isSettlementStyle(value: unknown): value is SettlementStyle {
  return value === 'illustrated' || value === 'markers' || value === '3d';
}

export function isRoads(value: unknown): value is Roads {
  return value === 'none' || value === 'main' || value === 'all';
}
export const DEFAULT_WORLD_RIVERS: Rivers = 'some';

export function isRivers(value: unknown): value is Rivers {
  return value === 'none' || value === 'few' || value === 'some' || value === 'many';
}
export const DEFAULT_WORLD_MOUNTAINS: Mountains = 'normal';
export const DEFAULT_WORLD_MOUNTAIN_PASSES: MountainPasses = 'some';
/** Requests saved without a coastline choice use the original profile. */
export const DEFAULT_WORLD_COASTLINE: Coastline = 'normal';

export function isGenerationGenerator(value: unknown): value is GenerationGenerator {
  return value === 'classic' || value === 'world';
}

export function isMountains(value: unknown): value is Mountains {
  return value === 'none' || value === 'few' || value === 'normal' || value === 'many';
}

export function isMountainPasses(value: unknown): value is MountainPasses {
  return value === 'none' || value === 'some' || value === 'many';
}

export function isCoastline(value: unknown): value is Coastline {
  return value === 'smooth' || value === 'normal' || value === 'rugged' || value === 'mixed';
}

interface SharedGenerationOptions {
  seed: number;
  style: LandmassStyle;
  landAmount: number;
  seaCoverage?: SeaCoverage;
  coastBrushShape?: CoastBrushShape;
  decorate: boolean;
  /** Horizontally flips a seeded subset of generated decorations. */
  mirrorDecorations?: boolean;
  /** Adds dunes and green hills. Older settings omit this to reproduce their output. */
  terrainRelief?: boolean;
  /** Natural keeps the basins already created by the coastline shape. */
  lakes?: Lakes;
  mountainStyle?: MountainStyle;
  cliffs?: Cliffs;
  wilds?: WildsAmount;
  treeStyle?: TreeStyle;
  seaCreatures?: boolean;
  resources?: ResourceAmount;
  /** Where the resources go; absent means 'map'. Valid only with resources. */
  resourcePlacement?: ResourcePlacement;
  /**
   * Crests by the largest settlements ('cities', World generator with settlements only) or one per
   * region or landmass ('regions'); absent means off. Legacy `true`/`false` are accepted as input and
   * validate to 'cities'/absent.
   */
  crests?: CrestsMode | boolean;
  /**
   * Generated symbols with a 3D counterpart become that 3D (iso-) kind after generation; absent or
   * false keeps the 2D kinds. Positions and every other output stay as without it.
   */
  symbols3d?: boolean;
}

export interface ClassicGenerationOptions extends SharedGenerationOptions {
  settlements?: never;
  settlementStyle?: never;
  roads?: never;
  nameSettlements?: never;
  rivers?: never;
  generator?: 'classic';
  mountains?: never;
  mountainPasses?: never;
  coastline?: never;
  climatePreset?: never;
  desertAreas?: never;
  swampAreas?: never;
  coldNorth?: never;
  customShares?: never;
}

export interface WorldGenerationOptions
  extends SharedGenerationOptions, WorldClimateOptions {
  settlements?: SettlementDensity;
  settlementStyle?: SettlementStyle;
  roads?: Roads;
  nameSettlements?: boolean;
  rivers?: Rivers;
  generator: 'world';
  mountains?: Mountains;
  mountainPasses?: MountainPasses;
  coastline?: Coastline;
}

export interface NormalizedWorldGenerationOptions extends WorldGenerationOptions {
  mountains: Mountains;
  mountainPasses: MountainPasses;
  coastline: Coastline;
}

export type GenerationOptions = ClassicGenerationOptions | WorldGenerationOptions;

export type GenerationOptionsResult =
  | { ok: true; options: ClassicGenerationOptions | NormalizedWorldGenerationOptions }
  | { ok: false; reason: string };

/**
 * Snaps a requested land amount to LAND_AMOUNT_STEP and clamps it to the land amount range.
 * Blank, non-numeric or non-finite input keeps `previous`.
 */
export function normalizeLandAmount(input: unknown, previous: number): number {
  const n = parseNumericInput(input);
  if (n === null) return previous;
  const snapped = Number((Math.round(n / LAND_AMOUNT_STEP) * LAND_AMOUNT_STEP).toFixed(2));
  return Math.min(MAX_LAND_AMOUNT, Math.max(MIN_LAND_AMOUNT, snapped));
}

/**
 * Rounds a requested seed with Math.round (ties toward +Infinity) and clamps it to the seed
 * range. Blank, non-numeric or non-finite input keeps `previous`.
 */
export function normalizeSeed(input: unknown, previous: number): number {
  const n = parseNumericInput(input);
  if (n === null) return previous;
  return Math.min(MAX_SEED, Math.max(MIN_SEED, Math.round(n)));
}

const OPTION_KEYS: ReadonlySet<string> = new Set([
  'settlements',
  'settlementStyle',
  'roads',
  'nameSettlements',
  'rivers',
  'seed',
  'style',
  'landAmount',
  'seaCoverage',
  'coastBrushShape',
  'decorate',
  'terrainRelief',
  'mirrorDecorations',
  'lakes',
  'mountainStyle',
  'cliffs',
  'wilds',
  'treeStyle',
  'seaCreatures',
  'resources',
  'resourcePlacement',
  'crests',
  'symbols3d',
  'generator',
  'mountains',
  'mountainPasses',
  'coastline',
  'climatePreset',
  'desertAreas',
  'swampAreas',
  'coldNorth',
  'customShares',
]);

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * Strictly validates untrusted generation options. Only own keys count; unknown keys are
 * rejected; seed is required, the other fields default. The result is rebuilt from the
 * validated primitives, so it never aliases the input.
 */
export function validateGenerationOptions(input: unknown): GenerationOptionsResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, reason: 'options must be an object' };
  }
  const obj = input as Record<string, unknown>;
  for (const key of Reflect.ownKeys(obj)) {
    if (typeof key !== 'string' || !OPTION_KEYS.has(key)) {
      return { ok: false, reason: `options has an unknown key ${String(key)}` };
    }
  }

  const seed = hasOwn(obj, 'seed') ? obj['seed'] : undefined;
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < MIN_SEED || seed > MAX_SEED) {
    return { ok: false, reason: 'seed must be an integer from 0 to 4294967295' };
  }

  let style: LandmassStyle = DEFAULT_LANDMASS_STYLE;
  if (hasOwn(obj, 'style')) {
    const value = obj['style'];
    if (!isLandmassStyle(value)) {
      return { ok: false, reason: 'style must be one of continents, islands, archipelago, pangaea' };
    }
    style = value;
  }

  let landAmount = DEFAULT_LAND_AMOUNT;
  if (hasOwn(obj, 'landAmount')) {
    const value = obj['landAmount'];
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < MIN_LAND_AMOUNT ||
      value > MAX_LAND_AMOUNT
    ) {
      return { ok: false, reason: 'landAmount must be a number from 0.1 to 0.7' };
    }
    landAmount = normalizeLandAmount(value, DEFAULT_LAND_AMOUNT);
  }

  let decorate = DEFAULT_DECORATE;
  if (hasOwn(obj, 'decorate')) {
    const value = obj['decorate'];
    if (typeof value !== 'boolean') return { ok: false, reason: 'decorate must be true or false' };
    decorate = value;
  }

  const options: GenerationOptions = { seed, style, landAmount, decorate };
  if (hasOwn(obj, 'coastBrushShape')) {
    const value = obj['coastBrushShape'];
    if (!isCoastBrushChoice(value)) return { ok: false, reason: 'coastBrushShape must be original, hard, soft, rough or mixed' };
    if (value !== 'original') options.coastBrushShape = value;
  }
  if (hasOwn(obj, 'seaCoverage')) {
    const value = obj['seaCoverage'];
    if (!isSeaCoverage(value)) return { ok: false, reason: 'seaCoverage must be standard, narrow, central, varied, island-chain or none' };
    if (value !== 'standard') options.seaCoverage = value;
  }
  if (hasOwn(obj, 'lakes')) {
    const value = obj['lakes'];
    if (!isLakes(value)) return { ok: false, reason: 'lakes must be natural, none, few, some or many' };
    if (value !== DEFAULT_LAKES) options.lakes = value;
  }
  if (hasOwn(obj, 'mirrorDecorations')) {
    const value = obj['mirrorDecorations'];
    if (typeof value !== 'boolean') return { ok: false, reason: 'mirrorDecorations must be true or false' };
    if (value) options.mirrorDecorations = true;
  }
  if (hasOwn(obj, 'terrainRelief')) {
    const value = obj['terrainRelief'];
    if (typeof value !== 'boolean') return { ok: false, reason: 'terrainRelief must be true or false' };
    if (value) options.terrainRelief = true;
  }
  if (hasOwn(obj, 'mountainStyle')) {
    const value = obj['mountainStyle'];
    if (!isMountainStyle(value)) return { ok: false, reason: 'mountainStyle must be classic, blended, sketched, 3d or 3d-outlined' };
    if (value !== 'classic') options.mountainStyle = value;
  }
  // The extras keep a key only when it differs from the absent behaviour, like mountainStyle.
  if (hasOwn(obj, 'cliffs')) {
    const value = obj['cliffs'];
    if (!isCliffs(value)) return { ok: false, reason: 'cliffs must be none, few, some or many' };
    if (value !== 'none') options.cliffs = value;
  }
  if (hasOwn(obj, 'wilds')) {
    const value = obj['wilds'];
    if (!isWildsAmount(value)) return { ok: false, reason: 'wilds must be none, light or heavy' };
    if (value !== 'none') options.wilds = value;
  }
  if (hasOwn(obj, 'treeStyle')) {
    const value = obj['treeStyle'];
    if (!isTreeStyle(value)) return { ok: false, reason: 'treeStyle must be classic, flat or 3d' };
    if (value !== 'classic') options.treeStyle = value;
  }
  if (hasOwn(obj, 'seaCreatures')) {
    const value = obj['seaCreatures'];
    if (typeof value !== 'boolean') return { ok: false, reason: 'seaCreatures must be true or false' };
    if (value) options.seaCreatures = true;
  }
  if (hasOwn(obj, 'resources')) {
    const value = obj['resources'];
    if (!isResourceAmount(value)) return { ok: false, reason: 'resources must be none, few, some or many' };
    if (value !== 'none') options.resources = value;
  }
  if (hasOwn(obj, 'resourcePlacement')) {
    const value = obj['resourcePlacement'];
    if (!isResourcePlacement(value)) return { ok: false, reason: 'resourcePlacement must be map or settlements' };
    if (options.resources === undefined) return { ok: false, reason: 'resourcePlacement requires resources' };
    if (value !== 'map') options.resourcePlacement = value;
  }
  if (hasOwn(obj, 'crests')) {
    const value = obj['crests'];
    if (typeof value !== 'boolean' && !isCrestsMode(value)) {
      return { ok: false, reason: 'crests must be cities or regions (or legacy true or false)' };
    }
    // Legacy true (saved before the crests modes) is the cities mode.
    if (value === true) options.crests = 'cities';
    else if (value !== false) options.crests = value;
  }
  if (hasOwn(obj, 'symbols3d')) {
    const value = obj['symbols3d'];
    if (typeof value !== 'boolean') return { ok: false, reason: 'symbols3d must be true or false' };
    if (value) options.symbols3d = true;
  }
  const generator = hasOwn(obj, 'generator') ? obj['generator'] : 'classic';
  if (!isGenerationGenerator(generator)) return { ok: false, reason: 'generator must be classic or world' };
  if (generator !== 'world') {
    for (const key of [
      'settlements',
      'settlementStyle',
      'roads',
      'nameSettlements',
      'rivers',
      'mountains',
      'mountainPasses',
      'coastline',
      'climatePreset',
      'desertAreas',
      'swampAreas',
      'coldNorth',
      'customShares',
    ]) {
      if (hasOwn(obj, key)) return { ok: false, reason: `${key} requires generator world` };
    }
    return { ok: true, options };
  }
  const mountains = hasOwn(obj, 'mountains') ? obj['mountains'] : DEFAULT_WORLD_MOUNTAINS;
  const mountainPasses = hasOwn(obj, 'mountainPasses') ? obj['mountainPasses'] : DEFAULT_WORLD_MOUNTAIN_PASSES;
  const coastline = hasOwn(obj, 'coastline') ? obj['coastline'] : DEFAULT_WORLD_COASTLINE;
  if (!isMountains(mountains)) return { ok: false, reason: 'mountains must be none, few, normal or many' };
  if (!isMountainPasses(mountainPasses)) return { ok: false, reason: 'mountainPasses must be none, some or many' };
  if (!isCoastline(coastline)) return { ok: false, reason: 'coastline must be smooth, normal, rugged or mixed' };
  const climate = validateWorldClimateOptions(obj);
  if (!climate.ok) return climate;
  const rivers = hasOwn(obj, 'rivers') ? obj['rivers'] : DEFAULT_WORLD_RIVERS;
  if (!isRivers(rivers)) return { ok: false, reason: 'rivers must be none, few, some or many' };
  const settlements = hasOwn(obj, 'settlements') ? obj['settlements'] : DEFAULT_WORLD_SETTLEMENTS;
  const settlementStyle = hasOwn(obj, 'settlementStyle') ? obj['settlementStyle'] : DEFAULT_WORLD_SETTLEMENT_STYLE;
  const roads = hasOwn(obj, 'roads') ? obj['roads'] : DEFAULT_WORLD_ROADS;
  const nameSettlements = hasOwn(obj, 'nameSettlements') ? obj['nameSettlements'] : DEFAULT_WORLD_NAME_SETTLEMENTS;
  if (!isSettlementDensity(settlements)) return { ok: false, reason: 'settlements must be none, few, some or many' };
  if (!isSettlementStyle(settlementStyle)) return { ok: false, reason: 'settlementStyle must be illustrated, markers or 3d' };
  if (!isRoads(roads)) return { ok: false, reason: 'roads must be none, main or all' };
  if (typeof nameSettlements !== 'boolean') return { ok: false, reason: 'nameSettlements must be true or false' };
  return {
    ok: true,
    options: {
      ...options,
      generator: 'world',
      mountains,
      mountainPasses,
      coastline,
      ...climate.options,
      ...(rivers !== DEFAULT_WORLD_RIVERS ? { rivers } : {}),
      ...(settlements !== DEFAULT_WORLD_SETTLEMENTS ? { settlements } : {}),
      ...(settlementStyle !== DEFAULT_WORLD_SETTLEMENT_STYLE ? { settlementStyle } : {}),
      ...(roads !== DEFAULT_WORLD_ROADS ? { roads } : {}),
      ...(nameSettlements !== DEFAULT_WORLD_NAME_SETTLEMENTS ? { nameSettlements } : {}),
    },
  };
}
