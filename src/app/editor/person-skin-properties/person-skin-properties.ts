import { Component, computed, inject, input } from '@angular/core';
import { PERSON_SKINS, PERSON_SKIN_COLORS, PERSON_SKIN_LABELS, type PersonSkin } from '../../map/person-skin';
import { EditorStore } from '../editor-store';

/**
 * The Skin tone row of the Properties panel (People): six swatches with the current tone checked. With
 * Place symbol it sets the remembered tone of the next person placed; with `selected` it edits the
 * selected person as one undo step.
 */
@Component({
  selector: 'app-person-skin-properties',
  templateUrl: './person-skin-properties.html',
  styleUrl: './person-skin-properties.scss',
})
export class PersonSkinProperties {
  readonly store = inject(EditorStore);
  readonly selected = input(false);
  readonly tones = PERSON_SKINS.map((skin) => ({ skin, label: PERSON_SKIN_LABELS[skin], color: PERSON_SKIN_COLORS[skin] }));
  readonly current = computed((): PersonSkin | null => this.selected() ? this.store.selectedPersonSkin() : this.store.personSkin());

  onTone(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (this.selected()) this.store.setSelectedPersonSkin(value);
    else this.store.setPersonSkin(value);
  }
}
