import { Component, DestroyRef, ElementRef, Injector, afterNextRender, afterRenderEffect, computed, effect, forwardRef, inject, signal, untracked, viewChild, viewChildren } from '@angular/core';
import { findProjectAsset, iconLimitProblem, projectAssets, type MapAsset } from '../../map/assets';
import type { Brush } from '../../map/brush';
import { isPaintableBiome } from '../../map/biome-looks';
import { BiomeLookProperties } from '../biome-look-properties/biome-look-properties';
import { WaterTextureProperties } from '../water-texture-properties/water-texture-properties';
import { CoastProperties } from '../coast-properties/coast-properties';
import { WildsProperties } from '../wilds-properties/wilds-properties';
import type { MapProject } from '../../map/map-project';
import { BORDER_FRAME_SHAPES, BORDER_FRAME_STYLES, compassLayout, COMPASS_STYLES, DEFAULT_FRAME_CORNER_DEPTH,
  frameLayout, frameOrnament, MAX_FRAME_CORNER_DEPTH, MIN_FRAME_CORNER_DEPTH, projectFrameLayout, type BorderColorKey } from '../../map/map-decorations';
import { drawFrameLines, drawFrameMargin, finishFrameSilhouette } from '../../map/map-decorations-render';
import { TerrainCode } from '../../map/catalog';
import type { MapSize } from '../../map/map-size';
import {
  MAX_PROJECT_FILE_BYTES,
  PROJECT_FILE_TOO_LARGE_REASON,
  oversizedProjectSaveReason,
  parseProjectFile,
  projectFileName,
  serializeProject,
} from '../../map/project-file';
import { symbolEntry, type SymbolKind } from '../../map/symbols';
import { MOUNTAIN_SYMBOL_GROUPS, SYMBOL_CATEGORIES, type MountainSymbolGroupId, type SymbolCategoryId } from '../../map/symbol-categories';
import type { SymbolRandomisation } from '../../map/symbol-placement';
import { symbolThumbnail } from '../../map/symbol-render';
import { SYMBOL_FEATHER_STOPS } from '../../map/symbol-art';
import { importedTextureReferences, textureSizeOk, type MapTexture } from '../../map/textures';
import { MAP_THEME_CATALOG, mapThemePalette, themeSymbolColor } from '../../map/themes';
import { DEFAULT_GRID_SIZE, MAX_GRID_SIZE, MIN_GRID_SIZE, isGridShape } from '../../map/map-grid';
import type { WaterTextureTerrain } from '../../map/water-textures';
import { EditorStore } from '../editor-store';
import { NavigationPreferences, NAVIGATION_ZOOM_SPEEDS } from '../navigation-preferences';
import { ExportDialog } from '../export-dialog/export-dialog';
import { GenerateDialog } from '../generate-dialog/generate-dialog';
import { NewMapDialog } from '../new-map-dialog/new-map-dialog';
import { LabelProperties } from '../label-properties/label-properties';
import { LayerList } from '../layer-list/layer-list';
import { MessageBanner } from '../message-banner/message-banner';
import { MapDetailsDialog } from '../map-details-dialog/map-details-dialog';
import { DetailMapDialog } from '../detail-map/detail-map-dialog';
import { ItemNotes } from '../item-notes/item-notes';
import { RegionProperties } from '../region-properties/region-properties';
import { PlacesPanel } from '../places-panel/places-panel';
import { FileDownload } from '../file-download';
import { DesktopBridge, loadDesktopSession, type DesktopFileRef, type DesktopWriteResult } from '../desktop-bridge';
import type { DesktopFiles, DesktopSaveOutcome } from '../desktop-session';
import { IconImages } from '../icon-images';
import { IconImporter, type IconFile } from '../icon-import';
import {
  BUNDLED_CREATURES, DRAGON_COLOURS, DRAGON_POSES, creatureAppearance, creatureArtworkId, creatureIconPath,
  dragonIconName, dragonPoseLabel, loadCreatureIcon,
  type BundledCreature, type DragonColour, type DragonPose,
} from '../bundled-creatures';
import { messageReason as reason, messageSentence as sentence } from '../error-text';
import { PngEncoder, snapshotProject } from '../png-export';
import { layoutLegend } from '../../map/legend-layout';
import { buildSettlementExport } from '../../map/settlement-export';
import { LEGEND_TEXT_MEASURE } from '../legend-text-measure';
import { isBundledLabelFont, prepareLabelFonts } from '../label-fonts';
import { TextureImages } from '../texture-images';
import { TEXTURE_MESSAGE_SINK, type TextureMessageSink } from '../texture-message';
import { TextureProperties } from '../texture-properties/texture-properties';
import { ALL_TOOLS, brushCatalogEntry, type ToolDef } from '../tools';
import { ScatterProperties } from './scatter-properties';
import { PathProperties } from './path-properties';
import { LegendProperties } from '../legend-properties/legend-properties';
import { ResourceProperties } from '../resource-properties/resource-properties';
import { CrestProperties } from '../crest-properties/crest-properties';
import { SymbolAttributeProperties } from '../symbol-attribute-properties/symbol-attribute-properties';
import { SYMBOL_ATTRIBUTES, type SymbolAttributeKey } from '../../map/symbol-attributes';

