import { BiomeCode, TerrainCode } from './catalog';
import {
  projectBorderFrame,
  projectCompassRose,
  setProjectBorderFrame,
  setProjectCompassRose,
} from './map-decorations';
import { createMapProject, type MapProject } from './map-project';
import { PROJECT_FILE_FORMAT, PROJECT_FILE_VERSION, parseProjectFile, serializeProject } from './project-file';
import { MAP_THEMES, projectTheme, setProjectTheme, type MapTheme } from './themes';

/**
 * The map decorations in the project file (P1 THEME T3): optional settings.borderFrame and
 * settings.compassRose, written only as true after name and theme, validated strictly on Open, with an
 * explicit false accepted and dropped. Decoration helpers are the only way these specs set or read them.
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

const FRAME_ERROR = 'settings.borderFrame must be a boolean';
const COMPASS_ERROR = 'settings.compassRose must be a boolean';

it('round-trips separate frame colours and ornaments while the frame is hidden', () => {
  const project = parsed(withSettings({ name: 'x', borderFrame: false, borderFrameStyle: 'inlaid',
    borderFrameOptions: { outer: '#5E653D', inner: '#685639', margin: '#d7ccaa', ornamentColor: '#685e42', ornament: 'knotwork' },
  }));
  expect(project.settings.borderFrameOptions).toEqual({
    outer: '#5e653d', inner: '#685639', margin: '#d7ccaa', ornamentColor: '#685e42', ornament: 'knotwork',
  });
  expect(parsed(serializeProject(project)).settings).toEqual(project.settings);
  expect(rejected(withSettings({ name: 'x', borderFrameOptions: { outer: '#bad' } }))).toContain('six-digit RGB');
  expect(rejected(withSettings({ name: 'x', borderFrameOptions: { ornament: 'lace' } }))).toContain('ornament is unknown');
  expect(rejected(withSettings({ name: 'x', borderFrameOptions: { shape: 'triangle' } }))).toContain('shape is unknown');
  expect(rejected(withSettings({ name: 'x', borderFrameOptions: { cornerDepth: 20 } }))).toContain('cornerDepth is out of range');
  expect(rejected(withSettings({ name: 'x', borderFrameOptions: { other: '#aabbcc' } }))).toContain('unknown key');
});

function projectWith(theme: MapTheme, frame: boolean, compass: boolean): MapProject {
  const project = createMapProject({ width: 20, height: 8 });
  project.settings.name = 'Decorated';
  project.terrain[3] = TerrainCode.Land;
  project.biome[3] = BiomeCode.Forest;
  setProjectTheme(project, theme);
  setProjectBorderFrame(project, frame);
  setProjectCompassRose(project, compass);
  return project;
}

function fileObject(theme: MapTheme, frame: boolean, compass: boolean): Record<string, unknown> {
  return JSON.parse(serializeProject(projectWith(theme, frame, compass))) as Record<string, unknown>;
}

function settingsOf(file: Record<string, unknown>): Record<string, unknown> {
  return file['settings'] as Record<string, unknown>;
}

/** The text of a valid file whose settings object is replaced. */
function withSettings(settings: unknown): string {
  return JSON.stringify({ ...fileObject('coloured', false, false), settings });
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

describe('serializeProject with map decorations', () => {
  it('writes the same text as a project that never had a decoration when both are off', () => {
    for (const theme of MAP_THEMES) {
      const never = createMapProject({ width: 20, height: 8 });
      never.settings.name = 'Decorated';
      never.terrain[3] = TerrainCode.Land;
      never.biome[3] = BiomeCode.Forest;
      setProjectTheme(never, theme);
      const toggled = projectWith(theme, true, true);
      setProjectBorderFrame(toggled, false);
      setProjectCompassRose(toggled, false);
      const text = serializeProject(never);
      expect(serializeProject(toggled), theme).toBe(text);
      expect(text, theme).not.toContain('borderFrame');
      expect(text, theme).not.toContain('compassRose');
    }
  });

  it('keeps settings keys exactly [name] or [name, theme] when both are off', () => {
    expect(Object.keys(settingsOf(fileObject('coloured', false, false)))).toEqual(['name']);
    for (const theme of ['parchment', 'monochrome'] as const) {
      expect(Object.keys(settingsOf(fileObject(theme, false, false))), theme).toEqual(['name', 'theme']);
    }
  });

  it('writes borderFrame as true after the name for Coloured, and compassRose the same way', () => {
    const frame = settingsOf(fileObject('coloured', true, false));
    expect(Object.keys(frame)).toEqual(['name', 'borderFrame']);
    expect(frame['borderFrame']).toBe(true);
    const compass = settingsOf(fileObject('coloured', false, true));
    expect(Object.keys(compass)).toEqual(['name', 'compassRose']);
    expect(compass['compassRose']).toBe(true);
  });

  it('writes the keys in the order name, theme, borderFrame, compassRose', () => {
    const both = settingsOf(fileObject('coloured', true, true));
    expect(Object.keys(both)).toEqual(['name', 'borderFrame', 'compassRose']);
    for (const theme of ['parchment', 'monochrome'] as const) {
      const settings = settingsOf(fileObject(theme, true, true));
      expect(Object.keys(settings), theme).toEqual(['name', 'theme', 'borderFrame', 'compassRose']);
      expect(settings, theme).toEqual({ name: 'Decorated', theme, borderFrame: true, compassRose: true });
    }
  });

  it('keeps the top-level keys, their order, the format and version 3 with decorations on', () => {
    for (const theme of MAP_THEMES) {
      const file = fileObject(theme, true, true);
      expect(Object.keys(file), theme).toEqual(KEY_ORDER);
      expect(file['format'], theme).toBe(PROJECT_FILE_FORMAT);
      expect(file['version'], theme).toBe(PROJECT_FILE_VERSION);
      expect(PROJECT_FILE_VERSION).toBe(3);
    }
  });
});

describe('parseProjectFile with map decorations', () => {
  it('opens a file without the keys with both off and settings exactly as before', () => {
    const project = parsed(withSettings({ name: 'Old file' }));
    expect(projectBorderFrame(project)).toBe(false);
    expect(projectCompassRose(project)).toBe(false);
    expect(Object.keys(project.settings)).toEqual(['name']);
    expect(project.settings).toEqual({ name: 'Old file' });
    const themed = parsed(withSettings({ name: 'Old file', theme: 'parchment' }));
    expect(Object.keys(themed.settings)).toEqual(['name', 'theme']);
  });

  it('opens a file with exactly the keys that hold true', () => {
    const frame = parsed(withSettings({ name: 'x', borderFrame: true }));
    expect(projectBorderFrame(frame)).toBe(true);
    expect(projectCompassRose(frame)).toBe(false);
    expect(Object.keys(frame.settings)).toEqual(['name', 'borderFrame']);

    const compass = parsed(withSettings({ name: 'x', compassRose: true }));
    expect(projectBorderFrame(compass)).toBe(false);
    expect(projectCompassRose(compass)).toBe(true);
    expect(Object.keys(compass.settings)).toEqual(['name', 'compassRose']);

    const both = parsed(withSettings({ name: 'x', theme: 'monochrome', borderFrame: true, compassRose: true }));
    expect(projectBorderFrame(both)).toBe(true);
    expect(projectCompassRose(both)).toBe(true);
    expect(projectTheme(both)).toBe('monochrome');
    expect(both.settings).toEqual({ name: 'x', theme: 'monochrome', borderFrame: true, compassRose: true });
  });

  it('accepts the keys in any order in the file', () => {
    const project = parsed(withSettings({ compassRose: true, borderFrame: true, theme: 'parchment', name: 'x' }));
    expect([...Object.keys(project.settings)].sort()).toEqual(['borderFrame', 'compassRose', 'name', 'theme']);
    expect(projectBorderFrame(project)).toBe(true);
    expect(projectCompassRose(project)).toBe(true);
    expect(projectTheme(project)).toBe('parchment');
  });

  it('accepts an explicit false and drops the key from the opened settings', () => {
    const none = parsed(withSettings({ name: 'x', borderFrame: false, compassRose: false }));
    expect(Object.keys(none.settings)).toEqual(['name']);
    expect(none.settings).toEqual({ name: 'x' });
    expect(projectBorderFrame(none)).toBe(false);
    expect(projectCompassRose(none)).toBe(false);

    const mixed = parsed(withSettings({ name: 'x', borderFrame: true, compassRose: false }));
    expect(Object.keys(mixed.settings)).toEqual(['name', 'borderFrame']);
    const other = parsed(withSettings({ name: 'x', borderFrame: false, compassRose: true }));
    expect(Object.keys(other.settings)).toEqual(['name', 'compassRose']);
  });

  it('rejects a non-boolean borderFrame with the located message', () => {
    const values: unknown[] = ['yes', 'true', '', 1, 0, null, {}, [], [true], { value: true }];
    for (const value of values) {
      expect(rejected(withSettings({ name: 'x', borderFrame: value })), JSON.stringify(value)).toContain(FRAME_ERROR);
    }
  });

  it('rejects a non-boolean compassRose with the located message', () => {
    const values: unknown[] = ['yes', 'true', '', 1, 0, null, {}, [], [true], { value: true }];
    for (const value of values) {
      expect(rejected(withSettings({ name: 'x', compassRose: value })), JSON.stringify(value)).toContain(COMPASS_ERROR);
    }
  });

  it('checks the name and the theme before the decorations, and borderFrame before compassRose', () => {
    expect(rejected(withSettings({ name: 5, borderFrame: 'yes' }))).toContain('settings.name must be a string');
    expect(rejected(withSettings({ name: 'x'.repeat(201), borderFrame: 'yes' }))).toContain('settings.name must be at most 200 characters');
    expect(rejected(withSettings({ name: 'x', theme: 'dark', borderFrame: 'yes', compassRose: 'yes' }))).toContain('settings.theme must be one of');
    const both = rejected(withSettings({ name: 'x', compassRose: 'yes', borderFrame: 'yes' }));
    expect(both).toContain(FRAME_ERROR);
    expect(both).not.toContain(COMPASS_ERROR);
    expect(rejected(withSettings({ name: 'x', borderFrame: true, compassRose: 1 }))).toContain(COMPASS_ERROR);
  });

  it('still rejects any other settings key with the unknown-key message, even next to valid decorations', () => {
    expect(rejected(withSettings({ name: 'x', borderFrame: true, mood: 'grim' }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', borderframe: true }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', frame: true }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', compass: true }))).toContain('unknown key');
  });

  it('does not take a decoration from Object.prototype when the file has none', () => {
    const proto = Object.prototype as unknown as { borderFrame?: unknown; compassRose?: unknown };
    proto.borderFrame = true;
    proto.compassRose = true;
    try {
      const project = parsed(withSettings({ name: 'x' }));
      expect(Object.keys(project.settings)).toEqual(['name']);
      expect(projectBorderFrame(project)).toBe(false);
      expect(projectCompassRose(project)).toBe(false);
    } finally {
      delete proto.borderFrame;
      delete proto.compassRose;
    }
  });
});

describe('map decoration round trip', () => {
  it('keeps both values for every theme, frame and compass combination', () => {
    for (const theme of MAP_THEMES) {
      for (const frame of [false, true]) {
        for (const compass of [false, true]) {
          const label = `${theme} frame ${frame} compass ${compass}`;
          const source = projectWith(theme, frame, compass);
          const text = serializeProject(source);
          const project = parsed(text);
          expect(projectTheme(project), label).toBe(theme);
          expect(projectBorderFrame(project), label).toBe(frame);
          expect(projectCompassRose(project), label).toBe(compass);
          expect(project.settings, label).toEqual(source.settings);
          expect(Object.keys(project.settings), label).toEqual(Object.keys(source.settings));
          // Saving what was opened gives the same bytes.
          expect(serializeProject(project), label).toBe(text);
        }
      }
    }
  });
});
