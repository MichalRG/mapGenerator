import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ATLAS_THEMES, type AtlasGeneration, type AtlasThemeId } from '../../map/atlas-themes';
import {
  LAND_AMOUNT_STEP,
  DEFAULT_LAKES,
  LANDMASS_STYLE_CATALOG,
  MAX_LAND_AMOUNT,
  MAX_SEED,
  MIN_LAND_AMOUNT,
  MIN_SEED,
  normalizeSeed,
  type GenerationOptions,
} from '../../map/generation-options';
import { MAP_GENERATOR_VERSION, type GenerationProvenance } from '../../map/generation-provenance';
import { hasPaintedTerrain, hasPlacedItems } from '../../map/map-content';
import type { Point } from '../../map/coordinates';
import type { MapProject } from '../../map/map-project';
import type { MapSize } from '../../map/map-size';
import { isMapTheme, MAP_THEME_CATALOG, type MapTheme } from '../../map/themes';
import type { ClimateShares } from '../../map/world-climate-options';
import { EditorStore } from '../editor-store';
import {
  GenerationPresets,
  MAX_GENERATION_PRESETS,
  MAX_GENERATION_PRESET_NAME_LENGTH,
  normalizePresetName,
} from '../generation-presets';
import { MapSizePicker } from '../map-size-picker/map-size-picker';
import { SeedSource } from '../seed-source';

const FOCUSABLE = 'button, input, select, textarea, [href], [tabindex]';

const CONFIRM_KEEP_TEXT =
  'Replace the terrain and biomes of this map? Symbols, paths, labels and regions are kept. Undo restores the previous terrain.';
const CONFIRM_REMOVE_TEXT =
  'Replace the terrain and biomes of this map? Symbols, paths, labels and regions are removed too. Undo restores the previous map.';

/** A Generate press waiting for 'Replace terrain': its options and the keep choice captured at the press. */
type PendingGenerate = {
  project: MapProject;
  revision: number;
} & (
  { options: GenerationOptions; keepExisting: boolean; size?: MapSize } |
  { atlas: AtlasGeneration }
);

/**
 * The floating Generate map panel. The Toolbar renders it only while the store's dialog-open flag
 * is set, so every opening creates a fresh instance with a fresh seed and no leftover confirmation.
 * Style, land amount, decorations and the keep choice (S5d) live in the store and are remembered;
 * the seed is local.
 */
@Component({
  selector: 'app-generate-dialog',
  imports: [MapSizePicker],
  templateUrl: './generate-dialog.html',
  styleUrl: './generate-dialog.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(window:resize)': 'keepOnScreen()',
  },
})
export class GenerateDialog {
  readonly store = inject(EditorStore);
  readonly presets = inject(GenerationPresets);
  private readonly seedSource = inject(SeedSource);
  private readonly injector = inject(Injector);

  /** Emits after Close or Escape closed the dialog in the store, so the opener can take the focus back. */
  readonly closed = output<void>();
  readonly position = signal<Point | null>(null);
  readonly dragging = signal(false);
  readonly collapsed = signal(false);
  private moveOrigin: { pointerId: number; offset: Point } | null = null;

