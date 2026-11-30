import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { isLandSegment } from './land-segment';
import { CELL_SIZE, createMapProject } from './map-project';
import { MAX_PATHS, MAX_PATH_POINTS } from './paths';
import { checkGenerationResult } from '../editor/generation-result';
import { buildWorldRoads } from './world-roads';
import { settlementNameRuns } from './world-settlement-name-runs';
import {
  buildWorldSettlements,
  type WorldSettlementGrid,
} from './world-settlements';

describe('FX1 final settlement road generation', () => {
  it('FX1 generated roads use name-reduced final sites deterministically in both naming modes', () => {
    const seed = 42,
      size = { width: 512, height: 512 };
    function options(nameSettlements = true) {
      const checked = validateGenerationOptions({
        seed,
        generator: 'world',
        style: 'pangaea',
        landAmount: 0.7,
        decorate: false,
        mountains: 'none',
        rivers: 'none',
        settlements: 'many',
        roads: 'all',
        settlementStyle: 'markers',
        nameSettlements,
      });
      if (!checked.ok) throw new Error(checked.reason);
      return checked.options;
    }
    const bounds = (halfWidth: number) =>
      settlementNameRuns(seed).map((run) => ({
        ...run,
        left: -halfWidth,
        right: halfWidth,
        top: -28,
        bottom: 28,
      }));
    const tight = generateLandmass(options(), size, bounds(1));
    const measured = bounds(150);
    const named = generateLandmass(options(), size, measured);
    expect(
      named.settlementCount,
      'retain a nontrivial reduced road layout',
    ).toBeGreaterThanOrEqual(2);
    expect(named.settlementCount!).toBeLessThan(tight.settlementCount!);
    expect(named.settlementCount!).toBeLessThanOrEqual(
      Math.floor(size.height / (measured[0].bottom - measured[0].top)),
    );
    expect(named.labels).toHaveLength(named.settlementCount!);
    expect(generateLandmass(options(), size, measured)).toEqual(named);
    const unnamed = generateLandmass(options(false), size, measured);
    expect(unnamed.symbols).toEqual(named.symbols);
    expect(unnamed.paths).toEqual(named.paths);
    expect(unnamed.roadLinks).toEqual(named.roadLinks);
    expect(unnamed.labels ?? []).toEqual([]);
    const checked = checkGenerationResult(named, createMapProject(size));
    expect(
      checked,
      'final named sites and their road network survive strict delivery validation',
    ).not.toBeNull();
    expect(named.paths?.some((p) => p.kind === 'road')).toBe(true);
    expect(named.roadLinks?.length).toBeGreaterThan(0);
    const sites = named.symbols.slice(0, named.settlementCount);
    for (const link of named.roadLinks ?? []) {
      const first = link.legs[0],
        last = link.legs.at(-1)!;
      const roads = named.paths!.filter((p) => p.kind === 'road');
      expect(roads[first.pathIndex].points[first.startVertex]).toEqual({
        x: sites[link.fromSettlement].x,
        y: sites[link.fromSettlement].y,
      });
      expect(roads[last.pathIndex].points[last.endVertex]).toEqual({
        x: sites[link.toSettlement].x,
        y: sites[link.toSettlement].y,
      });
    }
    const impossible = generateLandmass(options(), size, bounds(size.width));
    expect(impossible.symbols).toEqual([]);
    expect(impossible.labels ?? []).toEqual([]);
    expect(impossible.paths ?? []).toEqual([]);
    expect(generateLandmass(options(false), size, bounds(size.width))).toEqual(
      impossible,
    );
  }, 60000);

  it('FX1 real generated networks admit only complete final-site links within path room', () => {
    const width = 512,
      height = 512,
      columns = width / CELL_SIZE,
      rows = height / CELL_SIZE;
    const grid: WorldSettlementGrid = {
      width,
      height,
      columns,
      rows,
      cellSize: CELL_SIZE,
      terrain: new Uint8Array(columns * rows).fill(TerrainCode.Land),
      biome: new Uint8Array(columns * rows).fill(BiomeCode.Grass),
      elevation: new Uint16Array(columns * rows).fill(16000),
      wetness: new Uint16Array(columns * rows).fill(800),
      temperature: new Uint16Array(columns * rows).fill(500),
      beachLevel: 20000,
      rivers: [],
      riverCells: new Uint8Array(columns * rows),
    };
    const sites = buildWorldSettlements(42, grid, 'some');
    const full = buildWorldRoads(grid, sites, 'all', MAX_PATHS, 42);
    expect(full.paths.length).toBeGreaterThan(1);
    for (const room of [0, 1, full.paths.length]) {
      const result = buildWorldRoads(grid, sites, 'all', room, 42);
      const used = result.paths.map(
        (path) => new Uint8Array(path.points.length - 1),
      );
      expect(result.paths.length).toBeLessThanOrEqual(room);
      expect(buildWorldRoads(grid, sites, 'all', room, 42)).toEqual(result);
      if (room === 0) expect(result.paths).toEqual([]);
      if (room === full.paths.length)
        expect(result.roadCapacityOmitted ?? false).toBe(false);
      for (const link of result.roadLinks ?? []) {
        let previous = {
          x: sites[link.fromSettlement].x,
          y: sites[link.fromSettlement].y,
        };
        for (const leg of link.legs) {
          const path = result.paths[leg.pathIndex];
          expect(path.points[leg.startVertex]).toEqual(previous);
          used[leg.pathIndex].fill(
            1,
            Math.min(leg.startVertex, leg.endVertex),
            Math.max(leg.startVertex, leg.endVertex),
          );
          previous = path.points[leg.endVertex];
        }
        expect(previous).toEqual({
          x: sites[link.toSettlement].x,
          y: sites[link.toSettlement].y,
        });
      }
      for (const [i, path] of result.paths.entries()) {
        expect(
          used[i].every((edge) => edge === 1),
          'no unreferenced road spans survive admission',
        ).toBe(true);
        expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
        for (let j = 1; j < path.points.length; j++)
          expect(isLandSegment(grid, path.points[j - 1], path.points[j])).toBe(
            true,
          );
      }
    }
  }, 60000);
});
