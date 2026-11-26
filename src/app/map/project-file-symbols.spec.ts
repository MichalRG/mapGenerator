import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { MAX_SYMBOLS, MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, SYMBOL_CATALOG, type PlacedSymbol } from './symbols';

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

function baseProject(): MapProject {
  return createMapProject({ width: WIDTH, height: HEIGHT });
}

/** The serialized form of a symbol-free project; specs edit it as plain JSON. */
function baseObject(): Record<string, unknown> {
  return JSON.parse(serializeProject(baseProject())) as Record<string, unknown>;
}

function fileWith(field: string, value: unknown): string {
  const obj = baseObject();
  obj[field] = value;
  return JSON.stringify(obj);
}

function fileWithSymbols(symbols: unknown): string {
  return fileWith('symbols', symbols);
}

/** Splices raw JSON text into the symbols slot, so keys such as __proto__ stay real own keys. */
function fileWithRawSymbols(rawJson: string): string {
  const text = serializeProject(baseProject());
  const marker = '"symbols":[]';
  expect(text.includes(marker), 'serialized base project has an empty symbols slot').toBe(true);
  return text.replace(marker, `"symbols":${rawJson}`);
}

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

const valid = (): Record<string, unknown> => ({ kind: 'mountain', x: 10, y: 20, scale: 1 });
const withEntry = (patch: (e: Record<string, unknown>) => void): string => {
  const entry = valid();
  patch(entry);
  return fileWithSymbols([entry]);
};

describe('serializeProject with symbols', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('writes each symbol with exactly the keys kind, x, y and scale, in that order', () => {
    const project = baseProject();
    // Built with a different property order on purpose.
    project.symbols.push(
      { scale: 2, y: 20, x: 10, kind: 'castle' },
      { y: 5, kind: 'tower', scale: 0.5, x: 7 },
    );
    const written = (JSON.parse(serializeProject(project)) as { symbols: Record<string, unknown>[] }).symbols;
    expect(written.map((s) => Object.keys(s))).toEqual([
      ['kind', 'x', 'y', 'scale'],
      ['kind', 'x', 'y', 'scale'],
    ]);
    expect(written).toEqual([
      { kind: 'castle', x: 10, y: 20, scale: 2 },
      { kind: 'tower', x: 7, y: 5, scale: 0.5 },
    ]);
  });

  it('drops extra runtime properties such as selected', () => {
    const project = baseProject();
    project.symbols.push({ kind: 'city', x: 1, y: 2, scale: 1, selected: true, id: 7 } as unknown as PlacedSymbol);
    const text = serializeProject(project);
    expect(text).not.toContain('selected');
    expect(text).not.toContain('"id"');
    expect(parseProjectFile(text).ok).toBe(true);
  });

  it('hands JSON.stringify a new symbols array of new plain objects', () => {
    const project = baseProject();
    const first: PlacedSymbol = { kind: 'camp', x: 3, y: 4, scale: 1 };
    const second: PlacedSymbol = { kind: 'port', x: 5, y: 6, scale: 2 };
    project.symbols.push(first, second);
    const stringify = vi.spyOn(JSON, 'stringify');
    serializeProject(project);
    const file = stringify.mock.calls[0][0] as { symbols: PlacedSymbol[] };
    expect(file.symbols).not.toBe(project.symbols);
    expect(file.symbols.length).toBe(2);
    expect(file.symbols[0]).not.toBe(first);
    expect(file.symbols[1]).not.toBe(second);
    for (const s of file.symbols) expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
  });

  it('does not mutate the project or its symbols', () => {
    const project = baseProject();
    const first = { kind: 'camp', x: 3, y: 4, scale: 1, selected: true } as unknown as PlacedSymbol;
    const second: PlacedSymbol = { kind: 'port', x: 5, y: 6, scale: 2 };
    project.symbols.push(first, second);
    const slot = project.symbols;
    serializeProject(project);
    expect(project.symbols).toBe(slot);
    expect(project.symbols.length).toBe(2);
    expect(project.symbols[0]).toBe(first);
    expect(project.symbols[1]).toBe(second);
    expect(first).toEqual({ kind: 'camp', x: 3, y: 4, scale: 1, selected: true });
    expect(second).toEqual({ kind: 'port', x: 5, y: 6, scale: 2 });
  });

  it('keeps the top-level key order and the non-symbol output', () => {
    const project = baseProject();
    project.symbols.push({ kind: 'ruins', x: 9, y: 9, scale: 1 });
    const written = JSON.parse(serializeProject(project)) as Record<string, unknown>;
    expect(Object.keys(written)).toEqual(KEY_ORDER);
    const plain = JSON.parse(serializeProject(baseProject())) as Record<string, unknown>;
    const { symbols: withSymbols, ...restWith } = written;
    const { symbols: withoutSymbols, ...restWithout } = plain;
    expect(withSymbols).toEqual([{ kind: 'ruins', x: 9, y: 9, scale: 1 }]);
    expect(withoutSymbols).toEqual([]);
    expect(restWith).toEqual(restWithout);
  });
});

