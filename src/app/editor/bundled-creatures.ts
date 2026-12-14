import { iconDataUrl, isPngSignature, MAX_ICON_FILE_BYTES, type MapAsset } from '../map/assets';
import type { MapTheme } from '../map/themes';

export const DRAGON_POSES = [
  { slug: 'perched-dragon', name: 'Perched Dragon', label: 'Perched' },
  { slug: 'flying-dragon', name: 'Flying Dragon', label: 'Flying' },
  { slug: 'fire-dragon', name: 'Fire-breathing Dragon', label: 'Fire breath' },
] as const;

export const BUNDLED_CREATURES = [
  { slug: 'kraken', name: 'Kraken' },
  { slug: 'leviathan', name: 'Leviathan' },
  DRAGON_POSES[0],
] as const;

export const DRAGON_COLOURS = [
  { id: 'copper', label: 'Copper', swatch: '#ab6337', breath: 'Fire' },
  { id: 'forest-green', label: 'Forest Green', swatch: '#819235', breath: 'Acid' },
  { id: 'ice-blue', label: 'Ice Blue', swatch: '#69a9cf', breath: 'Frost' },
] as const;

export type DragonPose = typeof DRAGON_POSES[number];
export type DragonColour = typeof DRAGON_COLOURS[number]['id'];
export type BundledCreature = typeof BUNDLED_CREATURES[number] | DragonPose;
export type BundledCreatureSlug = BundledCreature['slug'];

const themedArtwork = new Map<string, Promise<MapAsset>>();
const appearances = new Map<string, { creature: BundledCreature; colour: DragonColour }>();
for (const creature of [...BUNDLED_CREATURES, ...DRAGON_POSES]) {
  appearances.set(creature.name, { creature, colour: 'copper' });
}
for (const creature of DRAGON_POSES) {
  for (const { id, label } of DRAGON_COLOURS) {
    const appearance = { creature, colour: id };
    appearances.set(dragonIconName(creature, id), appearance);
    if (id !== 'copper') appearances.set(`${creature.name} (${label})`, appearance);
  }
}

export function creatureAppearance(asset: Pick<MapAsset, 'name'>) {
  return appearances.get(asset.name);
}

export function dragonPoseLabel(pose: DragonPose, colour: DragonColour): string {
  return pose.slug === 'fire-dragon'
    ? `${DRAGON_COLOURS.find(({ id }) => id === colour)!.breath} breath`
    : pose.label;
}

export function dragonIconName(creature: DragonPose, colour: DragonColour): string {
  if (colour === 'copper') return creature.name;
  const { label, breath } = DRAGON_COLOURS.find(({ id }) => id === colour)!;
  const name = creature.slug === 'fire-dragon' ? `${breath}-breathing Dragon` : creature.name;
  return `${name} (${label})`;
}

export function creatureArtworkId(creature: BundledCreature, colour: DragonColour = 'copper'): string {
  return `${creature.slug}${colour === 'copper' ? '' : `-${colour}`}`;
}

export function creatureIconPath(creature: BundledCreature, theme: MapTheme = 'coloured', colour: DragonColour = 'copper'): string {
  const seaCreature = creature.slug === 'kraken' || creature.slug === 'leviathan';
  const original = theme === 'coloured' || (theme === 'parchment-tinted' && seaCreature);
  const suffix = original ? '' : theme === 'parchment-tinted' && colour === 'copper' ? '-parchment' : `-${theme}`;
  return `atlas/${creatureArtworkId(creature, colour)}${suffix}.png`;
}

async function cachedArtwork(
  creature: BundledCreature,
  theme: MapTheme = 'coloured',
  colour: DragonColour = 'copper',
): Promise<MapAsset> {
  const path = creatureIconPath(creature, theme, colour);
  const cached = themedArtwork.get(path);
  if (cached) return cached;
  const pending = loadCreatureIcon(creature, theme, colour).catch((error: unknown) => {
    themedArtwork.delete(path);
    throw error;
  });
  themedArtwork.set(path, pending);
  return pending;
}

export async function loadCreatureIcon(
  creature: BundledCreature,
  theme: MapTheme = 'coloured',
  colour: DragonColour = 'copper',
): Promise<MapAsset> {
  const path = creatureIconPath(creature, theme, colour);
  const response = await fetch(new URL(path, document.baseURI));
  if (!response.ok) throw new Error('The creature artwork could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_ICON_FILE_BYTES || !isPngSignature(bytes)) {
    throw new Error('The creature artwork is not a supported PNG.');
  }
  return { id: `atlas-${creatureArtworkId(creature, colour)}`, name: creature.name, data: iconDataUrl('png', bytes) };
}

export function hasThemedCreatureArtwork(asset: MapAsset, theme: MapTheme): boolean {
  const appearance = creatureAppearance(asset);
  return appearance !== undefined && (theme !== 'coloured' || appearance.colour !== 'copper');
}

/** Match the original bytes so a user's import with the same name keeps its own artwork. */
export async function resolveCreatureArtwork(asset: MapAsset, theme: MapTheme): Promise<MapAsset> {
  const appearance = creatureAppearance(asset);
  if (!appearance || (theme === 'coloured' && appearance.colour === 'copper')) return asset;
  const { creature, colour } = appearance;
  const original = await cachedArtwork(creature, 'coloured', colour).catch(() => null);
  if (asset.data !== original?.data) {
    // Older projects embedded the copper artwork for all three colour choices.
    const legacy = colour === 'copper' ? null : await cachedArtwork(creature, 'coloured').catch(() => null);
    if (asset.data !== legacy?.data) return asset;
  }
  const variant = await cachedArtwork(creature, theme, colour);
  return { ...asset, data: variant.data };
}
