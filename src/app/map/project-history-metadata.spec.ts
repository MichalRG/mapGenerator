import { createMapProject, type MapProject } from './map-project';
import type { PlacedLabel } from './labels';
import { ProjectHistory, historyEntryBytes, type HistoryEntry } from './project-history';
import { MAX_NOTE_DESCRIPTION_LENGTH } from './place-notes';

const entry = (value: object): HistoryEntry => value as unknown as HistoryEntry;

function label(): PlacedLabel {
  return {
    text: 'Visible', x: 2, y: 2, size: 32, font: 'serif',
    bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0,
  };
}

describe('M1 metadata history', () => {
  it('M1 undoes and redoes scalar details and note edits without overwriting other fields', () => {
    const project = createMapProject({ width: 4, height: 4 });
    const history = new ProjectHistory();
    project.settings.name = 'Realm';
    history.push(entry({ type: 'details-edit', field: 'title', before: 'Untitled map', after: 'Realm' }));
    Object.assign(project.settings, { description: 'First\nSecond' });
    history.push(entry({ type: 'details-edit', field: 'description', before: '', after: 'First\nSecond' }));
    const symbol = { kind: 'castle' as const, x: 2, y: 2, scale: 1, name: 'Keep', description: 'Unchanged' };
    project.symbols.push(symbol);
    history.push(entry({ type: 'note-edit', target: 'symbol', index: 0, field: 'name', before: '', after: 'Keep' }));
    project.labels.push({ ...label(), description: 'Label notes' } as unknown as PlacedLabel);
    history.push(entry({ type: 'note-edit', target: 'label', index: 0, field: 'description', before: '', after: 'Label notes' }));

    history.undo(project);
    expect(Object.hasOwn(project.labels[0], 'description')).toBe(false);
    expect(project.labels[0].text).toBe('Visible');
    history.undo(project);
    expect(Object.hasOwn(project.symbols[0], 'name')).toBe(false);
    expect((project.symbols[0] as typeof symbol).description).toBe('Unchanged');
    history.undo(project);
    expect(Object.hasOwn(project.settings, 'description')).toBe(false);
    expect(project.settings.name).toBe('Realm');
    history.undo(project);
    expect(project.settings.name).toBe('Untitled map');
    expect(history.canUndo).toBe(false);

    history.redo(project);
    expect(project.settings.name).toBe('Realm');
    history.redo(project);
    expect((project.settings as MapProject['settings'] & { description?: string }).description).toBe('First\nSecond');
    history.redo(project);
    expect((project.symbols[0] as typeof symbol).name).toBe('Keep');
    history.redo(project);
    expect((project.labels[0] as PlacedLabel & { description?: string }).description).toBe('Label notes');
    expect(history.canRedo).toBe(false);
  });

  it('M1 charges metadata text to the history budget and evicts the oldest entry', () => {
    const small = entry({ type: 'details-edit', field: 'title', before: '', after: 'A' });
    const large = entry({ type: 'details-edit', field: 'description', before: 'A', after: 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH) });
    const note = entry({ type: 'note-edit', target: 'symbol', index: 0, field: 'description', before: '', after: 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH) });
    const removedNote = entry({ type: 'note-edit', target: 'symbol', index: 0, field: 'description', before: 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH), after: '' });
    const emptyNote = entry({ type: 'note-edit', target: 'symbol', index: 0, field: 'description', before: '', after: '' });
    expect(historyEntryBytes(large)).toBeGreaterThan(historyEntryBytes(small));
    expect(historyEntryBytes(note)).toBeGreaterThan(historyEntryBytes(emptyNote));
    expect(historyEntryBytes(removedNote)).toBeGreaterThan(historyEntryBytes(emptyNote));
    const budget = historyEntryBytes(large);
    const history = new ProjectHistory(undefined, budget);
    history.push(small);
    history.push(large);
    expect(history.undoSize).toBe(1);
    expect(history.historyBytes).toBe(budget);
    const project = createMapProject({ width: 4, height: 4 });
    Object.assign(project.settings, { description: 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH) });
    history.undo(project);
    expect((project.settings as MapProject['settings'] & { description?: string }).description).toBe('A');
    expect(history.canUndo).toBe(false);
    const symbol = { kind: 'castle', x: 2, y: 2, scale: 1 };
    const plainLabel = label();
    const pairs = [
      [
        entry({ type: 'symbol-delete', index: 0, symbol }),
        entry({ type: 'symbol-delete', index: 0, symbol: { ...symbol, name: 'Keep', description: 'Lore' } }),
      ],
      [
        entry({ type: 'label-delete', index: 0, label: plainLabel }),
        entry({ type: 'label-delete', index: 0, label: { ...plainLabel, name: 'Port', description: 'Lore' } }),
      ],
    ];
    for (const [plain, noted] of pairs) {
      expect(historyEntryBytes(noted)).toBeGreaterThan(historyEntryBytes(plain));
    }
  });
});
