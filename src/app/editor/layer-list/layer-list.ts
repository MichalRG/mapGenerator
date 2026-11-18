import { Component, inject } from '@angular/core';
import { MAP_LAYER_CATALOG, type MapLayer } from '../../map/layers';
import { EditorStore } from '../editor-store';

/**
 * The Layers list (P1 LAYERS L1) at the top of the left column, above the Tools strip: one row per
 * layer from top to bottom, each with an eye toggle that shows or hides the layer. The toggle is a
 * plain button whose name and tooltip say what a click does ('Hide Symbols' / 'Show Symbols'); its eye
 * glyph and the struck-through row name show the state without relying on colour. A toggle is not an
 * undo step. After the name, a lock toggle (L2) locks or unlocks the layer ('Lock Symbols' /
 * 'Unlock Symbols'), shown by an open or closed padlock glyph. The rows carry no role="group" and the
 * toggles no aria-pressed, so the Tools-strip guards never see them.
 */
@Component({
  selector: 'app-layer-list',
  templateUrl: './layer-list.html',
  styleUrl: './layer-list.scss',
})
export class LayerList {
  readonly store = inject(EditorStore);
  readonly layers = MAP_LAYER_CATALOG;

  isHidden(id: MapLayer): boolean {
    return this.store.hiddenLayers().includes(id);
  }

  toggle(id: MapLayer): void {
    this.store.setLayerVisible(id, this.store.isLayerHidden(id));
  }

  isLocked(id: MapLayer): boolean {
    return this.store.lockedLayers().includes(id);
  }

  toggleLock(id: MapLayer): void {
    this.store.setLayerLocked(id, !this.store.isLayerLocked(id));
  }
}
