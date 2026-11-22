import { createMapProject, projectDescription, type MapProject } from './map-project';
import type { PlacedLabel } from './labels';
import { itemNotes, MAX_MAP_DESCRIPTION_LENGTH, MAX_NOTE_DESCRIPTION_LENGTH, MAX_NOTE_NAME_LENGTH, type PlaceNotes } from './place-notes';
import { parseProjectFile, serializeProject } from './project-file';

interface MetadataFileFixture {
  format: string;
  version: unknown;
  width: number;
  height: number;
  cellSize: number;
  columns: number;
  rows: number;
  terrain: string;
  biome: string;
  symbols: Record<string, unknown>[];
  paths: unknown[];
  labels: Record<string, unknown>[];
  settings: Record<string, unknown>;
}

function visibleLabel(): PlacedLabel {
  return {
    text: 'Visible Harbour', x: 2, y: 2, size: 32, font: 'serif',
    bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0,
  };
}

// The old writer's complete one-cell shape, independent of serializeProject.
function oldFile(): MetadataFileFixture {
  return {
    format: 'fantasy-map-generator/project', version: 1,
    width: 4, height: 4, cellSize: 4, columns: 1, rows: 1,
    terrain: 'AA==', biome: 'AA==',
    symbols: [{ kind: 'castle', x: 2, y: 2, scale: 1 }],
    paths: [], labels: [{ ...visibleLabel() }], settings: { name: 'P1 Old Realm' },
  };
}

