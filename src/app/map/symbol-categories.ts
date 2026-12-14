import type { SymbolKind } from './symbols';

export interface SymbolCategory {
  readonly id: string;
  readonly label: string;
  readonly kinds: readonly SymbolKind[];
}

/** The flat trees in the style of the README banner (docs/banner.svg). */
export const FLAT_TREE_KINDS: readonly SymbolKind[] = ['flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group'];

/** The 3D (isometric, lit from the upper left) kinds by category; iso-symbols.spec.ts tests their art. */
export const ISO_SETTLEMENT_KINDS = ['iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port'] as const;
export const ISO_TREE_KINDS: readonly SymbolKind[] = ['iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'];
export const ISO_MOUNTAIN_KINDS: readonly SymbolKind[] = [
  'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak', 'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined', 'iso-hill', 'iso-hill-outlined', 'iso-foothills', 'iso-foothills-outlined',
];
export const ISO_FORTIFICATION_KINDS = ['iso-tower', 'iso-bastion'] as const;
export const ISO_LANDMARK_KINDS: readonly SymbolKind[] = ['iso-ruins', 'iso-temple', 'iso-cave', 'iso-cave-outlined', 'iso-mine', 'iso-mine-outlined', 'iso-bridge', 'iso-oasis'];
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

const SETTLEMENT_KINDS = [
  'city', 'village', 'camp', 'port', 'hamlet', 'town', 'walled-town', 'castle-town',
  'cathedral-city', 'market-town', 'manor', 'harbour-town', 'stone-cottages', 'round-walled-town',
] as const;
const FORTIFICATION_KINDS = ['castle', 'bastion', 'tower', 'stone-watchtower'] as const;
const MONOCHROME_SETTLEMENT_SOURCES = [...SETTLEMENT_KINDS, ...ISO_SETTLEMENT_KINDS] as const;
const MONOCHROME_FORTIFICATION_SOURCES = [...FORTIFICATION_KINDS, ...ISO_FORTIFICATION_KINDS] as const;
export const MONOCHROME_SYMBOL_SOURCES = [...MONOCHROME_SETTLEMENT_SOURCES, ...MONOCHROME_FORTIFICATION_SOURCES] as const;
type MonochromeSymbolSource = (typeof MONOCHROME_SYMBOL_SOURCES)[number];
export type MonochromeSymbolKind = `${MonochromeSymbolSource}-monochrome`;

export function monochromeSymbolKind<K extends MonochromeSymbolSource>(source: K): `${K}-monochrome` {
  return `${source}-monochrome`;
}

export function isMonochromeSymbolKind(kind: SymbolKind): kind is MonochromeSymbolKind {
  return kind.endsWith('-monochrome');
}

/**
 * The 3D kind standing for each 2D kind that has one: the single map the Generate Symbols 3D switch
 * (generation option symbols3d) remaps generated symbols with. Kinds missing here stay 2D.
 */
export const ISO_KIND_OF: Readonly<Partial<Record<SymbolKind, SymbolKind>>> = {
  mountain: 'iso-peak',
  'blended-peak': 'iso-peak',
  'shaded-peak': 'iso-peak',
  'sketched-peak': 'iso-peak',
  'snowy-peak': 'iso-snowy-peak',
  'mountain-range': 'iso-range',
  'mountain-trio': 'iso-range',
  'blended-range': 'iso-range',
  'sketched-range': 'iso-range',
  hill: 'iso-hill',
  'sketched-ridge': 'iso-hill',
  foothills: 'iso-foothills',
  conifer: 'iso-conifer',
  'flat-conifer': 'iso-conifer',
  'conifer-group': 'iso-conifer-group',
  'flat-conifer-group': 'iso-conifer-group',
  deciduous: 'iso-deciduous',
  'flat-deciduous': 'iso-deciduous',
  'deciduous-group': 'iso-deciduous-group',
  'flat-deciduous-group': 'iso-deciduous-group',
  hamlet: 'iso-hamlet',
  camp: 'iso-hamlet',
  village: 'iso-village',
  town: 'iso-town',
  'market-town': 'iso-town',
  'walled-town': 'iso-town',
  manor: 'iso-town',
  city: 'iso-city',
  'cathedral-city': 'iso-city',
  'castle-town': 'iso-city',
  port: 'iso-port',
  'harbour-town': 'iso-port',
  castle: 'iso-castle',
  bastion: 'iso-bastion',
  tower: 'iso-tower',
  ruins: 'iso-ruins',
  temple: 'iso-temple',
  cave: 'iso-cave',
  mine: 'iso-mine',
  bridge: 'iso-bridge',
  oasis: 'iso-oasis',
  ship: 'iso-ship',
  'sailing-ship': 'iso-sailing-ship',
  cloud: 'iso-cloud',
};

