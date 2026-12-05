import { createMapProject, type MapProject } from './map-project';
import { MAX_PROJECT_FILE_BYTES, parseProjectFile, serializeProject } from './project-file';
import {
  isDefaultLayerOrder, isLayerOrder, itemDrawSteps, layerListOrder,
  moveLayerInOrder, projectLayerOrder, setProjectLayerOrder,
} from './layer-order';
import { MAX_NOTE_DESCRIPTION_LENGTH, MAX_NOTE_NAME_LENGTH } from './place-notes';
import { MAX_REGIONS, MAX_REGION_POINTS, MIN_REGION_POINTS, type PlacedRegion } from './regions';

interface RegionFileFixture {
  [key: string]: unknown;
  version: number;
  settings: Record<string, unknown>;
}

function region(): PlacedRegion {
  return {
    kind: 'kingdom', color: 'violet', borderStyle: 'dashed',
    points: [{ x: 0, y: 0 }, { x: 64, y: 0 }, { x: 64, y: 48 }, { x: 0, y: 48 }],
    name: 'North Realm', description: 'First\nSecond',
  };
}

const regionsOf = (project: MapProject): PlacedRegion[] =>
  (project as unknown as { regions: PlacedRegion[] }).regions;

function legacy(version: 1 | 2): RegionFileFixture {
  return {
    format: 'fantasy-map-generator/project', version,
    width: 4, height: 4, cellSize: 4, columns: 1, rows: 1,
    terrain: 'AA==', biome: 'AA==',
    symbols: [{ kind: 'castle', x: 2, y: 2, scale: 1, ...(version === 2 ? { name: 'Old Keep' } : {}) }],
    paths: [], labels: [],
    settings: { name: 'Old Realm', layerOrder: ['paths', 'symbols', 'labels'], ...(version === 2 ? { description: 'Old lore' } : {}) },
  };
}

