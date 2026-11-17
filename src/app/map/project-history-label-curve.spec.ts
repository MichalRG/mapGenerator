import { TerrainCode } from './catalog';
import { labelCurve, type PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import { ProjectHistory, packCells, type HistoryEntry } from './project-history';

/**
 * C1: every ProjectHistory copy of a label carries its curve exactly when the source has it
 * (label-add, label-delete, label-edit before and after, and the generate entry's removedLabels), and
 * copies of straight labels never gain a curve key. Entries and curved labels are built through
 * unknown casts, because PlacedLabel has no curve field at base; curves are read through labelCurve.
 */

const BASE_KEYS = ['text', 'x', 'y', 'size', 'font', 'bold', 'italic', 'color', 'halo', 'letterSpacing'];
const entry = (e: object): HistoryEntry => e as unknown as HistoryEntry;
const labelsOf = (project: MapProject): PlacedLabel[] => project.labels as PlacedLabel[];

function smallProject(): MapProject {
  return createMapProject({ width: 64, height: 48 });
}

function lab(text: string, curve?: unknown, x = 10, y = 10): PlacedLabel {
  const base: Record<string, unknown> = {
    text,
    x,
    y,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
  };
  if (curve !== undefined) base['curve'] = curve;
  return base as unknown as PlacedLabel;
}

const keysOf = (label: PlacedLabel): string[] => Object.keys(label);

describe('ProjectHistory label-add with a curve', () => {
  it('restores the curve on redo and drops the label on undo', () => {
    const project = smallProject();
    const a = lab('Bay', 90);
    labelsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    history.undo(project);
    expect(labelsOf(project)).toEqual([]);
    history.redo(project);
    const back = labelsOf(project)[0];
    expect(labelCurve(back)).toBe(90);
    expect(keysOf(back)).toEqual([...BASE_KEYS, 'curve']);
    expect(back).not.toBe(a);
  });

  it('keeps the curve it was pushed with when the source changes afterwards', () => {
    const project = smallProject();
    const a = lab('Bay', -45);
    labelsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    (a as unknown as { curve: number }).curve = 170;
    history.undo(project);
    history.redo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(-45);
  });

  it('keeps a fractional curve as stored', () => {
    const project = smallProject();
    const a = lab('Bay', 12.5);
    labelsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    history.undo(project);
    history.redo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(12.5);
  });

  it('gives a straight label no curve key, also when its curve was 0', () => {
    for (const curve of [undefined, 0]) {
      const project = smallProject();
      const a = lab('Plain', curve);
      labelsOf(project).push(a);
      const history = new ProjectHistory();
      history.push(entry({ type: 'label-add', index: 0, label: a }));
      history.undo(project);
      history.redo(project);
      expect(keysOf(labelsOf(project)[0]), String(curve)).toEqual(BASE_KEYS);
    }
  });
});

describe('ProjectHistory label-delete with a curve', () => {
  it('restores the deleted label with its curve on undo and removes it again on redo', () => {
    const project = smallProject();
    const b = lab('Bay', -120);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-delete', index: 0, label: b }));
    history.undo(project);
    const back = labelsOf(project)[0];
    expect(labelCurve(back)).toBe(-120);
    expect(keysOf(back)).toEqual([...BASE_KEYS, 'curve']);
    history.redo(project);
    expect(labelsOf(project)).toEqual([]);
    history.undo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(-120);
  });

  it('restores a straight deleted label without a curve key', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-delete', index: 0, label: lab('Plain') }));
    history.undo(project);
    expect(keysOf(labelsOf(project)[0])).toEqual(BASE_KEYS);
  });
});

describe('ProjectHistory label-edit with a curve', () => {
  it('moves between a straight before and a curved after on undo and redo', () => {
    const project = smallProject();
    const before = lab('Bay');
    const after = lab('Bay', 90);
    labelsOf(project).push(after);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    history.undo(project);
    expect(keysOf(labelsOf(project)[0])).toEqual(BASE_KEYS);
    expect(labelCurve(labelsOf(project)[0])).toBe(0);
    history.redo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(90);
    expect(keysOf(labelsOf(project)[0])).toEqual([...BASE_KEYS, 'curve']);
  });

  it('moves between a curved before and a straight after on undo and redo', () => {
    const project = smallProject();
    const before = lab('Bay', -30);
    const after = lab('Bay');
    labelsOf(project).push(after);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    history.undo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(-30);
    history.redo(project);
    expect(keysOf(labelsOf(project)[0])).toEqual(BASE_KEYS);
  });

  it('keeps the curves of both sides when the pushed labels change afterwards', () => {
    const project = smallProject();
    const before = lab('Bay', 10);
    const after = lab('Bay', 20);
    labelsOf(project).push(after);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    (before as unknown as { curve: number }).curve = 111;
    (after as unknown as { curve: number }).curve = 122;
    history.undo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(10);
    history.redo(project);
    expect(labelCurve(labelsOf(project)[0])).toBe(20);
  });
});

describe('ProjectHistory generate entry with removed curved labels', () => {
  function generated(removed: PlacedLabel[]): { project: MapProject; history: ProjectHistory } {
    const project = smallProject();
    const beforeTerrain = project.terrain.slice();
    const beforeBiome = project.biome.slice();
    const afterTerrain = project.terrain.slice();
    const afterBiome = project.biome.slice();
    for (let i = 10; i < 20; i++) afterTerrain[i] = TerrainCode.Land;
    project.terrain.set(afterTerrain);
    project.biome.set(afterBiome);
    const history = new ProjectHistory();
    history.push(
      entry({
        type: 'generate',
        before: packCells(beforeTerrain, beforeBiome),
        after: packCells(afterTerrain, afterBiome),
        insertIndex: 0,
        symbols: [],
        removedLabels: removed,
      }),
    );
    return { project, history };
  }

  it('restores each removed label with its curve on undo and removes them on redo', () => {
    const removed = [lab('Bay', 90, 20, 20), lab('Plain', undefined, 30, 30), lab('Cove', -180, 40, 40)];
    const { project, history } = generated(removed);
    history.undo(project);
    const labels = labelsOf(project);
    expect(labels.map((l) => l.text)).toEqual(['Bay', 'Plain', 'Cove']);
    expect(labels.map(labelCurve)).toEqual([90, 0, -180]);
    expect(keysOf(labels[1])).toEqual(BASE_KEYS);
    history.redo(project);
    expect(labelsOf(project)).toEqual([]);
    history.undo(project);
    expect(labelsOf(project).map(labelCurve)).toEqual([90, 0, -180]);
  });

  it('keeps the curves it was pushed with when the removed labels change afterwards', () => {
    const removed = [lab('Bay', 90)];
    const { project, history } = generated(removed);
    (removed[0] as unknown as { curve: number }).curve = 5;
    removed.length = 0;
    history.undo(project);
    expect(labelsOf(project).map(labelCurve)).toEqual([90]);
  });
});
