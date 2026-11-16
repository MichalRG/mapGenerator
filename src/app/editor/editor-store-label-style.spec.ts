import type { Point } from '../map/coordinates';
import { MAX_LABELS, normalizeLabelText, type PlacedLabel } from '../map/labels';
import { EditorStore, type LabelEditing, type PathEditing } from './editor-store';
import type { ToolId } from './tools';

/**
 * S4b2a: the label text and style setters. Members are reached through `store as unknown as LabelEditing`
 * and tool ids through a cast, so the only new compile-time import is `LabelEditing`.
 *
 * Owner Q1: with no label selected, committing an unusable text sets the new-label text to ''; with a
 * label selected, an unusable text is rejected and the control keeps the label's text.
 */
const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

interface Rig {
  store: EditorStore;
  ed: LabelEditing;
  labels: number;
  symbols: number;
  paths: number;
  regions: number;
}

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

function seed(r: Rig, ...labels: PlacedLabel[]): void {
  r.store.project.labels.push(...labels.map((l) => ({ ...l })));
}

function listed(r: Rig): PlacedLabel[] {
  return r.store.project.labels.map((l) => ({ ...l }));
}

/** Calls a setter with an arbitrary value, so tests can pass wrong types. */
type SetterName =
  | 'setLabelText'
  | 'setLabelSize'
  | 'setLabelFont'
  | 'setLabelBold'
  | 'setLabelItalic'
  | 'setLabelColor'
  | 'setLabelHalo'
  | 'setLabelLetterSpacing';
function call(r: Rig, name: SetterName, value: unknown): void {
  (r.ed as unknown as Record<SetterName, (v: unknown) => void>)[name](value);
}

/** A rig with Alpha at (600,600) and Bravo at (1200,600), Alpha selected under Select label. */
function selected(): { r: Rig; a: PlacedLabel; b: PlacedLabel } {
  const r = rig();
  const a = lab('Alpha', 600, 600);
  const b = lab('Bravo', 1200, 600);
  seed(r, a, b);
  use(r, 'select-label');
  r.ed.selectLabelAt(pt(600, 600));
  return { r, a, b };
}

/**
 * One accepted style change of the selected label: only that field changes, as one undo step with one
 * emission, and the control signal follows. `signal` names the LabelEditing signal that must equal the value.
 */
function expectStyleEdit(
  setter: SetterName,
  value: unknown,
  patch: Partial<PlacedLabel>,
  signal: keyof LabelEditing,
  expected: unknown,
): void {
  const { r, a, b } = selected();
  expect(r.ed.selectedLabelIndex()).toBe(0);
  const emitted = r.labels;
  call(r, setter, value);
  expect(listed(r)[0]).toEqual({ ...a, ...patch });
  expect(listed(r)[1]).toEqual(b);
  expect(r.store.canUndo()).toBe(true);
  expect(r.labels).toBe(emitted + 1);
  expect((r.ed[signal] as unknown as () => unknown)()).toEqual(expected);
  r.store.undo();
  expect(listed(r)).toEqual([a, b]);
  expect(r.store.canUndo()).toBe(false);
  r.store.redo();
  expect(listed(r)[0]).toEqual({ ...a, ...patch });
}

describe('EditorStore label setters: contract', () => {
  it('exposes the eight label setters as functions', () => {
    const ed = new EditorStore() as unknown as Record<string, unknown>;
    for (const name of [
      'setLabelText',
      'setLabelSize',
      'setLabelFont',
      'setLabelBold',
      'setLabelItalic',
      'setLabelColor',
      'setLabelHalo',
      'setLabelLetterSpacing',
    ]) {
      expect(typeof ed[name], name).toBe('function');
    }
  });
});

