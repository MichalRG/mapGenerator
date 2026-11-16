import type { Point } from '../map/coordinates';
import { MAX_LABELS, type PlacedLabel } from '../map/labels';
import { createMapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import { EditorStore, type LabelEditing, type PathEditing } from './editor-store';
import type { ToolId } from './tools';

/**
 * S4b2a: placing, selecting, dragging, erasing and deleting labels, and how tool changes, undo, redo,
 * New and Open treat label state. New tool ids and store members are reached through casts, so the only
 * new compile-time imports are `LabelEditing` (and the existing PathEditing).
 *
 * State is read through signals, project.labels, canUndo and canRedo. undo, redo, selectTool and
 * endLabelDrag are only called while a drag is open in the tests whose subject is exactly that ending
 * behaviour (selectTool and undo/redo lifecycle tests).
 *
 * Geometry used below (view scale 1, tolerance 4 map units): a 32 px serif label 'Alpha' has a box
 * of 88 x 38.4 centred on its anchor, so presses at the anchor always hit.
 */
const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });
/** A deliberately wrong argument, for the ignored-press tests. */
const bad = (v: unknown): Point => v as Point;

interface Rig {
  store: EditorStore;
  ed: LabelEditing;
  labels: number;
  symbols: number;
  paths: number;
  regions: number;
}

/** A fresh store whose four change streams are counted. */
function rig(): Rig {
  const store = new EditorStore();
  const r: Rig = { store, ed: store as unknown as LabelEditing, labels: 0, symbols: 0, paths: 0, regions: 0 };
  r.ed.labelsChanged.subscribe(() => r.labels++);
  (store as unknown as PathEditing).pathsChanged.subscribe(() => r.paths++);
  store.symbolsChanged.subscribe(() => r.symbols++);
  store.regionChanged.subscribe(() => r.regions++);
  return r;
}

function use(r: Rig, id: string): void {
  r.store.selectTool(tid(id));
}

function lab(text: string, x: number, y: number, extra: Partial<PlacedLabel> = {}): PlacedLabel {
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
    ...extra,
  };
}

/** A style that differs from every default. */
const STYLED: Partial<PlacedLabel> = {
  size: 48,
  font: 'sans',
  bold: true,
  italic: true,
  color: 'red',
  halo: false,
  letterSpacing: 5,
};

/** Seeds labels straight into the project (no history). */
function seed(r: Rig, ...labels: PlacedLabel[]): void {
  r.store.project.labels.push(...labels.map((l) => ({ ...l })));
}

function listed(r: Rig): PlacedLabel[] {
  return r.store.project.labels.map((l) => ({ ...l }));
}

/** Fills the project with MAX_LABELS labels, with no history. */
function fill(r: Rig): void {
  for (let i = 0; i < MAX_LABELS; i++) r.store.project.labels.push(lab('Fill', 1000, 1000));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const A = lab('Alpha', 600, 600);
const B = lab('Bravo', 1200, 600);

describe('EditorStore label operations: contract', () => {
  it('exposes the six label operations as functions', () => {
    const ed = new EditorStore() as unknown as Record<string, unknown>;
    for (const name of [
      'placeLabel',
      'selectLabelAt',
      'dragLabel',
      'endLabelDrag',
      'eraseLabelAt',
      'deleteSelectedLabel',
    ]) {
      expect(typeof ed[name], name).toBe('function');
    }
  });
});

describe('EditorStore placeLabel', () => {
  it('appends one label centred at the press with the current text and style', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 700));
    expect(listed(r)).toEqual([
      {
        text: 'New label',
        x: 500,
        y: 700,
        size: 32,
        font: 'serif',
        bold: false,
        italic: false,
        color: 'ink',
        halo: true,
        letterSpacing: 0,
      },
    ]);
  });

  it('records one undo step and leaves redo empty', () => {
    const r = rig();
    use(r, 'add-label');
    expect(r.store.canUndo()).toBe(false);
    r.ed.placeLabel(pt(500, 700));
    expect(r.store.canUndo()).toBe(true);
    expect(r.store.canRedo()).toBe(false);
  });

  it('emits labelsChanged exactly once and no other stream', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 700));
    expect({ labels: r.labels, symbols: r.symbols, paths: r.paths, regions: r.regions }).toEqual({
      labels: 1,
      symbols: 0,
      paths: 0,
      regions: 0,
    });
  });

  it('does not select the new label and leaves the message empty', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 700));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.ed.labelMessage()).toBe('');
  });

  it('places at the top-left and bottom-right corners of the map, which are inside it', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(0, 0));
    r.ed.placeLabel(pt(r.store.project.width, r.store.project.height));
    expect(listed(r).map((l) => [l.x, l.y])).toEqual([
      [0, 0],
      [r.store.project.width, r.store.project.height],
    ]);
  });

  it('appends in order, so the newest label has the highest index', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(200, 200));
    r.ed.placeLabel(pt(900, 900));
    expect(listed(r).map((l) => l.x)).toEqual([200, 900]);
    expect(r.store.project.labels[0]).not.toBe(r.store.project.labels[1]);
  });

  it('undo removes a placed label and redo restores an equal one, one emission each', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 700));
    const placed = listed(r);
    expect(r.labels).toBe(1);
    r.store.undo();
    expect(r.store.project.labels).toEqual([]);
    expect(r.store.canRedo()).toBe(true);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(2);
    r.store.redo();
    expect(listed(r)).toEqual(placed);
    expect(r.store.canUndo()).toBe(true);
    expect(r.labels).toBe(3);
  });

  it('undo removes only the label that was placed last', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(200, 200));
    r.ed.placeLabel(pt(900, 900));
    r.store.undo();
    expect(listed(r).map((l) => l.x)).toEqual([200]);
  });
});

