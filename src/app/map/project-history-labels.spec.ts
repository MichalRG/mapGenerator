import type { Brush } from './brush';
import { TerrainCode } from './catalog';
import { MAX_HISTORY, StrokeRecorder, type EditPatch } from './history';
import type { PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import { ProjectHistory, type HistoryEntry } from './project-history';
import type { PlacedSymbol } from './symbols';

// Label entries are built through an unknown cast, and the labels slot is read through a
// PlacedLabel[] cast, so this file depends on the new label types only through its import of ./labels.
const entry = (e: object): HistoryEntry => e as unknown as HistoryEntry;
const labelsOf = (project: MapProject): PlacedLabel[] => project.labels as PlacedLabel[];

const LAND: Brush = { kind: 'terrain', terrain: TerrainCode.Land };
const LABELS_EFFECT = { type: 'labels' };

function smallProject(): MapProject {
  return createMapProject({ width: 40, height: 40 });
}

function lab(text: string, x = 10, y = 10): PlacedLabel {
  return {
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
}

function clone(label: PlacedLabel): PlacedLabel {
  return JSON.parse(JSON.stringify(label)) as PlacedLabel;
}

function sym(x: number, y: number): PlacedSymbol {
  return { kind: 'mountain', x, y, scale: 1 };
}

function stroke(project: MapProject, indices: number[]): EditPatch {
  const recorder = new StrokeRecorder(project);
  recorder.paint(LAND, indices);
  const patch = recorder.finish();
  if (!patch) throw new Error('expected the stroke to change at least one cell');
  return patch;
}

describe('ProjectHistory label-add', () => {
  it('removes the added label on undo and reports a labels effect', () => {
    const project = smallProject();
    const a = lab('Alpha');
    labelsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    expect(history.undo(project)).toEqual(LABELS_EFFECT);
    expect(labelsOf(project)).toEqual([]);
  });

  it('inserts a fresh copy at the same index on redo and reports a labels effect', () => {
    const project = smallProject();
    const [a, b, c] = [lab('A'), lab('B'), lab('C')];
    labelsOf(project).push(a, b, c);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 1, label: b }));
    history.undo(project);
    expect(labelsOf(project)).toEqual([a, c]);
    expect(history.redo(project)).toEqual(LABELS_EFFECT);
    const labels = labelsOf(project);
    expect(labels).toEqual([a, b, c]);
    expect(labels[1]).not.toBe(b);
  });

  it('is not affected by later changes to the pushed label-add label', () => {
    const project = smallProject();
    const a = lab('Alpha');
    const original = clone(a);
    labelsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    a.text = 'Changed';
    a.bold = true;
    a.x = 99;
    history.undo(project);
    history.redo(project);
    expect(labelsOf(project)).toEqual([original]);
  });

  it('is not affected by changes to the restored label after an undo and redo', () => {
    const project = smallProject();
    const a = lab('Alpha');
    const original = clone(a);
    labelsOf(project).push(a);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    history.undo(project);
    history.redo(project);
    labelsOf(project)[0].text = 'Edited in place';
    labelsOf(project)[0].size = 77;
    history.undo(project);
    history.redo(project);
    expect(labelsOf(project)).toEqual([original]);
  });
});

describe('ProjectHistory label-delete', () => {
  it('inserts a fresh copy at the same index on undo and reports a labels effect', () => {
    const project = smallProject();
    const [a, b, c] = [lab('A'), lab('B'), lab('C')];
    labelsOf(project).push(a, c);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-delete', index: 1, label: b }));
    expect(history.undo(project)).toEqual(LABELS_EFFECT);
    const labels = labelsOf(project);
    expect(labels).toEqual([a, b, c]);
    expect(labels[1]).not.toBe(b);
  });

  it('removes the label again on redo and reports a labels effect', () => {
    const project = smallProject();
    const [a, b, c] = [lab('A'), lab('B'), lab('C')];
    labelsOf(project).push(a, c);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-delete', index: 1, label: b }));
    history.undo(project);
    expect(history.redo(project)).toEqual(LABELS_EFFECT);
    expect(labelsOf(project)).toEqual([a, c]);
  });

  it('is not affected by later changes to the pushed label-delete label', () => {
    const project = smallProject();
    const b = lab('B');
    const original = clone(b);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-delete', index: 0, label: b }));
    b.text = 'Changed';
    b.color = 'red';
    history.undo(project);
    expect(labelsOf(project)).toEqual([original]);
  });
});