interface ToolButton extends ToolDef {
  color: string | null;
}

const WILDS_SWATCH = '#8a7f55';
const FRAME_PREVIEW_LAYOUT = {
  width: 192, height: 128, margin: 10, outerWidth: 2, innerWidth: 1.5, outerInset: 1, innerInset: 9.25,
};

function swatch(brush: Brush | null): string | null {
  if (brush?.kind === 'wilds') return WILDS_SWATCH;
  return (brush && brushCatalogEntry(brush)?.color) ?? null;
}

const OPEN_PREFIX = 'Could not open file: ';
const NEW_PREFIX = 'Could not start a new map: ';
const OVERSIZED_MESSAGE = `${OPEN_PREFIX}${PROJECT_FILE_TOO_LARGE_REASON}.`;
let nextSymbolPreviewId = 0;

function group(label: string, kind: ToolDef['group']): { label: string; tools: ToolButton[] } {
  return {
    label,
    tools: ALL_TOOLS.filter((t) => t.group === kind).map((t) => ({ ...t, color: swatch(t.brush) })),
  };
}

@Component({
  selector: 'app-toolbar',
  // TextureProperties (A2) and ExportDialog (X1) are used only inside @defer, so they are lazy chunks.
  imports: [LabelProperties, GenerateDialog, NewMapDialog, TextureProperties, LayerList, ExportDialog, MessageBanner, MapDetailsDialog, ItemNotes, RegionProperties, PlacesPanel, DetailMapDialog, ScatterProperties, PathProperties, BiomeLookProperties, LegendProperties, WaterTextureProperties, CoastProperties, WildsProperties, ResourceProperties, CrestProperties, SymbolAttributeProperties],
  // EditorStore is scoped to the map editor, so the importer that uses it is provided here (A1).
  // The Textures controls report late import results here once their section is gone (A2).
  providers: [IconImporter, { provide: TEXTURE_MESSAGE_SINK, useExisting: forwardRef(() => Toolbar) }],
  host: { '(document:pointerdown)': 'onFrameDesignPointerDown($event)' },
  templateUrl: './toolbar.html',
  styleUrl: './toolbar.scss'
})
export class Toolbar implements TextureMessageSink {
  readonly store = inject(EditorStore);
  readonly navigation = inject(NavigationPreferences);
  readonly navigationZoomSpeeds = NAVIGATION_ZOOM_SPEEDS;

  onTouchpadNavigation(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value === 'true' ? true : select.value === 'false' ? false : null;
    const result = this.navigation.setTouchpadNavigation(value);
    select.value = String(this.navigation.touchpadNavigation());
    if (result === 'session-only') {
      this.message.set('Could not save Touchpad navigation in local storage. The change applies only to this session.');
    }
  }

  onZoomSpeed(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = this.navigationZoomSpeeds.find((speed) => String(speed) === select.value);
    const result = this.navigation.setZoomSpeed(value);
    select.value = String(this.navigation.zoomSpeed());
    if (result === 'session-only') {
      this.message.set('Could not save Zoom speed in local storage. The change applies only to this session.');
    }
  }

