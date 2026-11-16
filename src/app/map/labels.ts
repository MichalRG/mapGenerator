import { parseNumericInput } from './numeric-input';
import { INK } from './symbol-art';

/**
 * Map labels: one line of text anchored at its centre, in map units, with a small fixed style.
 * Pure TypeScript: no DOM, Angular or Konva.
 */

export const LABEL_FONTS = ['serif', 'sans'] as const;
export type LabelFont = (typeof LABEL_FONTS)[number];

export const LABEL_COLORS = ['ink', 'sepia', 'red', 'blue', 'green', 'white'] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

/** A label on the map; (x, y) is the centre of the text in map units (origin top-left). */
export interface PlacedLabel {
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
  /** Extra space after every character, in map units; 0 means none. */
  letterSpacing: number;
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
export const DEFAULT_LABEL_FONT: LabelFont = 'serif';
export const DEFAULT_LABEL_COLOR: LabelColor = 'ink';
export const DEFAULT_LABEL_HALO = true;

export interface LabelFontEntry {
  readonly id: LabelFont;
  readonly label: string;
  /** A CSS font-family stack of system fonts only. */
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

/** The CSS font shorthand for a label: `[italic ][bold ]<size>px <family>`. */
export function labelCssFont(label: Pick<PlacedLabel, 'font' | 'bold' | 'italic' | 'size'>): string {
  const entry = labelFontEntry(label.font);
  if (!entry) throw new Error('unknown label font');
  return `${label.italic ? 'italic ' : ''}${label.bold ? 'bold ' : ''}${label.size}px ${entry.family}`;
}
