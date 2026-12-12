export type ClimatePreset =
  'temperate' | 'arid' | 'lush' | 'cold' | 'swampy' | 'zoned' | 'custom';
export type ClimateAreaCount = 'none' | 'few' | 'some' | 'many';
export interface ClimateShares {
  readonly plains: number;
  readonly forest: number;
  readonly desert: number;
  readonly swamp: number;
  readonly snow: number;
}
export interface WorldClimateOptions {
  climatePreset?: ClimatePreset;
  desertAreas?: ClimateAreaCount;
  swampAreas?: ClimateAreaCount;
  coldNorth?: boolean;
  customShares?: ClimateShares;
}

export const CLIMATE_SHARE_KEYS = [
  'plains',
  'forest',
  'desert',
  'swamp',
  'snow',
] as const;
export const TEMPERATE_SHARES: ClimateShares = Object.freeze({
  plains: 55,
  forest: 31,
  desert: 7,
  swamp: 3,
  snow: 4,
});

export function isClimatePreset(value: unknown): value is ClimatePreset {
  return (
    value === 'temperate' ||
    value === 'arid' ||
    value === 'lush' ||
    value === 'cold' ||
    value === 'swampy' ||
    value === 'zoned' ||
    value === 'custom'
  );
}

export function isClimateAreaCount(value: unknown): value is ClimateAreaCount {
  return (
    value === 'none' || value === 'few' || value === 'some' || value === 'many'
  );
}

export function isClimateShares(value: unknown): value is ClimateShares {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== CLIMATE_SHARE_KEYS.length) return false;
  return CLIMATE_SHARE_KEYS.every((key) => {
    if (!Object.prototype.hasOwnProperty.call(value, key)) return false;
    const weight = (value as Record<string, unknown>)[key];
    return (
      typeof weight === 'number' &&
      Number.isInteger(weight) &&
      weight >= 0 &&
      weight <= 100
    );
  });
}

export function validateWorldClimateOptions(
  input: Record<string, unknown>,
): { ok: true; options: WorldClimateOptions } | { ok: false; reason: string } {
  const options: WorldClimateOptions = {};
  const own = (key: string) => Object.prototype.hasOwnProperty.call(input, key);
  if (own('climatePreset')) {
    if (!isClimatePreset(input['climatePreset']))
      return {
        ok: false,
        reason:
          'climatePreset must be temperate, arid, lush, cold, swampy, zoned or custom',
      };
    options.climatePreset = input['climatePreset'];
  }
  for (const key of ['desertAreas', 'swampAreas'] as const) {
    if (!own(key)) continue;
    if (!isClimateAreaCount(input[key]))
      return { ok: false, reason: `${key} must be none, few, some or many` };
    options[key] = input[key];
  }
  if (own('coldNorth')) {
    if (typeof input['coldNorth'] !== 'boolean')
      return { ok: false, reason: 'coldNorth must be true or false' };
    options.coldNorth = input['coldNorth'];
  }
  if (own('customShares')) {
    if (!isClimateShares(input['customShares']))
      return {
        ok: false,
        reason:
          'customShares must contain exactly five own integer shares from 0 to 100: plains, forest, desert, swamp, snow',
      };
    options.customShares = copyShares(input['customShares']);
  }
  if (options.climatePreset === 'custom' && !options.customShares) {
    return { ok: false, reason: 'custom climatePreset requires customShares' };
  }
  return { ok: true, options };
}

export function worldClimateCellTargets(
  options: WorldClimateOptions,
  eligibleCells: number,
): ClimateShares {
  const preset = options.climatePreset ?? 'temperate';
  const weights = copyShares(
    preset === 'custom' ? options.customShares! : PRESET_SHARES[preset],
  );
  if (options.desertAreas === 'none') weights.desert = 0;
  if (options.swampAreas === 'none') weights.swamp = 0;
  let total = CLIMATE_SHARE_KEYS.reduce((sum, key) => sum + weights[key], 0);
  if (total === 0) {
    Object.assign(weights, TEMPERATE_SHARES);
    if (options.desertAreas === 'none') weights.desert = 0;
    if (options.swampAreas === 'none') weights.swamp = 0;
    total = CLIMATE_SHARE_KEYS.reduce((sum, key) => sum + weights[key], 0);
  }
  const targets = { plains: 0, forest: 0, desert: 0, swamp: 0, snow: 0 };
  const remainders = CLIMATE_SHARE_KEYS.map((key, order) => {
    const numerator = eligibleCells * weights[key];
    targets[key] = Math.floor(numerator / total);
    return { key, order, remainder: numerator % total };
  });
  const remaining =
    eligibleCells -
    CLIMATE_SHARE_KEYS.reduce((sum, key) => sum + targets[key], 0);
  remainders.sort((a, b) => b.remainder - a.remainder || a.order - b.order);
  for (let i = 0; i < remaining; i++) targets[remainders[i].key]++;
  return targets;
}

const PRESET_SHARES: Readonly<
  Record<Exclude<ClimatePreset, 'custom'>, ClimateShares>
> = {
  temperate: TEMPERATE_SHARES,
  arid: { plains: 29, forest: 12, desert: 53, swamp: 5, snow: 1 },
  lush: { plains: 24, forest: 61, desert: 5, swamp: 8, snow: 2 },
  cold: { plains: 26, forest: 19, desert: 6, swamp: 4, snow: 45 },
  zoned: { plains: 35, forest: 29, desert: 18, swamp: 4, snow: 14 },
  swampy: { plains: 32, forest: 28, desert: 7, swamp: 30, snow: 3 },
};

function copyShares(shares: ClimateShares) {
  return {
    plains: shares.plains,
    forest: shares.forest,
    desert: shares.desert,
    swamp: shares.swamp,
    snow: shares.snow,
  };
}