describe('save then open round trips', () => {
  function roundTrip(symbols: PlacedSymbol[]): PlacedSymbol[] {
    const project = baseProject();
    project.symbols.push(...symbols);
    return accepted(serializeProject(project)).symbols;
  }

  it('round trips no symbols', () => {
    expect(roundTrip([])).toEqual([]);
  });

  it('round trips one symbol exactly', () => {
    const one: PlacedSymbol[] = [{ kind: 'mountain', x: 12.3456, y: 78.9, scale: 1.37 }];
    expect(roundTrip(one)).toEqual(one);
  });

  it('round trips every shipped kind in order', () => {
    const all: PlacedSymbol[] = SYMBOL_CATALOG.map((entry, i) => ({
      kind: entry.kind,
      x: (10 + i * 37.25) % WIDTH,
      y: ((500 - i * 11.5) % HEIGHT + HEIGHT) % HEIGHT,
      scale: MIN_SYMBOL_SCALE + (i % (MAX_SYMBOL_SCALE / MIN_SYMBOL_SCALE)) * MIN_SYMBOL_SCALE,
    }));
    expect(all.length).toBeGreaterThanOrEqual(16);
    const back = roundTrip(all);
    expect(back).toEqual(all);
    expect(back.map((s) => s.kind)).toEqual(SYMBOL_CATALOG.map((e) => e.kind));
  });

  it('round trips symbols on the map edges and at the scale limits', () => {
    const edges: PlacedSymbol[] = [
      { kind: 'tower', x: 0, y: 0, scale: 0.25 },
      { kind: 'tower', x: WIDTH, y: HEIGHT, scale: 4 },
      { kind: 'tower', x: WIDTH, y: 0, scale: 0.25 },
      { kind: 'tower', x: 0, y: HEIGHT, scale: 4 },
    ];
    expect(roundTrip(edges)).toEqual(edges);
  });

  it('keeps the order of repeated and overlapping symbols', () => {
    const stack: PlacedSymbol[] = [
      { kind: 'castle', x: 50, y: 50, scale: 1 },
      { kind: 'village', x: 50, y: 50, scale: 1 },
      { kind: 'castle', x: 50, y: 50, scale: 1 },
    ];
    expect(roundTrip(stack).map((s) => s.kind)).toEqual(['castle', 'village', 'castle']);
  });
});