describe('ProjectHistory label-edit', () => {
  it('replaces the element with a copy of before on undo and reports a labels effect', () => {
    const project = smallProject();
    const before = lab('Before');
    const after = { ...lab('After'), size: 64, bold: true, color: 'red' as const };
    labelsOf(project).push(lab('First'), after);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 1, before, after }));
    expect(history.undo(project)).toEqual(LABELS_EFFECT);
    const labels = labelsOf(project);
    expect(labels[1]).toEqual(before);
    expect(labels[1]).not.toBe(before);
    expect(labels[0]).toEqual(lab('First'));
  });

  it('replaces the element with a copy of after on redo and reports a labels effect', () => {
    const project = smallProject();
    const before = lab('Before');
    const after = { ...lab('After'), size: 64, italic: true };
    labelsOf(project).push(before);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    history.undo(project);
    expect(history.redo(project)).toEqual(LABELS_EFFECT);
    expect(labelsOf(project)[0]).toEqual(after);
    expect(labelsOf(project)[0]).not.toBe(after);
  });

  it('does not change the object that was in the slot before the step', () => {
    const project = smallProject();
    const before = lab('Before');
    const after = { ...lab('After'), size: 64 };
    const current = clone(after);
    labelsOf(project).push(current);
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    history.undo(project);
    expect(current).toEqual(after);
    expect(labelsOf(project)[0]).not.toBe(current);
  });

  it('changes nothing but still reports a labels effect when the index is out of range', () => {
    const project = smallProject();
    labelsOf(project).push(lab('Only'));
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 5, before: lab('B'), after: lab('A') }));
    expect(history.undo(project)).toEqual(LABELS_EFFECT);
    expect(labelsOf(project)).toEqual([lab('Only')]);
    expect(history.redo(project)).toEqual(LABELS_EFFECT);
    expect(labelsOf(project)).toEqual([lab('Only')]);
  });

  it('changes nothing for an empty label list', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before: lab('B'), after: lab('A') }));
    expect(history.undo(project)).toEqual(LABELS_EFFECT);
    expect(labelsOf(project)).toEqual([]);
  });

  it('is not affected by later changes to the pushed before and after labels', () => {
    const project = smallProject();
    const before = lab('Before');
    const after = { ...lab('After'), size: 64 };
    const originalBefore = clone(before);
    const originalAfter = clone(after);
    labelsOf(project).push(clone(after));
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    before.text = 'Mutated before';
    after.text = 'Mutated after';
    after.halo = false;
    history.undo(project);
    expect(labelsOf(project)[0]).toEqual(originalBefore);
    history.redo(project);
    expect(labelsOf(project)[0]).toEqual(originalAfter);
  });

  it('is not affected by editing the restored label in place', () => {
    const project = smallProject();
    const before = lab('Before');
    const after = { ...lab('After'), size: 64 };
    labelsOf(project).push(clone(after));
    const history = new ProjectHistory();
    history.push(entry({ type: 'label-edit', index: 0, before, after }));
    history.undo(project);
    labelsOf(project)[0].text = 'Edited in place';
    history.redo(project);
    history.undo(project);
    expect(labelsOf(project)[0]).toEqual(before);
  });
});

