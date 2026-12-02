import { Component, computed, inject, linkedSignal } from '@angular/core';
import {
  REGION_KIND_CATALOG, REGION_COLOR_CATALOG, REGION_BORDER_STYLES, regionPaletteColor, type RegionColor,
  DEFAULT_REGION_BORDER_WIDTH, MIN_REGION_BORDER_WIDTH, MAX_REGION_BORDER_WIDTH,
  DEFAULT_REGION_FILL_OPACITY, MIN_REGION_FILL_OPACITY, MAX_REGION_FILL_OPACITY,
} from '../../map/regions';
import { regionThemeBorderColor, regionThemeFillColor } from '../../map/region-render';
import { EditorStore } from '../editor-store';

@Component({
  selector: 'app-region-properties',
  templateUrl: './region-properties.html',
  styleUrl: './region-properties.scss',
})
export class RegionProperties {
  readonly store = inject(EditorStore);
  readonly kinds = REGION_KIND_CATALOG;
  readonly colors = REGION_COLOR_CATALOG;
  readonly borders = REGION_BORDER_STYLES;
  readonly borderLabels = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', 'dash-dot': 'Dash-dot', none: 'None' };
  readonly style = computed(() => this.store.activeToolId() === 'draw-region'
    ? this.store.drawRegionStyle() : this.store.selectedRegion());
  readonly pickerModes = linkedSignal(() => {
    const style = this.style();
    return { border: style?.borderColor !== undefined, fill: style?.fillColor !== undefined };
  });
  readonly readOnly = computed(() => this.store.isLayerHidden('regions') || this.store.isLayerLocked('regions'));
  readonly minWidth = MIN_REGION_BORDER_WIDTH;
  readonly maxWidth = MAX_REGION_BORDER_WIDTH;
  readonly minOpacity = MIN_REGION_FILL_OPACITY;
  readonly maxOpacity = MAX_REGION_FILL_OPACITY;
  readonly width = computed(() => this.style()?.borderWidth ?? DEFAULT_REGION_BORDER_WIDTH);
  readonly opacity = computed(() => this.style()?.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY);

  colorValue(part: 'border' | 'fill'): string {
    const style = this.style();
    if (!style) return '#000000';
    return (part === 'border'
      ? style.borderColor ?? regionThemeBorderColor(style.color, this.store.theme())
      : style.fillColor ?? (this.store.theme() === 'parchment-tinted'
        ? regionThemeFillColor(style.color, this.store.theme()) : regionPaletteColor(style.color))).toLowerCase();
  }

  onMode(event: Event, part: 'border' | 'fill'): void {
    const custom = (event.target as HTMLSelectElement).value === 'custom';
    if (this.readOnly()) return;
    if (!custom) {
      if (part === 'border') this.store.setRegionBorderColor(undefined);
      else this.store.setRegionFillColor(undefined);
    }
    this.pickerModes.update((modes) => ({ ...modes, [part]: custom }));
  }

  onCustomColor(event: Event, part: 'border' | 'fill'): void {
    const control = event.target as HTMLInputElement;
    if (part === 'border') this.store.setRegionBorderColor(control.value);
    else this.store.setRegionFillColor(control.value);
    control.value = this.colorValue(part);
  }

  onNumber(event: Event, part: 'width' | 'opacity'): void {
    const control = event.target as HTMLInputElement;
    if (part === 'width') this.store.setRegionBorderWidth(control.valueAsNumber);
    else this.store.setRegionFillOpacity(control.valueAsNumber);
    control.value = String(part === 'width' ? this.width() : this.opacity());
  }

  swatch(color: RegionColor): string {
    return regionThemeFillColor(color, this.store.theme());
  }

  onKind(event: Event): void {
    const control = event.target as HTMLSelectElement;
    this.store.setRegionKind(control.value);
    control.value = this.store.selectedRegion()?.kind ?? 'region';
  }

  onBorder(event: Event): void {
    const control = event.target as HTMLSelectElement;
    this.store.setRegionBorderStyle(control.value);
    control.value = this.style()?.borderStyle ?? 'solid';
  }

  onColor(event: Event): void {
    const control = event.target as HTMLInputElement;
    this.store.setRegionColor(control.value);
    control.checked = this.style()?.color === control.value;
  }
}
