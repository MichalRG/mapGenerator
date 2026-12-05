import { CREST_KINDS, isCrestKind } from './crests';
import { CREST_SALT, GENERATED_CREST_SCALE, placeCrests } from './generated-crests';
import { RESOURCE_SYMBOL_SPACING } from './generated-resources';
import { generateLandmass } from './landmass';
import type { PlacedLabel } from './labels';
import type { PlacedSymbol } from './symbols';
import type { WorldSettlementSite } from './world-settlements';

/** Generated crests (spec-mapgen-crests-layer): placement by the largest settlements and the generator option. */

const MAP = { width: 1024, height: 768 };
const site = (x: number, y: number, tier: WorldSettlementSite['tier']): WorldSettlementSite => ({ x, y, tier, coastal: false });
const town = (kind: string, x: number, y: number, scale: number): PlacedSymbol => ({ kind: kind as PlacedSymbol['kind'], x, y, scale });
const label = (text: string, x: number, y: number): PlacedLabel => ({
  text, x, y, size: 20, font: 'serif', bold: false, italic: false, color: 'ink', halo: false, letterSpacing: 0,
} as PlacedLabel);

describe('placeCrests', () => {
  const sites = [
    site(100, 100, 'small'), site(300, 300, 'capital'), site(500, 200, 'medium'), site(700, 400, 'large'),
    site(200, 600, 'large'), site(800, 650, 'small'), site(600, 600, 'medium'), site(900, 150, 'small'),
  ];
  const towns = [
    town('village', 100, 100, 0.75), town('cathedral-city', 300, 300, 1.6), town('market-town', 500, 200, 1),
    town('harbour-town', 700, 400, 1.3), town('castle-town', 200, 600, 1.3), town('hamlet', 800, 650, 0.75),
    town('walled-town', 600, 600, 1), town('manor', 900, 150, 0.75),
  ];

  it('places 3 to 6 different built-in crests at full opacity next to the largest settlements, cities and castle towns first', () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const crests = placeCrests(seed, MAP, sites, towns, []);
      counts.add(crests.length);
      expect(crests.length).toBeGreaterThanOrEqual(3);
      expect(crests.length).toBeLessThanOrEqual(6);
      expect(new Set(crests.map((c) => c.kind)).size).toBe(crests.length);
      for (const crest of crests) {
        expect(isCrestKind(crest.kind)).toBe(true);
        expect(crest.scale).toBe(GENERATED_CREST_SCALE);
        expect(crest.opacity).toBeUndefined();
      }
      // The capital first, then the large castle town before the large harbour town, then the medium walled town.
      const owners = crests.map((c) => towns.reduce((best, t) => Math.hypot(t.x - c.x, t.y - c.y) < Math.hypot(best.x - c.x, best.y - c.y) ? t : best));
      expect(owners.map((t) => t.kind)).toEqual(
        ['cathedral-city', 'castle-town', 'harbour-town', 'walled-town', 'market-town', 'village'].slice(0, crests.length));
    }
    expect(counts.size).toBeGreaterThan(1);
  });

  it('offsets a crest to the upper right of its settlement, and elsewhere when a name would be covered', () => {
    const one = [site(400, 400, 'capital')];
    const city = [town('cathedral-city', 400, 400, 1.6)];
    const [free] = placeCrests(7, MAP, one, city, []);
    expect(free.x).toBeGreaterThan(400);
    expect(free.y).toBeLessThan(400);
    const [moved] = placeCrests(7, MAP, one, city, [label('Highgarden', free.x, free.y)]);
    expect(moved.kind).toBe(free.kind);
    expect(moved.x === free.x && moved.y === free.y).toBe(false);
    expect(Math.hypot(moved.x - 400, moved.y - 400)).toBeLessThan(80);
  });

  it('keeps every crest on the map, even by a settlement at the edge', () => {
    const edge = [site(1020, 4, 'capital'), site(2, 760, 'large'), site(512, 384, 'medium')];
    const towns3 = [town('cathedral-city', 1020, 4, 1.6), town('castle-town', 2, 760, 1.3), town('town', 512, 384, 1)];
    for (const crest of placeCrests(3, MAP, edge, towns3, [])) {
      expect(crest.x).toBeGreaterThanOrEqual(0);
      expect(crest.x).toBeLessThanOrEqual(MAP.width);
      expect(crest.y).toBeGreaterThanOrEqual(0);
      expect(crest.y).toBeLessThanOrEqual(MAP.height);
    }
  });

  it('keeps the crests of two close settlements at the top edge apart, even when both fall back', () => {
    const top = [site(500, 10, 'capital'), site(520, 10, 'large')];
    const pair = [town('town', 500, 10, 1), town('town', 520, 10, 1)];
    const crests = placeCrests(11, MAP, top, pair, []);
    expect(crests.length).toBe(2);
    const box = (c: PlacedSymbol) => ({ left: c.x - 14, right: c.x + 14, top: c.y - 16.8, bottom: c.y + 16.8 });
    const [a, b] = crests.map(box);
    const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    expect(overlap).toBe(false);
    for (const c of [a, b]) expect(c.top).toBeGreaterThanOrEqual(0);
  });

  it('places nothing without settlements and is deterministic for a seed', () => {
    expect(placeCrests(5, MAP, [], [], [])).toEqual([]);
    expect(placeCrests(5, MAP, sites, towns, [])).toEqual(placeCrests(5, MAP, sites, towns, []));
    expect(CREST_SALT).toBe(96);
    expect(CREST_KINDS.length).toBe(10);
  });
});

