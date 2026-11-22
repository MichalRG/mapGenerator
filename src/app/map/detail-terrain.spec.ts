import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { buildBiomeBorders } from './biome-borders';
import { distanceToSegment } from './coordinates';
import { type DetailOptions } from './detail-options';
import { buildDetailTerrain } from './detail-terrain';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';

function terrainOptions(width = 128, height = 128): DetailOptions {
  return { area: { x: 0, y: 0, width, height }, scale: 2, name: 'Detail', addCoastlineDetail: false };
}

function terrainFixture(): MapProject {
  const source = createMapProject({ width: 128, height: 128 });
  for (let row = 0; row < source.rows; row++) {
    for (let col = 0; col < source.columns; col++) {
      const index = row * source.columns + col;
      const lake = col >= 8 && col <= 13 && row >= 8 && row <= 13;
      const land = col + row < source.columns + 4;
      source.terrain[index] = lake ? TerrainCode.Water : land ? TerrainCode.Land : TerrainCode.Sea;
      source.biome[index] = !lake && land ? BiomeCode.Forest : BiomeCode.None;
    }
  }
  return source;
}

function insideRings(rings: readonly Float64Array[], x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function onBoundary(rings: readonly Float64Array[], x: number, y: number): boolean {
  return rings.some((ring) => {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if (distanceToSegment({ x, y }, { x: ring[j], y: ring[j + 1] }, { x: ring[i], y: ring[i + 1] }) < 1e-7) return true;
    }
    return false;
  });
}

function sourceCentre(col: number, row: number, options: DetailOptions): { x: number; y: number } {
  const width = options.area.width * options.scale, height = options.area.height * options.scale;
  return {
    x: options.area.x + (col * CELL_SIZE + Math.min(CELL_SIZE, width - col * CELL_SIZE) / 2) / options.scale,
    y: options.area.y + (row * CELL_SIZE + Math.min(CELL_SIZE, height - row * CELL_SIZE) / 2) / options.scale,
  };
}

function sameBytes(actual: Uint8Array, expected: Uint8Array): void {
  expect(actual.length).toBe(expected.length);
  let firstDifference = -1;
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) { firstDifference = i; break; }
  }
  expect(firstDifference).toBe(-1);
}