  readonly styles = LANDMASS_STYLE_CATALOG;
  readonly atlasThemes = ATLAS_THEMES;
  readonly atlasStyles = MAP_THEME_CATALOG;
  private readonly currentAtlas = this.store.project.settings.generation
    ? undefined : this.store.project.settings.atlasGeneration;
  readonly atlasMode = signal(this.currentAtlas !== undefined);
  readonly atlasTheme = signal<AtlasThemeId>(this.currentAtlas?.theme ?? ATLAS_THEMES[0].id);
  readonly atlasStyle = signal<MapTheme | undefined>(this.currentAtlas?.style);
  readonly minLandAmount = MIN_LAND_AMOUNT;
  readonly maxLandAmount = MAX_LAND_AMOUNT;
  readonly landAmountStep = LAND_AMOUNT_STEP;
  readonly minSeed = MIN_SEED;
  readonly maxSeed = MAX_SEED;
  readonly climatePresets = [
    { id: 'temperate', label: 'Temperate' },
    { id: 'arid', label: 'Arid' },
    { id: 'lush', label: 'Lush' },
    { id: 'cold', label: 'Cold' },
    { id: 'swampy', label: 'Swampy' },
    { id: 'zoned', label: 'Climate zones' },
    { id: 'custom', label: 'Custom' },
  ] as const;
  readonly climateAreas = [
    { id: 'none', label: 'None' },
    { id: 'few', label: 'Few' },
    { id: 'some', label: 'Some' },
    { id: 'many', label: 'Many' },
  ] as const;
  readonly climateShares: readonly {
    id: keyof ClimateShares;
    label: string;
  }[] = [
    { id: 'plains', label: 'Plains (Grass)' },
    { id: 'forest', label: 'Forest' },
    { id: 'desert', label: 'Sand/Desert' },
    { id: 'swamp', label: 'Swamp' },
    { id: 'snow', label: 'Snow' },
  ];

  readonly maxPresetNameLength = MAX_GENERATION_PRESET_NAME_LENGTH;
  readonly presetLimitHint = `Delete a preset first (${MAX_GENERATION_PRESETS} max).`;
  /** The name of the preset chosen in the Presets select, or '' for none. */
  readonly selectedPreset = signal('');
  /** The inline Save as… name while it is shown, or null while it is hidden. */
  readonly presetNameDraft = signal<string | null>(null);
  readonly presetMessage = signal('');
  /** Set when applied settings were made with another generator version. */
  readonly versionNote = signal('');
  /** True when the draft name is new and no more presets fit. */
  readonly presetLimitReached = computed(() => {
    const name = normalizePresetName(this.presetNameDraft());
    return name !== null && this.presets.presets().length >= MAX_GENERATION_PRESETS && !this.presets.find(name);
  });
  readonly canSavePreset = computed(() =>
    !this.locked() && normalizePresetName(this.presetNameDraft()) !== null && !this.presetLimitReached());

  private customSeed = normalizeSeed(this.seedSource.next(), MIN_SEED);
  private atlasSeed = this.currentAtlas?.seed;
  readonly seed = signal(this.atlasSeed ?? this.customSeed);
  readonly initialSize = signal<MapSize>({ width: this.store.project.width, height: this.store.project.height });
  readonly changedSize = computed(() => {
    const draft = this.sizePicker()?.draftSize();
    const active = this.initialSize();
    return draft?.ok === true && (draft.size.width !== active.width || draft.size.height !== active.height);
  });
  /** The options and keep choice captured at a Generate press that is waiting for 'Replace terrain', or null. */
  readonly pendingConfirm = signal<PendingGenerate | null>(null);
  readonly confirming = computed(() => this.pendingConfirm() !== null);
  readonly replacesDocument = computed(() => {
    const pending = this.pendingConfirm();
    return pending !== null && ('atlas' in pending || pending.size !== undefined);
  });
  /** The confirmation text follows the keep choice captured at the press, not the live checkbox. */
  readonly confirmText = computed(() => {
    const pending = this.pendingConfirm();
    if (pending && 'atlas' in pending) return 'Discard unsaved changes and generate a new atlas?';
    if (pending?.size) return 'Discard unsaved changes and generate a fresh map? No items or settings carry over.';
    return pending?.keepExisting ? CONFIRM_KEEP_TEXT : CONFIRM_REMOVE_TEXT;
  });
  /** The option controls and Generate are disabled while a request runs or the confirmation is shown. */
  readonly locked = computed(() => this.store.generating() || this.confirming());
  private readonly hasSettlements = computed(() =>
    this.store.generationGenerator() === 'world' && this.store.generationSettlements() !== 'none');
  readonly resourcePlacementHint = computed(() => {
    if (this.store.generationResourcePlacement() === 'map') return 'Scattered over the whole map';
    return this.hasSettlements() ? 'Around each generated settlement' : 'Needs the World generator with settlements';
  });
  readonly crestsHint = computed(() => {
    switch (this.store.generationCrests()) {
      case 'off': return 'No generated crests';
      case 'regions': return 'One coat of arms per kept region, or per large landmass without regions (Crests layer)';
      default: return 'Coats of arms by the largest settlements (World generator with settlements only; Crests layer)';
    }
  });
  /** A store message wins over the success note. */
  readonly statusText = computed(
    () => this.store.generationMessage() || (this.store.dialogGenerationApplied() ? 'Map generated.' : ''),
  );

