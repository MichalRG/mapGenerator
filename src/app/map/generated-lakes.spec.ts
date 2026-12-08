import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions, type GenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from './world-relief';

const size = { width: 1024, height: 768 };
const base = { seed: 73, style: 'continents', landAmount: 0.6, decorate: false } as const;
const cases: GenerationOptions[] = [base, { ...base, generator: 'world', rivers: 'none', settlements: 'none' }];
const countWater = (terrain: Uint8Array) => terrain.reduce((n, cell) => n + Number(cell === TerrainCode.Water), 0);

it.each(cases)('offers seeded inland Water without extending the sea', (options) => {
  const natural = generateLandmass(options, size);
  const none = generateLandmass({ ...options, lakes: 'none' }, size);
  expect(countWater(none.terrain)).toBe(0);
  let previousWater = countWater(natural.terrain);
  for (const lakes of ['few', 'some', 'many'] as const) {
    const result = generateLandmass({ ...options, lakes }, size);
    const water = countWater(result.terrain);
    expect(water).toBeGreaterThan(previousWater);
    previousWater = water;
    for (let i = 0; i < result.terrain.length; i++) {
      if (result.terrain[i] === natural.terrain[i]) continue;
      if (natural.terrain[i] !== TerrainCode.Land || result.terrain[i] !== TerrainCode.Water ||
          result.biome[i] !== BiomeCode.None) {
        throw new Error(`Extra lake changed a non-Land cell or retained a biome at ${i}`);
      }
    }
    expect(generateLandmass({ ...options, lakes }, size).terrain).toEqual(result.terrain);
  }
});

it('validates lake settings and omits the natural default from the saved options', () => {
  const natural = validateGenerationOptions({ ...base, lakes: 'natural' });
  expect(natural.ok && Object.hasOwn(natural.options, 'lakes')).toBe(false);
  expect(validateGenerationOptions({ ...base, lakes: 'many' })).toMatchObject({ ok: true, options: { lakes: 'many' } });
  expect(validateGenerationOptions({ ...base, lakes: 12 }).ok).toBe(false);
});

it('reserves an inland lake inlet for highland drainage without taking all rivers from the coast', () => {
  const options = { ...base, generator: 'world', seed: 73, lakes: 'many', rivers: 'some',
    mountains: 'normal', mountainPasses: 'some', settlements: 'none' } as const;
  const natural = generateLandmass({ ...options, lakes: 'natural' }, size);
  const result = generateLandmass(options, size);
  const elevation = buildWorldRelief(options.seed, result.terrain, result.columns, result.rows, options);
  const cellAt = ({ x, y }: { x: number; y: number }) =>
    Math.floor(y / CELL_SIZE) * result.columns + Math.floor(x / CELL_SIZE);
  const rivers = result.paths?.filter((path) => path.kind === 'river') ?? [];
  expect(rivers.some(({ points }) => {
    const source = cellAt(points[0]), mouth = cellAt(points.at(-1)!);
    return elevation[source] >= WORLD_MOUNTAIN_MIN &&
      result.terrain[mouth] === TerrainCode.Water && natural.terrain[mouth] === TerrainCode.Land;
  })).toBe(true);
  expect(rivers.some(({ points }) => result.terrain[cellAt(points.at(-1)!)] === TerrainCode.Sea)).toBe(true);
  expect(generateLandmass({ ...options, rivers: 'none' }, size).paths).toBeUndefined();
});
