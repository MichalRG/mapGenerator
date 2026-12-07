import { Component, inject } from '@angular/core';
import { WILDS_STYLES, type WildsMode } from '../../map/wilds';
import { EditorStore } from '../editor-store';

/** The Wilds fieldset of the Properties panel (Wilds brush): Mode Add or Erase, and the Style Add paints. */
@Component({
  selector: 'app-wilds-properties',
  templateUrl: './wilds-properties.html',
  styleUrl: './wilds-properties.scss',
})
export class WildsProperties {
  readonly store = inject(EditorStore);
  readonly modes: readonly { readonly value: WildsMode; readonly label: string }[] = [
    { value: 'add', label: 'Add' },
    { value: 'erase', label: 'Erase' },
  ];
  readonly effects = [ { value: 'wilds', label: 'Dust and tufts' }, { value: 'cracks', label: 'Cracks' } ] as const;
  readonly styles = WILDS_STYLES;
}
