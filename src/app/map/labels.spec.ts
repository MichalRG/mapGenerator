import {
  DEFAULT_LABEL_COLOR,
  DEFAULT_LABEL_FONT,
  DEFAULT_LABEL_HALO,
  DEFAULT_LABEL_LETTER_SPACING,
  DEFAULT_LABEL_SIZE,
  LABEL_COLORS,
  LABEL_COLOR_CATALOG,
  LABEL_FONTS,
  LABEL_FONT_CATALOG,
  LABEL_HIT_TOLERANCE_PX,
  LABEL_LETTER_SPACING_STEP,
  LABEL_SIZE_STEP,
  MAX_LABELS,
  MAX_LABEL_LETTER_SPACING,
  MAX_LABEL_SIZE,
  MAX_LABEL_TEXT_LENGTH,
  MIN_LABEL_LETTER_SPACING,
  MIN_LABEL_SIZE,
  isLabelColor,
  isLabelFont,
  isLabelText,
  labelColorEntry,
  labelCssFont,
  labelFontEntry,
  normalizeLabelLetterSpacing,
  normalizeLabelSize,
  normalizeLabelText,
  type PlacedLabel,
} from './labels';
import { INK } from './symbol-art';

function label(overrides: Partial<PlacedLabel> = {}): PlacedLabel {
  return {
    text: 'Northmere',
    x: 100,
    y: 100,
    size: DEFAULT_LABEL_SIZE,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...overrides,
  };
}

const HEX = /^#[0-9a-f]{6}$/;
const PROTOTYPE_NAMES: unknown[] = ['__proto__', 'toString', 'constructor', 'hasOwnProperty', '', 'Serif', 'INK'];
const NON_STRINGS: unknown[] = [null, undefined, 0, 1, true, {}, [], ['serif']];

describe('label constants', () => {
  it('exports the text, size, count and hit limits', () => {
    expect(MAX_LABEL_TEXT_LENGTH).toBe(100);
    expect(MIN_LABEL_SIZE).toBe(8);
    expect(MAX_LABEL_SIZE).toBe(256);
    expect(DEFAULT_LABEL_SIZE).toBe(32);
    expect(LABEL_SIZE_STEP).toBe(1);
    expect(MAX_LABELS).toBe(2000);
    expect(LABEL_HIT_TOLERANCE_PX).toBe(4);
  });

  it('exports the letter-spacing bounds, step and default', () => {
    expect(MIN_LABEL_LETTER_SPACING).toBe(0);
    expect(MAX_LABEL_LETTER_SPACING).toBe(64);
    expect(DEFAULT_LABEL_LETTER_SPACING).toBe(0);
    expect(LABEL_LETTER_SPACING_STEP).toBe(1);
  });

  it('defaults to the serif font, the ink colour and a halo', () => {
    expect(DEFAULT_LABEL_FONT).toBe('serif');
    expect(DEFAULT_LABEL_COLOR).toBe('ink');
    expect(DEFAULT_LABEL_HALO).toBe(true);
  });
});