describe('EditorStore status text after the setters', () => {
  it('reads Add label with the new font label and size', () => {
    const r = rig();
    use(r, 'add-label');
    call(r, 'setLabelFont', 'sans');
    call(r, 'setLabelSize', 48);
    expect(r.store.statusText()).toBe('Add label: Sans-serif · Size 48');
  });

  it('uses the style loaded from the last selected label', () => {
    const r = rig();
    seed(r, lab('Hill Fort', 600, 600, { size: 64, font: 'sans' }));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(600, 600));
    use(r, 'add-label');
    expect(r.store.statusText()).toBe('Add label: Sans-serif · Size 64');
  });
});

describe('EditorStore unusable text and placeLabel', () => {
  const TEXT_MESSAGE = 'Label not placed: enter a label text first.';

  it('places nothing and says why when the text is blank', () => {
    const r = rig();
    call(r, 'setLabelText', '   ');
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.store.project.labels).toEqual([]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
    expect(r.ed.labelMessage()).toBe(TEXT_MESSAGE);
  });

  it('places nothing and says why when the text is empty', () => {
    const r = rig();
    call(r, 'setLabelText', '');
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.store.project.labels).toEqual([]);
    expect(r.ed.labelMessage()).toBe(TEXT_MESSAGE);
  });

  it('clears the text message by a later successful placement', () => {
    const r = rig();
    call(r, 'setLabelText', '');
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).toBe(TEXT_MESSAGE);
    call(r, 'setLabelText', 'Old Town');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).toBe('');
    expect(listed(r)).toEqual([lab('Old Town', 500, 500)]);
  });

  it('reports the text problem, not the limit, when both apply', () => {
    const r = rig();
    for (let i = 0; i < MAX_LABELS; i++) r.store.project.labels.push(lab('Fill', 1000, 1000));
    call(r, 'setLabelText', '');
    use(r, 'add-label');
    r.ed.placeLabel(pt(500, 500));
    expect(r.ed.labelMessage()).toBe(TEXT_MESSAGE);
  });

  it('does not report the text problem for a press outside the map', () => {
    const r = rig();
    call(r, 'setLabelText', '');
    use(r, 'add-label');
    r.ed.placeLabel(pt(-5, 500));
    expect(r.ed.labelMessage()).toBe('');
  });
});

describe('EditorStore setLabelText without a selection', () => {
  it('stores the normalized text', () => {
    const r = rig();
    call(r, 'setLabelText', '  Old Town  ');
    expect(r.ed.labelText()).toBe('Old Town');
  });

  it('follows the core normalization rule for control characters', () => {
    const r = rig();
    const expected = normalizeLabelText('\tA\nB');
    expect(expected).not.toBeNull();
    call(r, 'setLabelText', '\tA\nB');
    expect(r.ed.labelText()).toBe(expected);
  });

  it('cuts a text that is too long exactly as the core does', () => {
    const r = rig();
    const long = 'x'.repeat(150);
    call(r, 'setLabelText', long);
    expect(r.ed.labelText()).toBe(normalizeLabelText(long));
    expect(r.ed.labelText().length).toBe(100);
  });

  it('sets the text to an empty string for a blank text', () => {
    const r = rig();
    call(r, 'setLabelText', '   ');
    expect(r.ed.labelText()).toBe('');
  });

  it('sets the text to an empty string for an empty text', () => {
    const r = rig();
    call(r, 'setLabelText', '');
    expect(r.ed.labelText()).toBe('');
  });

  it('sets the text to an empty string for a text of only control characters', () => {
    const r = rig();
    call(r, 'setLabelText', '\n\t');
    expect(r.ed.labelText()).toBe('');
  });

  it('ignores text input that is not a string when no label is selected', () => {
    const r = rig();
    call(r, 'setLabelText', 'Keep me');
    call(r, 'setLabelText', 42);
    call(r, 'setLabelText', null);
    call(r, 'setLabelText', undefined);
    call(r, 'setLabelText', { text: 'x' });
    call(r, 'setLabelText', ['x']);
    expect(r.ed.labelText()).toBe('Keep me');
  });

  it('pushes no history entry and emits nothing', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600));
    use(r, 'add-label');
    call(r, 'setLabelText', 'Old Town');
    call(r, 'setLabelText', '   ');
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
    expect(listed(r)).toEqual([lab('Alpha', 600, 600)]);
  });
});

