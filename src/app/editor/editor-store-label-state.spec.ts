import { DEFAULT_LABEL_SIZE } from '../map/labels';
import { EditorStore, type LabelEditing } from './editor-store';
import type { ToolId } from './tools';

/** Label tool ids and the new members are reached through casts, so the only new import is LabelEditing. */
const tid = (id: string): ToolId => id as unknown as ToolId;
const labelsOf = (store: EditorStore): LabelEditing => store as unknown as LabelEditing;

const SIGNALS = [
  'labelText',
  'labelSize',
  'labelFont',
  'labelBold',
  'labelItalic',
  'labelColor',
  'labelHalo',
  'labelLetterSpacing',
  'selectedLabelIndex',
  'labelMessage',
] as const;

describe('EditorStore label control state', () => {
  it('exposes the ten label control signals as readable functions', () => {
    const ed = labelsOf(new EditorStore());
    for (const name of SIGNALS) {
      expect(typeof (ed as unknown as Record<string, unknown>)[name], name).toBe('function');
    }
  });

  it('exposes labelsChanged as an observable', () => {
    const ed = labelsOf(new EditorStore());
    expect(typeof ed.labelsChanged.subscribe).toBe('function');
  });

  it('starts with the new-label text New label', () => {
    expect(labelsOf(new EditorStore()).labelText()).toBe('New label');
  });

  it('starts with the default label style', () => {
    const ed = labelsOf(new EditorStore());
    expect(ed.labelSize()).toBe(DEFAULT_LABEL_SIZE);
    expect(ed.labelSize()).toBe(32);
    expect(ed.labelFont()).toBe('serif');
    expect(ed.labelBold()).toBe(false);
    expect(ed.labelItalic()).toBe(false);
    expect(ed.labelColor()).toBe('ink');
    expect(ed.labelHalo()).toBe(true);
    expect(ed.labelLetterSpacing()).toBe(0);
  });

  it('starts with no selected label and an empty label message', () => {
    const ed = labelsOf(new EditorStore());
    expect(ed.selectedLabelIndex()).toBe(-1);
    expect(ed.labelMessage()).toBe('');
  });

  it('emits no labelsChanged while the initial state is read', () => {
    const store = new EditorStore();
    const ed = labelsOf(store);
    let emitted = 0;
    ed.labelsChanged.subscribe(() => emitted++);
    for (const name of SIGNALS) {
      (ed as unknown as Record<string, () => unknown>)[name]();
    }
    expect(ed.labelText()).toBe('New label');
    expect(emitted).toBe(0);
  });
});

describe('EditorStore status text with label tools', () => {
  it('shows the font and size for Add label', () => {
    const store = new EditorStore();
    store.selectTool(tid('add-label'));
    expect(store.activeToolId() as string).toBe('add-label');
    expect(store.statusText()).toBe('Add label: Serif · Size 32');
  });

  it('shows only the tool name for Select label', () => {
    const store = new EditorStore();
    store.selectTool(tid('select-label'));
    expect(store.statusText()).toBe('Select label');
  });

  it('shows only the tool name for Erase label', () => {
    const store = new EditorStore();
    store.selectTool(tid('erase-label'));
    expect(store.statusText()).toBe('Erase label');
  });

  it('does not take the Add label size from the brush size', () => {
    const store = new EditorStore();
    store.setBrushRadius(10);
    store.selectTool(tid('add-label'));
    expect(store.statusText()).toBe('Add label: Serif · Size 32');
  });

  // Guards: the existing status texts must not change.
  it('keeps the status text of the view, terrain, biome, symbol and path tools', () => {
    const store = new EditorStore();
    store.selectTool('pan');
    expect(store.statusText()).toBe('Pan');
    store.selectTool('land');
    expect(store.statusText()).toBe('Terrain brush: Land · Size 32');
    store.selectTool('grass');
    expect(store.statusText()).toBe('Biome brush: Grass/Plains · Size 32');
    store.selectTool(tid('place-symbol'));
    expect(store.statusText()).toBe('Place symbol: Mountain · Scale 1');
    store.selectTool(tid('select-symbol'));
    expect(store.statusText()).toBe('Select symbol');
    store.selectTool(tid('draw-path'));
    expect(store.statusText()).toBe('Draw path: River · Width 4');
    store.selectTool(tid('erase-path'));
    expect(store.statusText()).toBe('Erase path');
  });
});
