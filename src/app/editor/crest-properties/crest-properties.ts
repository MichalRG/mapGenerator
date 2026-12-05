import { Component, DestroyRef, inject } from '@angular/core';
import { CREST_KINDS, CREST_LABELS, CREST_OPACITY_STEP, MAX_CREST_OPACITY, MIN_CREST_OPACITY } from '../../map/crests';
import { symbolThumbnail } from '../../map/symbol-render';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE, SYMBOL_SCALE_STEP, symbolEntry } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { IconImporter, type IconFile } from '../icon-import';
import { TEXTURE_MESSAGE_SINK } from '../texture-message';

/**
 * The Crests section of the Properties panel (Crest tool): a picker of the ten built-in crests and the
 * project's imported images, Import crest…, and the Size and Opacity of the next crest placed.
 */
@Component({
  selector: 'app-crest-properties',
  templateUrl: './crest-properties.html',
  styleUrl: './crest-properties.scss',
})
export class CrestProperties {
  readonly store = inject(EditorStore);
  private readonly importer = inject(IconImporter);
  // The toolbar's message banner shows a rejected import, as for Import icons….
  private readonly sink = inject(TEXTURE_MESSAGE_SINK, { optional: true });
  private destroyed = false;
  readonly minScale = MIN_SYMBOL_SCALE;
  readonly maxScale = MAX_SYMBOL_SCALE;
  readonly scaleStep = SYMBOL_SCALE_STEP;
  readonly minOpacity = Math.round(MIN_CREST_OPACITY * 100);
  readonly maxOpacity = Math.round(MAX_CREST_OPACITY * 100);
  readonly opacityStep = Math.round(CREST_OPACITY_STEP * 100);
  readonly crests = CREST_KINDS.map((kind) => {
    const entry = symbolEntry(kind)!;
    return { kind, label: CREST_LABELS[kind], paths: symbolThumbnail(entry) };
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
  }

  opacityPercent(): number {
    return Math.round(this.store.crestOpacity() * 100);
  }

  onScale(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setCrestScale(input.value);
    // A rejected or unchanged value would otherwise stay in the DOM.
    input.value = String(this.store.crestScale());
  }

  onOpacity(event: Event): void {
    const input = event.target as HTMLInputElement;
    const percent = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(percent)) this.store.setCrestOpacity(percent / 100);
    input.value = String(this.opacityPercent());
  }

  /** Imports the chosen image as a crest: it joins the project's icons and becomes the chosen crest. */
  async onFilesChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files: IconFile[] = input.files ? Array.from(input.files) : [];
    // Cleared so that choosing the same file again fires another change event.
    input.value = '';
    if (files.length === 0) return;
    const project = this.store.project;
    const report = await this.importer.importFiles(files, 'crest');
    if (this.destroyed || this.store.project !== project) return;
    if (report.message !== null) this.sink?.showTextureMessage(report.message);
    else if (report.added.length > 0) this.sink?.showTextureMessage(null);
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

  /** The radio that takes the tab stop: the active choice. */
  checked(kind: string | null, iconId: string | null): boolean {
    const icon = this.store.activeCrestIconId();
    return iconId !== null ? icon === iconId : icon === null && this.store.activeCrestKind() === kind;
  }
}
