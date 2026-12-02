import { buildDetailProject } from '../map/detail-project';
import { MAX_LABEL_TEXT_LENGTH } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import type { SymbolKind } from '../map/symbols';
import { EditorStore } from './editor-store';

interface LegendState {
  visible: boolean;
  style: string;
  title: string;
  titleFont: string;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: { kind: SymbolKind; label: string }[];
}
type Edit =
  | { type: 'visibility'; visible: boolean }
  | { type: 'style'; style: string }
  | { type: 'title'; title: string }
  | { type: 'font'; titleFont: string }
  | { type: 'entry-add'; entry: { kind: SymbolKind; label: string } }
  | {
      type: 'entry-replace';
      index: number;
      entry: { kind: SymbolKind; label: string };
    }
  | { type: 'entry-move'; from: number; to: number }
  | { type: 'entry-remove'; index: number }
  | { type: 'position'; x: number; y: number }
  | { type: 'size'; width: number; height: number };
interface LegendEditing {
  legend?: () => Readonly<LegendState> | undefined;
  applyLegendEdit?: (edit: Edit) => unknown;
  legendEditing?: () => boolean;
  setLegendEditing?: (active: boolean) => void;
}
function api(store: EditorStore): LegendEditing {
  const result: LegendEditing = store as EditorStore & LegendEditing;
  expect(
    result.applyLegendEdit,
    'completed legend edits are available',
  ).toBeTypeOf('function');
  expect(result.legend, 'committed legend is observable').toBeTypeOf(
    'function',
  );
  return result;
}
function state(store: EditorStore): LegendState | undefined {
  const value = (store.project as MapProject & { legend?: LegendState }).legend;
  return value
    ? { ...value, entries: value.entries.map((entry) => ({ ...entry })) }
    : undefined;
}
function edit(store: EditorStore, change: Edit): void {
  api(store).applyLegendEdit!(change);
}
function populated(store: EditorStore): void {
  edit(store, { type: 'visibility', visible: true });
  edit(store, { type: 'title', title: 'Northern ports' });
  edit(store, { type: 'style', style: 'torn' });
  edit(store, { type: 'font', titleFont: 'almendra' });
  edit(store, { type: 'entry-add', entry: { kind: 'city', label: 'Cities' } });
  edit(store, { type: 'position', x: 80, y: 40 });
  edit(store, { type: 'size', width: 400, height: 300 });
}

