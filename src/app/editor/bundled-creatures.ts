import { iconDataUrl, isPngSignature, MAX_ICON_FILE_BYTES, type MapAsset } from '../map/assets';

export const BUNDLED_CREATURES = [
  { slug: 'kraken', name: 'Kraken' },
  { slug: 'leviathan', name: 'Leviathan' },
  { slug: 'perched-dragon', name: 'Perched Dragon' },
] as const;

export type BundledCreature = typeof BUNDLED_CREATURES[number];
export type BundledCreatureSlug = BundledCreature['slug'];

export async function loadCreatureIcon(creature: BundledCreature): Promise<MapAsset> {
  const response = await fetch(new URL(`atlas/${creature.slug}.png`, document.baseURI));
  if (!response.ok) throw new Error('The creature artwork could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_ICON_FILE_BYTES || !isPngSignature(bytes)) {
    throw new Error('The creature artwork is not a supported PNG.');
  }
  return { id: `atlas-${creature.slug}`, name: creature.name, data: iconDataUrl('png', bytes) };
}