/** Kinds added after the S8/TH1 output hash pins were captured; sketched-symbols.spec.ts tests their art. */
export const SKETCHED_ADDITION_KINDS: readonly SymbolKind[] = ['sketched-peak', 'sketched-range', 'sketched-ridge', 'sea-snake', 'horse', 'horse-herd', 'mine', 'storm-cloud', 'tornado', 'volcano', 'sheep', 'cow'];

/**
 * The pictogram markers after the dots in Markers (marker-art.ts). Kinds added after the S8/TH1 output
 * hash pins were captured; marker-art.spec.ts tests their art. They are not settlements, so the settlement
 * export skips them.
 */
export const PICTOGRAM_MARKER_KIND_IDS = [
  'marker-battle',
  'marker-skull',
  'marker-pickaxe',
  'marker-axe',
  'marker-scythe',
  'marker-hammer',
  'marker-bow',
  'marker-shield',
  'marker-flag',
  'marker-treasure',
  'marker-x',
  'marker-campfire',
  'marker-quest',
  'marker-unknown',
] as const;
export const PICTOGRAM_MARKER_KINDS: readonly SymbolKind[] = PICTOGRAM_MARKER_KIND_IDS;

/**
 * The People category (people-art.ts): standing figures and a siege engine, after Creatures. Kinds added
 * after the S8/TH1 output hash pins were captured; people-art.spec.ts tests their art. The person kinds
 * (every kind but the siege engine) carry a per-item skin tone (person-skin.ts). They are not settlements.
 */
export const PEOPLE_KIND_IDS = [
  'person-farmer-man',
  'person-farmer-woman',
  'person-farmer-child',
  'person-warrior-man',
  'person-warrior-woman',
  'person-shield-warrior-man',
  'person-shield-warrior-woman',
  'person-archer-man',
  'person-archer-woman',
  'person-lord',
  'person-lady',
  'siege-engine',
] as const;
export const PEOPLE_KINDS: readonly SymbolKind[] = PEOPLE_KIND_IDS;

/**
 * The Beastfolk category (beastfolk-art.ts): upright animal-folk in the roles of the People, after People.
 * Kinds added after the S8/TH1 output hash pins were captured; beastfolk-art.spec.ts tests their art. Every
 * kind carries a per-item species (beast-species.ts) that swaps head, paws and tail. They are not settlements.
 */
export const BEASTFOLK_KIND_IDS = [
  'beast-farmer-man',
  'beast-farmer-woman',
  'beast-farmer-child',
  'beast-warrior-man',
  'beast-warrior-woman',
  'beast-shield-warrior-man',
  'beast-shield-warrior-woman',
  'beast-archer-man',
  'beast-archer-woman',
  'beast-chief',
  'beast-chieftess',
] as const;
export const BEASTFOLK_KINDS: readonly SymbolKind[] = BEASTFOLK_KIND_IDS;

/**
 * The fruit trees in Trees, after the illustrated trees (fruit-tree-art.ts), each with a per-item fruit
 * (tree-fruit.ts). Kinds added after the S8/TH1 output hash pins were captured; symbol-attribute-art.spec.ts
 * tests their art.
 */
export const FRUIT_TREE_KIND_IDS = ['fruit-tree', 'fruit-trees'] as const;
export const FRUIT_TREE_KINDS: readonly SymbolKind[] = FRUIT_TREE_KIND_IDS;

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
  'resource-pigs',
  'resource-cattle',
  'resource-sheep',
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

export const TERRAIN_RELIEF_KIND_IDS = [
  'hill-pair', 'hill-range', 'desert-hill', 'dune', 'dune-pair', 'dune-field',
  'mountain-hills', 'mountain-dunes',
] as const;

