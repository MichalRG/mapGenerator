import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { CELL_SIZE } from './map-project';
import { MAX_PATHS } from './paths';
import { SYMBOL_DESIGN_SIZE } from './symbols';
import { buildWorldRoads } from './world-roads';
import {
  settlementNameRuns,
  type SettlementNameBounds,
} from './world-settlement-name-runs';
import { buildSettlementLabels } from './world-settlement-names';
import {
  buildWorldSettlements,
  materializeWorldSettlements,
  planWorldSettlements,
  type WorldSettlementGrid,
} from './world-settlements';

function grid(): WorldSettlementGrid {
  const width = 512,
    height = 512,
    columns = width / CELL_SIZE,
    rows = height / CELL_SIZE;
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

function ink(halfWidth = 90): SettlementNameBounds[] {
  return settlementNameRuns(42).map((run) => ({
    ...run,
    left: -halfWidth,
    right: halfWidth,
    top: -14,
    bottom: 14,
  }));
}

function crowded(): WorldSettlementGrid {
  const g = grid();
  for (let r = 10; r < 56; r += 12)
    for (let c = 10; c < 56; c += 12) {
      g.terrain[r * g.columns + c] = TerrainCode.Sea;
      g.biome[r * g.columns + c] = BiomeCode.None;
    }
  return g;
}

function quadrant(g: WorldSettlementGrid, p: Point): number {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < g.terrain.length; i++) {
    if (g.terrain[i] !== TerrainCode.Land) continue;
    const x = ((i % g.columns) + 0.5) * CELL_SIZE;
    const y = (Math.floor(i / g.columns) + 0.5) * CELL_SIZE;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return (
    Number(p.x >= (minX + maxX) / 2) + 2 * Number(p.y >= (minY + maxY) / 2)
  );
}

function assertLayout(
  g: WorldSettlementGrid,
  layout: ReturnType<typeof planWorldSettlements>,
  bounds: SettlementNameBounds[],
): void {
  expect(layout.labels).toHaveLength(layout.sites.length);
  expect(layout.sites.filter((p) => p.tier === 'capital')).toHaveLength(
    layout.sites.length ? 1 : 0,
  );
  const remaining = layout.sites.length - 1;
  const large = Math.floor(remaining / 5),
    substantial = Math.ceil(remaining / 2);
  const spacing = Math.max(32, Math.min(g.width, g.height) * 0.055);
  const symbols = materializeWorldSettlements(42, layout.sites, 'illustrated');
  const rectangles = layout.labels.map((label) => {
    const measured = bounds.find(
      (b) =>
        b.text === label.text && b.size === label.size && b.bold === label.bold,
    );
    expect(measured).toBeDefined();
    return {
      left: label.x + measured!.left,
      right: label.x + measured!.right,
      top: label.y + measured!.top,
      bottom: label.y + measured!.bottom,
    };
  });
  const overlaps = (
    a: (typeof rectangles)[number],
    b: (typeof rectangles)[number],
  ) =>
    a.left < b.right &&
    b.left < a.right &&
    a.top < b.bottom &&
    b.top < a.bottom;
  for (const [i, site] of layout.sites.entries()) {
    expect(site.tier).toBe(
      i === 0
        ? 'capital'
        : i <= large
          ? 'large'
          : i <= substantial
            ? 'medium'
            : 'small',
    );
    const cell =
      Math.floor(site.y / CELL_SIZE) * g.columns +
      Math.floor(site.x / CELL_SIZE);
    expect(g.terrain[cell]).toBe(TerrainCode.Land);
    expect(g.biome[cell]).toBe(BiomeCode.Grass);
    expect(g.riverCells![cell]).toBe(0);
    expect(
      Math.min(site.x, site.y, g.width - site.x, g.height - site.y),
    ).toBeGreaterThanOrEqual(
      Math.min(g.width, g.height) * (i === 0 ? 0.06 : 0.04),
    );
    for (const other of layout.sites.slice(0, i))
      expect(
        Math.hypot(site.x - other.x, site.y - other.y),
      ).toBeGreaterThanOrEqual(spacing);
    const label = layout.labels[i],
      box = rectangles[i];
    expect(label.size).toBe(
      site.tier === 'capital' ? 24 : site.tier === 'small' ? 14 : 18,
    );
    expect(label.bold).toBe(site.tier === 'capital');
    expect(label.halo).toBe(true);
    expect(Math.hypot(label.x - site.x, label.y - site.y)).toBeLessThan(128);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(g.width);
    expect(box.bottom).toBeLessThanOrEqual(g.height);
    for (const other of rectangles.slice(0, i))
      expect(overlaps(box, other)).toBe(false);
    for (const symbol of symbols) {
      const half = (SYMBOL_DESIGN_SIZE * symbol.scale) / 2;
      expect(
        overlaps(box, {
          left: symbol.x - half,
          right: symbol.x + half,
          top: symbol.y - half,
          bottom: symbol.y + half,
        }),
      ).toBe(false);
    }
  }
}

describe('FX1 reduced settlement layouts', () => {
  it('FX1 name reduction retains a nontrivial readable retiered layout balanced across viable quadrants', () => {
    const g = crowded(),
      bounds = ink();
    const raw = buildWorldSettlements(42, g, 'many');
    expect(raw.length).toBeGreaterThan(2);
    const alternative = [
      { x: 194, y: 186, tier: 'capital' as const, coastal: true },
      { x: 386, y: 386, tier: 'medium' as const, coastal: false },
    ];
    const demonstrated = {
      sites: alternative,
      labels: buildSettlementLabels(42, alternative, g, bounds),
    };
    assertLayout(g, demonstrated, bounds);
    expect(new Set(alternative.map((p) => quadrant(g, p))).size).toBe(2);
    const layout = planWorldSettlements(42, g, 'many', bounds);
    expect(
      layout.sites.length,
      'do not discard viable sites to make the cap vacuous',
    ).toBeGreaterThanOrEqual(2);
    expect(
      layout.sites.length,
      'name fitting reduces the raw layout',
    ).toBeLessThan(raw.length);
    assertLayout(g, layout, bounds);
    expect(planWorldSettlements(42, g, 'many', bounds)).toEqual(layout);
    const counts = [0, 0, 0, 0];
    for (const p of layout.sites) counts[quadrant(g, p)]++;
    expect(
      Math.max(...counts),
      'use a readable alternative outside the crowded quadrant',
    ).toBeLessThanOrEqual(Math.ceil(layout.sites.length / 2));
  }, 60000);

  it('FX1 constrained name reduction never invents sites and impossible names leave no dependent roads', () => {
    const g = grid();
    g.biome.fill(BiomeCode.Swamp);
    for (let r = 0; r < g.rows; r++)
      for (let c = 0; c < g.columns; c++)
        if (
          Math.hypot(
            (c + 0.5) * CELL_SIZE - 130,
            (r + 0.5) * CELL_SIZE - 130,
          ) <= 80
        )
          g.biome[r * g.columns + c] = BiomeCode.Grass;
    const bounds = ink();
    const layout = planWorldSettlements(42, g, 'many', bounds);
    expect(layout.sites.length).toBeGreaterThan(0);
    expect(layout.sites.length).toBeLessThan(
      buildWorldSettlements(42, g, 'many').length,
    );
    assertLayout(g, layout, bounds);
    expect(layout.sites.every((p) => quadrant(g, p) === 0)).toBe(true);
    expect(planWorldSettlements(42, g, 'many', bounds)).toEqual(layout);
    const impossible = ink(g.width);
    const empty = planWorldSettlements(42, g, 'many', impossible);
    expect(empty).toEqual({ sites: [], labels: [] });
    expect(planWorldSettlements(42, g, 'many', impossible)).toEqual(empty);
    expect(buildWorldRoads(g, empty.sites, 'all', MAX_PATHS, 42).paths).toEqual(
      [],
    );
  }, 60000);
});
