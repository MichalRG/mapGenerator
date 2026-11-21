import { Component, ElementRef, afterNextRender, inject, output, viewChild } from '@angular/core';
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
  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');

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
