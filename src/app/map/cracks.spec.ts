import type { Brush } from './brush';
import { BiomeCode, TerrainCode } from './catalog';
import { StrokeRecorder, applyPatch } from './history';
import { prepareBucketFill } from './bucket-fill';
import { createMapProject, type MapProject } from './map-project';

type CrackedProject = MapProject & { cracks?: Uint8Array };
const crackBrush = (cracks: 0 | 1): Brush => ({ kind: 'cracks', cracks }) as unknown as Brush;
function land(wilds: number): CrackedProject {
  const p = createMapProject({ width: 32, height: 32 }) as CrackedProject;
  p.terrain.fill(TerrainCode.Land); p.biome.fill(BiomeCode.Grass);
  if (wilds) p.wilds = new Uint8Array(p.terrain.length).fill(wilds);
  return p;
}
function paint(p: MapProject, brush: Brush, indices = [0, 1]) {
  const s = new StrokeRecorder(p); s.paint(brush, indices); return s.finish();
}

describe('Independent crack cell transitions', () => {
  it('cracks compose with every Wilds code and both effects erase independently', () => {
    for (const w of [0, 1, 2, 3]) {
      const p = land(w), terrain = p.terrain.slice(), biome = p.biome.slice();
      const patch = paint(p, crackBrush(1));
      expect(p.cracks?.[0]).toBe(1);
      expect(patch).not.toBeNull();
      expect(p.terrain).toEqual(terrain); expect(p.biome).toEqual(biome);
      expect(p.wilds?.[0] ?? 0).toBe(w);
      expect(paint(p, crackBrush(1))).toBeNull();
      for (const style of [1, 2, 3, 0] as const) {
        paint(p, { kind: 'wilds', wilds: style });
        expect(p.cracks?.[0]).toBe(1); expect(p.wilds?.[0] ?? 0).toBe(style);
      }
      paint(p, { kind: 'wilds', wilds: 2 });
      paint(p, crackBrush(0));
      expect(p.cracks?.some(Boolean) ?? false).toBe(false); expect(p.wilds?.[0]).toBe(2);
      expect(paint(p, crackBrush(0))).toBeNull();
    }
  });

  it('crack patches replay exactly and terrain changes clear them atomically', () => {
    for (const terrain of [TerrainCode.Water, TerrainCode.Sea]) {
      const p = land(3), add = paint(p, crackBrush(1));
      expect(add).not.toBeNull();
      applyPatch(p, add!, 'undo'); expect(p.cracks?.[0] ?? 0).toBe(0);
      applyPatch(p, add!, 'redo'); expect(p.cracks?.[0]).toBe(1);
      paint(p, { kind: 'biome', biome: BiomeCode.Sand }); expect(p.cracks?.[0]).toBe(1);
      const remove = paint(p, { kind: 'terrain', terrain });
      expect(p.cracks?.[0] ?? 0).toBe(0);
      applyPatch(p, remove!, 'undo');
      expect(p.cracks?.[0]).toBe(1); expect(p.wilds?.[0]).toBe(3);
      expect(p.biome[0]).toBe(BiomeCode.Sand);
      applyPatch(p, remove!, 'redo'); expect(p.cracks?.[0] ?? 0).toBe(0);
    }
  });

  it('bucket terrain removal clears cracks with one reversible patch and crack fill is unsupported', () => {
    const p = land(1); p.cracks = new Uint8Array(p.terrain.length).fill(1);
    const locks = { land: false, water: false };
    expect(prepareBucketFill(p, 0, crackBrush(1), locks)).toBeNull();
    for (const terrain of [TerrainCode.Water, TerrainCode.Sea]) {
      const patch = prepareBucketFill(p, 0, { kind: 'terrain', terrain }, locks);
      expect(patch).not.toBeNull(); applyPatch(p, patch!, 'redo');
      expect(p.cracks?.some(Boolean) ?? false).toBe(false);
      applyPatch(p, patch!, 'undo'); expect(p.cracks).toEqual(new Uint8Array(p.terrain.length).fill(1));
      expect(p.wilds).toEqual(new Uint8Array(p.terrain.length).fill(1));
    }
  });
});
