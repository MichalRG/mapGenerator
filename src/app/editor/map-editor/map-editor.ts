import { Component, inject } from '@angular/core';
import { EditorStore } from '../editor-store';
import { MapCanvas } from '../map-canvas/map-canvas';
import { isSymbolDeleteKey, shortcutAction } from '../shortcuts';
import { Toolbar } from '../toolbar/toolbar';

@Component({
  selector: 'app-map-editor',
  imports: [Toolbar, MapCanvas],
  providers: [EditorStore],
  templateUrl: './map-editor.html',
  styleUrl: './map-editor.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class MapEditor {
  readonly store = inject(EditorStore);

  onKeydown(e: KeyboardEvent): void {
    const action = shortcutAction(e);
    if (action === null) {
      // Prevented only when a selected symbol was actually deleted.
      if (isSymbolDeleteKey(e) && this.store.deleteSelectedSymbol()) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (action === 'undo') {
      this.store.undo();
    } else {
      this.store.redo();
    }
  }
}
