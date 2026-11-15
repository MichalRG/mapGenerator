import type { Brush } from './brush';
import { BiomeCode, TerrainCode } from './catalog';
import { MAX_HISTORY, StrokeRecorder, type EditPatch } from './history';
import { createMapProject, type MapProject } from './map-project';
import { ProjectHistory, type HistoryEntry } from './project-history';
import type { PlacedSymbol } from './symbols';

const LAND: Brush = { kind: 'terrain', terrain: TerrainCode.Land };

// 40x40 map units gives a 10x10 cell grid.
function smallProject(): MapProject {
  return createMapProject({ width: 40, height: 40 });
}

function sym(x: number, y: number, kind: PlacedSymbol['kind'] = 'mountain', scale = 1): PlacedSymbol {
  return { kind, x, y, scale };
}

/** Paints Land on the cells (so the project already reflects the stroke) and returns its patch. */
function stroke(project: MapProject, indices: number[]): EditPatch {
  const recorder = new StrokeRecorder(project);
  recorder.paint(LAND, indices);
  const patch = recorder.finish();
  if (!patch) throw new Error('expected the stroke to change at least one cell');
  return patch;
}

function strokeEntry(patch: EditPatch): HistoryEntry {
  return { type: 'stroke', patch };
}

function isLand(project: MapProject, index: number): boolean {
  return project.terrain[index] === TerrainCode.Land;
}

describe('ProjectHistory basics', () => {
  it('starts empty with nothing to undo or redo', () => {
    const history = new ProjectHistory();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
    expect(history.undoSize).toBe(0);
    expect(history.redoSize).toBe(0);
  });

  it('returns null from undo and redo when the stacks are empty', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    expect(history.undo(project)).toBeNull();
    expect(history.redo(project)).toBeNull();
    expect(project.symbols).toEqual([]);
  });

  it('counts pushed entries and moves them between the stacks on undo and redo', () => {
    const project = smallProject();
    project.symbols.push(sym(10, 10), sym(20, 20));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 0, symbol: sym(10, 10) });
    history.push({ type: 'symbol-add', index: 1, symbol: sym(20, 20) });
    expect(history.undoSize).toBe(2);
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);

    history.undo(project);
    expect(history.undoSize).toBe(1);
    expect(history.redoSize).toBe(1);
    expect(history.canRedo).toBe(true);

    history.redo(project);
    expect(history.undoSize).toBe(2);
    expect(history.redoSize).toBe(0);
    expect(history.canRedo).toBe(false);
  });

  it('clears the redo stack when a new entry is pushed', () => {
    const project = smallProject();
    project.symbols.push(sym(10, 10));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 0, symbol: sym(10, 10) });
    history.undo(project);
    expect(history.canRedo).toBe(true);

    history.push({ type: 'symbol-add', index: 0, symbol: sym(30, 30) });
    expect(history.canRedo).toBe(false);
    expect(history.redoSize).toBe(0);
    expect(history.redo(project)).toBeNull();
  });
});

