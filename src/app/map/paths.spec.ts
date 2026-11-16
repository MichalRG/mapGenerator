import {
  DEFAULT_PATH_KIND,
  DEFAULT_PATH_WIDTH,
  MAX_PATHS,
  MAX_PATH_POINTS,
  MAX_PATH_WIDTH,
  MIN_PATH_POINTS,
  MIN_PATH_WIDTH,
  PATH_CATALOG,
  PATH_HANDLE_RADIUS_PX,
  PATH_HIT_TOLERANCE_PX,
  PATH_KINDS,
  PATH_MIN_POINT_SPACING_PX,
  PATH_WIDTH_STEP,
  RIVER_SOURCE_WIDTH_RATIO,
  isPathKind,
  normalizePathWidth,
  pathEntry,
} from './paths';

const PROTOTYPE_NAMES = ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'valueOf'];

describe('path constants', () => {
  it('lists the path kinds river, road and sea-route in that order', () => {
    expect([...PATH_KINDS]).toEqual(['river', 'road', 'sea-route']);
  });

  it('uses river as the default path kind', () => {
    expect(DEFAULT_PATH_KIND).toBe('river');
  });

  it('limits the path width to 1 to 32 with a default of 4 and a step of 1', () => {
    expect(MIN_PATH_WIDTH).toBe(1);
    expect(MAX_PATH_WIDTH).toBe(32);
    expect(DEFAULT_PATH_WIDTH).toBe(4);
    expect(PATH_WIDTH_STEP).toBe(1);
  });

  it('limits a path to 2 to 500 points and a project to 2000 paths', () => {
    expect(MIN_PATH_POINTS).toBe(2);
    expect(MAX_PATH_POINTS).toBe(500);
    expect(MAX_PATHS).toBe(2000);
  });

  it('uses a hit tolerance of 6 px, a handle radius of 8 px and a point spacing of 4 px', () => {
    expect(PATH_HIT_TOLERANCE_PX).toBe(6);
    expect(PATH_HANDLE_RADIUS_PX).toBe(8);
    expect(PATH_MIN_POINT_SPACING_PX).toBe(4);
  });

  it('starts a river at 0.4 of its width at the source', () => {
    expect(RIVER_SOURCE_WIDTH_RATIO).toBe(0.4);
  });
});

describe('PATH_CATALOG', () => {
  it('has one entry per kind in PATH_KINDS order', () => {
    expect(PATH_CATALOG.map((e: { kind: string }) => e.kind)).toEqual([...PATH_KINDS]);
  });

  it('labels the kinds River, Road and Sea route', () => {
    expect(PATH_CATALOG.map((e: { label: string }) => e.label)).toEqual(['River', 'Road', 'Sea route']);
  });

  it('is frozen, and so is every entry', () => {
    expect(Object.isFrozen(PATH_CATALOG)).toBe(true);
    for (const entry of PATH_CATALOG) expect(Object.isFrozen(entry)).toBe(true);
  });
});

describe('pathEntry', () => {
  it('returns the catalog entry for each known kind', () => {
    for (const kind of PATH_KINDS) {
      const entry = pathEntry(kind);
      expect(entry).toBeDefined();
      expect(entry?.kind).toBe(kind);
      expect(PATH_CATALOG).toContain(entry);
    }
  });

  it('returns undefined for the Object.prototype names', () => {
    for (const name of PROTOTYPE_NAMES) expect(pathEntry(name), name).toBeUndefined();
  });

  it('returns undefined for an empty string, a different case and a spaced spelling', () => {
    expect(pathEntry('')).toBeUndefined();
    expect(pathEntry('River')).toBeUndefined();
    expect(pathEntry('ROAD')).toBeUndefined();
    expect(pathEntry('sea route')).toBeUndefined();
    expect(pathEntry(' river')).toBeUndefined();
  });

  it('returns undefined for values that are not strings', () => {
    for (const value of [undefined, null, 0, 1, NaN, true, {}, [], ['river'], { kind: 'river' }]) {
      expect(pathEntry(value)).toBeUndefined();
    }
  });
});

