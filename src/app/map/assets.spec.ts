import {
  DEFAULT_ICON_NAME,
  MAX_ICONS,
  MAX_ICON_DATA_TOTAL,
  MAX_ICON_FILE_BYTES,
  MAX_ICON_NAME_LENGTH,
  PNG_DATA_URL_PREFIX,
  PNG_SIGNATURE,
  SVG_DATA_URL_PREFIX,
  findProjectAsset,
  iconContentProblem,
  iconDataTotal,
  iconDataUrl,
  iconFileKind,
  iconLimitProblem,
  iconNameFromFileName,
  isAssetId,
  isPngSignature,
  nextIconId,
  parseIconDataUrl,
  projectAssets,
  type MapAsset,
} from './assets';
import { createMapProject, type MapProject } from './map-project';

/** The pure icon asset rules (A1 T3): names, file kinds, content checks, data URLs, ids and limits. */

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SVG_TEXT = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>';
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

function binaryString(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return out;
}

function asset(id: string, data = 'data:image/png;base64,AAAA'): MapAsset {
  return { id, name: id, data };
}

/** The MapProject.assets slot is new in this slice, so it is written through a cast. */
function withAssets(assets: MapAsset[] | undefined): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  if (assets) (project as unknown as { assets?: MapAsset[] }).assets = assets;
  return project;
}

describe('icon limits', () => {
  it('are the limits of the specification', () => {
    expect(MAX_ICON_FILE_BYTES).toBe(262144);
    expect(MAX_ICONS).toBe(64);
    expect(MAX_ICON_DATA_TOTAL).toBe(4194304);
    expect(MAX_ICON_NAME_LENGTH).toBe(100);
    expect(DEFAULT_ICON_NAME).toBe('Icon');
    expect(PNG_DATA_URL_PREFIX).toBe('data:image/png;base64,');
    expect(SVG_DATA_URL_PREFIX).toBe('data:image/svg+xml;base64,');
    expect(Array.from(PNG_SIGNATURE)).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  });
});

describe('iconNameFromFileName', () => {
  it('drops the last extension', () => {
    expect(iconNameFromFileName('dragon.png')).toBe('dragon');
    expect(iconNameFromFileName('big.red.dragon.svg')).toBe('big.red.dragon');
    expect(iconNameFromFileName('Tower.PNG')).toBe('Tower');
    expect(iconNameFromFileName('noextension')).toBe('noextension');
  });

  it('trims the name', () => {
    expect(iconNameFromFileName('  old keep  .png')).toBe('old keep');
  });

  it('uses Icon for an empty name', () => {
    expect(iconNameFromFileName('')).toBe('Icon');
    expect(iconNameFromFileName('.png')).toBe('Icon');
    expect(iconNameFromFileName('   .svg')).toBe('Icon');
    expect(iconNameFromFileName('   ')).toBe('Icon');
  });

  it('cuts long names to 100 characters', () => {
    const name = iconNameFromFileName('x'.repeat(150) + '.png');
    expect(name).toBe('x'.repeat(100));
  });

  it('never ends a cut name with half a surrogate pair', () => {
    const name = iconNameFromFileName('a'.repeat(99) + '😀' + 'b'.repeat(10) + '.png');
    expect(name.length).toBeLessThanOrEqual(100);
    const last = name.charCodeAt(name.length - 1);
    expect(last >= 0xd800 && last <= 0xdbff, 'last unit is a lone high surrogate').toBe(false);
    expect(name.startsWith('a'.repeat(99))).toBe(true);
  });
});

describe('iconFileKind', () => {
  it('trusts a PNG or SVG MIME type', () => {
    expect(iconFileKind('dragon.png', 'image/png')).toBe('png');
    expect(iconFileKind('dragon.svg', 'image/svg+xml')).toBe('svg');
    expect(iconFileKind('dragon', 'image/png')).toBe('png');
  });

  it('falls back to the extension for an empty or generic MIME type, in any case', () => {
    expect(iconFileKind('a.png', '')).toBe('png');
    expect(iconFileKind('a.PNG', '')).toBe('png');
    expect(iconFileKind('a.svg', '')).toBe('svg');
    expect(iconFileKind('a.SVG', 'application/octet-stream')).toBe('svg');
    expect(iconFileKind('a.png', 'application/octet-stream')).toBe('png');
  });

  it('rejects other types, also when the extension says PNG or SVG', () => {
    expect(iconFileKind('a.gif', 'image/gif')).toBeNull();
    expect(iconFileKind('a.png', 'text/plain')).toBeNull();
    expect(iconFileKind('a.svg', 'text/html')).toBeNull();
    expect(iconFileKind('a.txt', '')).toBeNull();
    expect(iconFileKind('a.gif', '')).toBeNull();
    expect(iconFileKind('png', '')).toBeNull();
  });
});