describe('EditorStore placeLabel ignored presses', () => {
  function expectUntouched(r: Rig): void {
    expect(r.store.project.labels).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
    expect(r.ed.labelMessage()).toBe('');
  }

  it('ignores a press while the default Land tool is active', () => {
    const r = rig();
    r.ed.placeLabel(pt(500, 500));
    expectUntouched(r);
  });

  it('ignores a press under Select label and Erase label', () => {
    const r = rig();
    use(r, 'select-label');
    r.ed.placeLabel(pt(500, 500));
    use(r, 'erase-label');
    r.ed.placeLabel(pt(500, 500));
    expectUntouched(r);
  });

  it('ignores a null or undefined point', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(bad(null));
    r.ed.placeLabel(bad(undefined));
    expectUntouched(r);
  });

  it('ignores a point with a NaN coordinate', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(Number.NaN, 500));
    expectUntouched(r);
  });

  it('ignores a point with an infinite coordinate', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, Number.POSITIVE_INFINITY));
    expectUntouched(r);
  });

  it('ignores a press left of the map instead of clamping it', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(-1, 500));
    expectUntouched(r);
  });

  it('ignores a press above the map instead of clamping it', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, -1));
    expectUntouched(r);
  });

  it('ignores a press right of the map instead of clamping it', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(r.store.project.width + 1, 500));
    expectUntouched(r);
  });

  it('ignores a press below the map instead of clamping it', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, r.store.project.height + 1));
    expectUntouched(r);
  });
});

describe('EditorStore placeLabel limit', () => {
  const LIMIT_MESSAGE = 'Label not placed: the map already has 2000 labels.';

  it('refuses a label at the limit and says why', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.store.project.labels.length).toBe(MAX_LABELS);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
    expect(r.ed.labelMessage()).toBe(LIMIT_MESSAGE);
  });

  it('clears the limit message by a later successful placement', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).toBe(LIMIT_MESSAGE);
    r.store.project.labels.pop();
    r.ed.placeLabel(pt(500, 500));
    expect(r.store.project.labels.length).toBe(MAX_LABELS);
    expect(r.ed.labelMessage()).toBe('');
    expect(r.store.canUndo()).toBe(true);
    expect(r.labels).toBe(1);
  });

  it('keeps an existing message when a later press is ignored', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    r.ed.placeLabel(pt(-5, 500));
    r.ed.placeLabel(bad(null));
    r.ed.placeLabel(pt(Number.NaN, 5));
    expect(r.ed.labelMessage()).toBe(LIMIT_MESSAGE);
  });
});