describe('parseProjectFile symbols: structure', () => {
  it('rejects a symbols value that is not an array', () => {
    for (const value of [{}, 'x', 5, null, true]) {
      expect(rejected(fileWithSymbols(value)), JSON.stringify(value)).toBe('symbols must be an array');
    }
    const obj = baseObject();
    delete obj['symbols'];
    expect(rejected(JSON.stringify(obj))).toBe('symbols must be an array');
  });

  it('accepts the empty symbols array written by earlier versions', () => {
    expect(accepted(fileWithSymbols([])).symbols).toEqual([]);
  });

  it('rejects more than 10000 entries with the count message', () => {
    const entries = Array.from({ length: MAX_SYMBOLS + 1 }, valid);
    expect(rejected(fileWithSymbols(entries))).toBe('symbols must have at most 10000 entries');
  });

  it('checks the count before any entry, even when every entry is invalid', () => {
    const entries = Array.from({ length: MAX_SYMBOLS + 1 }, () => ({}));
    expect(rejected(fileWithSymbols(entries))).toBe('symbols must have at most 10000 entries');
  });

  it('accepts exactly 10000 valid entries', () => {
    const entries = Array.from({ length: MAX_SYMBOLS }, (_, i) => ({
      kind: 'conifer',
      x: i % (WIDTH + 1),
      y: i % (HEIGHT + 1),
      scale: 1,
    }));
    const project = accepted(fileWithSymbols(entries));
    expect(project.symbols.length).toBe(10000);
    expect(project.symbols[9999]).toEqual(entries[9999]);
  });
});

describe('parseProjectFile symbols: entry must be an object', () => {
  it('rejects a null entry', () => {
    expect(rejected(fileWithSymbols([null]))).toBe('symbols[0] must be an object');
  });

  it('rejects an array entry', () => {
    expect(rejected(fileWithSymbols([[]]))).toBe('symbols[0] must be an object');
    expect(rejected(fileWithSymbols([['mountain', 1, 2, 1]]))).toBe('symbols[0] must be an object');
  });

  it('rejects a number entry', () => {
    expect(rejected(fileWithSymbols([1, 2]))).toBe('symbols[0] must be an object');
  });

  it('rejects a string entry', () => {
    expect(rejected(fileWithSymbols(['mountain']))).toBe('symbols[0] must be an object');
  });

  it('rejects a boolean entry', () => {
    expect(rejected(fileWithSymbols([true]))).toBe('symbols[0] must be an object');
    expect(rejected(fileWithSymbols([false]))).toBe('symbols[0] must be an object');
  });
});

describe('parseProjectFile symbols: unknown keys', () => {
  it('rejects an unknown key naming the quoted key', () => {
    expect(rejected(withEntry((e) => (e['id'] = 1)))).toBe('symbols[0] has an unknown key "id"');
  });

  it('reports the unknown key before a missing kind', () => {
    expect(rejected(fileWithSymbols([{ id: 1 }]))).toBe('symbols[0] has an unknown key "id"');
  });

  it('reports the first unknown key in key order', () => {
    expect(rejected(withEntry((e) => Object.assign(e, { beta: 1, alpha: 2 })))).toBe('symbols[0] has an unknown key "beta"');
  });

  it('reports the unknown key before an invalid kind', () => {
    expect(rejected(withEntry((e) => Object.assign(e, { kind: 'dragon', wobble: 90 })))).toBe(
      'symbols[0] has an unknown key "wobble"',
    );
  });

  it('shortens very long keys the way other unknown key messages do', () => {
    const key = 'k'.repeat(150);
    expect(rejected(withEntry((e) => (e[key] = 1)))).toBe(`symbols[0] has an unknown key ${JSON.stringify('k'.repeat(100) + '…')}`);
  });

  it('rejects a __proto__ key from raw JSON text without polluting Object.prototype', () => {
    const raw = '[{"kind":"mountain","x":1,"y":1,"scale":1,"__proto__":{"polluted":true}}]';
    expect(rejected(fileWithRawSymbols(raw))).toBe('symbols[0] has an unknown key "__proto__"');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  });
});

