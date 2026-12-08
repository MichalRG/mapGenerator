import { BiomeCode, TerrainCode } from './catalog';
import { CREST_KINDS, isCrestKind } from './crests';
import {
  GENERATED_CREST_SCALE,
  LANDMASS_CREST_MIN_SHARE,
  MAX_LANDMASS_CRESTS,
  placeRegionCrests,
  validRegionAnchors,
} from './generated-crests';
import {
  SETTLEMENT_RESOURCE_MAX_DISTANCE,
  SETTLEMENT_RESOURCE_MIN_DISTANCE,
  placeSettlementResources,
  type ResourceGrid,
} from './generated-resources';
import { crestsModeOf, validateGenerationOptions } from './generation-options';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { regionAnchor } from './region-anchors';
import { hitTestRegion } from './region-geometry';
import type { PlacedRegion } from './regions';

/**
 * Crest modes (cities / regions with a landmass fallback) and resource placement (whole map / near
 * settlements) in the options and the generator (spec-mapgen-generator-crest-resource-modes).
 */

const MAP = { width: 1024, height: 768 };
const WORLD = { seed: 4242, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world' } as const;
const CLASSIC = { seed: 9, style: 'archipelago', landAmount: 0.4, decorate: true } as const;

async function digest(result: Partial<GeneratedLandmass>): Promise<string> {
  const json = JSON.stringify(result, (_key, value: unknown) => value instanceof Uint8Array ? Array.from(value) : value);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function landAt(result: GeneratedLandmass, x: number, y: number): boolean {
  return result.terrain[Math.floor(y / CELL_SIZE) * result.columns + Math.floor(x / CELL_SIZE)] === TerrainCode.Land;
}

describe('crest and resource modes: options', () => {
  it('maps legacy crests true to cities, false to off, and keeps the modes', () => {
    const at = (crests: unknown) => {
      const result = validateGenerationOptions({ seed: 1, crests });
      return result.ok ? result.options.crests : result.reason;
    };
    expect(at(true)).toBe('cities');
    expect(at(false)).toBeUndefined();
    expect(at('cities')).toBe('cities');
    expect(at('regions')).toBe('regions');
    expect(crestsModeOf({ crests: true })).toBe('cities');
    expect(crestsModeOf({ crests: false })).toBeNull();
    expect(crestsModeOf({})).toBeNull();
  });

  it('keeps resourcePlacement settlements, drops map, and rejects wrong values with a reason', () => {
    const ok = validateGenerationOptions({ seed: 1, resources: 'some', resourcePlacement: 'settlements' });
    expect(ok.ok && ok.options.resourcePlacement).toBe('settlements');
    const map = validateGenerationOptions({ seed: 1, resources: 'some', resourcePlacement: 'map' });
    expect(map.ok && Object.hasOwn(map.options, 'resourcePlacement')).toBe(false);
    expect(validateGenerationOptions({ seed: 1, crests: 'towns' })).toEqual({ ok: false, reason: expect.stringContaining('crests must be cities or regions') });
    expect(validateGenerationOptions({ seed: 1, crests: 1 })).toEqual({ ok: false, reason: expect.stringContaining('crests must be') });
    expect(validateGenerationOptions({ seed: 1, resources: 'some', resourcePlacement: 'x' })).toEqual({ ok: false, reason: 'resourcePlacement must be map or settlements' });
    expect(validateGenerationOptions({ seed: 1, resourcePlacement: 'settlements' })).toEqual({ ok: false, reason: 'resourcePlacement requires resources' });
    expect(validateGenerationOptions({ seed: 1, resources: 'none', resourcePlacement: 'map' })).toEqual({ ok: false, reason: 'resourcePlacement requires resources' });
  });
});

describe('crest and resource modes: generator output', () => {
  it('keeps crests and generation modes compatible with riverbank clearance', async () => {
    const legacy = { ...WORLD, crests: true, resources: 'some' } as const;
    const result = generateLandmass(legacy, MAP);
    const { columns, rows, terrain } = result;
    // Recorded before mountain headwaters. Seeded coastlines stay fixed while river-fed biomes
    // and downstream settlement and resource placement can change.
    expect(await digest({ columns, rows, terrain })).toBe('f2550644b45c4a8e46e0f9db8282d0c851958b93d637446b82a716bd0d94c4b3');
    const cleared = '195a542cd0b541f6967b0352478404e1d9d5ec31a47fb14f30c7008a46b3b48e';
    expect(await digest(result)).toBe(cleared);
    expect(await digest(generateLandmass({ ...legacy, crests: 'cities' }, MAP))).toBe(cleared);
    expect(await digest(generateLandmass({ ...legacy, crests: 'cities', resourcePlacement: 'map' }, MAP)))
      .toBe(cleared);
    const classic = { seed: 9, style: 'continents', landAmount: 0.4, decorate: true, resources: 'few', crests: true } as const;
    expect(await digest(generateLandmass(classic, MAP))).toBe('b1eb41820316f80b02ac5a77e2a30438b1588e4063806533c3a742cd7f138c54');
  });

  it('places one crest per region anchor, all different, and changes nothing else', () => {
    const anchors = [{ x: 200, y: 200, r: 150 }, { x: 520, y: 380, r: 150 }, { x: 800, y: 600, r: 150 }];
    const plain = generateLandmass(WORLD, MAP);
    const result = generateLandmass({ ...WORLD, crests: 'regions' }, MAP, undefined, anchors);
    const crests = result.crests ?? [];
    expect(crests.length).toBe(3);
    expect(new Set(crests.map((c) => c.kind)).size).toBe(3);
    crests.forEach((crest, i) => {
      expect(isCrestKind(crest.kind)).toBe(true);
      expect(crest.scale).toBe(GENERATED_CREST_SCALE);
      // At the anchor, or moved by at most one crest step off a name or town.
      expect(Math.abs(crest.x - anchors[i].x)).toBeLessThanOrEqual(33);
      expect(Math.abs(crest.y - anchors[i].y)).toBeLessThanOrEqual(38);
    });
    const { crests: _c, ...rest } = result;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(plain));
  });

  it('cycles the ten crests in a seed-shuffled order for more than ten regions', () => {
    const anchors = Array.from({ length: 12 }, (_, i) => ({ x: 80 + (i % 4) * 250, y: 120 + Math.floor(i / 4) * 250, r: 100 }));
    const kinds = (generateLandmass({ ...WORLD, crests: 'regions' }, MAP, undefined, anchors).crests ?? []).map((c) => c.kind);
    expect(kinds.length).toBe(12);
    expect(new Set(kinds.slice(0, 10)).size).toBe(CREST_KINDS.length);
    expect(kinds.slice(10)).toEqual(kinds.slice(0, 2));
    const other = (generateLandmass({ ...WORLD, seed: 99, crests: 'regions' }, MAP, undefined, anchors).crests ?? []).map((c) => c.kind);
    expect(other).not.toEqual(kinds);
  });

  it('without regions, places one crest per large landmass on its Land, largest first, for World and Classic', () => {
    for (const options of [{ ...WORLD, crests: 'regions' } as const, { ...CLASSIC, crests: 'regions' } as const]) {
      const result = generateLandmass(options, MAP);
      const crests = result.crests ?? [];
      expect(crests.length).toBeGreaterThan(0);
      expect(crests.length).toBeLessThanOrEqual(MAX_LANDMASS_CRESTS);
      expect(new Set(crests.map((c) => c.kind)).size).toBe(crests.length);
      for (const crest of crests) expect(landAt(result, crest.x, crest.y)).toBe(true);
      expect(generateLandmass(options, MAP, undefined, []).crests).toEqual(crests);
    }
    // The archipelago has more small islands than crests: only the large ones get one, at most ten.
    expect(generateLandmass({ ...CLASSIC, crests: 'regions' }, MAP).crests?.length).toBeGreaterThan(3);
  });

  it('gives each large landmass of a grid its crest at its centre and ignores small islets', () => {
    const columns = 100, rows = 60;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
    const fill = (c0: number, r0: number, c1: number, r1: number) => {
      for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) terrain[r * columns + c] = TerrainCode.Land;
    };
    fill(5, 5, 45, 45); // 1600 cells
    fill(60, 10, 90, 30); // 600 cells
    fill(70, 50, 72, 52); // 4 cells: below 2% of the land
    const crests = placeRegionCrests(1, { width: columns * CELL_SIZE, height: rows * CELL_SIZE }, { columns, rows, terrain }, undefined, [], []);
    expect(4 / 2204).toBeLessThan(LANDMASS_CREST_MIN_SHARE);
    // The middle cell of each square (the upper left one of the central four on an even side).
    expect(crests.map((c) => [c.x, c.y])).toEqual([[24.5 * CELL_SIZE, 24.5 * CELL_SIZE], [74.5 * CELL_SIZE, 19.5 * CELL_SIZE]]);
  });

  it('moves a region crest off a settlement name and keeps every crest on the map', () => {
    const grid = { columns: 256, rows: 192, terrain: new Uint8Array(256 * 192) };
    const name = { text: 'Highmoor', x: 300, y: 300, size: 20, font: 'serif', bold: false, italic: false, color: 'ink', halo: false, letterSpacing: 0 } as never;
    const [moved, edge] = placeRegionCrests(1, MAP, grid, [{ x: 300, y: 300, r: 200 }, { x: -50, y: 900, r: 0 }], [], [name]);
    expect(Math.hypot(moved.x - 300, moved.y - 300)).toBeGreaterThan(10);
    expect(edge.x).toBeGreaterThan(0);
    expect(edge.y).toBeLessThan(MAP.height);
  });

  it('accepts only lists of at most 500 plain finite anchors with a finite radius >= 0 as region anchors', () => {
    expect(validRegionAnchors([{ x: 1, y: 2, r: 0 }, { x: 1, y: 2, r: 30.5 }])).toBe(true);
    expect(validRegionAnchors([])).toBe(true);
    expect(validRegionAnchors([{ x: 1, y: 2 }])).toBe(false);
    expect(validRegionAnchors([{ x: 1, y: 2, r: -1 }])).toBe(false);
    expect(validRegionAnchors([{ x: 1, y: 2, r: Infinity }])).toBe(false);
    expect(validRegionAnchors([{ x: 1, y: 2, r: '5' }])).toBe(false);
    expect(validRegionAnchors([{ x: 1, y: Number.NaN, r: 1 }])).toBe(false);
    expect(validRegionAnchors([{ x: 1, y: 2, r: 1, z: 3 }])).toBe(false);
    expect(validRegionAnchors({ x: 1, y: 2, r: 1 })).toBe(false);
    expect(validRegionAnchors(Array.from({ length: 501 }, () => ({ x: 1, y: 1, r: 1 })))).toBe(false);
  });

  it('keeps a crest inside a narrow region when a settlement name covers its anchor', () => {
    // A horizontal band 60 units tall: too narrow to move the crest up, down or diagonally out of it.
    const band = { kind: 'region', color: 'violet', borderStyle: 'solid',
      points: [{ x: 200, y: 370 }, { x: 800, y: 370 }, { x: 800, y: 430 }, { x: 200, y: 430 }] } as PlacedRegion;
    const anchor = regionAnchor(band, MAP)!;
    expect(anchor.r).toBeGreaterThan(20);
    expect(anchor.r).toBeLessThan(40);
    const name = { text: 'Narrowmarch', x: anchor.x, y: anchor.y, size: 20, font: 'serif', bold: false, italic: false, color: 'ink', halo: false, letterSpacing: 0 } as never;
    const grid = { columns: 256, rows: 192, terrain: new Uint8Array(256 * 192) };
    const [crest] = placeRegionCrests(1, MAP, grid, [anchor], [], [name]);
    expect(hitTestRegion([band], crest, 1)).toBe(0);
    expect(Math.abs(crest.y - anchor.y)).toBeLessThan(30);
    // Without the radius limit the crest would have left the band to avoid the name.
    const [free] = placeRegionCrests(1, MAP, grid, [{ ...anchor, r: 1000 }], [], [name]);
    expect(Math.abs(free.y - anchor.y)).toBeGreaterThan(30);
  });

  it('gives exactly 10 of 12 equal landmasses a crest, the first ten', () => {
    const columns = 160, rows = 120;
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Sea);
    const centres: [number, number][] = [];
    for (let i = 0; i < 12; i++) {
      const c0 = 5 + (i % 4) * 38, r0 = 5 + Math.floor(i / 4) * 38;
      for (let r = r0; r < r0 + 30; r++) for (let c = c0; c < c0 + 30; c++) terrain[r * columns + c] = TerrainCode.Land;
      centres.push([(c0 + 14.5) * CELL_SIZE, (r0 + 14.5) * CELL_SIZE]);
    }
    const crests = placeRegionCrests(3, { width: columns * CELL_SIZE, height: rows * CELL_SIZE }, { columns, rows, terrain }, undefined, [], []);
    expect(crests.length).toBe(MAX_LANDMASS_CRESTS);
    expect(crests.map((c) => [c.x, c.y])).toEqual(centres.slice(0, 10));
  });
});

