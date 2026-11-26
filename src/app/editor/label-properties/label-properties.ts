import { Component, inject } from '@angular/core';
import {
  LABEL_COLOR_CATALOG,
  LABEL_BACKGROUNDS,
  LABEL_CURVE_STEP,
  LABEL_FONT_CATALOG,
  LABEL_LETTER_SPACING_STEP,
  LABEL_SIZE_STEP,
  MAX_LABEL_CURVE,
  MAX_LABEL_LETTER_SPACING,
  MAX_LABEL_SIZE,
  MAX_LABEL_TEXT_LENGTH,
  MIN_LABEL_CURVE,
  MIN_LABEL_LETTER_SPACING,
  MIN_LABEL_SIZE,
} from '../../map/labels';
import { EditorStore } from '../editor-store';
import { prepareLabelFonts } from '../label-fonts';

/**
 * The label controls of the Properties panel. The Toolbar renders this only while a label tool is
 * active. Every control shows the store signals; with a label selected a commit edits that label as
 * one undo step, otherwise it sets the text and style for new labels.
 *
 * Every handler writes the store value back to the element: a rejected or no-op commit leaves the
 * signal unchanged, so Angular would not rewrite the DOM itself.
 */
@Component({
  selector: 'app-label-properties',
  templateUrl: './label-properties.html',
  styleUrl: './label-properties.scss',
})
export class LabelProperties {
  readonly store = inject(EditorStore);
  readonly fonts = LABEL_FONT_CATALOG;
  readonly colors = LABEL_COLOR_CATALOG;
  readonly backgrounds = LABEL_BACKGROUNDS;
  readonly maxTextLength = MAX_LABEL_TEXT_LENGTH;
  readonly minSize = MIN_LABEL_SIZE;
  readonly maxSize = MAX_LABEL_SIZE;
  readonly sizeStep = LABEL_SIZE_STEP;
  readonly minSpacing = MIN_LABEL_LETTER_SPACING;
  readonly maxSpacing = MAX_LABEL_LETTER_SPACING;
  readonly spacingStep = LABEL_LETTER_SPACING_STEP;
  readonly minCurve = MIN_LABEL_CURVE;
  readonly maxCurve = MAX_LABEL_CURVE;
  readonly curveStep = LABEL_CURVE_STEP;

  constructor() {
    // Previews are optional; errors for faces actually used on the map are reported by MapCanvas.
    if (typeof FontFace !== 'undefined' && document.fonts) {
      void prepareLabelFonts(this.fonts.map(({ id }) => ({ font: id, bold: false, italic: false })))
        .catch(() => undefined);
    }
  }

  /**
   * Enter commits the text; typing alone never does. Enter then blur re-commits a no-op. An Enter
   * that confirms an IME composition (CJK input and similar) belongs to the composition, so it does
   * not commit a half-composed value.
   */
  onTextEnter(event: Event): void {
    if (isImeKey(event)) return;
    this.commitText(event);
  }

  /**
   * Leaving the field commits the text. When the whole browser window loses focus (for example on
   * alt-tab) the field stays the document's active element, so nothing is committed then: the
   * edit stays pending in the field, which gets focus back with the window, and the next Enter,
   * blur or canvas press commits it.
   */
  onTextBlur(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.ownerDocument.activeElement === input) return;
    this.commitText(event);
  }

  /** Escape drops the pending edit and commits nothing; an Escape that cancels an IME composition is left alone. */
  revertText(event: Event): void {
    if (isImeKey(event)) return;
    (event.target as HTMLInputElement).value = this.store.labelText();
  }

  private commitText(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelText(input.value);
    input.value = this.store.labelText();
  }

  onSize(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelSize(input.value);
    input.value = String(this.store.labelSize());
  }

  onLetterSpacing(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelLetterSpacing(input.value);
    input.value = String(this.store.labelLetterSpacing());
  }

  onCurve(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelCurve(input.value);
    input.value = String(this.store.labelCurve());
  }

  onFont(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setLabelFont(select.value);
    select.value = this.store.labelFont();
  }

  /**
   * The Colour swatches are native radios in one fieldset. After the store call the radio that
   * matches the store value is checked again, so exactly one swatch stays checked also when the
   * store rejects or ignores the choice (the browser has already unchecked the previous one).
   */
  onColor(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelColor(input.value);
    const color = this.store.labelColor();
    const group = input.closest('fieldset');
    const radios = group ? Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]')) : [input];
    for (const radio of radios) radio.checked = radio.value === color;
  }

  onBold(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelBold(input.checked);
    input.checked = this.store.labelBold();
  }

  onItalic(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setLabelItalic(input.checked);
    input.checked = this.store.labelItalic();
  }

  onBackground(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setLabelBackground(select.value);
    select.value = this.store.labelBackground();
  }
}

/** A key event that is part of an IME composition (keyCode 229 covers browsers that clear isComposing early). */
function isImeKey(event: Event): boolean {
  const e = event as KeyboardEvent;
  return e.isComposing === true || e.keyCode === 229;
}
