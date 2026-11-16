import { BiomeCode, TerrainCode } from './catalog';
import type { LandmassStyle } from './generation-options';
import {
  DECORATION_MIN_SPACING,
  MAX_DECORATIONS,
  generateLandmass,
  type GeneratedLandmass,
} from './landmass';
import { CELL_SIZE } from './map-project';
import {
  MAX_SYMBOLS,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  isInsideMap,
  normalizeSymbolScale,
  type PlacedSymbol,
} from './symbols';

/** Generating full maps is slow on a loaded machine, so every generating spec gets a long timeout. */
const SLOW = 120000;

const SEEDS: readonly number[] = [1, 42, 20261116];
const MOUNTAIN_BIOMES: readonly number[] = [BiomeCode.Rocks, BiomeCode.Snow, BiomeCode.Hills];

const cache = new Map<string, GeneratedLandmass>();

/** Memoized generation with decorations on. Never write to the result. */
function generate(seed: number, style: LandmassStyle, width: number, height: number): GeneratedLandmass {
  const key = `${seed}|${style}|${width}x${height}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = generateLandmass({ seed, style, landAmount: 0.4, decorate: true }, { width, height });
    cache.set(key, hit);
  }
  return hit;
}

function isTree(s: PlacedSymbol): boolean {
  return s.kind === 'conifer' || s.kind === 'deciduous';
}

function cellIndexOf(g: GeneratedLandmass, s: PlacedSymbol): number {
  const col = Math.floor(s.x / CELL_SIZE);
  const row = Math.floor(s.y / CELL_SIZE);
  if (col < 0 || row < 0 || col >= g.columns || row >= g.rows) return -1;
  return row * g.columns + col;
}

function checkBiomeVariety(style: LandmassStyle): void {
  for (const seed of SEEDS) {
    const g = generate(seed, style, 2048, 2048);
    const seen = new Set<number>();
    for (let i = 0; i < g.terrain.length; i++) {
      if (g.terrain[i] === TerrainCode.Land) seen.add(g.biome[i]);
    }
    expect(seen.has(BiomeCode.Forest)).toBe(true);
    expect(seen.size).toBeGreaterThanOrEqual(3);
  }
}

function checkKindsAndRange(style: LandmassStyle, width: number, height: number): void {
  for (const seed of SEEDS) {
    const g = generate(seed, style, width, height);
    let badKind = 0;
    let outside = 0;
    let badScale = 0;
    for (const s of g.symbols) {
      if (s.kind !== 'mountain' && s.kind !== 'conifer' && s.kind !== 'deciduous') badKind++;
      if (!isInsideMap({ width, height }, s)) outside++;
      if (
        !Number.isFinite(s.scale) ||
        s.scale < MIN_SYMBOL_SCALE ||
        s.scale > MAX_SYMBOL_SCALE ||
        normalizeSymbolScale(s.scale, 1) !== s.scale
      ) {
        badScale++;
      }
    }
    expect(badKind).toBe(0);
    expect(outside).toBe(0);
    expect(badScale).toBe(0);
  }
}

function checkOnMatchingLand(style: LandmassStyle, width: number, height: number): void {
  for (const seed of SEEDS) {
    const g = generate(seed, style, width, height);
    let notOnLand = 0;
    let mountainOffBiome = 0;
    let treeOffForest = 0;
    for (const s of g.symbols) {
      const index = cellIndexOf(g, s);
      if (index < 0 || g.terrain[index] !== TerrainCode.Land) {
        notOnLand++;
        continue;
      }
      const biome = g.biome[index];
      if (s.kind === 'mountain' && !MOUNTAIN_BIOMES.includes(biome)) mountainOffBiome++;
      if (isTree(s) && biome !== BiomeCode.Forest) treeOffForest++;
    }
    expect(notOnLand).toBe(0);
    expect(mountainOffBiome).toBe(0);
    expect(treeOffForest).toBe(0);
  }
}

/** Counts pairs closer than DECORATION_MIN_SPACING, using 24-unit buckets and the 3 x 3 neighbourhood. */
function countCrowdedPairs(symbols: readonly PlacedSymbol[]): number {
  const bucket = 24;
  const minSquared = 24 * 24 - 1e-9;
  const buckets = new Map<number, number[]>();
  const keyOf = (bx: number, by: number): number => bx * 4096 + by;
  let crowded = 0;
  symbols.forEach((s, index) => {
    const bx = Math.floor(s.x / bucket);
    const by = Math.floor(s.y / bucket);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const others = buckets.get(keyOf(bx + dx, by + dy));
        if (!others) continue;
        for (const j of others) {
          const o = symbols[j];
          const ddx = o.x - s.x;
          const ddy = o.y - s.y;
          if (ddx * ddx + ddy * ddy < minSquared) crowded++;
        }
      }
    }
    const own = buckets.get(keyOf(bx, by));
    if (own) own.push(index);
    else buckets.set(keyOf(bx, by), [index]);
  });
  return crowded;
}

function checkSpacingAndCount(style: LandmassStyle): void {
  for (const seed of SEEDS) {
    const g = generate(seed, style, 2048, 2048);
    expect(g.symbols.length).toBeLessThanOrEqual(MAX_DECORATIONS);
    expect(countCrowdedPairs(g.symbols)).toBe(0);
  }
}

function checkHasMountainAndTree(style: LandmassStyle): void {
  for (const seed of SEEDS) {
    const g = generate(seed, style, 2048, 2048);
    expect(g.symbols.some((s) => s.kind === 'mountain')).toBe(true);
    expect(g.symbols.some(isTree)).toBe(true);
  }
}

describe('landmass decoration constants', () => {
  it('exports DECORATION_MIN_SPACING 24 and MAX_DECORATIONS 3000', () => {
    expect(DECORATION_MIN_SPACING).toBe(24);
    expect(MAX_DECORATIONS).toBe(3000);
  });

  it('keeps MAX_DECORATIONS within the MAX_SYMBOLS limit', () => {
    expect(MAX_DECORATIONS).toBeLessThanOrEqual(MAX_SYMBOLS);
  });
});

describe('landmass biome variety', () => {
  it('gives continents Land with Forest and at least three land biomes', () => {
    checkBiomeVariety('continents');
  }, SLOW);

  it('gives islands Land with Forest and at least three land biomes', () => {
    checkBiomeVariety('islands');
  }, SLOW);

  it('gives archipelago Land with Forest and at least three land biomes', () => {
    checkBiomeVariety('archipelago');
  }, SLOW);

  it('gives pangaea Land with Forest and at least three land biomes', () => {
    checkBiomeVariety('pangaea');
  }, SLOW);
});

describe('landmass decoration kinds, range and scale', () => {
  it('uses only mountain, conifer and deciduous inside the map with valid scales for continents', () => {
    checkKindsAndRange('continents', 2048, 2048);
  }, SLOW);

  it('uses only mountain, conifer and deciduous inside the map with valid scales for islands', () => {
    checkKindsAndRange('islands', 2048, 2048);
  }, SLOW);

  it('uses only mountain, conifer and deciduous inside the map with valid scales for archipelago', () => {
    checkKindsAndRange('archipelago', 2048, 2048);
  }, SLOW);

  it('uses only mountain, conifer and deciduous inside the map with valid scales for pangaea', () => {
    checkKindsAndRange('pangaea', 2048, 2048);
  }, SLOW);
});

describe('landmass decoration placement', () => {
  it('puts continents mountains on Rocks, Snow or Hills Land and trees on Forest Land', () => {
    checkOnMatchingLand('continents', 2048, 2048);
  }, SLOW);

  it('puts islands mountains on Rocks, Snow or Hills Land and trees on Forest Land', () => {
    checkOnMatchingLand('islands', 2048, 2048);
  }, SLOW);

  it('puts archipelago mountains on Rocks, Snow or Hills Land and trees on Forest Land', () => {
    checkOnMatchingLand('archipelago', 2048, 2048);
  }, SLOW);

  it('puts pangaea mountains on Rocks, Snow or Hills Land and trees on Forest Land', () => {
    checkOnMatchingLand('pangaea', 2048, 2048);
  }, SLOW);
});

describe('landmass decoration spacing and count', () => {
  it('keeps continents decorations 24 units apart and at most 3000', () => {
    checkSpacingAndCount('continents');
  }, SLOW);

  it('keeps islands decorations 24 units apart and at most 3000', () => {
    checkSpacingAndCount('islands');
  }, SLOW);

  it('keeps archipelago decorations 24 units apart and at most 3000', () => {
    checkSpacingAndCount('archipelago');
  }, SLOW);

  it('keeps pangaea decorations 24 units apart and at most 3000', () => {
    checkSpacingAndCount('pangaea');
  }, SLOW);
});

describe('landmass decoration coverage', () => {
  it('places at least one mountain and one tree for every sample seed with continents', () => {
    checkHasMountainAndTree('continents');
  }, SLOW);

  it('places at least one mountain and one tree for every sample seed with islands', () => {
    checkHasMountainAndTree('islands');
  }, SLOW);

  it('places at least one mountain and one tree for every sample seed with archipelago', () => {
    checkHasMountainAndTree('archipelago');
  }, SLOW);

  it('places at least one mountain and one tree for every sample seed with pangaea', () => {
    checkHasMountainAndTree('pangaea');
  }, SLOW);
});

describe('landmass decorations on a map whose size is not a multiple of 4', () => {
  it('keeps continents decorations inside a 1025 x 769 map, on matching Land', () => {
    checkKindsAndRange('continents', 1025, 769);
    checkOnMatchingLand('continents', 1025, 769);
  }, SLOW);

  it('keeps islands decorations inside a 1025 x 769 map, on matching Land', () => {
    checkKindsAndRange('islands', 1025, 769);
    checkOnMatchingLand('islands', 1025, 769);
  }, SLOW);

  it('keeps archipelago decorations inside a 1025 x 769 map, on matching Land', () => {
    checkKindsAndRange('archipelago', 1025, 769);
    checkOnMatchingLand('archipelago', 1025, 769);
  }, SLOW);

  it('keeps pangaea decorations inside a 1025 x 769 map, on matching Land', () => {
    checkKindsAndRange('pangaea', 1025, 769);
    checkOnMatchingLand('pangaea', 1025, 769);
  }, SLOW);
});
