import type { SymbolArt } from './symbol-art';
import { BEASTFOLK_KIND_IDS } from './symbol-categories';
import { ArtVariants, isOneOf } from './attribute-art';

/**
 * The species of a beastfolk symbol (Beastfolk category). Each species has its own head, paws and tail
 * (beastfolk-art.ts), so the catalogue art of a beastfolk kind is its wolf and the other species are
 * prepared alongside it. Drawing swaps the art before any theme rule, so every output (canvas, PNG/JPEG,
 * tiles, SVG, detail maps) shares one mapping; palette thumbnails show the wolf.
 */

export const BEAST_SPECIES = ['wolf', 'bear', 'fox', 'boar', 'cat', 'lizard'] as const;
export type BeastSpecies = (typeof BEAST_SPECIES)[number];
/** The species of a beast without a species field. */
export const DEFAULT_BEAST_SPECIES: BeastSpecies = 'wolf';

export const BEAST_SPECIES_LABELS: Readonly<Record<BeastSpecies, string>> = {
  wolf: 'Wolf',
  bear: 'Bear',
  fox: 'Fox',
  boar: 'Boar',
  cat: 'Cat',
  lizard: 'Lizard',
};

export function isBeastSpecies(value: unknown): value is BeastSpecies {
  return isOneOf(BEAST_SPECIES, value);
}

/** A Beastfolk kind, which carries a species. */
export function isBeastKind(kind: unknown): boolean {
  return typeof kind === 'string' && BEASTFOLK_KIND_IDS.some((id) => id === kind);
}

const bySpecies = new ArtVariants(BEAST_SPECIES, DEFAULT_BEAST_SPECIES);

/** Records the species variants of a beastfolk kind and returns its catalogue (wolf) art. */
export function registerSpeciesArt(variants: Readonly<Record<BeastSpecies, SymbolArt>>): SymbolArt {
  return bySpecies.register(variants);
}

/**
 * The art of the species (absent: wolf). Art that is no beastfolk catalogue art is returned as is. The
 * variants are prepared once, so theme caches keyed by art keep working.
 */
export function speciesArt(art: SymbolArt, species: BeastSpecies | undefined): SymbolArt {
  return bySpecies.variant(art, species);
}
