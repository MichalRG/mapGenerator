import type { Point } from '../map/coordinates';
import { labelBounds } from '../map/label-geometry';
import { createMapProject } from '../map/map-project';
import { labelCurve, type PlacedLabel } from '../map/labels';
import { EditorStore, type LabelCurveEditing, type LabelEditing } from './editor-store';
import type { ToolId } from './tools';

/**
 * C1: the label curve in EditorStore. New members are reached through `store as unknown as
 * LabelCurveEditing`, tool ids through a cast, and curved labels are built through an unknown cast,
 * because PlacedLabel has no curve field at base. With Select label active and a label selected,
 * setLabelCurve edits that label as one undo step; otherwise it sets the default of the next Add label.
 * Undo is never run while a drag is open: every selection that is checked through the history is
 * followed by a value-changing edit (which ends the drag) or by endLabelDrag().
 *
 * Geometry: the fresh store has view scale 1, so a map point is also the local point. A 32 px serif
 * 'Northmere' label is about 158 x 38 map units.
 */
const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });
const BASE_KEYS = ['text', 'x', 'y', 'size', 'font', 'bold', 'italic', 'color', 'halo', 'letterSpacing'];

interface CurveRig {
  store: EditorStore;
  ed: LabelEditing;
  cur: LabelCurveEditing;
  /** labelsChanged emissions so far. */
  emitted: () => number;
}

function rig(): CurveRig {
  const store = new EditorStore();
  const ed = store as unknown as LabelEditing;
  let count = 0;
  ed.labelsChanged.subscribe(() => count++);
  return { store, ed, cur: store as unknown as LabelCurveEditing, emitted: () => count };
}

