import { BIOME_TYPES, BiomeCode, TERRAIN_TYPES, TerrainCode } from './catalog';
import { createMapProject, type MapProject } from './map-project';
import {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_FORMAT,
  PROJECT_FILE_VERSION,
  parseProjectFile,
  projectFileName,
  serializeProject,
} from './project-file';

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
  'settings',
];

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Independent RFC 4648 encoder, so specs do not depend on the production codec. */
function b64(bytes: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** A valid file as a plain object, ready to be mutated into an invalid one. */
function fileObject(project: MapProject = createMapProject({ width: 20, height: 4 })): Record<string, unknown> {
  return JSON.parse(serializeProject(project)) as Record<string, unknown>;
}

function textOf(obj: Record<string, unknown>): string {
  return JSON.stringify(obj);
}

/** Returns the rejection message and fails the test if the text was accepted. */
function rejected(text: string): string {
  const result = parseProjectFile(text);
  if (result.ok) throw new Error('expected the file to be rejected');
  return result.error;
}

function accepted(text: string): MapProject {
  const result = parseProjectFile(text);
  if (!result.ok) throw new Error(`expected the file to be accepted but got: ${result.error}`);
  return result.project;
}

function withField(field: string, value: unknown, base = fileObject()): string {
  const obj = { ...base };
  if (value === undefined) delete obj[field];
  else obj[field] = value;
  return textOf(obj);
}

function paintedProject(width: number, height: number): MapProject {
  const p = createMapProject({ width, height });
  for (let i = 0; i < p.terrain.length; i++) {
    const terrain = (i * 7 + (i >> 3)) % 3;
    p.terrain[i] = terrain;
    p.biome[i] = terrain === TerrainCode.Land ? (i * 5) % 8 : BiomeCode.None;
  }
  p.settings.name = 'Painted world';
  return p;
}

function expectRoundTrip(original: MapProject): void {
  const result = parseProjectFile(serializeProject(original));
  if (!result.ok) throw new Error(`round trip rejected: ${result.error}`);
  const copy = result.project;
  expect(copy.version).toBe(1);
  expect(copy.width).toBe(original.width);
  expect(copy.height).toBe(original.height);
  expect(copy.cellSize).toBe(original.cellSize);
  expect(copy.columns).toBe(original.columns);
  expect(copy.rows).toBe(original.rows);
  expect(copy.settings.name).toBe(original.settings.name);
  expect(bytesEqual(copy.terrain, original.terrain)).toBe(true);
  expect(bytesEqual(copy.biome, original.biome)).toBe(true);
  expect(copy.terrain).not.toBe(original.terrain);
  expect(copy.biome).not.toBe(original.biome);
  expect(copy.terrain.buffer).not.toBe(original.terrain.buffer);
  expect(copy.biome.buffer).not.toBe(original.biome.buffer);
  expect(copy.terrain.buffer).not.toBe(copy.biome.buffer);
  expect(copy.symbols).toEqual([]);
  expect(copy.paths).toEqual([]);
  expect(copy.labels).toEqual([]);
}

let bigText: string | null = null;
let bigProject: MapProject | null = null;
function big(): { text: string; project: MapProject } {
  if (!bigProject || bigText === null) {
    bigProject = paintedProject(8192, 8192);
    bigText = serializeProject(bigProject);
  }
  return { text: bigText, project: bigProject };
}

function objectPrototypeSnapshot(): string {
  return Object.getOwnPropertyNames(Object.prototype).sort().join(',');
}

function expectNoPollution(before: string): void {
  expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  expect(objectPrototypeSnapshot()).toBe(before);
}

describe('project file constants', () => {
  it('exports the pinned format id, version and size limit', () => {
    expect(PROJECT_FILE_FORMAT).toBe('fantasy-map-generator/project');
    expect(PROJECT_FILE_VERSION).toBe(1);
    expect(MAX_PROJECT_FILE_BYTES).toBe(16 * 1024 * 1024);
  });
});

describe('serializeProject', () => {
  it('writes exactly the contract keys in the contract order', () => {
    const obj = JSON.parse(serializeProject(createMapProject())) as Record<string, unknown>;
    expect(Object.keys(obj)).toEqual(KEY_ORDER);
  });

  it('writes the format, version, cell size, grid and settings of a 1001x603 project', () => {
    const project = createMapProject({ width: 1001, height: 603 });
    project.settings.name = 'Odd size';
    const obj = JSON.parse(serializeProject(project)) as Record<string, unknown>;
    expect(obj['format']).toBe('fantasy-map-generator/project');
    expect(obj['version']).toBe(1);
    expect(obj['width']).toBe(1001);
    expect(obj['height']).toBe(603);
    expect(obj['cellSize']).toBe(4);
    expect(obj['columns']).toBe(Math.ceil(1001 / 4));
    expect(obj['rows']).toBe(Math.ceil(603 / 4));
    expect(obj['symbols']).toEqual([]);
    expect(obj['paths']).toEqual([]);
    expect(obj['labels']).toEqual([]);
    expect(obj['settings']).toEqual({ name: 'Odd size' });
    expect(Object.keys(obj['settings'] as object)).toEqual(['name']);
  });

  it('encodes the bytes [0,1,2,255] as the canonical base64 AAEC/w==', () => {
    expect(b64([0, 1, 2, 255])).toBe('AAEC/w==');
    const project = createMapProject({ width: 16, height: 4 });
    project.terrain.set([0, 1, 2, 255]);
    const obj = JSON.parse(serializeProject(project)) as Record<string, unknown>;
    expect(obj['terrain']).toBe('AAEC/w==');
    expect(obj['biome']).toBe('AAAAAA==');
  });

  it('pads base64 for one, two and three trailing bytes', () => {
    const one = createMapProject({ width: 4, height: 4 });
    one.terrain.set([TerrainCode.Land]);
    expect((JSON.parse(serializeProject(one)) as Record<string, unknown>)['terrain']).toBe('Ag==');

    const two = createMapProject({ width: 8, height: 4 });
    two.terrain.set([0, 1]);
    expect((JSON.parse(serializeProject(two)) as Record<string, unknown>)['terrain']).toBe('AAE=');

    const three = createMapProject({ width: 12, height: 4 });
    three.terrain.set([0, 1, 2]);
    expect((JSON.parse(serializeProject(three)) as Record<string, unknown>)['terrain']).toBe('AAEC');
  });

  it('writes base64 without whitespace for a painted project', () => {
    const obj = JSON.parse(serializeProject(paintedProject(100, 60))) as Record<string, unknown>;
    expect(obj['terrain']).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(obj['biome']).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });

  it('does not mutate its input', () => {
    const project = paintedProject(100, 60);
    const terrain = new Uint8Array(project.terrain);
    const biome = new Uint8Array(project.biome);
    const keys = Object.keys(project);
    const terrainRef = project.terrain;
    const symbols = project.symbols;
    serializeProject(project);
    expect(Object.keys(project)).toEqual(keys);
    expect(project.terrain).toBe(terrainRef);
    expect(project.symbols).toBe(symbols);
    expect(bytesEqual(project.terrain, terrain)).toBe(true);
    expect(bytesEqual(project.biome, biome)).toBe(true);
    expect(project.settings).toEqual({ name: 'Painted world' });
    expect(project.symbols).toEqual([]);
    expect(project.paths).toEqual([]);
    expect(project.labels).toEqual([]);
  });

  it('produces the same text for the same project', () => {
    const project = paintedProject(100, 60);
    expect(serializeProject(project)).toBe(serializeProject(project));
  });
});

describe('parseProjectFile round trip', () => {
  it('round-trips the default project', () => {
    expectRoundTrip(createMapProject());
  });

  it('round-trips a painted project', () => {
    expectRoundTrip(paintedProject(100, 60));
  });

  it('round-trips a 1001x603 project', () => {
    expectRoundTrip(paintedProject(1001, 603));
  });

  it('round-trips the smallest and the extreme thin projects', () => {
    expectRoundTrip(createMapProject({ width: 1, height: 1 }));
    expectRoundTrip(paintedProject(8192, 4));
    expectRoundTrip(paintedProject(4, 8192));
  });

  it('round-trips an 8192x8192 project without a call-stack error', { timeout: 120000 }, () => {
    expectRoundTrip(big().project);
  });

  it('keeps a project name of any allowed length through a round trip', () => {
    for (const name of ['', 'a', 'Name with spaces & symbols \u00e9\u4e16', 'x'.repeat(200)]) {
      const project = createMapProject({ width: 8, height: 8 });
      project.settings.name = name;
      expect(accepted(serializeProject(project)).settings.name).toBe(name);
    }
  });

  it('writes an 8192x8192 file that fits in 16 MiB', { timeout: 120000 }, () => {
    const bytes = new TextEncoder().encode(big().text).length;
    expect(bytes).toBeLessThanOrEqual(MAX_PROJECT_FILE_BYTES);
  });

  it('never throws, whatever string it receives', () => {
    const inputs = [
      '',
      ' ',
      'null',
      '[]',
      '{',
      '}{',
      '{"format":',
      '\u0000',
      '\ud800',
      'undefined',
      '{"format":"fantasy-map-generator/project","version":1}',
      '"' + 'x'.repeat(10000) + '"',
      '{"__proto__":null}',
    ];
    for (const input of inputs) {
      expect(() => parseProjectFile(input), JSON.stringify(input.slice(0, 20))).not.toThrow();
      expect(parseProjectFile(input).ok).toBe(false);
    }
  });
});

describe('parseProjectFile rejects text that is not JSON or not a project', () => {
  it('rejects empty text as not valid JSON', () => {
    expect(rejected('')).toContain('not valid JSON');
  });

  it('rejects whitespace-only text as not valid JSON', () => {
    expect(rejected('   \n\t  ')).toContain('not valid JSON');
  });

  it('rejects truncated JSON as not valid JSON', () => {
    const text = serializeProject(createMapProject({ width: 8, height: 8 }));
    expect(rejected(text.slice(0, text.length - 5))).toContain('not valid JSON');
    expect(rejected('{"format":')).toContain('not valid JSON');
  });

  it('rejects plain non-JSON text as not valid JSON', () => {
    expect(rejected('this is not a map')).toContain('not valid JSON');
    expect(rejected('{format: 1}')).toContain('not valid JSON');
  });

  it('rejects JSON that is not an object as not a Fantasy Map Generator project', () => {
    for (const text of ['null', '[]', '[1,2,3]', '42', '"text"', 'true']) {
      expect(rejected(text), text).toContain('not a Fantasy Map Generator project');
    }
  });

  it('rejects an object without a format as not a Fantasy Map Generator project', () => {
    expect(rejected('{}')).toContain('not a Fantasy Map Generator project');
    expect(rejected(withField('format', undefined))).toContain('not a Fantasy Map Generator project');
  });

  it('rejects a wrong format id as not a Fantasy Map Generator project', () => {
    for (const format of ['other/project', 'Fantasy-Map-Generator/project', '', 1, null, ['fantasy-map-generator/project']]) {
      expect(rejected(withField('format', format)), JSON.stringify(format)).toContain(
        'not a Fantasy Map Generator project',
      );
    }
  });
});

describe('parseProjectFile rejects unsupported versions', () => {
  it('rejects a missing version', () => {
    expect(rejected(withField('version', undefined))).toContain('unsupported project version');
  });

  it('rejects numbers other than 1 and includes the number', () => {
    expect(rejected(withField('version', 2))).toContain('unsupported project version');
    expect(rejected(withField('version', 2))).toContain('2');
    expect(rejected(withField('version', 0))).toContain('unsupported project version');
    expect(rejected(withField('version', 0))).toContain('0');
    expect(rejected(withField('version', 1.5))).toContain('unsupported project version');
    expect(rejected(withField('version', 1.5))).toContain('1.5');
  });

  it('rejects a version that is not the number 1', () => {
    for (const version of ['1', null, true, [1], { v: 1 }]) {
      expect(rejected(withField('version', version)), JSON.stringify(version)).toContain(
        'unsupported project version',
      );
    }
  });
});

describe('parseProjectFile rejects invalid dimensions', () => {
  function fieldError(field: string, value: unknown): string {
    return rejected(withField(field, value)).toLowerCase();
  }

  it('rejects a bad width and names the width', () => {
    for (const value of [undefined, '2048', null, 20.5, 0, -4, 8193, 100000, [20], true]) {
      expect(fieldError('width', value), String(JSON.stringify(value))).toContain('width');
    }
  });

  it('rejects a bad height and names the height', () => {
    for (const value of [undefined, '4', null, 4.5, 0, -4, 8193, 100000, [4], true]) {
      expect(fieldError('height', value), String(JSON.stringify(value))).toContain('height');
    }
  });

  it('rejects a cellSize other than 4 and names the cell size', () => {
    for (const value of [undefined, 1, 8, 3.5, '4', null, 0]) {
      expect(fieldError('cellSize', value), String(JSON.stringify(value))).toContain('cellsize');
    }
  });

  it('rejects columns that are not ceil(width/4) and names the columns', () => {
    for (const value of [undefined, 4, 6, '5', null, 5.5]) {
      expect(fieldError('columns', value), String(JSON.stringify(value))).toContain('columns');
    }
  });

  it('rejects rows that are not ceil(height/4) and names the rows', () => {
    for (const value of [undefined, 0, 2, '1', null, 1.5]) {
      expect(fieldError('rows', value), String(JSON.stringify(value))).toContain('rows');
    }
  });

  it('rejects columns that do not match a width that is not a multiple of 4', () => {
    const base = fileObject(createMapProject({ width: 1001, height: 603 }));
    expect(rejected(withField('columns', 250, base)).toLowerCase()).toContain('columns');
    expect(rejected(withField('rows', 150, base)).toLowerCase()).toContain('rows');
  });

  it('accepts the JSON number 2048.0 as a width', () => {
    const project = createMapProject({ width: 2048, height: 4 });
    const text = textOf(fileObject(project));
    const edited = text.replace('"width":2048,', '"width":2048.0,');
    expect(edited).not.toBe(text);
    expect(accepted(edited).width).toBe(2048);
  });

  it('accepts the largest and smallest dimensions', () => {
    expect(accepted(serializeProject(createMapProject({ width: 8192, height: 4 }))).width).toBe(8192);
    expect(accepted(serializeProject(createMapProject({ width: 1, height: 1 }))).columns).toBe(1);
  });
});

describe('parseProjectFile rejects invalid rasters', () => {
  // 20x4 is a 5x1 grid: five bytes encode to eight characters with one padding character.
  const grid = () => fileObject(createMapProject({ width: 20, height: 4 }));
  const rasterError = (field: 'terrain' | 'biome', value: unknown): string =>
    rejected(withField(field, value, grid())).toLowerCase();

  it('rejects a missing terrain or biome raster', () => {
    expect(rasterError('terrain', undefined)).toContain('terrain');
    expect(rasterError('biome', undefined)).toContain('biome');
  });

  it('rejects a raster that is not a string', () => {
    for (const value of [5, null, ['AAAAAAA='], { a: 1 }, true]) {
      expect(rasterError('terrain', value), JSON.stringify(value)).toContain('terrain');
      expect(rasterError('biome', value), JSON.stringify(value)).toContain('biome');
    }
  });

  it('accepts the canonical encoding of a raster of the right length', () => {
    const base = grid();
    expect(base['terrain']).toBe('AAAAAAA=');
    expect(accepted(textOf(base)).terrain.length).toBe(5);
  });

  it('rejects base64 that contains whitespace', () => {
    for (const value of ['AAAA AAA=', 'AAAAAAA=\n', ' AAAAAAA=', 'AAAA\nAAA=', 'AAAA\tAAA=']) {
      expect(rasterError('terrain', value), JSON.stringify(value)).toContain('terrain');
      expect(rasterError('biome', value), JSON.stringify(value)).toContain('biome');
    }
  });

  it('rejects base64 with padding in the middle or too much padding', () => {
    for (const value of ['AA=AAAA=', 'AAAAAAA==', 'AAAAAAA===', 'AAAAA===', '=AAAAAAA', 'AAAAAA==AAAA']) {
      expect(rasterError('terrain', value), value).toContain('terrain');
      expect(rasterError('biome', value), value).toContain('biome');
    }
  });

  it('rejects base64 whose length is not a multiple of 4', () => {
    for (const value of ['AAAAAAA', 'AAAAAA', 'AAAAA', 'AAA']) {
      expect(rasterError('terrain', value), value).toContain('terrain');
      expect(rasterError('biome', value), value).toContain('biome');
    }
  });

  it('rejects characters outside the base64 alphabet', () => {
    for (const value of ['AAAA-AA=', 'AAAA_AA=', 'AAAA*AA=', 'AAAAAAA!', '\u00c4AAAAAA=', 'AAAA.AA=']) {
      expect(rasterError('terrain', value), value).toContain('terrain');
      expect(rasterError('biome', value), value).toContain('biome');
    }
  });

  it('rejects a raster that decodes to the wrong number of bytes', () => {
    for (const bytes of [[], [0], [0, 0, 0, 0], [0, 0, 0, 0, 0, 0], new Array<number>(9).fill(0)]) {
      const value = b64(bytes);
      expect(rasterError('terrain', value), `${bytes.length} bytes`).toContain('terrain');
      expect(rasterError('biome', value), `${bytes.length} bytes`).toContain('biome');
    }
  });

  it('rejects a terrain code just above the catalog range', () => {
    const tooHigh = Math.max(...TERRAIN_TYPES.map((e) => e.code)) + 1;
    expect(rasterError('terrain', b64([0, 0, 0, tooHigh, 0]))).toContain('terrain');
    expect(rasterError('terrain', b64([255, 0, 0, 0, 0]))).toContain('terrain');
  });

  it('rejects a biome code just above the catalog range', () => {
    const tooHigh = Math.max(...BIOME_TYPES.map((e) => e.code)) + 1;
    const land = [2, 2, 2, 2, 2];
    const base = { ...grid(), terrain: b64(land) };
    expect(rejected(withField('biome', b64([0, 0, 0, tooHigh, 0]), base)).toLowerCase()).toContain('biome');
    expect(rejected(withField('biome', b64([255, 0, 0, 0, 0]), base)).toLowerCase()).toContain('biome');
  });

  it('accepts every terrain code of the catalog', () => {
    for (const entry of TERRAIN_TYPES) {
      const project = accepted(withField('terrain', b64([entry.code, 0, 0, 0, 0]), grid()));
      expect(project.terrain[0]).toBe(entry.code);
    }
  });

  it('accepts Land with every biome code of the catalog', () => {
    for (const entry of BIOME_TYPES) {
      const base = { ...grid(), terrain: b64([2, 2, 2, 2, 2]), biome: b64([entry.code, 0, 0, 0, entry.code]) };
      const project = accepted(textOf(base));
      expect(project.biome[0]).toBe(entry.code);
      expect(project.biome[4]).toBe(entry.code);
    }
  });

  it('accepts Land with the biome None', () => {
    const base = { ...grid(), terrain: b64([2, 2, 2, 2, 2]), biome: b64([0, 0, 0, 0, 0]) };
    const project = accepted(textOf(base));
    expect(Array.from(project.terrain)).toEqual([2, 2, 2, 2, 2]);
  });

  it('rejects a Sea cell that has a biome other than None', () => {
    const base = { ...grid(), terrain: b64([0, 0, 0, 0, 0]), biome: b64([BiomeCode.Grass, 0, 0, 0, 0]) };
    expect(rejected(textOf(base)).toLowerCase()).toMatch(/terrain|biome/);
  });

  it('rejects a Water cell that has a biome other than None', () => {
    const base = { ...grid(), terrain: b64([2, 2, 2, 2, 1]), biome: b64([0, 0, 0, 0, BiomeCode.Sand]) };
    expect(rejected(textOf(base)).toLowerCase()).toMatch(/terrain|biome/);
  });
});

describe('parseProjectFile rejects invalid slots', () => {
  const slots = ['symbols', 'paths', 'labels'] as const;

  it('rejects a missing symbols, paths or labels field', () => {
    for (const slot of slots) {
      expect(rejected(withField(slot, undefined)).length, slot).toBeGreaterThan(0);
    }
  });

  it('rejects symbols, paths and labels that are not arrays', () => {
    for (const slot of slots) {
      for (const value of [{}, 'none', 0, null, true]) {
        expect(rejected(withField(slot, value)).length, `${slot}=${JSON.stringify(value)}`).toBeGreaterThan(0);
      }
    }
  });

  it('rejects a non-empty symbols array as not supported by this version', () => {
    expect(rejected(withField('symbols', [{}]))).toContain('symbols are not supported by this version');
    expect(rejected(withField('symbols', [1, 2]))).toContain('symbols are not supported by this version');
  });

  it('rejects a non-empty paths array as not supported by this version', () => {
    expect(rejected(withField('paths', [{}]))).toContain('paths are not supported by this version');
  });

  it('rejects a non-empty labels array as not supported by this version', () => {
    expect(rejected(withField('labels', ['x']))).toContain('labels are not supported by this version');
  });

  it('accepts a file whose symbols, paths and labels are all empty arrays', () => {
    const project = accepted(textOf(fileObject()));
    expect(project.symbols).toEqual([]);
    expect(project.paths).toEqual([]);
    expect(project.labels).toEqual([]);
  });
});

describe('parseProjectFile rejects unknown keys and bad settings', () => {
  it('rejects an unknown top-level key and names it', () => {
    const base = { ...fileObject(), extraKey: 1 };
    expect(rejected(textOf(base))).toContain('extraKey');
  });

  it('rejects the top-level JSON key __proto__ without polluting Object.prototype', () => {
    const before = objectPrototypeSnapshot();
    const text = textOf(fileObject()).replace('{', '{"__proto__":{"polluted":true},');
    expect(text).toContain('"__proto__"');
    expect(rejected(text)).toContain('__proto__');
    expectNoPollution(before);
  });

  it('rejects the top-level JSON key constructor without polluting Object.prototype', () => {
    const before = objectPrototypeSnapshot();
    const text = textOf(fileObject()).replace('{', '{"constructor":{"prototype":{"polluted":true}},');
    expect(rejected(text)).toContain('constructor');
    expectNoPollution(before);
  });

  it('rejects the top-level JSON key prototype without polluting Object.prototype', () => {
    const before = objectPrototypeSnapshot();
    const text = textOf(fileObject()).replace('{', '{"prototype":{"polluted":true},');
    expect(rejected(text)).toContain('prototype');
    expectNoPollution(before);
  });

  it('rejects a missing settings object', () => {
    expect(rejected(withField('settings', undefined)).length).toBeGreaterThan(0);
  });

  it('rejects settings that is not a plain object', () => {
    for (const value of [null, [], ['name'], 'name', 5, true]) {
      expect(rejected(withField('settings', value)).length, JSON.stringify(value)).toBeGreaterThan(0);
    }
  });

  it('rejects an extra settings key', () => {
    expect(rejected(withField('settings', { name: 'x', theme: 'dark' })).length).toBeGreaterThan(0);
  });

  it('rejects a __proto__ key inside settings without polluting Object.prototype', () => {
    const before = objectPrototypeSnapshot();
    const text = textOf(fileObject()).replace('"settings":{', '"settings":{"__proto__":{"polluted":true},');
    expect(text).toContain('"__proto__"');
    expect(rejected(text).length).toBeGreaterThan(0);
    expectNoPollution(before);
  });

  it('rejects a __proto__ key inside settings even when the name is valid', () => {
    const before = objectPrototypeSnapshot();
    const text = textOf(fileObject()).replace('"settings":{', '"settings":{"__proto__":{"name":"x"},');
    expect(rejected(text).length).toBeGreaterThan(0);
    expectNoPollution(before);
  });

  it('rejects a missing or non-string settings.name', () => {
    for (const settings of [{}, { name: 5 }, { name: null }, { name: ['x'] }, { name: { a: 1 } }]) {
      expect(rejected(withField('settings', settings)).length, JSON.stringify(settings)).toBeGreaterThan(0);
    }
  });

  it('rejects a settings.name longer than 200 characters', () => {
    expect(rejected(withField('settings', { name: 'a'.repeat(201) })).length).toBeGreaterThan(0);
  });

  it('accepts an empty settings.name and one of exactly 200 characters', () => {
    expect(accepted(withField('settings', { name: '' })).settings.name).toBe('');
    expect(accepted(withField('settings', { name: 'a'.repeat(200) })).settings.name).toBe('a'.repeat(200));
  });

  it('leaves Object.prototype unchanged after parsing hostile inputs', () => {
    const before = objectPrototypeSnapshot();
    const hostile = [
      '{"__proto__":{"polluted":true}}',
      '{"constructor":{"prototype":{"polluted":true}}}',
      '{"format":"fantasy-map-generator/project","__proto__":{"polluted":true}}',
      textOf(fileObject()).replace('"settings":{', '"settings":{"constructor":{"prototype":{"polluted":true}},'),
    ];
    for (const text of hostile) parseProjectFile(text);
    expectNoPollution(before);
  });
});

describe('parseProjectFile size limit', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects text longer than MAX_PROJECT_FILE_BYTES as larger than 16 MiB without calling JSON.parse', () => {
    const parse = vi.spyOn(JSON, 'parse');
    const text = ' '.repeat(MAX_PROJECT_FILE_BYTES + 1);
    const result = parseProjectFile(text);
    const parseCalls = parse.mock.calls.length;
    parse.mockRestore();
    expect(parseCalls).toBe(0);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('larger than 16 MiB');
  });

  it('passes the size check for text of exactly MAX_PROJECT_FILE_BYTES', () => {
    const base = serializeProject(createMapProject({ width: 8, height: 8 }));
    const text = base + ' '.repeat(MAX_PROJECT_FILE_BYTES - base.length);
    expect(text.length).toBe(MAX_PROJECT_FILE_BYTES);
    const parse = vi.spyOn(JSON, 'parse');
    const result = parseProjectFile(text);
    const parseCalls = parse.mock.calls.length;
    parse.mockRestore();
    expect(parseCalls).toBeGreaterThan(0);
    if (!result.ok) expect(result.error).not.toContain('larger than 16 MiB');
    expect(result.ok).toBe(true);
  });
});

