import {
  DEFAULT_DECORATE,
  DEFAULT_LAND_AMOUNT,
  DEFAULT_LANDMASS_STYLE,
  LANDMASS_STYLES,
  LANDMASS_STYLE_CATALOG,
  LAND_AMOUNT_STEP,
  MAX_LAND_AMOUNT,
  MAX_SEED,
  MIN_LAND_AMOUNT,
  MIN_SEED,
  isLandmassStyle,
  landmassStyleEntry,
  normalizeLandAmount,
  normalizeSeed,
  validateGenerationOptions,
  type GenerationOptions,
  type GenerationOptionsResult,
} from './generation-options';

const SEED_REASON = 'seed must be an integer from 0 to 4294967295';
const STYLE_REASON = 'style must be one of continents, islands, archipelago, pangaea';
const LAND_AMOUNT_REASON = 'landAmount must be a number from 0.1 to 0.7';
const DECORATE_REASON = 'decorate must be true or false';
const OBJECT_REASON = 'options must be an object';

/** Validates untrusted input and returns the reason of the rejection ('' when it was accepted). */
function reasonFor(input: unknown): string {
  const result: GenerationOptionsResult = validateGenerationOptions(input);
  return result.ok ? '' : result.reason;
}

/** Validates input that must be accepted and returns the normalized options. */
function acceptedOptions(input: unknown): GenerationOptions {
  const result: GenerationOptionsResult = validateGenerationOptions(input);
  if (!result.ok) throw new Error('expected the options to be accepted, got: ' + result.reason);
  return result.options;
}

describe('LANDMASS_STYLES', () => {
  it('lists continents, islands, archipelago and pangaea in this order', () => {
    expect([...LANDMASS_STYLES]).toEqual(['continents', 'islands', 'archipelago', 'pangaea']);
  });
});

describe('LANDMASS_STYLE_CATALOG', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(LANDMASS_STYLE_CATALOG)).toBe(true);
  });

  it('lists an id and a label for each style in the same order as LANDMASS_STYLES', () => {
    expect(LANDMASS_STYLE_CATALOG.map((e: { id: string }) => e.id)).toEqual([...LANDMASS_STYLES]);
    expect(LANDMASS_STYLE_CATALOG.map((e: { label: string }) => e.label)).toEqual([
      'Continents',
      'Islands',
      'Archipelago',
      'Pangaea',
    ]);
  });
});

describe('isLandmassStyle', () => {
  it('is true for the four style ids', () => {
    expect(isLandmassStyle('continents')).toBe(true);
    expect(isLandmassStyle('islands')).toBe(true);
    expect(isLandmassStyle('archipelago')).toBe(true);
    expect(isLandmassStyle('pangaea')).toBe(true);
  });

  it('is false for prototype names', () => {
    expect(isLandmassStyle('__proto__')).toBe(false);
    expect(isLandmassStyle('toString')).toBe(false);
    expect(isLandmassStyle('constructor')).toBe(false);
  });

  it('is false for the empty string and for non-strings', () => {
    expect(isLandmassStyle('')).toBe(false);
    expect(isLandmassStyle(1)).toBe(false);
    expect(isLandmassStyle(null)).toBe(false);
    expect(isLandmassStyle(undefined)).toBe(false);
    expect(isLandmassStyle({})).toBe(false);
  });

  it('is false for differently cased ids', () => {
    expect(isLandmassStyle('Islands')).toBe(false);
    expect(isLandmassStyle('PANGAEA')).toBe(false);
  });
});

describe('landmassStyleEntry', () => {
  it('returns the catalog entry for a known id', () => {
    expect(landmassStyleEntry('islands')).toEqual({ id: 'islands', label: 'Islands' });
    expect(landmassStyleEntry('pangaea')).toEqual({ id: 'pangaea', label: 'Pangaea' });
  });

  it('returns undefined for prototype names and unknown ids', () => {
    expect(landmassStyleEntry('__proto__')).toBeUndefined();
    expect(landmassStyleEntry('toString')).toBeUndefined();
    expect(landmassStyleEntry('constructor')).toBeUndefined();
    expect(landmassStyleEntry('Islands')).toBeUndefined();
    expect(landmassStyleEntry('')).toBeUndefined();
  });
});

describe('generation limits and defaults', () => {
  it('limits the land amount to 0.1 to 0.7 in steps of 0.05', () => {
    expect(MIN_LAND_AMOUNT).toBe(0.1);
    expect(MAX_LAND_AMOUNT).toBe(0.7);
    expect(LAND_AMOUNT_STEP).toBe(0.05);
  });

  it('defaults the land amount to 0.4', () => {
    expect(DEFAULT_LAND_AMOUNT).toBe(0.4);
  });

  it('limits the seed to the integers from 0 to 4294967295', () => {
    expect(MIN_SEED).toBe(0);
    expect(MAX_SEED).toBe(4294967295);
  });

  it('defaults to the continents style with decorations on', () => {
    expect(DEFAULT_LANDMASS_STYLE).toBe('continents');
    expect(DEFAULT_DECORATE).toBe(true);
  });
});