  private readonly section = viewChild.required<ElementRef<HTMLElement>>('section');
  private readonly sizePicker = viewChild(MapSizePicker);
  private readonly styleSelect = viewChild<ElementRef<HTMLSelectElement>>('styleSelect');
  private readonly landSlider = viewChild.required<ElementRef<HTMLInputElement>>('landSlider');
  private readonly landBox = viewChild.required<ElementRef<HTMLInputElement>>('landBox');
  private readonly seedInput = viewChild.required<ElementRef<HTMLInputElement>>('seedInput');
  private readonly generateButton = viewChild.required<ElementRef<HTMLButtonElement>>('generateButton');
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');
  private readonly backButton = viewChild<ElementRef<HTMLButtonElement>>('backButton');
  private readonly presetNameInput = viewChild<ElementRef<HTMLInputElement>>('presetNameInput');
  private readonly saveAsButton = viewChild<ElementRef<HTMLButtonElement>>('saveAsButton');

  constructor() {
    let panelResize: ResizeObserver | undefined;
    afterNextRender(() => {
      this.focusInitial();
      if (typeof ResizeObserver !== 'undefined') {
        panelResize = new ResizeObserver(() => this.keepOnScreen());
        panelResize.observe(this.section().nativeElement);
      }
    });

    // A request disables the focused Generate button, so the focus moves to Close; when the request
    // ends, restore focus only if the browser dropped it.
    let wasGenerating = untracked(() => this.store.generating());
    effect(() => {
      const now = this.store.generating();
      if (now !== wasGenerating) {
        const restore = now ? () => this.keepFocusWhileRunning() : () => this.restoreFocus();
        untracked(() => this.afterRender(restore));
      }
      wasGenerating = now;
    });

    // A confirmation asked for a replaced project no longer applies.
    const subscription = this.store.projectReplaced.subscribe((project) => {
      this.pendingConfirm.set(null);
      this.initialSize.set({ width: project.width, height: project.height });
    });
    inject(DestroyRef).onDestroy(() => {
      subscription.unsubscribe();
      panelResize?.disconnect();
    });
  }

  onStyle(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationStyle(select.value);
    select.value = this.store.generationStyle();
  }

  setAtlasMode(enabled: boolean): void {
    if (this.locked() || enabled === this.atlasMode()) return;
    this.commitSeed(this.seedInput().nativeElement.value);
    if (enabled) this.customSeed = this.seed();
    else this.atlasSeed = this.seed();
    this.atlasMode.set(enabled);
    this.seed.set(enabled ? (this.atlasSeed ?? this.customSeed) : this.customSeed);
    this.seedInput().nativeElement.value = String(this.seed());
  }

  onAtlasStyle(event: Event): void {
    if (this.locked()) return;
    const value = (event.target as HTMLSelectElement).value;
    this.atlasStyle.set(isMapTheme(value) ? value : undefined);
  }

  onMountainStyle(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationMountainStyle(select.value);
    select.value = this.store.generationMountainStyle();
  }

  onGenerator(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationGenerator(select.value);
    select.value = this.store.generationGenerator();
  }

  onMountains(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationMountains(select.value);
    select.value = this.store.generationMountains();
  }

  onMountainPasses(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationMountainPasses(select.value);
    select.value = this.store.generationMountainPasses();
  }

  onCoastline(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationCoastline(select.value);
    select.value = this.store.generationCoastline();
  }

  onClimatePreset(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationClimatePreset(
      (event.target as HTMLSelectElement).value,
    );
  }

  onRivers(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationRivers((event.target as HTMLSelectElement).value);
  }

  onLakes(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationLakes((event.target as HTMLSelectElement).value);
  }

