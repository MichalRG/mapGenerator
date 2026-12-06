import { Component, computed, inject, input } from '@angular/core';
import { BEAST_SPECIES, BEAST_SPECIES_LABELS, type BeastSpecies } from '../../map/beast-species';
import { beastSwatchArt } from '../../map/beastfolk-art';
import { INK } from '../../map/symbol-art';
import { artThumbnail } from '../../map/symbol-render';
import { EditorStore } from '../editor-store';

/**
 * The Species row of the Properties panel (Beastfolk): six head swatches with the current species checked.
 * With Place symbol it sets the remembered species of the next beast placed; with `selected` it edits the
 * selected beast as one undo step.
 */
@Component({
  selector: 'app-beast-species-properties',
  templateUrl: './beast-species-properties.html',
  styleUrl: './beast-species-properties.scss',
})
export class BeastSpeciesProperties {
  readonly store = inject(EditorStore);
  readonly selected = input(false);
  readonly options = BEAST_SPECIES.map((species) => ({
    species,
    label: BEAST_SPECIES_LABELS[species],
    paths: artThumbnail(beastSwatchArt(INK, species)),
  }));
  readonly current = computed((): BeastSpecies | null => this.selected() ? this.store.selectedBeastSpecies() : this.store.beastSpecies());

  onSpecies(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (this.selected()) this.store.setSelectedBeastSpecies(value);
    else this.store.setBeastSpecies(value);
  }
}