function lab(text: string, x: number, y: number, curve?: unknown): PlacedLabel {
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

function seed(r: CurveRig, ...labels: PlacedLabel[]): void {
  r.store.project.labels.push(...labels.map((l) => ({ ...l })));
}

const keysOf = (l: PlacedLabel): string[] => Object.keys(l);
const labelAt = (r: CurveRig, index = 0): PlacedLabel => r.store.project.labels[index];
const without = (l: PlacedLabel): Record<string, unknown> => {
  const copy = { ...(l as unknown as Record<string, unknown>) };
  delete copy['curve'];
  return copy;
};

/** A rig with 'Alpha' at (600, 600) and 'Bravo' at (1400, 600), Alpha selected under Select label. */
function selected(curve?: unknown): { r: CurveRig; alpha: PlacedLabel; bravo: PlacedLabel } {
  const r = rig();
  const alpha = lab('Alpha', 600, 600, curve);
  const bravo = lab('Bravo', 1400, 600);
  seed(r, alpha, bravo);
  r.store.selectTool(tid('select-label'));
  r.ed.selectLabelAt(pt(600, 600));
  expect(r.ed.selectedLabelIndex()).toBe(0);
  return { r, alpha, bravo };
}

describe('EditorStore labelCurve: control state', () => {
  it('starts at 0 and exposes setLabelCurve as a function', () => {
    const r = rig();
    expect(r.cur.labelCurve()).toBe(0);
    expect(typeof r.cur.setLabelCurve).toBe('function');
  });

  it('commits whole degrees clamped into -180..180', () => {
    const r = rig();
    const cases: Array<[unknown, number]> = [
      ['45', 45],
      [-45.6, -46],
      [12.4, 12],
      [500, 180],
      [-999, -180],
    ];
    for (const [input, expected] of cases) {
      r.cur.setLabelCurve(input);
      expect(r.cur.labelCurve(), String(input)).toBe(expected);
    }
    r.cur.setLabelCurve(-0.4);
    expect(Object.is(r.cur.labelCurve(), 0)).toBe(true);
  });

  it('changes nothing for unusable input: no value, no history step, no labelsChanged', () => {
    const r = rig();
    r.cur.setLabelCurve(30);
    const before = r.emitted();
    for (const input of ['', '  ', 'abc', null, undefined, NaN, Infinity, {}, true]) {
      r.cur.setLabelCurve(input);
      expect(r.cur.labelCurve(), String(input)).toBe(30);
    }
    expect(r.store.canUndo()).toBe(false);
    expect(r.emitted()).toBe(before);
  });

  it('changes nothing for unusable input with a label selected', () => {
    const { r, alpha } = selected(60);
    const before = r.emitted();
    for (const input of ['', 'abc', null, undefined, NaN, {}, false]) {
      r.cur.setLabelCurve(input);
    }
    expect(labelCurve(labelAt(r))).toBe(60);
    expect(labelAt(r)).toEqual(alpha);
    expect(r.store.canUndo()).toBe(false);
    expect(r.emitted()).toBe(before);
    expect(r.cur.labelCurve()).toBe(60);
  });
});

describe('EditorStore setLabelCurve without a selected label', () => {
  it('sets only the next-label default and leaves the project, history and streams alone', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600));
    const before = r.emitted();
    r.cur.setLabelCurve(75);
    expect(r.cur.labelCurve()).toBe(75);
    expect(labelAt(r)).toEqual(lab('Alpha', 600, 600));
    expect(keysOf(labelAt(r))).toEqual(BASE_KEYS);
    expect(r.store.canUndo()).toBe(false);
    expect(r.emitted()).toBe(before);
  });

  it('does not edit a label when Select label is active but nothing is selected', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(100, 100));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    r.cur.setLabelCurve(75);
    expect(r.cur.labelCurve()).toBe(75);
    expect(keysOf(labelAt(r))).toEqual(BASE_KEYS);
    expect(r.store.canUndo()).toBe(false);
  });

  it('places the next label with the control curve, as an extra key', () => {
    const r = rig();
    r.store.selectTool(tid('add-label'));
    r.cur.setLabelCurve(75);
    r.ed.placeLabel(pt(600, 600));
    expect(r.store.project.labels.length).toBe(1);
    expect(labelCurve(labelAt(r))).toBe(75);
    expect(keysOf(labelAt(r))).toEqual([...BASE_KEYS, 'curve']);
  });

  it('places a negative rounded curve as it was normalised', () => {
    const r = rig();
    r.store.selectTool(tid('add-label'));
    r.cur.setLabelCurve(-45.6);
    r.ed.placeLabel(pt(600, 600));
    expect(labelCurve(labelAt(r))).toBe(-46);
  });

  it('places a straight label without a curve key when the control is back at 0', () => {
    const r = rig();
    r.store.selectTool(tid('add-label'));
    r.cur.setLabelCurve(45);
    r.cur.setLabelCurve(0);
    r.ed.placeLabel(pt(600, 600));
    expect(keysOf(labelAt(r))).toEqual(BASE_KEYS);
  });

  it('keeps the curve through undo and redo of the placing step', () => {
    const r = rig();
    r.store.selectTool(tid('add-label'));
    r.cur.setLabelCurve(120);
    r.ed.placeLabel(pt(600, 600));
    r.store.undo();
    expect(r.store.project.labels.length).toBe(0);
    r.store.redo();
    expect(labelCurve(labelAt(r))).toBe(120);
    expect(keysOf(labelAt(r))).toEqual([...BASE_KEYS, 'curve']);
  });
});