describe('normalizeLandAmount', () => {
  it('snaps the string 0.43 to 0.45', () => {
    expect(normalizeLandAmount('0.43', 0.55)).toBe(0.45);
  });

  it('snaps 0.42 to 0.4', () => {
    expect(normalizeLandAmount(0.42, 0.55)).toBe(0.4);
  });

  it('clamps 5 to 0.7', () => {
    expect(normalizeLandAmount(5, 0.55)).toBe(0.7);
  });

  it('clamps -1 to 0.1', () => {
    expect(normalizeLandAmount(-1, 0.55)).toBe(0.1);
  });

  it('keeps previous for an empty string', () => {
    expect(normalizeLandAmount('', 0.55)).toBe(0.55);
  });

  it('keeps previous for a blank string', () => {
    expect(normalizeLandAmount('   ', 0.55)).toBe(0.55);
  });

  it('keeps previous for the text abc', () => {
    expect(normalizeLandAmount('abc', 0.55)).toBe(0.55);
  });

  it('keeps previous for NaN', () => {
    expect(normalizeLandAmount(Number.NaN, 0.55)).toBe(0.55);
  });

  it('keeps previous for Infinity and -Infinity', () => {
    expect(normalizeLandAmount(Infinity, 0.55)).toBe(0.55);
    expect(normalizeLandAmount(-Infinity, 0.55)).toBe(0.55);
  });

  it('keeps previous for null, undefined, booleans and objects', () => {
    expect(normalizeLandAmount(null, 0.55)).toBe(0.55);
    expect(normalizeLandAmount(undefined, 0.55)).toBe(0.55);
    expect(normalizeLandAmount(true, 0.55)).toBe(0.55);
    expect(normalizeLandAmount({}, 0.55)).toBe(0.55);
  });

  it('keeps exact step values unchanged', () => {
    expect(normalizeLandAmount(0.1, 0.55)).toBe(0.1);
    expect(normalizeLandAmount(0.35, 0.55)).toBe(0.35);
    expect(normalizeLandAmount(0.6, 0.55)).toBe(0.6);
    expect(normalizeLandAmount(0.7, 0.55)).toBe(0.7);
  });
});

describe('normalizeSeed', () => {
  it('rounds the string 12.5 to 13', () => {
    expect(normalizeSeed('12.5', 7)).toBe(13);
  });

  it('rounds 7.4 to 7', () => {
    expect(normalizeSeed(7.4, 99)).toBe(7);
  });

  it('clamps -3 to 0', () => {
    expect(normalizeSeed(-3, 99)).toBe(0);
  });

  it('clamps 1e12 to 4294967295', () => {
    expect(normalizeSeed(1e12, 99)).toBe(4294967295);
  });

  it('keeps the previous seed for an empty string', () => {
    expect(normalizeSeed('', 99)).toBe(99);
  });

  it('keeps the previous seed for the text abc', () => {
    expect(normalizeSeed('abc', 99)).toBe(99);
  });

  it('keeps previous for NaN, Infinity and -Infinity', () => {
    expect(normalizeSeed(Number.NaN, 99)).toBe(99);
    expect(normalizeSeed(Infinity, 99)).toBe(99);
    expect(normalizeSeed(-Infinity, 99)).toBe(99);
  });

  it('keeps previous for null and undefined', () => {
    expect(normalizeSeed(null, 99)).toBe(99);
    expect(normalizeSeed(undefined, 99)).toBe(99);
  });

  it('rounds the tie 2.5 up to 3', () => {
    expect(normalizeSeed(2.5, 99)).toBe(3);
  });

  it('reads integer strings and keeps the largest seed', () => {
    expect(normalizeSeed('42', 99)).toBe(42);
    expect(normalizeSeed(4294967295, 99)).toBe(4294967295);
    expect(normalizeSeed(0, 99)).toBe(0);
  });
});

