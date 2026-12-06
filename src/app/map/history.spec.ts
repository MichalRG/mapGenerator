import { Brush } from './brush';
import { BiomeCode, TerrainCode } from './catalog';
import { applyPatch, EditPatch, StrokeRecorder } from './history';
import { createMapProject, MapProject } from './map-project';
import { ProjectHistory } from './project-history';

const LAND: Brush = { kind: 'terrain', terrain: TerrainCode.Land };
const WATER: Brush = { kind: 'terrain', terrain: TerrainCode.Water };
const SEA: Brush = { kind: 'terrain', terrain: TerrainCode.Sea };
const FOREST: Brush = { kind: 'biome', biome: BiomeCode.Forest };
const SNOW: Brush = { kind: 'biome', biome: BiomeCode.Snow };

// 40x40 map units gives a 10x10 cell grid.
function smallProject(): MapProject {
  return createMapProject({ width: 40, height: 40 });
}

function stroke(project: MapProject, brush: Brush, indices: Iterable<number>): EditPatch {
  const recorder = new StrokeRecorder(project);
  recorder.paint(brush, indices);
  const patch = recorder.finish();
  if (!patch) {
    throw new Error('expected the stroke to change at least one cell');
  }
  return patch;
}

function snapshot(project: MapProject): { terrain: Uint8Array; biome: Uint8Array } {
  return { terrain: project.terrain.slice(), biome: project.biome.slice() };
}

function expectRastersEqual(project: MapProject, expected: { terrain: Uint8Array; biome: Uint8Array }) {
  expect(Array.from(project.terrain)).toEqual(Array.from(expected.terrain));
  expect(Array.from(project.biome)).toEqual(Array.from(expected.biome));
}

describe('StrokeRecorder.paint', () => {
  it('should apply the paint rules in place for an array of indices', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(LAND, [0, 1, 2]);
    for (const i of [0, 1, 2]) {
      expect(p.terrain[i]).toBe(TerrainCode.Land);
      expect(p.biome[i]).toBe(BiomeCode.Grass);
    }
    expect(p.terrain[3]).toBe(TerrainCode.Sea);
  });

  it('should accept a Set of indices', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(LAND, new Set([4, 5, 6]));
    expect(p.terrain[4]).toBe(TerrainCode.Land);
    expect(p.terrain[5]).toBe(TerrainCode.Land);
    expect(p.terrain[6]).toBe(TerrainCode.Land);
  });

  it('should return the inclusive rect of changed cells', () => {
    const p = smallProject();
    // idx 11 = (col 1, row 1); idx 23 = (col 3, row 2)
    const rect = new StrokeRecorder(p).paint(LAND, [11, 23]);
    expect(rect).toEqual({ minCol: 1, minRow: 1, maxCol: 3, maxRow: 2 });
  });

  it('should return null when nothing changed', () => {
    const p = smallProject();
    const recorder = new StrokeRecorder(p);
    expect(recorder.paint(SEA, [0, 1, 2])).toBeNull();
    expect(recorder.paint(FOREST, [0, 1, 2])).toBeNull();
    expect(recorder.paint(LAND, [])).toBeNull();
  });

  it('should only include changed cells in the returned rect', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(LAND, [0]);
    // cell 0 is already land, so only cell 99 (col 9, row 9) changes
    const rect = new StrokeRecorder(p).paint(LAND, [0, 99]);
    expect(rect).toEqual({ minCol: 9, minRow: 9, maxCol: 9, maxRow: 9 });
  });

  it('should ignore invalid indices without throwing', () => {
    const p = smallProject();
    const before = snapshot(p);
    const recorder = new StrokeRecorder(p);
    let rect: unknown = 'unset';
    expect(() => {
      rect = recorder.paint(LAND, [-1, 100, 1000, 1.5, NaN, Infinity]);
    }).not.toThrow();
    expect(rect).toBeNull();
    expectRastersEqual(p, before);
  });

  it('should still paint the valid indices mixed with invalid ones', () => {
    const p = smallProject();
    const rect = new StrokeRecorder(p).paint(LAND, [-1, 7, 2.5, 100]);
    expect(rect).toEqual({ minCol: 7, minRow: 0, maxCol: 7, maxRow: 0 });
    expect(p.terrain[7]).toBe(TerrainCode.Land);
  });
});

