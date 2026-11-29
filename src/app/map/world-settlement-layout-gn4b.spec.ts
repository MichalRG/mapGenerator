/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import {
  validateGenerationOptions,
  type SettlementDensity,
} from './generation-options';
import type { PlacedLabel } from './labels';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { SYMBOL_DESIGN_SIZE } from './symbols';
import { buildSettlementLabels } from './world-settlement-names';
import * as settlementModule from './world-settlements';
import {
  buildWorldSettlements,
  materializeWorldSettlements,
  type WorldSettlementGrid,
  type WorldSettlementSite,
} from './world-settlements';

interface InkBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface NameBounds extends InkBounds {
  text: string;
  size: number;
  bold: boolean;
}

function nameRuns(seed: number): Pick<NameBounds, 'text' | 'size' | 'bold'>[] {
  const entry = resolve('src/app/map/world-settlement-name-runs.ts');
  if (!existsSync(entry)) {
    const slots = buildWorldSettlements(seed, grid(1024), 'many');
    return (['capital', 'medium', 'small'] as const).flatMap((tier) =>
      buildSettlementLabels(
        seed,
        slots.map((p) => ({ ...p, tier })),
        { width: 1024, height: 1024 },
      ),
    );
  }
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText;
    runInNewContext(
      code,
      {
        module,
        exports: module.exports,
        require: (name: string) => {
          if (!name.startsWith('.'))
            throw new Error(`Unexpected name-run dependency ${name}`);
          return load(resolve(dirname(file), name + '.ts'));
        },
      },
      { filename: file, timeout: 120000 },
    );
    return module.exports;
  }
  const runs = load(entry)['settlementNameRuns'];
  if (typeof runs !== 'function')
    throw new Error('The planned settlementNameRuns export is missing');
  return (
    runs as (seed: number) => Pick<NameBounds, 'text' | 'size' | 'bold'>[]
  )(seed);
}

interface Layout {
  sites: WorldSettlementSite[];
  labels: PlacedLabel[];
}

type Planner = (
  seed: number,
  grid: WorldSettlementGrid,
  density: SettlementDensity,
  bounds: readonly NameBounds[],
) => Layout;
const generate: (
  options: Parameters<typeof generateLandmass>[0],
  size: { width: number; height: number },
  bounds?: readonly NameBounds[],
) => GeneratedLandmass = generateLandmass;

