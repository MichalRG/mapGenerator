import { drawSymbol, symbolThumbnail, type SymbolContext } from './symbol-render';
import { PEOPLE_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { PERSON_SKINS, PERSON_SKIN_COLORS, SKIN_PLACEHOLDER, isPersonKind, skinnedArt, type PersonSkin } from './person-skin';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol } from './symbols';
import { themeSymbolColor, type MapTheme } from './themes';
import { randomisePlacedSymbol } from './symbol-placement';

/** People symbols (spec-mapgen-people-symbols): art, skin tone replacement and placement. */

function fills(symbol: PlacedSymbol, theme: MapTheme): string[] {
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

const person = (kind: string, skin?: PersonSkin): PlacedSymbol =>
  ({ kind: kind as PlacedSymbol['kind'], x: 32, y: 32, scale: 1, ...(skin ? { skin } : {}) });

describe('People symbols', () => {
  it('follow Creatures as a category, eleven people and a siege engine', () => {
    expect(SYMBOL_CATEGORIES.map((category) => category.id).slice(-3, -1)).toEqual(['creatures', 'people']);
    expect(SYMBOL_CATEGORIES.at(-2)!.kinds).toEqual(PEOPLE_KINDS);
    expect(PEOPLE_KINDS.filter(isPersonKind)).toHaveLength(11);
    expect(isPersonKind('siege-engine')).toBe(false);
    expect(isPersonKind('deer')).toBe(false);
  });

  it('paint skin in the placeholder on every person and nowhere else, inside the design box', () => {
    for (const kind of PEOPLE_KINDS) {
      const art = symbolEntry(kind)!.art;
      expect(art.some((shape) => shape.fill === SKIN_PLACEHOLDER), kind).toBe(isPersonKind(kind));
      expect(art.some((shape) => shape.stroke === SKIN_PLACEHOLDER), kind).toBe(false);
      for (const shape of art)
        for (const command of shape.path)
          for (const value of command.slice(1) as number[]) {
            expect(value, kind).toBeGreaterThanOrEqual(0);
            expect(value, kind).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
          }
    }
    expect(new Set(PEOPLE_KINDS.map((kind) => JSON.stringify(symbolEntry(kind)!.art))).size).toBe(PEOPLE_KINDS.length);
  });

  it('draw each person in the chosen tone (absent: medium) and never the placeholder, in every theme', () => {
    for (const kind of PEOPLE_KINDS.filter(isPersonKind)) {
      for (const theme of ['coloured', 'parchment', 'parchment-tinted', 'monochrome'] as const) {
        expect(fills(person(kind), theme), `${kind} ${theme}`).toEqual(fills(person(kind, 'medium'), theme));
        for (const skin of PERSON_SKINS) expect(fills(person(kind, skin), theme)).not.toContain(SKIN_PLACEHOLDER);
      }
      for (const skin of PERSON_SKINS) expect(fills(person(kind, skin), 'coloured')).toContain(PERSON_SKIN_COLORS[skin]);
      expect(fills(person(kind, 'dark'), 'monochrome')).toContain(themeSymbolColor('monochrome', PERSON_SKIN_COLORS.dark));
    }
    // The palette thumbnail shows the default tone.
    const thumbnail = symbolThumbnail(symbolEntry('person-lady')!).map((path) => path.fill);
    expect(thumbnail).toContain(PERSON_SKIN_COLORS.medium);
    expect(thumbnail).not.toContain(SKIN_PLACEHOLDER);
  });

  it('keep the six tones apart as tone steps in Parchment and Monochrome', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      // The first fill that differs between two tones is a skin fill.
      const light = fills(person('person-farmer-man', 'light'), theme);
      const skinAt = fills(person('person-farmer-man', 'dark'), theme).findIndex((fill, i) => fill !== light[i]);
      expect(skinAt).toBeGreaterThanOrEqual(0);
      const lightness = PERSON_SKINS.map((skin) => {
        const tone = fills(person('person-farmer-man', skin), theme)[skinAt];
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(tone.slice(at, at + 2), 16));
        return 0.299 * r + 0.587 * g + 0.114 * b;
      });
      for (let i = 1; i < lightness.length; i++)
        expect(lightness[i - 1] - lightness[i], `${theme} ${PERSON_SKINS[i]}`).toBeGreaterThan(6);
    }
  });

  it('leave the siege engine and other kinds untouched by a skin field', () => {
    for (const kind of ['siege-engine', 'castle', 'deer']) {
      const art = symbolEntry(kind)!.art;
      expect(skinnedArt(art, 'dark')).toBe(art);
      expect(fills(person(kind, 'dark'), 'coloured')).toEqual(fills(person(kind), 'coloured'));
    }
  });

  it('give placed people the remembered tone, also through Random variant, and the siege engine none', () => {
    const off = { size: false, rotation: false, mirror: false, variant: false };
    const base = person('person-lord');
    expect(randomisePlacedSymbol(base, off, () => 0.5, undefined, { skin: 'olive' }).skin).toBe('olive');
    expect(randomisePlacedSymbol(base, off, () => 0.5, undefined, { skin: 'medium' })).not.toHaveProperty('skin');
    // Variant draws from People: the last draw picks the siege engine, which never keeps a tone.
    const siege = randomisePlacedSymbol(base, { ...off, variant: true }, () => 0.999, undefined, { skin: 'dark' });
    expect(siege.kind).toBe('siege-engine');
    expect(siege).not.toHaveProperty('skin');
    const farmer = randomisePlacedSymbol(person('siege-engine'), { ...off, variant: true }, () => 0, undefined, { skin: 'dark' });
    expect(farmer).toMatchObject({ kind: 'person-farmer-man', skin: 'dark' });
  });
});
