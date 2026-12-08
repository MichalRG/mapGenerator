import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions, type GenerationOptions } from './generation-options';
import { DECORATION_MIN_SPACING, generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';

const dunes = new Set(['dune', 'dune-pair', 'dune-field']);
const hills = new Set(['hill-pair', 'hill-range']);
const green: readonly number[] = [BiomeCode.Grass, BiomeCode.Forest, BiomeCode.Hills];
const map = { width: 1024, height: 768 };
const base = { seed: 73, style: 'continents', landAmount: 0.6, decorate: true, resources: 'some' } as const;
const cases: GenerationOptions[] = [
  { ...base, mountainStyle: 'blended' },
  { ...base, generator: 'world', climatePreset: 'arid', mountainStyle: 'sketched', resources: 'some' },
];

it.each(cases)('adds terrain relief only on matching Land in $mountainStyle maps', (options) => {
  const legacy = generateLandmass(options, map);
  const result = generateLandmass({ ...options, terrainRelief: true }, map);
  const relief = result.symbols.slice(legacy.symbols.length);
  expect(result.symbols.slice(0, legacy.symbols.length)).toEqual(legacy.symbols);
  expect(result.resources).toEqual(legacy.resources);
  expect(result.terrain).toEqual(legacy.terrain);
  expect(result.biome).toEqual(legacy.biome);
  expect(relief.some(({ kind }) => dunes.has(kind))).toBe(true);
  expect(relief.some(({ kind }) => hills.has(kind))).toBe(true);
  expect(legacy.symbols.some(({ kind }) => kind === (options.mountainStyle === 'sketched' ? 'sketched-peak' : 'blended-peak'))).toBe(true);
  expect(legacy.symbols.some(({ kind }) => ['mountain', 'mountain-range', 'mountain-trio'].includes(kind))).toBe(false);
  for (const [j, symbol] of relief.entries()) {
    const index = Math.floor(symbol.y / CELL_SIZE) * result.columns + Math.floor(symbol.x / CELL_SIZE);
    expect(result.terrain[index]).toBe(TerrainCode.Land);
    expect(dunes.has(symbol.kind) ? result.biome[index] === BiomeCode.Sand
      : hills.has(symbol.kind) && green.includes(result.biome[index])).toBe(true);
    expect([...legacy.symbols, ...relief.slice(0, j)].every(({ x, y }) =>
      (x - symbol.x) ** 2 + (y - symbol.y) ** 2 >= DECORATION_MIN_SPACING ** 2)).toBe(true);
  }
  expect(generateLandmass({ ...options, terrainRelief: true }, map).symbols).toEqual(result.symbols);
});

it('round-trips the relief preference and honors Decorations off', () => {
  expect(validateGenerationOptions({ ...base, terrainRelief: true })).toMatchObject({
    ok: true, options: { terrainRelief: true },
  });
  expect(validateGenerationOptions({ ...base, terrainRelief: 'true' }).ok).toBe(false);
  expect(generateLandmass({ ...base, terrainRelief: true, decorate: false }, map).symbols).toEqual([]);
});
