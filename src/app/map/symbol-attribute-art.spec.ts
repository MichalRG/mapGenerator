import { drawSymbol, symbolThumbnail, type SymbolContext } from './symbol-render';
import { FRUIT_TREE_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from './symbols';
import { themeSymbolColor, type MapTheme } from './themes';
import { randomisePlacedSymbol } from './symbol-placement';
import { hexToHsl } from './attribute-art';
import { attributedArt } from './symbol-attributes';
import { CLASSIC_ROOF, ROOFED_SETTLEMENT_KINDS, SETTLEMENT_ROOFS, roofArt, settlementRoofColour } from './settlement-roof';
import { CLASSIC_SAIL, SAILED_SHIP_KINDS, SAIL_STRIPE, SHIP_SAILS, sailArt } from './ship-sail';
import { TREE_FRUITS, fruitArt, isFruitTreeKind } from './tree-fruit';
import { FRUIT_LOOKS } from './fruit-tree-art';
import { ISO_ROOF, ISO_SLATE, SAIL, SAIL_SHADE } from './iso-symbol-art';

/** Roof colour, sail colour and fruit tree art (spec-mapgen-symbol-attributes). */

function fills(symbol: PlacedSymbol, theme: MapTheme = 'coloured'): string[] {
  const written: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => key in target ? target[key as string]
      : key === 'createLinearGradient' || key === 'createRadialGradient' ? () => ({ addColorStop: () => undefined })
      : () => undefined,
    set: (target, key, value) => {
      if (key === 'fillStyle') written.push(String(value));
      target[key as string] = value;
      return true;
    },
  });
  drawSymbol(ctx as unknown as SymbolContext, symbol, theme);
  return written;
}

const item = (kind: string, fields: Partial<PlacedSymbol> = {}): PlacedSymbol =>
  ({ kind: kind as PlacedSymbol['kind'], x: 32, y: 32, scale: 1, ...fields });

const colours = (art: ReturnType<typeof roofArt>): Set<string> =>
  new Set(art.flatMap((shape) => [shape.fill, shape.stroke]).filter((colour): colour is string => colour !== null));

describe('Roof colour', () => {
  it('leaves every kind as drawn by default, and kinds without roofs always', () => {
    for (const kind of ROOFED_SETTLEMENT_KINDS) {
      const art = symbolEntry(kind)!.art;
      expect(roofArt(art, undefined, kind)).toBe(art);
      expect(roofArt(art, 'default', kind)).toBe(art);
      expect(attributedArt(art, kind, {})).toBe(art);
    }
    for (const kind of ['camp', 'castle', 'sailing-ship', 'dot'] as const) {
      const art = symbolEntry(kind)!.art;
      expect(roofArt(art, 'blue', kind)).toBe(art);
    }
  });

  it('recolours every roof of each roofed settlement to the hue, keeping lighter and darker steps', () => {
    const roofColours = [CLASSIC_ROOF, '#8a6a3e', ...Object.values(ISO_ROOF), ...Object.values(ISO_SLATE)];
    for (const kind of ROOFED_SETTLEMENT_KINDS) {
      const art = symbolEntry(kind)!.art;
      for (const roof of SETTLEMENT_ROOFS.filter((value) => value !== 'default')) {
        const recoloured = roofArt(art, roof, kind);
        expect(recoloured).not.toBe(art);
        expect(recoloured.length).toBeGreaterThanOrEqual(art.length);
        const used = colours(recoloured);
        expect(roofColours.filter((colour) => used.has(colour))).toEqual([]);
      }
    }
    // The 3D roof tones keep their order of lightness in every colour.
    const town = symbolEntry('iso-town')!.art;
    for (const roof of ['red', 'blue', 'green', 'ochre', 'black'] as const) {
      const recoloured = roofArt(town, roof, 'iso-town');
      const map = new Map(town.flatMap((shape, i) => [[shape.fill, recoloured[i].fill], [shape.stroke, recoloured[i].stroke]]));
      const steps = [ISO_ROOF.top, ISO_ROOF.lit, ISO_ROOF.shade, ISO_ROOF.core].map((colour) => hexToHsl(map.get(colour)!).l);
      expect([...steps].sort((a, b) => b - a)).toEqual(steps);
    }
    expect(fills(item('village', { roof: 'purple' }))).toContain(settlementRoofColour('purple'));
  });

  it('recolours the port’s tiled roof while retaining its sail', () => {
    const art = symbolEntry('port')!.art;
    expect(colours(art).has(ISO_SLATE.shade)).toBe(true);
    const recoloured = roofArt(art, 'red', 'port');
    expect(recoloured).toHaveLength(art.length);
    expect(colours(recoloured).has(ISO_SLATE.shade)).toBe(false);
    expect(colours(recoloured).has(CLASSIC_SAIL)).toBe(true);
    expect(recoloured.map(({ path }) => path)).toEqual(art.map(({ path }) => path));
  });

  it('converts by the theme rules, the colours staying apart in Monochrome', () => {
    const tones = new Set(['red', 'ochre', 'black'].map((roof) => themeSymbolColor('monochrome', settlementRoofColour(roof as 'red'))));
    expect(tones.size).toBe(3);
    expect(fills(item('town', { roof: 'blue' }), 'parchment')).not.toEqual(fills(item('town'), 'parchment'));
  });
});