describe('EditorStore setLabelCurve with a selected label', () => {
  it('edits the selected label as one undo step and emits labelsChanged once', () => {
    const { r, alpha } = selected();
    const before = r.emitted();
    r.cur.setLabelCurve(90);
    expect(labelCurve(labelAt(r))).toBe(90);
    expect(keysOf(labelAt(r))).toEqual([...BASE_KEYS, 'curve']);
    expect(r.cur.labelCurve()).toBe(90);
    expect(r.emitted()).toBe(before + 1);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(keysOf(labelAt(r))).toEqual(BASE_KEYS);
    expect(labelAt(r)).toEqual(alpha);
    expect(r.store.canUndo()).toBe(false);
    r.store.redo();
    expect(labelCurve(labelAt(r))).toBe(90);
  });

  it('undoes a curve change of an already curved label back to the previous curve', () => {
    const { r } = selected(60);
    r.cur.setLabelCurve(-30);
    expect(labelCurve(labelAt(r))).toBe(-30);
    r.store.undo();
    expect(labelCurve(labelAt(r))).toBe(60);
    r.store.redo();
    expect(labelCurve(labelAt(r))).toBe(-30);
  });

  it('removes the curve key when the curve is set to 0, as one undo step', () => {
    const { r } = selected(90);
    r.cur.setLabelCurve(0);
    expect(keysOf(labelAt(r))).toEqual(BASE_KEYS);
    expect(r.cur.labelCurve()).toBe(0);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(labelCurve(labelAt(r))).toBe(90);
    expect(keysOf(labelAt(r))).toEqual([...BASE_KEYS, 'curve']);
    expect(r.store.canUndo()).toBe(false);
  });

  it('adds no step for the value the label already has', () => {
    const { r } = selected(90);
    const before = r.emitted();
    r.cur.setLabelCurve(90);
    r.cur.setLabelCurve('90');
    r.cur.setLabelCurve(90.4);
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(false);
    expect(r.emitted()).toBe(before);
    expect(labelCurve(labelAt(r))).toBe(90);
  });

  it('adds no step for 0 on a straight label and keeps it without a curve key', () => {
    const { r } = selected();
    const before = r.emitted();
    r.cur.setLabelCurve(0);
    r.cur.setLabelCurve(-0.4);
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(false);
    expect(r.emitted()).toBe(before);
    expect(keysOf(labelAt(r))).toEqual(BASE_KEYS);
  });

  it('changes only the curve of the selected label', () => {
    const { r, alpha, bravo } = selected();
    r.cur.setLabelCurve(45);
    expect(without(labelAt(r))).toEqual(without(alpha));
    expect(labelAt(r, 1)).toEqual(bravo);
    expect(keysOf(labelAt(r, 1))).toEqual(BASE_KEYS);
  });

  it('goes on editing the same label after a curve change', () => {
    const { r } = selected();
    r.cur.setLabelCurve(45);
    r.ed.setLabelSize(48);
    expect(labelAt(r).size).toBe(48);
    expect(labelCurve(labelAt(r))).toBe(45);
    r.store.undo();
    expect(labelAt(r).size).toBe(32);
    expect(labelCurve(labelAt(r))).toBe(45);
  });
});

describe('EditorStore selecting a label loads its curve', () => {
  it('loads the curve of a curved label without a history step or a project change', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, 90));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.cur.labelCurve()).toBe(90);
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(false);
    expect(labelAt(r)).toEqual(lab('Alpha', 600, 600, 90));
  });

  it('loads a fractional curve rounded and an out-of-range one clamped, leaving the label as stored', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, 12.6), lab('Bravo', 1400, 600, 500));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.cur.labelCurve()).toBe(13);
    r.ed.endLabelDrag();
    r.ed.selectLabelAt(pt(1400, 600));
    expect(r.cur.labelCurve()).toBe(180);
    r.ed.endLabelDrag();
    expect((labelAt(r, 0) as unknown as { curve: number }).curve).toBe(12.6);
    expect(r.store.canUndo()).toBe(false);
  });

  it('loads 0 for a straight label even when the control held another value', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600));
    r.cur.setLabelCurve(45);
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.cur.labelCurve()).toBe(0);
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(false);
  });

  it('keeps loading the other label controls', () => {
    const r = rig();
    seed(r, { ...lab('Alpha', 600, 600, 90), size: 48, bold: true });
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.ed.labelText()).toBe('Alpha');
    expect(r.ed.labelSize()).toBe(48);
    expect(r.ed.labelBold()).toBe(true);
    r.ed.endLabelDrag();
  });
});