describe('EditorStore selectLabelAt', () => {
  it('selects the label under the press and loads its text and style into the controls', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.ed.selectedLabelIndex()).toBe(0);
    expect(r.ed.labelText()).toBe('Hill Fort');
    expect(r.ed.labelSize()).toBe(48);
    expect(r.ed.labelFont()).toBe('sans');
    expect(r.ed.labelBold()).toBe(true);
    expect(r.ed.labelItalic()).toBe(true);
    expect(r.ed.labelColor()).toBe('red');
    expect(r.ed.labelHalo()).toBe(false);
    expect(r.ed.labelLetterSpacing()).toBe(5);
  });

  it('selects the topmost of two overlapping labels', () => {
    const r = rig();
    seed(r, lab('Alpha', 800, 800), lab('Bravo', 800, 800));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(800, 800));
    expect(r.ed.selectedLabelIndex()).toBe(1);
    expect(r.ed.labelText()).toBe('Bravo');
  });

  it('selects the lower label where only it is hit', () => {
    const r = rig();
    seed(r, lab('Wide label here', 800, 800), lab('Hi', 800, 800));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(860, 800));
    expect(r.ed.selectedLabelIndex()).toBe(0);
  });

  it('pushes no history entry', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(false);
    expect(listed(r)).toEqual([A]);
  });

  it('emits labelsChanged once when the selection changes and not when the same label is pressed again', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.labels).toBe(1);
    r.ed.selectLabelAt(pt(605, 598));
    expect(r.labels).toBe(1);
    expect(r.ed.selectedLabelIndex()).toBe(0);
  });

  it('emits labelsChanged when the press moves the selection to another label', () => {
    const r = rig();
    seed(r, A, B);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.selectLabelAt(pt(1200, 600));
    expect(r.ed.selectedLabelIndex()).toBe(1);
    expect(r.labels).toBe(2);
  });

  it('hits a label 3 map units outside its box at view scale 1', () => {
    const r = rig();
    seed(r, lab('Alpha', 400, 400));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(447, 400));
    expect(r.ed.selectedLabelIndex()).toBe(0);
  });

  it('misses the same press when the view is zoomed to 200 percent', () => {
    const r = rig();
    seed(r, lab('Alpha', 400, 400));
    use(r, 'select-label');
    r.store.zoomAt(pt(0, 0), 2);
    r.ed.selectLabelAt(pt(447, 400));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
  });

  it('hits a label 1.5 map units outside its box at 200 percent', () => {
    const r = rig();
    seed(r, lab('Alpha', 400, 400));
    use(r, 'select-label');
    r.store.zoomAt(pt(0, 0), 2);
    r.ed.selectLabelAt(pt(445.5, 400));
    expect(r.ed.selectedLabelIndex()).toBe(0);
  });

  it('ignores a press under any other tool', () => {
    for (const id of ['land', 'add-label', 'erase-label', 'select-symbol']) {
      const r = rig();
      seed(r, A);
      use(r, id);
      r.ed.selectLabelAt(pt(600, 600));
      expect(r.ed.selectedLabelIndex(), id).toBe(-1);
      expect(r.labels, id).toBe(0);
    }
  });

  it('ignores a press with a non-finite point and keeps the selection', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    r.ed.selectLabelAt(pt(Number.NaN, 600));
    r.ed.selectLabelAt(pt(600, Number.POSITIVE_INFINITY));
    expect(r.ed.selectedLabelIndex()).toBe(0);
    expect(r.labels).toBe(emitted);
  });

  it('clears the selection when the press hits no label and emits once', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.selectLabelAt(pt(1800, 1800));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(2);
  });

  it('does not emit for a miss when nothing was selected', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(1800, 1800));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(0);
  });

  it('selects nothing on a map without labels', () => {
    const r = rig();
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(0);
    expect(r.store.canUndo()).toBe(false);
  });

  it('keeps the last selected label style in the controls after a miss', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.selectLabelAt(pt(1800, 1800));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.ed.labelText()).toBe('Hill Fort');
    expect(r.ed.labelSize()).toBe(48);
    expect(r.ed.labelFont()).toBe('sans');
    expect(r.ed.labelBold()).toBe(true);
    expect(r.ed.labelItalic()).toBe(true);
    expect(r.ed.labelColor()).toBe('red');
    expect(r.ed.labelHalo()).toBe(false);
    expect(r.ed.labelLetterSpacing()).toBe(5);
  });
});