describe('DT1 higher resolution terrain', () => {
  it('DT1 samples the smoothed oblique land and lake outline rather than enlarging source squares', () => {
    const source = terrainFixture();
    const before = source.terrain.slice();
    const options: DetailOptions = { ...terrainOptions(), scale: 4 };
    const output = buildDetailTerrain(source, options);
    const geometry = buildCoastline(source);
    expect(geometry.fillRings.length).toBeGreaterThan(0);
    expect(output.columns).toBe(Math.ceil(options.area.width * options.scale / CELL_SIZE));
    expect(output.rows).toBe(Math.ceil(options.area.height * options.scale / CELL_SIZE));
    let differsFromSquares = false;
    for (let row = 0; row < output.rows; row++) {
      for (let col = 0; col < output.columns; col++) {
        const p = sourceCentre(col, row, options), index = row * output.columns + col;
        if (onBoundary(geometry.fillRings, p.x, p.y)) continue;
        const expectedLand = insideRings(geometry.fillRings, p.x, p.y);
        expect(output.terrain[index] === TerrainCode.Land, `centre ${p.x},${p.y}`).toBe(expectedLand);
        const sourceIndex = Math.floor(p.y / CELL_SIZE) * source.columns + Math.floor(p.x / CELL_SIZE);
        if ((source.terrain[sourceIndex] === TerrainCode.Land) !== expectedLand) differsFromSquares = true;
      }
    }
    expect(differsFromSquares).toBe(true);
    expect(output.terrain[10 * options.scale * output.columns + 10 * options.scale]).toBe(TerrainCode.Water);
    expect(output.terrain[output.terrain.length - 1]).toBe(TerrainCode.Sea);
    expect(output.terrain[0]).toBe(TerrainCode.Land);
    sameBytes(source.terrain, before);
  });

  it('DT1 preserves uniform sources and uses visible partial cell centres on nonmultiple dimensions', () => {
    const options = terrainOptions(65, 67);
    for (const code of [TerrainCode.Land, TerrainCode.Water, TerrainCode.Sea]) {
      const source = createMapProject({ width: 65, height: 67 });
      source.terrain.fill(code);
      source.biome.fill(code === TerrainCode.Land ? BiomeCode.Snow : BiomeCode.None);
      const output = buildDetailTerrain(source, options);
      expect(output.columns).toBe(Math.ceil(65 * options.scale / CELL_SIZE));
      expect(output.rows).toBe(Math.ceil(67 * options.scale / CELL_SIZE));
      expect(output.terrain.every((value: number) => value === code)).toBe(true);
      expect(output.biome.every((value: number) => value === (code === TerrainCode.Land ? BiomeCode.Snow : BiomeCode.None))).toBe(true);
    }
    const source = createMapProject({ width: 65, height: 67 });
    source.terrain.fill(TerrainCode.Land);
    source.biome.fill(BiomeCode.Grass);
    for (let row = 0; row < source.rows; row++) {
      for (let col = 0; col < source.columns; col++) {
        if (col + row >= 21) source.biome[row * source.columns + col] = BiomeCode.Sand;
      }
    }
    const regions = buildBiomeBorders(source)?.regions;
    if (!regions) throw new Error('DT1 partial-cell fixture has no biome borders');
    const output = buildDetailTerrain(source, options);
    const p = sourceCentre(output.columns - 1, output.rows - 1, options);
    expect(p.x).toBeLessThan(source.width);
    expect(p.y).toBeLessThan(source.height);
    const biome = regions.find((region) => insideRings(region.rings, p.x, p.y));
    expect(biome).toBeDefined();
    expect(output.biome[output.biome.length - 1]).toBe(biome!.biome);
  });

  it('DT1 samples smooth biome regions on land and never assigns a biome to nonland', () => {
    const source = terrainFixture();
    for (let row = 0; row < source.rows; row++) {
      for (let col = 0; col < source.columns; col++) {
        const index = row * source.columns + col;
        if (source.terrain[index] === TerrainCode.Land) {
          source.biome[index] = col + row < 19 ? BiomeCode.Grass : BiomeCode.Sand;
        }
      }
    }
    const borders = buildBiomeBorders(source);
    if (!borders) throw new Error('DT1 mixed biome fixture has no borders');
    const options: DetailOptions = { ...terrainOptions(), scale: 4 };
    const output = buildDetailTerrain(source, options);
    let differsFromSquares = false, checkedLand = 0;
    for (let row = 0; row < output.rows; row++) {
      for (let col = 0; col < output.columns; col++) {
        const index = row * output.columns + col;
        if (output.terrain[index] !== TerrainCode.Land) {
          expect(output.biome[index]).toBe(BiomeCode.None);
          continue;
        }
        const p = sourceCentre(col, row, options);
        if (borders.regions.some((entry) => onBoundary(entry.rings, p.x, p.y))) continue;
        const region = borders.regions.find((entry) => insideRings(entry.rings, p.x, p.y));
        if (!region) continue;
        checkedLand++;
        expect(output.biome[index], `biome at ${p.x},${p.y}`).toBe(region.biome);
        const sourceIndex = Math.floor(p.y / CELL_SIZE) * source.columns + Math.floor(p.x / CELL_SIZE);
        if (source.terrain[sourceIndex] === TerrainCode.Land && source.biome[sourceIndex] !== region.biome) differsFromSquares = true;
      }
    }
    expect(checkedLand).toBeGreaterThan(0);
    expect(differsFromSquares).toBe(true);
  });
});