describe('StrokeRecorder.finish', () => {
  it('should return null when no cell changed', () => {
    const p = smallProject();
    const recorder = new StrokeRecorder(p);
    recorder.paint(SEA, [0, 1]);
    expect(recorder.finish()).toBeNull();
  });

  it('should return null for a biome brush that only touched water', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(WATER, [0, 1, 2]);
    const recorder = new StrokeRecorder(p);
    recorder.paint(FOREST, [0, 1, 2]);
    expect(recorder.finish()).toBeNull();
  });

  it('should return null when all indices were invalid', () => {
    const p = smallProject();
    const recorder = new StrokeRecorder(p);
    recorder.paint(LAND, [-5, 500, 0.5]);
    expect(recorder.finish()).toBeNull();
  });

  it('should return null when a cell ended at its original value', () => {
    const p = smallProject();
    const recorder = new StrokeRecorder(p);
    recorder.paint(LAND, [3]);
    recorder.paint(SEA, [3]);
    expect(p.terrain[3]).toBe(TerrainCode.Sea);
    expect(recorder.finish()).toBeNull();
  });

  it('should hold only cells whose final value differs from the original', () => {
    const p = smallProject();
    const recorder = new StrokeRecorder(p);
    recorder.paint(LAND, [3, 4, 5]);
    recorder.paint(SEA, [3]); // back to original
    const patch = recorder.finish();
    expect(patch).not.toBeNull();
    expect(Array.from(patch!.indices).sort((a, b) => a - b)).toEqual([4, 5]);
    expect(patch!.bounds).toEqual({ minCol: 4, minRow: 0, maxCol: 5, maxRow: 0 });
  });

  it('should keep before and after arrays aligned with the indices', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(LAND, [20, 21]);
    new StrokeRecorder(p).paint(FOREST, [20]);
    const recorder = new StrokeRecorder(p);
    recorder.paint(WATER, [21, 22]);
    recorder.paint(SNOW, [20]);
    const patch = recorder.finish()!;
    expect(patch.terrainBefore.length).toBe(patch.indices.length);
    expect(patch.terrainAfter.length).toBe(patch.indices.length);
    expect(patch.biomeBefore.length).toBe(patch.indices.length);
    expect(patch.biomeAfter.length).toBe(patch.indices.length);

    const byIndex = new Map<number, number[]>();
    patch.indices.forEach((idx, i) => {
      byIndex.set(idx, [
        patch.terrainBefore[i],
        patch.biomeBefore[i],
        patch.terrainAfter[i],
        patch.biomeAfter[i],
      ]);
    });
    expect(byIndex.size).toBe(3);
    expect(byIndex.get(20)).toEqual([
      TerrainCode.Land,
      BiomeCode.Forest,
      TerrainCode.Land,
      BiomeCode.Snow,
    ]);
    expect(byIndex.get(21)).toEqual([
      TerrainCode.Land,
      BiomeCode.Grass,
      TerrainCode.Water,
      BiomeCode.None,
    ]);
    expect(byIndex.get(22)).toEqual([
      TerrainCode.Sea,
      BiomeCode.None,
      TerrainCode.Water,
      BiomeCode.None,
    ]);
    // idx 20 = (col 0, row 2), idx 22 = (col 2, row 2)
    expect(patch.bounds).toEqual({ minCol: 0, minRow: 2, maxCol: 2, maxRow: 2 });
  });

  it('should list a cell painted several times once with its pre-stroke value', () => {
    const p = smallProject();
    const recorder = new StrokeRecorder(p);
    recorder.paint(LAND, [8]);
    recorder.paint(FOREST, [8]);
    recorder.paint(SNOW, [8, 8]);
    const patch = recorder.finish()!;
    expect(patch.indices.length).toBe(1);
    expect(patch.indices[0]).toBe(8);
    expect(patch.terrainBefore[0]).toBe(TerrainCode.Sea);
    expect(patch.biomeBefore[0]).toBe(BiomeCode.None);
    expect(patch.terrainAfter[0]).toBe(TerrainCode.Land);
    expect(patch.biomeAfter[0]).toBe(BiomeCode.Snow);
  });

  it('should use typed arrays in the patch', () => {
    const p = smallProject();
    const patch = stroke(p, LAND, [1]);
    expect(patch.indices).toBeInstanceOf(Uint32Array);
    expect(patch.terrainBefore).toBeInstanceOf(Uint8Array);
    expect(patch.terrainAfter).toBeInstanceOf(Uint8Array);
    expect(patch.biomeBefore).toBeInstanceOf(Uint8Array);
    expect(patch.biomeAfter).toBeInstanceOf(Uint8Array);
  });
});

describe('applyPatch', () => {
  it('should write before values on undo and after values on redo, touching only patch cells', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(LAND, [50, 51]);
    const patch = stroke(p, FOREST, [10, 11, 50]);
    // cells 10 and 11 are sea so only 50 changes (land -> forest)
    expect(Array.from(patch.indices)).toEqual([50]);
    const afterStroke = snapshot(p);

    const undoBounds = applyPatch(p, patch, 'undo');
    expect(undoBounds).toEqual(patch.bounds);
    expect(p.biome[50]).toBe(BiomeCode.Grass);
    expect(p.biome[51]).toBe(BiomeCode.Grass);
    expect(p.terrain[50]).toBe(TerrainCode.Land);

    const redoBounds = applyPatch(p, patch, 'redo');
    expect(redoBounds).toEqual(patch.bounds);
    expectRastersEqual(p, afterStroke);
  });

  it('should leave all other cells untouched', () => {
    const p = smallProject();
    new StrokeRecorder(p).paint(LAND, [0, 1, 2, 3, 90]);
    const patch = stroke(p, WATER, [1, 2]);
    const before = snapshot(p);
    applyPatch(p, patch, 'undo');
    for (let i = 0; i < p.terrain.length; i++) {
      if (i === 1 || i === 2) continue;
      expect(p.terrain[i]).toBe(before.terrain[i]);
      expect(p.biome[i]).toBe(before.biome[i]);
    }
    expect(p.terrain[1]).toBe(TerrainCode.Land);
    expect(p.biome[1]).toBe(BiomeCode.Grass);
  });
});

describe('ProjectHistory with overlapping strokes', () => {
  it('should restore the rasters byte for byte through undo-all and redo-all', () => {
    const p = smallProject();
    const h = new ProjectHistory();
    const initial = snapshot(p);

    for (const [brush, cells] of [
      [LAND, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]],
      [FOREST, [5, 6, 7, 8, 9, 10, 11]],
      [WATER, [8, 9, 10, 11, 12]],
      [SEA, [0, 1, 11]],
      [LAND, [10, 11, 20]],
    ] as const) {
      h.push({ type: 'stroke', patch: stroke(p, brush, cells) });
    }
    const final = snapshot(p);

    for (let i = 0; i < 5; i++) expect(h.undo(p)).not.toBeNull();
    expectRastersEqual(p, initial);
    expect(h.canUndo).toBe(false);

    for (let i = 0; i < 5; i++) expect(h.redo(p)).not.toBeNull();
    expectRastersEqual(p, final);
    expect(h.canRedo).toBe(false);
  });
});
