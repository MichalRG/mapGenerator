import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import { parseProjectFile, serializeProject } from './project-file';

// Small maps keep every file tiny: 64 x 48 map units is a 16 x 12 cell grid.
const WIDTH = 64;
const HEIGHT = 48;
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

const pathsOf = (project: MapProject): PlacedPath[] => project.paths as PlacedPath[];

function baseProject(): MapProject {
  return createMapProject({ width: WIDTH, height: HEIGHT });
}

/** The serialized form of a path-free project; specs edit it as plain JSON. */
function baseObject(): Record<string, unknown> {
  return JSON.parse(serializeProject(baseProject())) as Record<string, unknown>;
}

function fileWith(field: string, value: unknown): string {
  const obj = baseObject();
  obj[field] = value;
  return JSON.stringify(obj);
}

function fileWithPaths(paths: unknown): string {
  return fileWith('paths', paths);
}

/** Splices raw JSON text into the paths slot, so keys such as __proto__ stay real own keys. */
function fileWithRawPaths(rawJson: string): string {
  const text = serializeProject(baseProject());
  const marker = '"paths":[]';
  expect(text.includes(marker), 'serialized base project has an empty paths slot').toBe(true);
  return text.replace(marker, `"paths":${rawJson}`);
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

const validPath = (): Record<string, unknown> => ({
  kind: 'river',
  width: 4,
  points: [
    { x: 0, y: 0 },
    { x: 10, y: 10 },
  ],
});

/** A file with one path, after the edit has been applied to a valid path. */
function fileWithPath(edit: (path: Record<string, unknown>) => void): string {
  const path = validPath();
  edit(path);
  return fileWithPaths([path]);
}

/** A file with one path whose points are the given raw values. */
function fileWithPoints(points: unknown): string {
  return fileWithPath((p: Record<string, unknown>) => {
    p['points'] = points;
  });
}

/** A file whose single path has the valid points [{1,1}, {2,2}] with the given point swapped in at j. */
function fileWithPoint(j: number, point: unknown): string {
  const points: unknown[] = [
    { x: 1, y: 1 },
    { x: 2, y: 2 },
  ];
  points[j] = point;
  return fileWithPoints(points);
}

function manyPoints(n: number): { x: number; y: number }[] {
  return Array.from({ length: n }, (_: unknown, i: number) => ({ x: i * 0.125, y: i * 0.09 }));
}

describe('serializeProject with paths', () => {
  it('writes each path with exactly the keys kind, width and points, in that order', () => {
    const project = baseProject();
    // Built with a different property order on purpose.
    pathsOf(project).push(
      { points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], width: 5, kind: 'road' },
      { width: 2, points: [{ x: 5, y: 6 }, { x: 7, y: 8 }], kind: 'sea-route' },
    );
    const file = JSON.parse(serializeProject(project)) as { paths: Record<string, unknown>[] };
    expect(file.paths.length).toBe(2);
    for (const p of file.paths) expect(Object.keys(p)).toEqual(['kind', 'width', 'points']);
    expect(file.paths[0]).toEqual({
      kind: 'road',
      width: 5,
      points: [{ x: 1, y: 2 }, { x: 3, y: 4 }],
    });
  });

  it('writes each point with exactly the keys x and y, in that order', () => {
    const project = baseProject();
    pathsOf(project).push({
      kind: 'river',
      width: 3,
      points: [{ y: 2, x: 1 }, { y: 4, x: 3 }],
    });
    const file = JSON.parse(serializeProject(project)) as { paths: { points: Record<string, unknown>[] }[] };
    for (const p of file.paths[0].points) expect(Object.keys(p)).toEqual(['x', 'y']);
  });

  it('drops extra runtime properties on paths and points', () => {
    const project = baseProject();
    const dirty = {
      kind: 'road',
      width: 5,
      selected: true,
      cache: [1, 2, 3],
      points: [
        { x: 1, y: 2, handle: 'big' },
        { x: 3, y: 4, hot: true },
      ],
    };
    pathsOf(project).push(dirty as unknown as PlacedPath);
    const text = serializeProject(project);
    for (const word of ['selected', 'cache', 'handle', 'hot']) expect(text.includes(word), word).toBe(false);
    const file = JSON.parse(text) as { paths: unknown[] };
    expect(file.paths).toEqual([
      { kind: 'road', width: 5, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] },
    ]);
  });

  it('keeps the order of the paths and of their points', () => {
    const project = baseProject();
    pathsOf(project).push(
      { kind: 'river', width: 1, points: [{ x: 9, y: 9 }, { x: 8, y: 8 }, { x: 7, y: 7 }] },
      { kind: 'road', width: 2, points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] },
      { kind: 'sea-route', width: 3, points: [{ x: 5, y: 5 }, { x: 4, y: 4 }] },
    );
    const file = JSON.parse(serializeProject(project)) as { paths: { kind: string; points: { x: number }[] }[] };
    expect(file.paths.map((p: { kind: string }) => p.kind)).toEqual(['river', 'road', 'sea-route']);
    expect(file.paths[0].points.map((q: { x: number }) => q.x)).toEqual([9, 8, 7]);
  });

  it('still writes an empty paths array for a project without paths', () => {
    const text = serializeProject(baseProject());
    expect(text.includes('"paths":[]')).toBe(true);
  });

  it('keeps the top-level key order and writes labels as before', () => {
    const project = baseProject();
    pathsOf(project).push({ kind: 'river', width: 4, points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] });
    (project.labels as unknown[]).push('kept as is');
    const file = JSON.parse(serializeProject(project)) as Record<string, unknown>;
    expect(Object.keys(file)).toEqual(KEY_ORDER);
    expect(file['labels']).toEqual(['kept as is']);
    expect(file['symbols']).toEqual([]);
    expect(file['settings']).toEqual({ name: 'Untitled map' });
  });

  it('does not change the project and gives the same text twice', () => {
    const project = baseProject();
    pathsOf(project).push({ kind: 'road', width: 5, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
    const first = serializeProject(project);
    const second = serializeProject(project);
    expect(second).toBe(first);
    expect(pathsOf(project)).toEqual([{ kind: 'road', width: 5, points: [{ x: 1, y: 2 }, { x: 3, y: 4 }] }]);
  });
});