describe('EditorStore setLabelText with a selected label', () => {
  it('replaces the text of the selected label as one undo step', () => {
    const { r, a, b } = selected();
    const emitted = r.labels;
    call(r, 'setLabelText', '  Beta  ');
    expect(listed(r)).toEqual([{ ...a, text: 'Beta' }, b]);
    expect(r.ed.labelText()).toBe('Beta');
    expect(r.store.canUndo()).toBe(true);
    expect(r.labels).toBe(emitted + 1);
    r.store.undo();
    expect(listed(r)).toEqual([a, b]);
    expect(r.store.canUndo()).toBe(false);
    r.store.redo();
    expect(listed(r)).toEqual([{ ...a, text: 'Beta' }, b]);
  });

  it('pushes no entry and emits nothing for a text equal to the current one', () => {
    const { r, a, b } = selected();
    const emitted = r.labels;
    call(r, 'setLabelText', '  Alpha ');
    expect(listed(r)).toEqual([a, b]);
    expect(r.ed.labelText()).toBe('Alpha');
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(emitted);
  });

  it('rejects an unusable text and keeps the label text in the control', () => {
    const { r, a, b } = selected();
    const emitted = r.labels;
    call(r, 'setLabelText', '   ');
    call(r, 'setLabelText', '');
    expect(listed(r)).toEqual([a, b]);
    expect(r.ed.labelText()).toBe('Alpha');
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(emitted);
  });

  it('ignores text input that is not a string while a label is selected', () => {
    const { r, a, b } = selected();
    call(r, 'setLabelText', 42);
    call(r, 'setLabelText', null);
    expect(listed(r)).toEqual([a, b]);
    expect(r.ed.labelText()).toBe('Alpha');
    expect(r.store.canUndo()).toBe(false);
  });

  it('keeps the new text as the default for the next Add label', () => {
    const { r } = selected();
    call(r, 'setLabelText', 'Beta');
    r.ed.selectLabelAt(pt(1800, 1800));
    use(r, 'add-label');
    r.ed.placeLabel(pt(1000, 1000));
    expect(listed(r)[2]).toEqual(lab('Beta', 1000, 1000));
  });
});

