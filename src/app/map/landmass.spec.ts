import { BiomeCode, TerrainCode } from './catalog';
import type { GenerationOptions, LandmassStyle } from './generation-options';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import type { PlacedSymbol } from './symbols';

/** Generating full maps is slow on a loaded machine, so every generating spec gets a long timeout. */
const SLOW = 120000;

const STYLES: readonly LandmassStyle[] = ['continents', 'islands', 'archipelago', 'pangaea'];
const SEEDS: readonly number[] = [1, 42, 20261116];
const SIZES: readonly { width: number; height: number }[] = [
  { width: 2048, height: 2048 },
  { width: 1024, height: 768 },
];

type Size = { width: number; height: number };

/** Builds options through an unknown cast, so specs can also pass invalid values. */
function opts(partial: object): GenerationOptions {
  return { seed: 1, style: 'continents', landAmount: 0.4, decorate: true, ...partial } as unknown as GenerationOptions;
}

function size(width: unknown, height: unknown): Size {
  return { width, height } as unknown as Size;
}

const cache = new Map<string, GeneratedLandmass>();

/** Memoized generation. The returned buffers are shared inside this file, so never write to them. */
function generate(
  seed: number,
  style: LandmassStyle,
  landAmount: number,
  decorate: boolean,
  width: number,
  height: number,
): GeneratedLandmass {
  const key = `${seed}|${style}|${landAmount}|${decorate}|${width}x${height}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = generateLandmass({ seed, style, landAmount, decorate }, { width, height });
    cache.set(key, hit);
  }
  return hit;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function thrownError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

function expectRangeOrTypeError(fn: () => unknown): void {
  const error = thrownError(fn);
  expect(error instanceof RangeError || error instanceof TypeError).toBe(true);
}

function countLand(g: GeneratedLandmass): number {
  let n = 0;
  for (let i = 0; i < g.terrain.length; i++) {
    if (g.terrain[i] === TerrainCode.Land) n++;
  }
  return n;
}

function checkRasterCodes(style: LandmassStyle): void {
  const g = generate(42, style, 0.4, true, 1024, 768);
  expect(countLand(g)).toBeGreaterThan(0);
  let badTerrain = 0;
  let badLandBiome = 0;
  let badOtherBiome = 0;
  for (let i = 0; i < g.terrain.length; i++) {
    const t = g.terrain[i];
    const b = g.biome[i];
    if (t !== TerrainCode.Sea && t !== TerrainCode.Water && t !== TerrainCode.Land) badTerrain++;
    if (t === TerrainCode.Land) {
      if (b < BiomeCode.Grass || b > BiomeCode.Hills) badLandBiome++;
    } else if (b !== BiomeCode.None) {
      badOtherBiome++;
    }
  }
  expect(badTerrain).toBe(0);
  expect(badLandBiome).toBe(0);
  expect(badOtherBiome).toBe(0);
}

function checkRoundTrip(style: LandmassStyle, width: number, height: number): void {
  const g = generate(42, style, 0.4, true, width, height);
  const project = createMapProject({ width, height });
  project.terrain.set(g.terrain);
  project.biome.set(g.biome);
  project.symbols = g.symbols.map((s: PlacedSymbol) => ({ ...s }));
  const parsed = parseProjectFile(serializeProject(project));
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(bytesEqual(parsed.project.terrain, g.terrain)).toBe(true);
  expect(bytesEqual(parsed.project.biome, g.biome)).toBe(true);
  expect(parsed.project.symbols).toEqual(g.symbols);
}

function checkSmallMapIsSea(width: number, height: number): void {
  for (const style of STYLES) {
    const g = generateLandmass({ seed: 7, style, landAmount: 0.7, decorate: true }, { width, height });
    expect(g.columns).toBe(Math.ceil(width / 4));
    expect(g.rows).toBe(Math.ceil(height / 4));
    expect(g.terrain.length).toBe(g.columns * g.rows);
    expect(g.biome.length).toBe(g.columns * g.rows);
    for (let i = 0; i < g.terrain.length; i++) {
      expect(g.terrain[i]).toBe(TerrainCode.Sea);
      expect(g.biome[i]).toBe(BiomeCode.None);
    }
    expect(g.symbols).toEqual([]);
  }
}

describe('generateLandmass size and rasters', () => {
  it('returns 512 x 512 cells for a 2048 x 2048 map', () => {
    const g = generate(1, 'continents', 0.4, true, 2048, 2048);
    expect(g.columns).toBe(512);
    expect(g.rows).toBe(512);
    expect(g.terrain.length).toBe(512 * 512);
    expect(g.biome.length).toBe(512 * 512);
  }, SLOW);

  it('returns 256 x 192 cells for a 1024 x 768 map', () => {
    const g = generate(1, 'continents', 0.4, true, 1024, 768);
    expect(g.columns).toBe(256);
    expect(g.rows).toBe(192);
    expect(g.terrain.length).toBe(256 * 192);
    expect(g.biome.length).toBe(256 * 192);
  }, SLOW);

  it('rounds the cell counts up to 257 x 193 for a 1025 x 769 map', () => {
    const g = generate(1, 'continents', 0.4, true, 1025, 769);
    expect(g.columns).toBe(257);
    expect(g.rows).toBe(193);
    expect(g.terrain.length).toBe(257 * 193);
    expect(g.biome.length).toBe(257 * 193);
  }, SLOW);

  it('accepts the largest dimension 8192 on a one-row map', () => {
    const g = generateLandmass(opts({}), { width: 8192, height: 4 });
    expect(g.columns).toBe(2048);
    expect(g.rows).toBe(1);
    expect(g.terrain.length).toBe(2048);
  }, SLOW);

  it('accepts a 1 x 1 map and returns one Sea cell', () => {
    const g = generateLandmass(opts({}), { width: 1, height: 1 });
    expect(g.columns).toBe(1);
    expect(g.rows).toBe(1);
    expect(g.terrain[0]).toBe(TerrainCode.Sea);
    expect(g.biome[0]).toBe(BiomeCode.None);
    expect(g.symbols).toEqual([]);
  }, SLOW);
});

describe('generateLandmass input checks', () => {
  it('throws a RangeError or TypeError for a seed below 0', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({ seed: -1 }), { width: 64, height: 64 }));
  }, SLOW);

  it('throws a RangeError or TypeError for a seed above 4294967295', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({ seed: 4294967296 }), { width: 64, height: 64 }));
  }, SLOW);

  it('throws a RangeError or TypeError for an unknown style', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({ style: 'volcano' }), { width: 64, height: 64 }));
  }, SLOW);

  it('throws a RangeError or TypeError for a land amount outside 0.1 to 0.7', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({ landAmount: 0.05 }), { width: 64, height: 64 }));
    expectRangeOrTypeError(() => generateLandmass(opts({ landAmount: 0.8 }), { width: 64, height: 64 }));
  }, SLOW);

  it('throws a RangeError or TypeError for a decorate value that is not a boolean', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({ decorate: 'yes' }), { width: 64, height: 64 }));
  }, SLOW);

  it('throws a RangeError or TypeError for an unknown option key', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({ extra: 1 }), { width: 64, height: 64 }));
  }, SLOW);

  it('throws a RangeError or TypeError when the options are null', () => {
    expectRangeOrTypeError(() =>
      generateLandmass(null as unknown as GenerationOptions, { width: 64, height: 64 }),
    );
  }, SLOW);

  it('throws a RangeError or TypeError for a width or height of 0', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(0, 64)));
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(64, 0)));
  }, SLOW);

  it('throws a RangeError or TypeError for a negative width or height', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(-4, 64)));
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(64, -4)));
  }, SLOW);

  it('throws a RangeError or TypeError for a width or height of 1.5', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(1.5, 64)));
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(64, 1.5)));
  }, SLOW);

  it('throws a RangeError or TypeError for a width or height of 8193', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(8193, 64)));
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(64, 8193)));
  }, SLOW);

  it('throws a RangeError or TypeError for a NaN width or height', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(Number.NaN, 64)));
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(64, Number.NaN)));
  }, SLOW);

  it('throws a RangeError or TypeError for a width or height given as the string 512', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), size('512', 64)));
    expectRangeOrTypeError(() => generateLandmass(opts({}), size(64, '512')));
  }, SLOW);

  it('throws a RangeError or TypeError when the size is null', () => {
    expectRangeOrTypeError(() => generateLandmass(opts({}), null as unknown as Size));
  }, SLOW);
});

describe('generateLandmass fresh output', () => {
  it('returns distinct rasters, buffers and symbols arrays for two calls', () => {
    const a = generateLandmass(opts({ seed: 42 }), { width: 1024, height: 768 });
    const b = generateLandmass(opts({ seed: 42 }), { width: 1024, height: 768 });
    expect(a).not.toBe(b);
    expect(a.terrain).not.toBe(b.terrain);
    expect(a.biome).not.toBe(b.biome);
    expect(a.terrain.buffer).not.toBe(b.terrain.buffer);
    expect(a.biome.buffer).not.toBe(b.biome.buffer);
    expect(a.terrain.buffer).not.toBe(a.biome.buffer);
    expect(a.symbols).not.toBe(b.symbols);
  }, SLOW);

  it('gives each raster its own buffer of exactly the raster length, so it can be transferred', () => {
    const g = generateLandmass(opts({ seed: 42 }), { width: 1024, height: 768 });
    expect(g.terrain.byteOffset).toBe(0);
    expect(g.biome.byteOffset).toBe(0);
    expect(g.terrain.buffer.byteLength).toBe(g.columns * g.rows);
    expect(g.biome.buffer.byteLength).toBe(g.columns * g.rows);
  }, SLOW);

  it('does not let writes to one call output change another call output', () => {
    const a = generateLandmass(opts({ seed: 42 }), { width: 1024, height: 768 });
    const b = generateLandmass(opts({ seed: 42 }), { width: 1024, height: 768 });
    const reference = generateLandmass(opts({ seed: 42 }), { width: 1024, height: 768 });
    a.terrain.fill(TerrainCode.Land);
    a.biome.fill(BiomeCode.Hills);
    a.symbols.push({ kind: 'castle', x: 1, y: 1, scale: 1 });
    expect(bytesEqual(b.terrain, reference.terrain)).toBe(true);
    expect(bytesEqual(b.biome, reference.biome)).toBe(true);
    expect(b.symbols).toEqual(reference.symbols);
  }, SLOW);

  it('accepts frozen options and a frozen size and leaves them unchanged', () => {
    const options = Object.freeze({ seed: 42, style: 'islands', landAmount: 0.4, decorate: true });
    const mapSize = Object.freeze({ width: 1024, height: 768 });
    const g = generateLandmass(options as unknown as GenerationOptions, mapSize);
    expect(g.columns).toBe(256);
    expect(options).toEqual({ seed: 42, style: 'islands', landAmount: 0.4, decorate: true });
    expect(mapSize).toEqual({ width: 1024, height: 768 });
  }, SLOW);
});

describe('generateLandmass determinism', () => {
  it('gives byte-identical rasters and equal symbols for seed 1, continents, 1024 x 768', () => {
    const a = generateLandmass(opts({ seed: 1, style: 'continents' }), { width: 1024, height: 768 });
    const b = generateLandmass(opts({ seed: 1, style: 'continents' }), { width: 1024, height: 768 });
    expect(bytesEqual(a.terrain, b.terrain)).toBe(true);
    expect(bytesEqual(a.biome, b.biome)).toBe(true);
    expect(a.symbols).toEqual(b.symbols);
  }, SLOW);

  it('gives byte-identical rasters and equal symbols for seed 42, archipelago, 1024 x 768', () => {
    const a = generateLandmass(opts({ seed: 42, style: 'archipelago' }), { width: 1024, height: 768 });
    const b = generateLandmass(opts({ seed: 42, style: 'archipelago' }), { width: 1024, height: 768 });
    expect(bytesEqual(a.terrain, b.terrain)).toBe(true);
    expect(bytesEqual(a.biome, b.biome)).toBe(true);
    expect(a.symbols).toEqual(b.symbols);
  }, SLOW);

  it('gives byte-identical rasters and equal symbols for seed 20261116, pangaea, 1024 x 768', () => {
    const a = generateLandmass(opts({ seed: 20261116, style: 'pangaea' }), { width: 1024, height: 768 });
    const b = generateLandmass(opts({ seed: 20261116, style: 'pangaea' }), { width: 1024, height: 768 });
    expect(bytesEqual(a.terrain, b.terrain)).toBe(true);
    expect(bytesEqual(a.biome, b.biome)).toBe(true);
    expect(a.symbols).toEqual(b.symbols);
  }, SLOW);

  it('gives byte-identical rasters and equal symbols for seed 42, islands, 2048 x 2048', () => {
    const a = generateLandmass(opts({ seed: 42, style: 'islands' }), { width: 2048, height: 2048 });
    const b = generateLandmass(opts({ seed: 42, style: 'islands' }), { width: 2048, height: 2048 });
    expect(bytesEqual(a.terrain, b.terrain)).toBe(true);
    expect(bytesEqual(a.biome, b.biome)).toBe(true);
    expect(a.symbols).toEqual(b.symbols);
  }, SLOW);

  it('changes terrain when only the seed changes, on the 2048 x 2048 sample', () => {
    for (const seed of SEEDS) {
      const a = generate(seed, 'continents', 0.4, false, 2048, 2048);
      const b = generate(seed + 1, 'continents', 0.4, false, 2048, 2048);
      expect(bytesEqual(a.terrain, b.terrain)).toBe(false);
    }
  }, SLOW);

  it('changes terrain when only the seed changes, on the 1024 x 768 sample', () => {
    for (const seed of SEEDS) {
      const a = generate(seed, 'continents', 0.4, false, 1024, 768);
      const b = generate(seed + 1, 'continents', 0.4, false, 1024, 768);
      expect(bytesEqual(a.terrain, b.terrain)).toBe(false);
    }
  }, SLOW);

  it('changes terrain when only the style changes, on the 2048 x 2048 sample', () => {
    for (const seed of SEEDS) {
      for (let i = 0; i < STYLES.length; i++) {
        for (let j = i + 1; j < STYLES.length; j++) {
          const a = generate(seed, STYLES[i], 0.4, false, 2048, 2048);
          const b = generate(seed, STYLES[j], 0.4, false, 2048, 2048);
          expect(bytesEqual(a.terrain, b.terrain)).toBe(false);
        }
      }
    }
  }, SLOW);

  it('changes terrain when only the style changes, on the 1024 x 768 sample', () => {
    for (const seed of SEEDS) {
      for (let i = 0; i < STYLES.length; i++) {
        for (let j = i + 1; j < STYLES.length; j++) {
          const a = generate(seed, STYLES[i], 0.4, false, 1024, 768);
          const b = generate(seed, STYLES[j], 0.4, false, 1024, 768);
          expect(bytesEqual(a.terrain, b.terrain)).toBe(false);
        }
      }
    }
  }, SLOW);

  it('changes terrain when only the land amount changes, on the 2048 x 2048 sample', () => {
    for (const seed of SEEDS) {
      const low = generate(seed, 'islands', 0.1, false, 2048, 2048);
      const mid = generate(seed, 'islands', 0.4, false, 2048, 2048);
      const high = generate(seed, 'islands', 0.7, false, 2048, 2048);
      expect(bytesEqual(low.terrain, mid.terrain)).toBe(false);
      expect(bytesEqual(mid.terrain, high.terrain)).toBe(false);
      expect(bytesEqual(low.terrain, high.terrain)).toBe(false);
    }
  }, SLOW);

  it('changes terrain when only the land amount changes, on the 1024 x 768 sample', () => {
    for (const seed of SEEDS) {
      const low = generate(seed, 'islands', 0.1, false, 1024, 768);
      const mid = generate(seed, 'islands', 0.4, false, 1024, 768);
      const high = generate(seed, 'islands', 0.7, false, 1024, 768);
      expect(bytesEqual(low.terrain, mid.terrain)).toBe(false);
      expect(bytesEqual(mid.terrain, high.terrain)).toBe(false);
      expect(bytesEqual(low.terrain, high.terrain)).toBe(false);
    }
  }, SLOW);

  it('keeps terrain and biome byte-identical when decorate is false and returns no symbols, at 1024 x 768', () => {
    for (const style of STYLES) {
      const on = generate(42, style, 0.4, true, 1024, 768);
      const off = generate(42, style, 0.4, false, 1024, 768);
      expect(bytesEqual(on.terrain, off.terrain)).toBe(true);
      expect(bytesEqual(on.biome, off.biome)).toBe(true);
      expect(off.symbols).toEqual([]);
    }
  }, SLOW);

  it('keeps terrain and biome byte-identical when decorate is false and returns no symbols, at 2048 x 2048', () => {
    for (const style of STYLES) {
      const on = generate(1, style, 0.4, true, 2048, 2048);
      const off = generate(1, style, 0.4, false, 2048, 2048);
      expect(bytesEqual(on.terrain, off.terrain)).toBe(true);
      expect(bytesEqual(on.biome, off.biome)).toBe(true);
      expect(off.symbols).toEqual([]);
    }
  }, SLOW);
});

describe('generateLandmass raster codes', () => {
  it('uses only valid codes for continents, with None on Sea and Water and a land biome on Land', () => {
    checkRasterCodes('continents');
  }, SLOW);

  it('uses only valid codes for islands, with None on Sea and Water and a land biome on Land', () => {
    checkRasterCodes('islands');
  }, SLOW);

  it('uses only valid codes for archipelago, with None on Sea and Water and a land biome on Land', () => {
    checkRasterCodes('archipelago');
  }, SLOW);

  it('uses only valid codes for pangaea, with None on Sea and Water and a land biome on Land', () => {
    checkRasterCodes('pangaea');
  }, SLOW);
});

describe('generateLandmass project file round trip', () => {
  it('survives serializeProject and parseProjectFile for islands at 1024 x 768', () => {
    checkRoundTrip('islands', 1024, 768);
  }, SLOW);

  it('survives serializeProject and parseProjectFile for pangaea at 1024 x 768', () => {
    checkRoundTrip('pangaea', 1024, 768);
  }, SLOW);

  it('survives serializeProject and parseProjectFile for archipelago at 1025 x 769', () => {
    checkRoundTrip('archipelago', 1025, 769);
  }, SLOW);

  it('survives serializeProject and parseProjectFile for continents at 2048 x 2048', () => {
    checkRoundTrip('continents', 2048, 2048);
  }, SLOW);
});

describe('generateLandmass small maps', () => {
  it('returns all Sea, no biome and no symbols for an 8 x 8 map in every style', () => {
    checkSmallMapIsSea(8, 8);
  }, SLOW);

  it('returns all Sea, no biome and no symbols for a 4 x 400 map in every style', () => {
    checkSmallMapIsSea(4, 400);
  }, SLOW);

  it('returns all Sea, no biome and no symbols for a 400 x 4 map in every style', () => {
    checkSmallMapIsSea(400, 4);
  }, SLOW);

  it('keeps the whole outer ring Sea on a 12 x 12 map in every style', () => {
    for (const style of STYLES) {
      const g = generateLandmass({ seed: 3, style, landAmount: 0.7, decorate: true }, { width: 12, height: 12 });
      expect(g.columns).toBe(3);
      expect(g.rows).toBe(3);
      for (let i = 0; i < 9; i++) {
        if (i !== 4) expect(g.terrain[i]).toBe(TerrainCode.Sea);
      }
    }
  }, SLOW);
});