describe('EditorStore dragLabel', () => {
  it('moves the label by the pointer delta from the press and leaves its other fields alone', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(610, 605));
    r.ed.dragLabel(pt(660, 645));
    expect(listed(r)).toEqual([lab('Alpha', 650, 640, STYLED)]);
  });

  it('measures every drag step from the press point, not from the previous step', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(700, 700));
    r.ed.dragLabel(pt(650, 640));
    expect(listed(r)).toEqual([lab('Alpha', 650, 640)]);
  });

  it('emits labelsChanged once per drag call', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    r.ed.dragLabel(pt(620, 620));
    expect(r.labels).toBe(emitted + 1);
    r.ed.dragLabel(pt(640, 640));
    expect(r.labels).toBe(emitted + 2);
  });

  it('moves only the selected label', () => {
    const r = rig();
    seed(r, A, B);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(1200, 600));
    r.ed.dragLabel(pt(1300, 700));
    expect(listed(r)).toEqual([A, lab('Bravo', 1300, 700)]);
  });

  it('clamps the dragged label into the map', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(-500, -500));
    expect([r.store.project.labels[0].x, r.store.project.labels[0].y]).toEqual([0, 0]);
    r.ed.dragLabel(pt(5000, 5000));
    expect([r.store.project.labels[0].x, r.store.project.labels[0].y]).toEqual([
      r.store.project.width,
      r.store.project.height,
    ]);
  });

  it('does nothing when dragLabel is called without an open drag', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.dragLabel(pt(700, 700));
    expect(listed(r)).toEqual([A]);
    expect(r.labels).toBe(0);
  });

  it('does nothing after a press that missed every label', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(1800, 1800));
    r.ed.dragLabel(pt(700, 700));
    expect(listed(r)).toEqual([A]);
    expect(r.labels).toBe(0);
  });

  it('ignores a non-finite drag point', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    r.ed.dragLabel(pt(Number.NaN, 700));
    r.ed.dragLabel(pt(700, Number.POSITIVE_INFINITY));
    r.ed.dragLabel(bad(null));
    expect(listed(r)).toEqual([A]);
    expect(r.labels).toBe(emitted);
  });

  it('does nothing after the drag was ended', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(650, 650));
    r.ed.endLabelDrag();
    const emitted = r.labels;
    r.ed.dragLabel(pt(900, 900));
    expect(listed(r)).toEqual([lab('Alpha', 650, 650)]);
    expect(r.labels).toBe(emitted);
  });
});

describe('EditorStore endLabelDrag', () => {
  it('commits a drag with several moves as one undo step', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(650, 650));
    r.ed.dragLabel(pt(700, 700));
    r.ed.dragLabel(pt(680, 690));
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(true);
    expect(listed(r)).toEqual([lab('Alpha', 680, 690)]);
    r.store.undo();
    expect(listed(r)).toEqual([A]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(true);
    r.store.redo();
    expect(listed(r)).toEqual([lab('Alpha', 680, 690)]);
    expect(r.store.canRedo()).toBe(false);
  });

  it('pushes no step for a drag that never moved the label', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(false);
  });

  it('pushes no step for a drag that returned to the press position', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(700, 700));
    r.ed.dragLabel(pt(600, 600));
    r.ed.endLabelDrag();
    expect(listed(r)).toEqual([A]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('does nothing when endLabelDrag is called without an open drag', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.endLabelDrag();
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
  });

  it('pushes the step once when called twice', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(650, 650));
    r.ed.endLabelDrag();
    r.ed.endLabelDrag();
    r.store.undo();
    expect(listed(r)).toEqual([A]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('is ended by the next Select label press, as its own undo step', () => {
    const r = rig();
    seed(r, A, B);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(700, 700));
    r.ed.selectLabelAt(pt(1200, 600));
    expect(r.store.canUndo()).toBe(true);
    expect(r.ed.selectedLabelIndex()).toBe(1);
    expect(listed(r)).toEqual([lab('Alpha', 700, 700), B]);
  });
});