describe('parseProjectFile with valid paths', () => {
  it('accepts a path-free file saved earlier, with paths as an empty array', () => {
    const project = accepted(fileWithPaths([]));
    expect(pathsOf(project)).toEqual([]);
    expect(accepted(serializeProject(baseProject())).paths).toEqual([]);
  });

  it('reads a path into a fresh object with the keys kind, width and points', () => {
    const project = accepted(fileWithPaths([validPath()]));
    const paths = pathsOf(project);
    expect(paths.length).toBe(1);
    expect(Object.keys(paths[0])).toEqual(['kind', 'width', 'points']);
    expect(Object.keys(paths[0].points[0])).toEqual(['x', 'y']);
    expect(paths[0]).toEqual(validPath());
  });

  it('round trips paths of every kind exactly, including fractional width and coordinates', () => {
    const original = baseProject();
    pathsOf(original).push(
      { kind: 'river', width: 1, points: [{ x: 0, y: 0 }, { x: 12.345678901234, y: 47.5 }, { x: 64, y: 48 }] },
      { kind: 'road', width: 16.25, points: manyPoints(40) },
      { kind: 'sea-route', width: 32, points: [{ x: 0.1 + 0.2, y: 1 / 3 }, { x: 63.999, y: 0 }] },
    );
    const parsed = accepted(serializeProject(original));
    expect(pathsOf(parsed)).toEqual(pathsOf(original));
  });

  it('preserves a non-integer width exactly', () => {
    const project = accepted(fileWithPath((p: Record<string, unknown>) => (p['width'] = 7.3)));
    expect(pathsOf(project)[0].width).toBe(7.3);
  });

  it('accepts the smallest and largest widths 1 and 32', () => {
    expect(pathsOf(accepted(fileWithPath((p: Record<string, unknown>) => (p['width'] = 1))))[0].width).toBe(1);
    expect(pathsOf(accepted(fileWithPath((p: Record<string, unknown>) => (p['width'] = 32))))[0].width).toBe(32);
  });

  it('accepts all three kinds', () => {
    for (const kind of ['river', 'road', 'sea-route']) {
      const project = accepted(fileWithPath((p: Record<string, unknown>) => (p['kind'] = kind)));
      expect(pathsOf(project)[0].kind).toBe(kind);
    }
  });

  it('accepts a path with exactly 2 points', () => {
    expect(pathsOf(accepted(fileWithPoints(manyPoints(2))))[0].points.length).toBe(2);
  });

  it('accepts a path with exactly 500 points', () => {
    const project = accepted(fileWithPoints(manyPoints(500)));
    expect(pathsOf(project)[0].points.length).toBe(500);
    expect(pathsOf(project)[0].points[499]).toEqual(manyPoints(500)[499]);
  });

  it('accepts exactly 2000 paths', () => {
    const paths = Array.from({ length: 2000 }, (_: unknown, i: number) => ({
      kind: ['river', 'road', 'sea-route'][i % 3],
      width: 1 + (i % 32),
      points: [
        { x: i % 64, y: i % 48 },
        { x: (i + 1) % 64, y: (i + 1) % 48 },
      ],
    }));
    const project = accepted(fileWithPaths(paths));
    expect(pathsOf(project).length).toBe(2000);
    expect(pathsOf(project)[1999]).toEqual(paths[1999]);
  });

  it('accepts points on the four edges of the map, bounds included', () => {
    const corners = [
      { x: 0, y: 0 },
      { x: WIDTH, y: 0 },
      { x: WIDTH, y: HEIGHT },
      { x: 0, y: HEIGHT },
    ];
    expect(pathsOf(accepted(fileWithPoints(corners)))[0].points).toEqual(corners);
  });

  it('builds new paths, points and arrays for every parse', () => {
    const text = fileWithPaths([validPath()]);
    const a = accepted(text);
    const b = accepted(text);
    expect(a.paths).not.toBe(b.paths);
    expect(pathsOf(a)[0]).not.toBe(pathsOf(b)[0]);
    expect(pathsOf(a)[0].points).not.toBe(pathsOf(b)[0].points);
    expect(pathsOf(a)[0].points[0]).not.toBe(pathsOf(b)[0].points[0]);
    pathsOf(a)[0].points[0].x = 55;
    expect(pathsOf(b)[0].points[0].x).toBe(0);
  });

  it('does not pollute Object.prototype while reading a file with a __proto__ key that it rejects', () => {
    rejected(fileWithRawPaths('[{"__proto__":{"polluted":true},"kind":"river","width":4,"points":[]}]'));
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});

describe('parseProjectFile path structure errors', () => {
  it('rejects a missing or non-array paths slot with paths must be an array', () => {
    const missing = baseObject();
    delete missing['paths'];
    expect(rejected(JSON.stringify(missing))).toBe('paths must be an array');
    for (const value of [null, 'x', 5, {}, true]) {
      expect(rejected(fileWithPaths(value)), JSON.stringify(value)).toBe('paths must be an array');
    }
  });

  it('rejects 2001 paths with paths must have at most 2000 entries, before looking at the entries', () => {
    const tooMany = Array.from({ length: 2001 }, () => 1);
    expect(rejected(fileWithPaths(tooMany))).toBe('paths must have at most 2000 entries');
  });

  it('rejects 2001 valid paths with paths must have at most 2000 entries', () => {
    const tooMany = Array.from({ length: 2001 }, () => validPath());
    expect(rejected(fileWithPaths(tooMany))).toBe('paths must have at most 2000 entries');
  });

  it('rejects an entry that is not a plain object with paths[i] must be an object', () => {
    for (const value of [1, 'x', null, true, [], [validPath()]]) {
      expect(rejected(fileWithPaths([value])), JSON.stringify(value)).toBe('paths[0] must be an object');
    }
  });

  it('names the index of the bad entry in paths[i] must be an object', () => {
    expect(rejected(fileWithPaths([validPath(), validPath(), null]))).toBe('paths[2] must be an object');
  });

  it('rejects an unknown key on a path and quotes it', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => (p['color'] = 'red')))).toBe(
      'paths[0] has an unknown key "color"',
    );
  });

  it('rejects a JSON __proto__ key on a path as an unknown key', () => {
    const raw =
      '[{"__proto__":{"kind":"river"},"kind":"river","width":4,"points":[{"x":1,"y":1},{"x":2,"y":2}]}]';
    expect(rejected(fileWithRawPaths(raw))).toBe('paths[0] has an unknown key "__proto__"');
  });

  it('reports an unknown key on a path before a bad kind', () => {
    const message = rejected(
      fileWithPath((p: Record<string, unknown>) => {
        p['extra'] = 1;
        p['kind'] = 'canal';
      }),
    );
    expect(message).toBe('paths[0] has an unknown key "extra"');
  });
});

