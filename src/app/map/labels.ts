import { parseNumericInput } from './numeric-input';
import { itemNotes, type PlaceNotes } from './place-notes';
import { INK } from './symbol-art';

/**
 * Map labels: one line of text anchored at its centre, in map units, with a small fixed style.
 * Pure TypeScript: no DOM, Angular or Konva.
 */

export const LABEL_FONTS = [
  'serif', 'sans', 'uncial-antiqua', 'medieval-sharp', 'im-fell-dw-pica',
  'cinzel-decorative', 'pirata-one', 'almendra',
] as const;
export type LabelFont = (typeof LABEL_FONTS)[number];

export const LABEL_COLORS = ['ink', 'sepia', 'red', 'blue', 'green', 'white'] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const LABEL_BACKGROUNDS = ['none', 'halo', 'ribbon', 'scroll', 'plaque'] as const;
export type LabelBackground = (typeof LABEL_BACKGROUNDS)[number];
export type LabelBanner = Exclude<LabelBackground, 'none' | 'halo'>;

export function isLabelBackground(value: unknown): value is LabelBackground {
  return typeof value === 'string' && LABEL_BACKGROUNDS.some((id) => id === value);
}

export function effectiveLabelBackground(label: Pick<PlacedLabel, 'halo' | 'background'>): LabelBackground {
  return label.background ?? (label.halo ? 'halo' : 'none');
}

/** A label on the map; (x, y) is the centre of the text in map units (origin top-left). */
export interface PlacedLabel extends PlaceNotes {
  text: string;
  x: number;
  y: number;
  /** Font size in map units. */
  size: number;
  font: LabelFont;
  bold: boolean;
  italic: boolean;
  color: LabelColor;
  /** A light (or, for white, dark) outline behind the text for readability over terrain. */
  halo: boolean;
  background?: LabelBackground;
  /** Extra space after every character, in map units; 0 means none. */
  letterSpacing: number;
  /**
   * Signed bend in degrees of arc spanned by the text centre line: positive arches the ends down,
   * negative bends them up. An absent key (or 0) means straight.
   */
  curve?: number;
}

export const MAX_LABEL_TEXT_LENGTH = 100;
export const MIN_LABEL_SIZE = 8;
export const MAX_LABEL_SIZE = 256;
export const DEFAULT_LABEL_SIZE = 32;
export const LABEL_SIZE_STEP = 1;
/** Most labels one project may hold. */
export const MAX_LABELS = 2000;
/** Screen pixels around a label's box that still hit it. */
export const LABEL_HIT_TOLERANCE_PX = 4;
export const MIN_LABEL_LETTER_SPACING = 0;
export const MAX_LABEL_LETTER_SPACING = 64;
export const DEFAULT_LABEL_LETTER_SPACING = 0;
export const LABEL_LETTER_SPACING_STEP = 1;
/** Label curve range, in whole degrees of arc spanned by the text centre line. */
export const MIN_LABEL_CURVE = -180;
export const MAX_LABEL_CURVE = 180;
export const DEFAULT_LABEL_CURVE = 0;
export const LABEL_CURVE_STEP = 1;
export const DEFAULT_LABEL_FONT: LabelFont = 'serif';
export const DEFAULT_LABEL_COLOR: LabelColor = 'ink';
export const DEFAULT_LABEL_HALO = true;

export interface LabelFontEntry {
  readonly id: LabelFont;
  readonly label: string;
  /** A fixed CSS family alias or system stack, ending in a generic fallback. */
  readonly family: string;
}

export interface LabelColorEntry {
  readonly id: LabelColor;
  readonly label: string;
  readonly fill: string;
  readonly halo: string;
}

const FONT_DATA: Readonly<Record<LabelFont, Omit<LabelFontEntry, 'id'>>> = {
  serif: {
    label: 'Serif',
    family: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif',
  },
  sans: {
    label: 'Sans-serif',
    family: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
  },
  'uncial-antiqua': { label: 'Uncial Antiqua', family: '"FMG Uncial Antiqua", serif' },
  'medieval-sharp': { label: 'MedievalSharp', family: '"FMG MedievalSharp", serif' },
  'im-fell-dw-pica': { label: 'IM FELL DW Pica', family: '"FMG IM FELL DW Pica", serif' },
  'cinzel-decorative': { label: 'Cinzel Decorative', family: '"FMG Cinzel Decorative", serif' },
  'pirata-one': { label: 'Pirata One', family: '"FMG Pirata One", serif' },
  almendra: { label: 'Almendra', family: '"FMG Almendra", serif' },
};

const PARCHMENT = '#f4ecd8';

const COLOR_DATA: Readonly<Record<LabelColor, Omit<LabelColorEntry, 'id'>>> = {
  ink: { label: 'Ink', fill: INK, halo: PARCHMENT },
  sepia: { label: 'Sepia', fill: '#704214', halo: PARCHMENT },
  red: { label: 'Red', fill: '#9b2226', halo: PARCHMENT },
  blue: { label: 'Blue', fill: '#1d3f6e', halo: PARCHMENT },
  green: { label: 'Green', fill: '#2d5a27', halo: PARCHMENT },
  white: { label: 'White', fill: '#ffffff', halo: INK },
};

export const LABEL_FONT_CATALOG: readonly LabelFontEntry[] = Object.freeze(
  LABEL_FONTS.map((id) => Object.freeze({ id, ...FONT_DATA[id] })),
);