describe('EditorStore eraseLabelAt', () => {
  it('removes the topmost label under the press as one undo step and emits once', () => {
    const r = rig();
    seed(r, lab('Alpha', 800, 800), lab('Bravo', 800, 800));
    use(r, 'erase-label');
    r.ed.eraseLabelAt(pt(800, 800));
    expect(listed(r)).toEqual([lab('Alpha', 800, 800)]);
    expect(r.store.canUndo()).toBe(true);
    expect(r.labels).toBe(1);
  });

  it('undo re-inserts an equal label at the same index and redo removes it again', () => {
    const r = rig();
    const first = lab('Alpha', 400, 400);
    const middle = lab('Bravo', 900, 400, STYLED);
    const last = lab('Charlie', 1400, 400);
    seed(r, first, middle, last);
    use(r, 'erase-label');
    r.ed.eraseLabelAt(pt(900, 400));
    expect(listed(r)).toEqual([first, last]);
    r.store.undo();
    expect(listed(r)).toEqual([first, middle, last]);
    expect(r.store.canUndo()).toBe(false);
    r.store.redo();
    expect(listed(r)).toEqual([first, last]);
  });

  it('changes nothing for a press that hits no label', () => {
    const r = rig();
    seed(r, A);
    use(r, 'erase-label');
    r.ed.eraseLabelAt(pt(1800, 1800));
    expect(listed(r)).toEqual([A]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
  });

  it('changes nothing for a non-finite press', () => {
    const r = rig();
    seed(r, A);
    use(r, 'erase-label');
    r.ed.eraseLabelAt(pt(Number.NaN, 600));
    r.ed.eraseLabelAt(pt(600, Number.NEGATIVE_INFINITY));
    expect(listed(r)).toEqual([A]);
    expect(r.labels).toBe(0);
  });

  it('changes nothing under another tool', () => {
    for (const id of ['land', 'add-label', 'select-label', 'erase-symbol']) {
      const r = rig();
      seed(r, A);
      use(r, id);
      r.ed.eraseLabelAt(pt(600, 600));
      expect(listed(r), id).toEqual([A]);
      expect(r.store.canUndo(), id).toBe(false);
    }
  });

  it('uses the view scale for the hit tolerance', () => {
    const r = rig();
    seed(r, lab('Alpha', 400, 400));
    use(r, 'erase-label');
    r.store.zoomAt(pt(0, 0), 2);
    r.ed.eraseLabelAt(pt(447, 400));
    expect(r.store.project.labels.length).toBe(1);
    r.ed.eraseLabelAt(pt(445.5, 400));
    expect(r.store.project.labels.length).toBe(0);
  });

  it('does not select anything', () => {
    const r = rig();
    seed(r, A);
    use(r, 'erase-label');
    r.ed.eraseLabelAt(pt(600, 600));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
  });
});

describe('EditorStore deleteSelectedLabel', () => {
  it('removes the selected label as one undo step, clears the selection and returns true', () => {
    const r = rig();
    seed(r, A, B);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    expect(r.ed.deleteSelectedLabel()).toBe(true);
    expect(listed(r)).toEqual([B]);
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBeGreaterThan(emitted);
    expect(r.store.canUndo()).toBe(true);
  });

  it('undo re-inserts the deleted label at its index', () => {
    const r = rig();
    seed(r, A, B);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.ed.deleteSelectedLabel()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([A, B]);
    expect(r.store.canUndo()).toBe(false);
    r.store.redo();
    expect(listed(r)).toEqual([B]);
  });

  it('commits an open drag as its own undo step before deleting', () => {
    const r = rig();
    seed(r, A, B);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(700, 700));
    expect(r.ed.deleteSelectedLabel()).toBe(true);
    expect(listed(r)).toEqual([B]);
    r.store.undo();
    expect(listed(r)).toEqual([lab('Alpha', 700, 700), B]);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([A, B]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('returns false and changes nothing when no label is selected', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    expect(r.ed.deleteSelectedLabel()).toBe(false);
    expect(listed(r)).toEqual([A]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
  });

  it('returns false after an empty press deselected the label', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.selectLabelAt(pt(1800, 1800));
    expect(r.ed.deleteSelectedLabel()).toBe(false);
    expect(listed(r)).toEqual([A]);
  });

  it('returns false and changes nothing under another tool', () => {
    for (const id of ['land', 'add-label', 'erase-label']) {
      const r = rig();
      seed(r, A);
      use(r, id);
      expect(r.ed.deleteSelectedLabel(), id).toBe(false);
      expect(listed(r), id).toEqual([A]);
      expect(r.store.canUndo(), id).toBe(false);
    }
  });
});

describe('EditorStore label defaults follow the last selection', () => {
  it('places a new label with the text and style of the last selected label', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.selectLabelAt(pt(1800, 1800));
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    use(r, 'add-label');
    r.ed.placeLabel(pt(1000, 1000));
    expect(listed(r)[1]).toEqual(lab('Hill Fort', 1000, 1000, STYLED));
  });
});

describe('EditorStore selectTool and labels', () => {
  it('ends a moved label drag as one undo step when the tool changes', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(700, 700));
    use(r, 'add-label');
    expect(listed(r)).toEqual([lab('Alpha', 700, 700)]);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([A]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('pushes no step when the tool changes after an unmoved drag', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    use(r, 'erase-label');
    expect(r.store.canUndo()).toBe(false);
  });

  it('clears the label message when the tool changes to another tool', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).not.toBe('');
    use(r, 'land');
    expect(r.ed.labelMessage()).toBe('');
  });

  it('clears the label message when the same tool is selected again', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).not.toBe('');
    use(r, 'add-label');
    expect(r.ed.labelMessage()).toBe('');
  });

  it('clears the selection and emits once when another tool is selected', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    use(r, 'erase-label');
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(emitted + 1);
  });

  it('keeps the selection and emits nothing when Select label is selected again', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    use(r, 'select-label');
    expect(r.ed.selectedLabelIndex()).toBe(0);
    expect(r.labels).toBe(emitted);
  });

  it('emits no labelsChanged for tool changes while no label is selected', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    use(r, 'add-label');
    use(r, 'erase-label');
    use(r, 'land');
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(0);
  });

  it('leaves the label control signals unchanged', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    use(r, 'add-label');
    expect(r.ed.labelText()).toBe('Hill Fort');
    expect(r.ed.labelSize()).toBe(48);
    expect(r.ed.labelFont()).toBe('sans');
    expect(r.ed.labelBold()).toBe(true);
    expect(r.ed.labelItalic()).toBe(true);
    expect(r.ed.labelColor()).toBe('red');
    expect(r.ed.labelHalo()).toBe(false);
    expect(r.ed.labelLetterSpacing()).toBe(5);
  });

  it('ignores an unknown tool id, including the message and the selection', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    use(r, 'no-such-tool');
    use(r, 'toString');
    use(r, '__proto__');
    expect(r.store.activeToolId() as string).toBe('select-label');
    expect(r.ed.selectedLabelIndex()).toBe(0);
    expect(r.labels).toBe(emitted);
  });

  it('keeps the unknown-id message untouched', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    const message = r.ed.labelMessage();
    expect(message).not.toBe('');
    use(r, 'no-such-tool');
    expect(r.ed.labelMessage()).toBe(message);
  });

  it('ends a symbol drag when switching to a label tool, as one undo step', () => {
    const r = rig();
    r.store.project.symbols.push({ kind: 'tower', x: 500, y: 500, scale: 1 });
    use(r, 'select-symbol');
    r.store.selectSymbolAt(pt(500, 500));
    r.store.dragSymbol(pt(520, 520));
    use(r, 'add-label');
    expect(r.store.canUndo()).toBe(true);
    expect(r.store.project.symbols[0].x).toBe(520);
    expect(r.store.selectedSymbolIndex()).toBe(-1);
  });

  it('finishes a path draft when switching to a label tool', () => {
    const r = rig();
    const p = r.store as unknown as PathEditing;
    use(r, 'draw-path');
    p.addPathPoint(pt(100, 100));
    p.addPathPoint(pt(400, 100));
    use(r, 'add-label');
    expect(p.draftPath()).toBeNull();
    expect(r.store.project.paths.length).toBe(1);
    expect(r.store.canUndo()).toBe(true);
  });

  it('clears the path selection when switching to a label tool', () => {
    const r = rig();
    const p = r.store as unknown as PathEditing;
    const road: PlacedPath = { kind: 'road', width: 6, points: [pt(100, 100), pt(300, 100)] };
    r.store.project.paths.push(road);
    use(r, 'select-path');
    p.selectPathAt(pt(200, 100));
    expect(p.selectedPathIndex()).toBe(0);
    use(r, 'select-label');
    expect(p.selectedPathIndex()).toBe(-1);
  });
});