describe('parseProjectFile path kind and width errors', () => {
  const KIND = 'paths[0].kind must be a known path kind';
  const WIDTH_MESSAGE = 'paths[0].width must be a number from 1 to 32';

  it('rejects a path without a kind', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => delete p['kind']))).toBe(KIND);
  });

  it('rejects an unknown kind, a different case and values that are not strings', () => {
    for (const kind of ['canal', 'River', 'ROAD', 'sea route', '', ' road', 5, null, true, {}, ['road']]) {
      expect(rejected(fileWithPath((p: Record<string, unknown>) => (p['kind'] = kind))), String(kind)).toBe(KIND);
    }
  });

  it('rejects the prototype name __proto__ as a kind', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => (p['kind'] = '__proto__')))).toBe(KIND);
  });

  it('rejects the prototype name toString as a kind', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => (p['kind'] = 'toString')))).toBe(KIND);
  });

  it('rejects the prototype name constructor as a kind', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => (p['kind'] = 'constructor')))).toBe(KIND);
  });

  it('rejects a missing width', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => delete p['width']))).toBe(WIDTH_MESSAGE);
  });

  it('rejects widths outside 1 to 32, including 0.99 and 32.01', () => {
    for (const width of [0, 0.99, -1, 32.01, 33, 1000]) {
      expect(rejected(fileWithPath((p: Record<string, unknown>) => (p['width'] = width))), String(width)).toBe(
        WIDTH_MESSAGE,
      );
    }
  });

  it('rejects a width that is a string, null, a boolean or a container', () => {
    for (const width of ['NaN', '4', '', null, true, {}, [4]]) {
      expect(
        rejected(fileWithPath((p: Record<string, unknown>) => (p['width'] = width))),
        JSON.stringify(width),
      ).toBe(WIDTH_MESSAGE);
    }
  });

  it('rejects a width that is not finite', () => {
    const raw = '[{"kind":"river","width":1e999,"points":[{"x":1,"y":1},{"x":2,"y":2}]}]';
    expect(rejected(fileWithRawPaths(raw))).toBe(WIDTH_MESSAGE);
  });

  it('reports a bad kind before a bad width', () => {
    const message = rejected(
      fileWithPath((p: Record<string, unknown>) => {
        p['kind'] = 'canal';
        p['width'] = 0;
      }),
    );
    expect(message).toBe(KIND);
  });

  it('reports a bad width before bad points', () => {
    const message = rejected(
      fileWithPath((p: Record<string, unknown>) => {
        p['width'] = 0;
        p['points'] = 'nope';
      }),
    );
    expect(message).toBe(WIDTH_MESSAGE);
  });

  it('names the index of the path in the kind and width messages', () => {
    expect(rejected(fileWithPaths([validPath(), { ...validPath(), kind: 'x' }]))).toBe(
      'paths[1].kind must be a known path kind',
    );
    expect(rejected(fileWithPaths([validPath(), validPath(), { ...validPath(), width: 99 }]))).toBe(
      'paths[2].width must be a number from 1 to 32',
    );
  });
});

