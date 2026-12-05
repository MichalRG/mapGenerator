import { BIOME_TYPES, TERRAIN_TYPES } from './catalog';
import {
  ALL_TERRAIN_VISIBLE,
  HIDDEN_LAYER_COLOR,
  MAP_LAYERS,
  MAP_LAYER_CATALOG,
  canonicalHiddenLayers,
  isMapLayer,
  isProjectLayerHidden,
  mapLayerEntry,
  projectHiddenLayers,
  setProjectLayerHidden,
  terrainVisibility,
  type MapLayer,
} from './layers';
import { createMapProject, type MapProject } from './map-project';
import { cellColor } from './raster-renderer';
import { MAP_THEMES } from './themes';

/**
 * The pure layer model (P1 LAYERS L1): the six layer ids from top to bottom, their display labels,
 * a prototype-safe guard, the hidden-area colour and the own-property settings helpers. Settings are
 * read and written only through the helpers; hostile settings objects must never throw.
 */

/** The shape of a layer catalog entry that this spec reads. */
interface CatalogShape {
  id: string;
  label: string;
}

const CANONICAL = ['labels', 'crests', 'resources', 'symbols', 'paths', 'regions', 'land', 'water'] as unknown as MapLayer[];

function rgbOf(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function settingsKeys(project: MapProject): string[] {
  return Object.keys(project.settings);
}

describe('the layer list', () => {
  it('holds labels, symbols, paths, regions, land and water from top to bottom', () => {
    expect([...MAP_LAYERS]).toEqual(CANONICAL);
  });

  it('gives each layer its display label, in the same order', () => {
    expect(MAP_LAYER_CATALOG.map((e: CatalogShape) => e.id)).toEqual(CANONICAL);
    expect(MAP_LAYER_CATALOG.map((e: CatalogShape) => e.label)).toEqual(['Labels', 'Crests', 'Resources', 'Symbols', 'Paths', 'Regions', 'Land', 'Water']);
  });

  it('looks up an entry for every layer id', () => {
    for (const id of CANONICAL) {
      const entry = mapLayerEntry(id);
      expect(entry?.id).toBe(id);
      expect(entry?.label).toBe(MAP_LAYER_CATALOG.find((e: CatalogShape) => e.id === id)?.label);
    }
  });
});

describe('isMapLayer and mapLayerEntry', () => {
  it('accept exactly the six ids', () => {
    for (const id of CANONICAL) expect(isMapLayer(id), id).toBe(true);
  });

  it('reject prototype names, other strings and non-strings', () => {
    const values: unknown[] = [
      '__proto__',
      'toString',
      'constructor',
      'hasOwnProperty',
      'Labels',
      'LAND',
      ' land',
      'overlay',
      '',
      0,
      1,
      null,
      undefined,
      true,
      {},
      [],
      ['land'],
      { id: 'land' },
    ];
    for (const value of values) {
      expect(isMapLayer(value), JSON.stringify(value)).toBe(false);
      expect(mapLayerEntry(value as never), JSON.stringify(value)).toBeUndefined();
    }
  });
});

describe('HIDDEN_LAYER_COLOR', () => {
  it('is one opaque six-digit colour', () => {
    expect(HIDDEN_LAYER_COLOR).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('differs from every terrain and biome colour of every theme', () => {
    const hidden = rgbOf(HIDDEN_LAYER_COLOR);
    let checked = 0;
    for (const theme of MAP_THEMES) {
      for (const terrain of TERRAIN_TYPES) {
        for (const biome of [0, ...BIOME_TYPES.map((b) => b.code)]) {
          const [r, g, b] = cellColor(terrain.code, biome, theme);
          expect([r, g, b], `${theme} terrain ${terrain.id} biome ${biome}`).not.toEqual(hidden);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(MAP_THEMES.length * TERRAIN_TYPES.length);
  });
});

describe('terrainVisibility', () => {
  it('shows both terrain layers when nothing is hidden', () => {
    expect(terrainVisibility([])).toEqual({ land: true, water: true });
    expect(ALL_TERRAIN_VISIBLE).toEqual({ land: true, water: true });
  });

  it('follows only the land and water entries', () => {
    expect(terrainVisibility(['land'])).toEqual({ land: false, water: true });
    expect(terrainVisibility(['water'])).toEqual({ land: true, water: false });
    expect(terrainVisibility(['land', 'water'])).toEqual({ land: false, water: false });
    expect(terrainVisibility(['labels', 'symbols', 'paths'])).toEqual({ land: true, water: true });
  });
});

describe('canonicalHiddenLayers', () => {
  it('sorts known ids into the canonical order', () => {
    expect(canonicalHiddenLayers(['water', 'labels', 'paths'])).toEqual(['labels', 'paths', 'water']);
  });

  it('drops duplicates, unknown ids and non-strings', () => {
    expect(canonicalHiddenLayers(['land', 'land', 'bogus', 3, null, '__proto__', 'labels', 'toString'])).toEqual([
      'labels',
      'land',
    ]);
    expect(canonicalHiddenLayers([])).toEqual([]);
  });
});

describe('the project helpers', () => {
  let project: MapProject;

  beforeEach(() => {
    project = createMapProject({ width: 64, height: 48 });
  });

  it('start with every layer visible and the settings holding only the name', () => {
    expect(projectHiddenLayers(project)).toEqual([]);
    for (const id of CANONICAL) expect(isProjectLayerHidden(project, id), id).toBe(false);
    expect(settingsKeys(project)).toEqual(['name']);
  });

  it('hide a layer into settings.hiddenLayers in the canonical order', () => {
    setProjectLayerHidden(project, 'water', true);
    setProjectLayerHidden(project, 'labels', true);
    expect(projectHiddenLayers(project)).toEqual(['labels', 'water']);
    expect(isProjectLayerHidden(project, 'labels')).toBe(true);
    expect(isProjectLayerHidden(project, 'water')).toBe(true);
    expect(isProjectLayerHidden(project, 'land')).toBe(false);
    expect(settingsKeys(project)).toEqual(['name', 'hiddenLayers']);
    expect((project.settings as unknown as Record<string, unknown>)['hiddenLayers']).toEqual(['labels', 'water']);
  });

  it('delete the key again when the last hidden layer is shown, and keep the other settings', () => {
    project.settings.name = 'Kept';
    setProjectLayerHidden(project, 'symbols', true);
    setProjectLayerHidden(project, 'paths', true);
    setProjectLayerHidden(project, 'symbols', false);
    expect(projectHiddenLayers(project)).toEqual(['paths']);
    setProjectLayerHidden(project, 'paths', false);
    expect(projectHiddenLayers(project)).toEqual([]);
    expect(settingsKeys(project)).toEqual(['name']);
    expect(project.settings.name).toBe('Kept');
  });

  it('treat hiding a hidden layer and showing a visible layer as no change', () => {
    setProjectLayerHidden(project, 'land', true);
    setProjectLayerHidden(project, 'land', true);
    expect(projectHiddenLayers(project)).toEqual(['land']);
    setProjectLayerHidden(project, 'paths', false);
    expect(projectHiddenLayers(project)).toEqual(['land']);
  });

  it('return a copy, so changing the result does not change the project', () => {
    setProjectLayerHidden(project, 'land', true);
    const copy = projectHiddenLayers(project) as MapLayer[];
    copy.push('water');
    expect(projectHiddenLayers(project)).toEqual(['land']);
  });

  it('read a non-canonical stored array in the canonical order, without duplicates or junk', () => {
    (project.settings as unknown as Record<string, unknown>)['hiddenLayers'] = ['water', 'labels', 'water', 'bogus'];
    expect(projectHiddenLayers(project)).toEqual(['labels', 'water']);
  });

  it('never throw and never read an inherited or malformed value', () => {
    const inherited = Object.create({ hiddenLayers: ['land'] }) as MapProject['settings'];
    const odd: unknown[] = ['land', 7, null, {}, { 0: 'land', length: 1 }, true];
    expect(projectHiddenLayers({ settings: inherited })).toEqual([]);
    expect(isProjectLayerHidden({ settings: inherited }, 'land')).toBe(false);
    for (const value of odd) {
      (project.settings as unknown as Record<string, unknown>)['hiddenLayers'] = value;
      expect(() => projectHiddenLayers(project), JSON.stringify(value)).not.toThrow();
      expect(projectHiddenLayers(project), JSON.stringify(value)).toEqual([]);
    }
    const hostile = [
      {},
      { settings: null },
      { settings: 'land' },
      { settings: undefined },
    ] as unknown as MapProject[];
    for (const value of hostile) {
      expect(projectHiddenLayers(value)).toEqual([]);
      expect(isProjectLayerHidden(value, 'land')).toBe(false);
    }
  });

  it('keep the theme, the decorations and the name when layers change', () => {
    (project.settings as unknown as Record<string, unknown>)['theme'] = 'parchment';
    (project.settings as unknown as Record<string, unknown>)['borderFrame'] = true;
    project.settings.name = 'Mapname';
    setProjectLayerHidden(project, 'labels', true);
    setProjectLayerHidden(project, 'labels', false);
    expect(project.settings).toEqual({ name: 'Mapname', theme: 'parchment', borderFrame: true });
  });
});
