/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { buildRiverBand, buildRiverEstuaryBand } from './path-geometry';
import type { GeneratedRiver } from './paths';

interface SettlementGrid {
  width: number;
  height: number;
  columns: number;
  rows: number;
  cellSize: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  elevation: Uint16Array;
  wetness: Uint16Array;
  temperature: Uint16Array;
  beachLevel: number;
  rivers: GeneratedRiver[];
  riverCells: Uint8Array;
}
interface Site extends Point {
  tier: 'capital' | 'large' | 'medium' | 'small';
  coastal: boolean;
}
type Build = (
  seed: number,
  grid: SettlementGrid,
  density: 'none' | 'few' | 'some' | 'many',
) => Site[];

function builder(): Build {
  const path = resolve('src/app/map/world-settlements.ts');
  expect(
    existsSync(path),
    'planned GN4 settlement placement entrypoint exists',
  ).toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const source = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    runInNewContext(
      source,
      {
        module,
        exports: module.exports,
        require: (name: string) => {
          if (!name.startsWith('.'))
            throw new Error(`Unexpected nonlocal map dependency ${name}`);
          return load(resolve(dirname(file), name + '.ts'));
        },
        Uint8Array,
        Uint16Array,
        Uint32Array,
        Int32Array,
        Float32Array,
        Float64Array,
      },
      { filename: file, timeout: 120000 },
    );
    return module.exports;
  }
  const build = load(path)['buildWorldSettlements'];
  expect(build).toBeTypeOf('function');
  return build as Build;
}
function grid(width = 256, height = width): SettlementGrid {
  const columns = Math.ceil(width / CELL_SIZE),
    rows = Math.ceil(height / CELL_SIZE);
  return {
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
}
function cell(g: SettlementGrid, p: Point): number {
  return Math.floor(p.y / CELL_SIZE) * g.columns + Math.floor(p.x / CELL_SIZE);
}
function patch(
  g: SettlementGrid,
  x: number,
  y: number,
  radius: number,
  biome: BiomeCode,
): void {
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.columns; c++)
      if (
        Math.hypot((c + 0.5) * CELL_SIZE - x, (r + 0.5) * CELL_SIZE - y) <=
        radius
      )
        g.biome[r * g.columns + c] = biome;
}
function river(g: SettlementGrid, points: Point[], width = 4): void {
  g.rivers.push({ kind: 'river', geometry: 'linear', width, points });
  for (let n = 1; n < points.length; n++) {
    const a = points[n - 1],
      b = points[n];
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL_SIZE / 4));
    for (let k = 0; k <= steps; k++) {
      const p = {
        x: a.x + ((b.x - a.x) * k) / steps,
        y: a.y + ((b.y - a.y) * k) / steps,
      };
      g.riverCells[cell(g, p)] = 1;
    }
  }
}
function assertSites(g: SettlementGrid, sites: Site[]): void {
  expect(sites.length).toBeGreaterThan(0);
  const spacing = Math.max(32, 0.055 * Math.min(g.width, g.height));
  for (const [index, site] of sites.entries()) {
    expect(site.x).toBeGreaterThanOrEqual(0);
    expect(site.y).toBeGreaterThanOrEqual(0);
    expect(site.x).toBeLessThan(g.width);
    expect(site.y).toBeLessThan(g.height);
    expect(g.terrain[cell(g, site)]).toBe(TerrainCode.Land);
    expect(g.riverCells[cell(g, site)]).toBe(0);
    for (const other of sites.slice(0, index))
      expect(
        Math.hypot(site.x - other.x, site.y - other.y),
      ).toBeGreaterThanOrEqual(spacing - 1e-8);
  }
}
function insidePolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i],
      b = polygon[j];
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y)
    )
      inside = !inside;
  }
  return inside;
}