function accepted(file: unknown): MapProject {
  const result = parseProjectFile(typeof file === 'string' ? file : JSON.stringify(file));
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

function v3(): RegionFileFixture {
  const project = createMapProject({ width: 64, height: 48 });
  Object.assign(project, { regions: [region()] });
  const file = JSON.parse(serializeProject(project)) as RegionFileFixture;
  expect(file.version).toBe(3);
  expect(file['regions']).toEqual([region()]);
  return file;
}

describe('M2 region file and runtime order contracts', () => {
  it('M2 writes version three and round-trips region geometry style notes and layer settings', () => {
    const project = createMapProject({ width: 64, height: 48 });
    const other = { ...region(), kind: 'province', color: 'berry', name: 'Inner Province' } as PlacedRegion;
    Object.assign(project, { regions: [region(), other] });
    Object.assign(project.settings, {
      hiddenLayers: ['regions'], lockedLayers: ['regions'],
      layerOrder: ['regions', 'labels', 'symbols', 'paths'],
    });
    const text = serializeProject(project);
    const file = JSON.parse(text) as RegionFileFixture;
    expect(file.version).toBe(3);
    const keys = Object.keys(file);
    expect(keys.indexOf('regions')).toBe(keys.indexOf('labels') + 1);
    expect(keys.indexOf('settings')).toBe(keys.indexOf('regions') + 1);
    const loaded = accepted(text);
    expect(loaded.version).toBe(1);
    expect(regionsOf(loaded)).toEqual(regionsOf(project));
    expect(loaded.settings).toEqual(project.settings);
    expect(serializeProject(loaded)).toBe(text);
    regionsOf(loaded)[0].points[0].x = 1;
    expect(regionsOf(project)[0].points[0].x).toBe(0);
    const empty = JSON.parse(serializeProject(createMapProject({ width: 4, height: 4 }))) as RegionFileFixture;
    expect(empty['regions']).toEqual([]);
  });

  it('M2 opens genuine legacy shapes without regions and upgrades them on Save', () => {
    for (const version of [1, 2] as const) {
      const file = legacy(version);
      const project = accepted(file);
      expect(regionsOf(project)).toEqual([]);
      expect(project.settings.name).toBe('Old Realm');
      expect(project.symbols[0].kind).toBe('castle');
      expect(project.symbols[0].name).toBe(version === 2 ? 'Old Keep' : undefined);
      expect(projectLayerOrder(project)).toEqual(['paths', 'crests', 'resources', 'symbols', 'labels', 'regions']);
      const saved = JSON.parse(serializeProject(project)) as RegionFileFixture;
      expect(saved.version).toBe(3);
      expect(saved['regions']).toEqual([]);
      delete file.settings['layerOrder'];
      expect(projectLayerOrder(accepted(file))).toEqual(['labels', 'crests', 'resources', 'symbols', 'paths', 'regions']);
      file['regions'] = [];
      expect(parseProjectFile(JSON.stringify(file)).ok).toBe(false);
      delete file['regions'];
      file.settings['hiddenLayers'] = ['regions'];
      expect(parseProjectFile(JSON.stringify(file)).ok).toBe(false);
    }
  });

  it('rejects a version 2 file that names the Resources layer, like Regions', () => {
    const file = legacy(2);
    file.settings['hiddenLayers'] = ['resources'];
    const result = parseProjectFile(JSON.stringify(file));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('settings.hiddenLayers[0] must be one of labels, symbols, paths, land, water');
  });

  it('M2 accepts legacy runtime orders as explicit bottom-Regions orders without using Open', () => {
    const legacyOrder = ['paths', 'symbols', 'labels'];
    // Read with Regions at the bottom, Resources directly above Symbols and Crests above Resources.
    const explicit = ['paths', 'crests', 'resources', 'symbols', 'labels', 'regions'];
    const oldProject = createMapProject({ width: 4, height: 4 });
    const newProject = createMapProject({ width: 4, height: 4 });
    setProjectLayerOrder(oldProject, legacyOrder);
    setProjectLayerOrder(newProject, explicit);
    expect(isLayerOrder(legacyOrder)).toBe(true);
    expect(projectLayerOrder(oldProject)).toEqual(explicit);
    expect(projectLayerOrder(oldProject)).toEqual(projectLayerOrder(newProject));
    expect(layerListOrder(legacyOrder)).toEqual([...explicit, 'land', 'water']);
    expect(itemDrawSteps(legacyOrder)).toEqual(['regions', 'margin', 'labels', 'symbols', 'resources', 'crests', 'compass', 'paths']);
    expect(itemDrawSteps(legacyOrder)).toEqual(itemDrawSteps(explicit));
    const move = moveLayerInOrder as unknown as (order: unknown, layer: unknown, direction: unknown) => string[] | null;
    expect(move(legacyOrder, 'regions', 'up')).toEqual(['paths', 'crests', 'resources', 'symbols', 'regions', 'labels']);
    expect(move(legacyOrder, 'regions', 'up')).toEqual(move(explicit, 'regions', 'up'));
    expect(isDefaultLayerOrder(['labels', 'symbols', 'paths'])).toBe(true);
    Object.assign(oldProject.settings, { layerOrder: legacyOrder });
    expect(projectLayerOrder(oldProject)).toEqual(explicit);
    expect(legacyOrder).toEqual(['paths', 'symbols', 'labels']);
    const positioned = ['paths', 'regions', 'symbols', 'labels'];
    expect(layerListOrder(positioned)).toEqual(['paths', 'regions', 'crests', 'resources', 'symbols', 'labels', 'land', 'water']);
    expect(itemDrawSteps(positioned)).toEqual(['margin', 'labels', 'symbols', 'resources', 'crests', 'regions', 'compass', 'paths']);
  });

  it('M2 rejects malformed region files with located errors and retains aggregate size limits', () => {
    const file = v3();
    const invalid: Array<{ value: unknown; at: string }> = [
      { value: null, at: 'regions' },
      { value: Array.from({ length: MAX_REGIONS + 1 }, region), at: 'regions' },
      { value: [null], at: 'regions[0]' },
      { value: [{ ...region(), extra: true }], at: 'regions[0]' },
      ...['kind', 'color', 'borderStyle'].map((field) => ({ value: [{ ...region(), [field]: '__proto__' }], at: `regions[0].${field}` })),
      { value: [{ ...region(), points: region().points.slice(0, MIN_REGION_POINTS - 1) }], at: 'regions[0].points' },
      { value: [{ ...region(), points: Array.from({ length: MAX_REGION_POINTS + 1 }, () => ({ x: 2, y: 2 })) }], at: 'regions[0].points' },
      { value: [{ ...region(), points: [null, ...region().points.slice(1)] }], at: 'regions[0].points[0]' },
      { value: [{ ...region(), points: [{ x: 2, y: 2, extra: true }, ...region().points.slice(1)] }], at: 'regions[0].points[0]' },
      ...[-1, 65, null, '2'].map((x) => ({ value: [{ ...region(), points: [{ x, y: 2 }, ...region().points.slice(1)] }], at: 'regions[0].points[0].x' })),
      { value: [{ ...region(), name: 'x'.repeat(MAX_NOTE_NAME_LENGTH + 1) }], at: 'regions[0].name' },
      { value: [{ ...region(), name: 'two\nlines' }], at: 'regions[0].name' },
      { value: [{ ...region(), description: 'x'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1) }], at: 'regions[0].description' },
    ];
    for (const row of invalid) {
      const result = parseProjectFile(JSON.stringify({ ...file, regions: row.value }));
      if (result.ok) throw new Error(`Accepted invalid ${row.at}`);
      expect(result.error.startsWith(row.at), row.at).toBe(true);
    }
    const nonfinite = JSON.stringify(file).replace('"x":0', '"x":1e999');
    const refused = parseProjectFile(nonfinite);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error).toContain('regions[0].points[0].x');
    for (const layerOrder of [[], ['labels', 'labels', 'paths', 'regions'], ['labels', 'symbols', 'paths', 'moon']]) {
      expect(parseProjectFile(JSON.stringify({ ...file, settings: { ...file.settings, layerOrder } })).ok).toBe(false);
    }
    expect(parseProjectFile(' '.repeat(MAX_PROJECT_FILE_BYTES + 1)).ok).toBe(false);
  });
});