describe('parseProjectFile symbols: kind', () => {
  const MESSAGE = 'symbols[0].kind must be a known symbol kind';

  it('rejects a missing kind', () => {
    expect(rejected(fileWithSymbols([{ x: 1, y: 1, scale: 1 }]))).toBe(MESSAGE);
    expect(rejected(fileWithSymbols([{}]))).toBe(MESSAGE);
  });

  it('rejects the unknown kind dragon', () => {
    expect(rejected(withEntry((e) => (e['kind'] = 'dragon')))).toBe(MESSAGE);
  });

  it('rejects sea-monster, which is not shipped', () => {
    expect(rejected(withEntry((e) => (e['kind'] = 'sea-monster')))).toBe(MESSAGE);
  });

  it('rejects a kind with different letter case or padding', () => {
    expect(rejected(withEntry((e) => (e['kind'] = 'Mountain')))).toBe(MESSAGE);
    expect(rejected(withEntry((e) => (e['kind'] = ' mountain')))).toBe(MESSAGE);
    expect(rejected(withEntry((e) => (e['kind'] = '')))).toBe(MESSAGE);
  });

  it('rejects prototype property names as kinds', () => {
    for (const kind of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
      expect(rejected(withEntry((e) => (e['kind'] = kind))), kind).toBe(MESSAGE);
    }
  });

  it('rejects a __proto__ kind written as raw JSON text', () => {
    const raw = '[{"kind":"__proto__","x":1,"y":1,"scale":1}]';
    expect(rejected(fileWithRawSymbols(raw))).toBe(MESSAGE);
  });

  it('rejects a kind that is not a string', () => {
    for (const kind of [1, null, true, {}, [], ['mountain']]) {
      expect(rejected(withEntry((e) => (e['kind'] = kind))), JSON.stringify(kind)).toBe(MESSAGE);
    }
  });

  it('reports the kind before x, y and scale', () => {
    expect(rejected(fileWithSymbols([{ kind: 'dragon', x: -1, y: -1, scale: 0 }]))).toBe(MESSAGE);
  });
});

describe('parseProjectFile symbols: x and y', () => {
  const X = `symbols[0].x must be a number from 0 to ${WIDTH}`;
  const Y = `symbols[0].y must be a number from 0 to ${HEIGHT}`;

  it('rejects a missing x', () => {
    expect(rejected(fileWithSymbols([{ kind: 'mountain', y: 1, scale: 1 }]))).toBe(X);
  });

  it('rejects x below 0', () => {
    expect(rejected(withEntry((e) => (e['x'] = -1)))).toBe(X);
  });

  it('rejects x above the map width', () => {
    expect(rejected(withEntry((e) => (e['x'] = WIDTH + 1)))).toBe(X);
    expect(rejected(withEntry((e) => (e['x'] = WIDTH + 0.001)))).toBe(X);
  });

  it('rejects an x that is not a number', () => {
    for (const x of ['5', null, true, [5], {}]) {
      expect(rejected(withEntry((e) => (e['x'] = x))), JSON.stringify(x)).toBe(X);
    }
  });

  it('rejects an x that is not finite', () => {
    expect(rejected(fileWithRawSymbols('[{"kind":"mountain","x":1e999,"y":1,"scale":1}]'))).toBe(X);
  });

  it('rejects a missing y', () => {
    expect(rejected(fileWithSymbols([{ kind: 'mountain', x: 1, scale: 1 }]))).toBe(Y);
  });

  it('rejects y below 0', () => {
    expect(rejected(withEntry((e) => (e['y'] = -1)))).toBe(Y);
  });

  it('rejects y above the map height, not the width', () => {
    expect(rejected(withEntry((e) => (e['y'] = HEIGHT + 1)))).toBe(Y);
    // Valid for the width, invalid for the height.
    expect(rejected(withEntry((e) => (e['y'] = HEIGHT + 100)))).toBe(Y);
  });

  it('rejects a y that is not a number', () => {
    for (const y of ['5', null, false, [5], {}]) {
      expect(rejected(withEntry((e) => (e['y'] = y))), JSON.stringify(y)).toBe(Y);
    }
  });

  it('rejects a y that is not finite', () => {
    expect(rejected(fileWithRawSymbols('[{"kind":"mountain","x":1,"y":-1e999,"scale":1}]'))).toBe(Y);
  });

  it('accepts x and y exactly on the map edges', () => {
    const project = accepted(
      fileWithSymbols([
        { kind: 'mountain', x: 0, y: 0, scale: 1 },
        { kind: 'mountain', x: WIDTH, y: HEIGHT, scale: 1 },
      ]),
    );
    expect(project.symbols.map((s) => [s.x, s.y])).toEqual([
      [0, 0],
      [WIDTH, HEIGHT],
    ]);
  });

  it('reports x before y and y before scale', () => {
    expect(rejected(fileWithSymbols([{ kind: 'mountain', x: -1, y: -1, scale: 0 }]))).toBe(X);
    expect(rejected(fileWithSymbols([{ kind: 'mountain', x: 1, y: -1, scale: 0 }]))).toBe(Y);
  });
});

