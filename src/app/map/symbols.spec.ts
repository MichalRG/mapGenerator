import { createMapProject } from './map-project';
import { isMonochromeSymbolKind, MONOCHROME_SYMBOL_SOURCES } from './symbol-categories';
import { INK } from './symbol-art';
import {
  DEFAULT_SYMBOL_KIND,
  DEFAULT_SYMBOL_SCALE,
  MAX_SYMBOLS,
  MAX_SYMBOL_SCALE,
  MIN_SYMBOL_SCALE,
  SYMBOL_CATALOG,
  SYMBOL_DESIGN_SIZE,
  SYMBOL_SCALE_STEP,
  clampToMap,
  hitTestSymbol,
  isInsideMap,
  isSymbolKind,
  normalizeSymbolScale,
  symbolEntry,
  type PlacedSymbol,
} from './symbols';

const EXPECTED_CATALOG: readonly (readonly [string, string])[] = [
  ['mountain', 'Mountain'],
  ['mountain-range', 'Mountain range'],
  ['conifer', 'Conifer tree'],
  ['deciduous', 'Deciduous tree'],
  ['castle', 'Castle'],
  ['bastion', 'Bastion'],
  ['tower', 'Tower'],
  ['city', 'City'],
  ['village', 'Village'],
  ['camp', 'Camp'],
  ['ruins', 'Ancient ruins'],
  ['port', 'Port'],
  ['temple', 'Temple'],
  ['cave', 'Cave entrance'],
  ['ship', 'Ship'],
  ['bridge', 'Bridge'],
  ['mountain-trio', 'Mountain trio'],
  ['snowy-peak', 'Snowy peak'],
  ['ice-mountains', 'Ice Mountains'],
  ['rock-mountains', 'Rock Mountains'],
  ['hill', 'Hill'],
  ['conifer-group', 'Conifer group'],
  ['deciduous-group', 'Deciduous group'],
  ['dead-tree', 'Dead tree'],
  ['hamlet', 'Hamlet'],
  ['town', 'Town'],
  ['sailing-ship', 'Sailing ship'],
  ['pirate-ship', 'Pirate ship'],
  ['big-fish', 'Big fish'],
  ['whirlpool', 'Whirlpool'],
  ['jungle-tree', 'Jungle tree'],
  ['palm-tree', 'Palm tree'],
  ['bush', 'Bush'],
  ['desert-bush', 'Desert bush'],
  ['oasis', 'Oasis'],
  ['fog', 'Fog'],
  ['cloud', 'Cloud'],
  ['dot', 'Dot'],
  ['big-dot', 'Big dot'],
  ['ringed-dot', 'Ringed dot'],
  ['double-ring', 'Double ring'],
  ['star-circle', 'Star circle'],
  ['square-dot', 'Square dot'],
  ['walled-town', 'Walled town'],
  ['castle-town', 'Castle town'],
  ['cathedral-city', 'Cathedral city'],
  ['market-town', 'Market town'],
  ['manor', 'Manor'],
  ['harbour-town', 'Harbour town'],
  ['blended-peak', 'Blended peak'],
  ['blended-range', 'Blended range'],
  ['foothills', 'Foothills'],
  ['shaded-peak', 'Shaded peak'],
  ['deer', 'Deer'],
  ['wolf', 'Wolf'],
  ['brown-bear', 'Brown bear'],
  ['polar-bear', 'Polar bear'],
  ['camel', 'Camel'],
  ['beaver', 'Beaver'],
  ['flying-dragon', 'Flying dragon'],
  ['griffin', 'Griffin'],
  ['eagle', 'Eagle'],
  ['sea-serpent', 'Sea serpent'],
  ['flat-conifer', 'Flat conifer'],
  ['flat-conifer-group', 'Flat conifer group'],
  ['flat-deciduous', 'Flat deciduous tree'],
  ['flat-deciduous-group', 'Flat deciduous group'],
  ['sketched-peak', 'Sketched peak'],
  ['sketched-range', 'Sketched range'],
  ['sketched-ridge', 'Sketched ridge'],
  ['sea-snake', 'Sea snake'],
  ['horse', 'Horse'],
  ['horse-herd', 'Wild horses'],
  ['mine', 'Mine'],
  ['iso-hamlet', '3D hamlet'],
  ['iso-village', '3D village'],
  ['iso-town', '3D town'],
  ['iso-city', '3D city'],
  ['iso-castle', '3D castle'],
  ['iso-port', '3D port'],
  ['iso-deciduous', '3D deciduous tree'],
  ['iso-deciduous-group', '3D deciduous trees'],
  ['iso-conifer', '3D conifer'],
  ['iso-conifer-group', '3D conifers'],
  ['iso-peak', '3D peak'],
  ['iso-peak-outlined', '3D peak (outlined)'],
  ['iso-snowy-peak', '3D snowy peak'],
  ['iso-snowy-peak-outlined', '3D snowy peak (outlined)'],
  ['iso-range', '3D mountain range'],
  ['iso-range-outlined', '3D mountain range (outlined)'],
  ['iso-hill', '3D hill'],
  ['iso-hill-outlined', '3D hill (outlined)'],
  ['iso-foothills', '3D foothills'],
  ['iso-foothills-outlined', '3D foothills (outlined)'],
  ['iso-snowy-hill', '3D snowy hill'],
  ['iso-snowy-foothills', '3D snowy foothills'],
  ['iso-tower', '3D tower'],
  ['iso-bastion', '3D bastion'],
  ['iso-ruins', '3D ruins'],
  ['iso-temple', '3D temple'],
  ['iso-cave', '3D cave'],
  ['iso-cave-outlined', '3D cave (outlined)'],
  ['iso-mine', '3D mine'],
  ['iso-mine-outlined', '3D mine (outlined)'],
  ['iso-bridge', '3D bridge'],
  ['iso-oasis', '3D oasis'],
  ['iso-ship', '3D ship'],
  ['iso-sailing-ship', '3D sailing ship'],
  ['iso-cloud', '3D cloud'],
  ['storm-cloud', 'Storm cloud'],
  ['tornado', 'Tornado'],
  ['volcano', 'Volcano'],
  ['sheep', 'Woolly sheep'],
  ['cow', 'Cow'],
  ['sea-waves', 'Sea waves'],
  ['crater', 'Crater'],
  ['stone-cottages', 'Stone cottages'],
  ['round-walled-town', 'Round walled town'],
  ['stone-watchtower', 'Stone watchtower'],
  ['hill-pair', 'Hill pair'],
  ['hill-range', 'Hill range'],
  ['desert-hill', 'Desert hill'],
  ['dune', 'Dune'],
  ['dune-pair', 'Dune pair'],
  ['dune-field', 'Dune field'],
  ['mountain-hills', 'Mountains and hills'],
  ['mountain-dunes', 'Mountains and dunes'],
  ['marker-battle', 'Battle'],
  ['marker-skull', 'Skull'],
  ['marker-pickaxe', 'Pickaxe'],
  ['marker-axe', 'Axe'],
  ['marker-scythe', 'Scythe'],
  ['marker-hammer', 'Hammer'],
  ['marker-bow', 'Bow'],
  ['marker-shield', 'Shield'],
  ['marker-flag', 'Flag'],
  ['marker-treasure', 'Treasure'],
  ['marker-x', 'X marks the spot'],
  ['marker-campfire', 'Campfire'],
  ['marker-quest', 'Quest'],
  ['marker-unknown', 'Unknown'],
  ['person-farmer-man', 'Farmer (man)'],
  ['person-farmer-woman', 'Farmer (woman)'],
  ['person-farmer-child', 'Farmer (child)'],
  ['person-warrior-man', 'Warrior (man)'],
  ['person-warrior-woman', 'Warrior (woman)'],
  ['person-shield-warrior-man', 'Shield warrior (man)'],
  ['person-shield-warrior-woman', 'Shield warrior (woman)'],
  ['person-archer-man', 'Bowman'],
  ['person-archer-woman', 'Bowwoman'],
  ['person-lord', 'Lord'],
  ['person-lady', 'Lady'],
  ['siege-engine', 'Siege engine'],
  ['beast-farmer-man', 'Beast farmer (male)'],
  ['beast-farmer-woman', 'Beast farmer (female)'],
  ['beast-farmer-child', 'Beast farmer (cub)'],
  ['beast-warrior-man', 'Beast warrior (male)'],
  ['beast-warrior-woman', 'Beast warrior (female)'],
  ['beast-shield-warrior-man', 'Beast shield warrior (male)'],
  ['beast-shield-warrior-woman', 'Beast shield warrior (female)'],
  ['beast-archer-man', 'Beast archer (male)'],
  ['beast-archer-woman', 'Beast archer (female)'],
  ['beast-chief', 'Beast chieftain'],
  ['beast-chieftess', 'Beast chieftess'],
  ['fruit-tree', 'Fruit tree'],
  ['fruit-trees', 'Orchard'],
  ['resource-wood', 'Wood'],
  ['resource-stone', 'Stone'],
  ['resource-iron', 'Iron'],
  ['resource-gold', 'Gold'],
  ['resource-coal', 'Coal'],
  ['resource-diamond', 'Diamond'],
  ['resource-wheat', 'Wheat'],
  ['resource-rice', 'Rice'],
  ['resource-fish', 'Fish'],
  ['resource-salt', 'Salt'],
  ['resource-grapes', 'Grapes'],
  ['resource-horses', 'Horses'],
  ['resource-pigs', 'Pigs'],
  ['resource-cattle', 'Cattle'],
  ['resource-sheep', 'Sheep'],
  ['crest-lion', 'Lion crest'],
  ['crest-eagle', 'Eagle crest'],
  ['crest-dragon', 'Dragon crest'],
  ['crest-tower', 'Tower crest'],
  ['crest-crown', 'Crown crest'],
  ['crest-swords', 'Swords crest'],
  ['crest-stag', 'Stag crest'],
  ['crest-rose', 'Rose crest'],
  ['crest-wolf', 'Wolf crest'],
  ['crest-anchor', 'Anchor crest'],
];
const KINDS = EXPECTED_CATALOG.map(([kind]) => kind);