describe('label font catalog', () => {
  it('lists the fonts serif then sans', () => {
    const ids = ['serif', 'sans', 'uncial-antiqua', 'medieval-sharp', 'im-fell-dw-pica', 'cinzel-decorative', 'pirata-one', 'almendra'];
    expect([...LABEL_FONTS]).toEqual(ids);
    expect(LABEL_FONT_CATALOG.map((e) => e.id)).toEqual(ids);
  });

  it('labels the fonts Serif and Sans-serif', () => {
    expect(LABEL_FONT_CATALOG.map((e) => e.label)).toEqual([
      'Serif', 'Sans-serif', 'Uncial Antiqua', 'MedievalSharp', 'IM FELL DW Pica', 'Cinzel Decorative', 'Pirata One', 'Almendra',
    ]);
  });

  it('freezes the font catalog and its entries', () => {
    expect(Object.isFrozen(LABEL_FONT_CATALOG)).toBe(true);
    for (const e of LABEL_FONT_CATALOG) expect(Object.isFrozen(e)).toBe(true);
  });

  it('uses system font stacks that end with the generic family', () => {
    const [serif, sans] = LABEL_FONT_CATALOG;
    expect(serif.family.trim().endsWith('serif')).toBe(true);
    expect(serif.family.trim().endsWith('sans-serif')).toBe(false);
    expect(sans.family.trim().endsWith('sans-serif')).toBe(true);
  });

  it('never refers to a downloadable font', () => {
    for (const e of LABEL_FONT_CATALOG) {
      expect(e.family).not.toContain('url(');
      expect(e.family).not.toContain('@font-face');
      expect(e.family).not.toMatch(/\.(woff2?|ttf|otf|eot)/i);
      expect(e.family.length).toBeGreaterThan(0);
    }
  });

  it('looks fonts up by id', () => {
    expect(labelFontEntry('serif')?.label).toBe('Serif');
    expect(labelFontEntry('sans')?.label).toBe('Sans-serif');
    expect(isLabelFont('serif')).toBe(true);
    expect(isLabelFont('sans')).toBe(true);
  });

  it('finds no font for prototype names, wrong case or non-strings', () => {
    for (const v of [...PROTOTYPE_NAMES, ...NON_STRINGS]) {
      expect(labelFontEntry(v), String(v)).toBeUndefined();
      expect(isLabelFont(v), String(v)).toBe(false);
    }
  });
});

describe('label colour catalog', () => {
  it('lists the colours in order', () => {
    expect([...LABEL_COLORS]).toEqual(['ink', 'sepia', 'red', 'blue', 'green', 'white']);
    expect(LABEL_COLOR_CATALOG.map((e) => e.id)).toEqual(['ink', 'sepia', 'red', 'blue', 'green', 'white']);
  });

  it('freezes the colour catalog and its entries', () => {
    expect(Object.isFrozen(LABEL_COLOR_CATALOG)).toBe(true);
    for (const e of LABEL_COLOR_CATALOG) expect(Object.isFrozen(e)).toBe(true);
  });

  it('gives every colour a name, a lowercase hex fill and a lowercase hex halo', () => {
    for (const e of LABEL_COLOR_CATALOG) {
      expect(e.label.length).toBeGreaterThan(0);
      expect(e.fill).toMatch(HEX);
      expect(e.halo).toMatch(HEX);
    }
  });

  it('uses six distinct fills', () => {
    expect(new Set(LABEL_COLOR_CATALOG.map((e) => e.fill)).size).toBe(6);
  });

  it('makes the ink fill the symbol ink', () => {
    expect(labelColorEntry('ink')?.fill).toBe('#2b2118');
    expect(labelColorEntry('ink')?.fill).toBe(INK);
  });

  it('gives every halo a different colour than its fill and white a dark ink halo', () => {
    for (const e of LABEL_COLOR_CATALOG) expect(e.halo, e.id).not.toBe(e.fill);
    expect(labelColorEntry('white')?.halo).toBe(INK);
  });

  it('gives the dark colours a light halo', () => {
    const luminance = (hex: string): number => {
      const n = parseInt(hex.slice(1), 16);
      return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    };
    for (const id of ['ink', 'sepia', 'red', 'blue', 'green'] as const) {
      const e = labelColorEntry(id);
      expect(luminance(e!.halo), id).toBeGreaterThan(0.7);
      expect(luminance(e!.halo), id).toBeGreaterThan(luminance(e!.fill));
    }
  });

  it('looks colours up by id', () => {
    for (const id of LABEL_COLORS) {
      expect(labelColorEntry(id)?.id).toBe(id);
      expect(isLabelColor(id)).toBe(true);
    }
  });

  it('finds no colour for prototype names, wrong case or non-strings', () => {
    for (const v of [...PROTOTYPE_NAMES, 'Ink', ...NON_STRINGS]) {
      expect(labelColorEntry(v), String(v)).toBeUndefined();
      expect(isLabelColor(v), String(v)).toBe(false);
    }
  });
});