describe('EditorStore undo and redo with labels', () => {
  it('ends an open drag as one step, clears the selection and undoes to the press position', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(700, 700));
    r.store.undo();
    expect(listed(r)).toEqual([A]);
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.store.canRedo()).toBe(true);
    expect(r.store.canUndo()).toBe(false);
    r.store.redo();
    expect(listed(r)).toEqual([lab('Alpha', 700, 700)]);
    expect(r.store.canRedo()).toBe(false);
  });

  it('clears the selection on undo even when there is nothing to undo, emitting once for it', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    r.store.undo();
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(emitted + 1);
    expect(listed(r)).toEqual([A]);
  });

  it('clears the selection on redo even when there is nothing to redo, emitting once for it', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    const emitted = r.labels;
    r.store.redo();
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(emitted + 1);
  });

  it('emits for the selection change and for the history step when both happen', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(600, 600));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    expect(r.ed.selectedLabelIndex()).toBe(0);
    const emitted = r.labels;
    r.store.undo();
    expect(r.store.project.labels).toEqual([]);
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBeGreaterThanOrEqual(emitted + 2);
  });

  it('pushes no extra step for an unmoved drag when undo ends it', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(600, 600));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.store.undo();
    expect(r.store.project.labels).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(true);
  });

  it('keeps the control signals when undo clears the selection', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.store.undo();
    expect(r.ed.labelText()).toBe('Hill Fort');
    expect(r.ed.labelSize()).toBe(48);
  });
});