describe('isPathKind', () => {
  it('is true for river, road and sea-route', () => {
    expect(isPathKind('river')).toBe(true);
    expect(isPathKind('road')).toBe(true);
    expect(isPathKind('sea-route')).toBe(true);
  });

  it('is false for the Object.prototype names', () => {
    for (const name of PROTOTYPE_NAMES) expect(isPathKind(name), name).toBe(false);
  });

  it('is false for an empty string, a different case and a spaced spelling', () => {
    expect(isPathKind('')).toBe(false);
    expect(isPathKind('River')).toBe(false);
    expect(isPathKind('sea route')).toBe(false);
    expect(isPathKind('sea_route')).toBe(false);
  });

  it('is false for values that are not strings', () => {
    for (const value of [undefined, null, 0, NaN, false, {}, [], ['river']]) {
      expect(isPathKind(value)).toBe(false);
    }
  });
});

describe('normalizePathWidth', () => {
  it('returns 5 for the number 5', () => {
    expect(normalizePathWidth(5, 4)).toBe(5);
  });

  it('returns 7 for the string 7', () => {
    expect(normalizePathWidth('7', 4)).toBe(7);
  });

  it('rounds 4.4 down to 4', () => {
    expect(normalizePathWidth(4.4, 1)).toBe(4);
  });

  it('rounds 4.5 up to 5', () => {
    expect(normalizePathWidth(4.5, 1)).toBe(5);
  });

  it('clamps 0 up to 1', () => {
    expect(normalizePathWidth(0, 4)).toBe(1);
  });

  it('clamps -3 up to 1', () => {
    expect(normalizePathWidth(-3, 4)).toBe(1);
  });

  it('clamps 33 down to 32', () => {
    expect(normalizePathWidth(33, 4)).toBe(32);
  });

  it('clamps 1000 down to 32', () => {
    expect(normalizePathWidth(1000, 4)).toBe(32);
  });

  it('returns previous for an empty string', () => {
    expect(normalizePathWidth('', 9)).toBe(9);
  });

  it('returns previous for a blank string', () => {
    expect(normalizePathWidth('  ', 9)).toBe(9);
  });

  it('returns previous for a non-numeric string', () => {
    expect(normalizePathWidth('abc', 9)).toBe(9);
  });

  it('returns previous for NaN', () => {
    expect(normalizePathWidth(NaN, 9)).toBe(9);
  });

  it('returns previous for Infinity', () => {
    expect(normalizePathWidth(Infinity, 9)).toBe(9);
  });

  it('returns previous for null', () => {
    expect(normalizePathWidth(null, 9)).toBe(9);
  });

  it('returns previous for undefined', () => {
    expect(normalizePathWidth(undefined, 9)).toBe(9);
  });

  it('returns previous for negative Infinity', () => {
    expect(normalizePathWidth(-Infinity, 9)).toBe(9);
  });

  it('returns previous for the strings Infinity and NaN', () => {
    expect(normalizePathWidth('Infinity', 9)).toBe(9);
    expect(normalizePathWidth('NaN', 9)).toBe(9);
  });

  it('returns previous for a boolean, an object and an array', () => {
    expect(normalizePathWidth(true, 9)).toBe(9);
    expect(normalizePathWidth({}, 9)).toBe(9);
    expect(normalizePathWidth([5], 9)).toBe(9);
  });

  it('rounds and clamps a numeric string', () => {
    expect(normalizePathWidth('7.6', 4)).toBe(8);
    expect(normalizePathWidth('99', 4)).toBe(32);
    expect(normalizePathWidth('-2', 4)).toBe(1);
  });

  it('keeps the boundary widths 1 and 32', () => {
    expect(normalizePathWidth(1, 4)).toBe(1);
    expect(normalizePathWidth(32, 4)).toBe(32);
  });
});
