import { TerrainCode, BiomeCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { ProjectHistory } from '../map/project-history';
import { EditorStore, type MapGeneration } from './editor-store';
import type { GenerationClient } from './generation-client';

type Cracked = MapProject & { cracks?: Uint8Array };
it('regeneration preserves surviving cracks replaces Wilds clears submerged cracks and replays exactly', async () => {
  const p = Object.assign(createMapProject({ width: 64, height: 48 }), { cracks: new Uint8Array(0) });
  p.terrain.fill(TerrainCode.Land); p.biome.fill(BiomeCode.Grass);
  p.cracks = new Uint8Array(p.terrain.length).fill(1); p.wilds = new Uint8Array(p.terrain.length).fill(3);
  const s = new EditorStore(); s.loadProject(p);
  let resolve!: (v: unknown) => void;
  const gen = s as unknown as MapGeneration;
  gen.setGenerationClient({ generate: () => new Promise(r => { resolve = r; }), dispose() {} } as unknown as GenerationClient);
  const pending = gen.generateMap({ seed: 1, style: 'islands', landAmount: 0.4, decorate: false, wilds: 'light' });
  for (let i = 0; i < 30 && !resolve; i++) await Promise.resolve();
  expect(typeof resolve).toBe('function');
  const terrain = p.terrain.slice(), biome = p.biome.slice(); terrain[0] = TerrainCode.Sea; biome[0] = BiomeCode.None;
  const wilds = new Uint8Array(p.terrain.length).fill(2); wilds[0] = 0;
  resolve({ columns: p.columns, rows: p.rows, terrain, biome, wilds, symbols: [] });
  expect(await pending).toBe('applied');
  const after = (s.project as Cracked).cracks;
  expect(after?.[0] ?? 0).toBe(0); expect(after?.[1]).toBe(1); expect(s.project.wilds).toEqual(wilds);
  s.undo(); expect((s.project as Cracked).cracks).toEqual(new Uint8Array(p.terrain.length).fill(1));
  expect(s.project.wilds).toEqual(new Uint8Array(p.terrain.length).fill(3)); expect(s.canUndo()).toBe(false);
  s.redo(); expect((s.project as Cracked).cracks?.[0] ?? 0).toBe(0); expect((s.project as Cracked).cracks?.[1]).toBe(1);
  const beforeCracks = (s.project as Cracked).cracks!.slice(), beforeWilds = s.project.wilds!.slice();
  const revision = s.documentRevision();
  const noop = gen.generateMap({ seed: 1, style: 'islands', landAmount: 0.4, decorate: false, wilds: 'light' });
  for (let i = 0; i < 30; i++) await Promise.resolve();
  resolve({ columns: p.columns, rows: p.rows, terrain: terrain.slice(), biome: biome.slice(), wilds: wilds.slice(), symbols: [] });
  expect(await noop).toBe('applied'); expect(s.documentRevision()).toBe(revision);
  expect((s.project as Cracked).cracks).toEqual(beforeCracks);
  const push = vi.spyOn(ProjectHistory.prototype, 'push').mockImplementationOnce(() => { throw new Error('forced history failure'); });
  try {
    const failed = gen.generateMap({ seed: 2, style: 'islands', landAmount: 0.4, decorate: false, wilds: 'light' });
    for (let i = 0; i < 30; i++) await Promise.resolve();
    const flooded = terrain.slice(), floodedBiome = biome.slice(); flooded[1] = TerrainCode.Water; floodedBiome[1] = BiomeCode.None;
    const floodedWilds = wilds.slice(); floodedWilds[1] = 0;
    resolve({ columns: p.columns, rows: p.rows, terrain: flooded, biome: floodedBiome, wilds: floodedWilds, symbols: [] });
    expect(await failed).toBe('failed');
    expect((s.project as Cracked).cracks).toEqual(beforeCracks); expect(s.project.wilds).toEqual(beforeWilds);
    expect(s.project.terrain).toEqual(terrain); expect(s.documentRevision()).toBe(revision);
    s.undo(); expect(s.canUndo()).toBe(false); expect((s.project as Cracked).cracks?.[0]).toBe(1);
  } finally { push.mockRestore(); }
});
