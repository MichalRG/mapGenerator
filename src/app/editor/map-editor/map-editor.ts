import { Component, inject } from '@angular/core';
import { EditorStore } from '../editor-store';
import { MapCanvas } from '../map-canvas/map-canvas';
import { isPathCancelKey, isPathFinishKey, isSymbolDeleteKey, shortcutAction } from '../shortcuts';
import { Toolbar } from '../toolbar/toolbar';
import { DesktopBridge } from '../desktop-bridge';
import { LEGEND_TEXT_MEASURE, measureLegendText } from '../legend-text-measure';

@Component({
  selector: 'app-map-editor',
  imports: [Toolbar, MapCanvas],
  providers: [EditorStore, { provide: LEGEND_TEXT_MEASURE, useValue: measureLegendText }],
  templateUrl: './map-editor.html',
  styleUrl: './map-editor.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class MapEditor {
  readonly store = inject(EditorStore);
  private readonly desktop = inject(DesktopBridge);

  onKeydown(e: KeyboardEvent): void {
    if (this.desktop.available && e.metaKey && e.key.toLowerCase() === 'z') return;
    // No editor shortcut acts while the Generate or Export dialog is open, wherever the focus is (owner S5b Q4, X1).
    // This listener is registered before the dialog's, so it still sees a dialog open on Escape.
    if (this.store.modalDialogOpen()) return;
    const action = shortcutAction(e);
    if (action === null) {
      // Each key is prevented only when the store reports that it actually did something.
      if (isSymbolDeleteKey(e)) {
        if (
          this.store.deleteSelectedSymbol() ||
          this.store.deleteSelectedPath() ||
          this.store.deleteSelectedLabel() ||
          this.store.deleteSelectedRegion()
        ) {
          e.preventDefault();
        }
        return;
      }
      if (isPathFinishKey(e)) {
        if (this.store.finishPath() || this.store.finishRegion()) e.preventDefault();
        return;
      }
      if (isPathCancelKey(e) && (this.store.cancelFreehandPath() || this.store.cancelPath() || this.store.cancelRegion())) e.preventDefault();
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