describe('parseProjectFile result shape', () => {
  const text = serializeProject(paintedProject(100, 60));

  it('returns a project shaped like createMapProject output', () => {
    const project = accepted(text);
    const reference = createMapProject({ width: 100, height: 60 });
    expect(Object.keys(project).sort()).toEqual(Object.keys(reference).sort());
    expect(project.version).toBe(1);
    expect(project.cellSize).toBe(4);
    expect(project.columns).toBe(25);
    expect(project.rows).toBe(15);
    expect(project.settings).toEqual({ name: 'Painted world' });
    expect(Object.keys(project.settings)).toEqual(['name']);
    expect(Object.getPrototypeOf(project)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(project.settings)).toBe(Object.prototype);
    expect(project.symbols).toEqual([]);
    expect(project.paths).toEqual([]);
    expect(project.labels).toEqual([]);
    expect(Array.isArray(project.symbols)).toBe(true);
  });

  it('shares no references between two parses of the same text', () => {
    const a = accepted(text);
    const b = accepted(text);
    expect(a).not.toBe(b);
    expect(a.settings).not.toBe(b.settings);
    expect(a.symbols).not.toBe(b.symbols);
    expect(a.paths).not.toBe(b.paths);
    expect(a.labels).not.toBe(b.labels);
    expect(a.terrain).not.toBe(b.terrain);
    expect(a.biome).not.toBe(b.biome);
    expect(a.terrain.buffer).not.toBe(b.terrain.buffer);
    expect(a.biome.buffer).not.toBe(b.biome.buffer);
    expect(a.terrain.buffer).not.toBe(a.biome.buffer);
  });

  it('keeps one parsed project independent of another when it is edited', () => {
    const a = accepted(text);
    const b = accepted(text);
    a.terrain[0] = 1;
    a.symbols.push('x');
    a.settings.name = 'changed';
    expect(b.terrain[0]).not.toBe(1);
    expect(b.symbols).toEqual([]);
    expect(b.settings.name).toBe('Painted world');
  });
});

