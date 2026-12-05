import type { Brush } from './brush';
import { BiomeCode, TerrainCode } from './catalog';
import {
  generationBlockingLayers,
  generationLockedMessage,
  isCellPaintAllowed,
  terrainLocks,
  type TerrainLocks,
} from './layer-locks';
import { MAP_LAYERS, type MapLayer } from './layers';

/**
 * The pure layer-lock rules of P1 LAYERS L2 (the specs the L2 plan named and L3 adds): which cells a
 * brush may paint under a Land or Water lock, the terrain locks of a locked list, the locked layers
 * that block a generation and the Generate message that names them. They test existing behaviour.
 */

interface NamedBrush {
  name: string;
  brush: Brush;
}

const BRUSHES: NamedBrush[] = [
  { name: 'Land', brush: { kind: 'terrain', terrain: TerrainCode.Land } },
  { name: 'Water', brush: { kind: 'terrain', terrain: TerrainCode.Water } },
  { name: 'Sea', brush: { kind: 'terrain', terrain: TerrainCode.Sea } },
  { name: 'Grass', brush: { kind: 'biome', biome: BiomeCode.Grass } },
  { name: 'Sand', brush: { kind: 'biome', biome: BiomeCode.Sand } },
  { name: 'Rocks', brush: { kind: 'biome', biome: BiomeCode.Rocks } },
  { name: 'Forest', brush: { kind: 'biome', biome: BiomeCode.Forest } },
  { name: 'Snow', brush: { kind: 'biome', biome: BiomeCode.Snow } },
  { name: 'Swamp', brush: { kind: 'biome', biome: BiomeCode.Swamp } },
  { name: 'Hills', brush: { kind: 'biome', biome: BiomeCode.Hills } },
];

interface NamedCell {
  name: string;
  terrain: number;
  biome: number;
}

const CELLS: NamedCell[] = [
  { name: 'Sea', terrain: TerrainCode.Sea, biome: BiomeCode.None },
  { name: 'Water', terrain: TerrainCode.Water, biome: BiomeCode.None },
  { name: 'Land with no biome', terrain: TerrainCode.Land, biome: BiomeCode.None },
  { name: 'Land with Grass', terrain: TerrainCode.Land, biome: BiomeCode.Grass },
  { name: 'Land with Forest', terrain: TerrainCode.Land, biome: BiomeCode.Forest },
];

interface NamedLocks {
  name: string;
  locks: TerrainLocks;
}

const LOCKS: NamedLocks[] = [
  { name: 'no lock', locks: { land: false, water: false } },
  { name: 'Land locked', locks: { land: true, water: false } },
  { name: 'Water locked', locks: { land: false, water: true } },
  { name: 'both locked', locks: { land: true, water: true } },
];

/** The documented L2 rule: false when the cell's current area or the area of the brush result is locked. */
function expectedAllowed(brush: Brush, cell: NamedCell, locks: TerrainLocks): boolean {
  const isLand = cell.terrain === TerrainCode.Land;
  const resultIsLand =
    brush.kind === 'terrain' ? brush.terrain === TerrainCode.Land : isLand;
  const areaLocked = (land: boolean): boolean => (land ? locks.land : locks.water);
  return !areaLocked(isLand) && !areaLocked(resultIsLand);
}

