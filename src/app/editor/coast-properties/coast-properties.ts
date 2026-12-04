import { Component, inject, linkedSignal } from '@angular/core';
import { MAX_SOFT_COAST_MULTIPLIER, MIN_SOFT_COAST_MULTIPLIER } from '../../map/map-project';
import { EditorStore } from '../editor-store';

type CoastSlider = 'strength' | 'width';

/** The Coast fieldset of the Properties panel (Land, Water and Sea brushes): Soft coast with its Strength and Width. */
@Component({
  selector: 'app-coast-properties',
  templateUrl: './coast-properties.html',
  styleUrl: './coast-properties.scss',
})
export class CoastProperties {
  readonly store = inject(EditorStore);
  readonly minPercent = Math.round(MIN_SOFT_COAST_MULTIPLIER * 100);
  readonly maxPercent = Math.round(MAX_SOFT_COAST_MULTIPLIER * 100);
  readonly sliders: readonly { readonly key: CoastSlider; readonly label: string }[] = [
    { key: 'strength', label: 'Strength' },
    { key: 'width', label: 'Width' },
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
}