  onLegendChange(event: Event): void {
    this.store.applyLegendEdit({ type: 'visibility', visible: (event.target as HTMLInputElement).checked });
  }
  readonly groups = [
    group('View', 'view'),
    group('Terrain', 'terrain'),
    group('Biomes', 'biome'),
    group('Symbols', 'symbol'),
    group('Resources', 'resource'),
    group('Paths', 'path'),
    group('Regions', 'region'),
    group('Labels', 'label'),
  ];
  /** Path kind and Path width show for all three path tools. */
  readonly pathToolActive = computed(() => this.store.activeTool().group === 'path');
  readonly symbolPreviewId = `symbol-preview-${nextSymbolPreviewId++}`;
  readonly symbolFeatherStops = SYMBOL_FEATHER_STOPS;
  readonly symbolCategories = SYMBOL_CATEGORIES.map((category) => ({
    ...category,
    variants: category.kinds.map((kind) => {
      const entry = symbolEntry(kind)!;
      return {
        kind, label: entry.label,
        paths: symbolThumbnail(entry).map((path, index) => ({
          ...path,
          gradientId: path.fade || path.feather ? `${this.symbolPreviewId}-${kind}-${index}` : null,
        })),
      };
    }),
  }));
  readonly openSymbolCategory = signal<SymbolCategoryId | 'custom' | null>(null);
  readonly symbolCategory = computed(() =>
    this.symbolCategories.find((category) => category.id === this.openSymbolCategory()));
  readonly bundledCreatures = BUNDLED_CREATURES;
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
  readonly selectedCreature = computed(() => {
    const active = this.store.icons().find(({ id }) => id === this.store.activeIconId());
    if (!active) return undefined;
    const appearance = creatureAppearance(active);
    if (!appearance) return undefined;
    const { creature, colour } = appearance;
    const { slug } = creature;
    const artworkId = creatureArtworkId(creature, colour);
    if (active.id !== `atlas-${artworkId}` && active.id !== `atlas-${slug}` &&
      active.data !== this.creatureIcons()[artworkId]?.data) return undefined;
    return slug === 'kraken' || slug === 'leviathan' ? slug : 'perched-dragon';
  });
  readonly mountainSymbolGroups = MOUNTAIN_SYMBOL_GROUPS;
  readonly mountainSymbolGroup = signal<MountainSymbolGroupId | null>(null);
  readonly visibleSymbolVariants = computed(() => {
    const category = this.symbolCategory();
    const variants = category?.variants ?? [];
    if (category?.id !== 'mountains') return variants;
    const group = this.mountainSymbolGroups.find(({ id }) => id === this.mountainSymbolGroup());
    if (!group) return variants;
    const kinds: readonly SymbolKind[] = group.kinds;
    return variants.filter(({ kind }) => kinds.includes(kind));
  });
  readonly symbolTabStop = computed(() => {
    if (this.openSymbolCategory() === 'custom') {
      const icons = this.store.icons();
      return icons.find((icon) => icon.id === this.store.activeIconId())?.id ?? icons[0]?.id;
    }
    const creature = this.openSymbolCategory() === 'creatures' ? this.selectedCreature() : undefined;
    if (creature) return creature;
    const variants = this.visibleSymbolVariants();
    return variants.find((item) =>
      this.store.activeIconId() === null && item.kind === this.store.activeSymbolKind())?.kind ?? variants[0]?.kind;
  });
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  /** Brush size shows only for terrain and biome brushes. */
  readonly brushToolActive = computed(() => {
    const group = this.store.activeTool().group;
    return group === 'terrain' || group === 'biome';
  });
  readonly activeBiome = computed(() => {
    const brush = this.store.activeTool().brush;
    return brush?.kind === 'biome' && isPaintableBiome(brush.biome) ? brush.biome : null;
  });
  readonly wildsToolActive = computed(() => this.store.activeToolId() === 'wilds');
  readonly resourceToolActive = computed(() => this.store.activeToolId() === 'resource');
  readonly crestToolActive = computed(() => this.store.activeToolId() === 'crest');
  readonly selectedCrestOpacityPercent = computed(() => Math.round((this.store.selectedCrestOpacity() ?? 1) * 100));
  readonly coastToolActive = computed(() => {
    const id = this.store.activeToolId();
    return id === 'land' || id === 'water' || id === 'sea';
  });
  /** The water area whose texture the active brush sets: the Sea brush the sea, the Water brush the lakes. */
  readonly waterTextureTerrain = computed<WaterTextureTerrain | null>(() => {
    const id = this.store.activeToolId();
    return id === 'sea' || id === 'water' ? id : null;
  });
  readonly brushShapes = [
    { value: 'hard', label: 'Hard circle' },
    { value: 'soft', label: 'Soft' },
    { value: 'rough', label: 'Rough' },
  ] as const;
  /** The label controls show for all three label tools, and only for them. */
  readonly labelToolActive = computed(() => this.store.activeTool().group === 'label');
  /** Symbol scale and the palette show only for Place symbol. */
  readonly placeToolActive = computed(() => this.store.activeToolId() === 'place-symbol');
  /**
   * Place symbol: the attribute rows (Skin tone, Species, Roof colour, Sail colour, Fruit) of the open
   * picker category, each only while its category is open (and, for some, a kind carrying it is chosen).
   */
  readonly placeAttributeKeys = computed((): SymbolAttributeKey[] => {
    if (!this.placeToolActive() || this.store.activeIconId() !== null) return [];
    const category = this.openSymbolCategory(), kind = this.store.activeSymbolKind();
    return SYMBOL_ATTRIBUTES.filter((attribute) => attribute.category === category && (!attribute.needsKind || attribute.supports(kind)))
      .map((attribute) => attribute.key);
  });
  /** Select symbol: the attribute rows the selected symbol carries. */
  readonly selectedAttributeKeys = computed(() => Object.keys(this.store.selectedSymbolAttributes()) as SymbolAttributeKey[]);
  /** Theme select options, in MAP_THEMES order. */
  readonly themes = MAP_THEME_CATALOG;
  markerPreviewColor(color: string): string {
    return this.openSymbolCategory() === 'markers' && color !== 'none'
      ? themeSymbolColor(this.store.theme(), color) : color;
  }
  /** The Textures section shows only where the paper look is drawn (A2). */
  readonly paperTheme = computed(() => this.store.theme() !== 'coloured');
  /** Whether the Textures section is open; for the editor session only. */
  readonly texturesOpen = signal(false);
  readonly placesOpen = signal(false);
  private readonly placesButton = viewChild.required<ElementRef<HTMLButtonElement>>('placesButton');

  closePlaces(): void {
    this.placesOpen.set(false);
    this.placesButton().nativeElement.focus();
  }

  /** Toggles the Textures section from the summary press, not from the asynchronous toggle event. */
  toggleTextures(event: Event): void {
    event.preventDefault();
    this.texturesOpen.update((open) => !open);
  }

