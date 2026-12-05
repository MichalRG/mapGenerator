import { BiomeCode, TerrainCode } from './catalog';
import { MAP_LAYERS, projectHiddenLayers, setProjectLayerHidden, type MapLayer } from './layers';
import { setProjectBorderFrame, setProjectCompassRose } from './map-decorations';
import { createMapProject, type MapProject } from './map-project';
import { PROJECT_FILE_FORMAT, PROJECT_FILE_VERSION, parseProjectFile, serializeProject } from './project-file';
import { MAP_THEMES, setProjectTheme, type MapTheme } from './themes';

/**
 * Hidden layers in the project file (P1 LAYERS L1): an optional settings.hiddenLayers array of layer
 * ids, written only when at least one layer is hidden, after name, theme, borderFrame and compassRose,
 * in the canonical top-to-bottom order. Open accepts any order, normalises it, and rejects everything
 * else with located messages. Layer state is set and read only through the layers helpers.
 */

const KEY_ORDER = [
  'format',
  'version',
  'width',
  'height',
  'cellSize',
  'columns',
  'rows',
  'terrain',
  'biome',
  'symbols',
  'paths',
  'labels',
  'regions',
  'settings',
];

const CANONICAL: MapLayer[] = ['labels', 'symbols', 'paths', 'land', 'water'];
const NOT_ARRAY = 'settings.hiddenLayers must be an array';
const NOT_ID = 'must be one of labels, crests, resources, symbols, paths, regions, land, water';
const REPEAT = 'must not repeat a layer';

function baseProject(theme: MapTheme = 'coloured'): MapProject {
  const project = createMapProject({ width: 20, height: 8 });
  project.settings.name = 'Layered';
  project.terrain[3] = TerrainCode.Land;
  project.biome[3] = BiomeCode.Forest;
  setProjectTheme(project, theme);
  return project;
}

function projectHiding(hidden: readonly MapLayer[], theme: MapTheme = 'coloured'): MapProject {
  const project = baseProject(theme);
  for (const id of hidden) setProjectLayerHidden(project, id, true);
  return project;
}

function fileObject(project: MapProject): Record<string, unknown> {
  return JSON.parse(serializeProject(project)) as Record<string, unknown>;
}

function settingsOf(file: Record<string, unknown>): Record<string, unknown> {
  return file['settings'] as Record<string, unknown>;
}

/** The text of a valid file whose settings object is replaced. */
function withSettings(settings: unknown): string {
  return JSON.stringify({ ...fileObject(baseProject()), settings });
}

function parsed(text: string): MapProject {
  const result = parseProjectFile(text);
  if (!result.ok) throw new Error(`expected the file to open, but: ${result.error}`);
  return result.project;
}

function rejected(text: string): string {
  const result = parseProjectFile(text);
  if (result.ok) throw new Error('expected the file to be rejected');
  return result.error;
}

describe('serializeProject with hidden layers', () => {
  it('writes settings.hiddenLayers after the compass rose, in the canonical order, for every theme', () => {
    for (const theme of MAP_THEMES) {
      const project = projectHiding(['water', 'labels', 'land'], theme);
      setProjectBorderFrame(project, true);
      setProjectCompassRose(project, true);
      const settings = settingsOf(fileObject(project));
      const expectedKeys = theme === 'coloured'
        ? ['name', 'borderFrame', 'compassRose', 'hiddenLayers']
        : ['name', 'theme', 'borderFrame', 'compassRose', 'hiddenLayers'];
      expect(Object.keys(settings), theme).toEqual(expectedKeys);
      expect(settings['hiddenLayers'], theme).toEqual(['labels', 'land', 'water']);
    }
  });

  it('writes the key even when it is the only optional setting', () => {
    const settings = settingsOf(fileObject(projectHiding(['symbols'])));
    expect(Object.keys(settings)).toEqual(['name', 'hiddenLayers']);
    expect(settings['hiddenLayers']).toEqual(['symbols']);
  });

  it('writes exactly the same text as a project that never hid a layer when every layer is visible', () => {
    for (const theme of MAP_THEMES) {
      const never = baseProject(theme);
      const toggled = projectHiding(['labels', 'symbols', 'paths', 'land', 'water'], theme);
      for (const id of CANONICAL) setProjectLayerHidden(toggled, id, false);
      const text = serializeProject(never);
      expect(serializeProject(toggled), theme).toBe(text);
      expect(text, theme).not.toContain('hiddenLayers');
    }
  });

  it('keeps the top-level keys, their order, the format and version 3 with layers hidden', () => {
    const file = fileObject(projectHiding(['labels', 'water']));
    expect(Object.keys(file)).toEqual(KEY_ORDER);
    expect(file['format']).toBe(PROJECT_FILE_FORMAT);
    expect(file['version']).toBe(PROJECT_FILE_VERSION);
    expect(PROJECT_FILE_VERSION).toBe(3);
    expect(settingsOf(file)['hiddenLayers']).toEqual(['labels', 'water']);
  });
});

