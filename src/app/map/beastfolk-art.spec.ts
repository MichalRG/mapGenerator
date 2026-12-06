import { drawSymbol, symbolThumbnail, type SymbolContext } from './symbol-render';
import { BEASTFOLK_KINDS, PEOPLE_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { BEAST_SPECIES, isBeastKind, speciesArt, type BeastSpecies } from './beast-species';
import { BEASTFOLK_HEAD_ANCHORS, type BeastfolkKind } from './beastfolk-art';
import { BEAST_LOOKS } from './beastfolk-heads';
import { SKIN_PLACEHOLDER } from './person-skin';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from './symbols';
import type { SymbolArt } from './symbol-art';
import { randomisePlacedSymbol } from './symbol-placement';

/** Beastfolk symbols (spec-mapgen-beastfolk-symbols): art per species, head anchors and placement. */

const THEMES = ['coloured', 'parchment', 'parchment-tinted', 'monochrome'] as const;

function paint(symbol: PlacedSymbol, theme: (typeof THEMES)[number]): string[] {
  const written: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => key in target ? target[key as string]
      : key === 'createLinearGradient' || key === 'createRadialGradient' ? () => ({ addColorStop: () => undefined })
      : (...args: unknown[]) => { written.push(`${String(key)}(${args.join(',')})`); },
    set: (target, key, value) => {
      written.push(`${String(key)}=${String(value)}`);
      target[key as string] = value;
      return true;
    },
  });
  drawSymbol(ctx as unknown as SymbolContext, symbol, theme);
  return written;
}

const fills = (symbol: PlacedSymbol, theme: (typeof THEMES)[number]): string[] =>
  paint(symbol, theme).filter((op) => op.startsWith('fillStyle=')).map((op) => op.slice('fillStyle='.length));

const beast = (kind: string, species?: BeastSpecies): PlacedSymbol =>
  ({ kind: kind as PlacedSymbol['kind'], x: 32, y: 32, scale: 1, ...(species ? { species } : {}) });

function bounds(art: SymbolArt): { minX: number; minY: number; maxX: number; maxY: number } {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const shape of art)
    for (const command of shape.path) {
      const values = command.slice(1) as number[];
      for (let i = 0; i < values.length; i += 2) {
        box.minX = Math.min(box.minX, values[i]); box.maxX = Math.max(box.maxX, values[i]);
        box.minY = Math.min(box.minY, values[i + 1]); box.maxY = Math.max(box.maxY, values[i + 1]);
      }
    }
  return box;
}