const COMMAND_LENGTH: Record<string, number> = { M: 3, L: 3, Q: 5, C: 7, Z: 1 };

function sym(x: number, y: number, scale = 1): PlacedSymbol {
  return { kind: 'mountain', x, y, scale };
}

describe('symbol constants', () => {
  it('exports the pinned symbol constants', () => {
    expect(SYMBOL_DESIGN_SIZE).toBe(64);
    expect(MIN_SYMBOL_SCALE).toBe(0.25);
    expect(MAX_SYMBOL_SCALE).toBe(4);
    expect(DEFAULT_SYMBOL_SCALE).toBe(1);
    expect(SYMBOL_SCALE_STEP).toBe(0.05);
    expect(MAX_SYMBOLS).toBe(10000);
    expect(DEFAULT_SYMBOL_KIND).toBe('mountain');
  });

  it('types the project symbols slot as PlacedSymbol[] and starts it empty and unshared', () => {
    const a = createMapProject();
    const b = createMapProject();
    const slot: PlacedSymbol[] = a.symbols;
    expect(slot).toEqual([]);
    expect(a.symbols).not.toBe(b.symbols);
  });
});

describe('symbol catalog', () => {
  it('lists the shipped kinds and labels in the documented order including S2', () => {
    const additions = new Set(['sea-waves', 'crater', 'stone-cottages', 'round-walled-town', 'stone-watchtower']);
    const actual = SYMBOL_CATALOG.filter((e) => !isMonochromeSymbolKind(e.kind)).map((e) => [e.kind, e.label]);
    // The palette fixes the new entries' positions; the catalog preserves legacy relative ordering.
    expect(actual.filter(([kind]) => !additions.has(kind))).toEqual(
      EXPECTED_CATALOG.filter(([kind]) => !additions.has(kind)),
    );
    expect(actual.filter(([kind]) => additions.has(kind)).sort()).toEqual(
      EXPECTED_CATALOG.filter(([kind]) => additions.has(kind)).map(pair => [...pair]).sort(),
    );
  });

  it('adds a black-and-white catalog entry beside every settlement and fortification design', () => {
    const variants = SYMBOL_CATALOG.filter((entry) => isMonochromeSymbolKind(entry.kind));
    expect(variants.map(({ kind, label }) => [kind, label])).toEqual(MONOCHROME_SYMBOL_SOURCES.map((kind) => [
      `${kind}-monochrome`, `${symbolEntry(kind)!.label} (black and white)`,
    ]));
  });

  it('has unique, non-empty kinds and labels', () => {
    const kinds = SYMBOL_CATALOG.map((e) => e.kind as string);
    const labels = SYMBOL_CATALOG.map((e) => e.label);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(new Set(labels).size).toBe(labels.length);
    for (const entry of SYMBOL_CATALOG) {
      expect(entry.kind.length).toBeGreaterThan(0);
      expect(entry.label.trim().length).toBeGreaterThan(0);
    }
  });

  it('does not ship a sea monster', () => {
    expect(SYMBOL_CATALOG.some((e) => (e.kind as string) === 'sea-monster')).toBe(false);
    expect(SYMBOL_CATALOG.some((e) => /monster/i.test(e.label))).toBe(false);
  });

  it('uses a catalog kind as the default kind', () => {
    expect(KINDS).toContain(DEFAULT_SYMBOL_KIND);
  });
});