export const LABEL_COLOR_CATALOG: readonly LabelColorEntry[] = Object.freeze(
  LABEL_COLORS.map((id) => Object.freeze({ id, ...COLOR_DATA[id] })),
);

// Maps, so lookups never reach Object.prototype names such as 'toString' or '__proto__'.
const FONT_BY_ID: ReadonlyMap<string, LabelFontEntry> = new Map(LABEL_FONT_CATALOG.map((e) => [e.id, e]));
const COLOR_BY_ID: ReadonlyMap<string, LabelColorEntry> = new Map(LABEL_COLOR_CATALOG.map((e) => [e.id, e]));

export function labelFontEntry(id: unknown): LabelFontEntry | undefined {
  return typeof id === 'string' ? FONT_BY_ID.get(id) : undefined;
}

export function isLabelFont(value: unknown): value is LabelFont {
  return labelFontEntry(value) !== undefined;
}

export function labelColorEntry(id: unknown): LabelColorEntry | undefined {
  return typeof id === 'string' ? COLOR_BY_ID.get(id) : undefined;
}

export function isLabelColor(value: unknown): value is LabelColor {
  return labelColorEntry(value) !== undefined;
}

// C0 controls (tab, LF and CR included), DEL, C1 controls, and the line and paragraph separators.
const FORBIDDEN_CLASS = '[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]';
const FORBIDDEN = new RegExp(FORBIDDEN_CLASS);
const FORBIDDEN_ALL = new RegExp(FORBIDDEN_CLASS, 'g');

/** A non-blank single line of 1..MAX_LABEL_TEXT_LENGTH UTF-16 code units. */
export function isLabelText(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= MAX_LABEL_TEXT_LENGTH &&
    value.trim() !== '' &&
    !FORBIDDEN.test(value)
  );
}

/**
 * Turns input into valid label text: every control or line-separator character becomes one space,
 * the ends are trimmed and the text is cut to MAX_LABEL_TEXT_LENGTH without splitting a surrogate pair.
 * Returns null when nothing usable is left.
 */
export function normalizeLabelText(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let text = input.replace(FORBIDDEN_ALL, ' ').trim();
  if (text.length > MAX_LABEL_TEXT_LENGTH) {
    text = text.slice(0, MAX_LABEL_TEXT_LENGTH);
    const last = text.charCodeAt(text.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) text = text.slice(0, -1);
    text = text.trim();
  }
  return text === '' ? null : text;
}

/** Rounds to a whole size within MIN..MAX_LABEL_SIZE; anything unusable returns `previous`. */
export function normalizeLabelSize(input: unknown, previous: number): number {
  const value = parseNumericInput(input);
  if (value === null) return previous;
  return Math.min(MAX_LABEL_SIZE, Math.max(MIN_LABEL_SIZE, Math.round(value)));
}

/** Rounds to a whole spacing within MIN..MAX_LABEL_LETTER_SPACING; anything unusable returns `previous`. */
export function normalizeLabelLetterSpacing(input: unknown, previous: number): number {
  const value = parseNumericInput(input);
  if (value === null) return previous;
  return Math.min(MAX_LABEL_LETTER_SPACING, Math.max(MIN_LABEL_LETTER_SPACING, Math.round(value)));
}

/** Rounds to a whole curve within MIN..MAX_LABEL_CURVE (never -0); anything unusable returns `previous`. */
export function normalizeLabelCurve(input: unknown, previous: number): number {
  const value = parseNumericInput(input);
  if (value === null) return previous;
  const result = Math.min(MAX_LABEL_CURVE, Math.max(MIN_LABEL_CURVE, Math.round(value)));
  return result === 0 ? 0 : result;
}

/** The label's curve clamped into MIN..MAX_LABEL_CURVE; 0 (straight) for an absent or non-finite one. */
export function labelCurve(label: Pick<PlacedLabel, 'curve'>): number {
  const curve: unknown = label.curve;
  if (typeof curve !== 'number' || !Number.isFinite(curve) || curve === 0) return 0;
  return Math.min(MAX_LABEL_CURVE, Math.max(MIN_LABEL_CURVE, curve));
}

/**
 * A fresh copy with the ten label fields in their fixed order, plus `curve` as the eleventh key only
 * when the source holds a finite non-zero curve (kept as stored), then non-empty place notes.
 */
export function copyPlacedLabel(label: PlacedLabel): PlacedLabel {
  const copy: PlacedLabel = {
    text: label.text,
    x: label.x,
    y: label.y,
    size: label.size,
    font: label.font,
    bold: label.bold,
    italic: label.italic,
    color: label.color,
    halo: label.halo,
    letterSpacing: label.letterSpacing,
  };
  const curve: unknown = label.curve;
  if (typeof curve === 'number' && Number.isFinite(curve) && curve !== 0) copy.curve = curve;
  if (label.background !== undefined && label.background !== (label.halo ? 'halo' : 'none')) {
    copy.background = label.background;
  }
  return { ...copy, ...itemNotes(label) };
}

/** The CSS font shorthand for a label: `[italic ][bold ]<size>px <family>`. */
export function labelCssFont(label: Pick<PlacedLabel, 'font' | 'bold' | 'italic' | 'size'>): string {
  const entry = labelFontEntry(label.font);
  if (!entry) throw new Error('unknown label font');
  return `${label.italic ? 'italic ' : ''}${label.bold ? 'bold ' : ''}${label.size}px ${entry.family}`;
}
