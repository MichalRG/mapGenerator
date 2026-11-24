import type { SymbolKind } from './symbols';

export interface SymbolCategory {
  readonly id: string;
  readonly label: string;
  readonly kinds: readonly SymbolKind[];
}

export const SYMBOL_CATEGORIES = [
  {
    id: 'mountains',
    label: 'Mountains',
    kinds: ['mountain', 'mountain-range'],
  },
  { id: 'trees', label: 'Trees', kinds: ['conifer', 'deciduous'] },
  {
    id: 'settlements',
    label: 'Settlements',
    kinds: ['city', 'village', 'camp', 'port'],
  },
  {
    id: 'fortifications',
    label: 'Fortifications',
    kinds: ['castle', 'bastion', 'tower'],
  },
  {
    id: 'landmarks',
    label: 'Landmarks',
    kinds: ['ruins', 'temple', 'cave', 'bridge'],
  },
  { id: 'sea', label: 'Sea', kinds: ['ship'] },
] as const satisfies readonly SymbolCategory[];

export type SymbolCategoryId = (typeof SYMBOL_CATEGORIES)[number]['id'];
