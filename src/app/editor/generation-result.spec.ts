import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE } from '../map/symbols';
import { checkGenerationResult } from './generation-result';

// 64 x 48 map units give a 16 x 12 cell grid (192 cells).
const project = createMapProject({ width: 64, height: 48 });
const CELLS = project.columns * project.rows;

type Loose = Record<string, unknown>;

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** A valid result: some Land with biomes, one Water cell and two symbols. Overrides replace members. */
function valid(overrides: Loose = {}): Loose {
  const terrain = new Uint8Array(CELLS);
  const biome = new Uint8Array(CELLS);
  for (let i = 10; i < 20; i++) {
    terrain[i] = TerrainCode.Land;
    biome[i] = BiomeCode.Forest;
  }
  terrain[30] = TerrainCode.Water;
  return {
    columns: project.columns,
    rows: project.rows,
    terrain,
    biome,
    symbols: [
      { kind: 'mountain', x: 12, y: 12, scale: 1 },
      { kind: 'conifer', x: 30, y: 20, scale: 0.5 },
    ],
    ...overrides,
  };
}

function symbolWith(partial: Loose): Loose {
  return { kind: 'mountain', x: 12, y: 12, scale: 1, ...partial };
}

function check(value: unknown): ReturnType<typeof checkGenerationResult> {
  return checkGenerationResult(value, project);
}

describe('checkGenerationResult acceptance', () => {
  it('accepts a valid result and returns equal rasters and symbols', () => {
    const input = valid();
    const checked = check(input);
    expect(checked).not.toBeNull();
    expect(bytesEqual(checked!.terrain, input['terrain'] as Uint8Array)).toBe(true);
    expect(bytesEqual(checked!.biome, input['biome'] as Uint8Array)).toBe(true);
    expect(checked!.symbols).toEqual(input['symbols']);
  });

  it('returns fresh symbol objects with only the members kind, x, y and scale', () => {
    const input = valid({ symbols: [symbolWith({ extra: 'dropped' })] });
    const checked = check(input);
    expect(checked).not.toBeNull();
    const original = (input['symbols'] as Loose[])[0];
    expect(checked!.symbols[0]).not.toBe(original);
    expect(checked!.symbols[0]).toEqual({ kind: 'mountain', x: 12, y: 12, scale: 1 });
    expect(Object.keys(checked!.symbols[0]).sort()).toEqual(['kind', 'scale', 'x', 'y']);
    original['x'] = -99;
    expect(checked!.symbols[0].x).toBe(12);
  });

  it('accepts an empty symbol list', () => {
    const checked = check(valid({ symbols: [] }));
    expect(checked).not.toBeNull();
    expect(checked!.symbols).toEqual([]);
  });

  it('retains a valid horizontal mirror flag on generated symbols', () => {
    expect(check(valid({ symbols: [symbolWith({ mirror: true })] }))?.symbols[0].mirror).toBe(true);
    expect(check(valid({ symbols: [symbolWith({ mirror: 'true' })] }))).toBeNull();
  });

  it('accepts symbols on the map edges at the smallest and largest scale', () => {
    const symbols = [
      symbolWith({ x: 0, y: 0, scale: MIN_SYMBOL_SCALE }),
      symbolWith({ x: project.width, y: project.height, scale: MAX_SYMBOL_SCALE }),
    ];
    expect(check(valid({ symbols }))).not.toBeNull();
  });

  it('accepts an all Sea result with no biome', () => {
    const result = valid({ terrain: new Uint8Array(CELLS), biome: new Uint8Array(CELLS), symbols: [] });
    expect(check(result)).not.toBeNull();
  });

  it('accepts the highest biome code on a Land cell', () => {
    const terrain = new Uint8Array(CELLS);
    const biome = new Uint8Array(CELLS);
    terrain[0] = TerrainCode.Land;
    biome[0] = BiomeCode.Hills;
    expect(check(valid({ terrain, biome, symbols: [] }))).not.toBeNull();
  });
});

describe('checkGenerationResult rejects a bad shape', () => {
  it('rejects undefined', () => {
    expect(check(undefined)).toBeNull();
  });

  it('rejects null', () => {
    expect(check(null)).toBeNull();
  });

  it('rejects a number', () => {
    expect(check(42)).toBeNull();
  });

  it('rejects a string', () => {
    expect(check('result')).toBeNull();
  });

  it('rejects an array', () => {
    expect(check([])).toBeNull();
  });

  it('rejects columns that differ from the project', () => {
    expect(check(valid({ columns: project.columns + 1 }))).toBeNull();
  });

  it('rejects rows that differ from the project', () => {
    expect(check(valid({ rows: project.rows - 1 }))).toBeNull();
  });

  it('rejects missing columns', () => {
    const input = valid();
    delete input['columns'];
    expect(check(input)).toBeNull();
  });

  it('rejects a terrain that is a plain array', () => {
    expect(check(valid({ terrain: Array.from(new Uint8Array(CELLS)) }))).toBeNull();
  });

  it('rejects a terrain that is a Uint8ClampedArray', () => {
    expect(check(valid({ terrain: new Uint8ClampedArray(CELLS) }))).toBeNull();
  });

  it('rejects a biome that is an Int8Array', () => {
    expect(check(valid({ biome: new Int8Array(CELLS) }))).toBeNull();
  });

  it('rejects a missing terrain', () => {
    const input = valid();
    delete input['terrain'];
    expect(check(input)).toBeNull();
  });

  it('rejects a terrain that is too short', () => {
    expect(check(valid({ terrain: new Uint8Array(CELLS - 1) }))).toBeNull();
  });

  it('rejects a terrain that is too long', () => {
    expect(check(valid({ terrain: new Uint8Array(CELLS + 1) }))).toBeNull();
  });

  it('rejects a biome that is too short', () => {
    expect(check(valid({ biome: new Uint8Array(CELLS - 1) }))).toBeNull();
  });

  it('rejects a biome that is too long', () => {
    expect(check(valid({ biome: new Uint8Array(CELLS + 1) }))).toBeNull();
  });
});