describe('GN4 controlled settlement suitability', () => {
  it('GN4 settlement sites prefer water access and gentle land respect spacing beaches and oases and choose one central capital', () => {
    const build = builder();
    const open = grid(1025, 769),
      sites = build(42, open, 'some');
    assertSites(open, sites);
    expect(sites.filter((site) => site.tier === 'capital')).toHaveLength(1);
    expect(sites[0].tier).toBe('capital');
    expect(
      Math.hypot(sites[0].x - open.width / 2, sites[0].y - open.height / 2),
    ).toBeLessThan(Math.min(open.width, open.height) / 4);
    expect(build(42, open, 'some')).toEqual(sites);

    for (const biome of [
      BiomeCode.Rocks,
      BiomeCode.Snow,
      BiomeCode.Swamp,
      BiomeCode.Sand,
    ]) {
      const unsuitable = grid();
      unsuitable.biome.fill(biome);
      expect(
        build(42, unsuitable, 'many'),
        `no viable sites on ${biome}`,
      ).toEqual([]);
      patch(unsuitable, 130, 130, 24, BiomeCode.Grass);
      const scarce = build(42, unsuitable, 'many');
      expect(scarce.length).toBeGreaterThan(0);
      expect(scarce.length).toBeLessThan(12);
      for (const site of scarce)
        expect(unsuitable.biome[cell(unsuitable, site)]).toBe(BiomeCode.Grass);
    }
    const hill = grid();
    hill.biome.fill(BiomeCode.Hills);
    expect(build(42, hill, 'few').length).toBeGreaterThan(0);
    for (let row = 0; row < hill.rows; row++)
      for (let column = 0; column < hill.columns; column++)
        hill.elevation[row * hill.columns + column] =
          (row + column) % 2 ? 50000 : 16000;
    expect(build(42, hill, 'few')).toEqual([]);

    const beach = grid();
    beach.biome.fill(BiomeCode.Sand);
    beach.terrain.fill(TerrainCode.Sea, 0, beach.columns * 4);
    beach.biome.fill(BiomeCode.None, 0, beach.columns * 4);
    const coastal = build(42, beach, 'few');
    expect(coastal.length).toBeGreaterThan(0);
    for (const site of coastal) {
      expect(site.coastal).toBe(true);
      expect(site.y).toBeLessThanOrEqual(4 * CELL_SIZE + 12);
    }
    const oasis = grid();
    oasis.biome.fill(BiomeCode.Sand);
    const water = { x: 130, y: 130 };
    oasis.terrain[cell(oasis, water)] = TerrainCode.Water;
    oasis.biome[cell(oasis, water)] = BiomeCode.None;
    const oasisSites = build(42, oasis, 'few');
    expect(oasisSites.length).toBeGreaterThan(0);
    for (const site of oasisSites)
      expect(
        Math.hypot(site.x - water.x, site.y - water.y),
      ).toBeLessThanOrEqual(8);
    oasis.wetness.fill(699);
    expect(build(42, oasis, 'few')).toEqual([]);
    oasis.wetness.fill(700);
    expect(build(42, oasis, 'few').length).toBeGreaterThan(0);

    const wide = grid();
    wide.biome.fill(BiomeCode.Swamp);
    wide.terrain.fill(TerrainCode.Sea, 56 * wide.columns);
    wide.biome.fill(BiomeCode.None, 56 * wide.columns);
    river(
      wide,
      [
        { x: 130, y: 18 },
        { x: 130, y: 242 },
      ],
      48,
    );
    const bodyWater = buildRiverBand(wide.rivers[0])!.water;
    const estuary = buildRiverEstuaryBand(wide.rivers[0], wide);
    expect(estuary).not.toBeNull();
    const estuaryWater = estuary!.water;
    const bodyProbe = { x: 146, y: 130 },
      mouthProbe = { x: 154, y: 222 };
    for (const probe of [bodyProbe, mouthProbe]) {
      expect(wide.terrain[cell(wide, probe)]).toBe(TerrainCode.Land);
      expect(wide.riverCells[cell(wide, probe)]).toBe(0);
      patch(wide, probe.x, probe.y, CELL_SIZE / 2, BiomeCode.Grass);
    }
    expect(bodyWater.some((polygon) => insidePolygon(bodyProbe, polygon))).toBe(
      true,
    );
    expect(
      bodyWater.some((polygon) => insidePolygon(mouthProbe, polygon)),
    ).toBe(false);
    expect(
      estuaryWater.some((polygon) => insidePolygon(mouthProbe, polygon)),
    ).toBe(true);
    expect(
      build(42, wide, 'many'),
      'raster Land with no eligible sites outside rendered river water admits no settlements',
    ).toEqual([]);
    patch(wide, 66, 130, 12, BiomeCode.Grass);
    patch(wide, 194, 130, 12, BiomeCode.Grass);
    const drySites = build(42, wide, 'many');
    assertSites(wide, drySites);
    for (const site of drySites)
      expect(
        [...bodyWater, ...estuaryWater].some((polygon) =>
          insidePolygon(site, polygon),
        ),
        'settlement anchors exclude tapered river water and the wider landward estuary',
      ).toBe(false);

    // Two equally central, equally sized grass islands in unsuitable land.
    // Mirroring water access avoids a fixed left/right tie bias masquerading as a preference.
    for (const access of ['bank', 'confluence', 'mouth', 'sheltered-coast']) {
      const selections = [0, 0];
      for (const side of [0, 1])
        for (const seed of [1, 42, 137, 20261116]) {
          const g = grid(512, 256),
            x = side ? 354 : 158;
          g.biome.fill(BiomeCode.Swamp);
          patch(g, 158, 130, 10, BiomeCode.Grass);
          patch(g, 354, 130, 10, BiomeCode.Grass);
          if (access === 'sheltered-coast') {
            for (let row = 24; row <= 30; row++)
              for (
                let column = Math.floor(x / CELL_SIZE) - 1;
                column <= Math.floor(x / CELL_SIZE) + 1;
                column++
              ) {
                const i = row * g.columns + column;
                g.terrain[i] = TerrainCode.Sea;
                g.biome[i] = BiomeCode.None;
              }
          } else {
            river(
              g,
              [
                { x, y: 42 },
                { x, y: 118 },
                { x, y: 242 },
              ],
              6,
            );
            if (access === 'confluence')
              river(
                g,
                [
                  { x: x - 60, y: 82 },
                  { x, y: 118 },
                ],
                3,
              );
            if (access === 'mouth') {
              g.terrain[cell(g, { x, y: 118 })] = TerrainCode.Sea;
              g.biome[cell(g, { x, y: 118 })] = BiomeCode.None;
              g.rivers = [];
              g.riverCells.fill(0);
              river(
                g,
                [
                  { x, y: 42 },
                  { x, y: 118 },
                ],
                6,
              );
            }
          }
          const selected = build(seed, g, 'few');
          expect(selected.length).toBeGreaterThan(0);
          selections[side] += Number(Math.abs(selected[0].x - x) < 20);
        }
      expect(
        selections[0] + selections[1],
        `${access} outranks equal sites without water access`,
      ).toBeGreaterThan(4);
    }
    const empty = grid();
    empty.terrain.fill(TerrainCode.Sea);
    empty.biome.fill(BiomeCode.None);
    expect(build(42, empty, 'many')).toEqual([]);
    expect(build(42, open, 'none')).toEqual([]);
  }, 120000);
});
