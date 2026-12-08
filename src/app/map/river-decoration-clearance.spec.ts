import { lakeDecorationClearance, riverDecorationClearance } from './land-decoration-clearance';
import { distanceToSegment } from './coordinates';
import { generateLandmass } from './landmass';
import { SYMBOL_DESIGN_SIZE } from './symbols';
import { TerrainCode } from './catalog';
import { CELL_SIZE } from './map-project';

it('rejects a wide river stroke overlapping a symbol between river control points', () => {
  const clears = riverDecorationClearance([{ kind: 'river', geometry: 'linear', width: 16,
    points: [{ x: 8, y: 64 }, { x: 230, y: 64 }] }]);
  expect(clears({ x: 120, y: 86, scale: 0.5 })).toBe(false);
  expect(clears({ x: 120, y: 100, scale: 0.5 })).toBe(true);
  expect(clears({ x: 120, y: 100, scale: 1 })).toBe(false);
});

it('rejects a land-centered symbol that overhangs a lake and allows a smaller one clear of the shore', () => {
  const terrain = new Uint8Array(32 * 32).fill(TerrainCode.Land);
  terrain[16 * 32 + 16] = TerrainCode.Water;
  const clears = lakeDecorationClearance(terrain, 32, 32);
  expect(clears({ x: 43, y: 66, scale: 0.6 })).toBe(false);
  expect(clears({ x: 43, y: 66, scale: 0.35 })).toBe(true);
});

it('keeps generated trees and green hills clear of the actual river courses', () => {
  const map = generateLandmass({
    seed: 73, generator: 'world', style: 'continents', landAmount: 0.6, decorate: true,
    rivers: 'many', lakes: 'some', terrainRelief: true, settlements: 'none',
  }, { width: 1024, height: 768 });
  const rivers = map.paths?.filter((path) => path.kind === 'river') ?? [];
  expect(rivers.length).toBeGreaterThan(0);
  expect(map.symbols.some(({ kind }) => ['hill-pair', 'hill-range'].includes(kind))).toBe(true);
  expect(map.symbols.some(({ kind }) => ['conifer', 'deciduous'].includes(kind))).toBe(true);
  const lakeCells: number[] = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] === TerrainCode.Water) lakeCells.push(i);
  }
  expect(lakeCells.length).toBeGreaterThan(0);
  for (const symbol of map.symbols) {
    if (map.terrain[Math.floor(symbol.y / CELL_SIZE) * map.columns + Math.floor(symbol.x / CELL_SIZE)] !== TerrainCode.Land) continue;
    const radius = SYMBOL_DESIGN_SIZE * symbol.scale / Math.sqrt(2);
    const overlaps = rivers.some(({ points, width }) => points.some((point, i) =>
      i > 0 && distanceToSegment(symbol, points[i - 1], point) < radius + width / 2));
    expect(overlaps, `${symbol.kind} at ${symbol.x}, ${symbol.y}`).toBe(false);
    expect(lakeCells.some((cell) => {
      const x = (cell % map.columns) * CELL_SIZE, y = Math.floor(cell / map.columns) * CELL_SIZE;
      const dx = Math.max(x - symbol.x, 0, symbol.x - x - CELL_SIZE);
      const dy = Math.max(y - symbol.y, 0, symbol.y - y - CELL_SIZE);
      return dx * dx + dy * dy < radius * radius;
    }), `${symbol.kind} overhanging a lake`).toBe(false);
  }
});
