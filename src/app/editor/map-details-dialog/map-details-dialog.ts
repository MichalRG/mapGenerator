import { Component, ElementRef, afterNextRender, computed, inject, output, viewChild } from '@angular/core';
import { DEFAULT_SCALE_UNIT, MAX_SCALE_UNIT_LENGTH } from '../../map/map-scale';
import { MAX_MAP_DESCRIPTION_LENGTH } from '../../map/place-notes';
import { MAX_PROJECT_NAME_LENGTH } from '../../map/project-file';
import { EditorStore } from '../editor-store';

@Component({
  selector: 'app-map-details-dialog',
  templateUrl: './map-details-dialog.html',
  styleUrl: './map-details-dialog.scss',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class MapDetailsDialog {
  readonly store = inject(EditorStore);
  readonly closed = output<void>();
  readonly maxTitleLength = MAX_PROJECT_NAME_LENGTH;
  readonly maxDescriptionLength = MAX_MAP_DESCRIPTION_LENGTH;
  readonly maxScaleUnitLength = MAX_SCALE_UNIT_LENGTH;
  readonly scaleDistanceText = computed(() => {
    const scale = this.store.mapScale();
    return scale ? String(scale.distance) : '';
  });
  readonly scaleUnitText = computed(() => this.store.mapScale()?.unit ?? DEFAULT_SCALE_UNIT);
  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly scaleDistance = viewChild.required<ElementRef<HTMLInputElement>>('scaleDistance');
  private readonly scaleUnit = viewChild.required<ElementRef<HTMLInputElement>>('scaleUnit');

  constructor() {
    afterNextRender(() => this.focusables()[0]?.focus());
  }

  commit(event: Event, field: 'title' | 'description'): void {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229) return;
    const input = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (field === 'title') this.store.setMapTitle(input.value);
    else this.store.setMapDescription(input.value);
    input.value = field === 'title' ? this.store.mapTitle() : this.store.mapDescription();
    if (key.key === 'Enter') event.preventDefault();
  }

  /**
   * Commits both scale fields together: a blank distance removes the scale; otherwise a distance of
   * 0.001 to 1 000 000 and a non-blank unit set it. Anything rejected puts both fields back.
   */
  commitScale(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229) return;
    // Moving focus between the two fields commits nothing yet, so a half-typed pair is not rejected.
    const next = (event as FocusEvent).relatedTarget;
    if (event.type === 'blur' && (next === this.scaleDistance().nativeElement || next === this.scaleUnit().nativeElement)) return;
    // A decimal comma ("1,5") is read like a decimal point.
    const distanceText = this.scaleDistance().nativeElement.value.trim().replace(',', '.');
    const unitText = this.scaleUnit().nativeElement.value.trim();
    if (distanceText === '') this.store.setMapScale(null);
    else if (/^[+]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(distanceText)) {
      this.store.setMapScale({ distance: Number(distanceText), unit: unitText });
    }
    this.syncScaleFields();
    if (key.key === 'Enter') event.preventDefault();
  }

  revertScale(event: Event): void {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    this.syncScaleFields();
  }

  private syncScaleFields(): void {
    this.scaleDistance().nativeElement.value = this.scaleDistanceText();
    this.scaleUnit().nativeElement.value = this.scaleUnitText();
  }

  revert(event: Event, field: 'title' | 'description'): void {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    (event.target as HTMLInputElement | HTMLTextAreaElement).value =
      field === 'title' ? this.store.mapTitle() : this.store.mapDescription();
  }

  close(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && this.section().nativeElement.contains(active)) active.blur();
    this.store.closeMapDetails();
    this.closed.emit();
  }

  onKeydown(event: KeyboardEvent): void {
    if (!this.store.mapDetailsOpen() || event.defaultPrevented || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = this.focusables();
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index === -1 || (event.shiftKey && index === 0) || (!event.shiftKey && index === items.length - 1)) {
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0])?.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.section().nativeElement.querySelectorAll<HTMLElement>('input, textarea, button'))
      .filter((element) => !element.hasAttribute('disabled') && element.tabIndex >= 0);
  }
}