describe('parseProjectFile path points errors', () => {
  const NOT_ARRAY = 'paths[0].points must be an array';
  const COUNT = 'paths[0].points must have from 2 to 500 entries';

  it('rejects missing points and points that are not an array', () => {
    expect(rejected(fileWithPath((p: Record<string, unknown>) => delete p['points']))).toBe(NOT_ARRAY);
    for (const value of [null, 'ab', 5, {}, true]) {
      expect(rejected(fileWithPoints(value)), JSON.stringify(value)).toBe(NOT_ARRAY);
    }
  });

  it('rejects 0 points', () => {
    expect(rejected(fileWithPoints([]))).toBe(COUNT);
  });

  it('rejects 1 point', () => {
    expect(rejected(fileWithPoints([{ x: 1, y: 1 }]))).toBe(COUNT);
  });

  it('rejects 501 points', () => {
    expect(rejected(fileWithPoints(manyPoints(501)))).toBe(COUNT);
  });

  it('rejects 501 entries that are not points with the count message first', () => {
    expect(rejected(fileWithPoints(Array.from({ length: 501 }, () => null)))).toBe(COUNT);
  });

  it('rejects a point that is not a plain object', () => {
    for (const value of [1, 'x', null, [], [1, 2]]) {
      expect(rejected(fileWithPoint(0, value)), JSON.stringify(value)).toBe('paths[0].points[0] must be an object');
    }
  });

  it('names the index of the bad point', () => {
    expect(rejected(fileWithPoint(1, null))).toBe('paths[0].points[1] must be an object');
  });

  it('rejects an unknown key on a point and quotes it', () => {
    expect(rejected(fileWithPoint(1, { x: 2, y: 2, z: 3 }))).toBe('paths[0].points[1] has an unknown key "z"');
  });

  it('rejects a JSON __proto__ key on a point as an unknown key', () => {
    const raw = '[{"kind":"river","width":4,"points":[{"x":1,"y":1,"__proto__":{"x":1}},{"x":2,"y":2}]}]';
    expect(rejected(fileWithRawPaths(raw))).toBe('paths[0].points[0] has an unknown key "__proto__"');
  });

  it('rejects an x outside 0 to the map width, showing the width in the message', () => {
    const message = 'paths[0].points[0].x must be a number from 0 to 64';
    for (const x of [-0.01, -1, 64.01, 1000]) {
      expect(rejected(fileWithPoint(0, { x, y: 1 })), String(x)).toBe(message);
    }
  });

  it('rejects a y outside 0 to the map height, showing the height in the message', () => {
    const message = 'paths[0].points[1].y must be a number from 0 to 48';
    for (const y of [-0.01, -1, 48.01, 1000]) {
      expect(rejected(fileWithPoint(1, { x: 1, y })), String(y)).toBe(message);
    }
  });

  it('rejects a missing x or y with the message for that field', () => {
    expect(rejected(fileWithPoint(0, { y: 1 }))).toBe('paths[0].points[0].x must be a number from 0 to 64');
    expect(rejected(fileWithPoint(0, { x: 1 }))).toBe('paths[0].points[0].y must be a number from 0 to 48');
  });

  it('rejects coordinates that are strings, null or booleans', () => {
    for (const value of ['1', 'NaN', null, true, {}]) {
      expect(rejected(fileWithPoint(0, { x: value, y: 1 })), JSON.stringify(value)).toBe(
        'paths[0].points[0].x must be a number from 0 to 64',
      );
      expect(rejected(fileWithPoint(0, { x: 1, y: value })), JSON.stringify(value)).toBe(
        'paths[0].points[0].y must be a number from 0 to 48',
      );
    }
  });

  it('rejects a coordinate that is not finite', () => {
    const raw = '[{"kind":"river","width":4,"points":[{"x":1e999,"y":1},{"x":2,"y":2}]}]';
    expect(rejected(fileWithRawPaths(raw))).toBe('paths[0].points[0].x must be a number from 0 to 64');
  });

  it('checks x before y within a point', () => {
    expect(rejected(fileWithPoint(0, { x: -1, y: -1 }))).toBe('paths[0].points[0].x must be a number from 0 to 64');
  });

  it('reports the first bad point when several points are bad', () => {
    const message = rejected(fileWithPoints([{ x: 1, y: 1 }, { x: 1, y: 99 }, { x: 99, y: 1 }]));
    expect(message).toBe('paths[0].points[1].y must be a number from 0 to 48');
  });

  it('reports the first bad path when several paths are bad', () => {
    const first = { ...validPath(), points: [{ x: 1, y: 99 }, { x: 2, y: 2 }] };
    const second = { ...validPath(), kind: 'canal' };
    expect(rejected(fileWithPaths([first, second]))).toBe('paths[0].points[0].y must be a number from 0 to 48');
  });

  it('uses the width and height of the map in the coordinate messages', () => {
    const obj = JSON.parse(serializeProject(createMapProject({ width: 100, height: 20 }))) as Record<string, unknown>;
    obj['paths'] = [{ kind: 'road', width: 2, points: [{ x: 101, y: 1 }, { x: 2, y: 2 }] }];
    expect(rejected(JSON.stringify(obj))).toBe('paths[0].points[0].x must be a number from 0 to 100');
    obj['paths'] = [{ kind: 'road', width: 2, points: [{ x: 1, y: 21 }, { x: 2, y: 2 }] }];
    expect(rejected(JSON.stringify(obj))).toBe('paths[0].points[0].y must be a number from 0 to 20');
  });
});