describe('EditorStore labelCurve across New and Open', () => {
  it('keeps the control value through newProject and drops the selection', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, 70));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.endLabelDrag();
    expect(r.ed.selectedLabelIndex()).toBe(0);
    expect(r.cur.labelCurve()).toBe(70);
    r.store.newProject();
    expect(r.cur.labelCurve()).toBe(70);
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.store.project.labels.length).toBe(0);
  });

  it('keeps a default set with no selection through newProject', () => {
    const r = rig();
    r.cur.setLabelCurve(45);
    r.store.newProject();
    expect(r.cur.labelCurve()).toBe(45);
  });

  it('keeps the control value through loadProject and drops the selection', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, -70));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.endLabelDrag();
    expect(r.ed.selectedLabelIndex()).toBe(0);
    const project = createMapProject({ width: 64, height: 48 });
    project.labels.push(lab('Opened', 10, 10, 20));
    r.store.loadProject(project);
    expect(r.cur.labelCurve()).toBe(-70);
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(labelCurve(r.store.project.labels[0])).toBe(20);
  });
});

describe('EditorStore keeps the curve of a curved label through every history step', () => {
  it('restores a deleted curved label with its curve on undo', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, -90));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.endLabelDrag();
    expect(r.ed.deleteSelectedLabel()).toBe(true);
    expect(r.store.project.labels.length).toBe(0);
    r.store.undo();
    expect(labelCurve(labelAt(r))).toBe(-90);
    expect(keysOf(labelAt(r))).toEqual([...BASE_KEYS, 'curve']);
    r.store.redo();
    expect(r.store.project.labels.length).toBe(0);
  });

  it('keeps the curve when a curved label is moved, undone and redone', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, 90));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(640, 630));
    r.ed.endLabelDrag();
    expect(labelAt(r).x).toBe(640);
    expect(labelAt(r).y).toBe(630);
    expect(labelCurve(labelAt(r))).toBe(90);
    r.store.undo();
    expect(labelAt(r).x).toBe(600);
    expect(labelCurve(labelAt(r))).toBe(90);
    r.store.redo();
    expect(labelAt(r).x).toBe(640);
    expect(labelCurve(labelAt(r))).toBe(90);
  });
});

describe('EditorStore label tools follow the curved text', () => {
  const W = labelBounds(lab('Northmere', 0, 0)).width;
  const H = 32 * 1.2;
  const RADIUS = W / Math.PI;

  it('selects a half-circle label at the end of its arc and not at the corner of its straight box', () => {
    const r = rig();
    seed(r, lab('Northmere', 600, 600, 180));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600 + W / 2 - 1, 600 - H / 2 + 1));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    r.ed.selectLabelAt(pt(600 + RADIUS, 600 + RADIUS));
    expect(r.ed.selectedLabelIndex()).toBe(0);
    r.ed.endLabelDrag();
  });

  it('selects a negative half-circle label at the end of its arc, which lies above the anchor', () => {
    const r = rig();
    seed(r, lab('Northmere', 600, 600, -180));
    r.store.selectTool(tid('select-label'));
    r.ed.selectLabelAt(pt(600 - RADIUS, 600 - RADIUS));
    expect(r.ed.selectedLabelIndex()).toBe(0);
    r.ed.endLabelDrag();
  });

  it('erases a curved label by its arc and ignores the corner of its straight box', () => {
    const r = rig();
    seed(r, lab('Northmere', 600, 600, 180));
    r.store.selectTool(tid('erase-label'));
    r.ed.eraseLabelAt(pt(600 + W / 2 - 1, 600 - H / 2 + 1));
    expect(r.store.project.labels.length).toBe(1);
    r.ed.eraseLabelAt(pt(600 + RADIUS, 600 + RADIUS));
    expect(r.store.project.labels.length).toBe(0);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(labelCurve(labelAt(r))).toBe(180);
  });
});