describe('EditorStore setLabelSize and setLabelLetterSpacing', () => {
  it('raises a size below the minimum to 8', () => {
    const r = rig();
    call(r, 'setLabelSize', 7);
    expect(r.ed.labelSize()).toBe(8);
    call(r, 'setLabelSize', -5);
    expect(r.ed.labelSize()).toBe(8);
  });

  it('lowers a size above the maximum to 256', () => {
    const r = rig();
    call(r, 'setLabelSize', 300);
    expect(r.ed.labelSize()).toBe(256);
    call(r, 'setLabelSize', 257);
    expect(r.ed.labelSize()).toBe(256);
  });

  it('accepts the size limits themselves', () => {
    const r = rig();
    call(r, 'setLabelSize', 8);
    expect(r.ed.labelSize()).toBe(8);
    call(r, 'setLabelSize', 256);
    expect(r.ed.labelSize()).toBe(256);
  });

  it('rounds a size and reads numeric strings', () => {
    const r = rig();
    call(r, 'setLabelSize', '40.4');
    expect(r.ed.labelSize()).toBe(40);
    call(r, 'setLabelSize', 40.6);
    expect(r.ed.labelSize()).toBe(41);
    call(r, 'setLabelSize', '64');
    expect(r.ed.labelSize()).toBe(64);
  });

  it('keeps the size for unusable input', () => {
    const r = rig();
    call(r, 'setLabelSize', 40);
    for (const bad of ['', 'abc', Number.NaN, null, undefined, {}, Number.POSITIVE_INFINITY]) {
      call(r, 'setLabelSize', bad);
      expect(r.ed.labelSize()).toBe(40);
    }
  });

  it('raises a negative letter spacing to 0', () => {
    const r = rig();
    call(r, 'setLabelLetterSpacing', 5);
    call(r, 'setLabelLetterSpacing', -3);
    expect(r.ed.labelLetterSpacing()).toBe(0);
  });

  it('lowers a letter spacing above the maximum to 64', () => {
    const r = rig();
    call(r, 'setLabelLetterSpacing', 70);
    expect(r.ed.labelLetterSpacing()).toBe(64);
  });

  it('rounds a letter spacing and reads numeric strings', () => {
    const r = rig();
    call(r, 'setLabelLetterSpacing', 5.4);
    expect(r.ed.labelLetterSpacing()).toBe(5);
    call(r, 'setLabelLetterSpacing', '12');
    expect(r.ed.labelLetterSpacing()).toBe(12);
  });

  it('keeps the letter spacing for unusable input', () => {
    const r = rig();
    call(r, 'setLabelLetterSpacing', 9);
    for (const bad of ['', 'abc', Number.NaN, null, undefined, {}]) {
      call(r, 'setLabelLetterSpacing', bad);
      expect(r.ed.labelLetterSpacing()).toBe(9);
    }
  });

  it('changes only the size and letter-spacing defaults without a selection: no entry and no emission', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600));
    use(r, 'add-label');
    call(r, 'setLabelSize', 48);
    call(r, 'setLabelLetterSpacing', 3);
    expect(r.ed.labelSize()).toBe(48);
    expect(r.ed.labelLetterSpacing()).toBe(3);
    expect(listed(r)).toEqual([lab('Alpha', 600, 600)]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
  });

  it('normalizes the size of a selected label like the default', () => {
    const { r, a } = selected();
    call(r, 'setLabelSize', 300);
    expect(listed(r)[0]).toEqual({ ...a, size: 256 });
    expect(r.ed.labelSize()).toBe(256);
  });
});