describe('EditorStore New and Open with labels', () => {
  it('drops an open drag and the selection silently on loadProject', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(650, 650));
    const loaded = createMapProject();
    loaded.labels.push(lab('Alpha', 600, 600));
    const emitted = r.labels;
    r.store.loadProject(loaded);
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(emitted);
    r.ed.dragLabel(pt(900, 900));
    r.ed.endLabelDrag();
    expect(loaded.labels).toEqual([lab('Alpha', 600, 600)]);
    expect(r.labels).toBe(emitted);
    expect(r.store.canUndo()).toBe(false);
  });

  it('drops an open drag and the selection silently on newProject', () => {
    const r = rig();
    seed(r, A);
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.ed.dragLabel(pt(650, 650));
    const emitted = r.labels;
    r.store.newProject();
    expect(r.ed.selectedLabelIndex()).toBe(-1);
    expect(r.labels).toBe(emitted);
    r.ed.dragLabel(pt(900, 900));
    r.ed.endLabelDrag();
    expect(r.store.project.labels).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('clears the label message silently on newProject', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).not.toBe('');
    const emitted = r.labels;
    r.store.newProject();
    expect(r.ed.labelMessage()).toBe('');
    expect(r.labels).toBe(emitted);
  });

  it('clears the label message silently on loadProject', () => {
    const r = rig();
    fill(r);
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).not.toBe('');
    const emitted = r.labels;
    r.store.loadProject(createMapProject());
    expect(r.ed.labelMessage()).toBe('');
    expect(r.labels).toBe(emitted);
  });

  it('starts an empty history so a label placed before New cannot be undone', () => {
    const r = rig();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.store.canUndo()).toBe(true);
    r.store.newProject();
    expect(r.store.canUndo()).toBe(false);
    expect(r.store.canRedo()).toBe(false);
  });

  it('keeps the label controls across New and Open', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, STYLED));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    r.store.newProject();
    expect(r.ed.labelText()).toBe('Hill Fort');
    expect(r.ed.labelSize()).toBe(48);
    expect(r.ed.labelFont()).toBe('sans');
    expect(r.ed.labelBold()).toBe(true);
    expect(r.ed.labelItalic()).toBe(true);
    expect(r.ed.labelColor()).toBe('red');
    expect(r.ed.labelHalo()).toBe(false);
    expect(r.ed.labelLetterSpacing()).toBe(5);
    r.store.loadProject(createMapProject());
    expect(r.ed.labelText()).toBe('Hill Fort');
    expect(r.ed.labelSize()).toBe(48);
  });
});

describe('EditorStore label operations stay on the labels stream', () => {
  it('never emits symbolsChanged, pathsChanged or regionChanged and never touches the rasters', () => {
    const r = rig();
    const terrain = r.store.project.terrain.slice();
    const biome = r.store.project.biome.slice();
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    r.ed.placeLabel(pt(1000, 1000));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(500, 500));
    r.ed.dragLabel(pt(520, 520));
    r.ed.endLabelDrag();
    expect(r.ed.deleteSelectedLabel()).toBe(true);
    use(r, 'erase-label');
    r.ed.eraseLabelAt(pt(1000, 1000));
    r.store.undo();
    r.store.undo();
    r.store.redo();
    expect(r.labels).toBeGreaterThan(0);
    expect(r.symbols).toBe(0);
    expect(r.paths).toBe(0);
    expect(r.regions).toBe(0);
    expect(r.store.project.symbols).toEqual([]);
    expect(r.store.project.paths).toEqual([]);
    expect(sameBytes(r.store.project.terrain, terrain)).toBe(true);
    expect(sameBytes(r.store.project.biome, biome)).toBe(true);
  });
});
