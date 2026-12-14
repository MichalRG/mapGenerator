import { Component, inject, viewChild } from '@angular/core';
import { EditorStore } from '../editor-store';
import { MapCanvas } from '../map-canvas/map-canvas';
import { isPanShortcut, isPathFinishKey, isSymbolDeleteKey, isSymbolMirrorKey, shortcutAction } from '../shortcuts';
import { Toolbar } from '../toolbar/toolbar';
import { DesktopBridge } from '../desktop-bridge';
import { LEGEND_TEXT_MEASURE, measureLegendText } from '../legend-text-measure';
import { Autosave } from '../autosave';
import { RecoveryDialog } from '../recovery-dialog/recovery-dialog';

@Component({
  selector: 'app-map-editor',
  imports: [Toolbar, MapCanvas, RecoveryDialog],
  providers: [EditorStore, Autosave, { provide: LEGEND_TEXT_MEASURE, useValue: measureLegendText }],
  templateUrl: './map-editor.html',
  styleUrl: './map-editor.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
  },
})
export class MapEditor {
  readonly store = inject(EditorStore);
  // Optional so the editor's key handling can be built without the component's providers.
  readonly autosave = inject(Autosave, { optional: true });
  private readonly desktop = inject(DesktopBridge);
  private readonly canvas = viewChild(MapCanvas);

  constructor() {
    void this.autosave?.start();
  }

  onKeydown(e: KeyboardEvent): void {
    if (this.desktop.available && e.metaKey && e.key.toLowerCase() === 'z') return;
    // No editor shortcut acts while the Generate or Export dialog is open, wherever the focus is (owner S5b Q4, X1).
    // This listener is registered before the dialog's, so it still sees a dialog open on Escape.
    if (this.store.modalDialogOpen()) return;
    if (isPanShortcut(e)) {
      if (this.store.activeToolId() === 'pan' && !this.store.movingCompass() && !this.store.legendEditing()) return;
      e.preventDefault();
      // Switching tools normally finishes drafts. Escape discards them first.
      this.store.cancelPath();
      this.store.cancelRegion();
      this.canvas()?.endToolInteraction();
      this.store.setMovingCompass(false);
      this.store.selectTool('pan');
      return;
    }
    const action = shortcutAction(e);
    if (action === null) {
      if (isSymbolMirrorKey(e)) {
        if (this.store.toggleSymbolMirror()) e.preventDefault();
        return;
      }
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
