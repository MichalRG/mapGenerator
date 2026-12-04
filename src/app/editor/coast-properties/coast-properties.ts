import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, linkedSignal } from '@angular/core';
import { defaultCoastlineColor, defaultSoftCoastColors } from '../../map/coastline-render';
import { MAX_SOFT_COAST_MULTIPLIER, MIN_SOFT_COAST_MULTIPLIER } from '../../map/map-project';
import { EditorStore } from '../editor-store';

type CoastSlider = 'strength' | 'width';
type CoastColor = 'coastline' | 'land' | 'water';
interface CoastColorRow { readonly key: CoastColor; readonly label: string }

/**
 * The Coast fieldset of the Properties panel (Land, Water and Sea brushes): the Coastline colour, and
 * Soft coast with its Strength, Width and Land and Water glow colours.
 */
@Component({
  selector: 'app-coast-properties',
  templateUrl: './coast-properties.html',
  styleUrl: './coast-properties.scss',
  imports: [NgTemplateOutlet],
})
export class CoastProperties {
  readonly store = inject(EditorStore);
  readonly minPercent = Math.round(MIN_SOFT_COAST_MULTIPLIER * 100);
  readonly maxPercent = Math.round(MAX_SOFT_COAST_MULTIPLIER * 100);
  readonly sliders: readonly { readonly key: CoastSlider; readonly label: string }[] = [
    { key: 'strength', label: 'Strength' },
    { key: 'width', label: 'Width' },
  ];
  readonly coastlineRow: CoastColorRow = { key: 'coastline', label: 'Coastline' };
  readonly glowRows: readonly CoastColorRow[] = [
    { key: 'land', label: 'Land glow' },
    { key: 'water', label: 'Water glow' },
  ];
  // The value shown while a slider is dragged; the store changes only on release. Any store change
  // (a commit, the Soft coast toggle, New or Open) drops it.
  private readonly dragging = linkedSignal<readonly [boolean, number, number], { readonly key: CoastSlider; readonly percent: number } | null>({
    source: () => [this.store.softCoast(), this.store.softCoastStrength(), this.store.softCoastWidth()],
    computation: () => null,
  });

  percent(key: CoastSlider): number {
    const drag = this.dragging();
    return drag?.key === key ? drag.percent : this.storedPercent(key);
  }

  private storedPercent(key: CoastSlider): number {
    return Math.round((key === 'strength' ? this.store.softCoastStrength() : this.store.softCoastWidth()) * 100);
  }

  onSoftCoastChange(event: Event): void {
    const box = event.target as HTMLInputElement;
    this.dragging.set(null);
    if (!this.store.setSoftCoast(box.checked)) box.checked = this.store.softCoast();
  }

  /** Releasing at the stored value fires no change, so the drag ends here. */
  onSliderRelease(key: CoastSlider, event: Event): void {
    if (Number((event.target as HTMLInputElement).value) === this.storedPercent(key)) this.dragging.set(null);
  }

  onSliderBlur(key: CoastSlider, event: Event): void {
    this.dragging.set(null);
    (event.target as HTMLInputElement).value = String(this.storedPercent(key));
  }

  onSliderInput(key: CoastSlider, event: Event): void {
    const percent = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(percent)) this.dragging.set({ key, percent });
  }

  onSliderChange(key: CoastSlider, event: Event): void {
    const slider = event.target as HTMLInputElement;
    const multiplier = Math.round(Number(slider.value)) / 100;
    this.dragging.set(null);
    if (key === 'strength') this.store.setSoftCoastStrength(multiplier);
    else this.store.setSoftCoastWidth(multiplier);
    slider.value = String(this.percent(key));
  }

  /** The custom colour, or null while the theme colour is used. */
  customColor(key: CoastColor): string | null {
    if (key === 'coastline') return this.store.coastlineColor();
    return key === 'land' ? this.store.softCoastLandColor() : this.store.softCoastWaterColor();
  }

  /** The colour the map is drawn with: the custom one, else the theme's. */
  effectiveColor(key: CoastColor): string {
    const custom = this.customColor(key);
    if (custom) return custom;
    const theme = this.store.theme();
    return key === 'coastline' ? defaultCoastlineColor(theme) : defaultSoftCoastColors(theme, this.store.waterColors()?.water)[key];
  }

  onColorChange(key: CoastColor, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.setColor(key, input.value);
    input.value = this.effectiveColor(key);
  }

  resetColor(key: CoastColor): void {
    this.setColor(key, null);
  }

  private setColor(key: CoastColor, color: string | null): void {
    if (key === 'coastline') this.store.setCoastlineColor(color);
    else if (key === 'land') this.store.setSoftCoastLandColor(color);
    else this.store.setSoftCoastWaterColor(color);
  }
}