describe('ProjectHistory cap', () => {
  it('keeps at most MAX_HISTORY (100) entries and drops the oldest', () => {
    expect(MAX_HISTORY).toBe(100);
    const project = smallProject();
    const history = new ProjectHistory();
    for (let i = 0; i < 101; i++) {
      project.symbols.push(sym(i % 40, 5));
      history.push({ type: 'symbol-add', index: i, symbol: sym(i % 40, 5) });
    }
    expect(history.undoSize).toBe(100);

    for (let i = 0; i < 100; i++) {
      expect(history.undo(project)).toEqual({ type: 'symbols' });
    }
    // The very first entry was dropped, so its symbol is still there and a further undo does nothing.
    expect(history.undo(project)).toBeNull();
    expect(history.canUndo).toBe(false);
    expect(project.symbols.length).toBe(1);
  });

  it('counts stroke and symbol entries together toward the cap', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const patch = stroke(project, [0, 1]);
    for (let i = 0; i < 60; i++) history.push(strokeEntry(patch));
    for (let i = 0; i < 60; i++) {
      history.push({ type: 'symbol-add', index: i, symbol: sym(i % 40, 8) });
    }
    expect(history.undoSize).toBe(100);
  });

  it('honours a smaller cap given to the constructor and drops the oldest entries', () => {
    const project = smallProject();
    project.symbols.push(sym(1, 1), sym(2, 2), sym(3, 3));
    const history = new ProjectHistory(2);
    history.push({ type: 'symbol-add', index: 0, symbol: sym(1, 1) });
    history.push({ type: 'symbol-add', index: 1, symbol: sym(2, 2) });
    history.push({ type: 'symbol-add', index: 2, symbol: sym(3, 3) });
    expect(history.undoSize).toBe(2);

    history.undo(project);
    history.undo(project);
    expect(history.undo(project)).toBeNull();
    expect(project.symbols).toEqual([sym(1, 1)]);
  });

  it('keeps at least one entry when the cap is below 1', () => {
    const project = smallProject();
    const history = new ProjectHistory(0);
    history.push({ type: 'symbol-add', index: 0, symbol: sym(1, 1) });
    history.push({ type: 'symbol-add', index: 1, symbol: sym(2, 2) });
    expect(history.undoSize).toBe(1);
    expect(history.undo(project)).toEqual({ type: 'symbols' });
  });

  it('falls back to the default cap for a non-finite constructor argument', () => {
    const history = new ProjectHistory(Number.NaN);
    for (let i = 0; i < 101; i++) {
      history.push({ type: 'symbol-add', index: i, symbol: sym(i % 40, 5) });
    }
    expect(history.undoSize).toBe(100);
  });
});

describe('ProjectHistory stroke entries', () => {
  it('undoes and redoes a stroke and returns a region effect with the patch bounds', () => {
    const project = smallProject();
    const patch = stroke(project, [0, 1, 11]);
    const history = new ProjectHistory();
    history.push(strokeEntry(patch));
    expect(isLand(project, 0)).toBe(true);

    const undone = history.undo(project);
    expect(undone).toEqual({ type: 'region', rect: patch.bounds });
    expect(isLand(project, 0)).toBe(false);
    expect(isLand(project, 1)).toBe(false);
    expect(isLand(project, 11)).toBe(false);
    expect(project.biome[0]).toBe(BiomeCode.None);

    const redone = history.redo(project);
    expect(redone).toEqual({ type: 'region', rect: patch.bounds });
    expect(isLand(project, 0)).toBe(true);
    expect(isLand(project, 11)).toBe(true);
    expect(project.biome[0]).toBe(BiomeCode.Grass);
  });

  it('does not touch project.symbols when a stroke is undone or redone', () => {
    const project = smallProject();
    project.symbols.push(sym(5, 5));
    const patch = stroke(project, [3]);
    const history = new ProjectHistory();
    history.push(strokeEntry(patch));
    history.undo(project);
    history.redo(project);
    expect(project.symbols).toEqual([sym(5, 5)]);
  });
});

describe('ProjectHistory symbol-add entries', () => {
  it('undo removes the symbol at its index and redo inserts an equal fresh copy', () => {
    const project = smallProject();
    const a = sym(5, 5, 'castle', 1.5);
    const b = sym(15, 15, 'tower', 2);
    const c = sym(25, 25, 'camp', 0.5);
    project.symbols.push(a, b, c);
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 1, symbol: b });

    expect(history.undo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([sym(5, 5, 'castle', 1.5), sym(25, 25, 'camp', 0.5)]);

    expect(history.redo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([
      sym(5, 5, 'castle', 1.5),
      sym(15, 15, 'tower', 2),
      sym(25, 25, 'camp', 0.5),
    ]);
    expect(project.symbols[1]).not.toBe(b);
  });

  it('does not touch the rasters', () => {
    const project = smallProject();
    const patch = stroke(project, [0, 1]);
    const terrain = project.terrain.slice();
    const biome = project.biome.slice();
    project.symbols.push(sym(5, 5));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 0, symbol: sym(5, 5) });
    expect(patch.indices.length).toBe(2);
    history.undo(project);
    history.redo(project);
    expect(Array.from(project.terrain)).toEqual(Array.from(terrain));
    expect(Array.from(project.biome)).toEqual(Array.from(biome));
  });
});