describe('Beastfolk symbols', () => {
  it('follow People as the last category, eleven beasts in the roles of the People but the siege engine', () => {
    expect(SYMBOL_CATEGORIES.map((category) => category.id).slice(-2)).toEqual(['people', 'beastfolk']);
    expect(SYMBOL_CATEGORIES.at(-1)).toMatchObject({ label: 'Beastfolk', kinds: BEASTFOLK_KINDS });
    expect(BEASTFOLK_KINDS).toHaveLength(11);
    expect(BEASTFOLK_KINDS.map((kind) => kind.replace('beast-', 'person-').replace('person-chieftess', 'person-lady').replace('person-chief', 'person-lord')))
      .toEqual(PEOPLE_KINDS.filter((kind) => kind !== 'siege-engine'));
    expect(BEASTFOLK_KINDS.every(isBeastKind)).toBe(true);
    expect(['person-lord', 'wolf', 'siege-engine', 'custom'].some(isBeastKind)).toBe(false);
    expect(symbolEntry('beast-chieftess')?.label).toBe('Beast chieftess');
  });

  it('draw every kind in every species and theme, inside the design box, with no placeholder colour', () => {
    for (const kind of BEASTFOLK_KINDS) {
      const arts = BEAST_SPECIES.map((species) => speciesArt(symbolEntry(kind)!.art, species));
      expect(new Set(arts).size, kind).toBe(BEAST_SPECIES.length);
      for (const [i, art] of arts.entries()) {
        const box = bounds(art);
        expect(box.minX, `${kind} ${BEAST_SPECIES[i]}`).toBeGreaterThanOrEqual(0);
        expect(box.minY, `${kind} ${BEAST_SPECIES[i]}`).toBeGreaterThanOrEqual(0);
        expect(box.maxX, `${kind} ${BEAST_SPECIES[i]}`).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
        expect(box.maxY, `${kind} ${BEAST_SPECIES[i]}`).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
        expect(art.some((shape) => shape.fill === SKIN_PLACEHOLDER || shape.stroke === SKIN_PLACEHOLDER)).toBe(false);
      }
      for (const theme of THEMES) {
        const drawn = BEAST_SPECIES.map((species) => paint(beast(kind, species), theme).join('\n'));
        expect(new Set(drawn).size, `${kind} ${theme}: species tell apart`).toBe(BEAST_SPECIES.length);
        expect(drawn.join('\n')).not.toContain(SKIN_PLACEHOLDER);
      }
    }
  });

  it('carry each head at an anchor on its body, the cub smaller', () => {
    for (const kind of BEASTFOLK_KINDS) {
      const anchor = BEASTFOLK_HEAD_ANCHORS[kind as BeastfolkKind];
      for (const species of BEAST_SPECIES) {
        const box = bounds(speciesArt(symbolEntry(kind)!.art, species));
        expect(anchor.x, `${kind} ${species}`).toBeGreaterThan(box.minX + 5);
        expect(anchor.x, `${kind} ${species}`).toBeLessThan(box.maxX - 5);
        expect(anchor.y, `${kind} ${species}`).toBeGreaterThan(box.minY);
        // The head sits on the shoulders, in the upper part of the figure that stands on the ground.
        expect(anchor.y, `${kind} ${species}`).toBeLessThan(box.minY + (box.maxY - box.minY) / 2);
        expect(box.maxY, `${kind} ${species}`).toBeGreaterThanOrEqual(56.4);
      }
      if (kind !== 'beast-farmer-child') expect(anchor.s, kind).toBeGreaterThan(BEASTFOLK_HEAD_ANCHORS['beast-farmer-child'].s);
    }
  });

  it('paint the head, paws and tail in the species colours, and only its own', () => {
    for (const kind of BEASTFOLK_KINDS) {
      for (const species of BEAST_SPECIES) {
        const coloured = fills(beast(kind, species), 'coloured');
        expect(coloured, `${kind} ${species}`).toContain(BEAST_LOOKS[species].fur);
        for (const other of BEAST_SPECIES.filter((value) => value !== species))
          expect(coloured, `${kind} ${species} has no ${other} fur`).not.toContain(BEAST_LOOKS[other].fur);
      }
    }
  });

  it('draw a beast without a species, or with an unknown one, as a wolf; the palette shows the wolf', () => {
    for (const kind of BEASTFOLK_KINDS) {
      const art = symbolEntry(kind)!.art;
      expect(speciesArt(art, undefined)).toBe(art);
      expect(speciesArt(art, 'wolf')).toBe(art);
      expect(speciesArt(art, 'dragon' as BeastSpecies)).toBe(art);
      for (const theme of THEMES) expect(paint(beast(kind), theme)).toEqual(paint(beast(kind, 'wolf'), theme));
    }
    expect(symbolThumbnail(symbolEntry('beast-chief')!).map((path) => path.fill)).toContain(BEAST_LOOKS.wolf.fur);
    // Other art is never swapped.
    for (const kind of ['person-lord', 'castle', 'wolf']) {
      const art = symbolEntry(kind)!.art;
      expect(speciesArt(art, 'fox')).toBe(art);
      expect(paint(beast(kind, 'fox'), 'coloured')).toEqual(paint(beast(kind), 'coloured'));
    }
  });

  it('give placed beasts the remembered species, also through Random variant, and nobody else', () => {
    const off = { size: false, rotation: false, mirror: false, variant: false };
    expect(randomisePlacedSymbol(beast('beast-chief'), off, () => 0.5, undefined, { species: 'bear' }).species).toBe('bear');
    expect(randomisePlacedSymbol(beast('beast-chief'), off, () => 0.5, undefined, { species: 'wolf' })).not.toHaveProperty('species');
    expect(randomisePlacedSymbol(beast('person-lord'), off, () => 0.5, undefined, { species: 'bear' })).not.toHaveProperty('species');
    // Variant draws from Beastfolk and keeps the species.
    const varied = randomisePlacedSymbol(beast('beast-chief'), { ...off, variant: true }, () => 0, undefined, { skin: 'dark', species: 'lizard' });
    expect(varied).toEqual({ kind: 'beast-farmer-man', x: 32, y: 32, scale: 1, species: 'lizard' });
  });
});