describe('isLabelText', () => {
  it('accepts ordinary text', () => {
    expect(isLabelText('Northmere')).toBe(true);
    expect(isLabelText('A')).toBe(true);
    expect(isLabelText('The Sea of Glass')).toBe(true);
  });

  it('accepts exactly 100 characters and rejects 101', () => {
    expect(isLabelText('a'.repeat(100))).toBe(true);
    expect(isLabelText('a'.repeat(101))).toBe(false);
  });

  it('counts UTF-16 code units', () => {
    expect(isLabelText('😀'.repeat(50))).toBe(true);
    expect(isLabelText('😀'.repeat(51))).toBe(false);
  });

  it('rejects the empty string and blank text', () => {
    expect(isLabelText('')).toBe(false);
    expect(isLabelText(' ')).toBe(false);
    expect(isLabelText('\t')).toBe(false);
    expect(isLabelText(' '.repeat(100))).toBe(false);
  });

  it('accepts padded text that still has a visible character', () => {
    expect(isLabelText(' A ')).toBe(true);
  });

  it('rejects tab, line feed and carriage return inside text', () => {
    expect(isLabelText('a\tb')).toBe(false);
    expect(isLabelText('a\nb')).toBe(false);
    expect(isLabelText('a\rb')).toBe(false);
  });

  it('rejects the C0 range, DEL, the C1 range and the line and paragraph separators', () => {
    for (const code of [0x00, 0x01, 0x1f, 0x7f, 0x80, 0x85, 0x9f, 0x2028, 0x2029]) {
      expect(isLabelText(`a${String.fromCharCode(code)}b`), `U+${code.toString(16)}`).toBe(false);
    }
  });

  it('accepts the characters next to the rejected ranges', () => {
    for (const code of [0x20, 0xa0, 0x2027, 0x202a]) {
      expect(isLabelText(`a${String.fromCharCode(code)}b`), `U+${code.toString(16)}`).toBe(true);
    }
  });

  it('rejects non-strings', () => {
    for (const v of [null, undefined, 5, true, {}, ['a'], new String('a')]) {
      expect(isLabelText(v)).toBe(false);
    }
  });
});

describe('normalizeLabelText', () => {
  it('returns null for non-strings', () => {
    for (const v of [null, undefined, 5, true, {}, ['a'], new String('a')]) {
      expect(normalizeLabelText(v)).toBeNull();
    }
  });

  it('replaces a line break with a space', () => {
    expect(normalizeLabelText('North\nSea')).toBe('North Sea');
  });

  it('replaces every control character with its own space', () => {
    expect(normalizeLabelText('A\r\nB')).toBe('A  B');
    expect(normalizeLabelText('a\tb')).toBe('a b');
    expect(normalizeLabelText('a b')).toBe('a b');
    expect(normalizeLabelText('a\u0085b')).toBe('a b');
  });

  it('trims both ends', () => {
    expect(normalizeLabelText('  Bay  ')).toBe('Bay');
    expect(normalizeLabelText('\nBay\t')).toBe('Bay');
  });

  it('returns null when nothing is left', () => {
    expect(normalizeLabelText('')).toBeNull();
    expect(normalizeLabelText('   ')).toBeNull();
    expect(normalizeLabelText('\n\t')).toBeNull();
  });

  it('truncates to 100 code units', () => {
    expect(normalizeLabelText('x'.repeat(150))).toBe('x'.repeat(100));
    expect(normalizeLabelText('x'.repeat(100))).toBe('x'.repeat(100));
  });

  it('keeps a surrogate pair that fits', () => {
    const text = 'a'.repeat(98) + '😀';
    expect(text.length).toBe(100);
    expect(normalizeLabelText(text)).toBe(text);
  });

  it('drops a lone high surrogate left by the truncation', () => {
    const text = 'a'.repeat(99) + '😀';
    expect(text.length).toBe(101);
    const result = normalizeLabelText(text);
    expect(result).toBe('a'.repeat(99));
  });

  it('always returns text that isLabelText accepts', () => {
    const samples = [
      'North\nSea',
      '  Bay  ',
      'x'.repeat(500),
      'a'.repeat(99) + '😀',
      '😀'.repeat(80),
      '\u0000a\u009f',
      'a '.repeat(70),
    ];
    for (const s of samples) {
      const result = normalizeLabelText(s);
      expect(result, s.slice(0, 12)).not.toBeNull();
      expect(isLabelText(result), s.slice(0, 12)).toBe(true);
      expect(result!.length).toBeLessThanOrEqual(100);
    }
  });
});

