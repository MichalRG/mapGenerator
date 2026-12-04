import { Component, computed, inject, input } from '@angular/core';
import { TerrainCode } from '../../map/catalog';
import { mapThemePalette, type MapTheme } from '../../map/themes';
import {
  WATER_TEXTURE_CATALOG,
  type WaterTextureTerrain,
  type WaterTextureVariant,
} from '../../map/water-textures';
import { EditorStore } from '../editor-store';
import { waterTextureCanvas } from '../water-texture-tiles';

export interface WaterTextureSwatch {
  readonly id: WaterTextureVariant | 'none';
  readonly label: string;
  /** The CSS background-image of the preview, or null for the plain terrain colour. */
  readonly image: string | null;
}

const previews = new Map<string, string>();

/**
 * The tile of a variant as a CSS url(), built once per theme, terrain and variant; null without a
 * canvas, in which case the swatch shows the plain terrain colour.
 */
function previewImage(theme: MapTheme, terrain: WaterTextureTerrain, variant: WaterTextureVariant): string | null {
  const key = `${theme}:${terrain}:${variant}`;
  const cached = previews.get(key);
  if (cached) return cached;
  // Typed string, but returns null where canvas encoding is unavailable (jsdom).
  let url: string | null;
  try {
    url = waterTextureCanvas(theme, terrain, variant).toDataURL('image/png');
  } catch {
    return null;
  }
  if (!url?.startsWith('data:image/png')) return null;
  const image = `url("${url}")`;
  previews.set(key, image);
  return image;
}

/** The Sea texture (Sea brush) or Lake texture (Water brush) swatches of the Properties panel. */
@Component({
  selector: 'app-water-texture-properties',
  templateUrl: './water-texture-properties.html',
  styleUrl: '../biome-look-properties/biome-look-properties.scss',
})
export class WaterTextureProperties {
  readonly terrain = input.required<WaterTextureTerrain>();
  readonly store = inject(EditorStore);
  readonly title = computed(() => (this.terrain() === 'sea' ? 'Sea texture' : 'Lake texture'));
  readonly color = computed(
    () => mapThemePalette(this.store.theme()).terrainColors[this.terrain() === 'sea' ? TerrainCode.Sea : TerrainCode.Water],
  );
  readonly selected = computed<WaterTextureVariant | 'none'>(() => this.store.waterTextures()?.[this.terrain()] ?? 'none');
  readonly swatches = computed<readonly WaterTextureSwatch[]>(() => {
    const theme = this.store.theme(),
      terrain = this.terrain();
    return [
      { id: 'none', label: 'None', image: null },
      ...WATER_TEXTURE_CATALOG.map((entry) => ({ ...entry, image: previewImage(theme, terrain, entry.id) })),
    ];
  });

  /** Enter and Space pick the focused swatch (radios natively ignore Enter). */
  selectByKey(id: WaterTextureVariant | 'none', event: Event): void {
    event.preventDefault();
    this.select(id, event);
  }

  select(id: WaterTextureVariant | 'none', event: Event): void {
    this.store.setWaterTexture(this.terrain(), id === 'none' ? null : id);
    const selected = this.selected();
    for (const radio of (event.target as HTMLInputElement)
      .closest('fieldset')
      ?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? [])
      radio.checked = radio.value === selected;
  }
}