describe('parseProjectFile symbols: scale', () => {
  const SCALE = 'symbols[0].scale must be a number from 0.25 to 4';

  it('rejects a missing scale', () => {
    expect(rejected(fileWithSymbols([{ kind: 'mountain', x: 1, y: 1 }]))).toBe(SCALE);
  });

  it('rejects a scale below 0.25', () => {
    for (const scale of [0.2, 0.249, 0, -1]) {
      expect(rejected(withEntry((e) => (e['scale'] = scale))), String(scale)).toBe(SCALE);
    }
  });

  it('rejects a scale above 4', () => {
    for (const scale of [4.01, 5, 1000]) {
      expect(rejected(withEntry((e) => (e['scale'] = scale))), String(scale)).toBe(SCALE);
    }
  });

  it('rejects a scale that is not a number', () => {
    for (const scale of ['1', null, true, [1], {}]) {
      expect(rejected(withEntry((e) => (e['scale'] = scale))), JSON.stringify(scale)).toBe(SCALE);
    }
  });

  it('rejects a scale that is not finite', () => {
    expect(rejected(fileWithRawSymbols('[{"kind":"mountain","x":1,"y":1,"scale":1e999}]'))).toBe(SCALE);
  });

  it('accepts the scale limits and keeps in-between values unsnapped', () => {
    const symbols = accepted(
      fileWithSymbols([
        { kind: 'mountain', x: 1, y: 1, scale: 0.25 },
        { kind: 'mountain', x: 1, y: 1, scale: 4 },
        { kind: 'mountain', x: 1, y: 1, scale: 1.37 },
      ]),
    ).symbols;
    expect(symbols.map((s) => s.scale)).toEqual([0.25, 4, 1.37]);
  });
});

describe('parseProjectFile symbols: entry index and order of checks', () => {
  it('names the failing entry index when entry 0 is valid and entry 1 is not', () => {
    const message = rejected(fileWithSymbols([valid(), { kind: 'dragon', x: 1, y: 1, scale: 1 }]));
    expect(message.startsWith('symbols[1]')).toBe(true);
    expect(message).toBe('symbols[1].kind must be a known symbol kind');
  });

  it('writes a multi-digit index in decimal', () => {
    const entries: unknown[] = Array.from({ length: 12 }, valid);
    entries.push({ kind: 'mountain', x: 1, y: 1, scale: 9 });
    expect(rejected(fileWithSymbols(entries))).toBe('symbols[12].scale must be a number from 0.25 to 4');
  });

  it('stops at the first invalid entry', () => {
    expect(rejected(fileWithSymbols([null, { kind: 'dragon' }]))).toBe('symbols[0] must be an object');
  });

  it('validates symbols before paths and labels', () => {
    const obj = baseObject();
    obj['symbols'] = [{ kind: 'dragon', x: 1, y: 1, scale: 1 }];
    obj['paths'] = [1];
    obj['labels'] = [1];
    expect(rejected(JSON.stringify(obj))).toBe('symbols[0].kind must be a known symbol kind');
  });

  it('validates symbols before the settings', () => {
    const obj = baseObject();
    obj['symbols'] = [{ kind: 'dragon', x: 1, y: 1, scale: 1 }];
    obj['settings'] = null;
    expect(rejected(JSON.stringify(obj))).toBe('symbols[0].kind must be a known symbol kind');
  });

  it('reports a bad raster before bad symbols', () => {
    const obj = baseObject();
    obj['terrain'] = 'not base64';
    obj['symbols'] = [null];
    expect(rejected(JSON.stringify(obj)).startsWith('terrain')).toBe(true);
  });
});

