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
  { id: 'copper', label: 'Copper', swatch: '#ab6337' },
  { id: 'forest-green', label: 'Forest Green', swatch: '#5a793e' },
  { id: 'ice-blue', label: 'Ice Blue', swatch: '#69a9cf' },
] as const;

export type DragonPose = typeof DRAGON_POSES[number];
export type DragonColour = typeof DRAGON_COLOURS[number]['id'];
export type BundledCreature = typeof BUNDLED_CREATURES[number] | DragonPose;
export type BundledCreatureSlug = BundledCreature['slug'];

const themedArtwork = new Map<string, Promise<MapAsset>>();
const tintedArtwork = new Map<string, Promise<string>>();
const appearances = new Map<string, { creature: BundledCreature; colour: DragonColour }>();
for (const creature of [...BUNDLED_CREATURES, ...DRAGON_POSES]) {
  appearances.set(creature.name, { creature, colour: 'copper' });
}
for (const creature of DRAGON_POSES) {
  for (const { id } of DRAGON_COLOURS) {
    appearances.set(dragonIconName(creature, id), { creature, colour: id });
  }
}

export function creatureAppearance(asset: Pick<MapAsset, 'name'>) {
  return appearances.get(asset.name);
}

export function dragonIconName(creature: DragonPose, colour: DragonColour): string {
  if (colour === 'copper') return creature.name;
  const label = DRAGON_COLOURS.find(({ id }) => id === colour)?.label;
  return `${creature.name} (${label})`;
}

export function dragonColourFilter(colour: DragonColour, theme: MapTheme): string {
  if (colour === 'copper' || theme === 'monochrome' || theme === 'parchment') return 'none';
  const hue = colour === 'forest-green' ? 77 : 171;
  const saturation = theme === 'parchment-tinted' ? 0.75 : 0.96;
  return `hue-rotate(${hue}deg) saturate(${saturation})${colour === 'ice-blue' ? ' brightness(1.13)' : ''}`;
}

export function creatureIconPath(creature: BundledCreature, theme: MapTheme = 'coloured'): string {
  const suffix = theme === 'monochrome' ? '-monochrome'
    : theme === 'coloured' ? '' : '-parchment';
  return `atlas/${creature.slug}${suffix}.png`;
}

export async function loadCreatureIcon(creature: BundledCreature, theme: MapTheme = 'coloured'): Promise<MapAsset> {
  const response = await fetch(new URL(creatureIconPath(creature, theme), document.baseURI));
  if (!response.ok) throw new Error('The creature artwork could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_ICON_FILE_BYTES || !isPngSignature(bytes)) {
    throw new Error('The creature artwork is not a supported PNG.');
  }
  return { id: `atlas-${creature.slug}`, name: creature.name, data: iconDataUrl('png', bytes) };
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
  const original = await cachedArtwork(creature, 'coloured').catch(() => null);
  if (asset.data !== original?.data) return asset;
  const variant = theme === 'coloured' ? original : await cachedArtwork(creature, theme);
  const filter = dragonColourFilter(colour, theme);
  const data = filter === 'none' ? variant.data : await cachedTint(creature, theme, colour, variant.data, filter);
  return { ...asset, data };
}

function cachedArtwork(creature: BundledCreature, theme: MapTheme): Promise<MapAsset> {
  const key = creatureIconPath(creature, theme);
  const cached = themedArtwork.get(key);
  if (cached) return cached;
  const pending = loadCreatureIcon(creature, theme).catch((error: unknown) => {
    themedArtwork.delete(key);
    throw error;
  });
  themedArtwork.set(key, pending);
  return pending;
}

function cachedTint(creature: BundledCreature, theme: MapTheme, colour: DragonColour, data: string, filter: string): Promise<string> {
  const key = `${creatureIconPath(creature, theme)} ${colour}`;
  const cached = tintedArtwork.get(key);
  if (cached) return cached;
  const pending = paintTint(data, filter).catch((error: unknown) => {
    tintedArtwork.delete(key);
    throw error;
  });
  tintedArtwork.set(key, pending);
  return pending;
}

async function paintTint(data: string, filter: string): Promise<string> {
  const image = new Image();
  image.src = data;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The dragon colour could not be drawn.');
  ctx.filter = filter;
  ctx.drawImage(image, 0, 0);
  return canvas.toDataURL('image/png');
}