describe('LG1 public document edits and lifecycle', () => {
  let store: EditorStore;
  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 512, height: 256 }));
  });

  it('LG1 creates one default legend and show hide restores its complete edited state', () => {
    expect(state(store)).toBeUndefined();
    edit(store, { type: 'visibility', visible: false });
    expect(state(store)).toBeUndefined();
    expect(store.canUndo()).toBe(false);
    edit(store, { type: 'visibility', visible: true });
    expect(state(store)).toMatchObject({
      visible: true,
      style: 'aged',
      title: 'Legend',
      titleFont: 'serif',
      entries: [],
    });
    populated(store);
    const before = state(store)!;
    edit(store, { type: 'visibility', visible: false });
    expect(state(store)).toEqual({ ...before, visible: false });
    edit(store, { type: 'visibility', visible: true });
    expect(state(store)).toEqual(before);
    expect(api(store).legend!()).toEqual(before);
  });

  it('LG1 duplicate rows can be replaced reordered and removed without changing map symbols or placement preferences', () => {
    store.selectTool('place-symbol');
    store.setSymbolScale(1.5);
    const preferences = {
      tool: store.activeToolId(),
      scale: store.symbolScale(),
      kind: store.activeSymbolKind(),
    };
    edit(store, { type: 'visibility', visible: true });
    const callerEntry = { kind: 'city' as const, label: 'First' };
    edit(store, { type: 'entry-add', entry: callerEntry });
    callerEntry.label = 'Changed by the caller after committing';
    expect(state(store)!.entries).toEqual([{ kind: 'city', label: 'First' }]);
    edit(store, {
      type: 'entry-add',
      entry: { kind: 'city', label: 'Second' },
    });
    edit(store, {
      type: 'entry-replace',
      index: 1,
      entry: { kind: 'conifer', label: 'Forests' },
    });
    expect(state(store)!.entries).toEqual([
      { kind: 'city', label: 'First' },
      { kind: 'conifer', label: 'Forests' },
    ]);
    edit(store, { type: 'entry-move', from: 1, to: 0 });
    expect(state(store)!.entries).toEqual([
      { kind: 'conifer', label: 'Forests' },
      { kind: 'city', label: 'First' },
    ]);
    edit(store, { type: 'entry-move', from: 0, to: 1 });
    edit(store, { type: 'entry-remove', index: 0 });
    expect(state(store)!.entries).toEqual([
      { kind: 'conifer', label: 'Forests' },
    ]);
    edit(store, { type: 'entry-remove', index: 0 });
    expect(state(store)).toMatchObject({
      visible: true,
      title: 'Legend',
      entries: [],
    });
    expect(store.project.symbols).toEqual([]);
    expect({
      tool: store.activeToolId(),
      scale: store.symbolScale(),
      kind: store.activeSymbolKind(),
    }).toEqual(preferences);
  });

  it('LG1 invalid text and a fifty-first row preserve state revision and the redo branch', () => {
    edit(store, { type: 'visibility', visible: true });
    const boundary = 'x'.repeat(MAX_LABEL_TEXT_LENGTH);
    edit(store, { type: 'title', title: boundary });
    for (let index = 0; index < 50; index++)
      edit(store, {
        type: 'entry-add',
        entry: { kind: 'city', label: boundary },
      });
    expect(state(store)!.entries).toHaveLength(50);
    edit(store, { type: 'style', style: 'torn' });
    store.undo();
    const before = state(store);
    const revision = store.documentRevision();
    for (const title of [
      '',
      ' ',
      'two\nlines',
      'two\rlines',
      '\u0000',
      '\u007f',
      boundary + 'x',
      '\ud83d\ude00'.repeat(MAX_LABEL_TEXT_LENGTH / 2 + 1),
    ]) {
      edit(store, { type: 'title', title });
      edit(store, {
        type: 'entry-replace',
        index: 0,
        entry: { kind: 'city', label: title },
      });
      expect(state(store)).toEqual(before);
      expect(store.documentRevision()).toBe(revision);
      expect(store.canRedo()).toBe(true);
    }
    edit(store, {
      type: 'entry-add',
      entry: { kind: 'city', label: 'Overflow' },
    });
    expect(state(store)).toEqual(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canRedo()).toBe(true);
  });

  it('LG1 every completed edit is one reversible step and unchanged edits preserve redo', () => {
    const changes: Edit[] = [
      { type: 'visibility', visible: true },
      { type: 'style', style: 'double-frame' },
      { type: 'title', title: 'Northern ports' },
      { type: 'font', titleFont: 'almendra' },
      { type: 'entry-add', entry: { kind: 'city', label: 'Cities' } },
      { type: 'entry-add', entry: { kind: 'conifer', label: 'Forests' } },
      {
        type: 'entry-replace',
        index: 0,
        entry: { kind: 'village', label: 'Villages' },
      },
      { type: 'entry-move', from: 1, to: 0 },
      { type: 'entry-remove', index: 1 },
      { type: 'position', x: 90, y: 30 },
      { type: 'size', width: 600, height: 350 },
      { type: 'visibility', visible: false },
    ];
    const states = [state(store)];
    for (const change of changes) {
      const revision = store.documentRevision();
      edit(store, change);
      expect(store.documentRevision()).toBeGreaterThan(revision);
      states.push(state(store));
      expect(api(store).legend!()).toEqual(state(store));
    }
    for (let index = changes.length - 1; index >= 0; index--) {
      store.undo();
      expect(state(store)).toEqual(states[index]);
      expect(api(store).legend!()).toEqual(states[index]);
    }
    expect(store.canUndo()).toBe(false);
    for (let index = 1; index < states.length; index++) {
      store.redo();
      expect(state(store)).toEqual(states[index]);
    }
    store.undo();
    const current = state(store)!;
    const revision = store.documentRevision();
    edit(store, { type: 'title', title: current.title });
    edit(store, { type: 'position', x: current.x, y: current.y });
    edit(store, { type: 'size', width: current.width, height: current.height });
    edit(store, { type: 'entry-move', from: 0, to: 0 });
    expect(state(store)).toEqual(current);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canRedo()).toBe(true);
  });

  it('LG1 same-size generation keeps visible and hidden legends in both keep modes and through history', async () => {
    for (const visible of [true, false])
      for (const keep of [true, false]) {
        store.loadProject(createMapProject({ width: 512, height: 256 }));
        populated(store);
        edit(store, { type: 'visibility', visible });
        const before = state(store);
        store.setGenerationClient({
          generate: async () => {
            const map = store.project;
            const terrain = map.terrain.slice();
            terrain[0] = 1;
            return {
              columns: map.columns,
              rows: map.rows,
              terrain,
              biome: map.biome.slice(),
              symbols: [],
            };
          },
          dispose: () => undefined,
        });
        expect(
          await store.generateMapFromDialog(
            { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
            keep,
          ),
        ).toBe('applied');
        expect(state(store)).toEqual(before);
        store.undo();
        expect(state(store)).toEqual(before);
        store.redo();
        expect(state(store)).toEqual(before);
      }
  });

  it('LG1 New and changed-size generation omit legends and replacement clears editing mode', async () => {
    populated(store);
    const controls = api(store);
    expect(controls.setLegendEditing).toBeTypeOf('function');
    controls.setLegendEditing!(true);
    store.newProject({ width: 128, height: 128 });
    expect(state(store)).toBeUndefined();
    expect(controls.legendEditing!()).toBe(false);
    populated(store);
    const parent = store.project;
    store.setGenerationClient({
      generate: async () => {
        const next = createMapProject({ width: 256, height: 128 });
        next.terrain.fill(1);
        return {
          columns: next.columns,
          rows: next.rows,
          terrain: next.terrain,
          biome: next.biome,
          symbols: [],
        };
      },
      dispose: () => undefined,
    });
    expect(
      await store.generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
        false,
        { width: 256, height: 128 },
      ),
    ).toBe('applied');
    expect(store.project).not.toBe(parent);
    expect(state(store)).toBeUndefined();
    expect(store.canUndo()).toBe(false);
  });

  it('LG1 Detail maps omit visible and hidden parent legends without changing the parent', () => {
    for (const visible of [true, false]) {
      populated(store);
      edit(store, { type: 'visibility', visible });
      const before = state(store);
      const bytes = serializeProject(store.project);
      const detail = buildDetailProject(store.project, {
        area: { x: 0, y: 0, width: 256, height: 128 },
        scale: 2,
        name: 'Ports detail',
        addCoastlineDetail: false,
      });
      expect(detail).not.toHaveProperty('legend');
      expect(state(store)).toEqual(before);
      expect(serializeProject(store.project)).toBe(bytes);
    }
  });
});