describe('generateLandmass with crests', () => {
  const WORLD = { seed: 4242, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world' } as const;

  it('adds 3 to 6 crests by the largest settlements of a World map, and leaves every other output unchanged', () => {
    const plain = generateLandmass({ ...WORLD }, MAP);
    const withCrests = generateLandmass({ ...WORLD, crests: true }, MAP);
    const crests = withCrests.crests ?? [];
    expect(crests.length).toBeGreaterThanOrEqual(3);
    expect(crests.length).toBeLessThanOrEqual(Math.min(6, plain.settlementCount ?? 0));
    const settlements = plain.symbols.slice(0, plain.settlementCount);
    for (const crest of crests) {
      const nearest = Math.min(...settlements.map((s) => Math.hypot(s.x - crest.x, s.y - crest.y)));
      expect(nearest).toBeLessThan(80);
    }
    const { crests: _crests, ...rest } = withCrests;
    expect(JSON.stringify(rest)).toBe(JSON.stringify(plain));
  });

  it('keeps generated resources clear of the crests, and changes nothing else', () => {
    const off = generateLandmass({ ...WORLD, resources: 'some', crests: false }, MAP);
    const on = generateLandmass({ ...WORLD, resources: 'some', crests: true }, MAP);
    const crests = on.crests ?? [];
    expect(crests.length).toBeGreaterThanOrEqual(3);
    expect((on.resources ?? []).length).toBeGreaterThan(0);
    for (const resource of on.resources ?? []) {
      for (const crest of crests) {
        expect(Math.hypot(resource.x - crest.x, resource.y - crest.y), resource.kind).toBeGreaterThanOrEqual(RESOURCE_SYMBOL_SPACING);
      }
    }
    const { crests: _c, resources: _r, ...onRest } = on;
    const { resources: _r2, ...offRest } = off;
    expect(JSON.stringify(onRest)).toBe(JSON.stringify(offRest));
  });

  it('is byte-identical without the option or with it false, and adds nothing for Classic or without settlements', () => {
    const plain = JSON.stringify(generateLandmass({ ...WORLD }, MAP));
    expect(JSON.stringify(generateLandmass({ ...WORLD, crests: false }, MAP))).toBe(plain);
    const classic = { seed: 4242, style: 'continents', landAmount: 0.4, decorate: true } as const;
    expect(JSON.stringify(generateLandmass({ ...classic, crests: true }, MAP))).toBe(JSON.stringify(generateLandmass(classic, MAP)));
    expect(generateLandmass({ ...WORLD, settlements: 'none', crests: true }, MAP).crests).toBeUndefined();
  });
});
