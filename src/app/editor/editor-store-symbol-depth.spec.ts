import { mapToScreen } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { drawSymbol, drawSymbols, type SymbolContext } from '../map/symbol-render';
import { hitTestSymbol, SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import { GazetteerIndex } from './places-panel/gazetteer';

type DepthOp = [string, ...unknown[]];

function recording(): { ctx: SymbolContext; log: DepthOp[] } {
  const log: DepthOp[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_target, key) =>
        (...args: unknown[]) => {
          log.push([String(key), ...args]);
        },
      set: (_target, key, value) => {
        log.push([`set:${String(key)}`, value]);
        return true;
      },
    },
  ) as SymbolContext;
  return { ctx, log };
}

function expectPaintOrder(symbols: readonly PlacedSymbol[], expected: readonly PlacedSymbol[]): void {
  const actual = recording();
  drawSymbols(actual.ctx, symbols);
  const reference = recording();
  for (const symbol of expected) drawSymbol(reference.ctx, symbol);
  expect(actual.log).toEqual(reference.log);
}

describe('O1 original-index symbol depth contracts', () => {
  it('O1 hits the greatest stored y then x then latest exact tie among containing boxes', () => {
    const first: PlacedSymbol = { kind: 'castle', x: 100, y: 110, scale: 0.5 };
    const behind: PlacedSymbol = { kind: 'mountain', x: 110, y: 90, scale: 4 };
    const custom: PlacedSymbol = { kind: 'custom', asset: 'pending-icon', x: 110, y: 110, scale: 0.5 };
    const symbols = [first, behind, custom];
    const references = symbols.slice();
    const records = symbols.map((symbol) => ({ ...symbol }));
    expect(hitTestSymbol(symbols, { x: 100, y: 100 })).toBe(2);
    expect(hitTestSymbol([first, behind], { x: 100, y: 100 })).toBe(0);
    expect(hitTestSymbol([custom, first, behind], { x: 100, y: 100 })).toBe(0);
    const tied = { ...custom, kind: 'tower' as const, asset: undefined };
    expect(hitTestSymbol([custom, tied, behind], { x: 100, y: 100 })).toBe(1);
    const farFront = { ...first, x: 400, y: 400 };
    expect(hitTestSymbol([first, behind, farFront], { x: 100, y: 100 })).toBe(0);
    expect(symbols).toEqual(records);
    symbols.forEach((symbol, index) => expect(symbol).toBe(references[index]));
  });

  it('O1 retains inclusive scaled design boxes and rejects misses and nonfinite pointers', () => {
    for (const kind of ['castle', 'custom'] as const) {
      const symbol: PlacedSymbol = {
        kind,
        ...(kind === 'custom' ? { asset: 'not-decoded' } : {}),
        x: 200,
        y: 200,
        scale: 2,
      };
      const half = (SYMBOL_DESIGN_SIZE * symbol.scale) / 2;
      for (const [dx, dy] of [
        [-half, 0],
        [half, 0],
        [0, -half],
        [0, half],
        [-half, -half],
        [half, half],
      ]) {
        expect(hitTestSymbol([symbol], { x: symbol.x + dx, y: symbol.y + dy })).toBe(0);
      }
      for (const [dx, dy] of [
        [-half - 0.01, 0],
        [half + 0.01, 0],
        [0, -half - 0.01],
        [0, half + 0.01],
      ]) {
        expect(hitTestSymbol([symbol], { x: symbol.x + dx, y: symbol.y + dy })).toBe(-1);
      }
      for (const point of [
        { x: 0, y: 0 },
        { x: NaN, y: 200 },
        { x: 200, y: Infinity },
        { x: -Infinity, y: 200 },
        { x: 200, y: NaN },
      ]) {
        expect(hitTestSymbol([symbol], point)).toBe(-1);
      }
    }
    expect(hitTestSymbol([], { x: 200, y: 200 })).toBe(-1);
  });
});

