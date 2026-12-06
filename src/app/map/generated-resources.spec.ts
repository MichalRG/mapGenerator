import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions, type GenerationOptions } from './generation-options';
import { RESOURCE_COUNTS, RESOURCE_SPACING, RESOURCE_SYMBOL_SPACING, placeResources } from './generated-resources';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { isResourceKind } from './resources';
import { SYMBOL_CATEGORIES } from './symbol-categories';
import type { PlacedSymbol } from './symbols';

/**
 * Generated resources (spec-mapgen-resources-layer): the optional `resources` option places resource
 * badges on matching terrain from its own PRNG stream; without it the output is unchanged.
 */

const SIZE = { width: 1024, height: 768 };
const WORLD: GenerationOptions = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world' };
const CLASSIC: GenerationOptions = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true };

const cache = new Map<string, GeneratedLandmass>();
function gen(options: GenerationOptions): GeneratedLandmass {
  const key = JSON.stringify(options);
  let result = cache.get(key);
  if (!result) cache.set(key, (result = generateLandmass(options, SIZE)));
  return result;
}

function cellAt(result: GeneratedLandmass, s: PlacedSymbol): { terrain: number; biome: number } {
  const i = Math.floor(s.y / CELL_SIZE) * result.columns + Math.floor(s.x / CELL_SIZE);
  return { terrain: result.terrain[i], biome: result.biome[i] };
}

type ResourceMap = Pick<GeneratedLandmass, 'columns' | 'rows' | 'terrain' | 'biome' | 'symbols' | 'paths' | 'resources'>;
const MOUNTAIN_KINDS = new Set(['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'blended-peak', 'blended-range',
  'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge']);
const HILL_KINDS = new Set(['hill', 'foothills']);

/** Shares of the 7 x 7 cells under a badge (its footprint): water, plain (Grass/None) and each other biome. */
type FootprintShare = 'water' | 'plain' | 'sand' | 'rocks' | 'forest' | 'snow' | 'swamp' | 'hills';
function footprint(map: Pick<ResourceMap, 'columns' | 'terrain' | 'biome'>, s: PlacedSymbol): Record<FootprintShare, number> {
  const c = Math.floor(s.x / CELL_SIZE), r = Math.floor(s.y / CELL_SIZE);
  const f: Record<FootprintShare, number> = { water: 0, plain: 0, sand: 0, rocks: 0, forest: 0, snow: 0, swamp: 0, hills: 0 };
  const names: Record<number, FootprintShare> = { [BiomeCode.None]: 'plain', [BiomeCode.Grass]: 'plain', [BiomeCode.Sand]: 'sand',
    [BiomeCode.Rocks]: 'rocks', [BiomeCode.Forest]: 'forest', [BiomeCode.Snow]: 'snow', [BiomeCode.Swamp]: 'swamp', [BiomeCode.Hills]: 'hills' };
  for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
    const i = (r + dr) * map.columns + c + dc;
    f[map.terrain[i] === TerrainCode.Land ? names[map.biome[i]] : 'water'] += 1 / 49;
  }
  return f;
}

/**
 * Checks every resource of the map against the placement rules of spec-mapgen-sensible-resources, at
 * the badge itself; returns how many it checked.
 */
