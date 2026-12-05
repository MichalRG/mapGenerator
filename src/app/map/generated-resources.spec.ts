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

  it('puts every resource on matching terrain, spaced from the others and from the generated symbols', () => {
    const rocky: number[] = [BiomeCode.Rocks, BiomeCode.Hills];
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99]) {
        const result = gen({ ...base, seed, resources: 'many' });
        const resources = result.resources ?? [];
        const kinds = new Set(resources.map((s) => s.kind));
        expect(kinds.size, `${seed} mixes kinds`).toBeGreaterThanOrEqual(6);
        resources.forEach((r, i) => {
          expect(isResourceKind(r.kind)).toBe(true);
          expect(r.scale).toBe(1);
          const { terrain, biome } = cellAt(result, r);
          const at = `${seed} ${r.kind} at ${r.x},${r.y}`;
          if (r.kind === 'resource-fish') expect(terrain, at).not.toBe(TerrainCode.Land);
          else expect(terrain, at).toBe(TerrainCode.Land);
          if (r.kind === 'resource-wood') expect(biome, at).toBe(BiomeCode.Forest);
          if (r.kind === 'resource-stone' || r.kind === 'resource-iron' || r.kind === 'resource-gold') expect(rocky, at).toContain(biome);
          if (r.kind === 'resource-coal') expect(biome, at).toBe(BiomeCode.Hills);
          if (r.kind === 'resource-wheat' || r.kind === 'resource-horses') expect([BiomeCode.Grass, BiomeCode.None] as number[], at).toContain(biome);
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

  it('puts every generated resource on a cell that suits its kind', () => {
    for (const base of [CLASSIC, WORLD]) {
      for (const seed of [1, 1234, 99, 7]) {
        const result = gen({ ...base, seed, resources: 'many' });
        const { columns, rows, terrain, biome } = result;
        const rivers = (result.paths ?? []).filter((p) => p.kind === 'river');
        const isLand = (i: number): boolean => terrain[i] === TerrainCode.Land;
        // Steps to the nearest matching cell, as the generator's 4-neighbour search (capped at 8).
        const steps = (c: number, r: number, match: (i: number) => boolean): number => {
          let best = 8;
          for (let dr = -7; dr <= 7; dr++) for (let dc = -7; dc <= 7; dc++) {
            const cc = c + dc, rr = r + dr, d = Math.abs(dc) + Math.abs(dr);
            if (d < best && cc >= 0 && rr >= 0 && cc < columns && rr < rows && match(rr * columns + cc)) best = d;
          }
          return best;
        };
        for (const res of result.resources ?? []) {
          const c = Math.floor(res.x / CELL_SIZE), r = Math.floor(res.y / CELL_SIZE), i = r * columns + c, b = biome[i];
          const at = `${base.generator ?? 'classic'} ${seed} ${res.kind} at ${c},${r}`;
          expect(c >= 5 && r >= 5 && c < columns - 5 && r < rows - 5, `${at} away from the frame`).toBe(true);
          const plain = b === BiomeCode.Grass || b === BiomeCode.None;
          const rocky = b === BiomeCode.Rocks || b === BiomeCode.Hills;
          const toSnow = steps(c, r, (j) => isLand(j) && biome[j] === BiomeCode.Snow);
          const nearRiver = rivers.some((p) => p.points.some((q) => Math.hypot(q.x - res.x, q.y - res.y) <= 4 * CELL_SIZE));
          const suits: Record<string, boolean> = {
            'resource-fish': !isLand(i) && steps(c, r, isLand) >= 3 && steps(c, r, isLand) <= 5,
            'resource-wood': isLand(i) && b === BiomeCode.Forest,
            'resource-stone': isLand(i) && rocky,
            'resource-iron': isLand(i) && rocky,
            'resource-gold': isLand(i) && rocky,
            'resource-coal': isLand(i) && b === BiomeCode.Hills,
            'resource-diamond': isLand(i) && (b === BiomeCode.Rocks ||
              (b === BiomeCode.Snow && steps(c, r, (j) => isLand(j) && (biome[j] === BiomeCode.Rocks || biome[j] === BiomeCode.Hills)) <= 2) ||
              (rocky && toSnow <= 2)),
            'resource-wheat': isLand(i) && plain,
            'resource-horses': isLand(i) && plain,
            'resource-rice': isLand(i) && (b === BiomeCode.Swamp || (plain && (steps(c, r, (j) => !isLand(j)) <= 2 || nearRiver))),
            'resource-salt': isLand(i) && (b === BiomeCode.Sand ||
              (b !== BiomeCode.Snow && steps(c, r, (j) => terrain[j] === TerrainCode.Sea) >= 2 && steps(c, r, (j) => terrain[j] === TerrainCode.Sea) <= 3)),
            'resource-grapes': isLand(i) && (b === BiomeCode.Grass || b === BiomeCode.Hills) && r >= Math.floor(rows * 0.35) && toSnow >= 8,
          };
          expect(suits[res.kind], at).toBe(true);
        }
      }
    }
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
    const columns = 64, rows = 48;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
    const biome = new Uint8Array(columns * rows);
    expect(placeResources(1, { width: 256, height: 192, columns, rows, terrain, biome }, [], 'many')).toEqual([]);
    expect(placeResources(1, { width: 256, height: 192, columns, rows, terrain, biome }, [], 'none')).toEqual([]);
  });
});