describe('ProjectHistory symbol-move entries', () => {
  it('undo restores the original position and redo the final one, keeping the other fields', () => {
    const project = smallProject();
    project.symbols.push(sym(30, 30, 'ruins', 1.25));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-move', index: 0, from: { x: 10, y: 12 }, to: { x: 30, y: 30 } });

    expect(history.undo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols[0]).toEqual(sym(10, 12, 'ruins', 1.25));

    expect(history.redo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols[0]).toEqual(sym(30, 30, 'ruins', 1.25));
  });

  it('moves only the symbol at the entry index', () => {
    const project = smallProject();
    project.symbols.push(sym(1, 1), sym(30, 30), sym(3, 3));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-move', index: 1, from: { x: 10, y: 10 }, to: { x: 30, y: 30 } });
    history.undo(project);
    expect(project.symbols).toEqual([sym(1, 1), sym(10, 10), sym(3, 3)]);
  });
});

describe('ProjectHistory symbol-delete entries', () => {
  it('undo reinserts the symbol at its index and redo removes it again', () => {
    const project = smallProject();
    const deleted = sym(15, 15, 'city', 2);
    project.symbols.push(sym(5, 5), sym(25, 25));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-delete', index: 1, symbol: deleted });

    expect(history.undo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([sym(5, 5), sym(15, 15, 'city', 2), sym(25, 25)]);

    expect(history.redo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([sym(5, 5), sym(25, 25)]);
  });

  it('can reinsert at the very end of the list', () => {
    const project = smallProject();
    project.symbols.push(sym(5, 5));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-delete', index: 1, symbol: sym(9, 9, 'village') });
    history.undo(project);
    expect(project.symbols).toEqual([sym(5, 5), sym(9, 9, 'village')]);
  });
});

describe('ProjectHistory copies and fresh objects', () => {
  it('is not affected by mutating the symbol object passed to push', () => {
    const project = smallProject();
    const pushed = sym(10, 10, 'castle', 1.5);
    project.symbols.push({ ...pushed });
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 0, symbol: pushed });
    pushed.x = 999;
    pushed.kind = 'camp';
    pushed.scale = 4;

    history.undo(project);
    history.redo(project);
    expect(project.symbols).toEqual([sym(10, 10, 'castle', 1.5)]);
  });

  it('is not affected by mutating the symbol of a delete entry after push', () => {
    const project = smallProject();
    const deleted = sym(10, 10, 'castle', 1.5);
    const history = new ProjectHistory();
    history.push({ type: 'symbol-delete', index: 0, symbol: deleted });
    deleted.x = 999;
    deleted.y = 999;
    deleted.scale = 0.25;

    history.undo(project);
    expect(project.symbols).toEqual([sym(10, 10, 'castle', 1.5)]);
  });

  it('is not affected by mutating the from and to points of a move entry after push', () => {
    const project = smallProject();
    project.symbols.push(sym(30, 30));
    const from = { x: 10, y: 10 };
    const to = { x: 30, y: 30 };
    const history = new ProjectHistory();
    history.push({ type: 'symbol-move', index: 0, from, to });
    from.x = -500;
    to.y = 777;

    history.undo(project);
    expect(project.symbols[0]).toEqual(sym(10, 10));
    history.redo(project);
    expect(project.symbols[0]).toEqual(sym(30, 30));
  });

  it('is not affected by mutating a symbol of project.symbols after the entry was pushed', () => {
    const project = smallProject();
    const live = sym(10, 10, 'tower', 1);
    project.symbols.push(live);
    const history = new ProjectHistory();
    history.push({ type: 'symbol-delete', index: 0, symbol: { ...live } });
    project.symbols.splice(0, 1);
    live.x = 500;

    history.undo(project);
    expect(project.symbols).toEqual([sym(10, 10, 'tower', 1)]);
  });

  it('inserts a new object every time a symbol is reinserted', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    history.push({ type: 'symbol-delete', index: 0, symbol: sym(10, 10, 'castle') });

    history.undo(project);
    const first = project.symbols[0];
    first.x = 123;
    history.redo(project);
    expect(project.symbols.length).toBe(0);
    history.undo(project);
    const second = project.symbols[0];
    expect(second).not.toBe(first);
    expect(second).toEqual(sym(10, 10, 'castle'));
  });

  it('inserts a new object on every redo of a symbol-add entry', () => {
    const project = smallProject();
    project.symbols.push(sym(10, 10));
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 0, symbol: sym(10, 10) });

    history.undo(project);
    history.redo(project);
    const first = project.symbols[0];
    first.y = 321;
    history.undo(project);
    history.redo(project);
    const second = project.symbols[0];
    expect(second).not.toBe(first);
    expect(second).toEqual(sym(10, 10));
  });
});

