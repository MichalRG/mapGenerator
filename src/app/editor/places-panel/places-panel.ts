import { Component, ElementRef, afterNextRender, computed, effect, inject, output, signal, viewChild } from '@angular/core';
import { symbolItemLayer } from '../../map/resources';
import { EditorStore } from '../editor-store';
import type { Point } from '../../map/coordinates';
import { GazetteerIndex, filterPlaces, type PlaceKindFilter, type PlaceRow } from './gazetteer';

@Component({
  selector: 'app-places-panel',
  templateUrl: './places-panel.html',
  styleUrl: './places-panel.scss',
})
export class PlacesPanel {
  readonly closed = output<void>();
  readonly store = inject(EditorStore);
  readonly query = signal('');
  readonly kind = signal<PlaceKindFilter>('all');
  readonly page = signal(0);
  private readonly activationHint = signal('');
  private readonly blockedDraft = signal<{ kind: 'path' | 'region'; first: Point } | null>(null);
  readonly hint = computed(() => {
    const blocked = this.blockedDraft();
    if (blocked) {
      const draft = blocked.kind === 'path' ? this.store.draftPath() : this.store.draftRegion();
      return draft?.[0] === blocked.first ? 'Finish or cancel the draft first.' : '';
    }
    return this.activationHint();
  });
  private readonly index = new GazetteerIndex();
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');
  readonly rows = computed(() => {
    this.store.placesRevision();
    return this.index.rows(this.store.project);
  });
  readonly matching = computed(() => filterPlaces(this.rows(), this.query(), this.kind()));
  readonly lastPage = computed(() => Math.max(0, Math.ceil(this.matching().length / 50) - 1));
  readonly currentPage = computed(() => Math.min(this.page(), this.lastPage()));
  readonly visibleRows = computed(() => this.matching().slice(this.currentPage() * 50, (this.currentPage() + 1) * 50));

  constructor() {
    afterNextRender(() => this.search().nativeElement.focus());
    effect(() => {
      const page = this.currentPage();
      if (this.page() !== page) this.page.set(page);
    });
  }

  onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.page.set(0);
    this.list().nativeElement.scrollTop = 0;
  }

  onKind(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (value !== 'all' && value !== 'symbol' && value !== 'label' && value !== 'region') return;
    this.kind.set(value);
    this.page.set(0);
    this.list().nativeElement.scrollTop = 0;
  }

  changePage(delta: number): void {
    this.page.set(Math.max(0, Math.min(this.lastPage(), this.currentPage() + delta)));
    this.list().nativeElement.scrollTop = 0;
  }

  activate(row: PlaceRow): void {
    const outcome = this.store.goToPlace(row.target);
    const path = this.store.draftPath(), region = this.store.draftRegion();
    this.blockedDraft.set(outcome === 'draft' && path?.[0] ? { kind: 'path', first: path[0] }
      : outcome === 'draft' && region?.[0] ? { kind: 'region', first: region[0] } : null);
    this.activationHint.set(outcome === 'busy' ? 'Finish the current stroke or drag first.'
      : outcome === 'modal' ? 'Close the dialog first.'
      : outcome === 'stale' ? 'This place is no longer on the map.' : '');
  }

  hidden(row: PlaceRow): boolean {
    return this.store.isLayerHidden(row.target.kind === 'symbol' ? symbolItemLayer(row.target.item) : row.target.kind === 'label' ? 'labels' : 'regions');
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') event.stopPropagation();
  }
}
