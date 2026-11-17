import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject } from './map-project';
import { hasPaintedTerrain } from './map-content';

describe('hasPaintedTerrain', () => {
  it('is false for a new all-Sea map with an all-None biome raster', () => {
    expect(hasPaintedTerrain(createMapProject({ width: 64, height: 48 }))).toBe(false);
  });

  it('is false for the default 2048 x 2048 new map', () => {
    expect(hasPaintedTerrain(createMapProject())).toBe(false);
  });

  it('is true when the first terrain cell is Land', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain[0] = TerrainCode.Land;
    expect(hasPaintedTerrain(p)).toBe(true);
  });

  it('is true when only the last terrain cell is Land', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain[p.terrain.length - 1] = TerrainCode.Land;
    expect(hasPaintedTerrain(p)).toBe(true);
  });

  it('is true when a single middle cell is Water', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain[Math.floor(p.terrain.length / 2)] = TerrainCode.Water;
    expect(hasPaintedTerrain(p)).toBe(true);
  });

  it('is true when only one biome cell is not None while all terrain is Sea', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.biome[7] = BiomeCode.Grass;
    expect(hasPaintedTerrain(p)).toBe(true);
  });

  it('is true when only the last biome cell is Hills', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.biome[p.biome.length - 1] = BiomeCode.Hills;
    expect(hasPaintedTerrain(p)).toBe(true);
  });

  it('is true when both rasters were painted', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain[3] = TerrainCode.Land;
    p.biome[3] = BiomeCode.Forest;
    expect(hasPaintedTerrain(p)).toBe(true);
  });

  it('is false again after the painted cell is set back to Sea and None', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain[3] = TerrainCode.Land;
    p.biome[3] = BiomeCode.Forest;
    p.terrain[3] = TerrainCode.Sea;
    p.biome[3] = BiomeCode.None;
    expect(hasPaintedTerrain(p)).toBe(false);
  });

  it('ignores symbols, paths and labels', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.symbols.push({ kind: 'castle', x: 10, y: 10, scale: 1 });
    expect(hasPaintedTerrain(p)).toBe(false);
  });

  it('does not change the rasters it scans', () => {
    const p = createMapProject({ width: 64, height: 48 });
    p.terrain[5] = TerrainCode.Land;
    const before = p.terrain.slice();
    hasPaintedTerrain(p);
    let same = true;
    for (let i = 0; i < before.length; i++) {
      if (before[i] !== p.terrain[i]) same = false;
    }
    expect(same).toBe(true);
  });
});