function expectSensible(map: ResourceMap, tag: string): number {
  const { columns, rows, terrain, biome } = map;
  const near = (kinds: ReadonlySet<string>, s: PlacedSymbol, radius: number): number =>
    map.symbols.filter((m) => kinds.has(m.kind) && Math.hypot(m.x - s.x, m.y - s.y) <= radius).length;
  const snowCells: number[] = [];
  for (let i = 0; i < terrain.length; i++) if (terrain[i] === TerrainCode.Land && biome[i] === BiomeCode.Snow) snowCells.push(i);
  /** Distance in map units from the badge to the nearest Snow cell centre. */
  const toSnow = (s: PlacedSymbol): number => Math.min(Infinity, ...snowCells.map((i) =>
    Math.hypot(((i % columns) + 0.5) * CELL_SIZE - s.x, (Math.floor(i / columns) + 0.5) * CELL_SIZE - s.y)));
  // River cells as the World generator marks them: every cell a river course passes through.
  const riverCells = new Uint8Array(terrain.length);
  for (const path of (map.paths ?? []).filter((p) => p.kind === 'river')) {
    for (let k = 1; k < path.points.length; k++) {
      const a = path.points[k - 1], b = path.points[k];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.05));
      for (let t = 0; t <= steps; t++) {
        const x = a.x + ((b.x - a.x) * t) / steps, y = a.y + ((b.y - a.y) * t) / steps;
        const c = Math.min(columns - 1, Math.max(0, Math.floor(x / CELL_SIZE)));
        const r = Math.min(rows - 1, Math.max(0, Math.floor(y / CELL_SIZE)));
        riverCells[r * columns + c] = 1;
      }
    }
  }
  for (const res of map.resources ?? []) {
    const c = Math.floor(res.x / CELL_SIZE), r = Math.floor(res.y / CELL_SIZE), i = r * columns + c;
    const at = `${tag} ${res.kind} at ${res.x},${res.y}`;
    expect(c >= 5 && r >= 5 && c < columns - 5 && r < rows - 5, `${at} away from the frame`).toBe(true);
    if (res.kind === 'resource-fish') {
      expect(terrain[i], at).not.toBe(TerrainCode.Land);
      continue;
    }
    expect(terrain[i], at).toBe(TerrainCode.Land);
    const f = footprint(map, res);
    const mountainArea = near(MOUNTAIN_KINDS, res, 56) >= 2 || f.rocks + f.snow >= 0.5;
    const hillArea = near(HILL_KINDS, res, 48) >= 1 || f.hills >= 0.5;
    const shore = res.kind === 'resource-rice' || res.kind === 'resource-salt';
    expect(f.water, `${at} water ${f.water}`).toBeLessThan(shore ? 0.5 : 0.3);
    const plainCell = biome[i] === BiomeCode.Grass || biome[i] === BiomeCode.None;
    let riverLand = 0;
    for (let dr = -3; dr <= 3; dr++) for (let dc = -3; dc <= 3; dc++) {
      const j = (r + dr) * columns + c + dc;
      if (terrain[j] === TerrainCode.Land && riverCells[j]) riverLand += 1 / 49;
    }
    let snowAdjacent = false;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const j = (r + dr) * columns + c + dc;
      if (terrain[j] === TerrainCode.Land && biome[j] === BiomeCode.Snow) snowAdjacent = true;
    }
    const suits: Record<string, () => boolean> = {
      'resource-gold': () => mountainArea && f.water === 0 && f.swamp + f.forest < 0.5,
      'resource-diamond': () => mountainArea &&
        (near(MOUNTAIN_KINDS, res, 64) >= 3 || near(new Set(['snowy-peak']), res, 64) >= 1 || toSnow(res) <= 64),
      'resource-iron': () => mountainArea || hillArea,
      'resource-stone': () => mountainArea || hillArea || f.rocks + f.hills >= 0.5,
      'resource-coal': () => (hillArea || (near(MOUNTAIN_KINDS, res, 56) === 0 && near(MOUNTAIN_KINDS, res, 90) >= 1)) && f.snow < 0.5,
      'resource-wood': () => f.forest >= 0.7,
      'resource-wheat': () => f.plain >= 0.7 && f.forest + f.swamp <= 0.15 && !mountainArea,
      'resource-horses': () => f.plain >= 0.75 && f.forest <= 0.1 && near(MOUNTAIN_KINDS, res, 60) === 0,
      'resource-cattle': () => f.plain >= 0.7 && f.forest + f.swamp <= 0.15 && !mountainArea,
      'resource-sheep': () => f.plain + f.hills >= 0.7 && f.swamp === 0 && !mountainArea,
      'resource-pigs': () => f.plain >= 0.5 && f.forest >= 0.15 && f.forest <= 0.5 && f.swamp < f.forest,
      'resource-rice': () => (f.swamp >= 0.4 || (plainCell && f.plain >= 0.5 && f.water + riverLand >= 0.15)) && !snowAdjacent,
      'resource-grapes': () => f.plain + f.hills >= 0.7 && f.swamp === 0 && f.forest <= 0.15 && r >= rows / 2 &&
        toSnow(res) > 8 * CELL_SIZE && !mountainArea,
      'resource-salt': () => f.sand >= 0.5 || (f.sand >= 0.1 && f.water >= 0.15),
    };
    const fp = Object.entries(f).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${Math.round(v * 49)}`).join(' ');
    expect(suits[res.kind](), `${at} {${fp}}`).toBe(true);
  }
  return map.resources?.length ?? 0;
}

describe('generated resources', () => {
  it('leaves the output unchanged without the key or with none, and adds only the resources otherwise', () => {
    for (const base of [CLASSIC, WORLD]) {
      const plain = gen(base);
      expect(Object.hasOwn(plain, 'resources')).toBe(false);
      expect(gen({ ...base, resources: 'none' })).toEqual(plain);
      const { resources, ...rest } = gen({ ...base, resources: 'some' });
      expect(resources?.length).toBeGreaterThan(0);
      expect(rest).toEqual(plain);
    }
  });

  it('validates the option and drops none, so provenance and presets record only real amounts', () => {
    const checked = validateGenerationOptions({ ...CLASSIC, resources: 'none' });
    expect(checked.ok && Object.hasOwn(checked.options, 'resources')).toBe(false);
    const some = validateGenerationOptions({ ...CLASSIC, resources: 'many' });
    expect(some.ok && some.options.resources).toBe('many');
    for (const bad of ['lots', '', 3, true, null]) {
      expect(validateGenerationOptions({ ...CLASSIC, resources: bad }).ok, String(bad)).toBe(false);
    }
  });

  it('places each amount within its count range on a 1024 x 768 map with the default land', () => {
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99]) {
        for (const amount of ['few', 'some', 'many'] as const) {
          const count = gen({ ...base, seed, resources: amount }).resources?.length ?? 0;
          const [min, max] = RESOURCE_COUNTS[amount];
          expect(count, `${base.generator ?? 'classic'} ${seed} ${amount}`).toBeGreaterThanOrEqual(min);
          expect(count, `${base.generator ?? 'classic'} ${seed} ${amount}`).toBeLessThanOrEqual(max);
        }
      }
    }
  });

  it('places a mix of resources, spaced from each other and from the generated symbols, fish on water and the rest on land', () => {
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99]) {
        const result = gen({ ...base, seed, resources: 'many' });
        const resources = result.resources ?? [];
        const kinds = new Set(resources.map((s) => s.kind));
        expect(kinds.size, `${seed} mixes kinds`).toBeGreaterThanOrEqual(6);
        resources.forEach((r, i) => {
          expect(isResourceKind(r.kind)).toBe(true);
          expect(r.scale).toBe(1);
          const { terrain } = cellAt(result, r);
          const at = `${seed} ${r.kind} at ${r.x},${r.y}`;
          if (r.kind === 'resource-fish') expect(terrain, at).not.toBe(TerrainCode.Land);
          else expect(terrain, at).toBe(TerrainCode.Land);
          for (const other of resources.slice(i + 1)) {
            expect(Math.hypot(other.x - r.x, other.y - r.y), at).toBeGreaterThanOrEqual(RESOURCE_SPACING);
          }
          for (const s of result.symbols) {
            expect(Math.hypot(s.x - r.x, s.y - r.y), `${at} near ${s.kind}`).toBeGreaterThanOrEqual(RESOURCE_SYMBOL_SPACING);
          }
        });
      }
    }
  });

  it('puts every resource where its whole footprint and the mountains and hills around suit it (World and Classic)', () => {
    let checked = 0;
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99, 7, 11]) {
        checked += expectSensible(gen({ ...base, seed, resources: 'many' }), `${base.generator ?? 'classic'} ${seed}`);
      }
    }
    expect(checked).toBeGreaterThan(150);
  });

  it('follows the same rules near settlements', () => {
    let checked = 0;
    for (const seed of [1, 1234, 99, 7]) {
      const result = gen({ ...WORLD, seed, settlements: 'many', resources: 'many', resourcePlacement: 'settlements' });
      checked += expectSensible(result, `near ${seed}`);
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('puts gold and diamonds only in mountain areas, rarer than the common kinds', () => {
    let gold = 0, diamond = 0, wood = 0, stone = 0;
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99, 7, 11]) {
        for (const r of gen({ ...base, seed, resources: 'many' }).resources ?? []) {
          if (r.kind === 'resource-gold') gold++;
          if (r.kind === 'resource-diamond') diamond++;
          if (r.kind === 'resource-wood') wood++;
          if (r.kind === 'resource-stone') stone++;
        }
      }
    }
    // The mountain-area rule itself is checked for every badge by expectSensible.
    expect(gold).toBeGreaterThan(0);
    expect(diamond).toBeLessThanOrEqual(gold);
    expect(gold).toBeLessThan(wood);
    expect(gold).toBeLessThan(stone);
  });

  it('keeps rice out of the top third of a cold-north World map', () => {
    let rice = 0;
    for (const seed of [1, 1234, 99, 7]) {
      const result = gen({ ...WORLD, seed, coldNorth: true, resources: 'many' });
      expectSensible(result, `cold ${seed}`);
      for (const r of (result.resources ?? []).filter((s) => s.kind === 'resource-rice')) {
        rice++;
        expect(Math.floor(r.y / CELL_SIZE), `cold ${seed} rice at ${r.x},${r.y}`).toBeGreaterThanOrEqual(Math.ceil(result.rows / 3));
      }
    }
    expect(rice).toBeGreaterThan(0);
  });

  it('places no gold, diamonds, iron, stone or coal without mountains, hills or rocky ground, and still places the rest', () => {
    for (const seed of [1, 1234, 99]) {
      const result = gen({ ...CLASSIC, seed, decorate: false });
      const biome = Uint8Array.from(result.biome, (b) =>
        b === BiomeCode.Rocks || b === BiomeCode.Snow || b === BiomeCode.Hills ? BiomeCode.Grass : b);
      const grid = { ...SIZE, columns: result.columns, rows: result.rows, terrain: result.terrain, biome };
      const placed = placeResources(seed, grid, [], 'many');
      expect(placed.length, `${seed}`).toBeGreaterThanOrEqual(RESOURCE_COUNTS.many[0]);
      const kinds = new Set<string>(placed.map((s) => s.kind));
      for (const kind of ['resource-gold', 'resource-diamond', 'resource-iron', 'resource-stone', 'resource-coal']) {
        expect(kinds.has(kind), `${seed} ${kind}`).toBe(false);
      }
      expect(kinds.size, `${seed} others placed`).toBeGreaterThanOrEqual(4);
    }
  });

  it('never puts grapes or wheat by a swamp, while rice takes the swamps', () => {
    const columns = 256, rows = 192;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Land);
    const biome = new Uint8Array(columns * rows).fill(BiomeCode.Grass);
    // Small swamps scattered over the grassland: many plains badges could catch one.
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      if (r % 24 < 5 && c % 24 < 5) biome[r * columns + c] = BiomeCode.Swamp;
    }
    const grid = { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome };
    const map = { columns, rows, terrain, biome, symbols: [] };
    let grapes = 0, rice = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const placed = placeResources(seed, grid, [], 'many');
      for (const r of placed) {
        const f = footprint(map, r);
        if (r.kind === 'resource-grapes') { grapes++; expect(f.swamp, `${seed} grapes`).toBe(0); }
        if (r.kind === 'resource-wheat') expect(f.swamp + f.forest, `${seed} wheat`).toBeLessThanOrEqual(0.15);
        if (r.kind === 'resource-rice') rice++;
      }
      expectSensible({ ...map, resources: placed }, `swamps ${seed}`);
    }
    expect(grapes).toBeGreaterThan(0);
    expect(rice).toBeGreaterThan(0);
  });

  it('places pigs, cattle and sheep on generated maps, in both placements', () => {
    const livestock = new Set(['resource-pigs', 'resource-cattle', 'resource-sheep']);
    const counts = new Map<string, number>();
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99, 7, 11]) {
        for (const r of gen({ ...base, seed, resources: 'many' }).resources ?? []) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
      }
    }
    for (const kind of livestock) expect(counts.get(kind) ?? 0, kind).toBeGreaterThan(0);
    let near = 0;
    for (const seed of [1, 1234, 99, 7]) {
      const result = gen({ ...WORLD, seed, settlements: 'many', resources: 'many', resourcePlacement: 'settlements' });
      near += (result.resources ?? []).filter((r) => livestock.has(r.kind)).length;
    }
    expect(near).toBeGreaterThan(0);
  });

  it('puts pigs at forest edges, cattle on open plains and sheep on grass or hill pasture, none of them by a swamp or among mountains', () => {
    const columns = 256, rows = 192;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Land);
    const biome = new Uint8Array(columns * rows).fill(BiomeCode.Grass);
    // Grassland with woods, hill country, small swamps and a rocky (mountain area) band.
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (c % 64 < 14 && r % 64 < 30) biome[i] = BiomeCode.Forest;
      else if (c >= 160 && c < 200) biome[i] = BiomeCode.Hills;
      else if (r % 40 < 4 && c % 40 >= 20 && c % 40 < 24) biome[i] = BiomeCode.Swamp;
      else if (c >= 220) biome[i] = BiomeCode.Rocks;
    }
    const grid = { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome };
    const map = { columns, rows, terrain, biome, symbols: [] };
    const seen = { pigs: 0, cattle: 0, sheep: 0, hillSheep: 0 };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const placed = placeResources(seed, grid, [], 'many');
      for (const r of placed) {
        const f = footprint(map, r);
        const at = `${seed} ${r.kind} at ${r.x},${r.y}`;
        if (r.kind === 'resource-pigs') {
          seen.pigs++;
          expect(f.forest, at).toBeGreaterThanOrEqual(0.15);
          expect(f.forest, at).toBeLessThanOrEqual(0.5);
          expect(f.plain, at).toBeGreaterThanOrEqual(0.5);
        }
        if (r.kind === 'resource-cattle') {
          seen.cattle++;
          expect(f.plain, at).toBeGreaterThanOrEqual(0.7);
          expect(f.forest + f.swamp, at).toBeLessThanOrEqual(0.15);
          expect(f.rocks, at).toBeLessThan(0.5);
        }
        if (r.kind === 'resource-sheep') {
          seen.sheep++;
          if (f.hills >= 0.5) seen.hillSheep++;
          expect(f.swamp, at).toBe(0);
          expect(f.rocks, at).toBeLessThan(0.5);
        }
      }
      expectSensible({ ...map, resources: placed }, `livestock ${seed}`);
    }
    expect(seen.pigs).toBeGreaterThan(0);
    expect(seen.cattle).toBeGreaterThan(0);
    expect(seen.sheep).toBeGreaterThan(0);
    expect(seen.hillSheep).toBeGreaterThan(0);
  });

  it('keeps cattle and sheep out of mountain areas marked by mountain symbols', () => {
    const columns = 256, rows = 192;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Land);
    const biome = new Uint8Array(columns * rows).fill(BiomeCode.Grass);
    const grid = { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome };
    // Pairs of mountains 40 units apart over the whole map: every cell within 56 units of two is mountain area.
    const mountains: PlacedSymbol[] = [];
    for (let y = 30; y < rows * CELL_SIZE; y += 160) for (let x = 30; x < columns * CELL_SIZE; x += 160) {
      mountains.push({ kind: 'mountain', x, y, scale: 1 }, { kind: 'mountain', x: x + 40, y, scale: 1 });
    }
    const map = { columns, rows, terrain, biome, symbols: mountains };
    let livestock = 0;
    for (const seed of [1, 2, 3, 4]) {
      const placed = placeResources(seed, grid, mountains, 'many');
      livestock += placed.filter((r) => r.kind === 'resource-cattle' || r.kind === 'resource-sheep').length;
      expectSensible({ ...map, resources: placed }, `mountains ${seed}`);
    }
    expect(livestock).toBeGreaterThan(0);
  });

  it('lists cattle cells near a river more often, so cattle prefer river plains', () => {
    const columns = 256, rows = 192;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Land);
    const biome = new Uint8Array(columns * rows).fill(BiomeCode.Grass);
    // Woods everywhere but a river plain (columns 40-63) and an equal dry plain (columns 160-183).
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      if (!((c >= 40 && c < 64) || (c >= 160 && c < 184))) biome[r * columns + c] = BiomeCode.Forest;
    }
    const riverCells = new Uint8Array(columns * rows);
    for (let r = 0; r < rows; r++) riverCells[r * columns + 52] = 1;
    const grid = { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome, riverCells };
    let byRiver = 0, dry = 0;
    for (let seed = 1; seed <= 30; seed++) {
      for (const r of placeResources(seed, grid, [], 'many').filter((s) => s.kind === 'resource-cattle')) {
        if (r.x < 100 * CELL_SIZE) byRiver++;
        else dry++;
      }
    }
    expect(byRiver).toBeGreaterThan(dry);
  });

  it('keeps generated resources clear of settlement and fortification drawings', () => {
    const large = new Set<string>(SYMBOL_CATEGORIES.filter((c) => c.id === 'settlements' || c.id === 'fortifications').flatMap((c) => [...c.kinds]));
    let checked = 0;
    for (const seed of [1, 1234, 99, 7]) {
      const result = gen({ ...WORLD, seed, resources: 'many' });
      for (const s of result.symbols.filter((symbol) => large.has(symbol.kind))) {
        for (const r of result.resources ?? []) {
          checked++;
          expect(Math.hypot(s.x - r.x, s.y - r.y), `${seed} ${r.kind} near ${s.kind}`).toBeGreaterThanOrEqual(Math.max(24, 32 * s.scale + 8));
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('is deterministic and places nothing where no cell suits a resource', () => {
    expect(gen({ ...WORLD, resources: 'some' }).resources).toEqual(generateLandmass({ ...WORLD, resources: 'some' }, SIZE).resources);
    expect(gen({ ...CLASSIC, resources: 'many' }).resources).toEqual(generateLandmass({ ...CLASSIC, resources: 'many' }, SIZE).resources);
    const near = { ...WORLD, seed: 7, settlements: 'many', resources: 'many', resourcePlacement: 'settlements' } as const;
    expect(gen(near).resources).toEqual(generateLandmass(near, SIZE).resources);
    const columns = 64, rows = 48;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
    const biome = new Uint8Array(columns * rows);
    expect(placeResources(1, { width: 256, height: 192, columns, rows, terrain, biome }, [], 'many')).toEqual([]);
    expect(placeResources(1, { width: 256, height: 192, columns, rows, terrain, biome }, [], 'none')).toEqual([]);
  });
});
