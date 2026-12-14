import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, output, signal, untracked } from '@angular/core';
import { iconLimitProblem, projectAssets, type MapAsset } from '../../map/assets';
import { MOUNTAIN_SYMBOL_GROUPS, type MountainSymbolGroupId } from '../../map/symbol-categories';
import { SYMBOL_ATTRIBUTES, type SymbolAttributeKey } from '../../map/symbol-attributes';
import { SYMBOL_FEATHER_STOPS } from '../../map/symbol-art';
import { symbolThumbnail } from '../../map/symbol-render';
import { symbolEntry, type SymbolKind } from '../../map/symbols';
import { themeSymbolColor } from '../../map/themes';
import {
  DRAGON_COLOURS, DRAGON_POSES, creatureAppearance, creatureArtworkId, creatureIconPath,
  dragonIconName, dragonPoseLabel, loadCreatureIcon, type BundledCreature, type DragonColour, type DragonPose,
} from '../bundled-creatures';
import { EditorStore } from '../editor-store';
import { messageReason as reason, messageSentence as sentence } from '../error-text';
import { SymbolAttributeProperties } from '../symbol-attribute-properties/symbol-attribute-properties';
import {
  LIBRARY_CATEGORIES, SYMBOL_LIBRARY, SYMBOL_SEARCH, creatureLabel, matchesSymbolName, symbolSearchTerms,
} from '../symbol-library';

let nextSymbolPreviewId = 0;

@Component({
  selector: 'app-symbol-picker',
  templateUrl: './symbol-picker.html',
  styleUrl: './symbol-picker.scss',
  imports: [SymbolAttributeProperties],
})
export class SymbolPicker {
  readonly store = inject(EditorStore);
  readonly message = output<string | null>();
  private readonly destroyRef = inject(DestroyRef);
  private readonly placeToolActive = computed(() => this.store.activeToolId() === 'place-symbol');
  readonly symbolPreviewId = `symbol-preview-${nextSymbolPreviewId++}`;
  readonly symbolFeatherStops = SYMBOL_FEATHER_STOPS;
  readonly symbolLibrary = SYMBOL_LIBRARY;
  readonly openSymbolCategory = signal<string | null>(null);
  readonly expandedSymbolGroup = signal<string | null>(null);
  readonly symbolCategory = computed(() =>
    LIBRARY_CATEGORIES.find((category) => category.id === this.openSymbolCategory()));
  readonly symbolQuery = signal('');
  private readonly searchTerms = computed(() => symbolSearchTerms(this.symbolQuery()));
  readonly searchingSymbols = computed(() => this.searchTerms().length > 0);
  private readonly symbolMatches = computed(() => {
    const terms = this.searchTerms();
    return terms.length ? SYMBOL_SEARCH.filter(({ haystack }) => terms.every((term) => haystack.includes(term))) : [];
  });
  private readonly thumbnails = new Map<SymbolKind, ReturnType<typeof this.symbolPreview>>();
  readonly creatureLabel = creatureLabel;
  readonly creatureIconPath = creatureIconPath;
  readonly dragonIconName = dragonIconName;
  readonly dragonPoseLabel = dragonPoseLabel;
  readonly dragonPoses = DRAGON_POSES;
  readonly dragonColours = DRAGON_COLOURS;
  readonly dragonPose = signal<DragonPose>(DRAGON_POSES[0]);
  readonly dragonColour = signal<DragonColour>('copper');
  readonly dragonOptionsOpen = signal(false);
  readonly dragonPreviewTheme = computed(() => {
    const theme = this.store.theme();
    return theme === 'monochrome' || theme === 'parchment' ? 'coloured' : theme;
  });
  private readonly creatureIcons = signal<Partial<Record<string, MapAsset>>>({});
  private creatureRequest = 0;
  private readonly customSymbols = computed(() => this.store.icons().filter((asset) => this.bundledChoice(asset) === undefined));
  readonly hasCustomSymbols = computed(() => this.customSymbols().length > 0);
  readonly selectedCreature = computed(() => {
    const active = this.store.icons().find(({ id }) => id === this.store.activeIconId());
    return active ? this.bundledChoice(active) : undefined;
  });
  readonly mountainSymbolGroups = MOUNTAIN_SYMBOL_GROUPS;
  readonly mountainSymbolGroup = signal<MountainSymbolGroupId | null>(null);
  readonly visibleSymbolVariants = computed(() => {
    if (this.searchingSymbols()) {
      return this.symbolMatches().flatMap((match) => 'kind' in match ? [this.thumbnail(match.kind)] : []);
    }
    const category = this.symbolCategory();
    const group = category?.id === 'mountains' && this.mountainSymbolGroups.find(({ id }) => id === this.mountainSymbolGroup());
    return (group ? group.kinds : category?.kinds ?? []).map((kind) => this.thumbnail(kind));
  });
  readonly visibleCreatures = computed(() =>
    this.searchingSymbols()
      ? this.symbolMatches().flatMap((match) => 'creature' in match ? [match.creature] : [])
      : this.symbolCategory()?.creatures ?? []);
  readonly visibleCustomSymbols = computed(() =>
    this.searchingSymbols()
      ? this.customSymbols().filter(({ name }) => matchesSymbolName(name, this.searchTerms()))
      : this.openSymbolCategory() === 'custom' ? this.customSymbols() : []);
  readonly symbolTabStop = computed(() => {
    const activeIcon = this.store.activeIconId();
    const kind = this.store.activeSymbolKind();
    const selectedCreature = this.selectedCreature();
    const variants = this.visibleSymbolVariants(), creatures = this.visibleCreatures(), custom = this.visibleCustomSymbols();
    return creatures.find(({ slug }) => slug === selectedCreature)?.slug
      ?? variants.find((variant) => activeIcon === null && variant.kind === kind)?.kind
      ?? custom.find(({ id }) => id === activeIcon)?.id
      ?? creatures[0]?.slug ?? variants[0]?.kind ?? custom[0]?.id;
  });