describe('projectFileName', () => {
  it('turns the default name into untitled-map.json', () => {
    expect(projectFileName('Untitled map', 'json')).toBe('untitled-map.json');
  });

  it('trims, lowercases and replaces unsafe runs with a dash', () => {
    expect(projectFileName('  My World! ', 'png')).toBe('my-world.png');
    expect(projectFileName('a b   c', 'json')).toBe('a-b-c.json');
    expect(projectFileName('Hello, World?!', 'json')).toBe('hello-world.json');
  });

  it('removes path traversal', () => {
    expect(projectFileName('../../etc/passwd', 'json')).toBe('etc-passwd.json');
    expect(projectFileName('..\\..\\windows\\system32', 'json')).toBe('windows-system32.json');
  });

  it('falls back to untitled-map for empty or fully unsafe names', () => {
    expect(projectFileName('', 'json')).toBe('untitled-map.json');
    expect(projectFileName('***', 'json')).toBe('untitled-map.json');
    expect(projectFileName('   ', 'png')).toBe('untitled-map.png');
    expect(projectFileName('..', 'png')).toBe('untitled-map.png');
  });

  it('keeps letters, digits, underscores and dashes', () => {
    expect(projectFileName('a__b--c_9', 'json')).toBe('a__b--c_9.json');
    expect(projectFileName('___', 'json')).toBe('___.json');
  });

  it('strips leading and trailing dashes', () => {
    expect(projectFileName('--x--', 'json')).toBe('x.json');
    expect(projectFileName('!x!', 'json')).toBe('x.json');
  });

  it('replaces non-ASCII characters', () => {
    expect(projectFileName('\u00dcn\u00ef c\u00f6d\u00e9', 'json')).toBe('n-c-d.json');
    expect(projectFileName('\u4e16\u754c', 'json')).toBe('untitled-map.json');
  });

  it('truncates to 100 characters and strips a trailing dash again', () => {
    expect(projectFileName('a'.repeat(150), 'json')).toBe(`${'a'.repeat(100)}.json`);
    expect(projectFileName(`${'a'.repeat(99)}-${'b'.repeat(10)}`, 'png')).toBe(`${'a'.repeat(99)}.png`);
  });

  it('never returns a name with a path separator, dot-dot, colon, control character or whitespace', () => {
    const names = [
      'a/b',
      'a\\b',
      '../x',
      'C:\\Windows\\x',
      'con:aux',
      'tab\there',
      'new\nline',
      '\u0000\u0001',
      'x'.repeat(500),
      ' lead and trail ',
      'dots...dots',
      '.hidden',
      'Name.json',
      '<script>alert(1)</script>',
      '%2e%2e%2f',
      '\u202eevil',
    ];
    for (const name of names) {
      for (const ext of ['json', 'png'] as const) {
        const file = projectFileName(name, ext);
        expect(file, JSON.stringify(name)).toMatch(new RegExp(`^[a-z0-9_-]{1,100}\\.${ext}$`));
        const base = file.slice(0, file.length - ext.length - 1);
        expect(base.startsWith('-'), file).toBe(false);
        expect(base.endsWith('-'), file).toBe(false);
        expect(file).not.toContain('..');
        expect(file).not.toMatch(/[/\\:\s]/);
      }
    }
  });
});