describe('isPngSignature', () => {
  it('accepts the eight signature bytes at the start', () => {
    expect(isPngSignature(PNG_BYTES)).toBe(true);
    expect(isPngSignature(PNG_BYTES.slice(0, 8))).toBe(true);
  });

  it('rejects a short, empty or altered signature', () => {
    expect(isPngSignature(PNG_BYTES.slice(0, 7))).toBe(false);
    expect(isPngSignature(new Uint8Array(0))).toBe(false);
    const altered = PNG_BYTES.slice();
    altered[7] = 0x0b;
    expect(isPngSignature(altered)).toBe(false);
    expect(isPngSignature(utf8(SVG_TEXT))).toBe(false);
  });
});

describe('iconContentProblem', () => {
  it('accepts a PNG with the signature and a safe SVG', () => {
    expect(iconContentProblem('png', PNG_BYTES)).toBeNull();
    expect(iconContentProblem('svg', utf8(SVG_TEXT))).toBeNull();
  });

  it('rejects PNG content without the signature', () => {
    expect(iconContentProblem('png', utf8('GIF89a not a png'))).not.toBeNull();
    expect(iconContentProblem('png', new Uint8Array(0))).not.toBeNull();
  });

  it('rejects SVG content that is not UTF-8 text or has no svg root', () => {
    expect(iconContentProblem('svg', new Uint8Array([0xff, 0xfe, 0xfd, 0x3c]))).not.toBeNull();
    expect(iconContentProblem('svg', utf8('<html><body>hi</body></html>'))).not.toBeNull();
    expect(iconContentProblem('svg', new Uint8Array(0))).not.toBeNull();
  });

  it('rejects an unsafe SVG with a problem that starts with "the SVG "', () => {
    const problem = iconContentProblem('svg', utf8(SVG_TEXT.replace('<rect', '<script>x()</script><rect')));
    expect(problem).not.toBeNull();
    expect(problem).toMatch(/^the SVG /);
  });
});

describe('iconDataUrl and parseIconDataUrl', () => {
  it('builds a base64 data URL of the exact bytes', () => {
    expect(iconDataUrl('png', PNG_BYTES)).toBe('data:image/png;base64,' + btoa(binaryString(PNG_BYTES)));
    const svgBytes = utf8(SVG_TEXT);
    expect(iconDataUrl('svg', svgBytes)).toBe('data:image/svg+xml;base64,' + btoa(binaryString(svgBytes)));
  });

  it('parses its own output back to the kind and the bytes', () => {
    const png = parseIconDataUrl(iconDataUrl('png', PNG_BYTES));
    expect(png?.kind).toBe('png');
    expect(Array.from(png?.bytes ?? [])).toEqual(Array.from(PNG_BYTES));
    const svg = parseIconDataUrl(iconDataUrl('svg', utf8(SVG_TEXT)));
    expect(svg?.kind).toBe('svg');
    expect(new TextDecoder().decode(svg?.bytes)).toBe(SVG_TEXT);
  });

  it('rejects values that are not strings', () => {
    for (const value of [undefined, null, 42, true, {}, [], ['data:image/png;base64,AAAA']]) {
      expect(parseIconDataUrl(value), String(value)).toBeNull();
    }
  });

  it('rejects other prefixes and parameters', () => {
    expect(parseIconDataUrl('data:image/gif;base64,AAAA')).toBeNull();
    expect(parseIconDataUrl('data:image/png;charset=utf-8;base64,AAAA')).toBeNull();
    expect(parseIconDataUrl('data:image/png,AAAA')).toBeNull();
    expect(parseIconDataUrl('image/png;base64,AAAA')).toBeNull();
    expect(parseIconDataUrl('http://example.com/a.png')).toBeNull();
    expect(parseIconDataUrl('')).toBeNull();
  });

  it('rejects base64 that is not canonical', () => {
    expect(parseIconDataUrl('data:image/png;base64,TWF=')).toBeNull();
    expect(parseIconDataUrl('data:image/png;base64,TW!u')).toBeNull();
    expect(parseIconDataUrl('data:image/png;base64,TWE')).toBeNull();
    expect(parseIconDataUrl('data:image/svg+xml;base64,TR==')).toBeNull();
  });

  it('accepts a payload of exactly the per-file limit and rejects one clearly over it', () => {
    const atLimit = new Uint8Array(MAX_ICON_FILE_BYTES);
    const ok = parseIconDataUrl(iconDataUrl('png', atLimit));
    expect(ok?.bytes.length).toBe(MAX_ICON_FILE_BYTES);
    const over = new Uint8Array(MAX_ICON_FILE_BYTES + 3);
    expect(parseIconDataUrl(PNG_DATA_URL_PREFIX + btoa(binaryString(over)))).toBeNull();
  });
});

