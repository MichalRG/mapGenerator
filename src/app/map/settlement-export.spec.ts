import { BiomeCode, TerrainCode } from './catalog';
import type { GenerationProvenance } from './generation-provenance';
import type { PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import { buildSettlementExport } from './settlement-export';
import type { PlacedSymbol } from './symbols';

function landMap(): MapProject {
  const project = createMapProject({ width: 512, height: 512 });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  return project;
}

function paintCell(project: MapProject, x: number, y: number, terrain: number, biome: number = BiomeCode.None): void {
  const index = Math.floor(y / project.cellSize) * project.columns + Math.floor(x / project.cellSize);
  project.terrain[index] = terrain;
  project.biome[index] = biome;
}

const symbol = (kind: PlacedSymbol['kind'], x: number, y: number, extra: Partial<PlacedSymbol> = {}): PlacedSymbol =>
  ({ kind, x, y, scale: 1, ...extra });

const label = (text: string, x: number, y: number): PlacedLabel => ({
  text, x, y, size: 32, font: 'serif', bold: false, italic: false, color: 'ink', halo: false, letterSpacing: 0,
});

const only = (project: MapProject) => {
  const settlements = buildSettlementExport(project).settlements;
  expect(settlements.length).toBe(1);
  return settlements[0];
};

describe('buildSettlementExport', () => {
  it('names a settlement from its place notes', () => {
    const project = landMap();
    project.symbols.push(symbol('village', 200, 200, { name: 'Brod', description: 'A ford town' }));
    project.labels.push(label('Varn', 210, 200));
    const village = only(project);
    expect(village.name).toBe('Brod');
    expect(village.nameSource).toBe('notes');
    expect(village.description).toBe('A ford town');
  });

  it('names a settlement from the nearest label within 96 x scale px, and omits an empty description', () => {
    const project = landMap();
    project.symbols.push(symbol('city', 200, 200));
    project.labels.push(label('Far', 200, 280), label('Varn', 240, 200));
    const city = only(project);
    expect(city.name).toBe('Varn');
    expect(city.nameSource).toBe('label');
    expect('description' in city).toBe(false);
  });

  it('leaves the name null when the only label is too far away', () => {
    const project = landMap();
    project.symbols.push(symbol('city', 100, 100, { scale: 0.5 }));
    project.labels.push(label('Varn', 160, 100), label('Distant', 300, 100));
    const city = only(project);
    expect(city.name).toBeNull();
    expect(city.nameSource).toBeNull();
  });

  it('treats whitespace-only names, label text and descriptions as absent', () => {
    const project = landMap();
    project.symbols.push(symbol('village', 200, 200, { name: '   ', description: ' \n ' }));
    project.labels.push(label('  ', 201, 200), label(' Varn ', 230, 200));
    const village = only(project);
    expect(village.name).toBe(' Varn ');
    expect(village.nameSource).toBe('label');
    expect('description' in village).toBe(false);
  });

  it('keeps a notes name with surrounding spaces as written', () => {
    const project = landMap();
    project.symbols.push(symbol('village', 200, 200, { name: ' Brod ' }));
    expect(only(project).name).toBe(' Brod ');
  });

  it('scales the label radius with the symbol scale', () => {
    const project = landMap();
    project.symbols.push(symbol('city', 200, 200, { scale: 2 }));
    project.labels.push(label('Varn', 320, 200));
    const city = only(project);
    expect(city.name).toBe('Varn');
    expect(city.nameSource).toBe('label');
  });

  it('marks a settlement coastal with a Sea cell 16 px away, and near water with a Water cell', () => {
    const project = landMap();
    project.symbols.push(symbol('port', 202, 202));
    paintCell(project, 218, 202, TerrainCode.Sea);
    paintCell(project, 202, 186, TerrainCode.Water);
    const port = only(project);
    expect(port.coastal).toBe(true);
    expect(port.nearWater).toBe(true);
    expect(port.terrain).toBe('land');
    expect(port.biome).toBe('grass');
  });

  it('keeps an inland settlement non-coastal when the nearest Sea is beyond 24 px', () => {
    const project = landMap();
    project.symbols.push(symbol('town', 202, 202));
    paintCell(project, 242, 202, TerrainCode.Sea);
    const town = only(project);
    expect(town.coastal).toBe(false);
    expect(town.nearWater).toBe(false);
  });

  it('counts other built-in symbols within 128 px by kind, sorted by kind', () => {
    const project = landMap();
    project.symbols.push(
      symbol('mountain', 250, 200),
      symbol('town', 200, 200),
      symbol('conifer', 210, 200),
      symbol('conifer', 200, 320),
      symbol('conifer', 100, 200),
      symbol('conifer', 500, 200),
      { kind: 'custom', asset: 'icon-1', x: 205, y: 200, scale: 1 },
    );
    const town = only(project);
    expect(town.id).toBe('s1');
    expect(town.nearbySymbols).toEqual({ conifer: 3, mountain: 1 });
    expect(Object.keys(town.nearbySymbols)).toEqual(['conifer', 'mountain']);
  });

  it('leaves resources out of the nearby symbol counts', () => {
    const project = landMap();
    project.symbols.push(symbol('town', 200, 200), symbol('resource-gold', 220, 200), symbol('conifer', 210, 200));
    const town = only(project);
    expect(town.nearbySymbols).toEqual({ conifer: 1 });
    expect(Object.keys(town.nearbySymbols).some((kind) => kind.startsWith('resource-'))).toBe(false);
  });

  it('leaves crests, built-in and imported, out of the nearby symbol counts and the settlements', () => {
    const project = landMap();
    project.symbols.push(symbol('town', 200, 200), symbol('crest-lion', 220, 190), symbol('conifer', 210, 200),
      { kind: 'custom', asset: 'icon-1', x: 205, y: 205, scale: 1, crest: true });
    const town = only(project);
    expect(town.nearbySymbols).toEqual({ conifer: 1 });
  });

  it('exports only settlements, fortifications and markers, in project order', () => {
    const project = landMap();
    project.symbols.push(
      { kind: 'custom', asset: 'icon-1', x: 10, y: 10, scale: 1 },
      symbol('ship', 20, 20),
      symbol('castle', 30, 30),
      symbol('conifer', 40, 40),
      symbol('dot', 50, 50),
      symbol('hamlet', 60, 60),
    );
    const exported = buildSettlementExport(project).settlements;
    expect(exported.map((s) => [s.id, s.kind, s.category])).toEqual([
      ['s2', 'castle', 'fortifications'],
      ['s4', 'dot', 'markers'],
      ['s5', 'hamlet', 'settlements'],
    ]);
  });

  it('clips radius checks to the map at its corner', () => {
    const project = createMapProject({ width: 512, height: 512 });
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(BiomeCode.Forest);
    project.symbols.push(symbol('camp', 0, 0));
    const camp = only(project);
    expect(camp.x).toBe(0);
    expect(camp.y).toBe(0);
    expect(camp.coastal).toBe(false);
    expect(camp.nearbyBiomes).toEqual({ forest: 1 });
  });

  it('does not wrap radius checks to the opposite map edge', () => {
    const project = landMap();
    for (let y = 0; y < 512; y += 4) paintCell(project, 508, y, TerrainCode.Sea);
    for (let y = 0; y < 512; y += 4) paintCell(project, 504, y, TerrainCode.Land, BiomeCode.Snow);
    project.symbols.push(symbol('camp', 2, 200));
    const camp = only(project);
    expect(camp.coastal).toBe(false);
    expect(camp.nearbyBiomes).toEqual({ grass: 1 });
  });

  it('reads the last cell for a settlement at x === width and y === height', () => {
    const project = landMap();
    paintCell(project, 510, 510, TerrainCode.Land, BiomeCode.Swamp);
    project.symbols.push(symbol('manor', 512, 512));
    const manor = only(project);
    expect(manor.terrain).toBe('land');
    expect(manor.biome).toBe('swamp');
  });

  it('reports the terrain of a settlement placed on Sea or Water', () => {
    const project = landMap();
    paintCell(project, 100, 100, TerrainCode.Sea);
    paintCell(project, 300, 300, TerrainCode.Water);
    project.symbols.push(symbol('port', 101, 101), symbol('village', 301, 301));
    const [port, village] = buildSettlementExport(project).settlements;
    expect([port.terrain, port.biome, port.coastal]).toEqual(['sea', 'none', true]);
    expect([village.terrain, village.biome, village.nearWater]).toEqual(['water', 'none', true]);
  });

  it('reports the share of land cells by biome within 128 px, rounded to 3 decimals', () => {
    const project = landMap();
    for (let x = 0; x < 512; x += 4) {
      for (let y = 0; y < 256; y += 4) paintCell(project, x, y, TerrainCode.Land, BiomeCode.Forest);
    }
    for (let x = 0; x < 256; x += 4) {
      for (let y = 256; y < 512; y += 4) paintCell(project, x, y, TerrainCode.Sea);
    }
    project.symbols.push(symbol('village', 256.04, 256.06));
    const village = only(project);
    expect(village.x).toBe(256);
    expect(village.y).toBe(256.1);
    expect(Object.keys(village.nearbyBiomes)).toEqual(['forest', 'grass']);
    const forest = village.nearbyBiomes['forest'], grass = village.nearbyBiomes['grass'];
    expect(forest).toBeCloseTo(2 / 3, 1);
    expect(grass).toBeCloseTo(1 / 3, 1);
    expect(Math.round(forest * 1000)).toBe(forest * 1000);
  });

  it('counts road paths with a point or segment within 24 px', () => {
    const project = landMap();
    project.symbols.push(symbol('town', 200, 200));
    const road = (points: { x: number; y: number }[]): PlacedPath => ({ kind: 'road', points } as PlacedPath);
    project.paths.push(
      road([{ x: 100, y: 210 }, { x: 300, y: 210 }]),
      road([{ x: 190, y: 190 }]),
      road([{ x: 100, y: 300 }, { x: 300, y: 300 }]),
      { kind: 'river', points: [{ x: 100, y: 200 }, { x: 300, y: 200 }] } as PlacedPath,
    );
    expect(only(project).roads).toBe(2);
  });

  it('exports an empty list and the map facts when there are no settlements', () => {
    const project = createMapProject({ width: 512, height: 256 });
    project.settings.name = 'Empty';
    expect(buildSettlementExport(project)).toEqual({
      format: 'fantasy-map-generator.settlements',
      version: 1,
      map: { name: 'Empty', width: 512, height: 256 },
      nearbyRadius: 128,
      coastRadius: 24,
      settlements: [],
    });
  });

  it('adds the map scale with units per pixel and a copy of the generation provenance when present', () => {
    const project = landMap();
    project.settings.mapScale = { distance: 1024, unit: 'km' };
    const generation = { generatorVersion: 1, options: { seed: 7 } } as unknown as GenerationProvenance;
    project.settings.generation = generation;
    const map = buildSettlementExport(project).map;
    expect(map.scale).toEqual({ distance: 1024, unit: 'km', unitsPerPixel: 2 });
    expect(map.generation).toEqual(generation);
    expect(map.generation).not.toBe(generation);
  });

  it('produces identical JSON for the same project', () => {
    const project = landMap();
    project.symbols.push(symbol('city', 120.37, 80.12, { name: 'Brod' }), symbol('conifer', 130, 90));
    paintCell(project, 120, 70, TerrainCode.Sea);
    expect(JSON.stringify(buildSettlementExport(project), null, 2))
      .toBe(JSON.stringify(buildSettlementExport(project), null, 2));
  });
});
