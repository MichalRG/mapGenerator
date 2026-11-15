import { BiomeCode, TerrainCode } from './catalog';
import {
  CELL_SIZE,
  CellRect,
  createMapProject,
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  MAP_PROJECT_VERSION,
  MAX_MAP_DIMENSION,
  unionRect,
} from './map-project';

describe('map project constants', () => {
  it('should export the pinned constants', () => {
    expect(MAP_PROJECT_VERSION).toBe(1);
    expect(DEFAULT_MAP_WIDTH).toBe(2048);
    expect(DEFAULT_MAP_HEIGHT).toBe(2048);
    expect(MAX_MAP_DIMENSION).toBe(8192);
    expect(CELL_SIZE).toBe(4);
  });
});

describe('createMapProject defaults', () => {
  for (const [label, project] of [
    ['no argument', createMapProject()],
    ['an empty options object', createMapProject({})],
  ] as const) {
    it(`should build the default 2048 project with ${label}`, () => {
      expect(project.version).toBe(1);
      expect(project.width).toBe(2048);
      expect(project.height).toBe(2048);
      expect(project.cellSize).toBe(4);
      expect(project.columns).toBe(512);
      expect(project.rows).toBe(512);
      expect(project.terrain).toBeInstanceOf(Uint8Array);
      expect(project.biome).toBeInstanceOf(Uint8Array);
      expect(project.terrain.length).toBe(262144);
      expect(project.biome.length).toBe(262144);
      expect(project.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
      expect(project.biome.every((v) => v === BiomeCode.None)).toBe(true);
      expect(project.symbols).toEqual([]);
      expect(project.paths).toEqual([]);
      expect(project.labels).toEqual([]);
      expect(project.settings).toEqual({ name: 'Untitled map' });
    });
  }
});

describe('createMapProject custom sizes', () => {
  it('should round the grid up to whole cells', () => {
    const p = createMapProject({ width: 10, height: 6 });
    expect(p.width).toBe(10);
    expect(p.height).toBe(6);
    expect(p.columns).toBe(3);
    expect(p.rows).toBe(2);
    expect(p.terrain.length).toBe(6);
    expect(p.biome.length).toBe(6);
  });

  it('should accept the maximum dimension', () => {
    const p = createMapProject({ width: 8192, height: 8192 });
    expect(p.columns).toBe(2048);
    expect(p.rows).toBe(2048);
    expect(p.terrain.length).toBe(2048 * 2048);
  });

  it('should use the default for the missing dimension', () => {
    const onlyWidth = createMapProject({ width: 100 });
    expect(onlyWidth.width).toBe(100);
    expect(onlyWidth.height).toBe(2048);
    expect(onlyWidth.columns).toBe(25);
    expect(onlyWidth.rows).toBe(512);

    const onlyHeight = createMapProject({ height: 100 });
    expect(onlyHeight.width).toBe(2048);
    expect(onlyHeight.height).toBe(100);
    expect(onlyHeight.columns).toBe(512);
    expect(onlyHeight.rows).toBe(25);
  });

  it('should return independent rasters and arrays', () => {
    const a = createMapProject({ width: 16, height: 16 });
    const b = createMapProject({ width: 16, height: 16 });
    a.terrain[0] = TerrainCode.Land;
    a.biome[0] = BiomeCode.Forest;
    (a.symbols as unknown[]).push({});
    (a.paths as unknown[]).push({});
    (a.labels as unknown[]).push({});
    a.settings.name = 'Changed';
    expect(b.terrain[0]).toBe(TerrainCode.Sea);
    expect(b.biome[0]).toBe(BiomeCode.None);
    expect(b.symbols).toEqual([]);
    expect(b.paths).toEqual([]);
    expect(b.labels).toEqual([]);
    expect(b.settings.name).toBe('Untitled map');
    expect(a.terrain.buffer).not.toBe(b.terrain.buffer);
  });
});

describe('createMapProject validation', () => {
  const bad: [string, unknown][] = [
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['-Infinity', -Infinity],
    ['a non-integer', 1.5],
    ['zero', 0],
    ['a negative number', -1],
    ['MAX_MAP_DIMENSION + 1', 8193],
    ['a string', '100'],
  ];

  for (const field of ['width', 'height'] as const) {
    for (const [label, value] of bad) {
      it(`should throw a RangeError naming ${field} for ${label}`, () => {
        const options = { [field]: value } as { width?: number; height?: number };
        let caught: unknown;
        try {
          createMapProject(options);
        } catch (e) {
          caught = e;
        }
        expect(caught).toBeInstanceOf(RangeError);
        expect((caught as RangeError).message).toContain(field);
      });
    }
  }
});

describe('unionRect', () => {
  const b: CellRect = { minCol: 2, minRow: 3, maxCol: 5, maxRow: 7 };

  it('should return a rect equal to b when a is null', () => {
    expect(unionRect(null, b)).toEqual(b);
  });

  it('should take the component-wise min and max', () => {
    const a: CellRect = { minCol: 4, minRow: 1, maxCol: 6, maxRow: 5 };
    expect(unionRect(a, b)).toEqual({ minCol: 2, minRow: 1, maxCol: 6, maxRow: 7 });
  });

  it('should not mutate either input', () => {
    const a: CellRect = { minCol: 4, minRow: 1, maxCol: 6, maxRow: 5 };
    const aCopy = { ...a };
    const bCopy = { ...b };
    unionRect(a, b);
    unionRect(null, b);
    expect(a).toEqual(aCopy);
    expect(b).toEqual(bCopy);
  });
});
