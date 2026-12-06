import { Component, computed, inject, input } from '@angular/core';
import { symbolAttribute, type SymbolAttributeKey } from '../../map/symbol-attributes';
import { artThumbnail } from '../../map/symbol-render';
import { EditorStore } from '../editor-store';

/**
 * One attribute row of the Properties panel (Skin tone, Species, Roof colour, Sail colour, Fruit): a
 * swatch per value with the current one checked. With Place symbol it sets the remembered value of the
 * next symbols placed; with `selected` it edits the selected symbol as one undo step.
 */
@Component({
  selector: 'app-symbol-attribute-properties',
  templateUrl: './symbol-attribute-properties.html',
  styleUrl: './symbol-attribute-properties.scss',
  host: { '[attr.data-attribute]': 'key()' },
})
export class SymbolAttributeProperties {
  readonly store = inject(EditorStore);
  readonly key = input.required<SymbolAttributeKey>();
  readonly selected = input(false);
  readonly attribute = computed(() => symbolAttribute(this.key()));
  readonly options = computed(() => {
    const attribute = this.attribute();
    return attribute.values.map((value) => {
      const swatch = attribute.swatch(value as never);
      return {
        value,
        label: attribute.valueLabels[value as never] as string,
        background: 'background' in swatch ? swatch.background : null,
        paths: 'art' in swatch ? artThumbnail(swatch.art) : null,
      };
    });
  });
  readonly current = computed((): string | null => this.selected()
    ? this.store.selectedSymbolAttributes()[this.key()] ?? null
    : this.store.symbolAttributes()[this.key()]);

  onChoose(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (this.selected()) this.store.setSelectedSymbolAttribute(this.key(), value);
    else this.store.setSymbolAttribute(this.key(), value);
  }
}