  private bundledChoice(asset: MapAsset): BundledCreature['slug'] | undefined {
    const appearance = creatureAppearance(asset);
    if (!appearance) return undefined;
    const { creature, colour } = appearance;
    const { slug } = creature;
    const artworkId = creatureArtworkId(creature, colour);
    if (asset.id !== `atlas-${artworkId}` && asset.id !== `atlas-${slug}` &&
      asset.data !== this.creatureIcons()[artworkId]?.data) return undefined;
    return slug === 'kraken' || slug === 'leviathan' ? slug : 'perched-dragon';
  }

  private thumbnail(kind: SymbolKind): ReturnType<typeof this.symbolPreview> {
    const cached = this.thumbnails.get(kind);
    if (cached) return cached;
    const preview = this.symbolPreview(kind);
    this.thumbnails.set(kind, preview);
    return preview;
  }

  private symbolPreview(kind: SymbolKind) {
    const entry = symbolEntry(kind)!;
    return {
      kind, label: entry.label, marker: LIBRARY_CATEGORIES.find(({ id }) => id === 'markers')!.kinds.includes(kind),
      paths: symbolThumbnail(entry).map((path, index) => ({
        ...path,
        gradientId: path.fade || path.feather ? `${this.symbolPreviewId}-${kind}-${index}` : null,
      })),
    };
  }
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);

  /**
   * Place symbol: the attribute rows (Skin tone, Species, Roof colour, Sail colour, Fruit) of the open
   * picker category, each only while its category is open (and, for some, a kind carrying it is chosen).
   */
  readonly placeAttributeKeys = computed((): SymbolAttributeKey[] => {
    if (!this.placeToolActive() || this.store.activeIconId() !== null) return [];
    const category = this.openSymbolCategory(), kind = this.store.activeSymbolKind();
    const searching = this.searchingSymbols() && this.visibleSymbolVariants().some((variant) => variant.kind === kind);
    return SYMBOL_ATTRIBUTES.filter((attribute) => (searching || attribute.category === category) && (!attribute.needsKind || attribute.supports(kind)))
      .map((attribute) => attribute.key);
  });
  markerPreviewColor(color: string, marker: boolean): string {
    return marker && color !== 'none'
      ? themeSymbolColor(this.store.theme(), color) : color;
  }

  constructor() {
    const active = this.store.icons().find(({ id }) => id === this.store.activeIconId());
    if (active && this.bundledChoice(active) === 'perched-dragon') {
      const appearance = creatureAppearance(active)!;
      const pose = DRAGON_POSES.find(({ slug }) => slug === appearance.creature.slug);
      if (pose) this.dragonPose.set(pose);
      this.dragonColour.set(appearance.colour);
    }
    effect(() => {
      if (!this.hasCustomSymbols() && untracked(this.openSymbolCategory) === 'custom') {
        this.openSymbolCategory.set(null);
      }
    });
    const projectReplacement = this.store.projectReplaced.subscribe(() => this.resetSymbolLibrary());
    this.destroyRef.onDestroy(() => projectReplacement.unsubscribe());
  }

  private resetSymbolLibrary(): void {
    this.creatureRequest++;
    this.openSymbolCategory.set(null);
    this.expandedSymbolGroup.set(null);
    this.symbolQuery.set('');
    this.dragonOptionsOpen.set(false);
  }

  toggleSymbolGroup(label: string): void {
    this.expandedSymbolGroup.update((group) => group === label ? null : label);
  }

  onSymbolQuery(value: string): void {
    this.creatureRequest++;
    this.dragonOptionsOpen.set(false);
    this.symbolQuery.set(value);
  }

  clearSymbolQuery(): void {
    this.onSymbolQuery('');
    this.host.nativeElement.querySelector<HTMLInputElement>('#symbol-search')?.focus();
  }

  focusSymbolResult(event: Event): void {
    const first = this.host.nativeElement.querySelector<HTMLButtonElement>('.palette [tabindex="0"]');
    if (!first) return;
    event.preventDefault();
    first.focus();
  }

  openCategory(id: string, focusBack = true): void {
    this.creatureRequest++;
    this.symbolQuery.set('');
    const parent = this.symbolLibrary.find((group) => group.categories.some((category) => category.id === id));
    this.expandedSymbolGroup.set(parent?.label ?? null);
    this.dragonOptionsOpen.set(id === 'mythical-creatures' && this.selectedCreature() === 'perched-dragon');
    this.mountainSymbolGroup.set(null);
    this.openSymbolCategory.set(id);
    if (focusBack) this.focusPaletteControl('.palette-back');
  }

  backToCategories(): void {
    this.creatureRequest++;
    this.dragonOptionsOpen.set(false);
    const id = this.openSymbolCategory();
    this.openSymbolCategory.set(null);
    this.focusPaletteControl(`[data-symbol-category="${id}"]`);
  }

  selectPaletteSymbol(kind: SymbolKind): void {
    this.creatureRequest++;
    this.dragonOptionsOpen.set(false);
    this.store.selectSymbolKind(kind);
  }

  selectCustomSymbol(id: string): void {
    this.creatureRequest++;
    this.dragonOptionsOpen.set(false);
    this.store.selectIcon(id);
  }

  selectCreature(creature: BundledCreature): Promise<void> {
    const isDragon = creature.slug === 'perched-dragon';
    this.dragonOptionsOpen.set(isDragon);
    return isDragon ? this.selectDragonArtwork() : this.selectCreatureArtwork(creature);
  }

  selectDragonPose(pose: DragonPose): void {
    this.dragonPose.set(pose);
    void this.selectDragonArtwork();
  }

  selectDragonColour(colour: DragonColour): void {
    this.dragonColour.set(colour);
    void this.selectDragonArtwork();
  }

  private selectDragonArtwork(): Promise<void> {
    const pose = this.dragonPose();
    const colour = this.dragonColour();
    return this.selectCreatureArtwork(pose, colour, dragonIconName(pose, colour));
  }

  private async selectCreatureArtwork(
    creature: BundledCreature,
    colour: DragonColour = 'copper',
    name: string = creature.name,
  ): Promise<void> {
    const request = ++this.creatureRequest;
    const project = this.store.project;
    const current = () => !this.destroyRef.destroyed && project === this.store.project &&
      request === this.creatureRequest && this.placeToolActive();
    try {
      const artworkId = creatureArtworkId(creature, colour);
      const icon = this.creatureIcons()[artworkId] ?? await loadCreatureIcon(creature, 'coloured', colour);
      if (!current()) return;
      this.creatureIcons.update((icons) => ({ ...icons, [artworkId]: icon }));
      const existing = projectAssets(project).find((asset) => asset.name === name && asset.data === icon.data);
      if (existing) {
        this.store.selectIcon(existing.id);
      } else {
        const limit = iconLimitProblem(projectAssets(project), icon.data);
        if (limit) throw new Error(limit);
        this.store.addIcons(project, [{ ...icon, name }]);
      }
      this.message.emit(null);
    } catch (error) {
      if (current()) this.message.emit(`Could not select ${creature.name}: ${sentence(reason(error))}`);
    }
  }

  onSymbolArrow(event: KeyboardEvent): void {
    const direction = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (direction === undefined) return;
    const current = event.target;
    if (!(current instanceof HTMLButtonElement) || current.getAttribute('role') !== 'radio') return;
    const group = current.closest('[role="radiogroup"]');
    const radios = Array.from(group?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const next = radios[(radios.indexOf(current) + direction + radios.length) % radios.length];
    if (!next) return;
    event.preventDefault();
    next.focus();
    next.click();
  }

  showImportedSymbols(): void {
    const focused = document.activeElement;
    const recoverFocus = focused instanceof Element && this.host.nativeElement.contains(focused);
    this.openCategory('custom', recoverFocus);
  }

  recoverAfterRemoval(): boolean {
    if (this.searchingSymbols()) {
      this.focusPaletteControl('#symbol-search');
      return true;
    }
    if (this.openSymbolCategory() === 'custom' && !this.hasCustomSymbols()) this.openSymbolCategory.set(null);
    if (!this.openSymbolCategory()) return false;
    this.focusPaletteControl('.palette-back');
    return true;
  }

  private focusPaletteControl(selector: string): void {
    const project = this.store.project;
    const category = this.openSymbolCategory();
    const previous = document.activeElement;
    afterNextRender(() => {
      if (!this.placeToolActive() || this.store.project !== project ||
        this.openSymbolCategory() !== category || this.store.modalDialogOpen()) return;
      if (document.activeElement !== previous && document.activeElement !== document.body) return;
      this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
    }, { injector: this.injector });
  }
}
