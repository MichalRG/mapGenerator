import type { Brush } from './brush';
import { BiomeCode, TerrainCode } from './catalog';
import { MAX_HISTORY, StrokeRecorder, type EditPatch } from './history';
import { createMapProject, type MapProject } from './map-project';
import {
  ProjectHistory,
  packCells,
  type GenerateHistoryEffect,
  type GenerateHistoryEntry,
  type HistoryEntry,
} from './project-history';
import type { PlacedSymbol } from './symbols';

/** Builds a 'generate' entry through an unknown cast, since the union member is new. */
const gen = (e: GenerateHistoryEntry): HistoryEntry => e as unknown as HistoryEntry;

const LAND: Brush = { kind: 'terrain', terrain: TerrainCode.Land };

// 64 x 48 map units give a 16 x 12 cell grid (192 cells).
function smallProject(): MapProject {
  return createMapProject({ width: 64, height: 48 });
}

function sym(x: number, y: number, kind: PlacedSymbol['kind'] = 'mountain', scale = 1): PlacedSymbol {
  return { kind, x, y, scale };
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function undoEffect(history: ProjectHistory, project: MapProject): GenerateHistoryEffect {
  return history.undo(project) as unknown as GenerateHistoryEffect;
}

function redoEffect(history: ProjectHistory, project: MapProject): GenerateHistoryEffect {
  return history.redo(project) as unknown as GenerateHistoryEffect;
}

interface Generated {
  project: MapProject;
  history: ProjectHistory;
  entry: GenerateHistoryEntry;
  beforeTerrain: Uint8Array;
  beforeBiome: Uint8Array;
  afterTerrain: Uint8Array;
  afterBiome: Uint8Array;
  earlier: PlacedSymbol[];
  decorations: PlacedSymbol[];
}

/**
 * Mimics the store: a project holding two earlier symbols is changed in place to the generated
 * state (a few Land and Forest cells, one Water cell, decorations appended) and the entry is pushed.
 */
function generated(decorations: PlacedSymbol[], insertAt?: number): Generated {
  const project = smallProject();
  const earlier = [sym(5, 5, 'castle'), sym(20, 20, 'tower')];
  project.symbols.push(...earlier.map((s) => ({ ...s })));
  // Start from a state that is not all Sea, so undo has something visible to restore.
  project.terrain[3] = TerrainCode.Land;
  project.biome[3] = BiomeCode.Sand;
  const beforeTerrain = project.terrain.slice();
  const beforeBiome = project.biome.slice();

  const afterTerrain = new Uint8Array(project.terrain.length);
  const afterBiome = new Uint8Array(project.biome.length);
  for (let i = 10; i < 20; i++) {
    afterTerrain[i] = TerrainCode.Land;
    afterBiome[i] = i % 2 === 0 ? BiomeCode.Forest : BiomeCode.Hills;
  }
  afterTerrain[30] = TerrainCode.Water;

  const insertIndex = insertAt ?? project.symbols.length;
  project.terrain.set(afterTerrain);
  project.biome.set(afterBiome);
  project.symbols.splice(insertIndex, 0, ...decorations.map((s) => ({ ...s })));

  const entry: GenerateHistoryEntry = {
    type: 'generate',
    before: packCells(beforeTerrain, beforeBiome),
    after: packCells(afterTerrain, afterBiome),
    insertIndex,
    symbols: decorations.map((s) => ({ ...s })),
  };
  const history = new ProjectHistory();
  history.push(gen(entry));
  return { project, history, entry, beforeTerrain, beforeBiome, afterTerrain, afterBiome, earlier, decorations };
}

const D1 = sym(40, 10, 'conifer', 0.75);
const D2 = sym(50, 30, 'mountain', 1.5);

describe('packCells', () => {
  it('packs each cell as terrain shifted left by 3 or-ed with biome', () => {
    const packed = packCells(new Uint8Array([0, 1, 2, 2]), new Uint8Array([0, 0, 4, 7]));
    expect(packed).toBeInstanceOf(Uint8Array);
    expect(Array.from(packed)).toEqual([0, 8, 20, 23]);
  });

  it('returns a fresh array that does not share a buffer with its inputs', () => {
    const terrain = new Uint8Array([2, 2]);
    const biome = new Uint8Array([1, 1]);
    const packed = packCells(terrain, biome);
    packed[0] = 99;
    expect(terrain[0]).toBe(2);
    expect(biome[0]).toBe(1);
    expect(packed.buffer).not.toBe(terrain.buffer);
    expect(packed.buffer).not.toBe(biome.buffer);
    expect(packed.length).toBe(2);
  });
});

describe('ProjectHistory generate entries', () => {
  it('counts a pushed generate entry as one undo step', () => {
    const { history } = generated([D1]);
    expect(history.canUndo).toBe(true);
    expect(history.undoSize).toBe(1);
    expect(history.canRedo).toBe(false);
  });

  it('undo writes the before bytes into the existing raster arrays in place', () => {
    const g = generated([D1, D2]);
    const terrainRef = g.project.terrain;
    const biomeRef = g.project.biome;
    undoEffect(g.history, g.project);
    expect(g.project.terrain).toBe(terrainRef);
    expect(g.project.biome).toBe(biomeRef);
    expect(bytesEqual(g.project.terrain, g.beforeTerrain)).toBe(true);
    expect(bytesEqual(g.project.biome, g.beforeBiome)).toBe(true);
  });

  it('undo removes the inserted symbols and keeps the earlier ones with their values and order', () => {
    const g = generated([D1, D2]);
    expect(g.project.symbols).toHaveLength(4);
    undoEffect(g.history, g.project);
    expect(g.project.symbols).toEqual(g.earlier);
  });

  it('undo removes only the inserted symbols when they sit in the middle of the list', () => {
    const g = generated([D1, D2], 1);
    expect(g.project.symbols.map((s) => s.kind)).toEqual(['castle', 'conifer', 'mountain', 'tower']);
    undoEffect(g.history, g.project);
    expect(g.project.symbols).toEqual(g.earlier);
  });

  it('redo writes the after bytes into the existing raster arrays in place', () => {
    const g = generated([D1]);
    const terrainRef = g.project.terrain;
    const biomeRef = g.project.biome;
    undoEffect(g.history, g.project);
    redoEffect(g.history, g.project);
    expect(g.project.terrain).toBe(terrainRef);
    expect(g.project.biome).toBe(biomeRef);
    expect(bytesEqual(g.project.terrain, g.afterTerrain)).toBe(true);
    expect(bytesEqual(g.project.biome, g.afterBiome)).toBe(true);
  });

  it('redo re-inserts equal fresh symbol copies at the same indices', () => {
    const g = generated([D1, D2]);
    undoEffect(g.history, g.project);
    redoEffect(g.history, g.project);
    expect(g.project.symbols).toEqual([...g.earlier, D1, D2]);
    expect(g.project.symbols[2]).not.toBe(D1);
    expect(g.project.symbols[3]).not.toBe(D2);
    expect(g.project.symbols[2]).not.toBe(g.entry.symbols[0]);
  });

  it('redo re-inserts the symbols at the original index when it was in the middle', () => {
    const g = generated([D1, D2], 1);
    undoEffect(g.history, g.project);
    redoEffect(g.history, g.project);
    expect(g.project.symbols.map((s) => s.kind)).toEqual(['castle', 'conifer', 'mountain', 'tower']);
  });

  it('returns an effect with the full-map rect and the symbols flag true when decorations exist', () => {
    const g = generated([D1]);
    const undone = undoEffect(g.history, g.project);
    const rect = { minCol: 0, minRow: 0, maxCol: g.project.columns - 1, maxRow: g.project.rows - 1 };
    expect(undone.type).toBe('generate');
    expect(undone.rect).toEqual(rect);
    expect(undone.symbols).toBe(true);
    const redone = redoEffect(g.history, g.project);
    expect(redone.type).toBe('generate');
    expect(redone.rect).toEqual(rect);
    expect(redone.symbols).toBe(true);
  });

  it('returns the symbols flag false and leaves symbols alone when no decoration was added', () => {
    const g = generated([]);
    const undone = undoEffect(g.history, g.project);
    expect(undone.type).toBe('generate');
    expect(undone.symbols).toBe(false);
    expect(g.project.symbols).toEqual(g.earlier);
    const redone = redoEffect(g.history, g.project);
    expect(redone.symbols).toBe(false);
    expect(g.project.symbols).toEqual(g.earlier);
  });

  it('is not affected by later changes to the pushed entry', () => {
    const g = generated([D1]);
    g.entry.before[0] = 0xff;
    g.entry.after[10] = 0xff;
    g.entry.symbols[0].x = -500;
    g.entry.symbols.push(sym(1, 1, 'tower'));
    undoEffect(g.history, g.project);
    expect(bytesEqual(g.project.terrain, g.beforeTerrain)).toBe(true);
    expect(bytesEqual(g.project.biome, g.beforeBiome)).toBe(true);
    expect(g.project.symbols).toEqual(g.earlier);
    redoEffect(g.history, g.project);
    expect(bytesEqual(g.project.terrain, g.afterTerrain)).toBe(true);
    expect(bytesEqual(g.project.biome, g.afterBiome)).toBe(true);
    expect(g.project.symbols).toEqual([...g.earlier, D1]);
  });

  it('keeps a stroke before a generate as its own undo step with an unchanged region effect', () => {
    const project = smallProject();
    const recorder = new StrokeRecorder(project);
    recorder.paint(LAND, [60, 61]);
    const patch: EditPatch | null = recorder.finish();
    if (!patch) throw new Error('expected the stroke to change cells');
    const history = new ProjectHistory();
    history.push({ type: 'stroke', patch });

    const beforeTerrain = project.terrain.slice();
    const beforeBiome = project.biome.slice();
    const afterTerrain = project.terrain.slice();
    afterTerrain[100] = TerrainCode.Land;
    project.terrain.set(afterTerrain);
    history.push(
      gen({
        type: 'generate',
        before: packCells(beforeTerrain, beforeBiome),
        after: packCells(afterTerrain, project.biome),
        insertIndex: 0,
        symbols: [],
      }),
    );
    expect(history.undoSize).toBe(2);

    const first = undoEffect(history, project);
    expect(first.type).toBe('generate');
    expect(project.terrain[100]).toBe(TerrainCode.Sea);
    expect(project.terrain[60]).toBe(TerrainCode.Land);

    const second = history.undo(project);
    expect(second).toEqual({ type: 'region', rect: patch.bounds });
    expect(project.terrain[60]).toBe(TerrainCode.Sea);
    expect(history.canUndo).toBe(false);
  });

  it('clears the redo stack when a generate entry is pushed', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    history.push({ type: 'symbol-add', index: 0, symbol: sym(5, 5) });
    project.symbols.push(sym(5, 5));
    history.undo(project);
    expect(history.canRedo).toBe(true);
    const zeros = new Uint8Array(project.terrain.length);
    history.push(gen({ type: 'generate', before: zeros, after: zeros.slice(), insertIndex: 0, symbols: [] }));
    expect(history.canRedo).toBe(false);
    expect(history.redoSize).toBe(0);
  });

  it('keeps exactly MAX_HISTORY undo steps after pushing one more generate entry', () => {
    const project = smallProject();
    const history = new ProjectHistory();
    const zeros = new Uint8Array(project.terrain.length);
    for (let i = 0; i < MAX_HISTORY + 1; i++) {
      history.push(gen({ type: 'generate', before: zeros.slice(), after: zeros.slice(), insertIndex: 0, symbols: [] }));
    }
    expect(history.undoSize).toBe(MAX_HISTORY);
    let undone = 0;
    while (history.canUndo) {
      expect(history.undo(project)).not.toBeNull();
      undone++;
    }
    expect(undone).toBe(MAX_HISTORY);
    expect(history.undo(project)).toBeNull();
  });
});
