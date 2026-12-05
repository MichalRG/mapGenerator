import type { SymbolKind } from './symbols';

export interface SymbolCategory {
  readonly id: string;
  readonly label: string;
  readonly kinds: readonly SymbolKind[];
}

/** The flat trees in the style of the README banner (docs/banner.svg). */
export const FLAT_TREE_KINDS: readonly SymbolKind[] = ['flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group'];

/** The 3D (isometric, lit from the upper left) kinds by category; iso-symbols.spec.ts tests their art. */
export const ISO_SETTLEMENT_KINDS: readonly SymbolKind[] = ['iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port'];
export const ISO_TREE_KINDS: readonly SymbolKind[] = ['iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'];
export const ISO_MOUNTAIN_KINDS: readonly SymbolKind[] = ['iso-peak', 'iso-snowy-peak', 'iso-range', 'iso-hill', 'iso-foothills'];
export const ISO_FORTIFICATION_KINDS: readonly SymbolKind[] = ['iso-tower', 'iso-bastion'];
export const ISO_LANDMARK_KINDS: readonly SymbolKind[] = ['iso-ruins', 'iso-temple', 'iso-cave', 'iso-mine', 'iso-bridge', 'iso-oasis'];
export const ISO_SEA_KINDS: readonly SymbolKind[] = ['iso-ship', 'iso-sailing-ship'];
export const ISO_WEATHER_KINDS: readonly SymbolKind[] = ['iso-cloud'];
/** Every 3D kind; like the sketched additions they came after the S8/TH1 output hash pins. */
export const ISO_KINDS: readonly SymbolKind[] = [
  ...ISO_SETTLEMENT_KINDS,
  ...ISO_TREE_KINDS,
  ...ISO_MOUNTAIN_KINDS,
  ...ISO_FORTIFICATION_KINDS,
  ...ISO_LANDMARK_KINDS,
  ...ISO_SEA_KINDS,
  ...ISO_WEATHER_KINDS,
];

/** Kinds added after the S8/TH1 output hash pins were captured; sketched-symbols.spec.ts tests their art. */
export const SKETCHED_ADDITION_KINDS: readonly SymbolKind[] = ['sketched-peak', 'sketched-range', 'sketched-ridge', 'sea-snake', 'horse', 'horse-herd', 'mine'];

/**
 * The Resources layer's kinds (resources.ts). They are in no category: the Resource tool has its own
 * picker, and the Symbols palette, scatter and settlement export never list them. Kinds added after the
 * S8/TH1 output hash pins were captured; resources.spec.ts tests their art.
 */
export const RESOURCE_KIND_IDS = [
  'resource-wood',
  'resource-stone',
  'resource-iron',
  'resource-gold',
  'resource-coal',
  'resource-diamond',
  'resource-wheat',
  'resource-rice',
  'resource-fish',
  'resource-salt',
  'resource-grapes',
  'resource-horses',
] as const;
export const RESOURCE_KINDS: readonly SymbolKind[] = RESOURCE_KIND_IDS;

/**
 * The Crests layer's built-in heraldic crests (crests.ts). Like the resources they are in no category:
 * the Crest tool has its own picker, and the Symbols palette, scatter and settlement export never list
 * them. Kinds added after the S8/TH1 output hash pins were captured; crests-layer.spec.ts tests their art.
 */
export const CREST_KIND_IDS = [
  'crest-lion',
  'crest-eagle',
  'crest-dragon',
  'crest-tower',
  'crest-crown',
  'crest-swords',
  'crest-stag',
  'crest-rose',
  'crest-wolf',
  'crest-anchor',
] as const;
export const CREST_KINDS: readonly SymbolKind[] = CREST_KIND_IDS;

export const SYMBOL_CATEGORIES = [
  {
    id: 'mountains',
    label: 'Mountains',
    kinds: ['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'hill', 'blended-peak', 'blended-range', 'foothills', 'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge', 'iso-peak', 'iso-snowy-peak', 'iso-range', 'iso-hill', 'iso-foothills'],
  },
  { id: 'trees', label: 'Trees', kinds: ['conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group', 'iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'] },
  {
    id: 'settlements',
    label: 'Settlements',
    kinds: ['city', 'village', 'camp', 'port', 'hamlet', 'town', 'walled-town', 'castle-town', 'cathedral-city', 'market-town', 'manor', 'harbour-town', 'iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port'],
  },
  {
    id: 'markers',
    label: 'Markers',
    kinds: ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot'],
  },
  {
    id: 'fortifications',
    label: 'Fortifications',
    kinds: ['castle', 'bastion', 'tower', 'iso-tower', 'iso-bastion'],
  },
  {
    id: 'landmarks',
    label: 'Landmarks',
    kinds: ['ruins', 'temple', 'cave', 'mine', 'bridge', 'oasis', 'iso-ruins', 'iso-temple', 'iso-cave', 'iso-mine', 'iso-bridge', 'iso-oasis'],
  },
  { id: 'sea', label: 'Sea', kinds: ['ship', 'sailing-ship', 'big-fish', 'whirlpool', 'iso-ship', 'iso-sailing-ship'] },
  { id: 'weather', label: 'Weather', kinds: ['fog', 'cloud', 'iso-cloud'] },
  {
    id: 'creatures',
    label: 'Creatures',
    kinds: ['deer', 'wolf', 'brown-bear', 'polar-bear', 'camel', 'horse', 'horse-herd', 'beaver', 'flying-dragon', 'griffin', 'eagle', 'sea-serpent', 'sea-snake'],
  },
] as const satisfies readonly SymbolCategory[];

export type SymbolCategoryId = (typeof SYMBOL_CATEGORIES)[number]['id'];
