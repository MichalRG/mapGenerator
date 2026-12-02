import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject, type MapProject } from './map-project';
import { PROJECT_FILE_FORMAT, PROJECT_FILE_VERSION, parseProjectFile, serializeProject } from './project-file';
import { MAP_THEMES, projectTheme, setProjectTheme, type MapTheme } from './themes';

/**
 * The theme in the project file: an optional settings.theme, written only for Parchment and Monochrome,
 * validated strictly on Open. Themes are set and read only through setProjectTheme and projectTheme.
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

const THEME_ERROR = 'settings.theme must be one of coloured, parchment, parchment-tinted, monochrome';

function projectWith(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 20, height: 8 });
  project.settings.name = 'Themed';
  project.terrain[3] = TerrainCode.Land;
  project.biome[3] = BiomeCode.Forest;
  setProjectTheme(project, theme);
  return project;
}

function fileObject(theme: MapTheme = 'coloured'): Record<string, unknown> {
  return JSON.parse(serializeProject(projectWith(theme))) as Record<string, unknown>;
}

/** The file text with the settings object replaced. */
function withSettings(settings: unknown): string {
  return JSON.stringify({ ...fileObject(), settings });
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

describe('serializeProject with a theme', () => {
  it('writes settings with only the name for Coloured', () => {
    const file = fileObject('coloured');
    expect(file['settings']).toEqual({ name: 'Themed' });
    expect(Object.keys(file['settings'] as object)).toEqual(['name']);
  });

  it('writes settings as name then theme for Parchment and Monochrome', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const settings = fileObject(theme)['settings'] as Record<string, unknown>;
      expect(Object.keys(settings), theme).toEqual(['name', 'theme']);
      expect(settings, theme).toEqual({ name: 'Themed', theme });
    }
  });

  it('keeps the top-level keys, their order, the format and version 3 in every theme', () => {
    for (const theme of MAP_THEMES) {
      const file = fileObject(theme);
      expect(Object.keys(file), theme).toEqual(KEY_ORDER);
      expect(file['format'], theme).toBe(PROJECT_FILE_FORMAT);
      expect(file['version'], theme).toBe(PROJECT_FILE_VERSION);
      expect(PROJECT_FILE_VERSION).toBe(3);
    }
  });
});

describe('parseProjectFile with a theme', () => {
  it('opens a file without a theme as Coloured, with settings exactly the name', () => {
    const project = parsed(withSettings({ name: 'Old file' }));
    expect(projectTheme(project)).toBe('coloured');
    expect(project.settings).toEqual({ name: 'Old file' });
    expect(Object.keys(project.settings)).toEqual(['name']);
  });

  it('restores Parchment and Monochrome exactly', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const project = parsed(withSettings({ name: 'x', theme }));
      expect(projectTheme(project), theme).toBe(theme);
      expect(project.settings, theme).toEqual({ name: 'x', theme });
    }
  });

  it('accepts an explicit coloured and keeps settings exactly the name', () => {
    const project = parsed(withSettings({ name: 'x', theme: 'coloured' }));
    expect(projectTheme(project)).toBe('coloured');
    expect(project.settings).toEqual({ name: 'x' });
    expect(Object.keys(project.settings)).toEqual(['name']);
  });

  it('rejects every other theme value with the located message', () => {
    const values: unknown[] = [
      'Coloured',
      'PARCHMENT',
      'Monochrome',
      'dark',
      '',
      ' parchment',
      'toString',
      'constructor',
      '__proto__',
      'hasOwnProperty',
      0,
      1,
      null,
      true,
      false,
      {},
      { id: 'parchment' },
      [],
      ['parchment'],
    ];
    for (const value of values) {
      expect(rejected(withSettings({ name: 'x', theme: value })), JSON.stringify(value)).toContain(THEME_ERROR);
    }
  });

  it('still rejects the frozen extra settings key theme: dark', () => {
    expect(rejected(withSettings({ name: 'x', theme: 'dark' })).length).toBeGreaterThan(0);
  });

  it('rejects any other settings key with the unknown-key message, even next to a valid theme', () => {
    expect(rejected(withSettings({ name: 'x', theme: 'parchment', mood: 'grim' }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', colour: 'parchment' }))).toContain('unknown key');
  });

  it('does not take the theme from Object.prototype when the file has none', () => {
    const proto = Object.prototype as unknown as { theme?: unknown };
    proto.theme = 'monochrome';
    try {
      const project = parsed(withSettings({ name: 'x' }));
      expect(Object.keys(project.settings)).toEqual(['name']);
      expect(projectTheme(project)).toBe('coloured');
    } finally {
      delete proto.theme;
    }
  });
});

describe('theme round trip', () => {
  it('gives back the same theme for all three themes', () => {
    for (const theme of MAP_THEMES) {
      const project = parsed(serializeProject(projectWith(theme)));
      expect(projectTheme(project), theme).toBe(theme);
      expect(project.settings.name, theme).toBe('Themed');
    }
  });

  it('keeps the rest of the project when the theme is not Coloured', () => {
    const original = projectWith('parchment');
    const copy = parsed(serializeProject(original));
    expect(copy.width).toBe(original.width);
    expect(Array.from(copy.terrain)).toEqual(Array.from(original.terrain));
    expect(Array.from(copy.biome)).toEqual(Array.from(original.biome));
  });

  it('writes a Coloured project the same bytes as a project that never had a theme', () => {
    const plain = createMapProject({ width: 20, height: 8 });
    plain.settings.name = 'Themed';
    plain.terrain[3] = TerrainCode.Land;
    plain.biome[3] = BiomeCode.Forest;
    const toggled = projectWith('monochrome');
    setProjectTheme(toggled, 'coloured');
    expect(serializeProject(toggled)).toBe(serializeProject(plain));
  });
});