describe('validateGenerationOptions', () => {
  it('rejects a number as options', () => {
    expect(reasonFor(42)).toBe(OBJECT_REASON);
  });

  it('rejects a string as options', () => {
    expect(reasonFor('seed')).toBe(OBJECT_REASON);
  });

  it('rejects null as options', () => {
    expect(reasonFor(null)).toBe(OBJECT_REASON);
  });

  it('rejects an array as options', () => {
    expect(reasonFor([])).toBe(OBJECT_REASON);
    expect(reasonFor([{ seed: 1 }])).toBe(OBJECT_REASON);
  });

  it('rejects undefined as options', () => {
    expect(reasonFor(undefined)).toBe(OBJECT_REASON);
  });

  it('rejects an unknown key and names it', () => {
    const reason = reasonFor({ seed: 1, extra: true });
    expect(reason).not.toBe('');
    expect(reason).toContain('extra');
    expect(reason).toContain('unknown');
  });

  it('rejects an own __proto__ key from JSON.parse and names it', () => {
    const input: unknown = JSON.parse('{"seed":1,"__proto__":{}}');
    const reason = reasonFor(input);
    expect(reason).not.toBe('');
    expect(reason).toContain('__proto__');
  });

  it('rejects a missing seed', () => {
    expect(reasonFor({})).toBe(SEED_REASON);
    expect(reasonFor({ style: 'islands' })).toBe(SEED_REASON);
  });

  it('rejects a seed that is not an integer', () => {
    expect(reasonFor({ seed: 1.5 })).toBe(SEED_REASON);
  });

  it('rejects a negative seed', () => {
    expect(reasonFor({ seed: -1 })).toBe(SEED_REASON);
  });

  it('rejects a seed above 4294967295', () => {
    expect(reasonFor({ seed: 4294967296 })).toBe(SEED_REASON);
  });

  it('rejects a seed given as a string', () => {
    expect(reasonFor({ seed: '7' })).toBe(SEED_REASON);
  });

  it('rejects a NaN seed', () => {
    expect(reasonFor({ seed: Number.NaN })).toBe(SEED_REASON);
  });

  it('rejects an inherited seed as missing', () => {
    expect(reasonFor(Object.create({ seed: 1 }))).toBe(SEED_REASON);
  });

  it('rejects the differently cased style Islands', () => {
    expect(reasonFor({ seed: 1, style: 'Islands' })).toBe(STYLE_REASON);
  });

  it('rejects the style __proto__', () => {
    expect(reasonFor({ seed: 1, style: '__proto__' })).toBe(STYLE_REASON);
  });

  it('rejects a style that is not a string', () => {
    expect(reasonFor({ seed: 1, style: 5 })).toBe(STYLE_REASON);
  });

  it('rejects a land amount below 0.1', () => {
    expect(reasonFor({ seed: 1, landAmount: 0.05 })).toBe(LAND_AMOUNT_REASON);
  });

  it('rejects a land amount above 0.7', () => {
    expect(reasonFor({ seed: 1, landAmount: 0.75 })).toBe(LAND_AMOUNT_REASON);
  });

  it('rejects a land amount given as a string', () => {
    expect(reasonFor({ seed: 1, landAmount: '0.4' })).toBe(LAND_AMOUNT_REASON);
  });

  it('rejects a NaN land amount', () => {
    expect(reasonFor({ seed: 1, landAmount: Number.NaN })).toBe(LAND_AMOUNT_REASON);
  });

  it('rejects an infinite land amount', () => {
    expect(reasonFor({ seed: 1, landAmount: Infinity })).toBe(LAND_AMOUNT_REASON);
  });

  it('rejects a decorate value that is not a boolean', () => {
    expect(reasonFor({ seed: 1, decorate: 'yes' })).toBe(DECORATE_REASON);
    expect(reasonFor({ seed: 1, decorate: 1 })).toBe(DECORATE_REASON);
  });

  it('takes the defaults when style, landAmount and decorate are missing', () => {
    expect(acceptedOptions({ seed: 7 })).toEqual({
      seed: 7,
      style: 'continents',
      landAmount: 0.4,
      decorate: true,
    });
  });

  it('accepts the seed limits 0 and 4294967295', () => {
    expect(acceptedOptions({ seed: 0 }).seed).toBe(0);
    expect(acceptedOptions({ seed: 4294967295 }).seed).toBe(4294967295);
  });

  it('accepts every style id', () => {
    for (const style of ['continents', 'islands', 'archipelago', 'pangaea']) {
      expect(acceptedOptions({ seed: 1, style }).style).toBe(style);
    }
  });

  it('accepts the land amount limits 0.1 and 0.7', () => {
    expect(acceptedOptions({ seed: 1, landAmount: 0.1 }).landAmount).toBe(0.1);
    expect(acceptedOptions({ seed: 1, landAmount: 0.7 }).landAmount).toBe(0.7);
  });

  it('accepts decorate false', () => {
    expect(acceptedOptions({ seed: 1, decorate: false }).decorate).toBe(false);
  });

  it('snaps a valid land amount of 0.42 to 0.4', () => {
    expect(acceptedOptions({ seed: 1, landAmount: 0.42 }).landAmount).toBe(0.4);
  });

  it('returns exactly the four fields seed, style, landAmount and decorate', () => {
    const options = acceptedOptions({ seed: 5, style: 'islands', landAmount: 0.5, decorate: false });
    expect(Object.keys(options).sort()).toEqual(['decorate', 'landAmount', 'seed', 'style']);
    expect(options).toEqual({ seed: 5, style: 'islands', landAmount: 0.5, decorate: false });
  });

  it('returns a new object that later changes to the input cannot reach', () => {
    const input = { seed: 5, style: 'islands', landAmount: 0.5, decorate: false };
    const options = acceptedOptions(input);
    expect(options).not.toBe(input);
    input.seed = 9;
    input.style = 'pangaea';
    input.landAmount = 0.7;
    input.decorate = true;
    expect(options).toEqual({ seed: 5, style: 'islands', landAmount: 0.5, decorate: false });
  });

  it('accepts a frozen input and leaves it unchanged', () => {
    const input = Object.freeze({ seed: 5, style: 'archipelago', landAmount: 0.3, decorate: true });
    const options = acceptedOptions(input);
    expect(options.style).toBe('archipelago');
    expect(input).toEqual({ seed: 5, style: 'archipelago', landAmount: 0.3, decorate: true });
  });
});
