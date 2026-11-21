import { Component, inject } from '@angular/core';
import { REGION_KIND_CATALOG, REGION_COLOR_CATALOG, REGION_BORDER_STYLES } from '../../map/regions';
import { greyscaleColor } from '../../map/themes';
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

  swatch(fill: string): string {
    return this.store.theme() === 'monochrome' ? greyscaleColor(fill) : fill;
  }

  onKind(event: Event): void {
    const control = event.target as HTMLSelectElement;
    this.store.setRegionKind(control.value);
    control.value = this.store.selectedRegion()?.kind ?? 'region';
  }

  onBorder(event: Event): void {
    const control = event.target as HTMLSelectElement;
    this.store.setRegionBorderStyle(control.value);
    control.value = this.store.selectedRegion()?.borderStyle ?? 'solid';
  }

  onColor(event: Event): void {
    const control = event.target as HTMLInputElement;
    this.store.setRegionColor(control.value);
    control.checked = this.store.selectedRegion()?.color === control.value;
  }
}