describe('ProjectHistory mixed entries', () => {
  it('undoes in strict reverse order and redoes in strict forward order across strokes and symbols', () => {
    const project = smallProject();
    const history = new ProjectHistory();

    const patchA = stroke(project, [0, 1]);
    history.push(strokeEntry(patchA));

    const placed = sym(20, 20, 'castle');
    project.symbols.push(placed);
    history.push({ type: 'symbol-add', index: 0, symbol: placed });

    const patchB = stroke(project, [50, 51]);
    history.push(strokeEntry(patchB));

    // Three undos revert B, then the symbol, then A.
    expect(history.undo(project)).toEqual({ type: 'region', rect: patchB.bounds });
    expect(isLand(project, 50)).toBe(false);
    expect(project.symbols.length).toBe(1);
    expect(isLand(project, 0)).toBe(true);

    expect(history.undo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols.length).toBe(0);
    expect(isLand(project, 0)).toBe(true);

    expect(history.undo(project)).toEqual({ type: 'region', rect: patchA.bounds });
    expect(isLand(project, 0)).toBe(false);
    expect(history.undo(project)).toBeNull();

    // Three redos reapply A, then the symbol, then B.
    expect(history.redo(project)).toEqual({ type: 'region', rect: patchA.bounds });
    expect(isLand(project, 0)).toBe(true);
    expect(project.symbols.length).toBe(0);
    expect(isLand(project, 50)).toBe(false);

    expect(history.redo(project)).toEqual({ type: 'symbols' });
    expect(project.symbols).toEqual([sym(20, 20, 'castle')]);
    expect(isLand(project, 50)).toBe(false);

    expect(history.redo(project)).toEqual({ type: 'region', rect: patchB.bounds });
    expect(isLand(project, 50)).toBe(true);
    expect(history.redo(project)).toBeNull();
  });

  it('reverses a place, a move and a delete of the same symbol in order', () => {
    const project = smallProject();
    const history = new ProjectHistory();

    project.symbols.push(sym(10, 10, 'ship'));
    history.push({ type: 'symbol-add', index: 0, symbol: sym(10, 10, 'ship') });
    project.symbols[0].x = 30;
    history.push({ type: 'symbol-move', index: 0, from: { x: 10, y: 10 }, to: { x: 30, y: 10 } });
    const removed = project.symbols.splice(0, 1)[0];
    history.push({ type: 'symbol-delete', index: 0, symbol: removed });
    expect(project.symbols).toEqual([]);

    history.undo(project);
    expect(project.symbols).toEqual([sym(30, 10, 'ship')]);
    history.undo(project);
    expect(project.symbols).toEqual([sym(10, 10, 'ship')]);
    history.undo(project);
    expect(project.symbols).toEqual([]);

    history.redo(project);
    expect(project.symbols).toEqual([sym(10, 10, 'ship')]);
    history.redo(project);
    expect(project.symbols).toEqual([sym(30, 10, 'ship')]);
    history.redo(project);
    expect(project.symbols).toEqual([]);
  });
});
