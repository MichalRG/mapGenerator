import { TerrainCode } from './catalog';
import { paintIslandChain } from './island-chain';

function landmasses(terrain: Uint8Array, columns: number, rows: number) {
  const land = terrain.slice();
  const result = [];
  for (let start = 0; start < land.length; start++) {
    if (land[start] !== TerrainCode.Land) continue;
    const queue = [start];
    land[start] = TerrainCode.Sea;
    let edge = false;
    const visit = (cell: number) => {
      if (land[cell] !== TerrainCode.Land) return;
      land[cell] = TerrainCode.Sea;
      queue.push(cell);
    };
    for (let index = 0; index < queue.length; index++) {
      const cell = queue[index];
      const x = cell % columns;
      const y = Math.floor(cell / columns);
      if (x === 0 || x === columns - 1 || y === 0 || y === rows - 1) edge = true;
      if (x > 0) visit(cell - 1);
      if (x < columns - 1) visit(cell + 1);
      if (y > 0) visit(cell - columns);
      if (y < rows - 1) visit(cell + columns);
    }
    result.push({ size: queue.length, edge });
  }
  return result;
}

describe('island chain', () => {
  it('creates three to five large islands and five to eight small islands with optional mainland', () => {
    const columns = 400;
    const rows = 280;
    const terrain = new Uint8Array(columns * rows);
    const coastCounts = new Set<number>();
    let coveCount = 0;
    let dragonCount = 0;
    for (let seed = 0; seed < 100; seed++) {
      const { cove, dragon } = paintIslandChain(seed, terrain, columns, rows);
      if (cove) coveCount++;
      if (dragon) dragonCount++;
      const parts = landmasses(terrain, columns, rows);
      const mainland = parts.filter((part) => part.edge).length;
      const islands = parts.filter((part) => !part.edge);
      const large = islands.filter((part) => part.size >= terrain.length * 0.01).length;
      const small = islands.length - large;
      expect(large, 'large islands for seed ' + seed).toBeGreaterThanOrEqual(3);
      expect(large, 'large islands for seed ' + seed).toBeLessThanOrEqual(5);
      expect(small, 'small islands for seed ' + seed).toBeGreaterThanOrEqual(5);
      expect(small, 'small islands for seed ' + seed).toBeLessThanOrEqual(8);
      expect(mainland).toBeLessThanOrEqual(2);
      coastCounts.add(mainland);
    }
    expect(coastCounts).toEqual(new Set([0, 1, 2]));
    expect(coveCount).toBeGreaterThan(55);
    expect(coveCount).toBeLessThan(80);
    expect(dragonCount).toBeGreaterThan(18);
    expect(dragonCount).toBeLessThan(42);
  });
});