function grid(width = 512, height = width): WorldSettlementGrid {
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

function patch(
  g: WorldSettlementGrid,
  x: number,
  y: number,
  radius: number,
  code: BiomeCode,
): void {
  for (let r = 0; r < g.rows; r++)
    for (let c = 0; c < g.columns; c++)
      if (
        Math.hypot((c + 0.5) * CELL_SIZE - x, (r + 0.5) * CELL_SIZE - y) <=
        radius
      )
        g.biome[r * g.columns + c] = code;
}

function bounds(seed: number, halfWidth = 90, halfHeight = 14): NameBounds[] {
  // Supply measured-envelope fixtures for every possible slot and rendered tier style.
  return nameRuns(seed).map((run) => ({
    ...run,
    left: -halfWidth,
    right: halfWidth,
    top: -halfHeight,
    bottom: halfHeight,
  }));
}

function plan(
  seed: number,
  g: WorldSettlementGrid,
  density: SettlementDensity,
  ink: readonly NameBounds[],
): Layout {
  const candidate: unknown = Reflect.get(
    settlementModule,
    'planWorldSettlements',
  );
  if (typeof candidate === 'function')
    return (candidate as Planner)(seed, g, density, ink);
  // At base the existing public pipeline exposes the missing layout behaviour, not a missing import.
  const sites = buildWorldSettlements(seed, g, density);
  return { sites, labels: buildSettlementLabels(seed, sites, g) };
}

function rect(label: PlacedLabel, table: readonly NameBounds[]): InkBounds {
  const ink = table.find(
    (b) =>
      b.text === label.text && b.size === label.size && b.bold === label.bold,
  );
  expect(
    ink,
    'name uses a measured run from the seeded vocabulary table',
  ).toBeDefined();
  return {
    left: label.x + ink!.left,
    right: label.x + ink!.right,
    top: label.y + ink!.top,
    bottom: label.y + ink!.bottom,
  };
}

function overlaps(a: InkBounds, b: InkBounds): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

function readable(
  g: WorldSettlementGrid,
  layout: Layout,
  table: readonly NameBounds[],
): void {
  expect(layout.labels).toHaveLength(layout.sites.length);
  const rectangles = layout.labels.map((label) => rect(label, table));
  for (const style of ['illustrated', 'markers'] as const) {
    const symbols = materializeWorldSettlements(42, layout.sites, style);
    for (const [i, label] of layout.labels.entries()) {
      expect(label.curve ?? 0).toBe(0);
      expect(
        Math.hypot(label.x - layout.sites[i].x, label.y - layout.sites[i].y),
      ).toBeLessThan(128);
      const box = rectangles[i];
      expect(
        box.left,
        'glyphs and halo fit the left map edge',
      ).toBeGreaterThanOrEqual(0);
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(g.width);
      expect(box.bottom).toBeLessThanOrEqual(g.height);
      for (const other of rectangles.slice(0, i))
        expect(overlaps(box, other), 'generated names do not collide').toBe(
          false,
        );
      for (const symbol of symbols) {
        const half = (SYMBOL_DESIGN_SIZE * symbol.scale) / 2;
        expect(
          overlaps(box, {
            left: symbol.x - half,
            right: symbol.x + half,
            top: symbol.y - half,
            bottom: symbol.y + half,
          }),
          'label clears the shared conservative artwork envelope',
        ).toBe(false);
      }
    }
  }
}

function quadrant(g: WorldSettlementGrid, p: Point): number {
  const land: Point[] = [];
  for (let i = 0; i < g.terrain.length; i++)
    if (g.terrain[i] === TerrainCode.Land)
      land.push({
        x: ((i % g.columns) + 0.5) * CELL_SIZE,
        y: (Math.floor(i / g.columns) + 0.5) * CELL_SIZE,
      });
  const xs = land.map((p) => p.x),
    ys = land.map((p) => p.y);
  return (
    Number(p.x >= (Math.min(...xs) + Math.max(...xs)) / 2) +
    2 * Number(p.y >= (Math.min(...ys) + Math.max(...ys)) / 2)
  );
}

function options(change: object = {}) {
  const result = validateGenerationOptions({
    seed: 42,
    generator: 'world',
    style: 'pangaea',
    landAmount: 0.7,
    decorate: false,
    mountains: 'none',
    rivers: 'none',
    settlements: 'some',
    roads: 'all',
    ...change,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.options;
}

describe('GN4b settlement layout', () => {
  it('GN4b square and rectangular sites keep tier margins and balance coastal scores against viable inland quadrants', () => {
    for (const dimensions of [
      { width: 512, height: 512 },
      { width: 768, height: 512 },
    ]) {
      const g = grid(dimensions.width, dimensions.height);
      // A dense network of high-scoring shores in just one quadrant; other quadrants remain suitable.
      for (let r = 10; r < 56; r += 12)
        for (let c = 10; c < 56; c += 12) {
          const i = r * g.columns + c;
          g.terrain[i] = TerrainCode.Sea;
          g.biome[i] = BiomeCode.None;
        }
      const sites = buildWorldSettlements(42, g, 'many');
      expect(
        sites.length,
        'suitable alternatives are used, not discarded to make the cap vacuous',
      ).toBeGreaterThanOrEqual(12);
      expect(sites.filter((p) => p.tier === 'capital')).toHaveLength(1);
      const shorter = Math.min(g.width, g.height);
      const counts = [0, 0, 0, 0];
      for (const [i, p] of sites.entries()) {
        const margin = shorter * (p.tier === 'capital' ? 0.06 : 0.04);
        expect(
          Math.min(p.x, p.y, g.width - p.x, g.height - p.y),
          'tier-specific centre clearance',
        ).toBeGreaterThanOrEqual(margin);
        const cell =
          Math.floor(p.y / CELL_SIZE) * g.columns + Math.floor(p.x / CELL_SIZE);
        expect(g.terrain[cell]).toBe(TerrainCode.Land);
        expect(g.biome[cell]).toBe(BiomeCode.Grass);
        for (const other of sites.slice(0, i))
          expect(
            Math.hypot(p.x - other.x, p.y - other.y),
          ).toBeGreaterThanOrEqual(Math.max(32, shorter * 0.055) - 1e-6);
        counts[quadrant(g, p)]++;
      }
      expect(
        Math.max(...counts),
        'capital counts toward the rounded-up half cap',
      ).toBeLessThanOrEqual(Math.ceil(sites.length / 2));
      expect(
        sites.some((p) => p.coastal),
        'balancing keeps useful coastal access',
      ).toBe(true);
    }
    const scarce = grid();
    scarce.biome.fill(BiomeCode.Swamp);
    patch(scarce, 130, 130, 80, BiomeCode.Grass);
    const sites = buildWorldSettlements(42, scarce, 'many');
    expect(sites.length).toBeGreaterThan(1);
    expect(sites.every((p) => p.x < 256 && p.y < 256)).toBe(true);
    for (const p of sites)
      expect(
        scarce.biome[
          Math.floor(p.y / CELL_SIZE) * scarce.columns +
            Math.floor(p.x / CELL_SIZE)
        ],
      ).toBe(BiomeCode.Grass);
    const central = buildWorldSettlements(42, grid(), 'some')[0];
    expect(central.tier).toBe('capital');
    expect(Math.hypot(central.x - 256, central.y - 256)).toBeLessThan(128);
  }, 120000);

  it('GN4b measured names move around symbols and edges replace blocked sites and underfill equally in both naming modes', () => {
    const g = grid(512, 256);
    g.biome.fill(BiomeCode.Swamp);
    patch(g, 26, 130, 8, BiomeCode.Grass);
    patch(g, 130, 130, 8, BiomeCode.Grass);
    patch(g, 230, 130, 8, BiomeCode.Grass);
    patch(g, 354, 130, 8, BiomeCode.Grass);
    const ink = bounds(42);
    const layout = plan(42, g, 'few', ink);
    expect(
      layout.sites.length,
      'nearby alternate anchors can fit all suitable sites',
    ).toBeGreaterThanOrEqual(3);
    readable(g, layout, ink);
    expect(plan(42, g, 'few', ink)).toEqual(layout);

    const replacement = grid(512, 160);
    replacement.biome.fill(BiomeCode.Swamp);
    patch(replacement, 26, 82, 2, BiomeCode.Grass);
    patch(replacement, 258, 82, 2, BiomeCode.Grass);
    const wide = bounds(42, 200, 8);
    const replaced = plan(42, replacement, 'few', wide);
    expect(
      replaced.sites.length,
      'an interior suitable alternative has room for a name',
    ).toBeGreaterThan(0);
    expect(
      replaced.sites.every((p) => p.x > 150),
      'left site cannot reach an in-bounds anchor within 128 units',
    ).toBe(true);
    readable(replacement, replaced, wide);

    const size = { width: 256, height: 256 };
    const impossible = bounds(42, size.width, 14);
    const named = generate(options(), size, impossible);
    const unnamed = generate(
      options({ nameSettlements: false }),
      size,
      impossible,
    );
    expect(
      named.symbols,
      'no rendered name of twice the map width can fit',
    ).toEqual([]);
    expect(named.labels ?? []).toEqual([]);
    expect(unnamed.symbols).toEqual(named.symbols);
    expect(unnamed.paths ?? []).toEqual(named.paths ?? []);
    expect(unnamed.labels ?? []).toEqual([]);
    const ordinary = generate(options(), { width: 1024, height: 1024 }, ink);
    const off = generate(
      options({ nameSettlements: false }),
      { width: 1024, height: 1024 },
      ink,
    );
    expect(ordinary.symbols.length).toBeGreaterThan(0);
    expect(off.symbols).toEqual(ordinary.symbols);
    expect(off.paths).toEqual(ordinary.paths);
    expect(off.labels ?? []).toEqual([]);
  }, 120000);

  it('GN4b generation remains seeded and style independent while road modes preserve upstream rivers and Classic output', () => {
    const size = { width: 512, height: 512 };
    const illustrated = generate(options(), size);
    const markers = generate(options({ settlementStyle: 'markers' }), size);
    expect(generate(options(), size)).toEqual(illustrated);
    expect(markers.symbols.map(({ x, y, scale }) => ({ x, y, scale }))).toEqual(
      illustrated.symbols.map(({ x, y, scale }) => ({ x, y, scale })),
    );
    expect(markers.paths).toEqual(illustrated.paths);
    expect(markers.labels).toEqual(illustrated.labels);
    const main = generate(options({ roads: 'main' }), size);
    expect(main.paths?.some((p) => p.kind === 'road')).toBe(true);
    expect(
      main.paths?.every(
        (p) => p.kind === 'road' && p.width === 3 && p.lineStyle !== 'dashed',
      ),
    ).toBe(true);
    const upstream = generate(
      options({ rivers: 'some', settlements: 'none' }),
      size,
    );
    const none = generate(options({ rivers: 'some', roads: 'none' }), size);
    expect(upstream.paths?.some((p) => p.kind === 'river')).toBe(true);
    expect(none.paths?.filter((p) => p.kind === 'river')).toEqual(
      upstream.paths,
    );
    expect(none.paths?.some((p) => p.kind === 'road')).toBe(false);
    for (const output of [generate(options({ rivers: 'some' }), size), none]) {
      expect(output.terrain).toEqual(upstream.terrain);
      expect(output.biome).toEqual(upstream.biome);
      expect(output.paths?.filter((p) => p.kind === 'river')).toEqual(
        upstream.paths,
      );
    }
    const classicOptions = validateGenerationOptions({
      seed: 42,
      style: 'pangaea',
      landAmount: 0.7,
      decorate: false,
    });
    if (!classicOptions.ok) throw new Error(classicOptions.reason);
    const classic = generate(classicOptions.options, size);
    expect(
      generate(classicOptions.options, size, bounds(42, size.width)),
    ).toEqual(classic);
  }, 120000);
});
