import { BiomeCode, TerrainCode } from '../map/catalog';
import { rasterizeSegment, type BrushShape } from '../map/brush';
import { createMapProject, type MapProject } from '../map/map-project';
import { EditorStore } from './editor-store';

type CrackedProject = MapProject & { cracks?: Uint8Array };
type CrackControls = { wildsEffect(): 'wilds' | 'cracks'; setWildsEffect(input: unknown): void };
function controls(s: EditorStore): CrackControls {
  const c = s as unknown as CrackControls;
  expect(typeof c.setWildsEffect, 'independent Wilds Effect control').toBe('function'); return c;
}
function editor(): EditorStore {
  const p = createMapProject({ width: 128, height: 128 });
  p.terrain.fill(TerrainCode.Land); p.biome.fill(BiomeCode.Grass);
  p.terrain[p.terrain.length - 1] = TerrainCode.Water;
  p.biome[p.biome.length - 1] = BiomeCode.None;
  p.wilds = new Uint8Array(p.terrain.length).fill(2); p.wilds[p.wilds.length - 1] = 0;
  const s = new EditorStore(); s.loadProject(p); s.selectTool('wilds'); return s;
}
const cracks = (s: EditorStore) => (s.project as CrackedProject).cracks;
function stroke(s: EditorStore, point = { x: 64, y: 64 }) { s.beginStroke(point); s.endStroke(); }

it('crack strokes honor every shape size map bounds Land locks and invalid coordinates', () => {
  for (const shape of ['hard', 'soft', 'rough'] as BrushShape[]) {
    const s = editor(), c = controls(s); c.setWildsEffect('cracks'); s.setBrushShape(shape); s.setBrushRadius(24);
    const point = { x: 126, y: 126 };
    const expected = new Set(rasterizeSegment(s.project, point, point, s.brushRadius(), shape)
      .filter(i => s.project.terrain[i] === TerrainCode.Land));
    expect(expected.size).toBeGreaterThan(0);
    stroke(s, point);
    expect(cracks(s)).toBeDefined();
    expect(Array.from(cracks(s)!, (v, i) => v ? i : -1).filter(i => i >= 0)).toEqual([...expected]);
    s.undo(); expect(s.canUndo()).toBe(false);
    const revision = s.documentRevision();
    for (const p of [{ x: NaN, y: 0 }, { x: 0, y: Infinity }]) stroke(s, p);
    expect(s.documentRevision()).toBe(revision); expect(s.canUndo()).toBe(false);
    s.setLayerLocked('land', true); stroke(s); expect(s.canUndo()).toBe(false);
    expect(cracks(s)?.some(Boolean) ?? false).toBe(false);
  }
});

it('stroke captures effect mode size and shape and replays coexisting effects in one undo step', () => {
  const s = editor(), c = controls(s); c.setWildsEffect('cracks'); s.setBrushRadius(8); s.setBrushShape('hard');
  const from = { x: 24, y: 24 }, to = { x: 88, y: 24 };
  const expected = new Set(rasterizeSegment(s.project, from, to, s.brushRadius(), 'hard'));
  const wilds = s.project.wilds!.slice();
  s.beginStroke(from); c.setWildsEffect('wilds'); s.setWildsMode('erase'); s.setBrushRadius(48); s.setBrushShape('rough');
  s.extendStroke(to); s.endStroke();
  expect(cracks(s)).toBeDefined();
  expect(Array.from(cracks(s)!, (v, i) => v ? i : -1).filter(i => i >= 0)).toEqual([...expected]);
  expect(s.project.wilds).toEqual(wilds);
  const added = cracks(s)!.slice();
  s.undo(); expect(cracks(s)?.some(Boolean) ?? false).toBe(false); expect(s.canUndo()).toBe(false);
  s.redo(); expect(cracks(s)).toEqual(added); expect(s.project.wilds).toEqual(wilds);
  c.setWildsEffect('cracks'); s.setWildsMode('add'); s.setBrushRadius(8); s.setBrushShape('hard');
  s.beginStroke(from); s.extendStroke(to); s.endStroke(); s.undo(); expect(s.canUndo()).toBe(false);
  s.redo(); s.setWildsMode('erase'); s.beginStroke(from); s.extendStroke(to); s.endStroke();
  expect(cracks(s)?.some(Boolean) ?? false).toBe(false); expect(s.project.wilds).toEqual(wilds);
  s.undo(); expect(cracks(s)).toEqual(added); s.redo();
  stroke(s, from); s.undo(); expect(cracks(s)).toEqual(added);
});

it('Land biome edits preserve cracks while New clears their document state', () => {
  const s = editor(), c = controls(s); c.setWildsEffect('cracks'); stroke(s);
  const before = cracks(s)!.slice();
  s.selectTool('sand'); stroke(s); expect(cracks(s)).toEqual(before);
  s.newProject({ width: 128, height: 128 }); expect(cracks(s)).toBeUndefined(); expect(s.canUndo()).toBe(false);
});

it('terrain strokes and bucket fills clear cracks in one store undo step', () => {
  for (const tool of ['sea', 'water'] as const) for (const method of ['brush', 'bucket'] as const) {
    const s = editor(), c = controls(s); c.setWildsEffect('cracks'); s.setBrushRadius(24); stroke(s);
    const before = cracks(s)!.slice(), wilds = s.project.wilds!.slice(), terrain = s.project.terrain.slice(), biome = s.project.biome.slice();
    s.selectTool(tool); s.setPaintMode(method);
    if (method === 'bucket') s.fillAt({ x: 64, y: 64 }); else stroke(s);
    const after = cracks(s)?.slice();
    expect(cracks(s)?.some((v, i) => v !== 0 && s.project.terrain[i] !== TerrainCode.Land) ?? false).toBe(false);
    expect(after).not.toEqual(before);
    s.undo(); expect(cracks(s)).toEqual(before); expect(s.project.wilds).toEqual(wilds);
    expect(s.project.terrain).toEqual(terrain); expect(s.project.biome).toEqual(biome);
    s.redo(); expect(cracks(s)).toEqual(after);
  }
});
