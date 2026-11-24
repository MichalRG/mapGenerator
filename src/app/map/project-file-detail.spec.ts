import { encodeBase64 } from './base64';
import type { DetailOf } from './detail-provenance';
import { createMapProject, CELL_SIZE, MAX_MAP_DIMENSION, type MapProject } from './map-project';
import { MAX_SEED, MIN_SEED } from './generation-options';
import { parseProjectFile, serializeProject, MAX_PROJECT_NAME_LENGTH } from './project-file';

interface DetailFileFixture {
  format: string;
  version: number;
  width: number;
  height: number;
  cellSize: number;
  columns: number;
  rows: number;
  terrain: string;
  biome: string;
  symbols: Record<string, unknown>[];
  paths: Record<string, unknown>[];
  labels: Record<string, unknown>[];
  regions?: Record<string, unknown>[];
  settings: Record<string, unknown>;
}

function provenance(): DetailOf {
  return { parentTitle: 'Northreach', x: 12, y: 34, width: 64, height: 64, scale: 2 };
}

function detailFile(version = 4): DetailFileFixture {
  const width = 128, height = 128;
  const columns = Math.ceil(width / CELL_SIZE), rows = Math.ceil(height / CELL_SIZE);
  const raster = encodeBase64(new Uint8Array(columns * rows));
  return {
    format: 'fantasy-map-generator/project', version, width, height, cellSize: CELL_SIZE, columns, rows,
    terrain: raster, biome: raster, symbols: [], paths: [], labels: [],
    ...(version >= 3 ? { regions: [] } : {}),
    settings: version === 4 ? { name: 'Amber Coast', detailOf: provenance(), detailSeed: 12345 } : { name: 'Old world' },
  };
}

function opened(file: DetailFileFixture): MapProject {
  const result = parseProjectFile(JSON.stringify(file));
  if (!result.ok) throw new Error(`DT1 rejected fixture: ${result.error}`);
  return result.project;
}

function rejected(file: DetailFileFixture): string {
  const result = parseProjectFile(JSON.stringify(file));
  if (result.ok) throw new Error('DT1 accepted invalid file');
  return result.error;
}