  onSeaCoverage(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationSeaCoverage((event.target as HTMLSelectElement).value);
  }

  onCoastBrush(event: Event): void {
    if (this.locked() || this.store.generationSeaCoverage() === 'none') return;
    this.store.setGenerationCoastBrush((event.target as HTMLSelectElement).value);
  }

  onSettlements(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationSettlements((event.target as HTMLSelectElement).value);
  }

  onSettlementStyle(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationSettlementStyle((event.target as HTMLSelectElement).value);
  }

  onRoads(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationRoads((event.target as HTMLSelectElement).value);
  }

  onNameSettlements(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationNameSettlements((event.target as HTMLInputElement).checked);
  }

  onDesertAreas(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationDesertAreas(
      (event.target as HTMLSelectElement).value,
    );
  }

  onSwampAreas(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationSwampAreas(
      (event.target as HTMLSelectElement).value,
    );
  }

  onColdNorth(event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationColdNorth(
      (event.target as HTMLInputElement).checked,
    );
  }

  onClimateShare(key: keyof ClimateShares, event: Event): void {
    if (this.locked()) return;
    this.store.setGenerationCustomShare(
      key,
      (event.target as HTMLInputElement).value,
    );
  }

  onLandAmount(event: Event): void {
    this.commitLandAmount((event.target as HTMLInputElement).value);
  }

  onSeed(event: Event): void {
    this.commitSeed((event.target as HTMLInputElement).value);
  }

  onCliffs(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationCliffs(select.value);
    select.value = this.store.generationCliffs();
  }

  onWilds(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationWilds(select.value);
    select.value = this.store.generationWilds();
  }

  onTreeStyle(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationTreeStyle(select.value);
    select.value = this.store.generationTreeStyle();
  }

  onSymbols3d(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationSymbols3d(select.value === '3d');
    select.value = this.store.generationSymbols3d() ? '3d' : '2d';
  }

  onSeaCreatures(event: Event): void {
    const box = event.target as HTMLInputElement;
    this.store.setGenerationSeaCreatures(box.checked);
    box.checked = this.store.generationSeaCreatures();
  }

  onResources(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationResources(select.value);
    select.value = this.store.generationResources();
  }

  onResourcePlacement(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationResourcePlacement(select.value);
    select.value = this.store.generationResourcePlacement();
  }

  onCrests(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setGenerationCrests(select.value);
    select.value = this.store.generationCrests();
  }

  onDecorate(event: Event): void {
    const box = event.target as HTMLInputElement;
    this.store.setGenerationDecorate(box.checked);
    box.checked = this.store.generationDecorate();
  }

  onTerrainRelief(event: Event): void {
    const box = event.target as HTMLInputElement;
    this.store.setGenerationTerrainRelief(box.checked);
    box.checked = this.store.generationTerrainRelief();
  }

  onKeepExisting(event: Event): void {
    const box = event.target as HTMLInputElement;
    this.store.setGenerationKeepExisting(box.checked);
    box.checked = this.store.generationKeepExisting();
  }

  newSeed(): void {
    if (this.locked()) return;
    this.seed.set(normalizeSeed(this.seedSource.next(), MIN_SEED));
    this.seedInput().nativeElement.value = String(this.seed());
  }

  onPresetSelect(event: Event): void {
    this.selectedPreset.set((event.target as HTMLSelectElement).value);
  }

  applyPreset(): void {
    if (this.locked()) return;
    const preset = this.presets.find(this.selectedPreset());
    if (!preset) return;
    this.applySettings(preset);
    this.presetMessage.set('');
  }

  useMapSettings(): void {
    if (this.locked()) return;
    const provenance = this.store.generationProvenance();
    if (!provenance) return;
    this.applySettings(provenance);
    this.presetMessage.set('');
  }

  startSavePreset(): void {
    if (this.locked()) return;
    this.presetNameDraft.set(this.selectedPreset());
    this.presetMessage.set('');
    this.afterRender(() => this.presetNameInput()?.nativeElement.focus());
  }