describe('parseProjectFile ordering with symbols, labels and settings', () => {
  it('reports a bad symbol before any paths problem', () => {
    const obj = baseObject();
    obj['symbols'] = [{ kind: 'dragon', x: 1, y: 1, scale: 1 }];
    obj['paths'] = [1];
    expect(rejected(JSON.stringify(obj))).toBe('symbols[0].kind must be a known symbol kind');
  });

  it('reports a paths problem before a labels problem', () => {
    const obj = baseObject();
    obj['paths'] = [1];
    obj['labels'] = [1];
    expect(rejected(JSON.stringify(obj))).toBe('paths[0] must be an object');
  });

  it('reports a paths problem before a settings problem', () => {
    const obj = baseObject();
    obj['paths'] = [1];
    obj['settings'] = 5;
    expect(rejected(JSON.stringify(obj))).toBe('paths[0] must be an object');
  });

  it('keeps rejecting labels that are not an array with labels must be an array', () => {
    const obj = baseObject();
    obj['paths'] = [validPath()];
    obj['labels'] = 'x';
    expect(rejected(JSON.stringify(obj))).toBe('labels must be an array');
  });

  it('keeps rejecting non-empty labels with labels are not supported by this version', () => {
    const obj = baseObject();
    obj['paths'] = [validPath()];
    obj['labels'] = [{}];
    expect(rejected(JSON.stringify(obj))).toBe('labels are not supported by this version');
  });

  it('accepts empty labels together with valid paths', () => {
    const obj = baseObject();
    obj['paths'] = [validPath()];
    const project = accepted(JSON.stringify(obj));
    expect(project.labels).toEqual([]);
    expect(pathsOf(project).length).toBe(1);
  });

  it('still rejects an unknown top-level key in a file that has paths', () => {
    const obj = baseObject();
    obj['paths'] = [validPath()];
    obj['extra'] = 1;
    expect(rejected(JSON.stringify(obj))).toBe('the file has an unknown key "extra"');
  });

  it('leaves the rest of the project unchanged when paths are present', () => {
    const obj = baseObject();
    obj['paths'] = [validPath()];
    const project = accepted(JSON.stringify(obj));
    expect(project.width).toBe(WIDTH);
    expect(project.height).toBe(HEIGHT);
    expect(project.symbols).toEqual([]);
    expect(project.settings).toEqual({ name: 'Untitled map' });
    expect(project.terrain.length).toBe(project.columns * project.rows);
  });
});

