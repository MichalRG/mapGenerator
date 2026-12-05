import { BiomeCode, TerrainCode } from './catalog';
import {
  isProjectLayerLocked,
  projectHiddenLayers,
  projectLockedLayers,
  setProjectLayerHidden,
  setProjectLayerLocked,
  type MapLayer,
} from './layers';
import { setProjectBorderFrame, setProjectCompassRose } from './map-decorations';
import { createMapProject, type MapProject } from './map-project';
import { PROJECT_FILE_VERSION, parseProjectFile, serializeProject } from './project-file';
import { MAP_THEMES, setProjectTheme, type MapTheme } from './themes';

/**
 * Locked layers in the project file (P1 LAYERS L2, AC24, AC25, AC27): an optional
 * settings.lockedLayers array of layer ids, written only while a layer is locked, as the last settings
 * key after hiddenLayers, in the canonical order. Open accepts any order, normalises it and rejects
 * everything else with located messages. Layer state is set and read only through the layers helpers.
 */

const CANONICAL: MapLayer[] = ['labels', 'symbols', 'paths', 'land', 'water'];
const NOT_ARRAY = 'settings.lockedLayers must be an array';
const NOT_ID = 'must be one of labels, crests, resources, symbols, paths, regions, land, water';
const REPEAT = 'must not repeat a layer';

function baseProject(theme: MapTheme = 'coloured'): MapProject {
  const project = createMapProject({ width: 20, height: 8 });
  project.settings.name = 'Locked';
  project.terrain[3] = TerrainCode.Land;
  project.biome[3] = BiomeCode.Forest;
  setProjectTheme(project, theme);
  return project;
}