describe('isCellPaintAllowed', () => {
  for (const { name, brush } of BRUSHES) {
    it(`gives the documented answer for the ${name} brush on every cell under every lock combination`, () => {
      for (const cell of CELLS) {
        for (const { name: lockName, locks } of LOCKS) {
          expect(
            isCellPaintAllowed(brush, cell.terrain, cell.biome, locks),
            `${name} brush on ${cell.name} with ${lockName}`,
          ).toBe(expectedAllowed(brush, cell, locks));
        }
      }
    });
  }

  it('allows every brush on every cell when nothing is locked', () => {
    for (const { brush } of BRUSHES) {
      for (const cell of CELLS) {
        expect(isCellPaintAllowed(brush, cell.terrain, cell.biome, { land: false, water: false })).toBe(true);
      }
    }
  });

  it('refuses every brush on every cell when Land and Water are both locked', () => {
    for (const { name, brush } of BRUSHES) {
      for (const cell of CELLS) {
        expect(isCellPaintAllowed(brush, cell.terrain, cell.biome, { land: true, water: true }), `${name} on ${cell.name}`).toBe(false);
      }
    }
  });

  it('refuses a Land cell and a non-Land cell under the Land brush while Land is locked, but allows biome brushes on Water and Sea', () => {
    const locks = { land: true, water: false };
    const land: Brush = { kind: 'terrain', terrain: TerrainCode.Land };
    expect(isCellPaintAllowed(land, TerrainCode.Land, BiomeCode.Grass, locks)).toBe(false);
    expect(isCellPaintAllowed(land, TerrainCode.Water, BiomeCode.None, locks)).toBe(false);
    expect(isCellPaintAllowed(land, TerrainCode.Sea, BiomeCode.None, locks)).toBe(false);
    const forest: Brush = { kind: 'biome', biome: BiomeCode.Forest };
    expect(isCellPaintAllowed(forest, TerrainCode.Water, BiomeCode.None, locks)).toBe(true);
    expect(isCellPaintAllowed(forest, TerrainCode.Sea, BiomeCode.None, locks)).toBe(true);
    expect(isCellPaintAllowed(forest, TerrainCode.Land, BiomeCode.Grass, locks)).toBe(false);
  });

  it('refuses a Land cell under the Water and Sea brushes while Water is locked, but allows biome brushes on Land', () => {
    const locks = { land: false, water: true };
    const water: Brush = { kind: 'terrain', terrain: TerrainCode.Water };
    const sea: Brush = { kind: 'terrain', terrain: TerrainCode.Sea };
    expect(isCellPaintAllowed(water, TerrainCode.Land, BiomeCode.Grass, locks)).toBe(false);
    expect(isCellPaintAllowed(sea, TerrainCode.Land, BiomeCode.Grass, locks)).toBe(false);
    expect(isCellPaintAllowed(water, TerrainCode.Sea, BiomeCode.None, locks)).toBe(false);
    expect(isCellPaintAllowed(sea, TerrainCode.Water, BiomeCode.None, locks)).toBe(false);
    const hills: Brush = { kind: 'biome', biome: BiomeCode.Hills };
    expect(isCellPaintAllowed(hills, TerrainCode.Land, BiomeCode.Grass, locks)).toBe(true);
    expect(isCellPaintAllowed(hills, TerrainCode.Sea, BiomeCode.None, locks)).toBe(false);
    const land: Brush = { kind: 'terrain', terrain: TerrainCode.Land };
    expect(isCellPaintAllowed(land, TerrainCode.Land, BiomeCode.Grass, locks)).toBe(true);
  });
});

describe('terrainLocks', () => {
  const cases: Array<{ name: string; locked: MapLayer[]; expected: TerrainLocks }> = [
    { name: 'an empty list', locked: [], expected: { land: false, water: false } },
    { name: 'Land', locked: ['land'], expected: { land: true, water: false } },
    { name: 'Water', locked: ['water'], expected: { land: false, water: true } },
    { name: 'Land and Water', locked: ['land', 'water'], expected: { land: true, water: true } },
    { name: 'Water and Land in the other order', locked: ['water', 'land'], expected: { land: true, water: true } },
    { name: 'item layers only', locked: ['labels', 'symbols', 'paths'], expected: { land: false, water: false } },
    { name: 'item layers with Water', locked: ['symbols', 'water'], expected: { land: false, water: true } },
    { name: 'all six layers', locked: [...MAP_LAYERS], expected: { land: true, water: true } },
  ];
  for (const c of cases) {
    it(`reads ${c.name}`, () => {
      expect(terrainLocks(c.locked)).toEqual(c.expected);
    });
  }
});

