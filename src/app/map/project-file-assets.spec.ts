import type { MapAsset } from './assets';
import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from './symbols';

/**
 * A1 T5: the optional top-level "assets" slot and the custom symbol {asset, x, y, scale} in the
 * project file (version 1). Files without icons are unchanged; Open validates assets strictly, with
 * located messages, before the symbols. The in-memory slot and symbol shapes are written through casts
 * because they are new in this slice.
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
const WITH_ASSETS_ORDER = [...KEY_ORDER.slice(0, 9), 'assets', ...KEY_ORDER.slice(9)];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';
const MAX_FILE = 262144;

function base64Of(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 8192)));
  }
  return btoa(binary);
}

function pngBytes(total = 16): Uint8Array {
  const bytes = new Uint8Array(total);
  bytes.set(PNG_SIGNATURE);
  return bytes;
}

const pngUrl = (total = 16): string => 'data:image/png;base64,' + base64Of(pngBytes(total));
const svgUrl = (text = SVG_TEXT): string => 'data:image/svg+xml;base64,' + base64Of(new TextEncoder().encode(text));

function asset(id: string, name: string, data: string): MapAsset {
  return { id, name, data };
}

const custom = (assetId: string, x = 100, y = 100, scale = 1): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset: assetId, x, y, scale }) as unknown as PlacedSymbol;

function baseProject(): MapProject {
  return createMapProject({ width: WIDTH, height: HEIGHT });
}

function projectWith(assets: MapAsset[] | undefined, symbols: PlacedSymbol[] = []): MapProject {
  const project = baseProject();
  if (assets) (project as unknown as { assets?: MapAsset[] }).assets = assets;
  project.symbols.push(...symbols);
  return project;
}

function baseObject(): Record<string, unknown> {
  return JSON.parse(serializeProject(baseProject())) as Record<string, unknown>;
}

function fileWith(patch: Record<string, unknown>): string {
  return JSON.stringify({ ...baseObject(), ...patch });
}

const withAssets = (assets: unknown, symbols: unknown = []): string => fileWith({ assets, symbols });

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

const assetsOf = (project: MapProject): unknown => (project as unknown as { assets?: unknown }).assets;
const entry = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'icon-1',
  name: 'Dragon',
  data: pngUrl(),
  ...patch,
});
const validSymbol = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  asset: 'icon-1',
  x: 10,
  y: 20,
  scale: 1,
  ...patch,
});

describe('serializeProject with icons', () => {
  it('writes no assets slot for a project without icons, an empty slot or a removed slot', () => {
    const withIcon = serializeProject(projectWith([asset('icon-1', 'Dragon', pngUrl())]));
    expect(withIcon.includes('"assets"'), 'an icon is written').toBe(true);
    for (const project of [baseProject(), projectWith([])]) {
      const text = serializeProject(project);
      expect(Object.keys(JSON.parse(text) as object)).toEqual(KEY_ORDER);
      expect(text.includes('"assets"')).toBe(false);
    }
  });

  it('writes assets directly before symbols, with the keys id, name and data in that order', () => {
    const a = asset('icon-1', 'Dragon', pngUrl());
    const b = asset('icon-2', 'Tree', svgUrl());
    const file = JSON.parse(serializeProject(projectWith([a, b]))) as Record<string, unknown>;
    expect(Object.keys(file)).toEqual(WITH_ASSETS_ORDER);
    expect(file['version']).toBe(3);
    const list = file['assets'] as Record<string, unknown>[];
    expect(list.map((e) => Object.keys(e))).toEqual([
      ['id', 'name', 'data'],
      ['id', 'name', 'data'],
    ]);
    expect(list).toEqual([a, b]);
  });

  it('writes a custom symbol as {asset, x, y, scale} and a built-in as {kind, x, y, scale}', () => {
    const project = projectWith(
      [asset('icon-1', 'Dragon', pngUrl())],
      [custom('icon-1', 10, 20, 1.5), { kind: 'castle', x: 30, y: 40, scale: 1 }],
    );
    const file = JSON.parse(serializeProject(project)) as { symbols: Record<string, unknown>[] };
    expect(file.symbols.map((s) => Object.keys(s))).toEqual([
      ['asset', 'x', 'y', 'scale'],
      ['kind', 'x', 'y', 'scale'],
    ]);
    expect(file.symbols).toEqual([
      { asset: 'icon-1', x: 10, y: 20, scale: 1.5 },
      { kind: 'castle', x: 30, y: 40, scale: 1 },
    ]);
  });
});

describe('parseProjectFile with icons', () => {
  it('loads a file without assets and a file with an empty assets array as a project without icons', () => {
    for (const text of [serializeProject(baseProject()), withAssets([])]) {
      const project = accepted(text);
      expect('assets' in project).toBe(false);
      expect(project.symbols).toEqual([]);
    }
  });

  it('round-trips a PNG icon, an SVG icon, an unused icon and placed custom symbols', () => {
    const assets = [
      asset('icon-1', 'Dragon', pngUrl(64)),
      asset('icon-2', 'Tree', svgUrl()),
      asset('icon-3', 'Unused', pngUrl(24)),
    ];
    const symbols = [
      custom('icon-1', 10, 20, 1.5),
      { kind: 'castle', x: 30, y: 40, scale: 1 } as PlacedSymbol,
      custom('icon-2', 50, 60, 0.5),
    ];
    const text = serializeProject(projectWith(assets, symbols));
    const loaded = accepted(text);
    expect(assetsOf(loaded)).toEqual(assets);
    expect(loaded.symbols).toEqual(symbols);
    expect(serializeProject(loaded)).toBe(text);
  });

  it('rebuilds icons and symbols as new plain objects', () => {
    const loaded = accepted(serializeProject(projectWith([asset('icon-1', 'Dragon', pngUrl())], [custom('icon-1')])));
    const list = assetsOf(loaded) as MapAsset[];
    expect(Object.keys(list[0])).toEqual(['id', 'name', 'data']);
    expect(Object.keys(loaded.symbols[0]).sort()).toEqual(['asset', 'kind', 'scale', 'x', 'y']);
  });

  it('accepts unused icons and a built-in symbol next to custom ones', () => {
    const project = accepted(withAssets([entry(), entry({ id: 'icon-2' })], [{ kind: 'tower', x: 1, y: 2, scale: 1 }]));
    expect((assetsOf(project) as MapAsset[]).length).toBe(2);
    expect(project.symbols).toEqual([{ kind: 'tower', x: 1, y: 2, scale: 1 }]);
  });
});

describe('Open: the assets slot must be valid', () => {
  it('rejects an assets slot that is not an array', () => {
    for (const value of [{}, 'x', 5, null, true]) {
      expect(rejected(withAssets(value)), JSON.stringify(value)).toBe('assets must be an array');
    }
  });

  it('rejects more than 64 entries before looking at them', () => {
    expect(rejected(withAssets(new Array(65).fill(null)))).toBe('assets must have at most 64 entries');
    const sixtyFour = Array.from({ length: 64 }, (_, i) => entry({ id: `icon-${i + 1}` }));
    expect((assetsOf(accepted(withAssets(sixtyFour))) as unknown[]).length).toBe(64);
  });

  it('rejects an entry that is not an object, located by its index', () => {
    for (const value of [null, 5, 'x', [], true]) {
      expect(rejected(withAssets([entry(), value])), JSON.stringify(value)).toBe('assets[1] must be an object');
    }
  });

  it('rejects an unknown key in an entry', () => {
    expect(rejected(withAssets([entry({ extra: 1 })]))).toBe('assets[0] has an unknown key "extra"');
  });

  it('rejects ids of the wrong shape, missing ids and ids that are not unique', () => {
    for (const id of ['', '-a', '_a', 'a b', 'a.b', 'x'.repeat(65), 5, null, true, ['icon-1']]) {
      expect(rejected(withAssets([entry({ id })])), JSON.stringify(id)).toMatch(/^assets\[0\]\.id must be /);
    }
    const missing = entry();
    delete missing['id'];
    expect(rejected(withAssets([missing]))).toMatch(/^assets\[0\]\.id must be /);
    expect(rejected(withAssets([entry({ id: '__proto__' })]))).toMatch(/^assets\[0\]\.id must be /);
    expect(rejected(withAssets([entry(), entry({ name: 'Other' })]))).toBe('assets[1].id must be unique');
  });

  it('rejects names that are not 1 to 100 characters', () => {
    for (const name of ['', 'n'.repeat(101), 5, null]) {
      expect(rejected(withAssets([entry({ name })])), JSON.stringify(name)).toMatch(/^assets\[0\]\.name must be /);
    }
    expect((assetsOf(accepted(withAssets([entry({ name: 'n'.repeat(100) })]))) as MapAsset[])[0].name.length).toBe(100);
  });

  it('rejects data that is not a canonical PNG or SVG base64 data URL', () => {
    const bad: unknown[] = [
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
      expect(rejected(withAssets([entry({ data })])), JSON.stringify(data)).toBe(
        'assets[0].data must be a PNG or SVG data URL',
      );
    }
    const missing = entry();
    delete missing['data'];
    expect(rejected(withAssets([missing]))).toBe('assets[0].data must be a PNG or SVG data URL');
  });

  it('rejects an icon larger than 262144 bytes and accepts one of exactly that size', () => {
    expect(rejected(withAssets([entry({ data: pngUrl(MAX_FILE + 3) })]))).toBe(
      'assets[0].data must be at most 262144 bytes',
    );
    expect((assetsOf(accepted(withAssets([entry({ data: pngUrl(MAX_FILE) })]))) as unknown[]).length).toBe(1);
  });

  it('rejects PNG data without the PNG signature', () => {
    const data = 'data:image/png;base64,' + base64Of(new Uint8Array(16));
    expect(rejected(withAssets([entry({ data })]))).toBe('assets[0].data must be a PNG image');
  });

  it('rejects SVG data that is not an SVG image', () => {
    const notUtf8 = 'data:image/svg+xml;base64,' + base64Of(new Uint8Array([0xff, 0xfe, 0xfd]));
    const noRoot = svgUrl('<html><body>hello</body></html>');
    expect(rejected(withAssets([entry({ data: notUtf8 })]))).toBe('assets[0].data must be an SVG image');
    expect(rejected(withAssets([entry({ data: noRoot })]))).toBe('assets[0].data must be an SVG image');
  });

  it('rejects an unsafe SVG with the located scan message', () => {
    const scripted = svgUrl(SVG_TEXT.replace('<rect', '<script>x()</script><rect'));
    const external = svgUrl(SVG_TEXT.replace('<rect', '<image href="http://example.com/a.png"/><rect'));
    for (const data of [scripted, external]) {
      expect(rejected(withAssets([entry(), entry({ id: 'icon-2', data })]))).toMatch(
        /^assets\[1\]\.data must be a safe SVG image: the SVG /,
      );
    }
    expect((assetsOf(accepted(withAssets([entry({ data: svgUrl() })]))) as unknown[]).length).toBe(1);
  });

  it('rejects icons that hold more than 4 MiB of image data together, and accepts a smaller total', () => {
    const big = pngUrl(MAX_FILE);
    const many = (n: number): unknown[] => Array.from({ length: n }, (_, i) => entry({ id: `icon-${i + 1}`, data: big }));
    expect(rejected(withAssets(many(13)))).toBe('assets must hold at most 4 MiB of image data');
    expect((assetsOf(accepted(withAssets(many(11)))) as unknown[]).length).toBe(11);
  }, 30_000);

  it('validates the assets before the symbols', () => {
    expect(rejected(withAssets([entry({ id: '' })], [{ kind: 'dragon', x: 0, y: 0, scale: 1 }]))).toMatch(
      /^assets\[0\]\.id must be /,
    );
  });
});

describe('Open: symbols that refer to icons', () => {
  it('rejects a symbol that has both kind and asset', () => {
    expect(rejected(withAssets([entry()], [validSymbol({ kind: 'mountain' })]))).toBe(
      'symbols[0] must have either kind or asset, not both',
    );
  });

  it('rejects an asset that is not the id of an icon in assets', () => {
    for (const asset of ['icon-9', '', 5, null, '__proto__', 'toString', 'constructor']) {
      expect(rejected(withAssets([entry()], [validSymbol({ asset })])), JSON.stringify(asset)).toBe(
        'symbols[0].asset must be the id of an entry in assets',
      );
    }
    expect(rejected(fileWith({ symbols: [validSymbol()] }))).toBe('symbols[0].asset must be the id of an entry in assets');
  });

  it('keeps the existing message for a symbol with neither kind nor asset', () => {
    expect(rejected(withAssets([entry()], [{ x: 1, y: 2, scale: 1 }]))).toBe(
      'symbols[0].kind must be a known symbol kind',
    );
  });

  it('checks x, y and scale of a custom symbol like those of a built-in', () => {
    expect(rejected(withAssets([entry()], [validSymbol({ x: -1 })]))).toBe(
      `symbols[0].x must be a number from 0 to ${WIDTH}`,
    );
    expect(rejected(withAssets([entry()], [validSymbol({ y: HEIGHT + 1 })]))).toBe(
      `symbols[0].y must be a number from 0 to ${HEIGHT}`,
    );
    expect(rejected(withAssets([entry()], [validSymbol({ scale: 0 })]))).toMatch(/^symbols\[0\]\.scale must be a number from /);
    expect(rejected(withAssets([entry()], [validSymbol({ extra: 1 })]))).toBe('symbols[0] has an unknown key "extra"');
  });

  it('loads a custom symbol as a symbol that refers to its icon', () => {
    const project = accepted(withAssets([entry()], [validSymbol({ x: 10, y: 20, scale: 1.5 })]));
    expect(project.symbols).toEqual([custom('icon-1', 10, 20, 1.5)]);
  });
});
