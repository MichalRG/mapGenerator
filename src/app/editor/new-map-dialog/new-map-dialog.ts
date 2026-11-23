import { Component, ElementRef, Injector, afterNextRender, inject, output, signal, viewChild } from '@angular/core';
import { DEFAULT_MAP_HEIGHT, DEFAULT_MAP_WIDTH, type MapProject } from '../../map/map-project';
import type { MapSize } from '../../map/map-size';
import { EditorStore } from '../editor-store';
import { MapSizePicker } from '../map-size-picker/map-size-picker';

@Component({
  selector: 'app-new-map-dialog',
  imports: [MapSizePicker],
  templateUrl: './new-map-dialog.html',
  styleUrl: './new-map-dialog.scss',
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class NewMapDialog {
  readonly createRequested = output<MapSize>();
  readonly closed = output<void>();
  readonly initialSize = { width: DEFAULT_MAP_WIDTH, height: DEFAULT_MAP_HEIGHT };
  readonly pending = signal<{ size: MapSize; project: MapProject; revision: number } | null>(null);
  private readonly store = inject(EditorStore);
  private readonly injector = inject(Injector);
  private readonly picker = viewChild.required(MapSizePicker);
  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly backButton = viewChild<ElementRef<HTMLButtonElement>>('backButton');
  private readonly createButton = viewChild.required<ElementRef<HTMLButtonElement>>('createButton');

  constructor() {
    afterNextRender(() => this.focusables()[0]?.focus());
  }

  create(): void {
    if (this.pending()) return;
    const result = this.picker().readSize();
    if (!result.ok) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (this.store.documentDirty()) {
      this.pending.set({ size: result.size, project: this.store.project, revision: this.store.documentRevision() });
      afterNextRender(() => this.backButton()?.nativeElement.focus(), { injector: this.injector });
      return;
    }
    this.createRequested.emit(result.size);
  }

  discard(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (!pending || pending.project !== this.store.project || pending.revision !== this.store.documentRevision()) return;
    this.createRequested.emit(pending.size);
  }

  back(): void {
    this.pending.set(null);
    afterNextRender(() => this.createButton().nativeElement.focus(), { injector: this.injector });
  }

  close(): void {
    this.store.closeNewDialog();
    this.closed.emit();
  }

  onKeydown(event: KeyboardEvent): void {
    if (!this.store.newDialogOpen() || event.defaultPrevented || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'Tab') {
      const items = this.focusables();
      const index = items.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || (event.shiftKey && index === 0) || (!event.shiftKey && index === items.length - 1)) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) : items[0])?.focus();
      }
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.section().nativeElement.querySelectorAll<HTMLElement>('button,input,select,[tabindex]'))
      .filter((element) => !(element as HTMLButtonElement).disabled && element.tabIndex >= 0);
  }
}
