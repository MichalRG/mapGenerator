import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import type { PlacedLabel } from './labels';
import {
  MAX_LABEL_TEXT_LENGTH,
  MAX_LABEL_SIZE,
  MIN_LABEL_SIZE,
} from './labels';
import { generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { SETTLEMENT_CLEARANCE } from './world-settlements';
import type { PlacedPath } from './paths';
import type { PlacedSymbol } from './symbols';

interface Output {
  columns: number;
  rows: number;
  terrain: Uint8Array;
  biome: Uint8Array;
  symbols: PlacedSymbol[];
  paths?: PlacedPath[];
  labels?: PlacedLabel[];
  settlementCount?: number;
}
const base = {
  seed: 42,
  generator: 'world',
  style: 'pangaea',
  landAmount: 0.7,
  mountains: 'none',
  rivers: 'none',
  decorate: false,
};
function generate(
  change: object = {},
  size: { width: number; height: number } = { width: 1024, height: 1024 },
): Output {
  const checked = validateGenerationOptions({ ...base, ...change });
  expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
  if (!checked.ok) throw new Error(checked.reason);
  return generateLandmass(checked.options, size);
}
function coast(map: Output, symbol: PlacedSymbol): boolean {
  const c = Math.floor(symbol.x / CELL_SIZE),
    r = Math.floor(symbol.y / CELL_SIZE);
  for (let dr = -3; dr <= 3; dr++)
    for (let dc = -3; dc <= 3; dc++) {
      if (Math.hypot(dc, dr) * CELL_SIZE > 12) continue;
      const x = c + dc,
        y = r + dr;
      if (
        x >= 0 &&
        x < map.columns &&
        y >= 0 &&
        y < map.rows &&
        map.terrain[y * map.columns + x] === TerrainCode.Sea
      )
        return true;
    }
  return false;
}
function paths(map: Output): PlacedPath[] {
  return map.paths ?? [];
}
function labels(map: Output): PlacedLabel[] {
  return map.labels ?? [];
}

describe('GN4 real World pipeline', () => {
  it('GN4 map-level settlement counts styles names and clearings are deterministic without changing terrain climate rivers or Classic', () => {
    for (const side of [1024, 8192]) {
      for (const [density, low, high] of [
        ['few', 3, 6],
        ['some', 6, 12],
        ['many', 12, 20],
      ] as const) {
        const size = { width: side, height: side },
          map = generate({ settlements: density }, size);
        expect(
          map.symbols.length,
          `${density} on suitable ${side} land`,
        ).toBeGreaterThanOrEqual(low);
        expect(map.symbols.length).toBeLessThanOrEqual(high);
        const minimum = Math.max(32, side * 0.055);
        for (const [index, symbol] of map.symbols.entries()) {
          expect(
            map.terrain[
              Math.floor(symbol.y / CELL_SIZE) * map.columns +
                Math.floor(symbol.x / CELL_SIZE)
            ],
          ).toBe(TerrainCode.Land);
          for (const other of map.symbols.slice(0, index))
            expect(
              Math.hypot(symbol.x - other.x, symbol.y - other.y),
            ).toBeGreaterThanOrEqual(minimum - 1e-8);
        }
      }
    }
    const illustrated = generate({ settlements: 'many', roads: 'all' });
    const markers = generate({
      settlements: 'many',
      roads: 'all',
      settlementStyle: 'markers',
    });
    expect(markers.symbols.map(({ x, y, scale }) => ({ x, y, scale }))).toEqual(
      illustrated.symbols.map(({ x, y, scale }) => ({ x, y, scale })),
    );
    expect(paths(markers)).toEqual(paths(illustrated));
    expect(labels(markers)).toEqual(labels(illustrated));
    expect(
      markers.symbols.filter((symbol) => symbol.kind === 'star-circle'),
    ).toHaveLength(1);
    expect(markers.symbols[0].kind).toBe('star-circle');
    expect(
      markers.symbols
        .slice(1)
        .every((symbol) => symbol.scale < markers.symbols[0].scale),
    ).toBe(true);
    const roster: Record<string, string[]> = {
      'star-circle': ['cathedral-city', 'castle-town'],
      'ringed-dot': ['cathedral-city', 'castle-town'],
      'big-dot': ['market-town', 'walled-town', 'town'],
      dot: ['village', 'hamlet', 'manor'],
    };
    for (const [i, marker] of markers.symbols.entries()) {
      expect(Object.hasOwn(roster, marker.kind)).toBe(true);
      const picture = illustrated.symbols[i];
      const allowed =
        i > 0 && coast(illustrated, picture)
          ? [...roster[marker.kind], 'harbour-town', 'port']
          : roster[marker.kind];
      expect(allowed).toContain(picture.kind);
      if (picture.kind === 'port' || picture.kind === 'harbour-town')
        expect(coast(illustrated, picture)).toBe(true);
    }
    for (const [large, small] of [
      ['ringed-dot', 'big-dot'],
      ['big-dot', 'dot'],
    ] as const) {
      const a = markers.symbols.find((symbol) => symbol.kind === large),
        b = markers.symbols.find((symbol) => symbol.kind === small);
      expect(a).toBeDefined();
      expect(b).toBeDefined();
      expect(a!.scale).toBeGreaterThan(b!.scale);
    }
    expect(labels(illustrated)).toHaveLength(illustrated.symbols.length);
    for (const [i, label] of labels(illustrated).entries()) {
      expect(label.text.trim().length).toBeGreaterThan(0);
      expect(label.text.length).toBeLessThanOrEqual(MAX_LABEL_TEXT_LENGTH);
      expect(label.size).toBeGreaterThanOrEqual(MIN_LABEL_SIZE);
      expect(label.size).toBeLessThanOrEqual(MAX_LABEL_SIZE);
      expect(label.x).toBeGreaterThanOrEqual(0);
      expect(label.x).toBeLessThan(1024);
      expect(label.y).toBeGreaterThanOrEqual(0);
      expect(label.y).toBeLessThan(1024);
      expect(label.curve ?? 0).toBe(0);
      expect(
        Math.hypot(
          label.x - illustrated.symbols[i].x,
          label.y - illustrated.symbols[i].y,
        ),
      ).toBeLessThan(128);
    }
    expect(generate({ settlements: 'many', roads: 'all' })).toEqual(
      illustrated,
    );
    const anotherSeed = generate({
      seed: 137,
      settlements: 'many',
      roads: 'all',
    });
    expect(labels(anotherSeed).length).toBeGreaterThan(0);
    expect(labels(anotherSeed).map((label) => label.text)).not.toEqual(
      labels(illustrated).map((label) => label.text),
    );
    const unnamed = generate({
      settlements: 'many',
      roads: 'all',
      nameSettlements: false,
    });
    expect(labels(unnamed)).toEqual([]);
    expect(unnamed.symbols).toEqual(illustrated.symbols);
    expect(paths(unnamed)).toEqual(paths(illustrated));
    const noRoads = generate({ settlements: 'many', roads: 'none' });
    expect(paths(noRoads)).toEqual([]);
    expect(noRoads.symbols).toEqual(illustrated.symbols);

    const background = {
      mountains: 'many',
      rivers: 'many',
      decorate: true,
      style: 'continents',
      landAmount: 0.4,
    };
    const legacy = generate({ ...background, settlements: 'none' });
    const populated = generate({
      ...background,
      settlements: 'many',
      roads: 'all',
    });
    const bare = generate({
      ...background,
      settlements: 'many',
      roads: 'all',
      decorate: false,
    });
    const count = bare.symbols.length;
    expect(count).toBeGreaterThan(0);
    expect(populated.symbols.slice(0, count)).toEqual(bare.symbols);
    const clearable = new Set([
      'conifer',
      'deciduous',
      'conifer-group',
      'deciduous-group',
      'dead-tree',
      'jungle-tree',
      'palm-tree',
      'mountain',
      'mountain-trio',
      'mountain-range',
      'snowy-peak',
      'hill',
      'blended-peak',
      'blended-range',
      'foothills',
      'shaded-peak',
      'shaded-range',
    ]);
    const survivors = legacy.symbols.filter(
      (decoration) =>
        !clearable.has(decoration.kind) ||
        bare.symbols.every(
          (settlement) =>
            Math.hypot(
              decoration.x - settlement.x,
              decoration.y - settlement.y,
            ) >= 24,
        ),
    );
    expect(populated.symbols.slice(count)).toEqual(survivors);
    for (const alternative of [
      populated,
      bare,
      generate({
        ...background,
        settlements: 'few',
        roads: 'none',
        nameSettlements: false,
      }),
    ]) {
      expect(alternative.terrain).toEqual(legacy.terrain);
      expect(alternative.biome).toEqual(legacy.biome);
      expect(
        paths(alternative).filter((path) => path.kind === 'river'),
      ).toEqual(paths(legacy));
    }
    expect(paths(legacy).length).toBeGreaterThan(0);
    expect(labels(legacy)).toEqual([]);
    const disabled = generate({
      settlements: 'none',
      roads: 'all',
      nameSettlements: true,
    });
    expect(disabled.symbols).toEqual([]);
    expect(paths(disabled)).toEqual([]);
    expect(labels(disabled)).toEqual([]);
    const tiny = generate(
      { settlements: 'many', roads: 'all' },
      { width: CELL_SIZE * 2, height: CELL_SIZE * 2 },
    );
    expect(tiny.terrain.every((value) => value === TerrainCode.Sea)).toBe(true);
    expect(tiny.symbols).toEqual([]);
    expect(paths(tiny)).toEqual([]);
    expect(labels(tiny)).toEqual([]);
    const classicInput = {
      seed: 42,
      style: 'continents',
      landAmount: 0.4,
      decorate: false,
    };
    const classic = validateGenerationOptions(classicInput);
    expect(classic.ok).toBe(true);
    if (!classic.ok) throw new Error(classic.reason);
    const old = generateLandmass(classic.options, { width: 513, height: 385 });
    expect(old.symbols).toEqual([]);
    expect(old.paths ?? []).toEqual([]);
    expect(Reflect.get(old, 'labels') ?? []).toEqual([]);
    expect(old.biome.some((value) => value === BiomeCode.None)).toBe(true);
  }, 240000);

  it('Sketched mountains are cleared around World settlement sites like the other mountains', () => {
    const background = {
      mountains: 'many',
      rivers: 'many',
      decorate: true,
      style: 'continents',
      landAmount: 0.4,
      mountainStyle: 'sketched',
    };
    const sites = generate({ ...background, settlements: 'many', roads: 'none', decorate: false }).symbols;
    expect(sites.length).toBeGreaterThan(0);
    const near = (symbol: PlacedSymbol) =>
      sites.some((site) => Math.hypot(symbol.x - site.x, symbol.y - site.y) < SETTLEMENT_CLEARANCE);
    const sketched = (map: Output) => map.symbols.filter((symbol) => symbol.kind.startsWith('sketched-'));
    const unsettled = sketched(generate({ ...background, settlements: 'none' }));
    expect(unsettled.some(near), 'some sketched mountains start inside a clearing').toBe(true);
    const settled = sketched(generate({ ...background, settlements: 'many', roads: 'none' }));
    expect(settled.length).toBeGreaterThan(0);
    expect(settled.filter(near)).toEqual([]);
  });
});