describe('symbol lookups', () => {
  it('symbolEntry returns the catalog entry for each shipped kind', () => {
    for (const kind of KINDS) {
      const found = symbolEntry(kind);
      expect(found, kind).toBeDefined();
      expect(found, kind).toBe(SYMBOL_CATALOG.find((e) => e.kind === kind));
    }
  });

  it('symbolEntry returns undefined for unknown kinds, prototype names and non-strings', () => {
    for (const value of ['dragon', 'sea-monster', '', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'Mountain', ' mountain']) {
      expect(symbolEntry(value), JSON.stringify(value)).toBeUndefined();
    }
    for (const value of [1, 0, null, undefined, {}, [], true, Symbol('mountain')]) {
      expect(symbolEntry(value), String(typeof value)).toBeUndefined();
    }
  });

  it('isSymbolKind is true exactly for the shipped kinds including S2', () => {
    for (const kind of KINDS) expect(isSymbolKind(kind), kind).toBe(true);
    for (const value of ['dragon', 'sea-monster', '', '__proto__', 'constructor', 'toString', 1, null, undefined, {}, []]) {
      expect(isSymbolKind(value), String(value)).toBe(false);
    }
  });

  it('does not read Object.prototype when looking kinds up', () => {
    Object.defineProperty(Object.prototype, 'dragon', {
      value: SYMBOL_CATALOG[0],
      configurable: true,
      enumerable: false,
      writable: true,
    });
    try {
      expect(symbolEntry('dragon')).toBeUndefined();
      expect(isSymbolKind('dragon')).toBe(false);
    } finally {
      delete (Object.prototype as unknown as Record<string, unknown>)['dragon'];
    }
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'dragon')).toBe(false);
  });
});

