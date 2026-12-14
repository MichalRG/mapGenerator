import { MAX_SEED, MIN_SEED } from './generation-options';
import { isMapTheme, type MapTheme } from './themes';

export const ATLAS_THEMES = [
  { id: 'lanternwake-isles', name: 'The Lanternwake Isles', summary: 'Island chains with sea routes, pirate bays, sea creatures and dragon roosts.' },
  { id: 'frostglass-crown', name: 'The Frostglass Crown', summary: 'Snowy mountains, pine forests and 3D settlements.' },
  { id: 'saffron-basin', name: 'The Saffron Basin', summary: 'Desert cliffs, scattered lakes and caravan roads.' },
] as const;

export type AtlasThemeId = typeof ATLAS_THEMES[number]['id'];

export interface AtlasGeneration {
  readonly theme: AtlasThemeId;
  readonly seed: number;
  readonly style?: MapTheme;
}

export function readAtlasGeneration(input: unknown): AtlasGeneration | null {
  if (!input || typeof input !== 'object' ||
      !Object.hasOwn(input, 'theme') || !Object.hasOwn(input, 'seed') ||
      Object.keys(input).some((key) => key !== 'theme' && key !== 'seed' && key !== 'style')) return null;
  const { theme, seed, style } = input as Record<string, unknown>;
  const entry = ATLAS_THEMES.find((item) => item.id === theme);
  if (!entry || typeof seed !== 'number' || !Number.isInteger(seed) ||
      seed < MIN_SEED || seed > MAX_SEED) return null;
  if (!Object.hasOwn(input, 'style')) return { theme: entry.id, seed };
  return isMapTheme(style) ? { theme: entry.id, seed, style } : null;
}