  onPresetName(event: Event): void {
    this.presetNameDraft.set((event.target as HTMLInputElement).value);
  }

  onPresetNameKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.savePreset();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelSavePreset();
    }
  }

  savePreset(): void {
    if (!this.canSavePreset()) return;
    const name = normalizePresetName(this.presetNameDraft());
    if (name === null) return;
    const result = this.presets.save(name, this.readOptions());
    if (result === 'invalid' || result === 'full') return;
    this.selectedPreset.set(name);
    this.presetNameDraft.set(null);
    this.presetMessage.set(result === 'saved' ? `Preset "${name}" saved.` : 'Preset kept for this session only.');
    this.afterRender(() => this.saveAsButton()?.nativeElement.focus());
  }

  cancelSavePreset(): void {
    this.presetNameDraft.set(null);
    this.afterRender(() => this.saveAsButton()?.nativeElement.focus());
  }

  deletePreset(): void {
    if (this.locked()) return;
    const name = this.selectedPreset();
    const result = this.presets.remove(name);
    if (result === 'invalid') return;
    this.selectedPreset.set('');
    this.presetMessage.set(result === 'saved' ? `Preset "${name}" deleted.` : 'Preset deleted for this session only.');
  }

  generate(): void {
    if (this.locked()) return;
    if (this.atlasMode()) {
      this.commitSeed(this.seedInput().nativeElement.value);
      const style = this.atlasStyle();
      const atlas: AtlasGeneration = {
        theme: this.atlasTheme(),
        seed: this.seed(),
        ...(style === undefined ? {} : { style }),
      };
      if (this.store.documentDirty()) {
        this.pendingConfirm.set({ atlas, project: this.store.project, revision: this.store.documentRevision() });
        this.afterRender(() => this.backButton()?.nativeElement.focus());
      } else {
        void this.store.generateAtlasFromDialog(atlas);
      }
      return;
    }
    const result = this.sizePicker()?.readSize();
    if (!result?.ok) return;
    (document.activeElement as HTMLElement | null)?.blur();
    const options = this.readOptions();
    const keepExisting = this.store.generationKeepExisting();
    const project = this.store.project;
    const revision = this.store.documentRevision();
    if (result.size.width !== project.width || result.size.height !== project.height) {
      if (this.store.documentDirty()) {
        this.pendingConfirm.set({ options, keepExisting, size: result.size, project, revision });
        this.afterRender(() => this.backButton()?.nativeElement.focus());
      } else {
        void this.store.generateMapFromDialog(options, keepExisting, result.size);
      }
      return;
    }
    // A locked layer that this request would change blocks it before any confirmation (L2): the store
    // answers 'locked' at once and its message shows in the status line.
    if (this.store.generationLockedLayers(options, keepExisting).length > 0) {
      void this.store.generateMapFromDialog(options, keepExisting);
      return;
    }
    // Trying several seeds in a row asks only once: the markers say the top step is our own generation.
    // Keep off also asks when items would disappear, and skips only after a keep-off dialog generation.
    const ask = keepExisting
      ? !this.store.dialogGenerationOnTop() && hasPaintedTerrain(project)
      : !this.store.dialogGenerationClearedOnTop() && (hasPaintedTerrain(project) || hasPlacedItems(project));
    if (ask) {
      this.pendingConfirm.set({ options, keepExisting, project, revision });
      this.afterRender(() => this.backButton()?.nativeElement.focus());
      return;
    }
    void this.store.generateMapFromDialog(options, keepExisting);
  }

  /** Sets the remembered controls and the Seed field from a preset or provenance; the size is kept. */
  private applySettings(settings: GenerationProvenance): void {
    if (!this.store.applyGenerationOptions(settings.options)) return;
    this.seed.set(settings.options.seed);
    this.seedInput().nativeElement.value = String(this.seed());
    const land = String(this.store.generationLandAmount());
    this.landSlider().nativeElement.value = land;
    this.landBox().nativeElement.value = land;
    this.versionNote.set(settings.generatorVersion === MAP_GENERATOR_VERSION ? ''
      : `Made with generator version ${settings.generatorVersion}; the result may differ.`);
  }

  /** The options the controls describe now, after committing values typed without a change event. */
  private readOptions(): GenerationOptions {
    this.commitSeed(this.seedInput().nativeElement.value);
    this.commitLandAmount(this.landBox().nativeElement.value);
    const shared = {
      seed: this.seed(),
      style: this.store.generationStyle(),
      landAmount: this.store.generationLandAmount(),
      decorate: this.store.generationDecorate(),
    };
    const options: GenerationOptions = this.store.generationGenerator() === 'world'
      ? { ...shared, generator: 'world', mountains: this.store.generationMountains(),
          mountainPasses: this.store.generationMountainPasses(), coastline: this.store.generationCoastline() }
      : shared;
    if (options.generator === 'world') {
      if (this.store.generationSettlements() !== 'some')
        options.settlements = this.store.generationSettlements();
      if (this.store.generationSettlementStyle() !== 'illustrated')
        options.settlementStyle = this.store.generationSettlementStyle();
      if (this.store.generationRoads() !== 'main')
        options.roads = this.store.generationRoads();
      if (!this.store.generationNameSettlements())
        options.nameSettlements = false;
      if (this.store.generationRivers() !== 'some')
        options.rivers = this.store.generationRivers();
      const preset = this.store.generationClimatePreset();
      if (preset !== 'temperate') options.climatePreset = preset;
      if (preset === 'custom')
        options.customShares = { ...this.store.generationCustomShares() };
      if (this.store.generationDesertAreas() !== 'some')
        options.desertAreas = this.store.generationDesertAreas();
      if (this.store.generationSwampAreas() !== 'some')
        options.swampAreas = this.store.generationSwampAreas();
      if (this.store.generationColdNorth() !== (preset === 'cold'))
        options.coldNorth = this.store.generationColdNorth();
    }
    const mountainStyle = this.store.generationMountainStyle();
    const seaCoverage = this.store.generationSeaCoverage();
    if (seaCoverage !== 'standard') options.seaCoverage = seaCoverage;
    const coastBrush = this.store.generationCoastBrush();
    if (seaCoverage !== 'none' && coastBrush !== 'original') options.coastBrushShape = coastBrush;
    if (mountainStyle !== 'classic') options.mountainStyle = mountainStyle;
    if (this.store.generationTerrainRelief()) options.terrainRelief = true;
    if (options.decorate && this.store.generationMirrorDecorations()) options.mirrorDecorations = true;
    const lakes = this.store.generationLakes();
    if (lakes !== DEFAULT_LAKES) options.lakes = lakes;
    // Like mountainStyle, an extra is sent only when it differs from the absent behaviour.
    const cliffs = this.store.generationCliffs();
    if (cliffs !== 'none') options.cliffs = cliffs;
    const wilds = this.store.generationWilds();
    if (wilds !== 'none') options.wilds = wilds;
    const treeStyle = this.store.generationTreeStyle();
    if (treeStyle !== 'classic') options.treeStyle = treeStyle;
    if (this.store.generationSeaCreatures()) options.seaCreatures = true;
    if (this.store.generationSymbols3d()) options.symbols3d = true;
    const resources = this.store.generationResources();
    if (resources !== 'none') options.resources = resources;
    if (resources !== 'none' && this.store.generationResourcePlacement() === 'settlements') options.resourcePlacement = 'settlements';
    const crests = this.store.generationCrests();
    if (crests !== 'off') options.crests = crests;
    return options;
  }

  confirmReplace(): void {
    const pending = this.pendingConfirm();
    if (!pending) return;
    this.pendingConfirm.set(null);
    if (pending.project !== this.store.project) return;
    if ('atlas' in pending) {
      if (pending.revision === this.store.documentRevision()) void this.store.generateAtlasFromDialog(pending.atlas);
      return;
    }
    if (pending.size && pending.revision !== this.store.documentRevision()) return;
    if (pending.size) void this.store.generateMapFromDialog(pending.options, pending.keepExisting, pending.size);
    else void this.store.generateMapFromDialog(pending.options, pending.keepExisting);
  }

  back(): void {
    this.pendingConfirm.set(null);
    this.afterRender(() => this.generateButton().nativeElement.focus());
  }

  startMove(event: PointerEvent): void {
    if (event.button !== 0 || !event.isPrimary || this.moveOrigin) return;
    const rect = this.section().nativeElement.getBoundingClientRect();
    this.moveOrigin = { pointerId: event.pointerId, offset: { x: event.clientX - rect.left, y: event.clientY - rect.top } };
    this.dragging.set(true);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  move(event: PointerEvent): void {
    const origin = this.moveOrigin;
    if (origin?.pointerId !== event.pointerId) return;
    this.moveTo(event.clientX - origin.offset.x, event.clientY - origin.offset.y);
  }

  stopMove(): void {
    this.moveOrigin = null;
    this.dragging.set(false);
  }

  moveWithKey(event: KeyboardEvent): void {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = {
      ArrowLeft: [-24, 0],
      ArrowRight: [24, 0],
      ArrowUp: [0, -24],
      ArrowDown: [0, 24],
    }[event.key];
    if (!delta) return;
    event.preventDefault();
    const rect = this.section().nativeElement.getBoundingClientRect();
    this.moveTo(rect.left + delta[0], rect.top + delta[1]);
  }

  toggleCollapsed(): void {
    this.collapsed.update((value) => !value);
  }

  keepOnScreen(): void {
    const position = this.position();
    if (position) this.moveTo(position.x, position.y);
  }

  private moveTo(x: number, y: number): void {
    const rect = this.section().nativeElement.getBoundingClientRect();
    const { innerWidth, innerHeight } = window;
    const next = {
      x: Math.round(Math.max(0, Math.min(x, innerWidth - rect.width))),
      y: Math.round(Math.max(0, Math.min(y, innerHeight - rect.height))),
    };
    const previous = this.position();
    if (previous?.x !== next.x || previous?.y !== next.y) this.position.set(next);
  }

  close(): void {
    this.store.closeGenerateDialog();
    this.closed.emit();
  }

  onKeydown(e: KeyboardEvent): void {
    if (!this.store.generateDialogOpen()) return;
    // Leave keys alone that end an IME composition, carry Ctrl, Meta or Alt, or were already handled.
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  }

  /** The enabled, keyboard-focusable elements of the dialog, in document order. */
  private focusables(): HTMLElement[] {
    return Array.from(this.section().nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('tabindex') !== '-1' && !el.closest('[hidden]'),
    );
  }

  private focusInitial(): void {
    const control = this.styleSelect()?.nativeElement ??
      this.section().nativeElement.querySelector<HTMLInputElement>('input[name="atlas-theme"]:checked');
    if (control && !control.disabled) {
      control.focus();
      return;
    }
    this.focusables()[0]?.focus();
  }

  private keepFocusWhileRunning(): void {
    const active = document.activeElement as HTMLElement | null;
    if (this.collapsed() || (active && active !== document.body &&
      (!this.section().nativeElement.contains(active) || this.focusables().includes(active)))) return;
    this.closeButton().nativeElement.focus({ preventScroll: true });
  }

  private restoreFocus(): void {
    const active = document.activeElement as HTMLElement | null;
    if (this.collapsed() || (active && active !== document.body)) return;
    const generate = this.generateButton().nativeElement;
    if (!generate.disabled) {
      generate.focus();
      return;
    }
    this.focusables()[0]?.focus();
  }

  private commitSeed(value: string): void {
    this.seed.set(normalizeSeed(value, this.seed()));
    this.seedInput().nativeElement.value = String(this.seed());
  }

  private commitLandAmount(value: string): void {
    this.store.setGenerationLandAmount(value);
    // A rejected or unchanged value would otherwise stay in the DOM, as for Symbol scale.
    const text = String(this.store.generationLandAmount());
    this.landSlider().nativeElement.value = text;
    this.landBox().nativeElement.value = text;
  }

  private afterRender(fn: () => void): void {
    afterNextRender(fn, { injector: this.injector });
  }
}