describe('normalizeSymbolScale', () => {
  it('snaps to the 0.05 step', () => {
    expect(normalizeSymbolScale(1.37, 1)).toBe(1.35);
    expect(normalizeSymbolScale(2.5, 1)).toBe(2.5);
    expect(normalizeSymbolScale(1, 2)).toBe(1);
  });

  it('shows no floating point noise', () => {
    expect(normalizeSymbolScale(0.1 + 0.2, 1)).toBe(0.3);
    for (let n = 0.25; n <= 4.0001; n += 0.01) {
      const result = normalizeSymbolScale(n, 1);
      expect(String(result), `input ${n}`).toMatch(/^\d+(\.\d{1,2})?$/);
      expect(result).toBeGreaterThanOrEqual(0.25);
      expect(result).toBeLessThanOrEqual(4);
    }
  });

  it('clamps to the minimum and maximum scale', () => {
    expect(normalizeSymbolScale(0.1, 1)).toBe(0.25);
    expect(normalizeSymbolScale(0, 1)).toBe(0.25);
    expect(normalizeSymbolScale(-5, 1)).toBe(0.25);
    expect(normalizeSymbolScale(9, 1)).toBe(4);
    expect(normalizeSymbolScale(4.01, 1)).toBe(4);
    expect(normalizeSymbolScale(0.25, 1)).toBe(0.25);
    expect(normalizeSymbolScale(4, 1)).toBe(4);
  });

  it('accepts numeric strings', () => {
    expect(normalizeSymbolScale('2.5', 1)).toBe(2.5);
    expect(normalizeSymbolScale('  2.5 ', 1)).toBe(2.5);
    expect(normalizeSymbolScale('1.37', 1)).toBe(1.35);
    expect(normalizeSymbolScale('9', 1)).toBe(4);
  });

  it('keeps the previous value for blank, non-numeric and non-finite input', () => {
    const previous = 1.5;
    for (const input of ['', '   ', '\t\n', 'abc', '1,5', NaN, Infinity, -Infinity, 'Infinity', null, undefined, {}, [], true, false]) {
      expect(normalizeSymbolScale(input, previous), String(input)).toBe(previous);
    }
  });
});

