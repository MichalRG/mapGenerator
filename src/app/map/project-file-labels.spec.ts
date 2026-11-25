import { LABEL_COLORS, LABEL_FONTS, type PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

// Small maps keep every file tiny: 64 x 48 map units is a 16 x 12 cell grid.
const WIDTH = 64;
const HEIGHT = 48;
const TOP_LEVEL_KEYS = [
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
const LABEL_KEYS = ['text', 'x', 'y', 'size', 'font', 'bold', 'italic', 'color', 'halo', 'letterSpacing'];

const labelsOf = (project: MapProject): PlacedLabel[] => project.labels as PlacedLabel[];

function baseProject(): MapProject {
  return createMapProject({ width: WIDTH, height: HEIGHT });
}

function baseObject(): Record<string, unknown> {
  return JSON.parse(serializeProject(baseProject())) as Record<string, unknown>;
}

function fileWithLabels(labels: unknown): string {
  const obj = baseObject();
  obj['labels'] = labels;
  return JSON.stringify(obj);
}

/** Splices raw JSON text into the labels slot, so keys such as __proto__ and numbers such as 1e999 stay as written. */
function fileWithRawLabels(rawJson: string): string {
  const text = serializeProject(baseProject());
  const marker = '"labels":[]';
  expect(text.includes(marker), 'serialized base project has an empty labels slot').toBe(true);
  return text.replace(marker, `"labels":${rawJson}`);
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

const validLabel = (): Record<string, unknown> => ({
  text: 'Northmere',
  x: 10,
  y: 20,
  size: 32,
  font: 'serif',
  bold: false,
  italic: false,
  color: 'ink',
  halo: true,
  letterSpacing: 0,
});

/** A file with one label, after the edit has been applied to a valid label. */
function fileWithLabel(edit: (label: Record<string, unknown>) => void): string {
  const label = validLabel();
  edit(label);
  return fileWithLabels([label]);
}

/** A file whose single label has this field replaced. */
function fileWithField(field: string, value: unknown): string {
  return fileWithLabel((l) => {
    l[field] = value;
  });
}

/** A file whose single label has this field removed. */
function fileWithoutField(field: string): string {
  return fileWithLabel((l) => {
    delete l[field];
  });
}

describe('serializeProject with labels', () => {
  it('writes each label with exactly the ten keys in the documented order', () => {
    const project = baseProject();
    // Built with a different property order on purpose.
    labelsOf(project).push({
      letterSpacing: 3,
      halo: false,
      color: 'red',
      italic: true,
      bold: true,
      font: 'sans',
      size: 12.5,
      y: 4,
      x: 3,
      text: 'Bay',
    });
    const file = JSON.parse(serializeProject(project)) as { labels: Record<string, unknown>[] };
    expect(file.labels.length).toBe(1);
    expect(Object.keys(file.labels[0])).toEqual(LABEL_KEYS);
    expect(file.labels[0]).toEqual({
      text: 'Bay',
      x: 3,
      y: 4,
      size: 12.5,
      font: 'sans',
      bold: true,
      italic: true,
      color: 'red',
      halo: false,
      letterSpacing: 3,
    });
  });

  it('keeps the top-level key order with labels present', () => {
    const project = baseProject();
    labelsOf(project).push(validLabel() as unknown as PlacedLabel);
    expect(Object.keys(JSON.parse(serializeProject(project)) as object)).toEqual(TOP_LEVEL_KEYS);
  });

  it('drops runtime-only properties from labels', () => {
    const project = baseProject();
    labelsOf(project).push({ ...validLabel(), selected: true, cache: [1, 2], bounds: { left: 1 } } as unknown as PlacedLabel);
    const file = JSON.parse(serializeProject(project)) as { labels: Record<string, unknown>[] };
    expect(Object.keys(file.labels[0])).toEqual(LABEL_KEYS);
  });

  it('always writes letterSpacing', () => {
    const project = baseProject();
    labelsOf(project).push(validLabel() as unknown as PlacedLabel);
    const file = JSON.parse(serializeProject(project)) as { labels: Record<string, unknown>[] };
    expect(file.labels[0]['letterSpacing']).toBe(0);
  });

  it('writes empty labels for a project without labels', () => {
    const file = JSON.parse(serializeProject(baseProject())) as { labels: unknown[] };
    expect(file.labels).toEqual([]);
  });

  it('writes labels as new objects', () => {
    const project = baseProject();
    const label = validLabel() as unknown as PlacedLabel;
    labelsOf(project).push(label);
    serializeProject(project);
    expect(labelsOf(project)[0]).toBe(label);
    expect(Object.keys(label)).toEqual(Object.keys(validLabel()));
  });
});

describe('label round trip', () => {
  function everyLabel(): PlacedLabel[] {
    const labels: PlacedLabel[] = [];
    let i = 0;
    for (const font of LABEL_FONTS) {
      for (const color of LABEL_COLORS) {
        labels.push({
          text: `Label ${font} ${color}`,
          x: (i * 5) % WIDTH,
          y: (i * 3) % HEIGHT,
          size: 8 + i,
          font,
          bold: i % 2 === 0,
          italic: i % 3 === 0,
          color,
          halo: i % 2 === 1,
          letterSpacing: i,
        });
        i++;
      }
    }
    return labels;
  }

  it('returns identical labels for every font and colour', () => {
    const project = baseProject();
    labelsOf(project).push(...everyLabel());
    const parsed = accepted(serializeProject(project));
    expect(labelsOf(parsed)).toEqual(labelsOf(project));
    expect(labelsOf(parsed).length).toBe(LABEL_FONTS.length * LABEL_COLORS.length);
  });

  it('keeps a fractional size and letter spacing exactly', () => {
    const project = baseProject();
    labelsOf(project).push({ ...(validLabel() as unknown as PlacedLabel), size: 12.5, letterSpacing: 2.25, x: 0.5, y: 47.75 });
    const parsed = labelsOf(accepted(serializeProject(project)))[0];
    expect(parsed.size).toBe(12.5);
    expect(parsed.letterSpacing).toBe(2.25);
    expect(parsed.x).toBe(0.5);
    expect(parsed.y).toBe(47.75);
  });

  it('keeps a 100-character text and text with edge spaces', () => {
    const project = baseProject();
    const long = 'N'.repeat(100);
    labelsOf(project).push(
      { ...(validLabel() as unknown as PlacedLabel), text: long },
      { ...(validLabel() as unknown as PlacedLabel), text: ' A ' },
    );
    const parsed = labelsOf(accepted(serializeProject(project)));
    expect(parsed[0].text).toBe(long);
    expect(parsed[1].text).toBe(' A ');
  });

  it('keeps bold, italic and a halo that is turned off', () => {
    const project = baseProject();
    labelsOf(project).push({ ...(validLabel() as unknown as PlacedLabel), bold: true, italic: true, halo: false });
    const parsed = labelsOf(accepted(serializeProject(project)))[0];
    expect(parsed.bold).toBe(true);
    expect(parsed.italic).toBe(true);
    expect(parsed.halo).toBe(false);
  });

  it('returns new arrays and new objects, not the originals', () => {
    const project = baseProject();
    labelsOf(project).push(...everyLabel());
    const parsed = accepted(serializeProject(project));
    expect(parsed.labels).not.toBe(project.labels);
    for (let i = 0; i < labelsOf(parsed).length; i++) {
      expect(labelsOf(parsed)[i]).not.toBe(labelsOf(project)[i]);
    }
  });

  it('keeps symbols and paths next to labels', () => {
    const project = baseProject();
    project.symbols.push({ kind: 'castle', x: 5, y: 6, scale: 1 });
    project.paths.push({ kind: 'road', width: 3, points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] });
    labelsOf(project).push(validLabel() as unknown as PlacedLabel);
    const parsed = accepted(serializeProject(project));
    expect(parsed.symbols.length).toBe(1);
    expect(parsed.paths.length).toBe(1);
    expect(parsed.labels.length).toBe(1);
  });
});

describe('parseProjectFile accepts labels', () => {
  it('opens a file saved earlier with an empty labels slot', () => {
    expect(accepted(fileWithLabels([])).labels).toEqual([]);
  });

  it('reads an absent letterSpacing as 0 and still returns ten keys', () => {
    const label = labelsOf(accepted(fileWithoutField('letterSpacing')))[0];
    expect(label.letterSpacing).toBe(0);
    expect(Object.keys(label).sort()).toEqual([...LABEL_KEYS].sort());
  });

  it('accepts the keys in any order', () => {
    const shuffled = {
      halo: true,
      color: 'blue',
      italic: false,
      bold: true,
      font: 'sans',
      size: 40,
      y: 2,
      x: 1,
      text: 'Shuffled',
      letterSpacing: 4,
    };
    const label = labelsOf(accepted(fileWithLabels([shuffled])))[0];
    expect(label).toEqual({ ...shuffled });
  });

  it('accepts the smallest and the largest values', () => {
    const edge = labelsOf(
      accepted(
        fileWithLabels([
          { ...validLabel(), x: 0, y: 0, size: 8, letterSpacing: 0, text: 'a' },
          { ...validLabel(), x: WIDTH, y: HEIGHT, size: 256, letterSpacing: 64, text: 'a'.repeat(100) },
        ]),
      ),
    );
    expect(edge[0]).toMatchObject({ x: 0, y: 0, size: 8, letterSpacing: 0 });
    expect(edge[1]).toMatchObject({ x: WIDTH, y: HEIGHT, size: 256, letterSpacing: 64 });
    expect(edge[1].text.length).toBe(100);
  });

  it('accepts 2000 labels', () => {
    const labels = Array.from({ length: 2000 }, () => validLabel());
    expect(accepted(fileWithLabels(labels)).labels.length).toBe(2000);
  });

  it('returns labels with exactly ten fields rebuilt as new objects', () => {
    const input = validLabel();
    const label = labelsOf(accepted(fileWithLabels([input])))[0];
    expect(Object.keys(label).sort()).toEqual([...LABEL_KEYS].sort());
  });

  it('opens a file with one valid label', () => {
    const result = parseProjectFile(fileWithLabels([validLabel()]));
    expect(result.ok).toBe(true);
  });
});

describe('parseProjectFile rejects invalid labels', () => {
  it('rejects labels that are not an array', () => {
    for (const value of [{}, 'x', 5, null, true]) {
      expect(rejected(fileWithLabels(value)), JSON.stringify(value)).toBe('labels must be an array');
    }
  });

  it('rejects 2001 labels with the count message', () => {
    const labels = Array.from({ length: 2001 }, () => validLabel());
    expect(rejected(fileWithLabels(labels))).toBe('labels must have at most 2000 entries');
  });

  it('rejects an entry that is not an object', () => {
    for (const entry of [1, 'x', null, [], [1], true]) {
      expect(rejected(fileWithLabels([entry])), JSON.stringify(entry)).toBe('labels[0] must be an object');
    }
  });

  it('names the index of the first bad entry', () => {
    expect(rejected(fileWithLabels([validLabel(), validLabel(), 5]))).toBe('labels[2] must be an object');
  });

  it('rejects an unknown key and quotes it', () => {
    expect(rejected(fileWithField('extra', 1))).toBe('labels[0] has an unknown key "extra"');
  });

  it('reports an unknown key before the field problems', () => {
    expect(rejected(fileWithLabels([{ bogus: 1, text: 5 }]))).toBe('labels[0] has an unknown key "bogus"');
  });

  it('reports a JSON __proto__ key as an unknown key', () => {
    const raw =
      '[{"__proto__":{"font":"serif"},"text":"A","x":1,"y":1,"size":32,"font":"serif","bold":false,"italic":false,"color":"ink","halo":true}]';
    expect(rejected(fileWithRawLabels(raw))).toBe('labels[0] has an unknown key "__proto__"');
  });

  it('does not pollute Object.prototype while reading a label with a __proto__ key', () => {
    rejected(fileWithRawLabels('[{"__proto__":{"polluted":true},"text":"A"}]'));
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('reports a missing or invalid text', () => {
    const message = 'labels[0].text must be a non-blank single line of at most 100 characters';
    expect(rejected(fileWithoutField('text'))).toBe(message);
    for (const text of ['', ' ', '\t', 'a\nb', 'a\rb', 'a\u0085b', 'a b', 'a'.repeat(101), 5, null, ['a']]) {
      expect(rejected(fileWithField('text', text)), JSON.stringify(text)).toBe(message);
    }
  });

  it('reports x outside 0 to the map width', () => {
    const message = `labels[0].x must be a number from 0 to ${WIDTH}`;
    expect(rejected(fileWithoutField('x'))).toBe(message);
    for (const x of [-0.001, WIDTH + 0.001, '5', null, true]) {
      expect(rejected(fileWithField('x', x)), JSON.stringify(x)).toBe(message);
    }
  });

  it('reports y outside 0 to the map height', () => {
    const message = `labels[0].y must be a number from 0 to ${HEIGHT}`;
    expect(rejected(fileWithoutField('y'))).toBe(message);
    for (const y of [-0.001, HEIGHT + 0.001, '5', null, true]) {
      expect(rejected(fileWithField('y', y)), JSON.stringify(y)).toBe(message);
    }
  });

  it('reports a non-finite coordinate', () => {
    const raw = (x: string): string =>
      `[{"text":"A","x":${x},"y":1,"size":32,"font":"serif","bold":false,"italic":false,"color":"ink","halo":true}]`;
    expect(rejected(fileWithRawLabels(raw('1e999')))).toBe(`labels[0].x must be a number from 0 to ${WIDTH}`);
    expect(rejected(fileWithRawLabels(raw('-1e999')))).toBe(`labels[0].x must be a number from 0 to ${WIDTH}`);
  });

  it('reports a size outside 8 to 256', () => {
    const message = 'labels[0].size must be a number from 8 to 256';
    expect(rejected(fileWithoutField('size'))).toBe(message);
    for (const size of [7.99, 0, -1, 256.01, '32', null, false]) {
      expect(rejected(fileWithField('size', size)), JSON.stringify(size)).toBe(message);
    }
  });

  it('reports a non-finite size', () => {
    const raw =
      '[{"text":"A","x":1,"y":1,"size":1e999,"font":"serif","bold":false,"italic":false,"color":"ink","halo":true}]';
    expect(rejected(fileWithRawLabels(raw))).toBe('labels[0].size must be a number from 8 to 256');
  });

  it('reports an unknown font', () => {
    const message = 'labels[0].font must be a known label font';
    expect(rejected(fileWithoutField('font'))).toBe(message);
    for (const font of ['Serif', 'comic', '', '__proto__', 'toString', 'constructor', 5, null, ['serif']]) {
      expect(rejected(fileWithField('font', font)), JSON.stringify(font)).toBe(message);
    }
  });

  it('reports a bold value that is not a boolean', () => {
    const message = 'labels[0].bold must be a boolean';
    expect(rejected(fileWithoutField('bold'))).toBe(message);
    for (const bold of ['true', 1, 0, null]) {
      expect(rejected(fileWithField('bold', bold)), JSON.stringify(bold)).toBe(message);
    }
  });

  it('reports an italic value that is not a boolean', () => {
    const message = 'labels[0].italic must be a boolean';
    expect(rejected(fileWithoutField('italic'))).toBe(message);
    for (const italic of ['false', 1, 0, null]) {
      expect(rejected(fileWithField('italic', italic)), JSON.stringify(italic)).toBe(message);
    }
  });

  it('reports an unknown colour', () => {
    const message = 'labels[0].color must be a known label color';
    expect(rejected(fileWithoutField('color'))).toBe(message);
    for (const color of ['Ink', '#2b2118', 'mauve', '', '__proto__', 'toString', 'constructor', 5, null]) {
      expect(rejected(fileWithField('color', color)), JSON.stringify(color)).toBe(message);
    }
  });

  it('reports a halo value that is not a boolean', () => {
    const message = 'labels[0].halo must be a boolean';
    expect(rejected(fileWithoutField('halo'))).toBe(message);
    for (const halo of ['true', 1, 0, null]) {
      expect(rejected(fileWithField('halo', halo)), JSON.stringify(halo)).toBe(message);
    }
  });

  it('reports a letterSpacing that is present but outside 0 to 64', () => {
    const message = 'labels[0].letterSpacing must be a number from 0 to 64';
    for (const spacing of [-0.5, -1, 64.01, 65, '2', null, true]) {
      expect(rejected(fileWithField('letterSpacing', spacing)), JSON.stringify(spacing)).toBe(message);
    }
  });

  it('reports a non-finite letterSpacing', () => {
    const raw =
      '[{"text":"A","x":1,"y":1,"size":32,"font":"serif","bold":false,"italic":false,"color":"ink","halo":true,"letterSpacing":1e999}]';
    expect(rejected(fileWithRawLabels(raw))).toBe('labels[0].letterSpacing must be a number from 0 to 64');
  });

  it('points at the index of the bad entry in a field message', () => {
    const bad = { ...validLabel(), size: 1 };
    expect(rejected(fileWithLabels([validLabel(), validLabel(), bad]))).toBe(
      'labels[2].size must be a number from 8 to 256',
    );
  });

  it('checks the fields in the documented order', () => {
    const everything = {
      text: '',
      x: -1,
      y: -1,
      size: 1,
      font: 'x',
      bold: 1,
      italic: 1,
      color: 'x',
      halo: 1,
      letterSpacing: -1,
    };
    const expectations: [string, string][] = [
      ['text', 'labels[0].text must be a non-blank single line of at most 100 characters'],
      ['x', `labels[0].x must be a number from 0 to ${WIDTH}`],
      ['y', `labels[0].y must be a number from 0 to ${HEIGHT}`],
      ['size', 'labels[0].size must be a number from 8 to 256'],
      ['font', 'labels[0].font must be a known label font'],
      ['bold', 'labels[0].bold must be a boolean'],
      ['italic', 'labels[0].italic must be a boolean'],
      ['color', 'labels[0].color must be a known label color'],
      ['halo', 'labels[0].halo must be a boolean'],
      ['letterSpacing', 'labels[0].letterSpacing must be a number from 0 to 64'],
    ];
    const remaining: Record<string, unknown> = { ...everything };
    for (const [field, message] of expectations) {
      expect(rejected(fileWithLabels([remaining])), field).toBe(message);
      remaining[field] = validLabel()[field];
    }
  });

  it('never says labels are not supported by this version', () => {
    const files = [
      fileWithLabels('x'),
      fileWithLabels([{}]),
      fileWithLabels(['x']),
      fileWithLabels([validLabel(), 1]),
      fileWithField('font', '__proto__'),
      fileWithLabels(Array.from({ length: 2001 }, () => validLabel())),
    ];
    for (const text of files) expect(rejected(text)).not.toContain('not supported by this version');
  });

  it('rejects instead of throwing for odd label values', () => {
    const odd: unknown[] = [
      [null],
      [[]],
      [{ text: { toString: 'x' } }],
      [{ ...validLabel(), font: { id: 'serif' } }],
      [{ ...validLabel(), color: ['ink'] }],
      [{ ...validLabel(), constructor: 1 }],
    ];
    for (const labels of odd) {
      expect(() => parseProjectFile(fileWithLabels(labels)), JSON.stringify(labels)).not.toThrow();
      expect(parseProjectFile(fileWithLabels(labels)).ok, JSON.stringify(labels)).toBe(false);
    }
  });
});

describe('parseProjectFile ordering with labels', () => {
  it('reports a symbols problem before a labels problem', () => {
    const obj = baseObject();
    obj['symbols'] = [1];
    obj['labels'] = [1];
    expect(rejected(JSON.stringify(obj))).toBe('symbols[0] must be an object');
  });

  it('reports a paths problem before a labels problem', () => {
    const obj = baseObject();
    obj['paths'] = [1];
    obj['labels'] = [1];
    expect(rejected(JSON.stringify(obj))).toBe('paths[0] must be an object');
  });

  it('reports a labels problem before a settings problem', () => {
    const obj = baseObject();
    obj['labels'] = [1];
    obj['settings'] = 5;
    expect(rejected(JSON.stringify(obj))).toBe('labels[0] must be an object');
  });

  it('still reports a settings problem after valid labels', () => {
    const obj = baseObject();
    obj['labels'] = [validLabel()];
    obj['settings'] = 5;
    expect(rejected(JSON.stringify(obj))).toBe('settings must be an object');
  });

  it('still reports a labels slot that is not an array after valid symbols and paths', () => {
    const obj = baseObject();
    obj['symbols'] = [{ kind: 'castle', x: 1, y: 1, scale: 1 }];
    obj['paths'] = [{ kind: 'road', width: 3, points: [{ x: 1, y: 1 }, { x: 5, y: 5 }] }];
    obj['labels'] = {};
    expect(rejected(JSON.stringify(obj))).toBe('labels must be an array');
  });

  it('keeps the file version at 3', () => {
    const file = JSON.parse(serializeProject(baseProject())) as { version: number };
    expect(file.version).toBe(3);
  });
});