describe('Sail colour', () => {
  it('leaves ships white by default and other kinds always', () => {
    for (const kind of SAILED_SHIP_KINDS) {
      const art = symbolEntry(kind)!.art;
      expect(sailArt(art, 'white', kind)).toBe(art);
      expect(sailArt(art, undefined, kind)).toBe(art);
    }
    for (const kind of ['port', 'harbour-town', 'iso-port', 'big-fish'] as const) {
      const art = symbolEntry(kind)!.art;
      expect(sailArt(art, 'red', kind)).toBe(art);
    }
  });

  it('recolours every sail tone of every ship, keeping its shading', () => {
    const sailColours = [CLASSIC_SAIL, SAIL, SAIL_SHADE, '#fffaf0', '#b4a481'];
    for (const kind of SAILED_SHIP_KINDS) {
      const art = symbolEntry(kind)!.art;
      for (const sail of SHIP_SAILS.filter((value) => value !== 'white' && value !== 'striped')) {
        const used = colours(sailArt(art, sail, kind));
        expect(sailColours.filter((colour) => used.has(colour))).toEqual([]);
      }
    }
    const ship = symbolEntry('iso-ship')!.art, blue = sailArt(ship, 'blue', 'iso-ship');
    const lit = blue[ship.findIndex((shape) => shape.fill === SAIL)].fill!, shade = blue[ship.findIndex((shape) => shape.fill === SAIL_SHADE)].fill!;
    expect(hexToHsl(lit).l).toBeGreaterThan(hexToHsl(shade).l);
  });

  it('stripes the sails red and white inside the design box, outlines on top', () => {
    for (const kind of SAILED_SHIP_KINDS) {
      const art = symbolEntry(kind)!.art, striped = sailArt(art, 'striped', kind);
      const stripes = striped.filter((shape) => !art.includes(shape) && shape.fill !== null);
      expect(stripes.length).toBeGreaterThan(0);
      const outlined = art.filter((shape) => shape.fill !== null && [CLASSIC_SAIL, SAIL].includes(shape.fill) && shape.stroke !== null);
      expect(striped.filter((shape) => shape.fill === null && outlined.some((sail) => sail.path === shape.path))).toHaveLength(outlined.length);
      for (const shape of stripes) {
        for (const command of shape.path) {
          for (const value of command.slice(1) as number[]) expect(value >= -1 && value <= SYMBOL_DESIGN_SIZE + 1).toBe(true);
        }
      }
    }
    expect(fills(item('sailing-ship', { sail: 'striped' }))).toContain(SAIL_STRIPE);
  });
});

describe('Fruit trees', () => {
  it('follow the illustrated trees in Trees and draw an apple tree in the palette', () => {
    expect(SYMBOL_CATEGORIES.find((category) => category.id === 'trees')!.kinds.slice(9, 11)).toEqual(['fruit-tree', 'fruit-trees']);
    expect(FRUIT_TREE_KINDS).toEqual(['fruit-tree', 'fruit-trees']);
    expect(symbolEntry('fruit-tree')!.label).toBe('Fruit tree');
    expect(symbolEntry('fruit-trees')!.label).toBe('Orchard');
    for (const kind of FRUIT_TREE_KINDS) {
      expect(symbolThumbnail(symbolEntry(kind)!).map((path) => path.fill)).toContain(FRUIT_LOOKS.apple.fill);
    }
  });

  it('draw every fruit in its own colour and shape, inside the design box', () => {
    for (const kind of FRUIT_TREE_KINDS) {
      const art = symbolEntry(kind)!.art;
      const paths = new Set<string>();
      for (const fruit of TREE_FRUITS) {
        const variant = fruitArt(art, fruit);
        expect(fills(item(kind, { fruit }))).toContain(FRUIT_LOOKS[fruit].fill);
        for (const other of TREE_FRUITS.filter((value) => value !== fruit)) expect(colours(variant).has(FRUIT_LOOKS[other].fill)).toBe(false);
        paths.add(JSON.stringify(variant.find((shape) => shape.fill === FRUIT_LOOKS[fruit].fill)!.path));
        for (const shape of variant) {
          for (const command of shape.path) {
            for (const value of command.slice(1) as number[]) expect(value >= 0 && value <= SYMBOL_DESIGN_SIZE).toBe(true);
          }
        }
      }
      expect(paths.size).toBe(TREE_FRUITS.length);
      expect(fruitArt(art, undefined)).toBe(art);
    }
    expect(isFruitTreeKind('deciduous')).toBe(false);
  });

  it('keep the fruits apart from the foliage in Parchment and Monochrome', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const apple = new Set(fills(item('fruit-tree'), theme));
      expect(apple.size).toBeGreaterThan(3);
      expect(fills(item('fruit-tree', { fruit: 'lemon' }), theme)).not.toEqual(fills(item('fruit-tree', { fruit: 'cherry' }), theme));
    }
  });

  it('take the remembered fruit when placed, also through Random variant, and only fruit trees do', () => {
    const off = { size: false, rotation: false, mirror: false, variant: false };
    expect(randomisePlacedSymbol(item('fruit-tree'), off, () => 0.5, undefined, { fruit: 'plum' }).fruit).toBe('plum');
    expect(randomisePlacedSymbol(item('deciduous'), off, () => 0.5, undefined, { fruit: 'plum' })).not.toHaveProperty('fruit');
    // Random variant draws from all Trees: the fruit goes only with a fruit tree.
    expect(randomisePlacedSymbol(item('fruit-tree'), { ...off, variant: true }, () => 0, undefined, { fruit: 'plum' })).toEqual(item('conifer'));
    expect(randomisePlacedSymbol(item('deciduous'), { ...off, variant: true }, () => 10.5 / 19, undefined, { fruit: 'plum' })).toEqual(item('fruit-trees', { fruit: 'plum' }));
  });
});
