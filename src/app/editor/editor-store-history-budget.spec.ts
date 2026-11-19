import type { IconData } from '../map/assets';
import { ProjectHistory } from '../map/project-history';
import { EditorStore, type IconChoice, type IconRemoval } from './editor-store';

/**
 * P1 DEBT D2 (AC12, AC13): the store's undo history has a byte budget. The store creates its history with
 * the default budget, so a spec reaches a small budget through one seam (assumption A3): it replaces the
 * private `history` field with a ProjectHistory built with a one-byte budget. With that budget every push
 * keeps only the newest entry. Dropping old entries never changes the project, and an icon can be removed
 * once no placed symbol and no kept history entry refers to it.
 */

type BudgetHistoryConstructor = new (maxEntries?: number, maxBytes?: number) => ProjectHistory;

interface HistorySeam {
  history: ProjectHistory;
}

function useBudget(store: EditorStore, maxBytes: number): void {
  const Budgeted = ProjectHistory as unknown as BudgetHistoryConstructor;
  (store as unknown as HistorySeam).history = new Budgeted(100, maxBytes);
}

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));
const icon = (name: string, n: number): IconData => ({ name, data: pngData(n) });

describe('EditorStore under a small history budget', () => {
  let store: EditorStore;
  let choice: IconChoice;
  let removal: IconRemoval;

  beforeEach(() => {
    store = new EditorStore();
    choice = store as unknown as IconChoice;
    removal = store as unknown as IconRemoval;
    useBudget(store, 1);
  });

  it('lets an icon be removed once the budget has dropped every history entry that holds its symbols', () => {
    const added = choice.addIcons(store.project, [icon('Dragon', 1)]);
    expect(added.length).toBe(1);
    const id = added[0].id;
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 400, y: 400 });
    expect(store.project.symbols.length).toBe(1);
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 400, y: 400 });
    expect(store.project.symbols.length).toBe(0);
    // The newest entry (the erase) still holds the custom symbol, so the icon is still in use.
    expect(removal.isIconInUse(id)).toBe(true);
    expect(removal.removeIcon(id)).toBe(false);
    store.selectTool('place-symbol');
    store.selectSymbolKind('castle');
    store.placeSymbol({ x: 900, y: 900 });
    expect(store.project.symbols.length).toBe(1);
    expect(removal.isIconInUse(id)).toBe(false);
    expect(removal.removeIcon(id)).toBe(true);
    expect(choice.icons()).toEqual([]);
    expect(store.canUndo()).toBe(true);
  });

  it('keeps canUndo and canRedo in step with the kept entries and leaves the dropped edits on the map', () => {
    store.selectTool('place-symbol');
    store.selectSymbolKind('castle');
    for (const x of [200, 600, 1000]) store.placeSymbol({ x, y: 300 });
    expect(store.project.symbols.length).toBe(3);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
    store.undo();
    expect(store.project.symbols.map((s) => s.x)).toEqual([200, 600]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    store.undo();
    expect(store.project.symbols.map((s) => s.x)).toEqual([200, 600]);
    store.redo();
    expect(store.project.symbols.map((s) => s.x)).toEqual([200, 600, 1000]);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
  });
});