describe('symbol art invariants', () => {
  it('gives every catalog entry valid vector art with an ink outline and a flat fill', () => {
    for (const entry of SYMBOL_CATALOG) {
      const art = entry.art;
      expect(Array.isArray(art), entry.kind).toBe(true);
      expect(art.length, `${entry.kind} has shapes`).toBeGreaterThan(0);
      if (['dot', 'big-dot', 'square-dot'].includes(entry.kind)) {
        expect(art.every((s) => s.fill === INK && s.stroke === null), entry.kind).toBe(true);
      } else if (['double-ring'].includes(entry.kind)) {
        expect(art.every((s) => s.fill === null && s.stroke === INK), entry.kind).toBe(true);
      } else if (entry.kind === 'fog') {
        expect(art.every((s) => s.fill !== null && s.stroke === null), 'Fog is filled mist without ink outlines').toBe(true);
      } else {
        expect(art.some((s) => s.fill !== null), `${entry.kind} has a filled shape`).toBe(true);
        const ink = isMonochromeSymbolKind(entry.kind) ? '#000000' : INK;
        expect(art.some((s) => s.stroke === ink), `${entry.kind} has an ink stroke`).toBe(true);
      }
      for (const shape of art) {
        expect(shape.path.length, `${entry.kind} path`).toBeGreaterThan(0);
        expect(shape.path[0][0], `${entry.kind} path starts with M`).toBe('M');
        for (const command of shape.path) {
          const parts = command as readonly (string | number)[];
          const letter = String(parts[0]);
          expect(COMMAND_LENGTH[letter], `${entry.kind} command ${letter}`).toBeDefined();
          expect(parts.length, `${entry.kind} command ${letter} arity`).toBe(COMMAND_LENGTH[letter]);
          for (const value of parts.slice(1)) {
            expect(typeof value, `${entry.kind} coordinate type`).toBe('number');
            expect(Number.isFinite(value), `${entry.kind} coordinate finite`).toBe(true);
            expect(value as number, `${entry.kind} coordinate in range`).toBeGreaterThanOrEqual(0);
            expect(value as number, `${entry.kind} coordinate in range`).toBeLessThanOrEqual(64);
          }
        }
        for (const colour of [shape.fill, shape.stroke]) {
          if (colour !== null) expect(colour, `${entry.kind} colour`).toMatch(/^#[0-9a-f]{6}$/i);
        }
        if (shape.width !== undefined) {
          expect(Number.isFinite(shape.width), `${entry.kind} width finite`).toBe(true);
          expect(shape.width, `${entry.kind} width positive`).toBeGreaterThan(0);
        }
        expect(shape.fill !== null || shape.stroke !== null, `${entry.kind} shape is visible`).toBe(true);
      }
    }
  });

  it('uses the pinned ink colour', () => {
    expect(INK).toBe('#2b2118');
  });

  it('gives every kind its own artwork', () => {
    const serialized = SYMBOL_CATALOG.map((e) => JSON.stringify(e.art));
    expect(new Set(serialized).size).toBe(SYMBOL_CATALOG.length);
  });
});

describe('hitTestSymbol', () => {
  it('returns -1 for an empty list', () => {
    expect(hitTestSymbol([], { x: 10, y: 10 })).toBe(-1);
  });

  it('returns the index of the symbol whose box contains the point', () => {
    const symbols = [sym(100, 100), sym(300, 300)];
    expect(hitTestSymbol(symbols, { x: 100, y: 100 })).toBe(0);
    expect(hitTestSymbol(symbols, { x: 310, y: 290 })).toBe(1);
  });

  it('O1 returns the rightmost original index when equal-y boxes overlap', () => {
    const symbols = [sym(50, 50), sym(60, 50), sym(55, 50)];
    expect(hitTestSymbol(symbols, { x: 55, y: 50 })).toBe(1);
    // Only the first box reaches x = 20.
    expect(hitTestSymbol(symbols, { x: 20, y: 50 })).toBe(0);
    // The last symbol's box is outside here, so the next highest hit wins.
    expect(hitTestSymbol(symbols, { x: 90, y: 50 })).toBe(1);
  });

  it('includes the box edges at x and y plus or minus 32 times the scale', () => {
    const symbols = [sym(100, 100, 2)];
    for (const [x, y] of [
      [36, 100],
      [164, 100],
      [100, 36],
      [100, 164],
      [36, 36],
      [164, 164],
    ]) {
      expect(hitTestSymbol(symbols, { x, y }), `${x},${y}`).toBe(0);
    }
  });

  it('misses just outside each edge', () => {
    const symbols = [sym(100, 100, 2)];
    for (const [x, y] of [
      [35.999, 100],
      [164.001, 100],
      [100, 35.999],
      [100, 164.001],
    ]) {
      expect(hitTestSymbol(symbols, { x, y }), `${x},${y}`).toBe(-1);
    }
  });

  it('scales the box with the symbol scale', () => {
    const half = hitTestSymbol([sym(100, 100, 0.5)], { x: 116, y: 100 });
    const outside = hitTestSymbol([sym(100, 100, 0.5)], { x: 116.5, y: 100 });
    expect(half).toBe(0);
    expect(outside).toBe(-1);
  });

  it('returns -1 for a point outside every box', () => {
    expect(hitTestSymbol([sym(100, 100), sym(500, 500)], { x: 300, y: 300 })).toBe(-1);
  });

  it('returns -1 when x or y is not finite', () => {
    const symbols = [sym(100, 100, 4)];
    for (const point of [
      { x: NaN, y: 100 },
      { x: 100, y: NaN },
      { x: Infinity, y: 100 },
      { x: 100, y: -Infinity },
      { x: -Infinity, y: Infinity },
    ]) {
      expect(hitTestSymbol(symbols, point), JSON.stringify(point)).toBe(-1);
    }
  });
});

describe('isInsideMap and clampToMap', () => {
  const project = createMapProject({ width: 200, height: 100 });

  it('isInsideMap is true on the corners and inside', () => {
    for (const [x, y] of [
      [0, 0],
      [200, 0],
      [0, 100],
      [200, 100],
      [100, 50],
    ]) {
      expect(isInsideMap(project, { x, y }), `${x},${y}`).toBe(true);
    }
  });

  it('isInsideMap is false outside the map', () => {
    for (const [x, y] of [
      [-0.001, 50],
      [200.001, 50],
      [100, -0.001],
      [100, 100.001],
      [-10, -10],
    ]) {
      expect(isInsideMap(project, { x, y }), `${x},${y}`).toBe(false);
    }
  });

  it('isInsideMap is false for non-finite coordinates', () => {
    for (const point of [
      { x: NaN, y: 10 },
      { x: 10, y: NaN },
      { x: Infinity, y: 10 },
      { x: 10, y: -Infinity },
    ]) {
      expect(isInsideMap(project, point), JSON.stringify(point)).toBe(false);
    }
  });

  it('clampToMap clamps each side to [0, width] and [0, height]', () => {
    expect(clampToMap(project, { x: -5, y: -7 })).toEqual({ x: 0, y: 0 });
    expect(clampToMap(project, { x: 999, y: 999 })).toEqual({ x: 200, y: 100 });
    expect(clampToMap(project, { x: 250, y: 40 })).toEqual({ x: 200, y: 40 });
    expect(clampToMap(project, { x: 30, y: -1 })).toEqual({ x: 30, y: 0 });
    expect(clampToMap(project, { x: 30.5, y: 99.5 })).toEqual({ x: 30.5, y: 99.5 });
  });

  it('clampToMap returns a new point and leaves its input alone', () => {
    const input = { x: -5, y: 500 };
    const out = clampToMap(project, input);
    expect(out).not.toBe(input);
    expect(input).toEqual({ x: -5, y: 500 });
    const inside = { x: 10, y: 10 };
    expect(clampToMap(project, inside)).not.toBe(inside);
  });
});
