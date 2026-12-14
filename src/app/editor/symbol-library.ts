import { SYMBOL_CATEGORIES, type SymbolCategory, type SymbolCategoryId } from '../map/symbol-categories';
import { symbolEntry, type SymbolKind } from '../map/symbols';
import { BUNDLED_CREATURES, type BundledCreature } from './bundled-creatures';

interface LibraryCategory extends SymbolCategory {
  readonly creatures?: readonly BundledCreature[];
  readonly keywords?: string;
}

interface LibraryGroup {
  readonly label: string;
  readonly categories: readonly LibraryCategory[];
}

function category(id: SymbolCategoryId): SymbolCategory {
  return SYMBOL_CATEGORIES.find((entry) => entry.id === id)!;
}

const waterCreatures: readonly SymbolKind[] = ['big-fish', 'sea-serpent', 'sea-snake'];
const mythicalCreatures: readonly SymbolKind[] = ['griffin', 'flying-dragon'];
const naturalFeatures: readonly SymbolKind[] = [
  'cave', 'volcano', 'oasis', 'crater', 'iso-cave', 'iso-cave-outlined', 'iso-oasis',
];

export const SYMBOL_LIBRARY: readonly LibraryGroup[] = [
  { label: 'Terrain & plants', categories: [
    category('mountains'),
    category('trees'),
    { id: 'natural-features', label: 'Natural features', kinds: naturalFeatures },
  ] },
  { label: 'Buildings & landmarks', categories: [
    category('settlements'),
    category('fortifications'),
    { ...category('landmarks'), kinds: category('landmarks').kinds.filter((kind) => !naturalFeatures.includes(kind)) },
  ] },
  { label: 'Water & weather', categories: [
    { ...category('sea'), label: 'Ships', kinds: category('sea').kinds.filter((kind) =>
      kind !== 'big-fish' && kind !== 'whirlpool'), keywords: 'sea boats sailing vessels' },
    { id: 'water-features', label: 'Water features', kinds: ['sea-waves', 'whirlpool'], keywords: 'sea ocean' },
    { ...category('weather'), kinds: category('weather').kinds.filter((kind) => kind !== 'sea-waves') },
  ] },
  { label: 'Creatures', categories: [
    { id: 'wildlife', label: 'Wildlife', kinds: category('creatures').kinds.filter((kind) =>
      !waterCreatures.includes(kind) && !mythicalCreatures.includes(kind)), keywords: 'animals livestock bird' },
    { id: 'mythical-creatures', label: 'Mythical creatures', kinds: mythicalCreatures,
      creatures: [BUNDLED_CREATURES[2]], keywords: 'monsters' },
    { id: 'sea-creatures', label: 'Sea creatures', kinds: waterCreatures, creatures: BUNDLED_CREATURES.slice(0, 2),
      keywords: 'ocean marine monsters' },
  ] },
  { label: 'People & beastfolk', categories: [category('people'), category('beastfolk')] },
  { label: 'Markers', categories: [category('markers')] },
];

export const LIBRARY_CATEGORIES = SYMBOL_LIBRARY.flatMap((group) => group.categories);

export function creatureLabel(creature: BundledCreature): string {
  return creature.slug === 'perched-dragon' ? 'Dragon' : creature.name;
}

function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function symbolSearchTerms(query: string): string[] {
  return normalize(query).split(' ').filter(Boolean);
}

export const SYMBOL_SEARCH = LIBRARY_CATEGORIES.flatMap((entry) => {
  const keyword = `${entry.label} ${entry.keywords ?? ''}`;
  return [
    ...entry.kinds.map((kind) => ({
      kind, haystack: normalize(`${symbolEntry(kind)!.label} ${kind} ${keyword}`),
    })),
    ...(entry.creatures ?? []).map((creature) => ({
      creature,
      haystack: normalize(`${creatureLabel(creature)} ${keyword} ${creature.slug === 'perched-dragon'
        ? 'perched flying fire frost acid copper forest green ice blue' : 'sea monster'}`),
    })),
  ];
});

export function matchesSymbolName(name: string, terms: readonly string[]): boolean {
  const text = normalize(name);
  return terms.every((term) => text.includes(term));
}
