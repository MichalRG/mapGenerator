import {
  itemNotes,
  MAX_NOTE_NAME_LENGTH,
  MAX_NOTE_DESCRIPTION_LENGTH,
  normalizeNoteDescription,
  normalizeNoteName,
  withItemNotes,
  type PlaceNotes,
} from './place-notes';
import { copyPlacedLabel, type PlacedLabel } from './labels';
import { copyPlacedSymbol, type PlacedSymbol } from './symbols';

describe('M1 plain-text notes and item copies', () => {
  it('M1 accepts bounded single-line names and rejects controls and non-strings', () => {
    for (const input of ['', 'Old Keep', 'a'.repeat(MAX_NOTE_NAME_LENGTH)]) {
      expect(normalizeNoteName(input)).toBe(input);
    }
    for (const input of ['a'.repeat(MAX_NOTE_NAME_LENGTH + 1), 'North\nSouth', 'North\rSouth', 'a\tb', 'a\u0000b', 'a\u007fb', 12, null, {}]) {
      expect(normalizeNoteName(input)).toBeNull();
    }
  });

  it('M1 preserves multiline descriptions and tabs within the description limit', () => {
    for (const input of ['', 'First line\nSecond\tline\r\nThird', 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH)]) {
      expect(normalizeNoteDescription(input)).toBe(input);
    }
    for (const input of ['d'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1), 12, null, {}]) {
      expect(normalizeNoteDescription(input)).toBeNull();
    }
  });

  it('M1 copies built-in custom and label notes without introducing empty note keys', () => {
    const label: PlacedLabel = {
      text: 'Visible text', x: 20, y: 20, size: 32, font: 'serif',
      bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0, curve: 40,
    };
    const symbols: PlacedSymbol[] = [
      { kind: 'castle', x: 20, y: 20, scale: 1 },
      { kind: 'custom', asset: 'icon-1', x: 40, y: 20, scale: 1 },
    ];
    const notes: PlaceNotes = { name: 'Old Realm', description: 'First\nSecond\tline' };
    for (const symbol of symbols) {
      const noted = { ...symbol, ...notes };
      const copy = copyPlacedSymbol(noted);
      expect(copy).toEqual(noted);
      expect(copy).not.toBe(noted);
      expect(itemNotes(copy)).toEqual(notes);
      const plain = copyPlacedSymbol(symbol);
      expect(plain.kind).toBe(symbol.kind);
      expect(Object.hasOwn(plain, 'name')).toBe(false);
      expect(Object.hasOwn(plain, 'description')).toBe(false);
    }
    const notedLabel = { ...label, ...notes };
    expect(copyPlacedLabel(notedLabel)).toEqual(notedLabel);
    expect(itemNotes(copyPlacedLabel(notedLabel))).toEqual(notes);
    const plainLabel = copyPlacedLabel(label);
    expect(plainLabel.text).toBe('Visible text');
    expect(Object.hasOwn(plainLabel, 'name')).toBe(false);
    expect(Object.hasOwn(plainLabel, 'description')).toBe(false);
    const cleared = withItemNotes(notedLabel, { name: '', description: '' });
    expect(cleared.text).toBe(label.text);
    expect(Object.hasOwn(cleared, 'name')).toBe(false);
    expect(Object.hasOwn(cleared, 'description')).toBe(false);
    expect(notedLabel.name).toBe(notes.name);
  });
});