describe('normalizeLabelSize', () => {
  it('keeps whole sizes inside the range', () => {
    expect(normalizeLabelSize(8, 20)).toBe(8);
    expect(normalizeLabelSize(32, 20)).toBe(32);
    expect(normalizeLabelSize(256, 20)).toBe(256);
  });

  it('clamps to 8..256', () => {
    expect(normalizeLabelSize(7, 20)).toBe(8);
    expect(normalizeLabelSize(0, 20)).toBe(8);
    expect(normalizeLabelSize(-50, 20)).toBe(8);
    expect(normalizeLabelSize(300, 20)).toBe(256);
  });

  it('rounds a size to the nearest whole number', () => {
    expect(normalizeLabelSize(31.6, 20)).toBe(32);
    expect(normalizeLabelSize(31.4, 20)).toBe(31);
    expect(normalizeLabelSize(8.4, 20)).toBe(8);
  });

  it('accepts numeric strings as a size', () => {
    expect(normalizeLabelSize('40', 20)).toBe(40);
    expect(normalizeLabelSize(' 41 ', 20)).toBe(41);
    expect(normalizeLabelSize('300', 20)).toBe(256);
  });

  it('returns the previous size for unusable input', () => {
    const unusable: unknown[] = [NaN, Infinity, -Infinity, '', '  ', 'abc', null, undefined, true, false, {}, []];
    for (const v of unusable) expect(normalizeLabelSize(v, 17), String(v)).toBe(17);
  });
});

describe('normalizeLabelLetterSpacing', () => {
  it('keeps whole spacings inside the range', () => {
    expect(normalizeLabelLetterSpacing(0, 5)).toBe(0);
    expect(normalizeLabelLetterSpacing(10, 5)).toBe(10);
    expect(normalizeLabelLetterSpacing(64, 5)).toBe(64);
  });

  it('clamps to 0..64', () => {
    expect(normalizeLabelLetterSpacing(-3, 5)).toBe(0);
    expect(normalizeLabelLetterSpacing(70, 5)).toBe(64);
  });

  it('rounds a spacing to the nearest whole number', () => {
    expect(normalizeLabelLetterSpacing(2.4, 5)).toBe(2);
    expect(normalizeLabelLetterSpacing(2.6, 5)).toBe(3);
  });

  it('accepts numeric strings as a spacing', () => {
    expect(normalizeLabelLetterSpacing('12', 5)).toBe(12);
    expect(normalizeLabelLetterSpacing('99', 5)).toBe(64);
  });

  it('returns the previous spacing for unusable input', () => {
    const unusable: unknown[] = [NaN, Infinity, -Infinity, '', '  ', 'abc', null, undefined, true, false, {}, []];
    for (const v of unusable) expect(normalizeLabelLetterSpacing(v, 7), String(v)).toBe(7);
  });
});

describe('labelCssFont', () => {
  const serif = LABEL_FONT_CATALOG[0].family;
  const sans = LABEL_FONT_CATALOG[1].family;

  it('builds the size and family of a default label', () => {
    expect(labelCssFont(label())).toBe(`32px ${serif}`);
  });

  it('puts italic first, then bold, then the size', () => {
    expect(labelCssFont(label({ font: 'sans', size: 12.5, italic: true, bold: true }))).toBe(
      `italic bold 12.5px ${sans}`,
    );
  });

  it('adds only the bold or only the italic keyword', () => {
    expect(labelCssFont(label({ bold: true, size: 20 }))).toBe(`bold 20px ${serif}`);
    expect(labelCssFont(label({ italic: true, size: 20 }))).toBe(`italic 20px ${serif}`);
  });

  it('throws an Error for an unknown font in labelCssFont', () => {
    const bad = label({ font: 'comic' as unknown as PlacedLabel['font'] });
    expect(() => labelCssFont(bad)).toThrow(Error);
    expect(() => labelCssFont(label({ font: '__proto__' as unknown as PlacedLabel['font'] }))).toThrow(Error);
  });
});
