import { BiomeCode, TerrainCode } from './catalog';
import type { PlacedLabel } from './labels';
import { hasPaintedTerrain, hasPlacedItems } from './map-content';
import { createMapProject } from './map-project';
import type { PlacedPath } from './paths';
import type { PlacedSymbol } from './symbols';

/** S5d: hasPlacedItems(project) is true exactly when a symbol, a path or a label exists. */

const SYMBOL: PlacedSymbol = { kind: 'castle', x: 32, y: 24, scale: 1 };
const PATH: PlacedPath = {
  kind: 'road',
  width: 4,
  points: [
    { x: 10, y: 24 },
    { x: 50, y: 24 },
  ],
};
const LABEL: PlacedLabel = {
  text: 'Anchor',
  x: 32,
  y: 24,
  size: 32,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
};

describe('hasPlacedItems', () => {
  it('is false for a fresh 64 x 48 project', () => {
    expect(hasPlacedItems(createMapProject({ width: 64, height: 48 }))).toBe(false);
  });

  it('is false for the default 2048 x 2048 project', () => {
    expect(hasPlacedItems(createMapProject())).toBe(false);
  });

  it('is true for exactly one symbol', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.symbols.push({ ...SYMBOL });
    expect(hasPlacedItems(p)).toBe(true);
  });

  it('is true for exactly one path', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.paths.push(JSON.parse(JSON.stringify(PATH)) as PlacedPath);
    expect(hasPlacedItems(p)).toBe(true);
  });

  it('is true for exactly one label', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.labels.push({ ...LABEL });
    expect(hasPlacedItems(p)).toBe(true);
  });

  it('is true when all three kinds are present', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.symbols.push({ ...SYMBOL });
    p.paths.push(JSON.parse(JSON.stringify(PATH)) as PlacedPath);
    p.labels.push({ ...LABEL });
    expect(hasPlacedItems(p)).toBe(true);
  });

  it('becomes false again when the only item is removed', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.labels.push({ ...LABEL });
    p.labels.length = 0;
    expect(hasPlacedItems(p)).toBe(false);
  });

  it('ignores painted terrain and biomes', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain.fill(TerrainCode.Land);
    p.biome.fill(BiomeCode.Forest);
    expect(hasPaintedTerrain(p)).toBe(true);
    expect(hasPlacedItems(p)).toBe(false);
  });

  it('reads only the three item arrays of a Pick of the project', () => {
    expect(hasPlacedItems({ symbols: [], paths: [], labels: [] })).toBe(false);
    expect(hasPlacedItems({ symbols: [{ ...SYMBOL }], paths: [], labels: [] })).toBe(true);
    expect(hasPlacedItems({ symbols: [], paths: [], labels: [{ ...LABEL }] })).toBe(true);
  });

  it('leaves hasPaintedTerrain false for an all-Sea map that has items', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.symbols.push({ ...SYMBOL });
    p.paths.push(JSON.parse(JSON.stringify(PATH)) as PlacedPath);
    p.labels.push({ ...LABEL });
    expect(hasPaintedTerrain(p)).toBe(false);
  });
});