describe('checkGenerationResult rejects bad raster codes', () => {
  it('rejects a terrain code above 2', () => {
    const terrain = new Uint8Array(CELLS);
    terrain[5] = 3;
    expect(check(valid({ terrain, biome: new Uint8Array(CELLS) }))).toBeNull();
  });

  it('rejects a biome code above 7', () => {
    const terrain = new Uint8Array(CELLS).fill(TerrainCode.Land);
    const biome = new Uint8Array(CELLS);
    biome[5] = 8;
    expect(check(valid({ terrain, biome }))).toBeNull();
  });

  it('rejects a biome other than None on a Sea cell', () => {
    const biome = new Uint8Array(CELLS);
    biome[0] = BiomeCode.Grass;
    expect(check(valid({ terrain: new Uint8Array(CELLS), biome }))).toBeNull();
  });

  it('rejects a biome other than None on a Water cell', () => {
    const terrain = new Uint8Array(CELLS);
    terrain[7] = TerrainCode.Water;
    const biome = new Uint8Array(CELLS);
    biome[7] = BiomeCode.Swamp;
    expect(check(valid({ terrain, biome }))).toBeNull();
  });
});

describe('checkGenerationResult rejects bad symbols', () => {
  it('rejects symbols that are not an array', () => {
    expect(check(valid({ symbols: { length: 0 } }))).toBeNull();
  });

  it('rejects missing symbols', () => {
    const input = valid();
    delete input['symbols'];
    expect(check(input)).toBeNull();
  });

  it('rejects a symbol entry that is null', () => {
    expect(check(valid({ symbols: [null] }))).toBeNull();
  });

  it('rejects a symbol entry that is a number', () => {
    expect(check(valid({ symbols: [3] }))).toBeNull();
  });

  it('rejects an unknown symbol kind', () => {
    expect(check(valid({ symbols: [symbolWith({ kind: 'dragon' })] }))).toBeNull();
  });

  it('rejects a symbol kind that names an Object prototype member', () => {
    expect(check(valid({ symbols: [symbolWith({ kind: 'toString' })] }))).toBeNull();
  });

  it('rejects a symbol kind that is not a string', () => {
    expect(check(valid({ symbols: [symbolWith({ kind: 5 })] }))).toBeNull();
  });

  it('rejects a symbol x that is NaN', () => {
    expect(check(valid({ symbols: [symbolWith({ x: NaN })] }))).toBeNull();
  });

  it('rejects a symbol y that is Infinity', () => {
    expect(check(valid({ symbols: [symbolWith({ y: Infinity })] }))).toBeNull();
  });

  it('rejects a symbol x that is a string', () => {
    expect(check(valid({ symbols: [symbolWith({ x: '12' })] }))).toBeNull();
  });

  it('rejects a symbol x below 0', () => {
    expect(check(valid({ symbols: [symbolWith({ x: -1 })] }))).toBeNull();
  });

  it('rejects a symbol x above the map width', () => {
    expect(check(valid({ symbols: [symbolWith({ x: project.width + 1 })] }))).toBeNull();
  });

  it('rejects a symbol y below 0', () => {
    expect(check(valid({ symbols: [symbolWith({ y: -0.5 })] }))).toBeNull();
  });

  it('rejects a symbol y above the map height', () => {
    expect(check(valid({ symbols: [symbolWith({ y: project.height + 1 })] }))).toBeNull();
  });

  it('rejects a symbol scale below the minimum', () => {
    expect(check(valid({ symbols: [symbolWith({ scale: MIN_SYMBOL_SCALE / 2 })] }))).toBeNull();
  });

  it('rejects a symbol scale above the maximum', () => {
    expect(check(valid({ symbols: [symbolWith({ scale: MAX_SYMBOL_SCALE + 1 })] }))).toBeNull();
  });

  it('rejects a symbol scale that is NaN', () => {
    expect(check(valid({ symbols: [symbolWith({ scale: NaN })] }))).toBeNull();
  });

  it('rejects a symbol without a scale', () => {
    const symbol = symbolWith({});
    delete symbol['scale'];
    expect(check(valid({ symbols: [symbol] }))).toBeNull();
  });

  it('rejects the whole result when only the last of several symbols is bad', () => {
    const symbols = [symbolWith({}), symbolWith({ x: 20 }), symbolWith({ kind: 'dragon' })];
    expect(check(valid({ symbols }))).toBeNull();
  });
});

describe('checkGenerationResult never throws', () => {
  it('returns null for an object whose getters throw', () => {
    const hostile = {
      get columns(): number {
        throw new Error('hostile columns');
      },
    };
    expect(() => check(hostile)).not.toThrow();
    expect(check(hostile)).toBeNull();
  });

  it('returns null for a result whose symbols entry has a throwing getter', () => {
    const symbol = {
      kind: 'mountain',
      get x(): number {
        throw new Error('hostile x');
      },
      y: 5,
      scale: 1,
    };
    expect(() => check(valid({ symbols: [symbol] }))).not.toThrow();
    expect(check(valid({ symbols: [symbol] }))).toBeNull();
  });

  it('returns null for a proxy whose every trap throws', () => {
    const trap = (): never => {
      throw new Error('hostile proxy');
    };
    const proxy = new Proxy({}, { get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap });
    expect(check(proxy)).toBeNull();
  });
});
