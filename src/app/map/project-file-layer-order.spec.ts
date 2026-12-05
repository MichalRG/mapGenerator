import { BiomeCode, TerrainCode } from './catalog';
import { projectLayerOrder, setProjectLayerOrder } from './layer-order';
import {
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
 * The item layer order in the project file (P1 LAYERS L3, AC16 to AC19): an optional
 * settings.layerOrder array of the four item ids, top first, written only when it differs from the
 * default (Labels, Symbols, Paths, Regions) as the last settings key after lockedLayers. Open accepts any valid
 * permutation, normalises the default away and rejects everything else with located messages. The order
 * is set and read only through the new layer-order helpers.
 */

type Id = string;

const getOrder = projectLayerOrder as unknown as (project: unknown) => Id[];
const setOrder = setProjectLayerOrder as unknown as (project: unknown, order: unknown) => void;

const DEFAULT: Id[] = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions'];

/** A file order as it is read: Regions appended when missing and Resources directly above Symbols. */
function full(order: readonly Id[]): Id[] {
  const next = order.includes('regions') ? [...order] : [...order, 'regions'];
  if (!next.includes('resources')) next.splice(next.indexOf('symbols'), 0, 'resources');
  if (!next.includes('crests')) next.splice(next.indexOf('resources'), 0, 'crests');
  return next;
}

const NON_DEFAULT: Id[][] = [
  ['labels', 'paths', 'symbols', 'regions'],
  ['symbols', 'labels', 'paths', 'regions'],
  ['symbols', 'paths', 'labels', 'regions'],
  ['paths', 'labels', 'symbols', 'regions'],
  ['paths', 'symbols', 'labels', 'regions'],
  ['labels', 'symbols', 'regions', 'paths'],
  ['labels', 'paths', 'regions', 'symbols'],
  ['labels', 'regions', 'symbols', 'paths'],
  ['labels', 'regions', 'paths', 'symbols'],
  ['symbols', 'labels', 'regions', 'paths'],
  ['symbols', 'paths', 'regions', 'labels'],
  ['symbols', 'regions', 'labels', 'paths'],
  ['symbols', 'regions', 'paths', 'labels'],
  ['paths', 'labels', 'regions', 'symbols'],
  ['paths', 'symbols', 'regions', 'labels'],
  ['paths', 'regions', 'labels', 'symbols'],
  ['paths', 'regions', 'symbols', 'labels'],
  ['regions', 'labels', 'symbols', 'paths'],
  ['regions', 'labels', 'paths', 'symbols'],
  ['regions', 'symbols', 'labels', 'paths'],
  ['regions', 'symbols', 'paths', 'labels'],
  ['regions', 'paths', 'labels', 'symbols'],
  ['regions', 'paths', 'symbols', 'labels'],
];

const NOT_ARRAY = 'settings.layerOrder must be an array';
const NOT_ID = 'must be one of labels, crests, resources, symbols, paths, regions';
const REPEAT = 'must not repeat a layer';
const LENGTH = 'settings.layerOrder must list labels, symbols, paths and regions once each';

function baseProject(theme: MapTheme = 'coloured'): MapProject {
  const project = createMapProject({ width: 20, height: 8 });
  project.settings.name = 'Ordered';
  project.terrain[3] = TerrainCode.Land;
  project.biome[3] = BiomeCode.Forest;
  setProjectTheme(project, theme);
  return project;
}

function projectOrdered(order: Id[], theme: MapTheme = 'coloured'): MapProject {
  const project = baseProject(theme);
  setOrder(project, order);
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

describe('serializeProject with a non-default layer order', () => {
  it('writes settings.layerOrder last, after lockedLayers, as a top-first array, for every theme', () => {
    for (const theme of MAP_THEMES) {
      const project = projectOrdered(['paths', 'labels', 'symbols', 'regions'], theme);
      setProjectLayerHidden(project, 'symbols', true);
      setProjectLayerLocked(project, 'land', true);
      setProjectBorderFrame(project, true);
      setProjectCompassRose(project, true);
      const settings = settingsOf(fileObject(project));
      const expectedKeys =
        theme === 'coloured'
          ? ['name', 'borderFrame', 'compassRose', 'hiddenLayers', 'lockedLayers', 'layerOrder']
          : ['name', 'theme', 'borderFrame', 'compassRose', 'hiddenLayers', 'lockedLayers', 'layerOrder'];
      expect(Object.keys(settings), theme).toEqual(expectedKeys);
      expect(settings['layerOrder'], theme).toEqual(['paths', 'labels', 'symbols', 'regions']);
    }
  });

  it('writes the order key even when it is the only optional setting', () => {
    const settings = settingsOf(fileObject(projectOrdered(['symbols', 'paths', 'labels', 'regions'])));
    expect(Object.keys(settings)).toEqual(['name', 'layerOrder']);
    expect(settings['layerOrder']).toEqual(['symbols', 'paths', 'labels', 'regions']);
  });

  it('writes each of the 23 non-default orders exactly as set', () => {
    for (const order of NON_DEFAULT) {
      expect(settingsOf(fileObject(projectOrdered(order)))['layerOrder'], order.join()).toEqual(order);
    }
  });

  it('writes exactly the same text as a project that never reordered when the order is back to the default', () => {
    for (const theme of MAP_THEMES) {
      const never = baseProject(theme);
      const moved = projectOrdered(['paths', 'symbols', 'labels', 'regions'], theme);
      // Anchor: the order was really written before it went back.
      expect(serializeProject(moved), theme).toContain('layerOrder');
      setOrder(moved, [...DEFAULT]);
      const text = serializeProject(never);
      expect(serializeProject(moved), theme).toBe(text);
      expect(text, theme).not.toContain('layerOrder');
    }
  });

  it('keeps hidden and locked layers in the canonical order whatever the display order', () => {
    const project = projectOrdered(['paths', 'symbols', 'labels', 'regions']);
    setProjectLayerHidden(project, 'paths', true);
    setProjectLayerHidden(project, 'labels', true);
    setProjectLayerLocked(project, 'symbols', true);
    setProjectLayerLocked(project, 'paths', true);
    const settings = settingsOf(fileObject(project));
    expect(settings['hiddenLayers']).toEqual(['labels', 'paths']);
    expect(settings['lockedLayers']).toEqual(['symbols', 'paths']);
    expect(settings['layerOrder']).toEqual(['paths', 'symbols', 'labels', 'regions']);
  });

  it('keeps the format version 3 and the top-level key order', () => {
    const plain = fileObject(baseProject());
    const ordered = fileObject(projectOrdered(['symbols', 'labels', 'paths', 'regions']));
    expect(PROJECT_FILE_VERSION).toBe(3);
    expect(ordered['version']).toBe(3);
    expect(Object.keys(ordered)).toEqual(Object.keys(plain));
    expect(Object.keys(ordered)).toEqual([
      'format', 'version', 'width', 'height', 'cellSize', 'columns', 'rows',
      'terrain', 'biome', 'symbols', 'paths', 'labels', 'regions', 'settings',
    ]);
    expect(settingsOf(ordered)['layerOrder']).toEqual(['symbols', 'labels', 'paths', 'regions']);
  });
});

describe('parseProjectFile with a layer order', () => {
  it('opens a file without the key with the default order and settings exactly as before', () => {
    // Anchor: the same reader loads a stored order from a file that has one.
    expect(getOrder(parsed(withSettings({ name: 'x', layerOrder: ['paths', 'labels', 'symbols', 'regions'] })))).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
    const project = parsed(withSettings({ name: 'Old file' }));
    expect(getOrder(project)).toEqual(DEFAULT);
    expect(project.settings).toEqual({ name: 'Old file' });
  });

  it('opens a file saved by L2 with hidden and locked layers and the default order', () => {
    expect(getOrder(parsed(withSettings({ name: 'x', layerOrder: ['paths', 'labels', 'symbols', 'regions'] })))).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
    const legacy = fileObject(baseProject());
    delete legacy['regions'];
    legacy['version'] = 1;
    legacy['settings'] = { name: 'L2', hiddenLayers: ['paths'], lockedLayers: ['water', 'labels'] };
    const project = parsed(JSON.stringify(legacy));
    expect(getOrder(project)).toEqual(DEFAULT);
    expect(projectHiddenLayers(project)).toEqual(['paths']);
    expect(projectLockedLayers(project)).toEqual(['labels', 'water']);
    expect(project.settings).toEqual({ name: 'L2', hiddenLayers: ['paths'], lockedLayers: ['labels', 'water'] });
  });

  it('loads each of the 23 non-default permutations as given', () => {
    for (const order of NON_DEFAULT) {
      const project = parsed(withSettings({ name: 'x', layerOrder: order }));
      expect(getOrder(project), order.join()).toEqual(full(order));
      expect((project.settings as unknown as Record<string, unknown>)['layerOrder'], order.join()).toEqual(order);
    }
  });

  it('accepts an explicit default order and normalises it away, so that Open then Save writes no order key', () => {
    const project = parsed(withSettings({ name: 'x', layerOrder: [...DEFAULT] }));
    expect(getOrder(project)).toEqual(DEFAULT);
    expect(project.settings).toEqual({ name: 'x' });
    expect(serializeProject(project)).not.toContain('layerOrder');
    // Anchor: a non-default order in the same position is kept.
    expect(serializeProject(parsed(withSettings({ name: 'x', layerOrder: ['paths', 'labels', 'symbols', 'regions'] })))).toContain('layerOrder');
  });

  it('accepts the order key next to the other optional settings in any file order', () => {
    const project = parsed(
      withSettings({
        layerOrder: ['symbols', 'paths', 'labels', 'regions'],
        lockedLayers: ['land'],
        hiddenLayers: ['water'],
        compassRose: true,
        borderFrame: true,
        theme: 'monochrome',
        name: 'x',
      }),
    );
    expect(getOrder(project)).toEqual(full(['symbols', 'paths', 'labels', 'regions']));
    expect(projectLockedLayers(project)).toEqual(['land']);
    expect(projectHiddenLayers(project)).toEqual(['water']);
    expect(project.settings.name).toBe('x');
  });

  it('does not keep the parsed array itself', () => {
    const order = ['paths', 'labels', 'symbols', 'regions'];
    const project = parsed(withSettings({ name: 'x', layerOrder: order }));
    const stored = (project.settings as unknown as Record<string, unknown>)['layerOrder'];
    expect(stored).toEqual(order);
    expect(Array.isArray(stored)).toBe(true);
    expect(Object.getPrototypeOf(stored)).toBe(Array.prototype);
    expect(Object.keys(stored as object)).toEqual(['0', '1', '2', '3']);
  });

  it('rejects an order that is not an array with the located message', () => {
    const values: unknown[] = ['labels,symbols,paths', 'labels', '', 1, 0, true, false, null, {}, { 0: 'labels', 1: 'symbols', 2: 'paths', length: 3 }];
    for (const value of values) {
      expect(rejected(withSettings({ name: 'x', layerOrder: value })), JSON.stringify(value)).toContain(NOT_ARRAY);
    }
  });

  it('rejects an entry that is not an item layer id, naming its index, including Land and Water', () => {
    const bad: unknown[] = ['land', 'water', 'moon', 'Labels', 'LABELS', ' paths', '', '__proto__', 'toString', 'constructor', 3, null, true, {}, ['paths']];
    for (const value of bad) {
      const message = rejected(withSettings({ name: 'x', layerOrder: ['labels', value, 'paths'] }));
      expect(message, JSON.stringify(value)).toContain(`settings.layerOrder[1] ${NOT_ID}`);
    }
    expect(rejected(withSettings({ name: 'x', layerOrder: ['nope'] }))).toContain(`settings.layerOrder[0] ${NOT_ID}`);
  });

  it('rejects a repeated id, naming the index of the repeat', () => {
    expect(rejected(withSettings({ name: 'x', layerOrder: ['labels', 'labels', 'paths'] }))).toContain(`settings.layerOrder[1] ${REPEAT}`);
    expect(rejected(withSettings({ name: 'x', layerOrder: ['symbols', 'paths', 'symbols'] }))).toContain(`settings.layerOrder[2] ${REPEAT}`);
    expect(rejected(withSettings({ name: 'x', layerOrder: ['paths', 'paths'] }))).toContain(`settings.layerOrder[1] ${REPEAT}`);
  });

  it('rejects any other length of valid, distinct ids, including the empty array', () => {
    const lists: string[][] = [[], ['labels'], ['symbols', 'paths'], ['labels', 'symbols', 'regions']];
    for (const list of lists) {
      expect(rejected(withSettings({ name: 'x', layerOrder: list })), JSON.stringify(list)).toContain(LENGTH);
    }
  });

  it('reports an invalid entry before a repeat and a repeat before the length', () => {
    const entry = rejected(withSettings({ name: 'x', layerOrder: ['land', 'land'] }));
    expect(entry).toContain(`settings.layerOrder[0] ${NOT_ID}`);
    expect(entry).not.toContain(REPEAT);
    const repeat = rejected(withSettings({ name: 'x', layerOrder: ['paths', 'paths'] }));
    expect(repeat).toContain(REPEAT);
    expect(repeat).not.toContain(LENGTH);
  });

  it('keeps the messages of the earlier settings keys first', () => {
    const badOrder = 'nope';
    expect(rejected(withSettings({ name: 3, layerOrder: badOrder }))).not.toContain('layerOrder');
    expect(rejected(withSettings({ name: 'x', theme: 'neon', layerOrder: badOrder }))).toContain('settings.theme');
    expect(rejected(withSettings({ name: 'x', borderFrame: 'yes', layerOrder: badOrder }))).toContain('settings.borderFrame must be a boolean');
    expect(rejected(withSettings({ name: 'x', compassRose: 1, layerOrder: badOrder }))).toContain('settings.compassRose must be a boolean');
    const hidden = rejected(withSettings({ name: 'x', hiddenLayers: 'land', layerOrder: badOrder }));
    expect(hidden).toContain('settings.hiddenLayers must be an array');
    expect(hidden).not.toContain(NOT_ARRAY);
    const locked = rejected(withSettings({ name: 'x', lockedLayers: 'land', layerOrder: badOrder }));
    expect(locked).toContain('settings.lockedLayers must be an array');
    expect(locked).not.toContain(NOT_ARRAY);
    // Anchor: the order message itself is the one reported when nothing earlier is wrong.
    expect(rejected(withSettings({ name: 'x', layerOrder: badOrder }))).toContain(NOT_ARRAY);
  });

  it('still rejects any other settings key, even next to a valid order', () => {
    expect(getOrder(parsed(withSettings({ name: 'x', layerOrder: ['paths', 'labels', 'symbols', 'regions'] })))).toEqual(full(['paths', 'labels', 'symbols', 'regions']));
    expect(rejected(withSettings({ name: 'x', layerOrder: ['paths', 'labels', 'symbols', 'regions'], mood: 'grim' }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', layerorder: ['paths', 'labels', 'symbols'] }))).toContain('unknown key');
    expect(rejected(withSettings({ name: 'x', order: ['paths', 'labels', 'symbols'] }))).toContain('unknown key');
  });

  it('does not take an order from Object.prototype when the file has none', () => {
    const proto = Object.prototype as unknown as { layerOrder?: unknown };
    proto.layerOrder = ['paths', 'symbols', 'labels'];
    try {
      expect(getOrder(parsed(withSettings({ name: 'x', layerOrder: ['symbols', 'labels', 'paths', 'regions'] })))).toEqual(full(['symbols', 'labels', 'paths', 'regions']));
      const project = parsed(withSettings({ name: 'x' }));
      expect(Object.keys(project.settings)).toEqual(['name']);
      expect(getOrder(project)).toEqual(DEFAULT);
    } finally {
      delete proto.layerOrder;
    }
  });
});

describe('round trip of the layer order', () => {
  it('keeps the order, the hidden set and the locked set, and a second save is byte-identical, for every non-default order and theme', () => {
    for (const theme of ['coloured', 'parchment'] as MapTheme[]) {
      for (const order of NON_DEFAULT) {
        const source = projectOrdered(order, theme);
        setProjectLayerHidden(source, 'symbols', true);
        setProjectLayerHidden(source, 'water', true);
        setProjectLayerLocked(source, 'labels', true);
        setProjectLayerLocked(source, 'paths', true);
        const text = serializeProject(source);
        expect(text, `${theme} ${order.join()}`).toContain('layerOrder');
        const reopened = parsed(text);
        const label = `${theme} ${order.join()}`;
        expect(getOrder(reopened), label).toEqual(full(order));
        expect(projectHiddenLayers(reopened), label).toEqual(['symbols', 'water'] as MapLayer[]);
        expect(projectLockedLayers(reopened), label).toEqual(['labels', 'paths'] as MapLayer[]);
        expect(serializeProject(reopened), label).toBe(text);
      }
    }
  });

  it('round-trips every order of the six item layers, Resources and Crests included', () => {
    const permutations = (items: readonly Id[]): Id[][] => items.length <= 1 ? [[...items]]
      : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
    const all = permutations(DEFAULT);
    expect(all.length).toBe(720);
    for (const order of all) {
      const text = serializeProject(projectOrdered(order));
      const reopened = parsed(text);
      expect(getOrder(reopened), order.join()).toEqual(order);
      expect(serializeProject(reopened), order.join()).toBe(text);
    }
  });
});
