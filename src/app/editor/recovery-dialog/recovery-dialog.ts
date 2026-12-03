import { Component, ElementRef, afterNextRender, computed, input, output, viewChild } from '@angular/core';

/** The startup "Recover unsaved map?" dialog. It only reports the choice; Autosave acts on it. */
@Component({
  selector: 'app-recovery-dialog',
  templateUrl: './recovery-dialog.html',
  styleUrl: './recovery-dialog.scss',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class RecoveryDialog {
  readonly name = input.required<string>();
  readonly savedAt = input.required<string>();
  readonly restoreRequested = output<void>();
  readonly discardRequested = output<void>();
  readonly savedAtText = computed(() => {
    const date = new Date(this.savedAt());
    return Number.isNaN(date.getTime()) ? this.savedAt() : date.toLocaleString();
  });
  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');

  constructor() {
    afterNextRender(() => this.focusables()[0]?.focus());
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing) return;
    const items = this.focusables();
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index < 0 || (event.shiftKey && index === 0) || (!event.shiftKey && index === items.length - 1)) {
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0])?.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.section().nativeElement.querySelectorAll<HTMLElement>('button'))
      .filter((element) => !(element as HTMLButtonElement).disabled && element.tabIndex >= 0);
  }
}
