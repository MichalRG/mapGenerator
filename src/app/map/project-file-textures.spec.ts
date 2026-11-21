import type { MapAsset } from './assets';
import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import type { MapTexture, ProjectTextures } from './textures';

/**
 * A2 T3 (AC16 to AC18): the optional top-level "textures" slot of the project file (version 1).
 * Files without textures are unchanged; Open validates the slot strictly, with located messages,
 * after the assets and before the symbols. The in-memory slot is read and written through casts,
 * because it is new in this slice.
 */

const WIDTH = 1000;
const HEIGHT = 600;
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
const WITH_TEXTURES_ORDER = [...KEY_ORDER.slice(0, 9), 'textures', ...KEY_ORDER.slice(9)];
const WITH_BOTH_ORDER = [...KEY_ORDER.slice(0, 9), 'assets', 'textures', ...KEY_ORDER.slice(9)];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_FILE = 262144;

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 8192)));
  }
  return btoa(binary);
}

function pngBytes(total = 16, tag = 0): Uint8Array {
  const bytes = new Uint8Array(total);
  bytes.set(PNG_SIGNATURE);
  bytes[8] = tag;
  return bytes;
}

const pngUrl = (total = 16, tag = 0): string => 'data:image/png;base64,' + base64Of(pngBytes(total, tag));
const svgUrl = (): string =>
  'data:image/svg+xml;base64,' +
  base64Of(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'));

const tex = (name: string, tag = 0, total = 16): MapTexture => ({ name, data: pngUrl(total, tag) });

function baseProject(): MapProject {
  return createMapProject({ width: WIDTH, height: HEIGHT });
}

function projectWith(textures: ProjectTextures | undefined, assets?: MapAsset[]): MapProject {
  const project = baseProject();
  if (textures) (project as unknown as { textures?: ProjectTextures }).textures = textures;
  if (assets) project.assets = assets;
  return project;
}

function baseObject(): Record<string, unknown> {
  return JSON.parse(serializeProject(baseProject())) as Record<string, unknown>;
}

const fileWith = (patch: Record<string, unknown>): string => JSON.stringify({ ...baseObject(), ...patch });
const withTextures = (textures: unknown, extra: Record<string, unknown> = {}): string =>
  fileWith({ textures, ...extra });

function rejected(text: string): string {
  const result = parseProjectFile(text);
  expect(result.ok, 'expected the file to be rejected').toBe(false);
  return result.ok ? '' : result.error;
}

function accepted(text: string): MapProject {
  const result = parseProjectFile(text);
  if (!result.ok) throw new Error(`expected the file to be accepted: ${result.error}`);
  return result.project;
}

const texturesOf = (project: MapProject): ProjectTextures | undefined =>
  (project as unknown as { textures?: ProjectTextures }).textures;
const entry = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: 'Grass',
  data: pngUrl(),
  ...patch,
});