describe('parseProjectFile symbols: valid files', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const entries = [
    { kind: 'castle', x: 100.5, y: 200.25, scale: 2 },
    { kind: 'ship', x: 0, y: HEIGHT, scale: 0.25 },
    { kind: 'cave', x: WIDTH, y: 0, scale: 4 },
  ];

  it('accepts valid symbols and keeps their values and order', () => {
    expect(accepted(fileWithSymbols(entries)).symbols).toEqual(entries);
  });

  it('rebuilds each entry as a new plain object with the keys kind, x, y, scale', () => {
    const symbols = accepted(fileWithSymbols(entries)).symbols;
    for (const s of symbols) {
      expect(Object.keys(s)).toEqual(['kind', 'x', 'y', 'scale']);
      expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
    }
  });

  it('shares no object or array with the parsed JSON', () => {
    let parsed: unknown;
    const realParse = JSON.parse;
    vi.spyOn(JSON, 'parse').mockImplementation((text: string, reviver?: Parameters<typeof JSON.parse>[1]) => {
      parsed = realParse(text, reviver);
      return parsed;
    });
    const text = fileWithSymbols(entries);
    const project = accepted(text);
    const slot = (parsed as { symbols: unknown[] }).symbols;
    expect(Array.isArray(slot)).toBe(true);
    expect(project.symbols).not.toBe(slot);
    project.symbols.forEach((s, i) => expect(s, `entry ${i}`).not.toBe(slot[i]));
  });

  it('gives every parse its own symbols array and objects', () => {
    const text = fileWithSymbols(entries);
    const a = accepted(text);
    const b = accepted(text);
    expect(a.symbols).not.toBe(b.symbols);
    expect(a.symbols[0]).not.toBe(b.symbols[0]);
    a.symbols[0].x = 999;
    a.symbols.pop();
    expect(b.symbols[0].x).toBe(100.5);
    expect(b.symbols.length).toBe(3);
  });

  it('never pollutes Object.prototype', () => {
    accepted(fileWithSymbols(entries));
    for (const key of ['kind', 'x', 'y', 'scale', 'polluted']) {
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, key), key).toBe(false);
    }
  });

  it('keeps rejecting invalid paths and labels after valid symbols', () => {
    const withPaths = baseObject();
    withPaths['symbols'] = entries;
    withPaths['paths'] = [1];
    expect(rejected(JSON.stringify(withPaths))).toContain('paths');
    const withLabels = baseObject();
    withLabels['symbols'] = entries;
    withLabels['labels'] = [1];
    expect(rejected(JSON.stringify(withLabels))).toContain('labels');
  });

  it('never throws on malformed symbol entries', () => {
    const raws = [
      '[{"kind":"mountain","x":1,"y":1,"scale":1,"toString":1}]',
      '[{"kind":{"toString":1},"x":1,"y":1,"scale":1}]',
      '[{"kind":"mountain","x":{"valueOf":1},"y":1,"scale":1}]',
      '[[[[]]]]',
      '[null,null,null]',
      '[{"__proto__":null}]',
    ];
    for (const raw of raws) {
      expect(() => parseProjectFile(fileWithRawSymbols(raw)), raw).not.toThrow();
      expect(parseProjectFile(fileWithRawSymbols(raw)).ok, raw).toBe(false);
    }
  });
});