describe('O1 symbol editing without storage reordering', () => {
  let store: EditorStore;
  let lower: PlacedSymbol;
  let upper: PlacedSymbol;

  beforeEach(() => {
    store = new EditorStore();
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols.push(
      { kind: 'castle', x: 100, y: 110, scale: 1, name: 'Zulu', description: 'Lower notes' },
      { kind: 'tower', x: 100, y: 90, scale: 1, name: 'Alpha', description: 'Upper notes' },
    );
    store.loadProject(project);
    [lower, upper] = store.project.symbols;
  });

  it('O1 erase removes the depth-front original index and undo redo restore its position', () => {
    store.selectTool('erase-symbol');
    store.eraseSymbolAt({ x: 100, y: 100 });
    expect(store.project.symbols).toEqual([upper]);
    expect(store.project.symbols[0]).toBe(upper);
    store.undo();
    expect(store.project.symbols).toEqual([lower, upper]);
    expectPaintOrder(store.project.symbols, [upper, lower]);
    expect(hitTestSymbol(store.project.symbols, { x: 100, y: 100 })).toBe(0);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.symbols).toEqual([upper]);
  });

  it('O1 live drag crosses depth without switching target and commits one move undo step', () => {
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 100 });
    expect(store.selectedSymbolIndex()).toBe(0);
    store.dragSymbol({ x: 100, y: 90 });
    expect(lower.y).toBe(100);
    expectPaintOrder(store.project.symbols, [upper, lower]);
    store.dragSymbol({ x: 100, y: 70 });
    expect(lower.y).toBe(80);
    expect(upper.y).toBe(90);
    expect(store.selectedSymbolIndex()).toBe(0);
    expectPaintOrder(store.project.symbols, [lower, upper]);
    store.endSymbolDrag();
    store.undo();
    expect(lower.y).toBe(110);
    expectPaintOrder(store.project.symbols, [upper, lower]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(lower.y).toBe(80);
    expectPaintOrder(store.project.symbols, [lower, upper]);
    expect(store.project.symbols[0]).toBe(lower);
    expect(store.project.symbols[1]).toBe(upper);
  });

  it('O1 exact-tie placement and selected earlier deletion keep their history indices', () => {
    lower.y = upper.y = 100;
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 100, y: 100 });
    const placed = { ...store.project.symbols[2] };
    expect(hitTestSymbol(store.project.symbols, lower)).toBe(2);
    store.undo();
    expect(store.project.symbols).toEqual([lower, upper]);
    expect(hitTestSymbol(store.project.symbols, lower)).toBe(1);
    store.redo();
    expect(store.project.symbols).toEqual([lower, upper, placed]);
    expect(hitTestSymbol(store.project.symbols, lower)).toBe(2);
    store.goToPlace({ kind: 'symbol', item: lower });
    expect(store.selectedSymbolIndex()).toBe(0);
    expect(store.deleteSelectedSymbol()).toBe(true);
    expect(store.project.symbols).toEqual([upper, placed]);
    store.undo();
    expect(store.project.symbols).toEqual([lower, upper, placed]);
    expect(hitTestSymbol(store.project.symbols, lower)).toBe(2);
    store.redo();
    expect(store.project.symbols).toEqual([upper, placed]);
  });

  it('O1 retained name-sorted Places rows navigate and edit the same live symbol after depth moves', () => {
    const index = new GazetteerIndex();
    const rows = index.rows(store.project);
    expect(rows.map((row) => row.name)).toEqual(['Alpha', 'Zulu']);
    const retained = rows[1];
    expect(retained.target.item).toBe(lower);
    expectPaintOrder(store.project.symbols, [upper, lower]);
    store.goToPlace(retained.target);
    store.selectSymbolAt({ x: 100, y: 130 });
    store.dragSymbol({ x: 100, y: 90 });
    store.endSymbolDrag();
    expect(lower.y).toBe(70);
    expectPaintOrder(store.project.symbols, [lower, upper]);
    expect(index.rows(store.project).map((row) => row.name)).toEqual(['Alpha', 'Zulu']);
    store.setViewportSize(320, 180);
    expect(store.goToPlace(retained.target)).toBe('selected');
    expect(store.project.symbols[store.selectedSymbolIndex()]).toBe(lower);
    const screen = mapToScreen(store.view(), lower);
    expect(screen.x).toBeCloseTo(160);
    expect(screen.y).toBeCloseTo(90);
    store.setSelectedItemDescription('Updated lower notes');
    expect(lower.description).toBe('Updated lower notes');
    expect(upper.description).toBe('Upper notes');
  });
});