describe('parseProjectFile never throws for path input', () => {
  it('returns a rejection instead of throwing for hostile paths values', () => {
    const hostile: unknown[] = [
      [null],
      [[]],
      [{}],
      [{ kind: 'river' }],
      [{ kind: 'river', width: 4 }],
      [{ kind: 'river', width: 4, points: null }],
      [{ kind: 'river', width: 4, points: [null, null] }],
      [{ kind: 'river', width: 4, points: [[], []] }],
      [{ kind: 'toString', width: 4, points: [] }],
      [{ kind: { toString: 1 }, width: 4, points: [] }],
      [{ kind: 'river', width: { valueOf: 1 }, points: [] }],
      [{ kind: 'river', width: 4, points: [{ x: { valueOf: 1 }, y: 1 }, { x: 1, y: 1 }] }],
      { length: 5 },
      'paths',
    ];
    for (const value of hostile) {
      const text = fileWithPaths(value);
      expect(() => parseProjectFile(text), JSON.stringify(value)).not.toThrow();
      expect(parseProjectFile(text).ok, JSON.stringify(value)).toBe(false);
    }
  });

  it('returns a rejection for raw paths text that carries prototype keys everywhere', () => {
    const raws = [
      '[{"__proto__":1}]',
      '[{"constructor":1,"kind":"river","width":4,"points":[{"x":1,"y":1},{"x":2,"y":2}]}]',
      '[{"kind":"river","width":4,"points":[{"x":1,"y":1,"constructor":1},{"x":2,"y":2}]}]',
      '[{"kind":"river","width":4,"points":{"__proto__":[1,2],"length":2}}]',
    ];
    for (const raw of raws) {
      expect(() => parseProjectFile(fileWithRawPaths(raw)), raw).not.toThrow();
      expect(parseProjectFile(fileWithRawPaths(raw)).ok, raw).toBe(false);
    }
  });
});
