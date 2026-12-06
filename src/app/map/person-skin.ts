import type { SymbolArt } from './symbol-art';
import { PEOPLE_KIND_IDS } from './symbol-categories';

/**
 * The skin tone of a person symbol (People category, every kind but the siege engine). The art paints
 * skin (faces, hands, arms) in SKIN_PLACEHOLDER; drawing replaces it with the item's tone before any
 * theme rule, so every output (canvas, PNG/JPEG, tiles, SVG, detail maps, thumbnails) shares one mapping.
 */

export const PERSON_SKINS = ['light', 'fair', 'medium', 'olive', 'brown', 'dark'] as const;
export type PersonSkin = (typeof PERSON_SKINS)[number];
/** The tone of a person without a skin field. */
export const DEFAULT_PERSON_SKIN: PersonSkin = 'medium';

/** The colour the people art paints skin in; never drawn as such. */
export const SKIN_PLACEHOLDER = '#ff00fe';

// Evenly spaced in lightness, so Parchment and Monochrome, which convert by lightness, keep clear steps.
export const PERSON_SKIN_COLORS: Readonly<Record<PersonSkin, string>> = {
  light: '#f7dfcb',
  fair: '#e6bb94',
  medium: '#cf9a6c',
  olive: '#a87b4b',
  brown: '#87573a',
  dark: '#5a3826',
};

export const PERSON_SKIN_LABELS: Readonly<Record<PersonSkin, string>> = {
  light: 'Light',
  fair: 'Fair',
  medium: 'Medium',
  olive: 'Olive',
  brown: 'Brown',
  dark: 'Dark',
};

export function isPersonSkin(value: unknown): value is PersonSkin {
  return PERSON_SKINS.some((skin) => skin === value);
}

/** A People kind that carries a skin tone: every one but the siege engine. */
export function isPersonKind(kind: unknown): boolean {
  return typeof kind === 'string' && kind !== 'siege-engine' && PEOPLE_KIND_IDS.some((id) => id === kind);
}

// Per art: null for art without skin, else its toned copies; so drawing thousands of symbols scans each art once.
const toned = new WeakMap<SymbolArt, Map<PersonSkin, SymbolArt> | null>();

/**
 * The art with its skin placeholder painted in the tone (absent: medium). Art without the placeholder is
 * returned as is. The result is cached per art and tone, so theme caches keyed by art keep working.
 */
export function skinnedArt(art: SymbolArt, skin: PersonSkin | undefined): SymbolArt {
  let byTone = toned.get(art);
  if (byTone === undefined) {
    byTone = art.some((shape) => shape.fill === SKIN_PLACEHOLDER) ? new Map() : null;
    toned.set(art, byTone);
  }
  if (byTone === null) return art;
  const tone = isPersonSkin(skin) ? skin : DEFAULT_PERSON_SKIN;
  let result = byTone.get(tone);
  if (!result) {
    const color = PERSON_SKIN_COLORS[tone];
    result = art.map((shape) => (shape.fill === SKIN_PLACEHOLDER ? { ...shape, fill: color } : shape));
    byTone.set(tone, result);
  }
  return result;
}