describe('serializeProject with textures', () => {
  it('writes the textures slot directly before symbols, land then sea, each entry as name then data', () => {
    const land = tex('Grass', 1);
    const sea = tex('Waves', 2);
    // Set in the opposite order, so the written order cannot come from the insertion order.
    const file = JSON.parse(serializeProject(projectWith({ sea, land } as ProjectTextures))) as Record<string, unknown>;
    expect(Object.keys(file)).toEqual(WITH_TEXTURES_ORDER);
    expect(file['version']).toBe(3);
    const slot = file['textures'] as Record<string, Record<string, unknown>>;
    expect(Object.keys(slot)).toEqual(['land', 'sea']);
    expect(Object.keys(slot['land'])).toEqual(['name', 'data']);
    expect(Object.keys(slot['sea'])).toEqual(['name', 'data']);
    expect(slot).toEqual({ land, sea });
  });

  it('writes only the areas that have a texture', () => {
    const onlySea = JSON.parse(serializeProject(projectWith({ sea: tex('Waves', 2) }))) as { textures: Record<string, unknown> };
    expect(Object.keys(onlySea.textures)).toEqual(['sea']);
    const onlyLand = JSON.parse(serializeProject(projectWith({ land: tex('Grass', 1) }))) as { textures: Record<string, unknown> };
    expect(Object.keys(onlyLand.textures)).toEqual(['land']);
  });

  it('writes the slot after assets when the project also has icons', () => {
    const icon: MapAsset = { id: 'icon-1', name: 'Dragon', data: pngUrl(24, 5) };
    const file = JSON.parse(serializeProject(projectWith({ land: tex('Grass', 1) }, [icon]))) as Record<string, unknown>;
    expect(Object.keys(file)).toEqual(WITH_BOTH_ORDER);
    expect(file['assets']).toEqual([icon]);
    expect(file['textures']).toEqual({ land: tex('Grass', 1) });
  });

  it('never writes textures into the assets slot', () => {
    const file = JSON.parse(serializeProject(projectWith({ land: tex('Grass', 1) }))) as Record<string, unknown>;
    expect('assets' in file).toBe(false);
  });

  it('writes no slot for a project without textures and keeps the base key order', () => {
    for (const project of [baseProject(), projectWith({}), projectWith(undefined)]) {
      const text = serializeProject(project);
      expect(Object.keys(JSON.parse(text) as object)).toEqual(KEY_ORDER);
      expect(text.includes('"textures"')).toBe(false);
    }
  });

  it('writes a project without textures byte-identically whether or not it ever had a slot', () => {
    expect(serializeProject(projectWith({}))).toBe(serializeProject(baseProject()));
  });
});

describe('parseProjectFile with textures', () => {
  it('loads a file without the slot as a project without textures', () => {
    const project = accepted(serializeProject(baseProject()));
    expect('textures' in project).toBe(false);
  });

  it('round-trips one or both textures, with the same names and data per area', () => {
    for (const textures of [
      { land: tex('Grass', 1, 64) },
      { sea: tex('Waves', 2, 40) },
      { land: tex('Grass', 1, 64), sea: tex('Waves', 2, 40) },
    ] as ProjectTextures[]) {
      const text = serializeProject(projectWith(textures));
      const loaded = accepted(text);
      expect(texturesOf(loaded)).toEqual(textures);
      expect(serializeProject(loaded)).toBe(text);
    }
  });

  it('round-trips textures together with icons', () => {
    const icon: MapAsset = { id: 'icon-1', name: 'Dragon', data: pngUrl(24, 5) };
    const text = serializeProject(projectWith({ land: tex('Grass', 1) }, [icon]));
    const loaded = accepted(text);
    expect(loaded.assets).toEqual([icon]);
    expect(texturesOf(loaded)).toEqual({ land: tex('Grass', 1) });
    expect(serializeProject(loaded)).toBe(text);
  });

  it('rebuilds the slot and its entries as new plain objects in the order land, sea', () => {
    const loaded = accepted(withTextures({ sea: entry({ name: 'Waves' }), land: entry() }));
    const slot = texturesOf(loaded) as ProjectTextures;
    expect(Object.keys(slot)).toEqual(['land', 'sea']);
    expect(Object.keys(slot.land as MapTexture)).toEqual(['name', 'data']);
  });

  it('accepts an explicit empty slot and normalises it away', () => {
    const loaded = accepted(withTextures({}));
    expect('textures' in loaded).toBe(false);
    expect(serializeProject(loaded).includes('"textures"')).toBe(false);
    expect(serializeProject(loaded)).toBe(serializeProject(baseProject()));
  });

  it('accepts one area only and a name of exactly 100 characters', () => {
    const loaded = accepted(withTextures({ sea: entry({ name: 'n'.repeat(100) }) }));
    expect(Object.keys(texturesOf(loaded) ?? {})).toEqual(['sea']);
    expect(texturesOf(loaded)?.sea?.name.length).toBe(100);
  });
});

