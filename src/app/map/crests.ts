import { CREST_KIND_IDS } from './symbol-categories';

/**
 * The Crests layer: heraldic crests (coats of arms) stored in project.symbols like every other item,
 * but drawn, hidden and locked with their own map layer. A crest is a built-in crest kind or an imported
 * image placed as a crest (kind 'custom' with crest: true). Crests may carry an opacity.
 * Pure TypeScript: no DOM, Angular or Konva; imports no runtime symbol module, so symbols.ts and
 * symbol-art.ts can import it.
 */

/** The ten built-in crest kinds, in picker order (listed in symbol-categories.ts, which must stay import-free). */
export const CREST_KINDS = CREST_KIND_IDS;

export type CrestKind = (typeof CREST_KINDS)[number];

export const CREST_LABELS: Readonly<Record<CrestKind, string>> = {
  'crest-lion': 'Lion',
  'crest-eagle': 'Eagle',
  'crest-dragon': 'Dragon',
  'crest-tower': 'Tower',
  'crest-crown': 'Crown',
  'crest-swords': 'Swords',
  'crest-stag': 'Stag',
  'crest-rose': 'Rose',
  'crest-wolf': 'Wolf',
  'crest-anchor': 'Anchor',
};

/**
 * The symbol catalogue names of the crests ('Lion crest' …): unique among all built-in kinds, where
 * Tower, Eagle and Wolf already name map symbols. The Crests picker shows the short CREST_LABELS.
 */
export const CREST_CATALOG_LABELS = Object.fromEntries(
  CREST_KINDS.map((kind) => [kind, `${CREST_LABELS[kind]} crest`]),
) as Readonly<Record<CrestKind, string>>;

export const DEFAULT_CREST_KIND: CrestKind = 'crest-lion';

/** Half the width and half the height of the heater shield in design units (40 x 48 at scale 1). */
export const CREST_HALF_WIDTH = 20;
export const CREST_HALF_HEIGHT = 24;

/** Per-crest opacity: 0.1 to 1 in steps of 0.05; absent means 1. */
export const MIN_CREST_OPACITY = 0.1;
export const MAX_CREST_OPACITY = 1;
export const CREST_OPACITY_STEP = 0.05;

const KIND_SET: ReadonlySet<string> = new Set(CREST_KINDS);

export function isCrestKind(value: unknown): value is CrestKind {
  return typeof value === 'string' && KIND_SET.has(value);
}

/** A placed crest: a built-in crest kind, or an imported image placed as a crest. */
export function isCrestItem(symbol: { readonly kind: string; readonly crest?: boolean }): boolean {
  return isCrestKind(symbol.kind) || (symbol.kind === 'custom' && symbol.crest === true);
}

/** A stored opacity: a number from 0.1 to 1 on the 0.05 grid. */
export function isCrestOpacity(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < MIN_CREST_OPACITY || value > MAX_CREST_OPACITY) return false;
  const steps = value / CREST_OPACITY_STEP;
  return Math.abs(steps - Math.round(steps)) < 1e-9;
}

/** Snaps a requested opacity to the step and clamps it; blank, non-numeric or non-finite input keeps `previous`. */
export function normalizeCrestOpacity(input: unknown, previous: number): number {
  const n = typeof input === 'number' ? input : typeof input === 'string' && input.trim() !== '' ? Number(input) : NaN;
  if (!Number.isFinite(n)) return previous;
  const snapped = Number((Math.round(n / CREST_OPACITY_STEP) * CREST_OPACITY_STEP).toFixed(2));
  return Math.min(MAX_CREST_OPACITY, Math.max(MIN_CREST_OPACITY, snapped));
}

/**
 * Whether a point in design units relative to the crest centre (unscaled, unrotated) hits a built-in
 * crest's shield; undefined for any other kind, which keeps its own hit test.
 */
export function crestContainsPoint(kind: string, x: number, y: number, tolerance: number): boolean | undefined {
  if (!isCrestKind(kind)) return undefined;
  return Math.abs(x) <= CREST_HALF_WIDTH + tolerance && Math.abs(y) <= CREST_HALF_HEIGHT + tolerance;
}