describe('isAssetId', () => {
  it('accepts 1 to 64 letters, digits, "-" and "_" starting with a letter or digit', () => {
    expect(isAssetId('icon-1')).toBe(true);
    expect(isAssetId('a')).toBe(true);
    expect(isAssetId('7_up-Now')).toBe(true);
    expect(isAssetId('a'.repeat(64))).toBe(true);
  });

  it('rejects everything else', () => {
    expect(isAssetId('')).toBe(false);
    expect(isAssetId('a'.repeat(65))).toBe(false);
    expect(isAssetId('-a')).toBe(false);
    expect(isAssetId('_a')).toBe(false);
    expect(isAssetId('a b')).toBe(false);
    expect(isAssetId('a.b')).toBe(false);
    expect(isAssetId('__proto__')).toBe(false);
    for (const value of [undefined, null, 1, {}, ['a']]) expect(isAssetId(value), String(value)).toBe(false);
  });
});

describe('nextIconId', () => {
  it('starts at icon-1', () => {
    expect(nextIconId([])).toBe('icon-1');
  });

  it('is one more than the largest existing icon-<n>', () => {
    expect(nextIconId([asset('icon-1')])).toBe('icon-2');
    expect(nextIconId([asset('icon-1'), asset('icon-3')])).toBe('icon-4');
    expect(nextIconId([asset('icon-9'), asset('icon-2'), asset('icon-4')])).toBe('icon-10');
  });

  it('ignores ids of another shape', () => {
    expect(nextIconId([asset('dragon'), asset('icon-x')])).toBe('icon-1');
    expect(nextIconId([asset('dragon'), asset('icon-5')])).toBe('icon-6');
  });
});

describe('projectAssets and findProjectAsset', () => {
  it('returns an empty list when the project has no icons', () => {
    expect(projectAssets(withAssets(undefined))).toEqual([]);
  });

  it('returns the icons in project order', () => {
    const a = asset('icon-1');
    const b = asset('icon-2');
    expect(projectAssets(withAssets([a, b]))).toEqual([a, b]);
  });

  it('finds an icon by its id', () => {
    const a = asset('icon-1');
    const b = asset('icon-2');
    const project = withAssets([a, b]);
    expect(findProjectAsset(project, 'icon-2')).toBe(b);
    expect(findProjectAsset(project, 'icon-1')).toBe(a);
  });

  it('finds nothing for unknown ids, non-strings and prototype names', () => {
    const project = withAssets([asset('icon-1')]);
    for (const id of ['icon-9', '', '__proto__', 'toString', 'constructor', 'hasOwnProperty', 7, null, undefined, {}]) {
      expect(findProjectAsset(project, id), String(id)).toBeUndefined();
    }
    expect(findProjectAsset(withAssets(undefined), 'toString')).toBeUndefined();
    expect(findProjectAsset(withAssets(undefined), '__proto__')).toBeUndefined();
  });
});

describe('iconDataTotal and iconLimitProblem', () => {
  it('sums the lengths of the data URLs', () => {
    expect(iconDataTotal([])).toBe(0);
    expect(iconDataTotal([asset('a', 'x'.repeat(10)), asset('b', 'x'.repeat(25))])).toBe(35);
  });

  it('allows icons up to the count limit and no more', () => {
    const existing = (n: number): { data: string }[] => Array.from({ length: n }, () => ({ data: 'd' }));
    expect(iconLimitProblem(existing(0), 'd')).toBeNull();
    expect(iconLimitProblem(existing(MAX_ICONS - 1), 'd')).toBeNull();
    const problem = iconLimitProblem(existing(MAX_ICONS), 'd');
    expect(problem).not.toBeNull();
    expect(problem).toContain('64');
  });

  it('allows data up to the total limit and no more', () => {
    const existing = [{ data: 'x'.repeat(MAX_ICON_DATA_TOTAL - 10) }];
    expect(iconLimitProblem(existing, 'x'.repeat(10))).toBeNull();
    const problem = iconLimitProblem(existing, 'x'.repeat(11));
    expect(problem).not.toBeNull();
    expect(problem).toContain('4 MiB');
  });
});
