import { copyPlacedLabel, type PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

/**
 * C1: the optional label `curve` in the project file. Written only when not 0 (as the eleventh key),
 * read strictly, 0 and -0 normalised away, files from earlier slices open straight. The new field is
 * only set through unknown casts and raw JSON, because PlacedLabel has no curve field at base. The
 * single import of a new symbol is copyPlacedLabel, used for the history-independent copy check.
 */

const WIDTH = 64;
const HEIGHT = 48;
const LABEL_KEYS = ['text', 'x', 'y', 'size', 'font', 'bold', 'italic', 'color', 'halo', 'letterSpacing'];
const CURVE_MESSAGE = 'labels[0].curve must be a number from -180 to 180';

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

/** Splices raw JSON text into the labels slot, so numbers such as 1e999 and -0 stay as written. */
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

function fileWithCurve(curve: unknown): string {
  return fileWithLabels([{ ...validLabel(), curve }]);
}

/** A project holding one label that carries this curve (through a cast). */
function projectWithCurve(curve: unknown, extra: Record<string, unknown> = {}): MapProject {
  const project = baseProject();
  labelsOf(project).push({ ...validLabel(), ...extra, curve } as unknown as PlacedLabel);
  return project;
}

const curveOf = (label: PlacedLabel): unknown => (label as unknown as { curve?: unknown }).curve;

describe('serializeProject with a label curve', () => {
  it('writes a curved label as the ten keys followed by curve', () => {
    const file = JSON.parse(serializeProject(projectWithCurve(90))) as { labels: Record<string, unknown>[] };
    expect(Object.keys(file.labels[0])).toEqual([...LABEL_KEYS, 'curve']);
    expect(file.labels[0]['curve']).toBe(90);
  });

  it('writes the stored curve value as it is, fractions and extremes included', () => {
    for (const curve of [12.5, -180, 180, -0.25]) {
      const file = JSON.parse(serializeProject(projectWithCurve(curve))) as { labels: Record<string, unknown>[] };
      expect(file.labels[0]['curve'], String(curve)).toBe(curve);
    }
  });

  it('puts curve last even when the label object was built in another order', () => {
    const project = baseProject();
    labelsOf(project).push({
      curve: 45,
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
    } as unknown as PlacedLabel);
    const file = JSON.parse(serializeProject(project)) as { labels: Record<string, unknown>[] };
    expect(Object.keys(file.labels[0])).toEqual([...LABEL_KEYS, 'curve']);
  });

  it('writes exactly the ten keys for a label without curve and for curve 0, -0 and NaN', () => {
    for (const curve of [undefined, 0, -0, NaN]) {
      const project = projectWithCurve(curve);
      const file = JSON.parse(serializeProject(project)) as { labels: Record<string, unknown>[] };
      expect(Object.keys(file.labels[0]), String(curve)).toEqual(LABEL_KEYS);
    }
  });

  it('gives byte-identical text for a straight label with and without a zero curve', () => {
    const plain = baseProject();
    labelsOf(plain).push(validLabel() as unknown as PlacedLabel);
    expect(serializeProject(projectWithCurve(0))).toBe(serializeProject(plain));
    expect(serializeProject(projectWithCurve(undefined))).toBe(serializeProject(plain));
  });

  it('writes only the curved labels with a curve key in a mixed project', () => {
    const project = baseProject();
    labelsOf(project).push(
      validLabel() as unknown as PlacedLabel,
      { ...validLabel(), text: 'Bay', curve: -60 } as unknown as PlacedLabel,
      { ...validLabel(), text: 'Pass', curve: 0 } as unknown as PlacedLabel,
    );
    const file = JSON.parse(serializeProject(project)) as { labels: Record<string, unknown>[] };
    expect(file.labels.map((l) => Object.keys(l).length)).toEqual([10, 11, 10]);
    expect(file.labels[1]['curve']).toBe(-60);
  });
});

describe('parseProjectFile with a label curve', () => {
  it('reads an absent curve as a straight label with exactly the ten keys', () => {
    const label = labelsOf(accepted(fileWithLabels([validLabel()])))[0];
    expect(Object.keys(label)).toEqual(LABEL_KEYS);
  });

  it('keeps any number from -180 to 180 exactly as read, fractions included', () => {
    for (const curve of [1, -1, 90, -90, 12.5, -0.1, 179.99, -180, 180]) {
      const label = labelsOf(accepted(fileWithCurve(curve)))[0];
      expect(curveOf(label), String(curve)).toBe(curve);
      expect(Object.keys(label), String(curve)).toEqual([...LABEL_KEYS, 'curve']);
    }
  });

  it('accepts an explicit 0 and normalises it away', () => {
    const label = labelsOf(accepted(fileWithCurve(0)))[0];
    expect(Object.keys(label)).toEqual(LABEL_KEYS);
  });

  it('accepts an explicit -0 written as raw JSON text and normalises it away', () => {
    const raw = JSON.stringify([{ ...validLabel(), curve: 0 }]).replace('"curve":0', '"curve":-0');
    expect(raw.includes('"curve":-0')).toBe(true);
    const label = labelsOf(accepted(fileWithRawLabels(raw)))[0];
    expect(Object.keys(label)).toEqual(LABEL_KEYS);
  });

  it('accepts the keys in any order, with curve first', () => {
    const shuffled = {
      curve: -45,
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
    expect({ ...label }).toEqual({ ...shuffled });
  });

  it('returns a label that is a new object, with its values copied', () => {
    const input = { ...validLabel(), curve: 30 };
    const first = labelsOf(accepted(fileWithLabels([input])))[0];
    const second = labelsOf(accepted(fileWithLabels([input])))[0];
    expect(first).not.toBe(second);
    expect(curveOf(first)).toBe(30);
  });

  it('rejects an invalid curve with the exact located message', () => {
    const invalid: unknown[] = ['10', '', true, false, null, {}, [], [10], -180.5, 180.5, 181, -181, 1000];
    for (const curve of invalid) {
      expect(rejected(fileWithCurve(curve)), JSON.stringify(curve)).toBe(CURVE_MESSAGE);
    }
  });

  it('rejects numbers that JSON text writes beyond the finite range', () => {
    for (const number of ['1e999', '-1e999']) {
      const raw = `[${JSON.stringify(validLabel()).slice(0, -1)},"curve":${number}}]`;
      expect(rejected(fileWithRawLabels(raw)), number).toBe(CURVE_MESSAGE);
    }
  });

  it('names the index of the label with the invalid curve', () => {
    const file = fileWithLabels([validLabel(), { ...validLabel(), curve: 10 }, { ...validLabel(), curve: 999 }]);
    expect(rejected(file)).toBe('labels[2].curve must be a number from -180 to 180');
  });

  it('reports an invalid letterSpacing before an invalid curve', () => {
    const file = fileWithLabels([{ ...validLabel(), letterSpacing: 999, curve: 999 }]);
    expect(rejected(file)).toBe('labels[0].letterSpacing must be a number from 0 to 64');
  });

  it('still rejects other unknown keys next to a valid curve', () => {
    const file = fileWithLabels([{ ...validLabel(), curve: 10, spin: 3 }]);
    expect(rejected(file)).toBe('labels[0] has an unknown key "spin"');
  });
});

describe('project file round trip of label curves', () => {
  it('returns the same curve for every curved label and none for straight labels', () => {
    const project = baseProject();
    const curves = [90, -180, 180, 12.5, undefined, -33];
    for (const [i, curve] of curves.entries()) {
      labelsOf(project).push({ ...validLabel(), text: `L${i}`, curve } as unknown as PlacedLabel);
    }
    const back = labelsOf(accepted(serializeProject(project)));
    expect(back.map(curveOf)).toEqual(curves);
    expect(Object.keys(back[4])).toEqual(LABEL_KEYS);
    expect(Object.keys(back[0])).toEqual([...LABEL_KEYS, 'curve']);
  });

  it('serialises a reopened project to the same text', () => {
    const text = serializeProject(projectWithCurve(75));
    expect(serializeProject(accepted(text))).toBe(text);
  });

  it('keeps the file version 2', () => {
    const file = JSON.parse(serializeProject(projectWithCurve(75))) as { version: number };
    expect(file.version).toBe(2);
  });

  it('opens files from earlier slices, with ten or nine label keys, as straight labels', () => {
    const nine = validLabel();
    delete nine['letterSpacing'];
    const labels = labelsOf(accepted(fileWithLabels([validLabel(), nine])));
    expect(labels.length).toBe(2);
    for (const label of labels) expect(Object.keys(label)).toEqual(LABEL_KEYS);
  });

  it('copies a reopened curved label with its curve through copyPlacedLabel', () => {
    const label = labelsOf(accepted(serializeProject(projectWithCurve(-120))))[0];
    expect(curveOf(copyPlacedLabel(label))).toBe(-120);
  });
});
