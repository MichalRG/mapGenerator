import { TerrainCode } from './catalog';
import { generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from './world-relief';

const size = { width: 1024, height: 768 };
const options = { seed: 42, generator: 'world', style: 'continents', landAmount: 0.55,
  decorate: false, mountains: 'normal', mountainPasses: 'many', lakes: 'many',
  rivers: 'many', settlements: 'none' } as const;

it('starts most main rivers near passes or on mountain slopes and keeps both lake and sea mouths', () => {
  const map = generateLandmass(options, size);
  const passes: number[] = [];
  const elevation = buildWorldRelief(options.seed, map.terrain, map.columns, map.rows, options, passes);
  expect(passes.length).toBeGreaterThan(0);

  const cellAt = ({ x, y }: { x: number; y: number }) =>
    Math.floor(y / CELL_SIZE) * map.columns + Math.floor(x / CELL_SIZE);
  const main = (map.paths ?? []).filter(({ kind, points }) =>
    kind === 'river' && map.terrain[cellAt(points.at(-1)!)] !== TerrainCode.Land);
  const sources = main.map(({ points }) => cellAt(points[0]));
  const fromPass = (source: number) => passes.some((pass) =>
    Math.hypot(source % map.columns - pass % map.columns,
      Math.floor(source / map.columns) - Math.floor(pass / map.columns)) <= 5);

  expect(main.length).toBeGreaterThanOrEqual(8);
  expect(sources.every((source) => map.terrain[source] === TerrainCode.Land)).toBe(true);
  expect(sources.filter(fromPass).length).toBeGreaterThanOrEqual(2);
  expect(sources.filter((source) => fromPass(source) || elevation[source] >= WORLD_MOUNTAIN_MIN).length)
    .toBeGreaterThan(main.length / 2);
  const mouths = main.map(({ points }) => map.terrain[cellAt(points.at(-1)!)]);
  expect(mouths).toContain(TerrainCode.Sea);
  expect(mouths).toContain(TerrainCode.Water);
});

it('can still generate rivers from hills when mountains are off', () => {
  const map = generateLandmass({ ...options, mountains: 'none', lakes: 'none' }, size);
  const rivers = map.paths?.filter(({ kind }) => kind === 'river') ?? [];
  expect(rivers.length).toBeGreaterThan(0);
  expect(rivers.every(({ points: [source] }) =>
    map.terrain[Math.floor(source.y / CELL_SIZE) * map.columns + Math.floor(source.x / CELL_SIZE)] === TerrainCode.Land))
    .toBe(true);
});
