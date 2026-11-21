import { Component, inject } from '@angular/core';
import { MAX_NOTE_NAME_LENGTH, MAX_NOTE_DESCRIPTION_LENGTH, type PlaceNotes } from '../../map/place-notes';
import { EditorStore } from '../editor-store';

@Component({
  selector: 'app-item-notes',
  templateUrl: './item-notes.html',
  styleUrl: './item-notes.scss',
})
export class ItemNotes {
  readonly store = inject(EditorStore);
  readonly maxNameLength = MAX_NOTE_NAME_LENGTH;
  readonly maxDescriptionLength = MAX_NOTE_DESCRIPTION_LENGTH;

  commit(event: Event, field: keyof PlaceNotes): void {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229) return;
    if (field === 'description' && key.key === 'Enter' && key.shiftKey) return;
    const input = event.target as HTMLInputElement | HTMLTextAreaElement;
    if (field === 'name') this.store.setSelectedItemName(input.value);
    else this.store.setSelectedItemDescription(input.value);
    input.value = this.store.selectedItemNotes()?.[field] ?? '';
    if (key.key === 'Enter') event.preventDefault();
  }

  revert(event: Event, field: keyof PlaceNotes): void {
    const key = event as KeyboardEvent;
    if (key.isComposing || key.keyCode === 229) return;
    event.preventDefault();
    event.stopPropagation();
    (event.target as HTMLInputElement | HTMLTextAreaElement).value =
      this.store.selectedItemNotes()?.[field] ?? '';
  }
}