/** Filters within the Mountains palette. The full category remains the random-variant pool. */
export const MOUNTAIN_SYMBOL_GROUPS = [
  { id: 'peaks', label: 'Peaks', kinds: [
    'mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'ice-mountains', 'rock-mountains',
    'blended-peak', 'blended-range', 'shaded-peak', 'sketched-peak', 'sketched-range',
    'sketched-ridge', 'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak',
    'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined',
  ] },
  { id: 'hills', label: 'Hills', kinds: [
    'hill', 'foothills', 'iso-hill', 'iso-hill-outlined', 'iso-foothills',
    'iso-foothills-outlined', 'hill-pair', 'hill-range', 'desert-hill',
  ] },
  { id: 'dunes', label: 'Dunes', kinds: ['dune', 'dune-pair', 'dune-field'] },
  { id: 'mixed', label: 'Mixed', kinds: ['mountain-hills', 'mountain-dunes'] },
] as const satisfies readonly SymbolCategory[];

export type MountainSymbolGroupId = (typeof MOUNTAIN_SYMBOL_GROUPS)[number]['id'];

export const SYMBOL_CATEGORIES = [
  {
    id: 'mountains',
    label: 'Mountains',
    kinds: ['mountain', 'mountain-range', 'mountain-trio', 'snowy-peak', 'ice-mountains', 'rock-mountains', 'hill', 'blended-peak', 'blended-range', 'foothills', 'shaded-peak', 'sketched-peak', 'sketched-range', 'sketched-ridge', ...TERRAIN_RELIEF_KIND_IDS, 'iso-peak', 'iso-peak-outlined', 'iso-snowy-peak', 'iso-snowy-peak-outlined', 'iso-range', 'iso-range-outlined', 'iso-hill', 'iso-hill-outlined', 'iso-foothills', 'iso-foothills-outlined'],
  },
  { id: 'trees', label: 'Trees', kinds: ['conifer', 'deciduous', 'conifer-group', 'deciduous-group', 'dead-tree', 'jungle-tree', 'palm-tree', 'bush', 'desert-bush', ...FRUIT_TREE_KIND_IDS, 'flat-conifer', 'flat-conifer-group', 'flat-deciduous', 'flat-deciduous-group', 'iso-deciduous', 'iso-deciduous-group', 'iso-conifer', 'iso-conifer-group'] },
  {
    id: 'settlements',
    label: 'Settlements',
    kinds: [...SETTLEMENT_KINDS, ...MONOCHROME_SETTLEMENT_SOURCES.map(monochromeSymbolKind), ...ISO_SETTLEMENT_KINDS],
  },
  {
    id: 'markers',
    label: 'Markers',
    kinds: ['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot', ...PICTOGRAM_MARKER_KIND_IDS],
  },
  {
    id: 'fortifications',
    label: 'Fortifications',
    kinds: [...FORTIFICATION_KINDS, ...MONOCHROME_FORTIFICATION_SOURCES.map(monochromeSymbolKind), ...ISO_FORTIFICATION_KINDS],
  },
  {
    id: 'landmarks',
    label: 'Landmarks',
    kinds: ['ruins', 'temple', 'cave', 'mine', 'volcano', 'bridge', 'oasis', 'crater', 'iso-ruins', 'iso-temple', 'iso-cave', 'iso-cave-outlined', 'iso-mine', 'iso-mine-outlined', 'iso-bridge', 'iso-oasis'],
  },
  { id: 'sea', label: 'Sea', kinds: ['ship', 'sailing-ship', 'pirate-ship', 'big-fish', 'whirlpool', 'iso-ship', 'iso-sailing-ship'] },
  { id: 'weather', label: 'Weather', kinds: ['fog', 'cloud', 'storm-cloud', 'tornado', 'sea-waves', 'iso-cloud'] },
  {
    id: 'creatures',
    label: 'Creatures',
    kinds: ['deer', 'wolf', 'brown-bear', 'polar-bear', 'camel', 'horse', 'horse-herd', 'sheep', 'cow', 'beaver', 'flying-dragon', 'griffin', 'eagle', 'sea-serpent', 'sea-snake'],
  },
  { id: 'people', label: 'People', kinds: PEOPLE_KIND_IDS },
  { id: 'beastfolk', label: 'Beastfolk', kinds: BEASTFOLK_KIND_IDS },
] as const satisfies readonly SymbolCategory[];

export type SymbolCategoryId = (typeof SYMBOL_CATEGORIES)[number]['id'];