describe('generationBlockingLayers', () => {
  const ALL: MapLayer[] = [...MAP_LAYERS];

  it('blocks nothing when nothing is locked, for every request shape', () => {
    for (const decorate of [false, true]) {
      for (const clearItems of [false, true]) {
        expect(generationBlockingLayers([], { decorate, clearItems })).toEqual([]);
      }
    }
  });

  it('always blocks on Land and Water, whatever the request', () => {
    for (const decorate of [false, true]) {
      for (const clearItems of [false, true]) {
        expect(generationBlockingLayers(['land'], { decorate, clearItems })).toEqual(['land']);
        expect(generationBlockingLayers(['water'], { decorate, clearItems })).toEqual(['water']);
        expect(generationBlockingLayers(['water', 'land'], { decorate, clearItems })).toEqual(['land', 'water']);
      }
    }
  });

  it('blocks on Symbols when the request decorates or clears items, and not otherwise', () => {
    expect(generationBlockingLayers(['symbols'], { decorate: false, clearItems: false })).toEqual([]);
    expect(generationBlockingLayers(['symbols'], { decorate: true, clearItems: false })).toEqual(['symbols']);
    expect(generationBlockingLayers(['symbols'], { decorate: false, clearItems: true })).toEqual(['symbols']);
    expect(generationBlockingLayers(['symbols'], { decorate: true, clearItems: true })).toEqual(['symbols']);
  });

  it('blocks on Paths and Labels only when the request clears items', () => {
    for (const decorate of [false, true]) {
      expect(generationBlockingLayers(['paths'], { decorate, clearItems: false })).toEqual([]);
      expect(generationBlockingLayers(['labels'], { decorate, clearItems: false })).toEqual([]);
      expect(generationBlockingLayers(['paths'], { decorate, clearItems: true })).toEqual(['paths']);
      expect(generationBlockingLayers(['labels'], { decorate, clearItems: true })).toEqual(['labels']);
    }
  });

  it('answers for each request shape with every layer locked, in the canonical order', () => {
    expect(generationBlockingLayers(ALL, { decorate: false, clearItems: false })).toEqual(['land', 'water']);
    expect(generationBlockingLayers(ALL, { decorate: true, clearItems: false })).toEqual(['symbols', 'land', 'water']);
    expect(generationBlockingLayers(ALL, { decorate: false, clearItems: true })).toEqual(ALL);
    expect(generationBlockingLayers(ALL, { decorate: true, clearItems: true })).toEqual(ALL);
  });

  it('returns the layers in the canonical order whatever the order of the locked list', () => {
    expect(generationBlockingLayers(['water', 'paths', 'labels', 'crests', 'land', 'symbols', 'resources', 'regions'] as unknown as MapLayer[], { decorate: true, clearItems: true })).toEqual(ALL);
  });

  it('lists only layers that are locked', () => {
    expect(generationBlockingLayers(['paths', 'water'], { decorate: true, clearItems: true })).toEqual(['paths', 'water']);
    expect(generationBlockingLayers(['labels'], { decorate: true, clearItems: false })).toEqual([]);
  });

  it('returns a fresh array each time', () => {
    const request = { decorate: true, clearItems: true };
    const a = generationBlockingLayers(ALL, request);
    const b = generationBlockingLayers(ALL, request);
    expect(a).not.toBe(b);
    a.pop();
    expect(b).toEqual(ALL);
    const locked: MapLayer[] = ['land'];
    expect(generationBlockingLayers(locked, request)).not.toBe(locked);
  });
});

describe('generationLockedMessage', () => {
  it('is empty for no layer', () => {
    expect(generationLockedMessage([])).toBe('');
  });

  it('names one layer in the singular', () => {
    expect(generationLockedMessage(['land'])).toBe('Map not generated: the Land layer is locked.');
    expect(generationLockedMessage(['labels'])).toBe('Map not generated: the Labels layer is locked.');
  });

  it('joins two layers with "and"', () => {
    expect(generationLockedMessage(['symbols', 'land'])).toBe('Map not generated: the Symbols and Land layers are locked.');
  });

  it('joins three layers with a comma and "and"', () => {
    expect(generationLockedMessage(['symbols', 'land', 'water'])).toBe('Map not generated: the Symbols, Land and Water layers are locked.');
  });

  it('joins all six layers', () => {
    expect(generationLockedMessage([...MAP_LAYERS])).toBe('Map not generated: the Labels, Crests, Resources, Symbols, Paths, Regions, Land and Water layers are locked.');
  });

  it('joins four layers', () => {
    expect(generationLockedMessage(['labels', 'paths', 'land', 'water'])).toBe(
      'Map not generated: the Labels, Paths, Land and Water layers are locked.',
    );
  });
});