function accepted(text: string): MapProject {
  const result = parseProjectFile(text);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

function rejected(file: MetadataFileFixture): string {
  const result = parseProjectFile(JSON.stringify(file));
  if (result.ok) throw new Error('M1 invalid metadata was accepted');
  return result.error;
}

describe('M1 versioned project metadata', () => {
  it('M1 writes version three and omits empty map and item metadata', () => {
    const project = createMapProject({ width: 4, height: 4 });
    const empty: PlaceNotes = { name: '', description: '' };
    project.symbols.push({ kind: 'castle', x: 2, y: 2, scale: 1, ...empty });
    project.labels.push({ ...visibleLabel(), ...empty });
    Object.assign(project.settings, { description: '' });
    const file = JSON.parse(serializeProject(project)) as MetadataFileFixture;
    expect(file.version).toBe(3);
    expect(file.settings['name']).toBe('Untitled map');
    expect(file.symbols[0]['kind']).toBe('castle');
    expect(file.labels[0]['text']).toBe('Visible Harbour');
    for (const record of [file.settings, file.symbols[0], file.labels[0]]) {
      expect(Object.hasOwn(record, 'description')).toBe(false);
    }
    expect(Object.hasOwn(file.symbols[0], 'name')).toBe(false);
    expect(Object.hasOwn(file.labels[0], 'name')).toBe(false);
  });

  it('M1 round-trips details built-in custom-icon and label notes exactly', () => {
    const project = createMapProject({ width: 4, height: 4 });
    project.settings.name = 'Journey';
    Object.assign(project.settings, { description: 'First\nSecond\tline' });
    project.assets = [{
      id: 'icon-1', name: 'Own icon',
      data: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><path d="M0 0L4 4"/></svg>'),
    }];
    const notes: PlaceNotes = { name: 'Ancient Keep', description: 'Built long ago\nStill standing' };
    project.symbols.push(
      { kind: 'castle', x: 2, y: 2, scale: 1, ...notes },
      { kind: 'custom', asset: 'icon-1', x: 1, y: 1, scale: 1, ...notes },
    );
    project.labels.push({ ...visibleLabel(), curve: 40, ...notes });
    const text = serializeProject(project);
    const file = JSON.parse(text) as MetadataFileFixture;
    expect(file.version).toBe(3);
    expect(file.settings['description']).toBe('First\nSecond\tline');
    for (const item of [...file.symbols, ...file.labels]) {
      expect(item['name']).toBe(notes.name);
      expect(item['description']).toBe(notes.description);
    }
    const reopened = accepted(text);
    expect(reopened.version).toBe(1);
    expect(reopened.settings.name).toBe('Journey');
    expect(projectDescription(reopened)).toBe('First\nSecond\tline');
    expect(reopened.symbols).toEqual(project.symbols);
    expect(reopened.labels).toEqual(project.labels);
    expect(serializeProject(reopened)).toBe(text);
  });

  it('M1 opens independent P1 and metadata-free version-two files with empty notes', () => {
    for (const version of [1, 2]) {
      const file = oldFile();
      file.version = version;
      const project = accepted(JSON.stringify(file));
      expect(project.settings.name).toBe('P1 Old Realm');
      expect(projectDescription(project)).toBe('');
      expect(itemNotes(project.symbols[0])).toEqual({});
      expect(itemNotes(project.labels[0])).toEqual({});
      expect(Object.hasOwn(project.settings, 'description')).toBe(false);
      for (const item of [...project.symbols, ...project.labels]) {
        expect(Object.hasOwn(item, 'name')).toBe(false);
        expect(Object.hasOwn(item, 'description')).toBe(false);
      }
    }
  });

  it('M1 rejects metadata keys in P1 files and rejects unsupported version values', () => {
    const description = oldFile();
    description.settings['description'] = '';
    expect(rejected(description)).toBe('settings has an unknown key "description"');
    const symbol = oldFile();
    symbol.symbols[0]['name'] = '';
    expect(rejected(symbol)).toBe('symbols[0] has an unknown key "name"');
    const label = oldFile();
    label.labels[0]['description'] = '';
    expect(rejected(label)).toBe('labels[0] has an unknown key "description"');
    for (const version of [5, 0]) {
      const file = oldFile();
      file.version = version;
      expect(rejected(file)).toBe(`unsupported project version ${version}`);
    }
    const malformed = oldFile();
    malformed.version = '2';
    expect(rejected(malformed)).toBe('unsupported project version');
  });

  it('M1 validates located metadata types limits controls and unknown fields', () => {
    const cases = [
      { slot: 'settings', field: 'description', invalid: [12, null, 'd'.repeat(MAX_MAP_DESCRIPTION_LENGTH + 1)], limit: MAX_MAP_DESCRIPTION_LENGTH },
      { slot: 'symbols', field: 'name', invalid: [12, null, 'n'.repeat(MAX_NOTE_NAME_LENGTH + 1), 'a\nb', 'a\u0000b'], limit: MAX_NOTE_NAME_LENGTH },
      { slot: 'labels', field: 'description', invalid: [12, null, 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1)], limit: MAX_NOTE_DESCRIPTION_LENGTH },
    ] as const;
    for (const row of cases) {
      for (const value of row.invalid) {
        const file = oldFile();
        file.version = 2;
        const target = row.slot === 'settings' ? file.settings : file[row.slot][0];
        target[row.field] = value;
        const before = JSON.stringify(file);
        const at = row.slot === 'settings' ? 'settings' : `${row.slot}[0]`;
        expect(rejected(file)).toMatch(new RegExp(`^${at.replace('[0]', '\\[0\\]')}\\.${row.field} must be `));
        expect(rejected(file)).toContain(`at most ${row.limit} characters`);
        expect(JSON.stringify(file)).toBe(before);
      }
    }
    for (const slot of ['settings', 'symbols', 'labels'] as const) {
      const file = oldFile();
      file.version = 2;
      const target = slot === 'settings' ? file.settings : file[slot][0];
      target['extraMetadata'] = 'no';
      expect(rejected(file)).toContain('unknown key "extraMetadata"');
    }
    const bounded = oldFile();
    bounded.version = 2;
    bounded.settings['description'] = 'd'.repeat(MAX_MAP_DESCRIPTION_LENGTH);
    bounded.symbols[0]['name'] = 'n'.repeat(MAX_NOTE_NAME_LENGTH);
    bounded.labels[0]['description'] = 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH);
    expect(projectDescription(accepted(JSON.stringify(bounded)))).toHaveLength(MAX_MAP_DESCRIPTION_LENGTH);
  });
});