describe('EditorStore setLabelFont, setLabelColor and the boolean setters', () => {
  it('accepts the catalog fonts', () => {
    const r = rig();
    call(r, 'setLabelFont', 'sans');
    expect(r.ed.labelFont()).toBe('sans');
    call(r, 'setLabelFont', 'serif');
    expect(r.ed.labelFont()).toBe('serif');
  });

  it('rejects ids that are not fonts, including prototype names', () => {
    const r = rig();
    call(r, 'setLabelFont', 'sans');
    for (const bad of ['toString', '__proto__', 'constructor', 'hasOwnProperty', 'Sans', '', 42, null, undefined, {}]) {
      call(r, 'setLabelFont', bad);
      expect(r.ed.labelFont()).toBe('sans');
    }
  });

  it('accepts every catalog colour', () => {
    const r = rig();
    for (const id of ['sepia', 'red', 'blue', 'green', 'white', 'ink']) {
      call(r, 'setLabelColor', id);
      expect(r.ed.labelColor()).toBe(id);
    }
  });

  it('rejects ids that are not colours, including prototype names', () => {
    const r = rig();
    call(r, 'setLabelColor', 'red');
    for (const bad of ['toString', '__proto__', 'constructor', '#ff0000', 'Red', '', 42, null, undefined, {}]) {
      call(r, 'setLabelColor', bad);
      expect(r.ed.labelColor()).toBe('red');
    }
  });

  it('accepts real booleans for bold and rejects everything else', () => {
    const r = rig();
    call(r, 'setLabelBold', true);
    expect(r.ed.labelBold()).toBe(true);
    for (const bad of ['false', 0, null, undefined, {}]) {
      call(r, 'setLabelBold', bad);
      expect(r.ed.labelBold()).toBe(true);
    }
    call(r, 'setLabelBold', false);
    expect(r.ed.labelBold()).toBe(false);
    for (const bad of ['true', 1, null, undefined, {}]) {
      call(r, 'setLabelBold', bad);
      expect(r.ed.labelBold()).toBe(false);
    }
  });

  it('accepts real booleans for italic and rejects everything else', () => {
    const r = rig();
    call(r, 'setLabelItalic', true);
    expect(r.ed.labelItalic()).toBe(true);
    for (const bad of ['false', 0, null, undefined]) {
      call(r, 'setLabelItalic', bad);
      expect(r.ed.labelItalic()).toBe(true);
    }
    call(r, 'setLabelItalic', false);
    for (const bad of ['true', 1, null, undefined]) {
      call(r, 'setLabelItalic', bad);
      expect(r.ed.labelItalic()).toBe(false);
    }
  });

  it('accepts real booleans for halo and rejects everything else', () => {
    const r = rig();
    call(r, 'setLabelHalo', false);
    expect(r.ed.labelHalo()).toBe(false);
    for (const bad of ['true', 1, null, undefined]) {
      call(r, 'setLabelHalo', bad);
      expect(r.ed.labelHalo()).toBe(false);
    }
    call(r, 'setLabelHalo', true);
    for (const bad of ['false', 0, null, undefined]) {
      call(r, 'setLabelHalo', bad);
      expect(r.ed.labelHalo()).toBe(true);
    }
  });

  it('changes only the font, colour and boolean defaults without a selection: no entry and no emission', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600));
    use(r, 'add-label');
    call(r, 'setLabelFont', 'sans');
    call(r, 'setLabelColor', 'blue');
    call(r, 'setLabelBold', true);
    call(r, 'setLabelItalic', true);
    call(r, 'setLabelHalo', false);
    expect(listed(r)).toEqual([lab('Alpha', 600, 600)]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(0);
  });

  it('places the next label with the changed defaults', () => {
    const r = rig();
    use(r, 'add-label');
    call(r, 'setLabelText', 'Old Town');
    call(r, 'setLabelSize', 48);
    call(r, 'setLabelFont', 'sans');
    call(r, 'setLabelBold', true);
    call(r, 'setLabelItalic', true);
    call(r, 'setLabelColor', 'blue');
    call(r, 'setLabelHalo', false);
    call(r, 'setLabelLetterSpacing', 4);
    r.ed.placeLabel(pt(700, 800));
    expect(listed(r)).toEqual([
      lab('Old Town', 700, 800, {
        size: 48,
        font: 'sans',
        bold: true,
        italic: true,
        color: 'blue',
        halo: false,
        letterSpacing: 4,
      }),
    ]);
  });
});

