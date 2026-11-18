import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject, type MapProject } from './map-project';
import { ProjectHistory, packCells, type HistoryEntry } from './project-history';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from './symbols';

/**
 * A1 T4: undo and redo copies keep the asset reference of a custom symbol. Custom symbols are built
 * through an unknown cast, because the `asset` field is new in this slice.
 */

const custom = (asset: string, x: number, y: number, scale = 1): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale }) as unknown as PlacedSymbol;
const builtin = (x: number, y: number): PlacedSymbol => ({ kind: 'tower', x, y, scale: 1 });
const entry = (e: unknown): HistoryEntry => e as HistoryEntry;
const assetOf = (s: PlacedSymbol | undefined): unknown => (s as unknown as { asset?: unknown } | undefined)?.asset;

function newProject(): MapProject {
  return createMapProject({ width: 64, height: 48 });
}

describe('ProjectHistory with custom symbols', () => {
  it('keeps the asset through add, undo and redo, and hands out fresh copies', () => {
    const project = newProject();
    const history = new ProjectHistory();
    const placed = custom('icon-1', 20, 30, 1.5);
    project.symbols.push(placed);
    history.push(entry({ type: 'symbol-add', index: 0, symbol: placed }));

    history.undo(project);
    expect(project.symbols).toEqual([]);
    history.redo(project);
    expect(project.symbols).toEqual([custom('icon-1', 20, 30, 1.5)]);
    expect(assetOf(project.symbols[0])).toBe('icon-1');
    expect(project.symbols[0]).not.toBe(placed);

    // A later change to the pushed object never alters what the history restores.
    placed.x = 999;
    history.undo(project);
    history.redo(project);
    expect(project.symbols[0].x).toBe(20);
  });

  it('keeps the asset through delete and undo, at the same index among built-ins', () => {
    const project = newProject();
    const history = new ProjectHistory();
    const doomed = custom('icon-2', 10, 10);
    project.symbols.push(builtin(1, 1), doomed, builtin(5, 5));
    project.symbols.splice(1, 1);
    history.push(entry({ type: 'symbol-delete', index: 1, symbol: doomed }));

    history.undo(project);
    expect(project.symbols).toEqual([builtin(1, 1), custom('icon-2', 10, 10), builtin(5, 5)]);
    expect(assetOf(project.symbols[1])).toBe('icon-2');
    history.redo(project);
    expect(project.symbols).toEqual([builtin(1, 1), builtin(5, 5)]);
  });

  it('keeps the asset of removed and inserted symbols of a generation through undo and redo', () => {
    const project = newProject();
    const terrain = project.terrain.slice();
    const biome = project.biome.slice();
    const afterTerrain = terrain.slice();
    afterTerrain[5] = TerrainCode.Land;
    const afterBiome = biome.slice();
    afterBiome[5] = BiomeCode.Forest;
    project.terrain.set(afterTerrain);
    project.biome.set(afterBiome);

    const removed = [custom('icon-1', 10, 10), builtin(20, 20), custom('icon-2', 30, 30, 0.5)];
    const decoration: PlacedSymbol = { kind: 'conifer', x: 40, y: 12, scale: 1 };
    project.symbols.push({ ...decoration });
    const history = new ProjectHistory();
    history.push(
      entry({
        type: 'generate',
        before: packCells(terrain, biome),
        after: packCells(afterTerrain, afterBiome),
        insertIndex: 0,
        symbols: [{ ...decoration }],
        removedSymbols: removed,
      }),
    );

    history.undo(project);
    expect(project.symbols).toEqual([
      custom('icon-1', 10, 10),
      builtin(20, 20),
      custom('icon-2', 30, 30, 0.5),
    ]);
    expect(project.symbols.map(assetOf)).toEqual(['icon-1', undefined, 'icon-2']);
    expect(project.symbols[0]).not.toBe(removed[0]);

    history.redo(project);
    expect(project.symbols).toEqual([decoration]);
    history.undo(project);
    expect(project.symbols.map(assetOf)).toEqual(['icon-1', undefined, 'icon-2']);
  });
});