describe('DT1 strict detail file compatibility', () => {
  it('DT1 round-trips v4 immediate-parent provenance seed and bounded editable geometry', () => {
    const file = detailFile();
    file.paths.push({ kind: 'road', width: 4, points: [{ x: 0, y: 20 }, { x: 128, y: 20 }], geometry: 'linear' });
    file.regions!.push({
      kind: 'kingdom', color: 'gold', borderStyle: 'dashed', name: 'Amber Kingdom', description: 'Coastal kingdom',
      points: [
        { x: 0, y: 0 }, { x: 128, y: 0 }, { x: 128, y: 128 }, { x: 0, y: 128 },
        { x: 40, y: 40 }, { x: 80, y: 40 }, { x: 80, y: 80 }, { x: 40, y: 80 },
      ], ringStarts: [0, 4],
    });
    const project = opened(file);
    expect(project.version).toBe(1);
    expect(project.paths[0]).toMatchObject({ geometry: 'linear' });
    expect(project.regions[0]).toMatchObject({ ringStarts: [0, 4], description: 'Coastal kingdom' });
    const written = JSON.parse(serializeProject(project)) as DetailFileFixture;
    expect(written.version).toBe(4);
    expect(written.settings['detailOf']).toEqual(provenance());
    expect(written.settings['detailSeed']).toBe(12345);
    expect(Object.keys(written.settings).slice(-2)).toEqual(['detailOf', 'detailSeed']);
    expect(opened(written).paths).toEqual(project.paths);
    expect(opened(written).regions).toEqual(project.regions);
    expect(serializeProject(opened(written))).toBe(serializeProject(project));
  });

  it('DT1 opens independent v1 v2 and v3 files without inventing provenance and normalizes plain v4 to v3', () => {
    for (const version of [1, 2, 3, 4]) {
      const file = detailFile(version);
      file.settings = { name: 'Old world' };
      const project = opened(file);
      expect(project.settings.name).toBe('Old world');
      expect(Object.hasOwn(project.settings, 'detailOf')).toBe(false);
      expect(Object.hasOwn(project.settings, 'detailSeed')).toBe(false);
      const written = JSON.parse(serializeProject(project)) as DetailFileFixture;
      expect(written.version).toBe(3);
      expect(written.settings).toEqual({ name: 'Old world' });
    }
    const ordinary = createMapProject({ width: 128, height: 128 });
    expect((JSON.parse(serializeProject(ordinary)) as DetailFileFixture).version).toBe(3);
  });

  it('DT1 rejects malformed provenance and invalid seeds with located diagnostics', () => {
    const invalidFields = [
      { field: 'parentTitle', values: [null, '', ' ', 'x'.repeat(MAX_PROJECT_NAME_LENGTH + 1)] },
      { field: 'x', values: [-1, 0.5, '0', MAX_MAP_DIMENSION] },
      { field: 'y', values: [-1, 0.5, null, MAX_MAP_DIMENSION] },
      { field: 'width', values: [63, 64.5, '64', 65] },
      { field: 'height', values: [63, 64.5, null, 65] },
      { field: 'scale', values: [1, 3, '2'] },
    ];
    for (const { field, values } of invalidFields) {
      for (const value of values) {
        const file = detailFile();
        file.settings['detailOf'] = { ...provenance(), [field]: value };
        expect(rejected(file)).toContain(`settings.detailOf.${field}`);
      }
      const file = detailFile();
      const incomplete: Record<string, unknown> = { ...provenance() };
      delete incomplete[field];
      file.settings['detailOf'] = incomplete;
      expect(rejected(file)).toContain(`settings.detailOf.${field}`);
    }
    for (const seed of [MIN_SEED - 1, MAX_SEED + 1, 0.5, '12345', null]) {
      const file = detailFile();
      file.settings['detailSeed'] = seed;
      expect(rejected(file)).toContain('settings.detailSeed');
    }
    const unknown = detailFile();
    unknown.settings['detailOf'] = { ...provenance(), extra: true };
    expect(rejected(unknown)).toContain('settings.detailOf');
    expect(rejected(unknown)).toContain('extra');
    const badObject = detailFile();
    badObject.settings['detailOf'] = [];
    expect(rejected(badObject)).toContain('settings.detailOf');
    for (const seed of [MIN_SEED, MAX_SEED]) {
      const file = detailFile();
      file.settings['detailSeed'] = seed;
      expect(opened(file).settings).toMatchObject({ detailSeed: seed });
    }
  });

  it('DT1 version-gates detail fields and rejects orphan seeds invalid rings and unknown geometry', () => {
    for (const version of [1, 2, 3]) {
      const file = detailFile(version);
      file.settings['detailOf'] = provenance();
      expect(rejected(file)).toContain('detailOf');
    }
    const orphan = detailFile();
    delete orphan.settings['detailOf'];
    expect(rejected(orphan)).toContain('detailOf');
    for (const ringStarts of [[1], [0, 2], [0, 4, 4], [0, 9], '0']) {
      const file = detailFile();
      file.regions!.push({
        kind: 'region', color: 'gold', borderStyle: 'solid',
        points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
        ringStarts,
      });
      expect(rejected(file)).toContain('regions[0].ringStarts');
    }
    const path = detailFile();
    path.paths.push({ kind: 'road', width: 4, points: [{ x: 0, y: 0 }, { x: 20, y: 20 }], geometry: 'spline' });
    expect(rejected(path)).toContain('paths[0].geometry');
    const extra = detailFile();
    extra.settings['detailUnexpected'] = true;
    expect(rejected(extra)).toContain('detailUnexpected');
    const orphanGeometry = detailFile();
    delete orphanGeometry.settings['detailOf'];
    delete orphanGeometry.settings['detailSeed'];
    orphanGeometry.paths.push({ kind: 'road', width: 4, points: [{ x: 0, y: 0 }, { x: 20, y: 20 }], geometry: 'linear' });
    orphanGeometry.regions!.push({
      kind: 'region', color: 'gold', borderStyle: 'solid', ringStarts: [0],
      points: [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 128, y: 128 }, { x: 0, y: 128 }],
    });
    expect(rejected(orphanGeometry)).toContain('detailOf');
  });
});
