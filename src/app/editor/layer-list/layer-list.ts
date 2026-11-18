import { Component, ElementRef, Injector, afterNextRender, computed, inject } from '@angular/core';
import { isItemLayer, layerListOrder, type LayerMoveDirection } from '../../map/layer-order';
import { mapLayerEntry, type MapLayer, type MapLayerEntry } from '../../map/layers';
import { EditorStore } from '../editor-store';

/**
 * The Layers list (P1 LAYERS L1) at the top of the left column, above the Tools strip: one row per
 * layer from top to bottom, each with an eye toggle that shows or hides the layer. The toggle is a
 * plain button whose name and tooltip say what a click does ('Hide Symbols' / 'Show Symbols'); its eye
 * glyph and the struck-through row name show the state without relying on colour. A toggle is not an
 * undo step. After the name, a lock toggle (L2) locks or unlocks the layer ('Lock Symbols' /
 * 'Unlock Symbols'), shown by an open or closed padlock glyph. The rows carry no role="group" and the
 * toggles no aria-pressed, so the Tools-strip guards never see them.
 *
 * The rows follow the item layer order (L3): Labels, Symbols and Paths in the chosen order, top first
 * (drawn in front), then Land and Water, which never move. Each item row holds 'Move <Layer> up' and
 * 'Move <Layer> down' buttons between the name and the lock, disabled at the ends of the order. After a
 * move the focus stays on the pressed button, or on the row's other move button when the pressed one
 * became disabled, because re-ordering the rows would otherwise drop it.
 */

/** One row of the list, top to bottom. */
interface LayerRow {
  readonly entry: MapLayerEntry;
  /** Only for Labels, Symbols and Paths. */
  readonly movable: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
}
@Component({
  selector: 'app-layer-list',
  templateUrl: './layer-list.html',
  styleUrl: './layer-list.scss',
})
export class LayerList {
  readonly store = inject(EditorStore);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);

  readonly rows = computed<readonly LayerRow[]>(() => {
    const order = this.store.layerOrder();
    const rows: LayerRow[] = [];
    for (const id of layerListOrder(order)) {
      const entry = mapLayerEntry(id);
      if (!entry) continue;
      const index = isItemLayer(id) ? order.indexOf(id) : -1;
      rows.push({ entry, movable: index >= 0, canMoveUp: index > 0, canMoveDown: index >= 0 && index < order.length - 1 });
    }
    return rows;
  });

  moveLabel(entry: MapLayerEntry, direction: LayerMoveDirection): string {
    return `Move ${entry.label} ${direction}`;
  }

  move(id: MapLayer, direction: LayerMoveDirection): void {
    if (!this.store.moveLayer(id, direction)) return;
    afterNextRender(() => this.restoreFocus(id, direction), { injector: this.injector });
  }

  /** Focuses the same-named move button of the layer, or its other one when that is now disabled. */
  private restoreFocus(id: MapLayer, direction: LayerMoveDirection): void {
    const entry = mapLayerEntry(id);
    if (!entry) return;
    const find = (d: LayerMoveDirection): HTMLButtonElement | null =>
      this.host.nativeElement.querySelector<HTMLButtonElement>(`button[aria-label="${this.moveLabel(entry, d)}"]`);
    const same = find(direction);
    const target = same && !same.disabled ? same : find(direction === 'up' ? 'down' : 'up');
    target?.focus();
  }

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
