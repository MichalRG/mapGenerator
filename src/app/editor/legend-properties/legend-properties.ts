import { Component, effect, inject, signal, untracked } from '@angular/core';
import { LABEL_FONT_CATALOG, isLabelText } from '../../map/labels';
import { LEGEND_STYLES, LEGEND_COLUMNS, LEGEND_DEFAULT_COLUMNS, LEGEND_DEFAULT_TITLE_SIZE, LEGEND_DEFAULT_ENTRY_SIZE, LEGEND_MIN_TEXT_SIZE, LEGEND_MAX_TEXT_SIZE, MAX_LEGEND_ENTRIES, type LegendEdit, type LegendEntry } from '../../map/map-legend';
import { CREST_KINDS, RESOURCE_KINDS, SYMBOL_CATEGORIES } from '../../map/symbol-categories';
import { symbolEntry, type SymbolKind } from '../../map/symbols';
import { EditorStore } from '../editor-store';

@Component({
  selector: 'app-legend-properties',
  templateUrl: './legend-properties.html',
  styleUrl: './legend-properties.scss',
})
export class LegendProperties {
  readonly store = inject(EditorStore);
  readonly fonts = LABEL_FONT_CATALOG;
  readonly styles = LEGEND_STYLES;
  readonly columns = LEGEND_COLUMNS;
  readonly defaultColumns = LEGEND_DEFAULT_COLUMNS;
  readonly defaultTitleSize = LEGEND_DEFAULT_TITLE_SIZE;
  readonly defaultEntrySize = LEGEND_DEFAULT_ENTRY_SIZE;
  readonly minTextSize = LEGEND_MIN_TEXT_SIZE;
  readonly maxTextSize = LEGEND_MAX_TEXT_SIZE;
  readonly limit = MAX_LEGEND_ENTRIES;
  // The Resources and Crests layers' kinds follow the symbol categories as their own groups.
  readonly categories = [...SYMBOL_CATEGORIES, { label: 'Resources', kinds: RESOURCE_KINDS }, { label: 'Crests', kinds: CREST_KINDS }].map((category) => ({
    label: category.label,
    symbols: category.kinds.map((kind) => ({ kind, label: symbolEntry(kind)!.label })),
  }));
  readonly message = signal('');
  title = '';
  newLabel = '';
  newKind: SymbolKind = 'city';
  rows: LegendEntry[] = [];
  private invalidPastes = new Set<string>();
  private numberDrafts = new Set<string>();

  constructor() {
    effect(() => {
      this.store.documentRevision();
      this.store.project;
      const legend = untracked(() => this.store.legend());
      this.title = legend?.title ?? '';
      this.rows = legend?.entries.map((entry) => ({ ...entry })) ?? [];
      this.newLabel = '';
      this.invalidPastes.clear();
      this.numberDrafts.clear();
      this.message.set('');
    });
  }

  apply(change: LegendEdit): void {
    const result = this.store.applyLegendEdit(change);
    this.message.set(result.status === 'rejected' ? result.error : '');
  }

  editTitle(event: Event): void {
    this.title = (event.target as HTMLInputElement).value;
    this.invalidPastes.delete('title');
  }

  commitTitle(): void {
    if (this.invalidPastes.has('title')) return;
    this.apply({ type: 'title', title: this.title });
  }

  paste(event: ClipboardEvent, field: string): void {
    this.validateInsertion(event, event.clipboardData?.getData('text'), field);
  }

  beforeInput(event: Event, field: string): void {
    const input = event as InputEvent;
    if (input.data !== null && input.inputType.startsWith('insert')) {
      this.validateInsertion(event, input.data, field);
    }
  }

  drop(event: DragEvent, field: string): void {
    this.validateInsertion(event, event.dataTransfer?.getData('text'), field);
  }

  inputLabel(event: Event, index?: number): void {
    const value = (event.target as HTMLInputElement).value;
    const field = index === undefined ? 'new' : `row-${index}`;
    this.invalidPastes.delete(field);
    if (index === undefined) this.newLabel = value;
    else this.rows[index].label = value;
  }

  chooseKind(event: Event, index?: number): void {
    const value = (event.target as HTMLSelectElement).value;
    const kind = this.categories.flatMap((category) => category.symbols).find((entry) => entry.kind === value)?.kind;
    if (!kind) return;
    if (index === undefined) this.newKind = kind;
    else this.rows[index].kind = kind;
  }

  add(): void {
    if (this.invalidPastes.has('new')) return;
    this.apply({ type: 'entry-add', entry: { kind: this.newKind, label: this.newLabel } });
  }

  saveRow(index: number): void {
    if (this.invalidPastes.has(`row-${index}`)) return;
    this.apply({ type: 'entry-replace', index, entry: this.rows[index] });
  }

  selectStyle(event: Event): void {
    this.apply({ type: 'style', style: (event.target as HTMLSelectElement).value });
  }

  selectFont(event: Event): void {
    this.apply({ type: 'font', titleFont: (event.target as HTMLSelectElement).value });
  }

  selectColumns(event: Event): void {
    const input = event.target as HTMLSelectElement;
    const columns = LEGEND_COLUMNS.find((choice) => String(choice) === input.value);
    if (columns !== undefined) this.apply({ type: 'columns', columns });
    else this.message.set('legend.columns must be auto, 1, 2, 3 or 4');
    input.value = String(this.store.legend()?.columns ?? LEGEND_DEFAULT_COLUMNS);
  }

  editNumber(field: 'titleSize' | 'entrySize'): void {
    this.numberDrafts.add(field);
  }

  commitNumber(event: Event, field: 'titleSize' | 'entrySize'): void {
    if (!this.numberDrafts.delete(field)) return;
    const input = event.target as HTMLInputElement;
    const size = input.valueAsNumber;
    this.apply(field === 'titleSize' ? { type: 'title-size', titleSize: size } : { type: 'entry-size', entrySize: size });
    input.value = String(this.store.legend()?.[field] ??
      (field === 'titleSize' ? LEGEND_DEFAULT_TITLE_SIZE : LEGEND_DEFAULT_ENTRY_SIZE));
  }

  private validateInsertion(event: Event, text: string | undefined, field: string): void {
    const input = event.target as HTMLInputElement;
    const prospective = input.value.slice(0, input.selectionStart ?? input.value.length) +
      (text ?? '') + input.value.slice(input.selectionEnd ?? input.value.length);
    if (text !== undefined && !isLabelText(prospective)) {
      event.preventDefault();
      this.invalidPastes.add(field);
      this.message.set('Use nonblank single-line text of at most 100 UTF-16 code units.');
    }
  }
}
