import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject, type MapProject } from './map-project';
import { ProjectHistory, packCells, type AssetHistoryQuery, type HistoryEntry } from './project-history';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from './symbols';

/**
 * A1 T14 (AC31): ProjectHistory.usesAsset(id) says whether any undo or redo entry holds a symbol
 * that refers to an icon. Only symbol-add, symbol-delete and generate (symbols, removedSymbols) can.
 * The query is reached through the AssetHistoryQuery interface and a cast.
 */

const custom = (asset: string, x = 10, y = 10): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale: 1 }) as unknown as PlacedSymbol;
const castle: PlacedSymbol = { kind: 'castle', x: 20, y: 20, scale: 1 };
const entry = (e: unknown): HistoryEntry => e as HistoryEntry;
const query = (history: ProjectHistory): AssetHistoryQuery => history as unknown as AssetHistoryQuery;

function newProject(): MapProject {
  return createMapProject({ width: 64, height: 48 });
}

const strokeEntry = (): HistoryEntry =>
  entry({
    type: 'stroke',
    patch: {
      indices: Uint32Array.of(0),
      terrainBefore: Uint8Array.of(TerrainCode.Sea),
      terrainAfter: Uint8Array.of(TerrainCode.Land),
      biomeBefore: Uint8Array.of(BiomeCode.None),
      biomeAfter: Uint8Array.of(BiomeCode.Grass),
      bounds: { minCol: 0, minRow: 0, maxCol: 0, maxRow: 0 },
    },
  });

function generateEntry(project: MapProject, extra: Record<string, unknown>): HistoryEntry {
  const before = packCells(project.terrain, project.biome);
  const terrain = project.terrain.slice();
  terrain[2] = TerrainCode.Land;
  return entry({
    type: 'generate',
    before,
    after: packCells(terrain, project.biome),
    insertIndex: 0,
    symbols: [],
    ...extra,
  });
}

describe('ProjectHistory.usesAsset', () => {
  it('is false for an empty history', () => {
    expect(query(new ProjectHistory()).usesAsset('icon-1')).toBe(false);
  });

  it('is true while a symbol-add of the icon is on the undo stack, and false for other icons', () => {
    const history = new ProjectHistory();
    history.push(entry({ type: 'symbol-add', index: 0, symbol: custom('icon-1') }));
    expect(query(history).usesAsset('icon-1')).toBe(true);
    expect(query(history).usesAsset('icon-2')).toBe(false);
  });

  it('stays true after undo, because the entry is on the redo stack, and after redo', () => {
    const project = newProject();
    const history = new ProjectHistory();
    project.symbols.push(custom('icon-1'));
    history.push(entry({ type: 'symbol-add', index: 0, symbol: custom('icon-1') }));
    history.undo(project);
    expect(history.canRedo).toBe(true);
    expect(query(history).usesAsset('icon-1')).toBe(true);
    history.redo(project);
    expect(query(history).usesAsset('icon-1')).toBe(true);
  });

  it('becomes false when a new entry clears the redo stack that held the only reference', () => {
    const project = newProject();
    const history = new ProjectHistory();
    project.symbols.push(custom('icon-1'));
    history.push(entry({ type: 'symbol-add', index: 0, symbol: custom('icon-1') }));
    history.undo(project);
    history.push(strokeEntry());
    expect(history.canRedo).toBe(false);
    expect(query(history).usesAsset('icon-1')).toBe(false);
  });

  it('is true for a symbol-delete of the icon, on the undo and on the redo stack', () => {
    const project = newProject();
    const history = new ProjectHistory();
    history.push(entry({ type: 'symbol-delete', index: 0, symbol: custom('icon-2') }));
    expect(query(history).usesAsset('icon-2')).toBe(true);
    history.undo(project);
    expect(query(history).usesAsset('icon-2')).toBe(true);
  });

  it('is false for entries that hold no symbol', () => {
    const history = new ProjectHistory();
    history.push(entry({ type: 'symbol-add', index: 0, symbol: castle }));
    history.push(entry({ type: 'symbol-move', index: 0, from: { x: 1, y: 1 }, to: { x: 2, y: 2 } }));
    history.push(strokeEntry());
    history.push(
      entry({
        type: 'path-add',
        index: 0,
        path: { kind: 'road', width: 4, points: [{ x: 1, y: 1 }, { x: 5, y: 5 }] },
      }),
    );
    history.push(
      entry({
        type: 'label-add',
        index: 0,
        label: {
          text: 'icon-1',
          x: 5,
          y: 5,
          size: 32,
          font: 'serif',
          bold: false,
          italic: false,
          color: 'ink',
          halo: true,
          letterSpacing: 0,
        },
      }),
    );
    for (const id of ['icon-1', 'castle', 'custom']) expect(query(history).usesAsset(id), id).toBe(false);
  });

  it('finds the icon in the symbols and in the removedSymbols of a generation, and nowhere else', () => {
    const project = newProject();
    const inserted = new ProjectHistory();
    inserted.push(generateEntry(project, { symbols: [custom('icon-1')] }));
    expect(query(inserted).usesAsset('icon-1')).toBe(true);

    const removed = new ProjectHistory();
    removed.push(generateEntry(project, { removedSymbols: [castle, custom('icon-2')] }));
    expect(query(removed).usesAsset('icon-2')).toBe(true);
    expect(query(removed).usesAsset('icon-1')).toBe(false);

    const plain = new ProjectHistory();
    plain.push(generateEntry(project, { symbols: [castle] }));
    expect(query(plain).usesAsset('icon-1')).toBe(false);
  });

  it('finds the icon of a removed symbol of a generation on the redo stack', () => {
    const project = newProject();
    const history = new ProjectHistory();
    project.symbols.push({ ...castle });
    history.push(generateEntry(project, { symbols: [{ ...castle }], removedSymbols: [custom('icon-3')] }));
    history.undo(project);
    expect(history.canRedo).toBe(true);
    expect(query(history).usesAsset('icon-3')).toBe(true);
  });

  it('never matches a built-in symbol by its kind', () => {
    const history = new ProjectHistory();
    history.push(entry({ type: 'symbol-add', index: 0, symbol: castle }));
    history.push(entry({ type: 'symbol-delete', index: 0, symbol: castle }));
    expect(query(history).usesAsset('castle')).toBe(false);
    expect(query(history).usesAsset('custom')).toBe(false);
  });

  it('forgets entries that the history cap pushed out', () => {
    const capped = new ProjectHistory(3);
    capped.push(entry({ type: 'symbol-add', index: 0, symbol: custom('icon-1') }));
    capped.push(strokeEntry());
    capped.push(strokeEntry());
    expect(query(capped).usesAsset('icon-1')).toBe(true);
    capped.push(strokeEntry());
    expect(capped.undoSize).toBe(3);
    expect(query(capped).usesAsset('icon-1')).toBe(false);
  });

  it('is false for ids that are not strings, empty or prototype names', () => {
    const history = new ProjectHistory();
    history.push(entry({ type: 'symbol-add', index: 0, symbol: custom('icon-1') }));
    history.push(entry({ type: 'symbol-add', index: 1, symbol: { kind: CUSTOM_SYMBOL_KIND, x: 1, y: 1, scale: 1 } }));
    for (const id of [undefined, null, 1, {}, [], '', '__proto__', 'toString', 'constructor']) {
      expect(query(history).usesAsset(id), String(id)).toBe(false);
    }
  });
});