describe('EditorStore style edits of the selected label', () => {
  it('edits the size as one undo step', () => {
    expectStyleEdit('setLabelSize', 48, { size: 48 }, 'labelSize', 48);
  });

  it('edits the letter spacing as one undo step', () => {
    expectStyleEdit('setLabelLetterSpacing', 6, { letterSpacing: 6 }, 'labelLetterSpacing', 6);
  });

  it('edits the font as one undo step', () => {
    expectStyleEdit('setLabelFont', 'sans', { font: 'sans' }, 'labelFont', 'sans');
  });

  it('edits the colour as one undo step', () => {
    expectStyleEdit('setLabelColor', 'blue', { color: 'blue' }, 'labelColor', 'blue');
  });

  it('edits bold as one undo step', () => {
    expectStyleEdit('setLabelBold', true, { bold: true }, 'labelBold', true);
  });

  it('edits italic as one undo step', () => {
    expectStyleEdit('setLabelItalic', true, { italic: true }, 'labelItalic', true);
  });

  it('edits the halo as one undo step', () => {
    expectStyleEdit('setLabelHalo', false, { halo: false }, 'labelHalo', false);
  });

  it('pushes no entry and emits nothing when a setter repeats the current value', () => {
    const { r, a, b } = selected();
    const emitted = r.labels;
    call(r, 'setLabelSize', 32);
    call(r, 'setLabelLetterSpacing', 0);
    call(r, 'setLabelFont', 'serif');
    call(r, 'setLabelColor', 'ink');
    call(r, 'setLabelBold', false);
    call(r, 'setLabelItalic', false);
    call(r, 'setLabelHalo', true);
    expect(listed(r)).toEqual([a, b]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(emitted);
  });

  it('pushes no entry for rejected values on a selected label', () => {
    const { r, a, b } = selected();
    const emitted = r.labels;
    call(r, 'setLabelSize', 'abc');
    call(r, 'setLabelLetterSpacing', null);
    call(r, 'setLabelFont', 'toString');
    call(r, 'setLabelColor', '__proto__');
    call(r, 'setLabelBold', 'true');
    call(r, 'setLabelItalic', 1);
    call(r, 'setLabelHalo', null);
    expect(listed(r)).toEqual([a, b]);
    expect(r.store.canUndo()).toBe(false);
    expect(r.labels).toBe(emitted);
  });

  it('makes each committed change its own undo step', () => {
    const { r, a, b } = selected();
    call(r, 'setLabelSize', 48);
    call(r, 'setLabelColor', 'red');
    expect(listed(r)).toEqual([{ ...a, size: 48, color: 'red' }, b]);
    r.store.undo();
    expect(listed(r)).toEqual([{ ...a, size: 48 }, b]);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([a, b]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('commits an open drag as its own step before the style edit', () => {
    const { r, a, b } = selected();
    r.ed.dragLabel(pt(700, 700));
    call(r, 'setLabelSize', 48);
    expect(listed(r)).toEqual([{ ...a, x: 700, y: 700, size: 48 }, b]);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([{ ...a, x: 700, y: 700 }, b]);
    expect(r.store.canUndo()).toBe(true);
    r.store.undo();
    expect(listed(r)).toEqual([a, b]);
    expect(r.store.canUndo()).toBe(false);
  });

  it('uses the edited value for the next Add label after deselecting', () => {
    const { r, a } = selected();
    call(r, 'setLabelColor', 'red');
    r.ed.selectLabelAt(pt(1800, 1800));
    use(r, 'add-label');
    r.ed.placeLabel(pt(1000, 1000));
    expect(listed(r)[2]).toEqual({ ...a, x: 1000, y: 1000, color: 'red' });
  });

  it('edits only the selected label when the other has the same style', () => {
    const r = rig();
    seed(r, lab('Alpha', 600, 600), lab('Alpha', 1200, 600));
    use(r, 'select-label');
    r.ed.selectLabelAt(pt(1200, 600));
    call(r, 'setLabelBold', true);
    expect(listed(r)).toEqual([lab('Alpha', 600, 600), lab('Alpha', 1200, 600, { bold: true })]);
  });
});

describe('EditorStore label setters stay on the labels stream', () => {
  it('never emit symbolsChanged, pathsChanged or regionChanged', () => {
    const { r } = selected();
    call(r, 'setLabelText', 'Beta');
    call(r, 'setLabelSize', 48);
    call(r, 'setLabelLetterSpacing', 3);
    call(r, 'setLabelFont', 'sans');
    call(r, 'setLabelColor', 'blue');
    call(r, 'setLabelBold', true);
    call(r, 'setLabelItalic', true);
    call(r, 'setLabelHalo', false);
    expect(r.labels).toBeGreaterThan(0);
    expect(r.symbols).toBe(0);
    expect(r.paths).toBe(0);
    expect(r.regions).toBe(0);
    expect(r.store.project.symbols).toEqual([]);
    expect(r.store.project.paths).toEqual([]);
  });
});