function projectLocking(locked: readonly MapLayer[], theme: MapTheme = 'coloured'): MapProject {
  const project = baseProject(theme);
  for (const id of locked) setProjectLayerLocked(project, id, true);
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

describe('serializeProject with locked layers', () => {
  it('writes settings.lockedLayers last, after hiddenLayers, in the canonical order, for every theme', () => {
    for (const theme of MAP_THEMES) {
      const project = projectLocking(['water', 'labels', 'land'], theme);
      setProjectLayerHidden(project, 'symbols', true);
      setProjectBorderFrame(project, true);
      setProjectCompassRose(project, true);
      const settings = settingsOf(fileObject(project));
      const expectedKeys =
        theme === 'coloured'
          ? ['name', 'borderFrame', 'compassRose', 'hiddenLayers', 'lockedLayers']
          : ['name', 'theme', 'borderFrame', 'compassRose', 'hiddenLayers', 'lockedLayers'];
      expect(Object.keys(settings), theme).toEqual(expectedKeys);
      expect(settings['lockedLayers'], theme).toEqual(['labels', 'land', 'water']);
      expect(settings['hiddenLayers'], theme).toEqual(['symbols']);
    }
  });

  it('writes the lock key even when it is the only optional setting', () => {
    const settings = settingsOf(fileObject(projectLocking(['symbols'])));
    expect(Object.keys(settings)).toEqual(['name', 'lockedLayers']);
    expect(settings['lockedLayers']).toEqual(['symbols']);
  });

  it('writes exactly the same text as a project that never locked a layer when every layer is unlocked again', () => {
    for (const theme of MAP_THEMES) {
      const never = baseProject(theme);
      const toggled = projectLocking(CANONICAL, theme);
      // Anchor: the locks were really written before they were removed.
      expect(serializeProject(toggled), theme).toContain('lockedLayers');
      for (const id of CANONICAL) setProjectLayerLocked(toggled, id, false);
      const text = serializeProject(never);
      expect(serializeProject(toggled), theme).toBe(text);
      expect(text, theme).not.toContain('lockedLayers');
    }
  });

  it('keeps hidden-only files byte-identical to a file without any lock state', () => {
    const hiddenOnly = baseProject();
    setProjectLayerHidden(hiddenOnly, 'paths', true);
    const withLockCycle = baseProject();
    setProjectLayerHidden(withLockCycle, 'paths', true);
    setProjectLayerLocked(withLockCycle, 'land', true);
    expect(serializeProject(withLockCycle)).not.toBe(serializeProject(hiddenOnly));
    setProjectLayerLocked(withLockCycle, 'land', false);
    expect(serializeProject(withLockCycle)).toBe(serializeProject(hiddenOnly));
  });

  it('keeps the format and version 3 with layers locked', () => {
    const file = fileObject(projectLocking(['labels', 'water']));
    expect(PROJECT_FILE_VERSION).toBe(3);
    expect(file['version']).toBe(3);
    expect(Object.keys(file)).toEqual([
      'format', 'version', 'width', 'height', 'cellSize', 'columns', 'rows',
      'terrain', 'biome', 'symbols', 'paths', 'labels', 'regions', 'settings',
    ]);
    expect(settingsOf(file)['lockedLayers']).toEqual(['labels', 'water']);
  });
});

describe('parseProjectFile with locked layers', () => {
  it('opens a file without the key with every layer unlocked and settings exactly as before', () => {
    const project = parsed(withSettings({ name: 'Old file' }));
    expect(projectLockedLayers(project)).toEqual([]);
    expect(project.settings).toEqual({ name: 'Old file' });
  });

  it('opens a file that locks some layers, keeping the other settings', () => {
    const project = parsed(
      withSettings({
        name: 'x',
        theme: 'parchment',
        borderFrame: true,
        compassRose: true,
        hiddenLayers: ['paths'],
        lockedLayers: ['symbols', 'water'],
      }),
    );
    expect(projectLockedLayers(project)).toEqual(['symbols', 'water']);
    expect(isProjectLayerLocked(project, 'symbols')).toBe(true);
    expect(projectHiddenLayers(project)).toEqual(['paths']);
    expect(project.settings).toMatchObject({ name: 'x', theme: 'parchment', borderFrame: true, compassRose: true });
  });

  it('accepts an explicit empty array as nothing locked and drops the key from the opened settings', () => {
    const project = parsed(withSettings({ name: 'x', lockedLayers: [] }));
    expect(projectLockedLayers(project)).toEqual([]);
    expect(project.settings).toEqual({ name: 'x' });
    expect(serializeProject(project)).not.toContain('lockedLayers');
  });

  it('accepts the locked ids in any order and normalises them to the canonical order', () => {
    const project = parsed(withSettings({ name: 'x', lockedLayers: ['water', 'paths', 'labels'] }));
    expect(projectLockedLayers(project)).toEqual(['labels', 'paths', 'water']);
    expect(settingsOf(fileObject(project))['lockedLayers']).toEqual(['labels', 'paths', 'water']);
  });

  it('accepts the lock key next to the other optional settings in any file order', () => {
    const project = parsed(
      withSettings({ lockedLayers: ['land'], hiddenLayers: ['water'], compassRose: true, borderFrame: true, theme: 'monochrome', name: 'x' }),
    );
    expect(projectLockedLayers(project)).toEqual(['land']);
    expect(projectHiddenLayers(project)).toEqual(['water']);
    expect(project.settings.name).toBe('x');
  });

  it('rejects a lock value that is not an array with the located message', () => {
    const values: unknown[] = ['land', '', 'labels,land', 1, 0, true, false, null, {}, { 0: 'land', length: 1 }];
    for (const value of values) {
      expect(rejected(withSettings({ name: 'x', lockedLayers: value })), JSON.stringify(value)).toContain(NOT_ARRAY);
    }
  });

  it('rejects a lock entry that is not a layer id, naming its index', () => {
    const bad: unknown[] = ['moon', 'Land', 'LABELS', ' land', '', '__proto__', 'toString', 'constructor', 'overlay', 3, null, true, {}, ['land']];
    for (const value of bad) {
      const message = rejected(withSettings({ name: 'x', lockedLayers: ['labels', value] }));
      expect(message, JSON.stringify(value)).toContain(`settings.lockedLayers[1] ${NOT_ID}`);
    }
    expect(rejected(withSettings({ name: 'x', lockedLayers: ['nope'] }))).toContain(`settings.lockedLayers[0] ${NOT_ID}`);
  });

  it('rejects a repeated locked id, naming the index of the repeat', () => {
    expect(rejected(withSettings({ name: 'x', lockedLayers: ['land', 'land'] }))).toContain(`settings.lockedLayers[1] ${REPEAT}`);
    expect(rejected(withSettings({ name: 'x', lockedLayers: ['water', 'labels', 'water'] }))).toContain(
      `settings.lockedLayers[2] ${REPEAT}`,
    );
  });

  it('checks the hidden layers before the locked layers', () => {
    const message = rejected(withSettings({ name: 'x', hiddenLayers: 'land', lockedLayers: 'land' }));
    expect(message).toContain('settings.hiddenLayers must be an array');
    expect(message).not.toContain(NOT_ARRAY);
  });

  it('still rejects any other settings key, even next to valid locked layers', () => {
    expect(projectLockedLayers(parsed(withSettings({ name: 'x', lockedLayers: ['land'] })))).toEqual(['land']);
    expect(rejected(withSettings({ name: 'x', lockedLayers: ['land'], mood: 'grim' }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', lockedlayers: ['land'] }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', locked: ['land'] }))).toContain('unknown key');
  });

  it('does not take a lock list from Object.prototype when the file has none', () => {
    const proto = Object.prototype as unknown as { lockedLayers?: unknown };
    proto.lockedLayers = ['land', 'water'];
    try {
      expect(projectLockedLayers(parsed(withSettings({ name: 'x', lockedLayers: ['paths'] })))).toEqual(['paths']);
      const project = parsed(withSettings({ name: 'x' }));
      expect(Object.keys(project.settings)).toEqual(['name']);
      expect(projectLockedLayers(project)).toEqual([]);
    } finally {
      delete proto.lockedLayers;
    }
  });
});

describe('round trip of locked layers', () => {
  it('keeps lockedLayers and hiddenLayers both unchanged, for every theme', () => {
    for (const theme of MAP_THEMES) {
      const source = projectLocking(['land', 'labels'], theme);
      setProjectLayerHidden(source, 'symbols', true);
      const text = serializeProject(source);
      const reopened = parsed(text);
      expect(projectLockedLayers(reopened), theme).toEqual(['labels', 'land']);
      expect(projectHiddenLayers(reopened), theme).toEqual(['symbols']);
      expect(serializeProject(reopened), theme).toBe(text);
    }
  });
});
