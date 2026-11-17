import { BiomeCode, TerrainCode } from './catalog';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import { buildPaperGrain, buildPaperLook } from './paper-look';

/**
 * Building the paper look (P1 THEME T2): it exists only for Parchment and Monochrome, for every valid
 * map size, and building it never changes the project. What the look draws is checked in
 * paper-look-render.spec.ts. The new symbols are called through local casts.
 */

const lookOf = buildPaperLook as unknown as (project: MapProject, theme?: unknown) => unknown;
const grainOf = buildPaperGrain as unknown as (theme?: unknown) => unknown;

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function coastal(width: number, height: number): MapProject {
  const project = createMapProject({ width, height });
  for (let row = 2; row <= 6; row++) {
    for (let col = 2; col <= 7; col++) {
      project.terrain[row * project.columns + col] = TerrainCode.Land;
      project.biome[row * project.columns + col] = BiomeCode.Forest;
    }
  }
  project.terrain[4 * project.columns + 4] = TerrainCode.Water;
  return project;
}

describe('buildPaperLook', () => {
  it('builds no paper look for Coloured, an omitted theme or an unknown theme', () => {
    const project = coastal(64, 48);
    for (const theme of ['coloured', undefined, null, 'dark', 'Parchment', '__proto__', 'toString', 3, {}]) {
      expect(lookOf(project, theme), String(theme)).toBeNull();
    }
    expect(lookOf(project)).toBeNull();
  });

  it('builds no grain for Coloured, an omitted theme or an unknown theme, and a grain for the paper themes', () => {
    for (const theme of ['coloured', undefined, null, 'dark', 'constructor', 3]) {
      expect(grainOf(theme), String(theme)).toBeNull();
    }
    expect(grainOf('parchment')).not.toBeNull();
    expect(grainOf('monochrome')).not.toBeNull();
  });

  it('builds a paper look for Parchment and Monochrome on all-Sea, all-Land, odd-sized and tiny maps', () => {
    const allLand = createMapProject({ width: 64, height: 48 });
    allLand.terrain.fill(TerrainCode.Land);
    const projects: MapProject[] = [
      createMapProject({ width: 64, height: 48 }),
      allLand,
      coastal(64, 48),
      coastal(61, 45),
      createMapProject({ width: 5, height: 3 }),
      createMapProject({ width: 1, height: 1 }),
    ];
    for (const theme of ['parchment', 'monochrome'] as const) {
      for (const project of projects) {
        expect(lookOf(project, theme), `${theme} ${project.width}x${project.height}`).not.toBeNull();
      }
    }
  });

  it('leaves the project unchanged', () => {
    const project = coastal(61, 45);
    project.symbols.push({ kind: 'castle', x: 10, y: 10, scale: 1 });
    project.paths.push({ kind: 'road', width: 3, points: [{ x: 5, y: 40 }, { x: 40, y: 35 }] });
    const terrain = project.terrain.slice();
    const biome = project.biome.slice();
    const rest = JSON.stringify({ symbols: project.symbols, paths: project.paths, labels: project.labels, settings: project.settings });
    for (const theme of ['parchment', 'monochrome', 'coloured'] as const) lookOf(project, theme);
    expect(sameBytes(project.terrain, terrain)).toBe(true);
    expect(sameBytes(project.biome, biome)).toBe(true);
    expect(JSON.stringify({ symbols: project.symbols, paths: project.paths, labels: project.labels, settings: project.settings })).toBe(rest);
    expect(project.width).toBe(61);
    expect(project.height).toBe(45);
    expect(project.cellSize).toBe(CELL_SIZE);
  });

  it(
    'builds the paper look for an 8192 x 8192 map with a very long coastline without a call-stack error',
    () => {
      const project = createMapProject({ width: 8192, height: 8192 });
      const { columns } = project;
      const land = (col: number, row: number): void => {
        project.terrain[row * columns + col] = TerrainCode.Land;
      };
      // One serpentine strip of Land, 100 rows of 600 cells joined at alternating ends: a single coast
      // with hundreds of thousands of points.
      for (let i = 0; i < 100; i++) {
        const row = 100 + 6 * i;
        for (let col = 100; col < 700; col++) land(col, row);
        if (i < 99) for (let r = row; r <= row + 6; r++) land(i % 2 === 0 ? 699 : 100, r);
      }
      for (const theme of ['parchment', 'monochrome'] as const) {
        let look: unknown = null;
        expect(() => {
          look = lookOf(project, theme);
        }, theme).not.toThrow();
        expect(look, theme).not.toBeNull();
      }
    },
    300_000,
  );
});