  /** A Textures result that arrives after the controls were destroyed goes to the menu-bar alert. */
  showTextureMessage(message: string | null): void {
    this.message.set(message);
  }

  /** Applies the chosen theme; a rejected value puts the select back on the store's theme. */
  onThemeChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    if (!this.store.setTheme(select.value)) select.value = this.store.theme();
  }

  /** Switches the border frame; a rejected change puts the box back on the store's value. */
  onBorderFrameChange(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (!this.store.setBorderFrame(box.checked)) box.checked = this.store.borderFrame();
    if (!box.checked) this.frameOptionsOpen.set(false);
  }

  /** Switches the compass rose; a rejected change puts the box back on the store's value. */
  onCompassRoseChange(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (!this.store.setCompassRose(box.checked)) box.checked = this.store.compassRose();
  }

  readonly frameOptionsOpen = signal(false);
  readonly frameShapes = BORDER_FRAME_SHAPES;
  readonly frameShape = computed(() => this.store.borderFrameOptions().shape ?? 'square');
  readonly frameCornerDepth = computed(() => this.store.borderFrameOptions().cornerDepth ?? DEFAULT_FRAME_CORNER_DEPTH);
  readonly minFrameCornerDepth = MIN_FRAME_CORNER_DEPTH;
  readonly maxFrameCornerDepth = MAX_FRAME_CORNER_DEPTH;
  private readonly frameOptions = viewChild<ElementRef<HTMLElement>>('frameOptions');
  private readonly framePreviews = viewChildren<ElementRef<HTMLCanvasElement>>('framePreview');
  readonly frameDesigns = computed(() => {
    const storedStyle = this.store.borderFrameStyle();
    const { ornament, ...options } = this.store.borderFrameOptions();
    const hasCustomDesign = storedStyle !== 'floral' && ornament !== undefined && ornament !== frameOrnament(storedStyle);
    const designs = BORDER_FRAME_STYLES.map(({ id, label }) => ({
      id, style: id, label, options, selected: !hasCustomDesign && storedStyle === id,
    }));
    return hasCustomDesign
      ? [...designs, { id: 'saved' as const, style: storedStyle, label: 'Saved design', options: { ...options, ornament }, selected: true }]
      : designs;
  });
  private readonly standardBorderColorFields = [
    { key: 'outer', label: 'Outer line' },
    { key: 'inner', label: 'Inner line' },
    { key: 'margin', label: 'Margin' },
  ] as const;
  readonly borderColorFields = computed(() => {
    const style = this.store.borderFrameStyle();
    if (style === 'floral') return [
      { key: 'outer', label: 'Frame line' },
      { key: 'ornamentColor', label: 'Leaves and scrolls' },
      { key: 'margin', label: 'Margin' },
    ] as const;
    return frameOrnament(style, this.store.borderFrameOptions()) === 'none'
      ? this.standardBorderColorFields
      : [...this.standardBorderColorFields, { key: 'ornamentColor', label: 'Ornament' }] as const;
  });
  readonly compassStyles = COMPASS_STYLES;

  onFrameDesignPointerDown(event: PointerEvent): void {
    if (this.frameOptionsOpen() && !this.frameOptions()?.nativeElement.contains(event.target as Node)) {
      this.frameOptionsOpen.set(false);
    }
  }

  onFrameDesignEscape(event: Event, button: HTMLButtonElement): void {
    if (!this.frameOptionsOpen()) return;
    event.stopPropagation();
    this.frameOptionsOpen.set(false);
    button.focus();
  }

  borderColor(key: BorderColorKey): string {
    const palette = mapThemePalette(this.store.theme());
    const options = this.store.borderFrameOptions();
    if (options[key] !== undefined) return options[key];
    if (key === 'margin') return palette.terrainColors[TerrainCode.Land];
    if (key === 'ornamentColor' && this.store.borderFrameStyle() === 'floral') return options.outer ?? palette.ink;
    return palette.ink;
  }

  onCompassMoveKey(event: KeyboardEvent): void {
    if (!this.store.movingCompass()) return;
    if (event.key === 'Escape') {
      this.store.setMovingCompass(false);
      return;
    }
    const step = event.shiftKey ? 48 : 12;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    const project = this.store.project;
    const compass = compassLayout(project, projectFrameLayout(project), project.settings.compassPosition);
    if (compass) this.store.moveCompass({ x: compass.centerX + dx, y: compass.centerY + dy });
  }

  /** Switches the scale bar; a rejected change (for example without a scale) puts the box back. */
  onScaleBarChange(event: Event): void {
    const box = event.target as HTMLInputElement;
    if (!this.store.setScaleBar(box.checked)) box.checked = this.store.scaleBar();
  }

  readonly minGridSize = MIN_GRID_SIZE;
  readonly maxGridSize = MAX_GRID_SIZE;

  /** None removes the grid; Square or Hex keeps the current size, or starts at the default size. */
  onGridShapeChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    if (value === 'none') this.store.setGrid(null);
    else if (isGridShape(value)) this.store.setGrid({ shape: value, size: this.store.grid()?.size ?? DEFAULT_GRID_SIZE });
    select.value = this.store.grid()?.shape ?? 'none';
  }

  /** Applies a typed grid size, clamped to 16..1024; anything that is not a number puts the field back. */
  onGridSizeChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const grid = this.store.grid();
    if (grid && input.value.trim() !== '') this.store.setGrid({ shape: grid.shape, size: Number(input.value) });
    input.value = String(this.store.grid()?.size ?? '');
  }

  private readonly downloader = inject(FileDownload);
  private readonly legendTextMeasure = inject(LEGEND_TEXT_MEASURE, { optional: true });
  private readonly desktop = inject(DesktopBridge);
  private readonly destroyRef = inject(DestroyRef);
  private desktopFiles?: Promise<DesktopFiles>;
  private documentEpoch = 0;
  private saving?: Promise<DesktopSaveOutcome>;
  private alive = true;
  private readonly encoder = inject(PngEncoder);
  private readonly images = inject(IconImages);
  private readonly textureImages = inject(TextureImages);
  private readonly importer = inject(IconImporter);
  private readonly fileInput = viewChild.required<ElementRef<HTMLInputElement>>('fileInput');
  // Rendered only under Place symbol, after the menu-bar Open input (A1).
  private readonly iconInput = viewChild<ElementRef<HTMLInputElement>>('iconInput');

  /** The removal state of the active palette choice (A1 T14). */
  readonly removal = computed(() => this.store.activeIconRemoval());
  /** The tooltip of Remove icon, for each state. */
  readonly removeTitle = computed(() => {
    const state = this.removal();
    if (state === 'no-icon') return 'Choose an imported icon in the Custom section to remove it.';
    const name = findProjectAsset(this.store.project, this.store.activeIconId())?.name ?? '';
    return state === 'in-use'
      ? `The icon "${name}" is used on the map or in the undo history, so it cannot be removed.`
      : `Remove the icon "${name}" from the palette.`;
  });
  /** The visible reason next to a disabled Remove icon; '' while it is enabled. */
  readonly removeReason = computed(() => (this.removal() === 'removable' ? '' : this.removeTitle()));
  private readonly generateButton = viewChild.required<ElementRef<HTMLButtonElement>>('generateButton');
  private readonly newButton = viewChild.required<ElementRef<HTMLButtonElement>>('newButton');
  private readonly exportButton = viewChild.required<ElementRef<HTMLButtonElement>>('exportButton');
  private readonly detailsButton = viewChild.required<ElementRef<HTMLButtonElement>>('detailsButton');
  private readonly detailButton = viewChild.required<ElementRef<HTMLButtonElement>>('detailButton');

  onDetailClosed(): void {
    this.detailButton().nativeElement.focus();
  }

  onDetailInstalled(): void {
    this.readToken++;
    this.message.set(null);
  }

  /** The Open/Save/Export error shown as role="alert" in the banner under the menu bar (U1), or null. */
  readonly message = signal<string | null>(null);
  // Bumped by every Open, New and successful load, so only the latest pending read is applied.
  private readToken = 0;

  constructor() {
    afterRenderEffect({ write: () => {
      const designs = this.frameDesigns();
      const theme = this.store.theme();
      const paper = this.borderColor('margin');
      this.framePreviews().forEach(({ nativeElement }, index) => {
        const design = designs[index];
        const ctx = nativeElement.getContext('2d');
        if (!ctx || !design) return;
        const layout = { ...FRAME_PREVIEW_LAYOUT, outline: frameLayout(FRAME_PREVIEW_LAYOUT, design.options)?.outline };
        ctx.fillStyle = mapThemePalette(theme).terrainColors[TerrainCode.Sea];
        ctx.fillRect(0, 0, nativeElement.width, nativeElement.height);
        drawFrameMargin(ctx, layout, theme, null, null, paper);
        drawFrameLines(ctx, layout, theme, design.style, design.options);
        finishFrameSilhouette(ctx, layout);
      });
    } });
    if (this.navigation.storageReadFailed()) {
      this.message.set('Could not read navigation preferences from local storage. Unreadable settings use their defaults.');
    }
    effect(() => {
      this.store.activeToolId();
      untracked(() => this.openSymbolCategory.set(null));
    });
    effect(() => {
      if (this.store.icons().length === 0 && untracked(this.openSymbolCategory) === 'custom') {
        this.openSymbolCategory.set(null);
      }
    });
    const paletteReplacement = this.store.projectReplaced.subscribe(() => {
      this.openSymbolCategory.set(null);
      this.documentEpoch++;
      this.readToken++;
    });
    this.destroyRef.onDestroy(() => {
      this.alive = false;
      this.readToken++;
      paletteReplacement.unsubscribe();
    });
    // A problem the canvas reports through the store (D2) replaces the menu-bar alert text.
    effect(() => {
      const problem = this.store.canvasMessage();
      if (problem !== '') untracked(() => this.message.set(problem));
    });
    if (this.desktop.available) {
      effect(() => this.desktop.setDocumentState({
        title: this.store.mapTitle(), dirty: this.store.documentDirty(),
      }));
      const controls = loadDesktopSession().then(({ createDesktopControls }) => {
        return createDesktopControls(this, this.desktop);
      }).catch((error: unknown) => {
        if (this.alive) this.message.set(`Desktop: ${sentence(reason(error))}`);
        return null;
      });
      const offMenu = this.desktop.onMenuCommand((command) => {
        if (command === 'new') {
          if (this.alive) this.newMap();
          return;
        }
        void controls.then((control) => { if (this.alive) control?.menu(command); });
      });
      const offClose = this.desktop.onCloseRequest((id) => {
        void controls.then((control) => {
          if (control && this.alive) void control.close(id);
          else this.desktop.completeClose(id, false);
        });
      });
      this.desktop.ready();
      this.destroyRef.onDestroy(() => {
        offMenu();
        offClose();
        void controls.then((control) => control?.destroy());
      });
    }
  }

  private files(): Promise<DesktopFiles> {
    return this.desktopFiles ??= loadDesktopSession().then(({ DesktopFiles }) => {
      const files = new DesktopFiles(this.store, this.desktop);
      if (this.alive) this.destroyRef.onDestroy(() => files.destroy());
      else files.destroy();
      return files;
    });
  }

  adoptDesktopFile(file: DesktopFileRef): void {
    const epoch = this.documentEpoch;
    void this.files().then((files) => {
      if (this.alive && this.documentEpoch === epoch) files.adopt(file);
      else this.desktop.releaseFile(file);
    }).catch((error: unknown) => {
      this.desktop.releaseFile(file);
      this.message.set(`Desktop: ${sentence(reason(error))}`);
    });
  }

  /**
   * The banner's 'Dismiss message' button (U1): clears the shown message and the store's canvas problem,
   * so the same problem reported again shows again. Changes nothing else; a pending Open still finishes.
   */
  dismissMessage(): void {
    this.message.set(null);
    this.store.dismissCanvasProblem();
  }

  newMap(): void {
    if (this.store.modalDialogOpen()) return;
    (document.activeElement as HTMLElement | null)?.blur();
    this.store.openNewDialog();
  }

  onNewClosed(): void {
    this.newButton().nativeElement.focus();
  }

  createNewMap(size: MapSize): void {
    this.readToken++;
    this.message.set(null);
    try {
      this.store.newProject(size);
    } catch (e) {
      this.message.set(NEW_PREFIX + sentence(reason(e)));
    }
    this.store.closeNewDialog();
    this.onNewClosed();
  }

  openPicker(): void {
    if (this.desktop.available) { void this.openDesktop(); return; }
    this.fileInput().nativeElement.click();
  }

  private async openDesktop(): Promise<void> {
    const token = ++this.readToken;
    try {
      await (await this.files()).open(() => token === this.readToken && this.alive,
        (blob) => this.installFile(blob, token));
    } catch (error) {
      if (token === this.readToken) this.message.set(OPEN_PREFIX + sentence(reason(error)));
    }
  }

  onFileChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared so that choosing the same file again fires another change event.
    input.value = '';
    if (file) void this.openFile(file);
  }

  openIconPicker(): void {
    this.iconInput()?.nativeElement.click();
  }

  openCategory(id: SymbolCategoryId | 'custom'): void {
    this.creatureRequest++;
    this.dragonOptionsOpen.set(id === 'creatures' && this.selectedCreature() === 'perched-dragon');
    this.mountainSymbolGroup.set(null);
    this.openSymbolCategory.set(id);
    this.focusPaletteControl('.palette-back');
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
    const current = () => this.alive && project === this.store.project &&
      request === this.creatureRequest && this.openSymbolCategory() === 'creatures' && this.placeToolActive();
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
      this.message.set(null);
    } catch (error) {
      if (current()) this.message.set(`Could not select ${creature.name}: ${sentence(reason(error))}`);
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

  private focusPaletteControl(selector: string): void {
    const project = this.store.project;
    const category = this.openSymbolCategory();
    const previous = document.activeElement;
    afterNextRender(() => {
      if (!this.placeToolActive() || this.store.project !== project ||
        this.openSymbolCategory() !== category || this.store.modalDialogOpen()) return;
      if (document.activeElement !== previous && document.activeElement !== document.body) return;
      this.host.nativeElement.querySelector<HTMLButtonElement>(selector)?.focus();
    }, { injector: this.injector });
  }

  /** Imports the chosen icon files; the menu-bar message shows rejected files. Never rejects. */
  async onIconsChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files: IconFile[] = input.files ? Array.from(input.files) : [];
    // Cleared so that choosing the same files again fires another change event.
    input.value = '';
    if (files.length === 0) return;
    const project = this.store.project;
    const report = await this.importer.importFiles(files);
    if (this.destroyRef.destroyed || this.store.project !== project) return;
    if (report.message !== null) this.message.set(report.message);
    else if (report.added.length > 0) this.message.set(null);
    if (report.added.length > 0 && this.placeToolActive()) {
      const focused = document.activeElement;
      const replacingFocusedVariant = this.openSymbolCategory() !== 'custom' && focused instanceof Element &&
        this.host.nativeElement.querySelector('[aria-label="Symbol palette"]')?.contains(focused);
      this.openSymbolCategory.set('custom');
      if (replacingFocusedVariant) this.focusPaletteControl('.palette-back');
    }
  }

  /** Removes the active imported icon when it is not in use; not an undo step (A1 T14). */
  removeActiveIcon(): void {
    const focused = document.activeElement;
    const recoverFocus = focused instanceof Element &&
      (focused.matches('.remove-icon') ||
        (focused.getAttribute('role') === 'radio' && focused.getAttribute('aria-checked') === 'true'));
    if (!this.store.removeIcon(this.store.activeIconId())) return;
    this.message.set(null);
    this.images.retain(projectAssets(this.store.project));
    if (this.openSymbolCategory() === 'custom' && this.store.icons().length === 0) {
      this.openSymbolCategory.set(null);
    }
    if (recoverFocus) this.focusPaletteControl(this.openSymbolCategory() ? '.palette-back' : '.import-icons');
  }

  /** Reads, validates and loads a project file. Never rejects; failures become the message. */
  async openFile(file: Blob): Promise<void> {
    await this.installFile(file, ++this.readToken);
  }

  private async installFile(file: Blob, token: number): Promise<MapProject | null> {
    // D2: the images this Open decoded; unless it loads its project, they leave the caches at once.
    const loadedIcons: MapAsset[] = [];
    const loadedTextures: MapTexture[] = [];
    let opened: MapProject | null = null;
    try {
      if (file.size > MAX_PROJECT_FILE_BYTES) {
        this.message.set(OVERSIZED_MESSAGE);
        return null;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        if (token === this.readToken) this.message.set(`${OPEN_PREFIX}the file could not be read.`);
        return null;
      }
      if (token !== this.readToken) return null;
      const result = parseProjectFile(text);
      if (result.ok) {
        // Every icon is decoded before the project replaces the current one (A1); a file without
        // icons takes no extra asynchronous step.
        const assets = projectAssets(result.project);
        for (let i = 0; i < assets.length; i++) {
          loadedIcons.push(assets[i]);
          try {
            await this.images.load(assets[i]);
          } catch {
            if (token === this.readToken) this.message.set(`${OPEN_PREFIX}assets[${i}] could not be decoded as an image.`);
            return null;
          }
          if (token !== this.readToken) return null;
        }
        // Likewise every texture (A2), land then sea, with its decoded size checked.
        for (const { field, texture } of importedTextureReferences(result.project)) {
          let size: { width: number; height: number };
          loadedTextures.push(texture);
          try {
            size = await this.textureImages.decode(texture);
          } catch {
            if (token === this.readToken) this.message.set(`${OPEN_PREFIX}${field} could not be decoded as an image.`);
            return null;
          }
          if (token !== this.readToken) return null;
          if (!textureSizeOk(size.width, size.height)) {
            this.message.set(`${OPEN_PREFIX}${field} must be 1 to 1024 pixels wide and high.`);
            return null;
          }
        }
        this.readToken++;
        this.message.set(null);
        try {
          this.store.loadProject(result.project);
          // D2b: only a load that returns keeps the images; a throwing load evicts them in finally.
          opened = result.project;
        } catch (e) {
          // The token is already bumped, so report a synchronous loadProject failure here.
          // RxJS 7 reports projectReplaced subscriber errors asynchronously, so those never reach this catch.
          this.message.set(OPEN_PREFIX + sentence(reason(e)));
        }
      } else {
        this.message.set(OPEN_PREFIX + sentence(result.error));
      }
    } catch (e) {
      if (token === this.readToken) this.message.set(OPEN_PREFIX + sentence(reason(e)));
    } finally {
      if (!opened) this.evictOpenImages(loadedIcons, loadedTextures);
    }
    return opened;
  }

  /** Drops the images of an aborted Open, except those the current project uses (D2). */
  private evictOpenImages(icons: readonly MapAsset[], textures: readonly MapTexture[]): void {
    const project = this.store.project;
    const assets = projectAssets(project);
    for (const icon of icons) this.images.evict(icon.data, assets);
    const kept = importedTextureReferences(project);
    for (const texture of textures) this.textureImages.evict(texture.data, kept);
  }

  save(): void {
    if (this.desktop.available) { void this.saveDesktop(); return; }
    const project = this.store.project, epoch = this.documentEpoch;
    const current = (): boolean => this.alive && this.store.project === project && this.documentEpoch === epoch;
    const failed = (error: unknown): void => {
      if (current()) this.message.set(`Could not save file: ${sentence(reason(error))}`);
    };
    try {
      const name = projectFileName(project.settings.name, 'json');
      const deliver = (blob: Blob): void => {
        if (current()) this.downloader.download(blob, name);
      };
      const blob = this.projectSaveBlob(project);
      if (blob instanceof Promise) void blob.then(deliver).catch(failed);
      else deliver(blob);
    } catch (e) {
      failed(e);
    }
  }

  private projectSaveBlob(project: MapProject): Blob | Promise<Blob> {
    const captured = project.legend && this.legendTextMeasure ? snapshotProject(project) : project;
    const serialize = (): Blob => {
      if (captured.legend && this.legendTextMeasure) {
        const { x, y } = layoutLegend(captured.legend, this.legendTextMeasure, captured);
        captured.legend.x = x;
        captured.legend.y = y;
      }
      const blob = new Blob([serializeProject(captured)], { type: 'application/json' });
      if (blob.size > MAX_PROJECT_FILE_BYTES) throw new Error(oversizedProjectSaveReason(captured, blob.size));
      return blob;
    };
    if (captured.legend && this.legendTextMeasure) {
      const style = { font: captured.legend.titleFont, bold: false, italic: false };
      if (isBundledLabelFont(style)) return prepareLabelFonts([style]).then(serialize);
    }
    return serialize();
  }

  saveDesktop(saveAs = false): Promise<DesktopSaveOutcome> {
    if (this.saving) {
      this.message.set('Could not save file: a save is pending.');
      return Promise.resolve('failed');
    }
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const failed = (error: unknown): 'failed' => {
      if (this.alive) this.message.set(`Could not save file: ${sentence(reason(error))}`);
      return 'failed';
    };
    try {
      const project = this.store.project, revision = this.store.documentRevision(), epoch = this.documentEpoch;
      const current = (): boolean => this.alive && this.store.project === project && this.documentEpoch === epoch;
      const name = projectFileName(project.settings.name, 'json');
      const blob = this.projectSaveBlob(project);
      this.saving = Promise.resolve(blob).then(async (blob): Promise<DesktopSaveOutcome> => {
        if (!current()) return 'stale';
        const files = await this.files();
        return files.save({ blob, name, revision, current }, saveAs);
      }).catch((error: unknown) => current() ? failed(error) : 'stale')
        .finally(() => { this.saving = undefined; });
      return this.saving;
    } catch (error) {
      return Promise.resolve(failed(error));
    }
  }

  /** Never rejects; an encoding or download failure becomes the message. */
  async exportPng(): Promise<void> {
    try {
      const project = this.store.project;
      const blob = await this.encoder.encode(project, this.images, this.textureImages);
      const delivery = this.downloader.download(blob, projectFileName(project.settings.name, 'png'));
      if (delivery) await delivery;
    } catch (e) {
      this.message.set(`Could not export PNG: ${sentence(reason(e))}`);
    }
  }

  /** Never rejects; a build or download failure becomes the message. */
  async exportSettlements(): Promise<void> {
    try {
      const project = this.store.project;
      const exported = buildSettlementExport(project);
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const name = projectFileName(project.settings.name, 'json').replace(/\.json$/, '-settlements.json');
      const result = (await this.downloader.download(blob, name)) as DesktopWriteResult | undefined;
      if (result?.status === 'cancelled') return;
      if (result?.file) this.desktop.releaseFile(result.file);
      if (exported.settlements.length === 0) this.message.set('No settlements on this map');
    } catch (e) {
      this.message.set(`Could not export settlements: ${sentence(reason(e))}`);
    }
  }

  onBrushSize(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setBrushRadius(input.value);
    // A rejected value leaves the signal unchanged, so Angular would not rewrite the DOM itself.
    input.value = String(this.store.brushRadius());
  }

  onPaintMode(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setPaintMode(select.value);
    select.value = this.store.paintMode();
  }

  /** The dialog already closed itself in the store; the focus returns to the Generate… button. */
  onGenerateClosed(): void {
    this.generateButton().nativeElement.focus();
  }

  onExportClosed(): void {
    this.exportButton().nativeElement.focus();
  }

  onDetailsClosed(): void {
    this.detailsButton().nativeElement.focus();
  }

  onSymbolScale(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSymbolScale(input.value);
    // As for Brush size: a rejected or unchanged value would otherwise stay in the DOM.
    input.value = String(this.store.symbolScale());
  }

  onSelectedSymbolScale(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSelectedSymbolScale(input.value);
    const size = this.store.selectedSymbolSize();
    if (size) input.value = size.mixed && input.type === 'number' ? '' : String(size.scale);
  }

  onSymbolPlacementMode(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.setSymbolPlacementMode(select.value);
    select.value = this.store.symbolPlacementMode();
  }

  onSymbolRandomisation(effect: keyof SymbolRandomisation, event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSymbolRandomisation(effect, input.checked);
  }

  onRandomSymbolShade(event: Event): void {
    this.store.setRandomSymbolShade((event.target as HTMLInputElement).checked);
  }

  onSymbolShadePreference(field: 'fixed' | 'darkest' | 'lightest', event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSymbolShadePreference(field, input.value);
    input.value = String(this.store.symbolShadePreferences()[field]);
  }

  /** The selected crest's Opacity slider, in percent; one undo step per committed change. */
  onSelectedCrestOpacity(event: Event): void {
    const input = event.target as HTMLInputElement;
    const percent = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(percent)) this.store.setSelectedCrestOpacity(percent / 100);
    input.value = String(Math.round((this.store.selectedCrestOpacity() ?? 1) * 100));
  }

  onSelectedSymbolShade(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.store.setSelectedSymbolShade(input.value);
    input.value = String(this.store.selectedSymbolShade() ?? 0);
  }
}
