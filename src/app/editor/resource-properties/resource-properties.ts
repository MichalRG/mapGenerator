import { Component, inject } from '@angular/core';
import { RESOURCE_KINDS } from '../../map/resources';
import { symbolThumbnail } from '../../map/symbol-render';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, SYMBOL_SCALE_STEP, symbolEntry } from '../../map/symbols';
import { EditorStore } from '../editor-store';

/**
 * The Resources section of the Properties panel (Resource tool): a picker of the fifteen resource badges
 * with their names, and the Size of the next resource placed.
 */
@Component({
  selector: 'app-resource-properties',
  templateUrl: './resource-properties.html',
  styleUrl: './resource-properties.scss',
})
export class ResourceProperties {
  readonly store = inject(EditorStore);
  readonly minScale = MIN_SYMBOL_SCALE;
  readonly maxScale = MAX_SYMBOL_SCALE;
  readonly scaleStep = SYMBOL_SCALE_STEP;
  readonly resources = RESOURCE_KINDS.map((kind) => {
    const entry = symbolEntry(kind)!;
    return { kind, label: entry.label, paths: symbolThumbnail(entry) };
  });

  onScale(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setResourceScale(input.value);
    // A rejected or unchanged value would otherwise stay in the DOM.
    input.value = String(this.store.resourceScale());
  }

  onArrow(event: KeyboardEvent): void {
    const direction = { ArrowLeft: -1, ArrowUp: -3, ArrowRight: 1, ArrowDown: 3 }[event.key];
    if (direction === undefined) return;
    const current = event.target;
    if (!(current instanceof HTMLButtonElement) || current.getAttribute('role') !== 'radio') return;
    const radios = Array.from(current.closest('[role="radiogroup"]')?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const next = radios[(radios.indexOf(current) + direction + radios.length) % radios.length];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
  }
}