describe('Open: the textures slot must be valid', () => {
  it('rejects a slot that is not a plain object', () => {
    for (const value of [[], 'x', 5, null, true]) {
      expect(rejected(withTextures(value)), JSON.stringify(value)).toBe('textures must be an object');
    }
  });

  it('rejects an unknown area key, prototype names included', () => {
    expect(rejected(withTextures({ water: entry() }))).toBe('textures has an unknown key "water"');
    expect(rejected(withTextures({ land: entry(), extra: 1 }))).toBe('textures has an unknown key "extra"');
    // JSON.parse makes '__proto__' an own key; it must be rejected like any other.
    expect(rejected(fileWithRawTextures('{"__proto__":{"name":"x","data":"y"}}'))).toBe(
      'textures has an unknown key "__proto__"',
    );
    expect(rejected(withTextures({ constructor: entry() }))).toBe('textures has an unknown key "constructor"');
  });

  it('rejects an area entry that is not an object, located by its area', () => {
    for (const area of ['land', 'sea']) {
      for (const value of [null, 5, 'x', [], true]) {
        expect(rejected(withTextures({ [area]: value })), `${area} ${JSON.stringify(value)}`).toBe(
          `textures.${area} must be an object`,
        );
      }
    }
  });

  it('rejects an unknown key in an area entry', () => {
    expect(rejected(withTextures({ land: entry({ extra: 1 }) }))).toBe('textures.land has an unknown key "extra"');
    expect(rejected(withTextures({ sea: entry({ scale: 2 }) }))).toBe('textures.sea has an unknown key "scale"');
  });

  it('rejects texture names that are not 1 to 100 characters', () => {
    for (const name of ['', 'n'.repeat(101), 5, null, true, ['a']]) {
      expect(rejected(withTextures({ land: entry({ name }) })), JSON.stringify(name)).toBe(
        'textures.land.name must be a string of 1 to 100 characters',
      );
    }
    const missing = entry();
    delete missing['name'];
    expect(rejected(withTextures({ sea: missing }))).toBe('textures.sea.name must be a string of 1 to 100 characters');
  });

  it('rejects data that is not a canonical PNG base64 data URL, an SVG data URL included', () => {
    const bad: unknown[] = [
      svgUrl(),
      'data:image/gif;base64,AAAA',
      'data:image/png,AAAA',
      'data:image/png;charset=utf-8;base64,AAAA',
      'http://example.com/a.png',
      'data:image/png;base64,TW!u',
      'data:image/png;base64,TWF=',
      'data:image/png;base64,TWE',
      '',
      5,
      null,
    ];
    for (const data of bad) {
      expect(rejected(withTextures({ land: entry({ data }) })), JSON.stringify(data)).toBe(
        'textures.land.data must be a PNG data URL',
      );
    }
    const missing = entry();
    delete missing['data'];
    expect(rejected(withTextures({ sea: missing }))).toBe('textures.sea.data must be a PNG data URL');
  });

  it('rejects a texture larger than 262144 bytes and accepts one of exactly that size', () => {
    expect(rejected(withTextures({ land: entry({ data: pngUrl(MAX_FILE + 3) }) }))).toBe(
      'textures.land.data must be at most 262144 bytes',
    );
    expect(Object.keys(texturesOf(accepted(withTextures({ land: entry({ data: pngUrl(MAX_FILE) }) }))) ?? {})).toEqual(['land']);
  });

  it('rejects texture data without the PNG signature', () => {
    const data = 'data:image/png;base64,' + base64Of(new Uint8Array(16));
    expect(rejected(withTextures({ sea: entry({ data }) }))).toBe('textures.sea.data must be a PNG image');
  });

  it('checks the land entry before the sea entry', () => {
    expect(rejected(withTextures({ land: entry({ name: '' }), sea: entry({ data: 5 }) }))).toBe(
      'textures.land.name must be a string of 1 to 100 characters',
    );
  });

  it('validates the textures before the symbols', () => {
    expect(
      rejected(withTextures({ land: entry({ name: '' }) }, { symbols: [{ kind: 'dragon', x: 0, y: 0, scale: 1 }] })),
    ).toMatch(/^textures\.land\.name must be /);
  });

  it('keeps textures out of the icon rules: an icon-style entry in the slot is just an unknown key', () => {
    expect(rejected(withTextures({ land: entry({ id: 'icon-1' }) }))).toBe('textures.land has an unknown key "id"');
  });
});

/** A file whose textures slot is written as raw JSON text, so '__proto__' stays an own key. */
function fileWithRawTextures(rawSlot: string): string {
  const text = JSON.stringify(baseObject());
  return text.slice(0, -1) + ',"textures":' + rawSlot + '}';
}