describe('ProjectHistory with label entries', () => {
  it('undoes and redoes a mixed sequence in order', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const a = lab('A');
    labelsOf(project).push(a);
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    const edited = { ...lab('A2'), size: 50 };
    labelsOf(project)[0] = clone(edited);
    history.push(entry({ type: 'label-edit', index: 0, before: a, after: edited }));
    labelsOf(project).splice(0, 1);
    history.push(entry({ type: 'label-delete', index: 0, label: edited }));

    history.undo(project);
    expect(labelsOf(project)).toEqual([edited]);
    history.undo(project);
    expect(labelsOf(project)).toEqual([a]);
    history.undo(project);
    expect(labelsOf(project)).toEqual([]);
    expect(history.undo(project)).toBeNull();
    history.redo(project);
    expect(labelsOf(project)).toEqual([a]);
    history.redo(project);
    expect(labelsOf(project)).toEqual([edited]);
    history.redo(project);
    expect(labelsOf(project)).toEqual([]);
    expect(history.redo(project)).toBeNull();
  });

  it('clears the redo stack when a label entry is pushed', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const a = lab('A');
    labelsOf(project).push(a);
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    history.undo(project);
    expect(history.canRedo).toBe(true);
    expect(history.redoSize).toBe(1);
    history.push(entry({ type: 'label-add', index: 0, label: lab('B') }));
    expect(history.canRedo).toBe(false);
    expect(history.redoSize).toBe(0);
  });

  it('clears the redo stack of a label entry when a symbol entry is pushed', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const a = lab('A');
    labelsOf(project).push(a);
    history.push(entry({ type: 'label-add', index: 0, label: a }));
    history.undo(project);
    expect(history.redoSize).toBe(1);
    history.push({ type: 'symbol-add', index: 0, symbol: sym(1, 1) });
    expect(history.redoSize).toBe(0);
  });

  it('counts label entries in the shared cap of MAX_HISTORY', () => {
    expect(MAX_HISTORY).toBe(100);
    const history = new ProjectHistory();
    for (let i = 0; i < MAX_HISTORY; i++) {
      history.push(entry({ type: 'label-add', index: i, label: lab(`L${i}`) }));
    }
    expect(history.undoSize).toBe(MAX_HISTORY);
    history.push(entry({ type: 'label-add', index: MAX_HISTORY, label: lab('extra') }));
    expect(history.undoSize).toBe(MAX_HISTORY);
  });

  it('drops the oldest of 101 mixed entries and keeps the newest 100', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    // The oldest entry is a label-add; 100 symbol and path entries follow it.
    const oldest = lab('Oldest');
    labelsOf(project).push(oldest);
    history.push(entry({ type: 'label-add', index: 0, label: oldest }));
    for (let i = 0; i < 40; i++) {
      project.symbols.push(sym(i, 1));
      history.push({ type: 'symbol-add', index: i, symbol: sym(i, 1) });
    }
    for (let i = 0; i < 30; i++) {
      project.paths.push({ kind: 'road', width: 3, points: [{ x: 1, y: i }, { x: 9, y: i }] });
      history.push({ type: 'path-add', index: i, path: project.paths[i] });
    }
    for (let i = 0; i < 20; i++) {
      labelsOf(project).push(lab(`L${i}`));
      history.push(entry({ type: 'label-add', index: i + 1, label: lab(`L${i}`) }));
    }
    const patch = stroke(project, [0, 1, 2]);
    history.push({ type: 'stroke', patch });
    for (let i = 0; i < 9; i++) {
      labelsOf(project).push(lab(`M${i}`));
      history.push(entry({ type: 'label-add', index: 21 + i, label: lab(`M${i}`) }));
    }
    expect(history.undoSize).toBe(MAX_HISTORY);

    let steps = 0;
    while (history.canUndo) {
      history.undo(project);
      steps++;
    }
    expect(steps).toBe(MAX_HISTORY);
    // The oldest label-add was dropped, so its label is the one thing history never removes.
    expect(labelsOf(project)).toEqual([oldest]);
    expect(project.symbols).toEqual([]);
    expect(project.paths).toEqual([]);
  });

  it('keeps stroke, symbol and path behaviour unchanged next to label entries', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const patch = stroke(project, [0, 1]);
    history.push({ type: 'stroke', patch });
    project.symbols.push(sym(5, 5));
    history.push({ type: 'symbol-add', index: 0, symbol: sym(5, 5) });
    project.paths.push({ kind: 'river', width: 4, points: [{ x: 1, y: 1 }, { x: 8, y: 8 }] });
    history.push({ type: 'path-add', index: 0, path: project.paths[0] });
    const a = lab('A');
    labelsOf(project).push(a);
    history.push(entry({ type: 'label-add', index: 0, label: a }));

    expect(history.undo(project)).toEqual(LABELS_EFFECT);
    expect(history.undo(project)).toEqual({ type: 'paths' });
    expect(history.undo(project)).toEqual({ type: 'symbols' });
    const effect = history.undo(project);
    expect(effect?.type).toBe('region');
    expect(project.symbols).toEqual([]);
    expect(project.paths).toEqual([]);
    expect(history.undo(project)).toBeNull();
  });
});
