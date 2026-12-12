import { BiomeCode, TerrainCode } from './catalog';
import { generateLandmass } from './landmass';

const size = { width: 1024, height: 768 };
const regional = {
  seed: 42, generator: 'world', style: 'continents', landAmount: 0.4,
  decorate: false, climatePreset: 'zoned', coastline: 'mixed',
  rivers: 'none', settlements: 'none',
} as const;

it('fills the frame with land and allows inland lakes independently of the sea', () => {
  const land = generateLandmass({ ...regional, seaCoverage: 'none', lakes: 'none' }, size);
  expect(land.terrain.every((cell) => cell === TerrainCode.Land)).toBe(true);

  const lakes = generateLandmass({ ...regional, seaCoverage: 'none', lakes: 'some' }, size);
  expect(lakes.terrain).toContain(TerrainCode.Water);
  expect(lakes.terrain).not.toContain(TerrainCode.Sea);
  expect(lakes.terrain.subarray(0, lakes.columns).every((cell) => cell === TerrainCode.Land)).toBe(true);
});

it('keeps the narrow sea connected to the frame with land covering over 90% of the map', () => {
  const options = { ...regional, seaCoverage: 'narrow', lakes: 'none' } as const;
  const map = generateLandmass(options, size);
  const count = map.terrain.reduce((sum, cell) => sum + Number(cell === TerrainCode.Sea), 0);
  expect(count).toBeGreaterThan(0);
  expect(count / map.terrain.length).toBeLessThan(0.1);
  expect(generateLandmass(options, size).terrain).toEqual(map.terrain);
  const seaEdges = [
    map.terrain.subarray(0, map.columns),
    map.terrain.subarray(map.terrain.length - map.columns),
    map.terrain.filter((_, i) => i % map.columns === 0),
    map.terrain.filter((_, i) => i % map.columns === map.columns - 1),
  ];
  expect(seaEdges.filter((edge) => edge.every((cell) => cell === TerrainCode.Sea))).toHaveLength(1);
});

it('concentrates snow in the north, forest between, and desert in the south', () => {
  const { biome, columns, rows } = generateLandmass({ ...regional, seaCoverage: 'none' }, size);
  const bands = Array.from({ length: 4 }, () => new Uint32Array(8));
  biome.forEach((code, i) => bands[Math.floor(Math.floor(i / columns) * 4 / rows)][code]++);
  expect(bands[0][BiomeCode.Snow]).toBeGreaterThan(4000);
  expect(bands[1][BiomeCode.Forest]).toBeGreaterThan(4000);
  expect(bands[3][BiomeCode.Sand]).toBeGreaterThan(4000);
  expect(bands[3][BiomeCode.Snow]).toBe(0);
  expect(bands[0][BiomeCode.Sand]).toBe(0);
});

it.each([size, { width: size.height, height: size.width }])('opens the central sea across a regional map', (dimensions) => {
  const options = { ...regional, seaCoverage: 'central', lakes: 'none', coastBrushShape: 'mixed' } as const;
  const map = generateLandmass(options, dimensions);
  const horizontal = map.columns >= map.rows;
  const sides = horizontal
    ? [map.terrain.filter((_, i) => i % map.columns === 0), map.terrain.filter((_, i) => i % map.columns === map.columns - 1)]
    : [map.terrain.subarray(0, map.columns), map.terrain.subarray(map.terrain.length - map.columns)];
  for (const edge of sides) {
    expect(edge).toContain(TerrainCode.Sea);
    expect(edge[0]).toBe(TerrainCode.Land);
    expect(edge[edge.length - 1]).toBe(TerrainCode.Land);
  }
  const fraction = map.terrain.filter((cell) => cell === TerrainCode.Sea).length / map.terrain.length;
  expect(fraction).toBeGreaterThan(0.13);
  expect(fraction).toBeLessThan(0.45);
});

it('uses both Standard and Central sea across Varied seeds, repeatably', () => {
  const dimensions = { width: 512, height: 384 };
  const layouts = new Set<string>();
  for (const seed of [1, 7, 19, 42, 137, 111]) {
    const options = { ...regional, seed, lakes: 'none' } as const;
    const varied = generateLandmass({ ...options, seaCoverage: 'varied' }, dimensions);
    const layout = varied.terrain[0] === TerrainCode.Land ? 'central' : 'standard';
    layouts.add(layout);
    expect(varied.terrain).toEqual(generateLandmass({ ...options, seaCoverage: layout }, dimensions).terrain);
  }
  expect(layouts).toEqual(new Set(['standard', 'central']));
});

it.each(['standard', 'narrow'] as const)('uses distinct seeded brush footprints along a %s sea shore', (seaCoverage) => {
  const options = { ...regional, seaCoverage, lakes: 'none' } as const;
  const original = generateLandmass(options, size);
  const hard = generateLandmass({ ...options, coastBrushShape: 'hard' }, size);
  const soft = generateLandmass({ ...options, coastBrushShape: 'soft' }, size);
  const rough = generateLandmass({ ...options, coastBrushShape: 'rough' }, size);
  const mixed = generateLandmass({ ...options, coastBrushShape: 'mixed' }, size);
  expect(soft.terrain).not.toEqual(hard.terrain);
  expect(hard.terrain).not.toEqual(original.terrain);
  expect(rough.terrain).not.toEqual(soft.terrain);
  expect(mixed.terrain).toEqual(generateLandmass({ ...options, coastBrushShape: 'mixed' }, size).terrain);
  expect(mixed.terrain.subarray(0, mixed.columns)).toEqual(hard.terrain.subarray(0, hard.columns));
});

it('mixes smooth stretches and rough stretches on the same narrow coast', () => {
  const widthChanges = (coastline: 'smooth' | 'mixed' | 'rugged') => {
    const map = generateLandmass({ ...regional, seaCoverage: 'narrow', lakes: 'none', coastline }, size);
    const horizontal = [0, map.terrain.length - map.columns].some((start) =>
      map.terrain.subarray(start, start + map.columns).every((cell) => cell === TerrainCode.Sea));
    const widths = new Uint16Array(horizontal ? map.columns : map.rows);
    map.terrain.forEach((cell, i) => {
      if (cell === TerrainCode.Sea) widths[horizontal ? i % map.columns : Math.floor(i / map.columns)]++;
    });
    const changes = widths.slice(1).map((width, i) => Math.abs(width - widths[i]));
    return Array.from({ length: 8 }, (_, band) => changes
      .subarray(Math.floor(band * changes.length / 8), Math.floor((band + 1) * changes.length / 8))
      .reduce((sum, change) => sum + change, 0));
  };
  const smooth = widthChanges('smooth');
  const mixed = widthChanges('mixed');
  const rugged = widthChanges('rugged');
  const total = (changes: number[]) => changes.reduce((sum, change) => sum + change, 0);
  expect(mixed.some((change, i) => change === smooth[i])).toBe(true);
  expect(mixed.some((change, i) => change > smooth[i] + 8)).toBe(true);
  expect(total(mixed)).toBeGreaterThan(total(smooth));
  expect(total(mixed)).toBeLessThan(total(rugged));
});
