import { TerrainCode, BiomeCode } from './catalog';
import { createMapProject, type MapProject } from './map-project';
import { buildDetailProject } from './detail-project';

type Cracked = MapProject & { cracks?: Uint8Array };
it('detail maps at 2x and 4x resample coexisting cracks only onto corresponding Land without aliasing', () => {
  const source = createMapProject({ width: 256, height: 256 }) as Cracked;
  source.terrain.fill(TerrainCode.Land); source.biome.fill(BiomeCode.Grass);
  for (let i = 0; i < source.terrain.length; i++) if (i % source.columns >= source.columns / 2) {
    source.terrain[i] = TerrainCode.Sea; source.biome[i] = BiomeCode.None;
  }
  source.cracks = source.terrain.map((t, i) => t === TerrainCode.Land ? i % 2 : 0);
  source.wilds = source.terrain.map((t, i) => t === TerrainCode.Land ? (i % 3) + 1 : 0);
  for (const scale of [2, 4] as const) for (const addCoastlineDetail of [false, true]) {
    const options = { name: 'Detail', area: { x: 64, y: 64, width: 128, height: 128 }, scale, addCoastlineDetail, seed: 5 };
    const detail = buildDetailProject(source, options) as Cracked;
    expect(detail.cracks?.length).toBe(detail.terrain.length);
    for (let row = 0; row < detail.rows; row++) for (let col = 0; col < detail.columns; col++) {
      const i = row * detail.columns + col;
      const x = options.area.x + (col + 0.5) * detail.cellSize / scale;
      const y = options.area.y + (row + 0.5) * detail.cellSize / scale;
      const si = Math.floor(y / source.cellSize) * source.columns + Math.floor(x / source.cellSize);
      expect(detail.cracks![i]).toBe(detail.terrain[i] === TerrainCode.Land ? source.cracks[si] : 0);
      expect(detail.wilds?.[i]).toBe(detail.terrain[i] === TerrainCode.Land ? source.wilds[si] : 0);
    }
    const before = source.cracks.slice(); detail.cracks!.fill(0); expect(source.cracks).toEqual(before);
  }
});