describe('crest and resource modes: region anchors', () => {
  const region = (points: { x: number; y: number }[]): PlacedRegion =>
    ({ kind: 'region', color: 'violet', borderStyle: 'solid', points }) as PlacedRegion;

  it('finds a point well inside a concave region and inside the map', () => {
    // A U shape: its centroid (in the notch) lies outside.
    const u = region([
      { x: 100, y: 100 }, { x: 160, y: 100 }, { x: 160, y: 300 }, { x: 340, y: 300 },
      { x: 340, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 400 }, { x: 100, y: 400 },
    ]);
    const anchor = regionAnchor(u, MAP)!;
    expect(anchor.y).toBeGreaterThan(300);
    expect(anchor.x).toBeGreaterThan(100);
    expect(anchor.x).toBeLessThan(400);
    const half = regionAnchor(region([{ x: -300, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 300 }, { x: -300, y: 300 }]), MAP)!;
    expect(half.x).toBeGreaterThan(0);
    expect(regionAnchor(region([{ x: -300, y: 100 }, { x: -100, y: 100 }, { x: -200, y: 300 }]), MAP)).toBeNull();
  });
});

describe('crest and resource modes: resources near settlements', () => {
  function plainGrid(columns: number, rows: number): ResourceGrid {
    const terrain = new Uint8Array(columns * rows).fill(TerrainCode.Land);
    const biome = new Uint8Array(columns * rows);
    // Forest on the left half, plains on the right: two terrains for a mix of kinds.
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns / 2; c++) biome[r * columns + c] = BiomeCode.Forest;
    return { width: columns * CELL_SIZE, height: rows * CELL_SIZE, columns, rows, terrain, biome };
  }

  it('places 1 per settlement (few), 1-2 (some) and 2-3 (many) in the ring, larger ones the upper value, kinds varied', () => {
    const grid = plainGrid(256, 192);
    // A large town on the forest edge, a plains town, and a town deep in the forest (wood only).
    const towns = [{ x: 512, y: 250, large: true }, { x: 850, y: 550, large: false }, { x: 200, y: 550, large: false }];
    for (const [amount, small, large] of [['some', 1, 2], ['many', 2, 3]] as const) {
      const placed = placeSettlementResources(5, grid, [], amount, towns);
      const owners = towns.map((town) => placed.filter((p) => Math.hypot(p.x - town.x, p.y - town.y) <= SETTLEMENT_RESOURCE_MAX_DISTANCE));
      expect(owners.map((list) => list.length)).toEqual([large, small, small]);
      expect(placed.length).toBe(large + 2 * small);
      for (const list of owners.slice(0, 2)) expect(new Set(list.map((p) => p.kind)).size).toBe(list.length);
      expect(owners[2].every((p) => p.kind === 'resource-wood')).toBe(true);
      for (const p of placed) {
        expect(Math.min(...towns.map((t) => Math.hypot(p.x - t.x, p.y - t.y)))).toBeGreaterThanOrEqual(SETTLEMENT_RESOURCE_MIN_DISTANCE);
      }
    }
    const few = placeSettlementResources(5, grid, [], 'few', towns);
    expect(few.length).toBe(3);
  });

  it('places Few near settlements as one each around the first 4-7 of 12 towns', () => {
    // About the reference map's Land share (40%): 8 Land rows in every 20, so the Few count is 4-7. The bands
    // are wide enough for a badge on land (resources keep their footprint off the water) and fish offshore.
    const grid = plainGrid(256, 192);
    for (let i = 0; i < grid.terrain.length; i++) if (Math.floor(i / 256) % 20 >= 8) grid.terrain[i] = TerrainCode.Sea;
    const towns = Array.from({ length: 12 }, (_, i) => ({ x: 150 + (i % 4) * 240, y: 150 + Math.floor(i / 4) * 230, large: i < 2 }));
    for (const seed of [1, 2, 3, 4, 5]) {
      const placed = placeSettlementResources(seed, grid, [], 'few', towns);
      expect(placed.length).toBeGreaterThanOrEqual(4);
      expect(placed.length).toBeLessThanOrEqual(7);
      // Resources are placed town by town in order, one each: the i-th lies in the ring of the i-th town.
      placed.forEach((p, i) => {
        const d = Math.hypot(p.x - towns[i].x, p.y - towns[i].y);
        expect(d).toBeGreaterThanOrEqual(SETTLEMENT_RESOURCE_MIN_DISTANCE);
        expect(d).toBeLessThanOrEqual(SETTLEMENT_RESOURCE_MAX_DISTANCE);
      });
      // The later towns get none: no resource lies inside their inner ring.
      for (const town of towns.slice(placed.length)) {
        expect(placed.every((p) => Math.hypot(p.x - town.x, p.y - town.y) > SETTLEMENT_RESOURCE_MIN_DISTANCE)).toBe(true);
      }
    }
    expect(placeSettlementResources(5, grid, [], 'some', [])).toEqual([]);
    expect(placeSettlementResources(5, grid, [], 'none', towns)).toEqual([]);
  });

  it('keeps every World resource within 150 units of a settlement, 1-2 per settlement, other output unchanged', () => {
    const options = { ...WORLD, settlements: 'some', resources: 'some' } as const;
    const map = generateLandmass(options, MAP);
    const near = generateLandmass({ ...options, resourcePlacement: 'settlements' }, MAP);
    const towns = near.symbols.slice(0, near.settlementCount);
    const resources = near.resources ?? [];
    expect(towns.length).toBeGreaterThan(0);
    expect(resources.length).toBeGreaterThanOrEqual(towns.length);
    expect(resources.length).toBeLessThanOrEqual(2 * towns.length);
    for (const resource of resources) {
      expect(Math.min(...towns.map((t) => Math.hypot(t.x - resource.x, t.y - resource.y)))).toBeLessThanOrEqual(SETTLEMENT_RESOURCE_MAX_DISTANCE);
    }
    const { resources: _a, ...nearRest } = near;
    const { resources: _b, ...mapRest } = map;
    expect(JSON.stringify(nearRest)).toBe(JSON.stringify(mapRest));
  });

  it('places no resources near settlements without settlements (Classic, or World with settlements none)', () => {
    expect(generateLandmass({ ...CLASSIC, resources: 'many', resourcePlacement: 'settlements' }, MAP).resources).toBeUndefined();
    expect(generateLandmass({ ...WORLD, settlements: 'none', resources: 'many', resourcePlacement: 'settlements' }, MAP).resources).toBeUndefined();
  });
});
