import { buildMapLayers } from '../editor/png-export';
import { BiomeCode, TerrainCode } from './catalog';
import { MAX_BIOME_BORDER_CELLS, buildBiomeBorders, countBiomeBorderCells, type BiomeBorders } from './biome-borders';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { buildCoastlineLayers } from './coastline-cap';
import { generateLandmass } from './landmass';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import type { MapTheme } from './themes';

// P1 DEBT D5: the biome borders ride inside the coastline geometry (key `biomes`, present only when
// the map has a Land/Land border), so the canvas build and every export build share them.

const SLOW = 120000;
const THEMES: readonly MapTheme[] = ['coloured', 'parchment', 'monochrome'];
const LAND = TerrainCode.Land;

type CellSpec = (col: number, row: number) => readonly [number, number];

function gridProject(columns: number, rows: number, spec: CellSpec): MapProject {
  const p = createMapProject({ width: columns * CELL_SIZE, height: rows * CELL_SIZE });
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const [terrain, biome] = spec(col, row);
      p.terrain[row * columns + col] = terrain;
      p.biome[row * columns + col] = biome;
    }
  }
  return p;
}

/** Land block with a Forest left half and a Grass right half, in Sea. */
const twoBiomeIsland = (): MapProject =>
  gridProject(16, 16, (c, r) =>
    c >= 3 && c <= 12 && r >= 3 && r <= 12 ? [LAND, c < 8 ? BiomeCode.Forest : BiomeCode.Grass] : [TerrainCode.Sea, 0],
  );
const grassIsland = (): MapProject =>
  gridProject(16, 16, (c, r) => (c >= 3 && c <= 12 && r >= 3 && r <= 12 ? [LAND, BiomeCode.Grass] : [TerrainCode.Sea, 0]));
const allLandTwoBiomes = (): MapProject =>
  gridProject(16, 16, (c) => [LAND, c < 8 ? BiomeCode.Forest : BiomeCode.Grass]);

/** Reads the not-yet-typed member through a cast to a type of the new module. */
const biomesOf = (g: CoastlineGeometry): BiomeBorders | undefined => (g as unknown as { biomes?: BiomeBorders }).biomes;

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

describe('buildCoastline with biome borders', () => {
  for (const theme of THEMES) {
    it(`carries the biome borders of the project in ${theme}`, () => {
      const p = twoBiomeIsland();
      const expected = buildBiomeBorders(p, theme);
      expect(expected).not.toBeNull();
      expect(biomesOf(buildCoastline(p, theme))).toEqual(expected);
    });
  }

  it('has no biomes key when no Land cell borders Land of another class', () => {
    // Anchor: the two-biome island has the key.
    expect(biomesOf(buildCoastline(twoBiomeIsland()))).toBeDefined();
    const geometry = buildCoastline(grassIsland());
    expect(geometry.fringe.length).toBeGreaterThan(0);
    expect('biomes' in geometry).toBe(false);
  });

  it('gives an all-Land map with a biome border biomes and nothing else', () => {
    const geometry = buildCoastline(allLandTwoBiomes());
    expect(geometry.contours).toEqual([]);
    expect(geometry.fillRings).toEqual([]);
    expect(geometry.fringe).toEqual([]);
    expect(biomesOf(geometry)?.regions.length).toBeGreaterThanOrEqual(2);
  });

  it('leaves the contours, rings and fringe cells as they were when only the biomes differ', () => {
    const a = twoBiomeIsland();
    const b = twoBiomeIsland();
    for (let i = 0; i < b.biome.length; i++) if (b.terrain[i] === LAND) b.biome[i] = BiomeCode.Grass;
    const ga = buildCoastline(a);
    const gb = buildCoastline(b);
    expect(biomesOf(ga)).toBeDefined();
    expect(ga.contours).toEqual(gb.contours);
    expect(ga.fillRings).toEqual(gb.fillRings);
    expect(ga.fringe.map((c) => [c.col, c.row, c.side])).toEqual(gb.fringe.map((c) => [c.col, c.row, c.side]));
  });

  it('leaves the terrain and biome bytes of the project unchanged while building biome borders', () => {
    const p = twoBiomeIsland();
    const terrain = Uint8Array.from(p.terrain);
    const biome = Uint8Array.from(p.biome);
    expect(biomesOf(buildCoastline(p, 'parchment'))).toBeDefined();
    expect(sameBytes(p.terrain, terrain)).toBe(true);
    expect(sameBytes(p.biome, biome)).toBe(true);
  });
});

describe('biome border cap in the coastline build', () => {
  it('draws a 2048 two-biome checkerboard without biome borders, derived from the count', () => {
    const p = createMapProject();
    for (let row = 0; row < p.rows; row++) {
      for (let col = 0; col < p.columns; col++) {
        p.terrain[row * p.columns + col] = LAND;
        p.biome[row * p.columns + col] = (col + row) % 2 === 0 ? BiomeCode.Forest : BiomeCode.Grass;
      }
    }
    expect(countBiomeBorderCells(p, MAX_BIOME_BORDER_CELLS)).toBeGreaterThan(MAX_BIOME_BORDER_CELLS);
    expect(biomesOf(buildCoastline(p, 'coloured'))).toBeUndefined();
  }, SLOW);

  it('builds borders for the generated 2048 map, which is under the cap', () => {
    const generated = generateLandmass(
      { seed: 12345, style: 'continents', landAmount: 0.4, decorate: false },
      { width: 2048, height: 2048 },
    );
    const p = createMapProject();
    p.terrain.set(generated.terrain);
    p.biome.set(generated.biome);
    const count = countBiomeBorderCells(p);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(MAX_BIOME_BORDER_CELLS);
    expect(biomesOf(buildCoastline(p, 'parchment'))?.regions.length).toBeGreaterThanOrEqual(2);
  }, SLOW);
});

describe('canvas and export builds', () => {
  for (const theme of THEMES) {
    it(`give equal biome borders by value in ${theme}`, () => {
      const p = twoBiomeIsland();
      const canvas = buildCoastlineLayers(p, theme).geometry;
      const exported = buildMapLayers(p, theme).geometry;
      expect(biomesOf(canvas)).toBeDefined();
      expect(biomesOf(exported)).toEqual(biomesOf(canvas));
      expect(biomesOf(canvas)).toEqual(buildBiomeBorders(p, theme));
    });
  }

  it('leave the biome borders out when the coastline cap is exceeded', () => {
    const p = twoBiomeIsland();
    expect(biomesOf(buildCoastlineLayers(p, 'coloured').geometry)).toBeDefined();
    const capped = buildCoastlineLayers(p, 'coloured', undefined, 0);
    expect(capped.capped).toBe(true);
    expect(biomesOf(capped.geometry)).toBeUndefined();
  });
});
