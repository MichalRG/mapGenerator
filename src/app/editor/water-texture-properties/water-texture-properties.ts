import { Component, computed, inject, input } from '@angular/core';
import type { MapTheme } from '../../map/themes';
import {
  themeWaterColor,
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
 * The tile of a variant as a CSS url(), built once per theme, terrain, variant and custom colour; null
 * without a canvas, in which case the swatch shows the plain terrain colour.
 */
function previewImage(theme: MapTheme, terrain: WaterTextureTerrain, variant: WaterTextureVariant, color: string | null): string | null {
  const key = `${theme}:${terrain}:${variant}:${color ?? ''}`;
  const cached = previews.get(key);
  if (cached) return cached;
  // Typed string, but returns null where canvas encoding is unavailable (jsdom).
  let url: string | null;
  try {
    url = waterTextureCanvas(theme, terrain, variant, color).toDataURL('image/png');
  } catch {
    return null;
  }
  if (!url?.startsWith('data:image/png')) return null;
  const image = `url("${url}")`;
  if (previews.size >= 64) previews.clear();
  previews.set(key, image);
  return image;
}

/**
 * The Sea colour and Sea texture swatches (Sea brush) or the Lake colour and Lake texture swatches
 * (Water brush) of the Properties panel.
 */
@Component({
  selector: 'app-water-texture-properties',
  templateUrl: './water-texture-properties.html',
  styleUrls: ['../biome-look-properties/biome-look-properties.scss', './water-texture-properties.scss'],
})
export class WaterTextureProperties {
  readonly terrain = input.required<WaterTextureTerrain>();
  readonly store = inject(EditorStore);
  readonly title = computed(() => (this.terrain() === 'sea' ? 'Sea texture' : 'Lake texture'));
  readonly colorLabel = computed(() => (this.terrain() === 'sea' ? 'Sea colour' : 'Lake colour'));
  /** The custom colour of this water area, or null while the theme colour is used. */
  readonly customColor = computed(() => this.store.waterColors()?.[this.terrain()] ?? null);
  /** The colour the area is drawn with: the custom one, else the theme's. */
  readonly color = computed(() => this.customColor() ?? themeWaterColor(this.store.theme(), this.terrain()));
  readonly selected = computed<WaterTextureVariant | 'none'>(() => this.store.waterTextures()?.[this.terrain()] ?? 'none');
  /** Whether this area's texture is drawn randomised, without a visible repeat. */
  readonly randomised = computed(() => !!this.store.waterTextureRandomise()?.[this.terrain()]);
  readonly swatches = computed<readonly WaterTextureSwatch[]>(() => {
    const theme = this.store.theme(),
      terrain = this.terrain(),
      custom = this.customColor();
    return [
      { id: 'none', label: 'None', image: null },
      ...WATER_TEXTURE_CATALOG.map((entry) => ({ ...entry, image: previewImage(theme, terrain, entry.id, custom) })),
    ];
  });

  onColorChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setWaterColor(this.terrain(), input.value);
    input.value = this.color();
  }

  resetColor(): void {
    this.store.setWaterColor(this.terrain(), null);
  }

  randomise(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setWaterTextureRandomise(this.terrain(), input.checked);
    input.checked = this.randomised();
  }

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
