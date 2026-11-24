import { createMapProject } from './map-project';
import {
  ProjectHistory,
  historyEntryBytes,
  type HistoryEntry,
} from './project-history';
import type { PlacedSymbol } from './symbols';

function group(symbols: readonly PlacedSymbol[], index = 0): HistoryEntry {
  // The new discriminant is an assertion-level contract at the old checkout.
  return { type: 'symbol-scatter', index, symbols } as unknown as HistoryEntry;
}

const icon = (asset: string, x = 20): PlacedSymbol => ({
  kind: 'custom',
  asset,
  x,
  y: 30,
  scale: 1.25,
  rotation: -7,
  mirror: true,
  name: 'Keep me',
});

describe('P1 grouped scatter history', () => {
  it('P1 grouped history owns records and replays its original insertion range', () => {
    const project = createMapProject({ width: 128, height: 128 });
    const prefix: PlacedSymbol = { kind: 'ship', x: 1, y: 2, scale: 1 };
    const suffix: PlacedSymbol = { kind: 'castle', x: 120, y: 120, scale: 1 };
    const records = [icon('first'), icon('second', 40)];
    const snapshot = records.map((record) => ({ ...record }));
    expect(
      historyEntryBytes(group(records)),
      'P1 history recognizes grouped symbol records',
    ).toBeGreaterThan(historyEntryBytes(group([])));
    project.symbols = [
      prefix,
      ...records.map((record) => ({ ...record })),
      suffix,
    ];
    const history = new ProjectHistory();
    history.push(group(records, 1));
    records[0].x = 99;
    records.pop();
    expect(history.undo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([prefix, suffix]);
    expect(history.canUndo).toBe(false);
    expect(history.redo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([prefix, ...snapshot, suffix]);
    project.symbols[1].rotation = 90;
    history.undo(project);
    history.redo(project);
    expect(project.symbols).toEqual([prefix, ...snapshot, suffix]);
  });

  it('P1 grouped history charges every record and retains assets until count or byte eviction', () => {
    const records = [icon('first'), icon('second', 40)];
    const emptyBytes = historyEntryBytes(group([]));
    const cost = historyEntryBytes(group(records));
    const retainedBytes = records.reduce(
      (sum, symbol) =>
        sum +
        historyEntryBytes({ type: 'symbol-add', index: 0, symbol }) -
        emptyBytes,
      0,
    );
    expect(cost - emptyBytes).toBe(retainedBytes);
    expect(cost).toBeGreaterThan(historyEntryBytes(group(records.slice(0, 1))));
    for (const history of [
      new ProjectHistory(1),
      new ProjectHistory(100, cost),
    ]) {
      const project = createMapProject({ width: 128, height: 128 });
      project.symbols = records.map((record) => ({ ...record }));
      history.push(group(records));
      expect(history.historyBytes).toBe(cost);
      expect(history.usesAsset('first')).toBe(true);
      expect(history.usesAsset('second')).toBe(true);
      history.undo(project);
      expect(history.usesAsset('first')).toBe(true);
      expect(history.usesAsset('second')).toBe(true);
      expect(history.historyBytes).toBe(cost);
      history.redo(project);
      const next: HistoryEntry = {
        type: 'symbol-add',
        index: project.symbols.length,
        symbol: { kind: 'ship', x: 80, y: 80, scale: 1 },
      };
      history.push(next);
      expect(history.undoSize).toBe(1);
      expect(history.usesAsset('first')).toBe(false);
      expect(history.usesAsset('second')).toBe(false);
      expect(project.symbols).toEqual(records);
    }
  });
});