describe('parseProjectFile with hidden layers', () => {
  it('opens a file without the key with every layer visible and settings exactly as before', () => {
    const project = parsed(withSettings({ name: 'Old file' }));
    expect(projectHiddenLayers(project)).toEqual([]);
    expect(Object.keys(project.settings)).toEqual(['name']);
    expect(project.settings).toEqual({ name: 'Old file' });
  });

  it('opens a file that hides some layers, keeping the other settings', () => {
    const project = parsed(
      withSettings({ name: 'x', theme: 'parchment', borderFrame: true, compassRose: true, hiddenLayers: ['symbols', 'water'] }),
    );
    expect(projectHiddenLayers(project)).toEqual(['symbols', 'water']);
    expect(project.settings).toMatchObject({ name: 'x', theme: 'parchment', borderFrame: true, compassRose: true });
  });

  it('accepts an empty array as all visible and drops the key from the opened settings', () => {
    const project = parsed(withSettings({ name: 'x', hiddenLayers: [] }));
    expect(projectHiddenLayers(project)).toEqual([]);
    expect(Object.keys(project.settings)).toEqual(['name']);
    expect(project.settings).toEqual({ name: 'x' });
  });

  it('accepts the ids in any order and normalises them to the canonical order', () => {
    const project = parsed(withSettings({ name: 'x', hiddenLayers: ['water', 'paths', 'labels'] }));
    expect(projectHiddenLayers(project)).toEqual(['labels', 'paths', 'water']);
    expect(settingsOf(fileObject(project))['hiddenLayers']).toEqual(['labels', 'paths', 'water']);
  });

  it('accepts the key next to the other optional settings in any file order', () => {
    const project = parsed(
      withSettings({ hiddenLayers: ['land'], compassRose: true, borderFrame: true, theme: 'monochrome', name: 'x' }),
    );
    expect(projectHiddenLayers(project)).toEqual(['land']);
    expect(project.settings.name).toBe('x');
  });

  it('rejects a value that is not an array with the located message', () => {
    const values: unknown[] = ['land', '', 'labels,land', 1, 0, true, false, null, {}, { 0: 'land', length: 1 }];
    for (const value of values) {
      expect(rejected(withSettings({ name: 'x', hiddenLayers: value })), JSON.stringify(value)).toContain(NOT_ARRAY);
    }
  });

  it('rejects an entry that is not a layer id, naming its index', () => {
    const bad: unknown[] = ['moon', 'Land', 'LABELS', ' land', '', '__proto__', 'toString', 'constructor', 'overlay', 3, null, true, {}, ['land']];
    for (const value of bad) {
      const message = rejected(withSettings({ name: 'x', hiddenLayers: ['labels', value] }));
      expect(message, JSON.stringify(value)).toContain(`settings.hiddenLayers[1] ${NOT_ID}`);
    }
    expect(rejected(withSettings({ name: 'x', hiddenLayers: ['nope'] }))).toContain(`settings.hiddenLayers[0] ${NOT_ID}`);
  });

  it('rejects a repeated id, naming the index of the repeat', () => {
    expect(rejected(withSettings({ name: 'x', hiddenLayers: ['land', 'land'] }))).toContain(`settings.hiddenLayers[1] ${REPEAT}`);
    expect(rejected(withSettings({ name: 'x', hiddenLayers: ['water', 'labels', 'water'] }))).toContain(
      `settings.hiddenLayers[2] ${REPEAT}`,
    );
  });

  it('checks the compass rose before the hidden layers', () => {
    const message = rejected(withSettings({ name: 'x', compassRose: 'yes', hiddenLayers: 'land' }));
    expect(message).toContain('settings.compassRose must be a boolean');
    expect(message).not.toContain(NOT_ARRAY);
  });

  it('still rejects any other settings key, even next to valid hidden layers', () => {
    expect(projectHiddenLayers(parsed(withSettings({ name: 'x', hiddenLayers: ['land'] })))).toEqual(['land']);
    expect(rejected(withSettings({ name: 'x', hiddenLayers: ['land'], mood: 'grim' }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', hiddenlayers: ['land'] }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', hidden: ['land'] }))).toContain('unknown key');
  });

  it('does not take a hidden list from Object.prototype when the file has none', () => {
    const proto = Object.prototype as unknown as { hiddenLayers?: unknown };
    proto.hiddenLayers = ['land', 'water'];
    try {
      expect(projectHiddenLayers(parsed(withSettings({ name: 'x', hiddenLayers: ['paths'] })))).toEqual(['paths']);
      const project = parsed(withSettings({ name: 'x' }));
      expect(Object.keys(project.settings)).toEqual(['name']);
      expect(projectHiddenLayers(project)).toEqual([]);
    } finally {
      delete proto.hiddenLayers;
    }
  });
});

describe('hidden layers round trip', () => {
  it('keeps every combination of hidden layers, and saving the opened file gives the same bytes', () => {
    const count = 1 << MAP_LAYERS.length;
    for (let mask = 0; mask < count; mask++) {
      const hidden = MAP_LAYERS.filter((_id: string, i: number) => (mask & (1 << i)) !== 0);
      const source = projectHiding(hidden, mask % 2 === 0 ? 'coloured' : 'parchment');
      const text = serializeProject(source);
      const project = parsed(text);
      expect(projectHiddenLayers(project), `mask ${mask}`).toEqual(hidden);
      expect(project.settings, `mask ${mask}`).toEqual(source.settings);
      expect(serializeProject(project), `mask ${mask}`).toBe(text);
    }
  });
});
