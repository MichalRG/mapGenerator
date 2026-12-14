import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { merge, type Subscription } from 'rxjs';
import { copyLegend, MAX_LEGEND_SIZE, type MapLegend } from '../../map/map-legend';
import { layoutLegend, type LegendLayout } from '../../map/legend-layout';
import { drawLegend } from '../../map/legend-render';
import { LEGEND_TEXT_MEASURE, measureLegendText } from '../legend-text-measure';
import Konva from 'konva/lib/Core';
import { Shape } from 'konva/lib/Shape';
import { Image as KonvaImage } from 'konva/lib/shapes/Image';
import { withoutBiomeBorders } from '../../map/biome-borders';
import type { CoastlineGeometry } from '../../map/coastline';
import { buildCoastlineLayers } from '../../map/coastline-cap';
import { drawCoastline, drawVisibleCoastline } from '../../map/coastline-render';
import type { BiomeTextureCanvas } from '../biome-texture-canvas';
import { hasExplicitBiomeLooks, type BiomeLooks } from '../../map/biome-looks';
import { importedTextureReferences } from '../../map/textures';
import { paperTheme, type PaperLook } from '../../map/paper-look';
import { drawPaperGrain } from '../../map/paper-look-render';
import { ZOOM_STEP, screenToMap, type Point } from '../../map/coordinates';
import { hitTestLabel, labelArc, labelBounds, labelOutline } from '../../map/label-geometry';
import { drawLabels } from '../../map/label-render';
import { LABEL_HIT_TOLERANCE_PX, type PlacedLabel } from '../../map/labels';
import { terrainVisibility, type TerrainVisibility } from '../../map/layers';
import { compassLayout, projectCompassRose, projectFrameLayout } from '../../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin, traceFrameOutline, type MarginGrain } from '../../map/map-decorations-render';
import { drawGrid, projectGrid } from '../../map/map-grid';
import { drawMeasurement, drawScaleBar, projectMapScale, projectScaleBar, scaleBarLayout } from '../../map/map-scale';
import type { CellRect, MapProject } from '../../map/map-project';
import { isBundledLabelFont, labelFontMetrics, prepareLabelFonts } from '../label-fonts';
import { buildRiverBand, pathSegments, samplePlacedPath } from '../../map/path-geometry';
import { TerrainCode } from '../../map/catalog';
import { drawPaths, traceRiverRings } from '../../map/path-render';
import { riverMouthCell } from '../../map/river-mouth';
import { buildRegionOutline, buildPlacedRegionOutline, hitTestRegion, type RegionOutline } from '../../map/region-geometry';
import { takeDetailRender, type DetailRenderData } from '../detail-render-data';
import { drawRegion } from '../../map/region-render';
import { rasterDisplay } from '../../map/raster-display';
import { renderCells, renderHiddenTerrainMask } from '../../map/raster-renderer';
import type { MapTheme } from '../../map/themes';
import { symbolRotationRadians, SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../../map/symbols';
import { projectAssets } from '../../map/assets';
import { drawSymbol, drawSymbols } from '../../map/symbol-render';
import { isCustomSymbol } from '../../map/symbols';
import { RESOURCE_BADGE_RADIUS, isResourceKind, layerSymbols } from '../../map/resources';
import { CREST_HALF_HEIGHT, CREST_HALF_WIDTH, isCrestKind } from '../../map/crests';
import { IconImages } from '../icon-images';
import { TEXTURE_AREAS, projectTexture, type TextureArea } from '../../map/textures';
import { DesktopBridge } from '../desktop-bridge';
import type { TextureFill, TextureFills, WaterTextureFills } from '../../map/texture-render';
import { waterTextureAreas, type WaterTextureAreas } from '../../map/water-textures';
import { TextureImages } from '../texture-images';
import { TexturePatterns, texturePatternFill } from '../texture-patterns';
import { WATER_TEXTURES_FAILED, waterTextureCanvas } from '../water-texture-tiles';
import { EditorStore } from '../editor-store';
import { NavigationPreferences } from '../navigation-preferences';
import { CoastlineCapNotice } from '../coastline-cap-notice';
import { CoastlineCanvasContext } from '../coastline-canvas-context';
import { createCoastlineSchedule, defersStrokeCoastline, type CoastlineSchedule } from '../coastline-schedule';
import { isTypingTarget } from '../shortcuts';
import { TerrainMaskAllocator, terrainMaskMessage } from '../terrain-mask-canvas';
import { SpacePan, isSpaceActivatedTarget } from '../space-pan';
import { DeferredBiomeMask } from './deferred-biome-mask';
import {
  canvasLayerPlan,
  canvasRedrawTargets,
  itemGroupOrder,
  type CanvasChange,
  type CanvasLayerId,
  type ItemGroupId,
} from './canvas-layer-plan';

type Stage = InstanceType<typeof Konva.Stage>;
type KonvaLayer = InstanceType<typeof Konva.Layer>;
type KonvaGroup = InstanceType<typeof Konva.Group>;

type TerrainArea = 'land' | 'water';

/**
 * The on-screen cover of one hidden terrain area (P1 LAYERS L1): an image in the raster layer above
 * the full-colour raster, opaque HIDDEN_LAYER_COLOR on the cells of the area and transparent elsewhere.
 */
interface TerrainMask {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly imageData: ImageData;
  readonly node: InstanceType<typeof KonvaImage>;
}

const TERRAIN_AREAS: readonly TerrainArea[] = ['land', 'water'];

@Component({
  selector: 'app-map-canvas',
  templateUrl: './map-canvas.html',
  styleUrl: './map-canvas.scss',
  host: {
    '(document:keydown)': 'onKeydown($event)',
    '(document:keyup)': 'onKeyup($event)',
    '(window:blur)': 'onBlur()',
  },
})
export class MapCanvas {
  private legendSubscription: Subscription | undefined;
  private legendPreview: MapLegend | undefined;
  private legendDrag: { start: Point; before: MapLegend; layout: LegendLayout; resize: boolean } | undefined;
  private compassDrag: { offset: Point; preview: Point } | undefined;
  private legendFontRequest: { project: MapProject; font: string } | undefined;
  private readonly fontRequests = new WeakMap<MapProject, Set<string>>();
  private readonly store = inject(EditorStore);
  readonly inspectingGeneration = this.store.generateDialogOpen;
  private readonly navigation = inject(NavigationPreferences);
  private readonly desktop = inject(DesktopBridge);
  // Decoded imported icons (A1), keyed by data URL; the symbol layer redraws when one becomes ready.
  private readonly images = inject(IconImages);
  // Decoded imported textures (A2) and the builder of their repeating patterns.
  private readonly textureImages = inject(TextureImages);
  private readonly texturePatterns = inject(TexturePatterns);
  private readonly container = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly tooltip = viewChild<ElementRef<HTMLElement>>('tooltip');

  readonly unsupported = signal(false);
  readonly movingCompass = this.store.movingCompass;
  private readonly ready = signal(false);
  private readonly previewPointer = signal<Point | null>(null);
  private readonly previewPanning = signal(false);
  private readonly straightBrushLine = signal<{ from: Point; to: Point } | null>(null);
  private brushPoint: Point | null = null;
  private brushScrollRemainder = 0;
  private readonly symbolPreview = computed(() => {
    const pointer = this.previewPointer();
    if (!pointer || !this.ready() || this.previewPanning() || this.movingCompass() || this.store.modalDialogOpen()) return null;
    return this.store.previewPlacedSymbol(screenToMap(this.store.view(), pointer));
  });
  readonly brushPreview = computed(() => {
    const pointer = this.previewPointer();
    if (!pointer || !this.ready() ||
        this.store.modalDialogOpen() || this.previewPanning() || this.movingCompass()) return null;
    if (this.store.activeToolId() === 'place-symbol' && this.store.symbolPlacementMode() === 'scatter') {
      return { ...pointer, shape: 'hard', diameter: 2 * this.store.effectiveScatterRadius() * this.store.view().scale };
    }
    if (!this.store.activeTool().brush || this.store.bucketFillActive()) return null;
    const footprint = this.store.effectiveBrushFootprint();
    return { ...pointer, shape: footprint.shape, diameter: 2 * footprint.radius * this.store.view().scale };
  });
  readonly hoverName = signal<{ name: string; x: number; y: number; context: string } | null>(null);
  private readonly regionHoverBounds = new WeakMap<readonly Point[], RegionOutline['bounds']>();
  private locksSubscription: Subscription | null = null;

  private stage: Stage | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private subscription: Subscription | null = null;
  private replacedSubscription: Subscription | null = null;
  private themeSubscription: Subscription | null = null;
  private coastAppearanceSubscription: Subscription | null = null;
  private biomeSubscription: Subscription | null = null;
  private biomeLookSubscription: Subscription | null = null;
  private biomeTextures: BiomeTextureCanvas | null = null;
  private waterPatterns: { key: string; sea: CanvasPattern | null; water: CanvasPattern | null } | null = null;
  private readonly waterAreas = new WeakMap<CoastlineGeometry, WaterTextureAreas>();
  private biomeLoad: Promise<void> | null = null;
  private biomeLookSettings: BiomeLooks | undefined;
  private decorationSubscription: Subscription | null = null;
  private scaleGridSubscription: Subscription | null = null;
  private measurementSubscription: Subscription | null = null;
  private iconSubscription: Subscription | null = null;
  private texturesSubscription: Subscription | null = null;
  private textureImageSubscription: Subscription | null = null;
  private layersSubscription: Subscription | null = null;
  private layerOrderSubscription: Subscription | null = null;
  // Built lazily the first time an area is hidden for the current raster, kept in step per stroke rect
  // and dropped only by rebuildRaster, so a toggle only flips the node's visibility.
  private readonly terrainMasks: Record<TerrainArea, TerrainMask | null> = { land: null, water: null };
  // D2: allocates the mask canvases without throwing; a failed area is reported once per project.
  private readonly maskAllocator = new TerrainMaskAllocator();
  // One pattern per area with the `${theme}|${data}` it was built for; rebuilt only when that changes,
  // never on pan, zoom or terrain frames. A null key means no pattern (Coloured, no texture, or the
  // image is still decoding, in which case textureImages.changed retries).
  private readonly texturePatternState: Record<TextureArea, { key: string | null; pattern: CanvasPattern | null }> = {
    land: { key: null, pattern: null },
    sea: { key: null, pattern: null },
  };
  // Raster state, rebuilt for each project; null while the canvas is unsupported or not built yet.
  private offscreen: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private imageData: ImageData | null = null;
  private image: InstanceType<typeof KonvaImage> | null = null;
  // D3a: the terrain layer (canvas-layer-plan.ts) holds the raster and the hidden-terrain masks; it is
  // the only layer without image smoothing and the only one with the D1 clip.
  private layer: KonvaLayer | null = null;
  // The smoothed coastline sits between the raster and the paths. Its geometry is cached, so pan,
  // zoom and resize redraws reuse it; regionChanged rebuilds it at most once per animation frame, and
  // on grids above 262144 cells only once at the end of a stroke (D3b, coastline-schedule.ts).
  private coastlineLayer: KonvaLayer | null = null;
  private coastline: CoastlineGeometry | null = null;
  private coastlineSchedule: CoastlineSchedule | null = null;
  // D5: drop smooth biome fills once, then patch only edited cells until the deferred rebuild.
  private biomeless: CoastlineGeometry | null = null;
  private strokeCellsSubscription: Subscription | null = null;
  private readonly deferredBiomeMask = new DeferredBiomeMask((cells) => {
    const layer = this.coastlineLayer;
    if (this.destroyed || !layer) return;
    const canvas = layer.getCanvas();
    const ctx = canvas.getContext()._context;
    const ratio = canvas.getPixelRatio();
    ctx.save();
    try {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const m = layer.getAbsoluteTransform().getMatrix();
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      this.deferredBiomeMask.apply(ctx, this.store.project, cells);
    } finally {
      ctx.restore();
    }
  }, {
    request: (callback) => requestAnimationFrame(() => callback()),
    cancel: (id) => cancelAnimationFrame(id),
  });
  private strokeEndedSubscription: Subscription | null = null;
  // Above the coastal-cell cap the coastline falls back to the raster only; the menu-bar alert says so
  // once per project (D3b). Reset only in onProjectReplaced, never by theme or other redraws.
  private readonly capNotice = new CoastlineCapNotice((message: string) => this.store.reportCanvasProblem(message));
  // The paper look (Parchment, Monochrome) is built with the coastline and cached the same way; null
  // for Coloured. Its grain depends only on the theme, so it is drawn once into a tile pattern that a
  // pan or zoom frame paints with one fillRect; the pattern is rebuilt only when the theme changes.
  private paperLook: PaperLook | null = null;
  private grainPattern: CanvasPattern | null = null;
  private grainPatternTheme: MapTheme | null = null;
  private symbolSubscription: Subscription | null = null;
  private pathSubscription: Subscription | null = null;
  private labelSubscription: Subscription | null = null;
  private regionsSubscription: Subscription | null = null;
  private regionOutlines = new WeakMap<readonly Point[], RegionOutline>();
  private detailRender: DetailRenderData | undefined;
  private detailInstallFrame: number | null = null;
  // D3a: one items layer holds a group per item draw step (paths with the draft line, symbols, labels,
  // compass, margin paper), stacked by itemDrawSteps (L3), and the frame-lines group always on top.
  // The overlay holds the on-screen-only selection outlines, draft point markers and path handles
  // above everything; it never appears in Export PNG.
  private itemLayer: KonvaLayer | null = null;
  private overlayLayer: KonvaLayer | null = null;
  private readonly itemGroups: Record<ItemGroupId, KonvaGroup | null> = {
    paths: null,
    symbols: null,
    resources: null,
    crests: null,
    labels: null,
    regions: null,
    compass: null,
    margin: null,
    grid: null,
    'scale-bar': null,
    legend: null,
    frame: null,
  };
  private readonly removers: (() => void)[] = [];
  private destroyed = false;

  // Space+drag pans with any tool, also while a toolbar button has focus (see space-pan.ts).
  private readonly spacePan = new SpacePan();
  private panning = false;
  private stroking = false;
  private scattering = false;
  private freehandDrawing = false;
  private measuring = false;
  // Whether the current press is a Select symbol drag (place and erase act once on press).
  private symbolDragging = false;
  // Whether the current press is a Select path drag.
  private pathDragging = false;
  // Whether the current press is a Select label drag.
  private labelDragging = false;
  private regionDragging = false;
  private lastScreen: Point | null = null;
  // Only the pointer that started a pan or stroke drives it; other pointers (multi-touch, pen + mouse) are ignored.
  private activePointerId: number | null = null;

  constructor() {
    afterNextRender(() => this.init());
    afterRenderEffect(() => {
      const hover = this.hoverName(), tooltip = this.tooltip()?.nativeElement;
      if (!hover || !tooltip) return;
      const host = this.container().nativeElement;
      const x = Math.max(0, Math.min(hover.x, host.clientWidth - tooltip.offsetWidth));
      const y = Math.max(0, Math.min(hover.y, host.clientHeight - tooltip.offsetHeight));
      if (x !== hover.x || y !== hover.y) this.hoverName.set({ ...hover, x, y });
    });

    effect(() => {
      if (this.store.modalDialogOpen()) {
        this.previewPointer.set(null);
        this.store.setMovingCompass(false);
        this.stopInteraction();
      }
    });
    effect(() => {
      const context = this.hoverContext();
      untracked(() => {
        if (this.hoverName()?.context !== context) this.hoverName.set(null);
      });
    });

    effect(() => {
      const view = this.store.view();
      if (!this.ready() || !this.stage) return;
      this.stage.position({ x: view.x, y: view.y });
      this.stage.scale({ x: view.scale, y: view.scale });
      this.stage.batchDraw();
    });
    effect(() => {
      this.symbolPreview();
      this.straightBrushLine();
      this.store.strokeActive();
      this.store.theme();
      this.overlayLayer?.batchDraw();
    });

    // Subscribed here, not in init(), so a replacement also resets interaction under jsdom.
    this.replacedSubscription = this.store.projectReplaced.subscribe(() => this.onProjectReplaced());
    this.legendSubscription = this.store.legendChanged.subscribe((change) => {
      this.cancelLegendGesture();
      if (change === 'edit-activated') this.revealLegend();
      this.prepareVisibleLabelFonts();
      this.itemLayer?.batchDraw();
      this.overlayLayer?.batchDraw();
    });
    // Also here, so a theme switch is a safe no-op under jsdom, where no layers exist.
    this.themeSubscription = this.store.themeChanged.subscribe(() => this.onThemeChanged());
    this.coastAppearanceSubscription = merge(this.store.softCoastChanged, this.store.smoothBiomeTransitionsChanged)
      .subscribe(() => this.onCoastAppearanceChanged());
    this.biomeSubscription = this.store.biomeTexturesChanged.subscribe(() => {
      if (this.destroyed) return;
      const installing = !!this.detailRender;
      this.cancelDetailInstall();
      if (installing) this.redrawWholeMap();
      else this.syncBiomeTextures();
      this.coastlineLayer?.batchDraw();
    });
    this.biomeLookSubscription = this.store.biomeLooksChanged.subscribe(() => {
      if (this.destroyed) return;
      this.textureImages.retain(importedTextureReferences(this.store.project));
      this.cancelDetailInstall();
      this.redrawWholeMap();
    });
    // Also here, so a decoration toggle is a safe no-op under jsdom.
    this.decorationSubscription = this.store.decorationsChanged.subscribe(() => this.onDecorationsChanged());
    // The grid and the scale bar are drawn from the settings alone, so only the items layer is redrawn.
    this.scaleGridSubscription = this.store.scaleGridChanged.subscribe(() => {
      if (!this.destroyed) this.itemLayer?.batchDraw();
    });
    this.measurementSubscription = this.store.measurementChanged.subscribe(() => {
      if (!this.destroyed) this.overlayLayer?.batchDraw();
    });
    // Also here, so a finished icon decode is a safe no-op under jsdom.
    this.iconSubscription = this.images.changed.subscribe(() => {
      if (!this.destroyed) {
        this.redraw('icons');
        if (this.symbolPreview()) this.overlayLayer?.batchDraw();
      }
    });
    // Also here, so texture patterns are kept in step under jsdom, where no layers exist (A2).
    this.texturesSubscription = this.store.texturesChanged.subscribe(() => {
      if (this.destroyed) return;
      this.syncTexturePatterns();
      this.redrawTextureLayers();
    });
    this.textureImageSubscription = this.textureImages.changed.subscribe(() => {
      if (this.destroyed) return;
      if (this.syncTexturePatterns()) this.redrawTextureLayers();
    });
    // Also here, so a layer toggle is a safe no-op under jsdom, where no layers exist (L1).
    this.layersSubscription = this.store.layersChanged.subscribe(() => this.onLayersChanged());
    this.locksSubscription = this.store.locksChanged.subscribe(() => this.overlayLayer?.batchDraw());
    // Also here, so a layer move is a safe no-op under jsdom (L3). It only restacks the layers.
    this.layerOrderSubscription = this.store.layerOrderChanged.subscribe(() => this.onLayerOrderChanged());

    inject(DestroyRef).onDestroy(() => this.teardown());
  }

  /** Restacks the item groups in the new item layer order; no data is rebuilt (L3). */
  private onLayerOrderChanged(): void {
    if (this.destroyed) return;
    this.applyLayerOrder();
    this.redraw('order');
  }

  /**
   * Stacks the groups of the items layer bottom to top: the steps of itemDrawSteps (paths, symbols,
   * labels, compass, margin paper in the shared order of Export PNG), then the frame lines. The Konva
   * layers themselves never move (D3a).
   */
  private applyLayerOrder(): void {
    if (this.destroyed || !this.stage) return;
    for (const id of itemGroupOrder(this.store.layerOrder())) this.itemGroups[id]?.moveToTop();
  }

  /** The Konva layer of a plan id; null under jsdom or after teardown. */
  private layerById(id: CanvasLayerId): KonvaLayer | null {
    switch (id) {
      case 'terrain':
        return this.layer;
      case 'coastline':
        return this.coastlineLayer;
      case 'items':
        return this.itemLayer;
      case 'overlay':
        return this.overlayLayer;
    }
  }

  /** Draws the layers that the plan lists for a change; the coastline follows once per frame when listed. */
  private redraw(change: CanvasChange): void {
    if (this.destroyed) return;
    this.prepareVisibleLabelFonts();
    const targets = canvasRedrawTargets(change);
    for (const id of targets.now) this.layerById(id)?.batchDraw();
    if (targets.nextFrame.includes('coastline')) this.coastlineSchedule?.regionChanged();
  }

  private onProjectReplaced(): void {
    this.deferredBiomeMask.reset();
    this.prepareVisibleLabelFonts();
    this.previewPointer.set(null);
    this.cancelDetailInstall();
    this.detailRender = takeDetailRender(this.store.project);
    this.hoverName.set(null);
    this.stopInteraction();
    this.spacePan.reset();
    this.previewPanning.set(false);
    // A mask that failed for the old project is tried again for the new one (D2); only here, so theme
    // and decoration redraws, which rebuild the raster too, never report the same failure again.
    this.maskAllocator.reset();
    // The coastline fallback of the new project is reported again (D3b).
    this.capNotice.reset();
    // Images of icons that the new project does not hold are dropped from the cache.
    this.images.retain(projectAssets(this.store.project));
    this.textureImages.retain(importedTextureReferences(this.store.project));
    // The store has already fitted the view and dropped selections silently; redraw everything.
    if (this.detailRender && this.stage && this.ctx) {
      this.installDetailRender();
    } else {
      this.redrawWholeMap();
      this.detailRender = undefined;
    }
  }

  private cancelDetailInstall(): void {
    if (this.detailInstallFrame !== null) cancelAnimationFrame(this.detailInstallFrame);
    this.detailInstallFrame = null;
    this.detailRender = undefined;
  }

  private installDetailRender(): void {
    const project = this.store.project;
    this.coastlineSchedule?.cancel();
    this.imageData = null;
    this.dropTerrainMasks();
    this.coastline = null;
    this.paperLook = null;
    this.biomeless = null;
    const steps = [
      () => { this.syncTexturePatterns(); this.rebuildRaster(); },
      () => this.syncLayerVisibility(),
      () => { if (this.detailRender) { this.refreshCoastline(); this.syncBiomeTextures(); } },
      () => { this.applyLayerOrder(); this.itemLayer?.batchDraw(); this.overlayLayer?.batchDraw(); },
    ];
    const next = () => {
      this.detailInstallFrame = requestAnimationFrame(() => {
        this.detailInstallFrame = null;
        if (this.destroyed || this.store.project !== project) { this.cancelDetailInstall(); return; }
        try {
          steps.shift()!();
          if (steps.length) next(); else this.detailRender = undefined;
        } catch (error) {
          this.cancelDetailInstall();
          this.store.reportCanvasProblem(`Could not draw the detail map: ${error instanceof Error ? error.message : 'drawing failed'}`);
        }
      });
    };
    next();
  }

  /** Redraws the whole map in the new theme. Every draw site reads store.theme() when it draws. */
  private onThemeChanged(): void {
    if (this.destroyed) return;
    this.cancelDetailInstall();
    this.redrawWholeMap();
  }

  private syncBiomeTextures(): void {
    this.biomeLookSettings = this.store.project.settings.biomeLooks;
    if (this.biomeTextures) this.biomeTextures.sync();
    else if (!this.destroyed && (this.store.biomeTextures() || hasExplicitBiomeLooks(this.store.project)) && !this.biomeLoad) {
      this.biomeLoad = import('../biome-texture-drawing').then(({ BiomeTextureCanvas }) => {
        if (this.destroyed) return;
        this.biomeTextures = new BiomeTextureCanvas(this.store, () => !this.destroyed, () => this.coastlineLayer?.batchDraw(), drawVisibleCoastline, this.textureImages);
        this.biomeTextures.sync();
      }, () => {
        if (!this.destroyed && this.store.biomeTextures()) this.store.reportCanvasProblem('The biome textures could not be loaded.');
      });
    }
  }

  /** Redraws the whole map with the new border frame or compass rose setting. */
  private onDecorationsChanged(): void {
    if (this.destroyed) return;
    this.cancelDetailInstall();
    this.redrawWholeMap();
  }

  private onCoastAppearanceChanged(): void {
    if (this.destroyed) return;
    const installing = !!this.detailRender;
    this.cancelDetailInstall();
    if (installing) this.redrawWholeMap();
    else this.refreshCoastline();
  }

  /**
   * Shows or hides layers cheaply (L1): flips Konva layer and mask visibility and redraws the visible
   * layers from cached data. Never rebuilds the raster, the coastline, the paper look or the patterns.
   */
  private onLayersChanged(): void {
    if (this.destroyed) return;
    this.syncLayerVisibility();
    // Every layer from cached data; the coastline follows the terrain visibility from its cached
    // geometry and paper look.
    this.redraw('visibility');
  }

  /** Applies the store's layer visibility to the path, symbol and label groups and the terrain masks. */
  private syncLayerVisibility(): void {
    if (this.destroyed) return;
    const hidden = this.store.hiddenLayers();
    // The path group holds the draft line too, so it is hidden with the paths (A4). The compass,
    // margin and frame groups are never hidden by an item-layer toggle.
    this.itemGroups.paths?.visible(!hidden.includes('paths'));
    this.itemGroups.symbols?.visible(!hidden.includes('symbols'));
    this.itemGroups.resources?.visible(!hidden.includes('resources'));
    this.itemGroups.crests?.visible(!hidden.includes('crests'));
    this.itemGroups.labels?.visible(!hidden.includes('labels'));
    this.itemGroups.regions?.visible(!hidden.includes('regions'));
    for (const area of TERRAIN_AREAS) {
      const hide = hidden.includes(area);
      let mask = this.terrainMasks[area];
      if (hide && !mask) mask = this.createTerrainMask(area);
      mask?.node.visible(hide);
    }
  }

  /** One full mask pass for an area of the current project; null while there is no raster. */
  private createTerrainMask(area: TerrainArea): TerrainMask | null {
    const layer = this.layer;
    if (!layer || !this.imageData) return null;
    const project = this.store.project;
    // D2: a failed allocation keeps the layer hidden in the store and the file; it is reported once.
    const allocation = this.maskAllocator.allocate(project, area, this.detailRender?.masks?.[area]);
    if (allocation.status === 'failed') {
      this.store.reportCanvasProblem(allocation.message);
      return null;
    }
    if (allocation.status !== 'ok') return null;
    const { canvas, ctx, imageData } = allocation.mask;
    let node: InstanceType<typeof KonvaImage>;
    try {
      // D1: whole cells of CELL_SIZE map units, like the raster; the raster layer's clip crops the last ones.
      const display = rasterDisplay(project);
      node = new KonvaImage({ image: canvas, width: display.imageWidth, height: display.imageHeight, listening: false });
      layer.add(node);
    } catch (error) {
      this.maskAllocator.fail(area, allocation.mask);
      this.store.reportCanvasProblem(terrainMaskMessage(area, error));
      return null;
    }
    const mask: TerrainMask = { canvas, ctx, imageData, node };
    this.terrainMasks[area] = mask;
    return mask;
  }

  /** Keeps every existing mask in step with a changed cell rectangle. */
  private updateTerrainMasks(rect: CellRect): void {
    const project = this.store.project;
    for (const area of TERRAIN_AREAS) {
      const mask = this.terrainMasks[area];
      if (!mask) continue;
      renderHiddenTerrainMask(project, mask.imageData, rect, area);
      mask.ctx.putImageData(
        mask.imageData,
        0,
        0,
        rect.minCol,
        rect.minRow,
        rect.maxCol - rect.minCol + 1,
        rect.maxRow - rect.minRow + 1,
      );
    }
  }

  private dropTerrainMasks(): void {
    for (const area of TERRAIN_AREAS) {
      const mask = this.terrainMasks[area];
      if (mask) {
        mask.node.destroy();
        // D2: the old pixels are freed at once rather than left to the garbage collector.
        this.maskAllocator.release(mask);
      }
      this.terrainMasks[area] = null;
    }
  }

  /** The terrain visibility to draw with, or null while Land and Water are both shown. */
  private hiddenTerrain(): TerrainVisibility | null {
    const hidden = this.store.hiddenLayers();
    return hidden.includes('land') || hidden.includes('water') ? terrainVisibility(hidden) : null;
  }

  /**
   * The shared redraw of a project replacement, a theme change and a decoration toggle: the raster,
   * then the coastline and paper look rebuilt now (a pending frame is dropped), the layer stacking of
   * the item layer order, then the items and overlay layers. Every step is a no-op under jsdom, where no layers exist.
   */
  private redrawWholeMap(): void {
    this.syncTexturePatterns();
    if (this.stage && this.ctx) this.rebuildRaster();
    // The layer visibility of the project (L1); the redraws below draw the visible layers.
    this.syncLayerVisibility();
    // First, so the grain pattern of a new theme exists before the margin is drawn.
    this.refreshCoastline();
    this.syncBiomeTextures();
    // The item layer order of the project (L3).
    this.applyLayerOrder();
    this.itemLayer?.batchDraw();
    // Removes stale selection outlines after a replacement.
    this.overlayLayer?.batchDraw();
  }

  /**
   * Brings the texture pattern of each area in step with the project textures and the theme; builds a
   * pattern only when its texture or the theme changed and the image is ready. True when any changed.
   */
  private syncTexturePatterns(): boolean {
    if (this.destroyed) return false;
    const project = this.store.project;
    const theme = this.store.theme();
    const paper = paperTheme(theme) !== null;
    let changed = false;
    for (const area of TEXTURE_AREAS) {
      const state = this.texturePatternState[area];
      const texture = paper ? projectTexture(project, area) : undefined;
      const key = texture ? `${theme}|${texture.data}` : null;
      if (key === state.key) continue;
      if (state.pattern) changed = true;
      state.key = null;
      state.pattern = null;
      if (!texture || key === null) continue;
      const drawable = this.textureImages.drawable(texture, theme);
      if (!drawable) continue;
      state.key = key;
      state.pattern = this.texturePatterns.create(drawable);
      changed = true;
    }
    return changed;
  }

  /** The coastline and the margin paper (in the items layer) draw textures. */
  private redrawTextureLayers(): void {
    this.redraw('textures');
  }

  /** The texture fills of the ready patterns, or null when no area has one. */
  private textureFills(ctx: CanvasRenderingContext2D, width: number, height: number): TextureFills | null {
    const land = this.texturePatternState.land.pattern;
    const sea = this.texturePatternState.sea.pattern;
    if (!land && !sea) return null;
    return {
      land: land ? texturePatternFill(ctx, land, width, height) : null,
      sea: sea ? texturePatternFill(ctx, sea, width, height) : null,
    };
  }

  /**
   * The built-in water texture fills, or null while they are off or the Water layer is hidden. The
   * patterns follow the theme and the variants; the lake area follows the coastline geometry, which is
   * rebuilt with every terrain change.
   */
  private waterFills(
    ctx: CanvasRenderingContext2D,
    geometry: CoastlineGeometry,
    theme: MapTheme,
    visibility: TerrainVisibility | null,
  ): WaterTextureFills | null {
    const project = this.store.project;
    const choice = this.store.waterTextures();
    if (!choice || visibility?.water === false) return null;
    try {
      const colors = this.store.waterColors();
      const randomise = this.store.waterTextureRandomise();
      const size = { width: project.width, height: project.height };
      const key = `${theme}|${choice.sea ?? ''}|${choice.water ?? ''}|${colors?.sea ?? ''}|${colors?.water ?? ''}` +
        (randomise ? `|${randomise.sea ? 's' : ''}${randomise.water ? 'w' : ''}|${size.width}x${size.height}` : '');
      if (this.waterPatterns?.key !== key) {
        this.waterPatterns = {
          key,
          sea: choice.sea ? ctx.createPattern(waterTextureCanvas(theme, 'sea', choice.sea, colors?.sea, randomise?.sea ? size : null), 'repeat') : null,
          water: choice.water ? ctx.createPattern(waterTextureCanvas(theme, 'water', choice.water, colors?.water, randomise?.water ? size : null), 'repeat') : null,
        };
      }
      const { sea, water } = this.waterPatterns;
      if ((choice.sea && !sea) || (choice.water && !water)) throw new Error('the water texture pattern could not be created');
      let areas = this.waterAreas.get(geometry);
      if (!areas) {
        areas = waterTextureAreas(project);
        this.waterAreas.set(geometry, areas);
      }
      // Any failure while filling surfaces as WATER_TEXTURES_FAILED, so drawCoastlineLayer can recover.
      const guard = (pattern: CanvasPattern | null): TextureFill | null => {
        if (!pattern) return null;
        const fill = texturePatternFill(ctx, pattern, project.width, project.height);
        return (): void => {
          try {
            fill();
          } catch {
            throw new Error(WATER_TEXTURES_FAILED);
          }
        };
      };
      return { ...areas, sea: guard(sea), water: guard(water) };
    } catch {
      this.waterPatterns = null;
      this.store.reportCanvasProblem('The water textures could not be drawn.');
      return null;
    }
  }

  /** The grain of the margin paper: the cached pattern when it exists, else the cached pure grain. */
  private marginGrain(ctx: CanvasRenderingContext2D): MarginGrain | null {
    const look = this.paperLook;
    if (!look) return null;
    return { grain: look.grain, drawGrain: this.patternGrain(ctx, look) };
  }

  /**
   * The one grain callback shared by the coastline and the margin paper: fills the map with the
   * cached grain pattern, so both draw the same speckles. Undefined without a pattern, in which case
   * the callers draw the pure grain instead (slower, but the same speckles).
   */
  private patternGrain(ctx: CanvasRenderingContext2D, look: PaperLook): (() => void) | undefined {
    const pattern = this.grainPattern;
    if (!pattern) return undefined;
    // The same whole-map pattern fill as the textures, so the two cannot drift apart.
    return texturePatternFill(ctx, pattern, look.width, look.height);
  }

  /** The compass rose, as in Export PNG. */
  private drawCompassLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    const position = this.compassDrag?.preview ?? project.settings.compassPosition;
    const compass = projectCompassRose(project) ? compassLayout(project, projectFrameLayout(project), position) : null;
    drawCompassRose(ctx, compass, this.store.theme(), project.settings.compassStyle);
  }

  /** The grid over every item layer, as in Export PNG; never hidden by a layer toggle. */
  private drawGridLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    try {
      drawGrid(ctx, projectGrid(project), project.width, project.height, this.store.theme(), projectFrameLayout(project));
    } catch {
      this.store.reportCanvasProblem('The grid could not be drawn.');
    }
  }

  /** The scale bar, as in Export PNG. */
  private drawScaleBarLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    try {
      const layout = projectScaleBar(project) ? scaleBarLayout(project, projectMapScale(project), projectFrameLayout(project)) : null;
      drawScaleBar(ctx, layout, this.store.theme());
    } catch {
      this.store.reportCanvasProblem('The scale bar could not be drawn.');
    }
  }

  /** The margin paper of the border frame, as in Export PNG. */
  private drawMarginLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    const theme = this.store.theme();
    const frame = projectFrameLayout(project);
    if (!frame) return;
    const look = this.paperLook;
    const landTexture: TextureFill | null | undefined = look ? this.textureFills(ctx, look.width, look.height)?.land : null;
    drawFrameMargin(ctx, frame, theme, this.marginGrain(ctx), landTexture, project.settings.borderFrameOptions?.margin);
  }

  /** The two frame lines above the labels. */
  private drawFrameLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    drawFrameLines(ctx, projectFrameLayout(project), this.store.theme(),
      project.settings.borderFrameStyle, project.settings.borderFrameOptions);
  }

  /** The on-screen-only marks above everything: selection outlines, draft markers, path handles. */
  private drawLegendLayer(ctx: CanvasRenderingContext2D): void {
    this.prepareLegendFont();
    const legend = this.legendPreview ?? this.store.project.legend;
    if (!legend?.visible) return;
    try {
      drawLegend(ctx, legend, layoutLegend(legend, this.legendTextMeasure, this.store.project), this.store.project, this.store.theme());
    } catch (error: unknown) {
      this.store.reportCanvasProblem(error instanceof Error ? error.message : 'The legend could not be drawn.');
    }
  }

  private prepareLegendFont(): void {
    const project = this.store.project;
    const legend = project.legend;
    if (this.destroyed || !legend?.visible) {
      this.legendFontRequest = undefined;
      return;
    }
    const style = { font: legend.titleFont, bold: false, italic: false };
    if (!isBundledLabelFont(style)) return;
    if (this.legendFontRequest?.project === project && this.legendFontRequest.font === legend.titleFont) return;
    const request = this.legendFontRequest = { project, font: legend.titleFont };
    const needed = (): boolean => !this.destroyed && this.legendFontRequest === request &&
      this.store.project === project && project.legend?.visible === true && project.legend.titleFont === request.font;
    void prepareLabelFonts([style]).then(() => {
      if (needed()) {
        this.cancelLegendGesture();
        this.store.refitLegendAfterFontLoad(project, request.font);
        this.itemLayer?.batchDraw();
        this.overlayLayer?.batchDraw();
      }
    }, (error: unknown) => {
      if (needed()) this.store.reportCanvasProblem(error instanceof Error ? error.message : String(error));
    });
  }

  private readonly legendTextMeasure = inject(LEGEND_TEXT_MEASURE, { optional: true }) ?? measureLegendText;

  private legendHitBounds(layout: LegendLayout): { left: number; top: number; right: number; bottom: number; grip: number } {
    const left = layout.x, top = layout.y;
    const right = Math.min(this.store.project.width, left + layout.width);
    const bottom = Math.min(this.store.project.height, top + layout.height);
    const grip = Math.min(12 / this.store.view().scale, (right - left) / 3, (bottom - top) / 3);
    return { left, top, right, bottom, grip };
  }

  private revealLegend(): void {
    const legend = this.store.project.legend;
    const stage = this.stage;
    if (!legend?.visible || !stage) return;
    try {
      const layout = layoutLegend(legend, this.legendTextMeasure, this.store.project);
      const view = this.store.view();
      const bounds = this.legendHitBounds(layout);
      const left = bounds.left * view.scale + view.x;
      const top = bounds.top * view.scale + view.y;
      const right = bounds.right * view.scale + view.x;
      const bottom = bounds.bottom * view.scale + view.y;
      const visibleLeft = Math.max(0, left), visibleTop = Math.max(0, top);
      const visibleRight = Math.min(stage.width(), right), visibleBottom = Math.min(stage.height(), bottom);
      const grip = Math.min(12, layout.width * view.scale / 3, layout.height * view.scale / 3);
      if (visibleRight - visibleLeft >= 8 && visibleBottom - visibleTop >= 8 &&
        (visibleLeft + 4 < right - grip || visibleTop + 4 < bottom - grip)) return;
      const insetX = Math.min(24, stage.width() / 4);
      const insetY = Math.min(24, stage.height() / 4);
      this.store.panBy(insetX - left, insetY - top);
    } catch (error: unknown) {
      this.store.reportCanvasProblem(error instanceof Error ? error.message : 'The legend could not be measured.');
    }
  }

  private drawLegendHandles(ctx: CanvasRenderingContext2D): void {
    const legend = this.legendPreview ?? this.store.project.legend;
    if (!legend?.visible || !this.store.legendEditing()) return;
    const bounds = this.legendHitBounds(layoutLegend(legend, this.legendTextMeasure, this.store.project));
    ctx.save();
    ctx.beginPath();
    ctx.rect(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
    ctx.clip();
    ctx.strokeStyle = '#b67919';
    ctx.fillStyle = '#ffd34d';
    ctx.lineWidth = 1 / this.store.view().scale;
    ctx.setLineDash([]);
    ctx.strokeRect(bounds.left, bounds.top, bounds.right - bounds.left, bounds.bottom - bounds.top);
    ctx.fillRect(bounds.right - bounds.grip, bounds.bottom - bounds.grip, bounds.grip, bounds.grip);
    ctx.restore();
  }

  private beginLegendGesture(point: Point): boolean {
    const legend = this.store.project.legend;
    if (!legend?.visible || !this.store.legendEditing()) return false;
    const layout = layoutLegend(legend, this.legendTextMeasure, this.store.project);
    const bounds = this.legendHitBounds(layout);
    if (point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom) return false;
    this.legendDrag = {
      start: point, before: copyLegend(legend), layout,
      resize: point.x >= bounds.right - bounds.grip && point.y >= bounds.bottom - bounds.grip,
    };
    this.legendPreview = copyLegend(legend);
    this.hoverName.set(null);
    return true;
  }

  private previewLegendGesture(point: Point): void {
    const drag = this.legendDrag;
    if (!drag) return;
    const dx = point.x - drag.start.x, dy = point.y - drag.start.y;
    const preview = copyLegend(drag.before);
    if (drag.resize) {
      const minWidth = drag.before.columns === 'auto' ? 1 : drag.layout.minWidth;
      const width = Math.min(MAX_LEGEND_SIZE, Math.max(minWidth, drag.layout.width + dx));
      const height = Math.min(MAX_LEGEND_SIZE, Math.max(drag.layout.minHeight, drag.layout.height + dy));
      preview.width = dx === 0 || width === drag.layout.width ? drag.before.width : width;
      preview.height = dy === 0 || height === drag.layout.height ? drag.before.height : height;
    } else {
      preview.x = drag.before.x + dx;
      preview.y = drag.before.y + dy;
    }
    const { x, y } = layoutLegend(preview, this.legendTextMeasure, this.store.project);
    preview.x = x;
    preview.y = y;
    this.legendPreview = preview;
    this.itemLayer?.batchDraw();
    this.overlayLayer?.batchDraw();
  }

  private cancelLegendGesture(): void {
    if (!this.legendDrag && !this.legendPreview) return;
    this.legendDrag = undefined;
    this.legendPreview = undefined;
    this.itemLayer?.batchDraw();
    this.overlayLayer?.batchDraw();
  }

  private drawOverlayLayer(ctx: CanvasRenderingContext2D): void {
    const preview = this.symbolPreview();
    if (preview) {
      const lookup = isCustomSymbol(preview) ? this.images.lookup(this.store.project) : null;
      if (!lookup || lookup(preview.asset as string)) {
        ctx.save();
        try {
          ctx.globalAlpha = 0.45;
          drawSymbol(ctx, preview, this.store.theme(), lookup);
        } finally {
          ctx.restore();
        }
      }
    }
    const straight = this.store.strokeActive() ? this.straightBrushLine() : null;
    if (straight) {
      ctx.save();
      ctx.lineWidth = this.store.effectiveBrushFootprint().radius * 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(straight.from.x, straight.from.y);
      ctx.lineTo(straight.to.x, straight.to.y);
      ctx.stroke();
      ctx.restore();
    }
    this.drawLegendHandles(ctx);
    const selected = this.store.project.paths[this.store.selectedPathIndex()];
    const band = selected?.kind === 'river' ? buildRiverBand(selected) : null;
    if (band) {
      ctx.save();
      ctx.strokeStyle = '#ffd34d';
      ctx.lineWidth = 2 / (this.store.view().scale || 1);
      ctx.lineJoin = 'round';
      ctx.setLineDash([]);
      traceRiverRings(ctx, band.outer);
      ctx.stroke();
      // Mask shared component edges before drawing any other overlay marks.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = '#000000';
      ctx.fill();
      ctx.restore();
    }
    this.drawSymbolOutline(ctx);
    this.drawPathMarks(ctx);
    this.drawLabelOutline(ctx);
    this.drawRegionMarks(ctx);
    drawMeasurement(ctx, this.store.measurement(), this.store.view().scale);
  }

  private regionOutline(points: readonly Point[]): RegionOutline {
    let outline = this.regionOutlines.get(points);
    if (!outline) {
      outline = buildRegionOutline(points);
      this.regionOutlines.set(points, outline);
    }
    return outline;
  }

  private drawRegionLayer(ctx: CanvasRenderingContext2D): void {
    const store = this.store;
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(0, 0, store.project.width, store.project.height);
      ctx.clip();
      for (let i = 0; i < store.project.regions.length; i++) {
        const region = i === store.selectedRegionIndex() ? store.regionDragPreview() ?? store.project.regions[i] : store.project.regions[i];
        drawRegion(ctx, region, region.ringStarts ? buildPlacedRegionOutline(region) : this.regionOutline(region.points), store.theme());
      }
      const draft = store.draftRegionPreview();
      if (draft) {
        drawRegion(ctx, draft, this.regionOutline(store.draftRegion()!), store.theme());
      }
    } catch {
      store.reportCanvasProblem('The regions could not be drawn.');
    } finally {
      ctx.restore();
    }
  }

  private drawRegionMarks(ctx: CanvasRenderingContext2D): void {
    const store = this.store;
    if (store.isLayerHidden('regions')) return;
    const draft = store.draftRegion();
    const selected = store.regionDragPreview() ?? store.selectedRegion();
    const points = draft ?? selected?.points;
    if (!points) return;
    const scale = store.view().scale || 1;
    ctx.save();
    try {
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ffd34d';
      ctx.lineWidth = 2 / scale;
      ctx.beginPath();
      if (points.length >= 3) {
        const outline = !draft && selected?.ringStarts ? buildPlacedRegionOutline(selected) : this.regionOutline(points);
        if (outline.rings) {
          for (const ring of outline.rings) {
            ring.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
            ctx.closePath();
          }
        } else {
          ctx.moveTo(outline.segments[0].from.x, outline.segments[0].from.y);
          for (const s of outline.segments) ctx.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.to.x, s.to.y);
          ctx.closePath();
        }
      } else {
        points.forEach((q, i) => i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y));
      }
      if (!draft || points.length < 3) ctx.stroke();
      if (!draft && store.isLayerLocked('regions')) return;
      ctx.fillStyle = draft ? '#ffd34d' : '#ffffff';
      for (const q of points) {
        ctx.beginPath();
        ctx.arc(q.x, q.y, (draft ? 3 : 6) / scale, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  private drawCoastlineLayer(ctx: CanvasRenderingContext2D): void {
    const coastline = this.biomeless ?? this.coastline;
    if (!coastline) return;
    const drawing = typeof Path2D === 'function' ? new CoastlineCanvasContext(ctx) : ctx;
    const theme = this.store.theme();
    const look = this.paperLook;
    const visibility = this.hiddenTerrain();
    const fills = look ? this.textureFills(ctx, look.width, look.height) : null;
    try {
      const water = this.waterFills(ctx, coastline, theme, visibility);
      try {
        this.drawCoastlineWith(ctx, drawing, coastline, theme, look, visibility, fills, water);
      } catch (error) {
        if (!water || !(error instanceof Error) || error.message !== WATER_TEXTURES_FAILED) throw error;
        this.waterPatterns = null;
        this.store.reportCanvasProblem('The water textures could not be drawn.');
        this.drawCoastlineWith(ctx, drawing, coastline, theme, look, visibility, fills, null);
      }
    } finally {
      this.deferredBiomeMask.apply(ctx, this.store.project);
    }
  }

  private drawCoastlineWith(
    ctx: CanvasRenderingContext2D,
    drawing: CanvasRenderingContext2D | CoastlineCanvasContext,
    coastline: CoastlineGeometry,
    theme: MapTheme,
    look: PaperLook | null,
    visibility: TerrainVisibility | null,
    fills: TextureFills | null,
    water: WaterTextureFills | null,
  ): void {
    if (this.biomeTextures?.draw(ctx, drawing, coastline, visibility, look,
        look ? this.patternGrain(ctx, look) : undefined, fills, !!this.biomeless, water)) return;
    if (water) {
      drawVisibleCoastline(drawing, coastline, visibility ?? { land: true, water: true }, theme, look,
        look ? this.patternGrain(ctx, look) : undefined, fills, null, water);
      return;
    }
    if (!look) {
      if (visibility) drawVisibleCoastline(drawing, coastline, visibility, theme);
      else drawCoastline(drawing, coastline, theme);
      return;
    }
    if (visibility) drawVisibleCoastline(drawing, coastline, visibility, theme, look, this.patternGrain(ctx, look), fills);
    else if (fills) drawCoastline(drawing, coastline, theme, look, this.patternGrain(ctx, look), fills);
    else drawCoastline(drawing, coastline, theme, look, this.patternGrain(ctx, look));
  }

  /**
   * D5: the first region change of a deferred stroke drops the cached biome fills from the drawing (one
   * coastline redraw). Exact edited cells are masked on subsequent frames and full view redraws.
   */
  private hideStaleBiomes(): void {
    const coastline = this.coastline;
    // A Wilds stroke leaves the biome fills valid; its overlay appears with the rebuild at the stroke end.
    if (this.store.isWildsStroke()) return;
    if (this.biomeless || !coastline || (!coastline.biomes && !this.store.biomeTextures() && !hasExplicitBiomeLooks(this.store.project)) || !this.coastlineSchedule?.deferred) return;
    this.biomeless = withoutBiomeBorders(coastline);
    this.coastlineLayer?.batchDraw();
  }

  /** Builds the coastline and the paper look of the current project and theme together. */
  private rebuildCoastline(): void {
    const project = this.store.project;
    const theme = this.store.theme();
    // The grain depends only on the theme, so terrain frames reuse the grain and its pattern. Above the
    // coastal-cell cap the geometry is empty and the look null, like every export (D3b).
    const layers = this.detailRender?.coastline ?? buildCoastlineLayers(project, theme, this.paperLook?.grain);
    this.coastline = layers.geometry;
    this.biomeless = null;
    this.deferredBiomeMask.reset();
    this.paperLook = layers.look;
    this.capNotice.note(layers.capped);
    // Also when a look appears again after a capped build left no pattern for this theme.
    if (this.grainPatternTheme !== theme || (this.paperLook && !this.grainPattern)) this.rebuildGrainPattern(theme);
  }

  /** The grain tile as a repeating pattern, drawn with the pure drawPaperGrain; null for Coloured. */
  private rebuildGrainPattern(theme: MapTheme): void {
    this.grainPattern = null;
    this.grainPatternTheme = theme;
    const grain = this.paperLook?.grain;
    if (!grain || !this.ctx) return;
    const tile = document.createElement('canvas');
    tile.width = grain.tileSize;
    tile.height = grain.tileSize;
    const tileCtx = tile.getContext('2d');
    if (!tileCtx) return;
    drawPaperGrain(tileCtx, grain, grain.tileSize, grain.tileSize);
    this.grainPattern = this.ctx.createPattern(tile, 'repeat');
  }

  /** Runs inside an animation frame, so draw() puts the outline in the same frame as the raster. */
  private updateCoastline(): void {
    const layer = this.coastlineLayer;
    if (this.destroyed || !layer) return;
    this.rebuildCoastline();
    layer.draw();
  }

  /** Rebuilds the coastline now, dropping any pending frame. */
  private refreshCoastline(): void {
    this.coastlineSchedule?.cancel();
    const layer = this.coastlineLayer;
    if (this.destroyed || !layer) return;
    this.rebuildCoastline();
    layer.batchDraw();
  }

  /** Draws every label in array order. */
  private drawLabelLayer(ctx: CanvasRenderingContext2D): void {
    this.prepareVisibleLabelFonts();
    drawLabels(ctx, this.store.project.labels, labelFontMetrics, this.store.theme());
  }

  private prepareVisibleLabelFonts(): void {
    this.prepareLegendFont();
    if (this.destroyed || this.store.isLayerHidden('labels')) return;
    const project = this.store.project;
    let requested = this.fontRequests.get(project);
    if (!requested) this.fontRequests.set(project, requested = new Set());
    const keyOf = (label: PlacedLabel): string => `${label.font}:${label.bold}:${label.italic}`;
    for (const label of project.labels) {
      if (!isBundledLabelFont(label)) continue;
      const key = keyOf(label);
      if (requested.has(key)) continue;
      requested.add(key);
      const needed = (): boolean => !this.destroyed && this.store.project === project &&
        !this.store.isLayerHidden('labels') && project.labels.some((current) => keyOf(current) === key);
      void prepareLabelFonts([label]).then(() => {
        if (needed()) this.redraw('labels');
      }, (error: unknown) => {
        if (needed()) this.store.reportCanvasProblem(error instanceof Error ? error.message : String(error));
        else requested?.delete(key);
      });
    }
  }

  /** The on-screen-only outline around the selected label. */
  private drawLabelOutline(ctx: CanvasRenderingContext2D): void {
    const labels = this.store.project.labels;
    const selected = labels[this.store.selectedLabelIndex()];
    if (!selected) return;
    const s = this.store.view().scale || 1;
    const pad = LABEL_HIT_TOLERANCE_PX / s;
    ctx.save();
    ctx.setLineDash([6 / s, 4 / s]);
    ctx.lineWidth = 1.5 / s;
    ctx.strokeStyle = '#ffd34d';
    const metrics = labelFontMetrics(selected);
    if (labelArc(selected, metrics)) {
      // A curved label: the outline follows its annular sector (C1).
      const outline = labelOutline(selected, pad, metrics);
      ctx.beginPath();
      outline.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      ctx.closePath();
      ctx.stroke();
    } else {
      const b = labelBounds(selected, metrics);
      ctx.strokeRect(b.left - pad, b.top - pad, b.width + pad * 2, b.height + pad * 2);
    }
    ctx.restore();
  }

  /** Draws the paths and the draft path line. */
  private drawPathLayer(ctx: CanvasRenderingContext2D): void {
    const store = this.store;
    const clipped = !!store.project.settings.detailOf;
    if (clipped) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, store.project.width, store.project.height); ctx.clip();
    }
    try {
      const freehand = store.freehandPathPreview();
      const draft = store.clickPathPreview();
      // A river being continued is drawn once, as the combined preview, in its own place in the path order.
      const continued = store.continuedPathIndex();
      const combined = continued < 0 ? null : freehand ?? draft;
      const paths = combined ? store.project.paths.map((path, i) => (i === continued ? combined : path)) : store.project.paths;
      drawPaths(ctx, paths, store.theme(), store.project);
      if (freehand && !combined) drawPaths(ctx, [freehand], store.theme(), store.project);
      if (draft && !combined) drawPaths(ctx, [draft], store.theme(), store.project);
    } finally {
      if (clipped) ctx.restore();
    }
  }

  /** On screen only: the draft point markers and the selected path's highlight and handles. */
  private drawPathMarks(ctx: CanvasRenderingContext2D): void {
    const store = this.store;
    const paths = store.project.paths;
    const s = store.view().scale || 1;
    const draft = store.draftPath();
    if (draft && draft.length > 0) {
      ctx.save();
      ctx.fillStyle = '#ffd34d';
      for (const q of draft) {
        ctx.beginPath();
        ctx.arc(q.x, q.y, 3 / s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    const selected = paths[store.selectedPathIndex()];
    if (!selected) return;
    ctx.save();
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 2 / s;
    ctx.setLineDash([]);
    if (selected.kind !== 'river') {
      const line = samplePlacedPath(selected);
      ctx.beginPath();
      line.forEach((q, i) => (i === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = 1.5 / s;
    for (const q of selected.points) {
      ctx.beginPath();
      ctx.arc(q.x, q.y, 6 / s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draws symbols in depth order. A custom symbol whose image is not decoded yet is skipped (the
   * layer is redrawn when it is ready), so nothing throws out of the sceneFunc.
   */
  private drawSymbolLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    const symbols = layerSymbols(project.symbols, 'symbols');
    const theme = this.store.theme();
    if (!symbols.some(isCustomSymbol)) {
      drawSymbols(ctx, symbols, theme);
      return;
    }
    const lookup = this.images.lookup(project);
    const ready = symbols.filter((s) => !isCustomSymbol(s) || lookup(s.asset as string));
    drawSymbols(ctx, ready, theme, lookup);
  }

  /** Draws the resources (Resources layer) in depth order; they are never custom icons. */
  private drawResourceLayer(ctx: CanvasRenderingContext2D): void {
    const resources = layerSymbols(this.store.project.symbols, 'resources');
    if (resources.length > 0) drawSymbols(ctx, resources, this.store.theme());
  }

  /**
   * Draws the crests (Crests layer) in depth order; an imported crest whose image is not decoded yet is
   * skipped until it is ready, like a custom symbol.
   */
  private drawCrestLayer(ctx: CanvasRenderingContext2D): void {
    const project = this.store.project;
    const crests = layerSymbols(project.symbols, 'crests');
    if (crests.length === 0) return;
    const theme = this.store.theme();
    if (!crests.some(isCustomSymbol)) {
      drawSymbols(ctx, crests, theme);
      return;
    }
    const lookup = this.images.lookup(project);
    drawSymbols(ctx, crests.filter((s) => !isCustomSymbol(s) || lookup(s.asset as string)), theme, lookup);
  }

  /** The on-screen-only outline around the selected symbol. */
  private drawSymbolOutline(ctx: CanvasRenderingContext2D): void {
    const symbols = this.store.project.symbols;
    for (const index of this.store.selectedSymbolIndices()) {
      const selected = symbols[index];
      if (selected) this.drawSelectedSymbolOutline(ctx, selected);
    }
  }

  private drawSelectedSymbolOutline(ctx: CanvasRenderingContext2D, selected: PlacedSymbol): void {
    const s = this.store.view().scale || 1;
    // A resource badge gets a box around its round token and a crest one around its shield, not the
    // whole design box.
    const half = (isResourceKind(selected.kind) ? RESOURCE_BADGE_RADIUS + 2 : SYMBOL_DESIGN_SIZE / 2) * selected.scale;
    const crest = isCrestKind(selected.kind);
    const halfWidth = crest ? (CREST_HALF_WIDTH + 2) * selected.scale : half;
    const halfHeight = crest ? (CREST_HALF_HEIGHT + 2) * selected.scale : half;
    ctx.save();
    ctx.setLineDash([6 / s, 4 / s]);
    ctx.lineWidth = 1.5 / s;
    ctx.strokeStyle = '#ffd34d';
    if (selected.rotation) {
      ctx.translate(selected.x, selected.y);
      ctx.rotate(symbolRotationRadians(selected));
      ctx.strokeRect(-halfWidth, -halfHeight, halfWidth * 2, halfHeight * 2);
    } else {
      ctx.strokeRect(selected.x - halfWidth, selected.y - halfHeight, halfWidth * 2, halfHeight * 2);
    }
    ctx.restore();
  }

  /** Sizes the offscreen raster and the displayed image for the current project and renders it all. */
  private rebuildRaster(): void {
    const { offscreen, ctx, image, layer } = this;
    if (!offscreen || !ctx || !image || !layer) return;
    const project = this.store.project;
    // Drop the old ImageData first: if allocation below throws, regionChanged redraws do nothing
    // instead of writing the new project into a buffer sized for the old one.
    this.imageData = null;
    // The terrain masks belong to the old raster; syncLayerVisibility builds new ones when needed.
    this.dropTerrainMasks();
    // Resizing clears the canvas; the ImageData is created afterwards with the new size.
    offscreen.width = project.columns;
    offscreen.height = project.rows;
    const imageData = ctx.createImageData(project.columns, project.rows);
    if (this.detailRender) imageData.data.set(this.detailRender.raster.data);
    else renderCells(project, imageData, undefined, this.store.theme());
    ctx.putImageData(imageData, 0, 0);
    this.imageData = imageData;
    // D1: one offscreen pixel is exactly one CELL_SIZE x CELL_SIZE cell, and the layer clip (in map units,
    // so it follows the stage pan and zoom) crops the last column and row at the map edge, like Export PNG.
    // Maps whose size is a multiple of CELL_SIZE get no clip, so they draw exactly as before.
    const display = rasterDisplay(project);
    image.size({ width: display.imageWidth, height: display.imageHeight });
    if (display.cropped) {
      layer.clip(display.clip);
    } else {
      // Konva treats a clip as present only while clipWidth and clipHeight are numbers; 0 x 0 would hide all.
      layer.clipX(undefined);
      layer.clipY(undefined);
      layer.clipWidth(undefined);
      layer.clipHeight(undefined);
    }
    this.syncFrameClip(project);
    layer.batchDraw();
  }

  private frameClipActive = false;

  private syncFrameClip(project: MapProject): void {
    const frame = projectFrameLayout(project);
    if (!frame?.outline && !this.frameClipActive) return;
    const clip = frame?.outline
      ? (ctx: Parameters<typeof traceFrameOutline>[0]) => traceFrameOutline(ctx, frame)
      : undefined;
    for (const layer of [this.layer, this.coastlineLayer, this.itemLayer]) layer?.setAttr('clipFunc', clip);
    this.frameClipActive = !!clip;
  }

  onKeydown(e: KeyboardEvent): void {
    // While the Generate or Export dialog is open, Space must not arm a pan hold (keyup still resets it).
    if (this.store.modalDialogOpen()) return;
    if (e.key === 'Escape' && this.movingCompass()) {
      this.store.setMovingCompass(false);
      this.stopInteraction();
      e.preventDefault();
      return;
    }
    if (this.spacePan.keydown(e) === 'hold-prevent') e.preventDefault();
    this.previewPanning.set(this.panning || this.spacePan.held);
  }

  onKeyup(e: KeyboardEvent): void {
    if (e.key === 'Shift' && !e.shiftKey) this.finishStraightBrushLine();
    // After a Space-pan, cancelling the keyup keeps a focused button from being pressed.
    if (this.spacePan.keyup(e)) e.preventDefault();
    this.previewPanning.set(this.panning);
  }

  onBlur(): void {
    this.spacePan.reset();
    this.previewPointer.set(null);
    if (this.desktop.available && this.regionDragging) {
      this.regionDragging = false;
      this.store.cancelRegionDrag();
    }
    this.stopInteraction();
  }

  private init(): void {
    if (this.destroyed) return;
    // Under jsdom there is no 2D context and the Konva.Stage constructor throws, so probe first.
    const probe = document.createElement('canvas').getContext('2d');
    if (!probe) {
      this.unsupported.set(true);
      return;
    }
    const host = this.container().nativeElement;

    const offscreen = document.createElement('canvas');
    const ctx = offscreen.getContext('2d');
    if (!ctx) {
      this.unsupported.set(true);
      return;
    }

    const stage = new Konva.Stage({
      container: host,
      width: host.clientWidth,
      height: host.clientHeight,
    });
    // D3a: every layer of the plan is created and added here, once, bottom to top; none is added,
    // removed or moved later, so the stage stays within Konva's recommended layer count.
    const layers = {} as Record<CanvasLayerId, KonvaLayer>;
    for (const entry of canvasLayerPlan(this.store.layerOrder())) {
      const created = entry.imageSmoothing
        ? new Konva.Layer({ listening: false })
        : new Konva.Layer({ imageSmoothingEnabled: false, listening: false });
      layers[entry.id] = created;
      stage.add(created);
    }
    const layer = layers.terrain;
    const image = new KonvaImage({ image: offscreen });
    layer.add(image);
    const coastlineLayer = layers.coastline;
    coastlineLayer.add(this.drawShape((c) => this.drawCoastlineLayer(c)));
    this.coastlineLayer = coastlineLayer;
    // The browser frame scheduler is referenced only here, after the getContext probe.
    this.coastlineSchedule = createCoastlineSchedule(
      () => this.updateCoastline(),
      {
        request: (callback) => requestAnimationFrame(() => callback()),
        cancel: (id) => cancelAnimationFrame(id),
      },
      {
        strokeActive: () => this.store.strokeActive(),
        deferStrokes: () => defersStrokeCoastline(this.store.project.columns, this.store.project.rows),
      },
    );
    // On large grids the deferred coastline is rebuilt once on the frame after the stroke ends (D3b).
    this.strokeEndedSubscription = this.store.strokeEnded.subscribe(() => this.coastlineSchedule?.strokeEnded());
    this.strokeCellsSubscription = this.store.strokeCellsChanged.subscribe((cells) => {
      if (this.biomeless) this.deferredBiomeMask.add(cells);
    });
    const itemLayer = layers.items;
    const draws: Record<ItemGroupId, (ctx: CanvasRenderingContext2D) => void> = {
      legend: (c) => this.drawLegendLayer(c),
      paths: (c) => this.drawPathLayer(c),
      symbols: (c) => this.drawSymbolLayer(c),
      resources: (c) => this.drawResourceLayer(c),
      crests: (c) => this.drawCrestLayer(c),
      labels: (c) => this.drawLabelLayer(c),
      regions: (c) => this.drawRegionLayer(c),
      compass: (c) => this.drawCompassLayer(c),
      margin: (c) => this.drawMarginLayer(c),
      grid: (c) => this.drawGridLayer(c),
      'scale-bar': (c) => this.drawScaleBarLayer(c),
      frame: (c) => this.drawFrameLayer(c),
    };
    for (const id of itemGroupOrder(this.store.layerOrder())) {
      const group = new Konva.Group({ listening: false });
      group.add(this.drawShape(draws[id]));
      itemLayer.add(group);
      this.itemGroups[id] = group;
    }
    this.itemLayer = itemLayer;
    const overlayLayer = layers.overlay;
    overlayLayer.add(this.drawShape((c) => this.drawOverlayLayer(c)));
    this.overlayLayer = overlayLayer;
    this.stage = stage;
    this.offscreen = offscreen;
    this.ctx = ctx;
    this.layer = layer;
    this.image = image;
    this.syncTexturePatterns();
    this.rebuildRaster();
    this.syncLayerVisibility();
    this.refreshCoastline();
    this.syncBiomeTextures();
    // The item group order of the project (L3); the groups above were added in that order already.
    this.applyLayerOrder();

    // Reads the current project and ImageData, so it keeps working after a replacement.
    this.subscription = this.store.regionChanged.subscribe((rect: CellRect) => {
      if (this.biomeLookSettings !== this.store.project.settings.biomeLooks) this.syncBiomeTextures();
      this.detailRender = undefined;
      this.biomeTextures?.invalidate(rect);
      const imageData = this.imageData;
      if (this.ctx && imageData) {
        renderCells(this.store.project, imageData, rect, this.store.theme());
        this.ctx.putImageData(
          imageData,
          0,
          0,
          rect.minCol,
          rect.minRow,
          rect.maxCol - rect.minCol + 1,
          rect.maxRow - rect.minRow + 1,
        );
      }
      this.updateTerrainMasks(rect);
      // Strokes, undo, redo and generation all arrive here: the terrain now, the coastline once per frame.
      this.redraw('region');
      if (this.itemGroups.paths?.visible()) {
        const project = this.store.project;
        const affected = [...project.paths, this.store.freehandPathPreview(), this.store.clickPathPreview()]
          .some((path) => {
            if (path?.kind !== 'river' || path.points.length < 2) return false;
            const cell = riverMouthCell(project, path.points[path.points.length - 1]);
            if (cell < 0) return false;
            const col = cell % project.columns, row = Math.floor(cell / project.columns);
            if (col >= rect.minCol && col <= rect.maxCol && row >= rect.minRow && row <= rect.maxRow) return true;
            const receiving = project.terrain[cell];
            if (path.width < 2 || (receiving !== TerrainCode.Sea && receiving !== TerrainCode.Water)) return false;
            const margin = Math.max(path.width * 3, project.cellSize * 4);
            const minX = rect.minCol * project.cellSize - margin;
            const minY = rect.minRow * project.cellSize - margin;
            const maxX = (rect.maxCol + 1) * project.cellSize + margin;
            const maxY = (rect.maxRow + 1) * project.cellSize + margin;
            // Control hulls conservatively include smooth overshoot and the saved offshore tail.
            const hulls = path.geometry === 'linear'
              ? path.points.slice(1).map((point, i) => [path.points[i], point])
              : pathSegments(path.points).map((segment) => [segment.from, segment.c1, segment.c2, segment.to]);
            return hulls.some((hull) =>
              Math.min(...hull.map((point) => point.x)) <= maxX &&
              Math.max(...hull.map((point) => point.x)) >= minX &&
              Math.min(...hull.map((point) => point.y)) <= maxY &&
              Math.max(...hull.map((point) => point.y)) >= minY,
            );
          });
        if (affected) this.itemLayer?.batchDraw();
      }
      this.hideStaleBiomes();
    });

    this.symbolSubscription = this.store.symbolsChanged.subscribe(() => this.redraw('symbols'));
    this.pathSubscription = this.store.pathsChanged.subscribe(() => this.redraw('paths'));
    this.labelSubscription = this.store.labelsChanged.subscribe(() => this.redraw('labels'));
    this.regionsSubscription = this.store.regionsChanged.subscribe(() => this.redraw('regions'));

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        stage.size({ width: host.clientWidth, height: host.clientHeight });
        this.store.setViewportSize(host.clientWidth, host.clientHeight);
      });
      this.resizeObserver.observe(host);
    }

    this.listen(host, 'wheel', (e) => this.onWheel(e as WheelEvent), { passive: false });
    this.listen(host, 'mousedown', (e) => {
      if ((e as MouseEvent).button === 1) e.preventDefault();
    });
    this.listen(host, 'pointerdown', (e) => this.onPointerDown(e as PointerEvent));
    this.listen(host, 'pointermove', (e) => this.onPointerMove(e as PointerEvent));
    this.listen(host, 'pointerup', (e) => this.onPointerEnd(e as PointerEvent));
    this.listen(host, 'pointercancel', (e) => this.onPointerEnd(e as PointerEvent));
    this.listen(host, 'dblclick', (e) => this.onDoubleClick(e as MouseEvent));
    this.listen(host, 'contextmenu', (e) => {
      const { ctrlKey, metaKey } = e as MouseEvent;
      if ((ctrlKey || metaKey) && this.store.activeToolId() === 'select-symbol') e.preventDefault();
    });
    this.listen(host, 'pointerleave', (e) => {
      this.previewPointer.set(null);
      this.hoverName.set(null);
      this.onPointerEnd(e as PointerEvent);
      this.store.setPointer(null);
    });

    this.store.setViewportSize(host.clientWidth, host.clientHeight);
    this.store.resetView();
    this.ready.set(true);
  }

  /** Adds a non-listening layer holding one Shape that draws through the given routine. */
  /** One non-listening Shape that draws through a shared draw routine; never cached (D3a, A2). */
  private drawShape(draw: (ctx: CanvasRenderingContext2D) => void): InstanceType<typeof Shape> {
    return new Shape({
      listening: false,
      perfectDrawEnabled: false,
      sceneFunc: (con) => draw(con._context),
    });
  }

  private listen(
    target: HTMLElement,
    type: string,
    handler: (e: Event) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    this.removers.push(() => target.removeEventListener(type, handler, options));
  }

  private localPoint(e: MouseEvent): Point | null {
    const rect = this.container().nativeElement.getBoundingClientRect();
    const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    return Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  }

  private onWheel(e: WheelEvent): void {
    const inspecting = this.inspectingGeneration();
    if (this.store.modalDialogOpen() && !inspecting) return;
    e.preventDefault();
    // Trackpad pinches use the same wheel path with Ctrl set. Command gives brush sizing priority.
    if (e.metaKey && !inspecting && !this.movingCompass()) {
      const brush = !!this.store.activeTool().brush && !this.store.bucketFillActive();
      const scatter = this.store.activeToolId() === 'place-symbol' && this.store.symbolPlacementMode() === 'scatter';
      if (brush || scatter) {
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 80 : 1;
        if (Number.isFinite(e.deltaY)) {
          const amount = this.brushScrollRemainder - e.deltaY * unit / 8;
          const steps = Math.trunc(amount);
          this.brushScrollRemainder = amount - steps;
          if (steps) {
            if (scatter) this.store.setScatterRadius(this.store.scatterRadius() + steps);
            else this.store.setBrushRadius(this.store.brushRadius() + steps);
          }
        }
        return;
      }
    }
    this.brushScrollRemainder = 0;
    if (this.navigation.touchpadNavigation() && !e.ctrlKey) {
      const mode = e.deltaMode;
      const dx = e.deltaX;
      const dy = e.deltaY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (dx === 0 && dy === 0)) return;
      const host = this.container().nativeElement;
      let xUnit: number;
      let yUnit: number;
      switch (mode) {
        case 0: xUnit = yUnit = 1; break;
        case 1: xUnit = yUnit = 16; break;
        case 2: xUnit = host.clientWidth; yUnit = host.clientHeight; break;
        default: return;
      }
      this.store.panBy(-dx * xUnit, -dy * yUnit);
      return;
    }
    if (!Number.isFinite(e.deltaY) || e.deltaY === 0) return;
    const p = this.localPoint(e);
    if (!p) return;
    const factor = ZOOM_STEP ** this.navigation.zoomSpeed();
    this.store.zoomAt(p, e.deltaY < 0 ? factor : 1 / factor);
  }

  private isOtherPointer(e: PointerEvent): boolean {
    return this.activePointerId !== null && e.pointerId !== this.activePointerId;
  }

  private onPointerDown(e: PointerEvent): void {
    this.hoverName.set(null);
    const inspecting = this.inspectingGeneration();
    if (this.store.modalDialogOpen() && !inspecting) return;
    if (e.isPrimary === false) return;
    if (e.button === 1) e.preventDefault();
    if (this.isOtherPointer(e)) return;
    if (this.freehandDrawing) return;
    const p = this.localPoint(e);
    if (!p) return;
    const activeTool = this.store.activeToolId();
    // macOS may report a Control-click as a secondary button.
    const button = activeTool === 'select-symbol' && e.ctrlKey && e.button === 2 ? 0 : e.button;
    // During generation review, drag to pan regardless of the active tool.
    const decision = inspecting && button === 0
      ? 'pan' : this.spacePan.pointerDown(button, this.movingCompass() ? 'land' : activeTool);
    if (inspecting && decision !== 'pan') return;
    if (decision === 'ignore') return;
    // Ends a pending text edit first, so its blur commit runs before any routing or drag start.
    this.blurTypingFocus();
    this.stopInteraction();
    this.activePointerId = e.pointerId;
    this.previewPointer.set(p);
    if (decision === 'pan') {
      this.panning = true;
      this.previewPanning.set(true);
      this.lastScreen = p;
      if (this.spacePan.pannedDuringHold) this.blurSpaceActivatedFocus();
      return;
    }
    const mapPoint = screenToMap(this.store.view(), p);
    if (this.movingCompass()) {
      const project = this.store.project;
      const compass = compassLayout(project, projectFrameLayout(project), project.settings.compassPosition);
      if (compass && this.store.canMoveCompass() &&
          mapPoint.x >= compass.left && mapPoint.x <= compass.left + compass.size &&
          mapPoint.y >= compass.top && mapPoint.y <= compass.top + compass.size) {
        const preview = { x: compass.centerX, y: compass.centerY };
        this.compassDrag = { offset: { x: preview.x - mapPoint.x, y: preview.y - mapPoint.y }, preview };
      }
      return;
    }
    if (this.beginLegendGesture(mapPoint)) return;
    const tool = this.store.activeToolId();
    switch (tool) {
      case 'place-symbol':
        if (this.store.symbolPlacementMode() === 'scatter') {
          this.scattering = this.store.beginScatterStroke(mapPoint);
        } else this.store.placeSymbol(mapPoint);
        return;
      case 'select-symbol':
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          this.store.selectSymbolAt(mapPoint, true);
        } else {
          this.store.selectSymbolAt(mapPoint);
          this.symbolDragging = true;
        }
        return;
      case 'erase-symbol':
        this.store.eraseSymbolAt(mapPoint);
        return;
      case 'resource':
        this.store.placeResource(mapPoint);
        return;
      case 'crest':
        this.store.placeCrest(mapPoint);
        return;
      case 'draw-path':
        if (this.store.freehandEnabled()) {
          this.freehandDrawing = this.store.beginFreehandPath(mapPoint, p);
        } else this.store.addPathPoint(mapPoint);
        return;
      case 'select-path':
        this.store.selectPathAt(mapPoint);
        this.pathDragging = true;
        return;
      case 'erase-path':
        this.store.erasePathAt(mapPoint);
        return;
      case 'draw-region':
        this.store.addRegionPoint(mapPoint);
        return;
      case 'select-region':
        this.store.selectRegionAt(mapPoint);
        this.regionDragging = true;
        return;
      case 'add-label':
        this.store.placeLabel(mapPoint);
        return;
      case 'select-label':
        this.store.selectLabelAt(mapPoint);
        this.labelDragging = true;
        return;
      case 'erase-label':
        this.store.eraseLabelAt(mapPoint);
        return;
      case 'measure':
        this.measuring = this.store.beginMeasure(mapPoint);
        return;
    }
    if (this.store.bucketFillActive()) {
      this.store.fillAt(mapPoint);
      return;
    }
    this.stroking = true;
    this.store.beginStroke(mapPoint);
    this.brushPoint = this.store.strokeActive() ? mapPoint : null;
  }

  /** A primary double-click under Draw path finishes the draft; Space-held or other-button ones pan. */
  private onDoubleClick(e: MouseEvent): void {
    if (this.store.modalDialogOpen() || this.movingCompass()) return;
    if (e.button !== 0 || this.spacePan.held) return;
    if (this.store.legendEditing()) {
      const point = this.localPoint(e);
      const legend = this.store.project.legend;
      if (point && legend?.visible) {
        const bounds = this.legendHitBounds(layoutLegend(legend, this.legendTextMeasure, this.store.project));
        const map = screenToMap(this.store.view(), point);
        if (map.x >= bounds.left && map.x <= bounds.right && map.y >= bounds.top && map.y <= bounds.bottom) return;
      }
    }
    if (this.store.activeToolId() !== 'draw-path') return;
    if (this.store.freehandEnabled()) return;
    this.store.finishPath();
  }

  /**
   * Blurs a focused text, number, select or checkbox field, so a pending Properties edit (for example
   * typed label text) commits through its blur handler before the press acts. Typed text is never lost.
   */
  private blurTypingFocus(): void {
    const active = document.activeElement as (Element & { blur?: unknown }) | null;
    if (isTypingTarget(active) && typeof active?.blur === 'function') {
      (active as HTMLElement).blur();
    }
  }

  /** Defence in depth: a focused button must not be pressed by the Space release after a pan. */
  private blurSpaceActivatedFocus(): void {
    const active = document.activeElement as { blur?: unknown } | null;
    if (isSpaceActivatedTarget(active) && typeof active?.blur === 'function') {
      (active as HTMLElement).blur();
    }
  }

  private onPointerEnd(e: PointerEvent): void {
    if (!this.isOtherPointer(e)) {
      if (this.brushPoint && e.type === 'pointerup' && e.button === 0 && e.isPrimary !== false) {
        const point = this.localPoint(e);
        if (point && (e.shiftKey || this.straightBrushLine())) {
          this.straightBrushLine.set({ from: this.brushPoint, to: screenToMap(this.store.view(), point) });
        }
        this.finishStraightBrushLine();
      }
      if (e.type === 'pointerleave') this.finishStraightBrushLine();
      if (this.compassDrag) {
        const drag = this.compassDrag;
        if (e.type === 'pointerup' && e.button === 0 && e.isPrimary !== false &&
            this.movingCompass() && !this.store.modalDialogOpen()) {
          const p = this.localPoint(e);
          if (p) this.previewCompassGesture(screenToMap(this.store.view(), p));
          this.store.moveCompass(drag.preview);
          this.store.setMovingCompass(false);
        }
        this.stopInteraction();
        return;
      }
      if (this.legendDrag) {
        if (e.type === 'pointerup' && e.button === 0 && e.isPrimary !== false && !this.store.modalDialogOpen()) {
          const p = this.localPoint(e);
          if (p) this.previewLegendGesture(screenToMap(this.store.view(), p));
          const drag = this.legendDrag;
          const preview = this.legendPreview;
          this.cancelLegendGesture();
          if (drag && preview) {
            this.store.applyLegendEdit(drag.resize
              ? { type: 'size', width: preview.width, height: preview.height }
              : { type: 'position', x: preview.x, y: preview.y });
          }
        } else this.cancelLegendGesture();
        this.stopInteraction();
        return;
      }
      if (this.freehandDrawing && e.type === 'pointerup') {
        if (e.isPrimary === false || e.button !== 0) return;
        const p = this.localPoint(e);
        if (p && this.insideStage(p)) this.store.finishFreehandPath(screenToMap(this.store.view(), p), p);
      }
      if (e.type === 'pointercancel') this.previewPointer.set(null);
      this.stopInteraction();
    }
  }

  private onPointerMove(e: PointerEvent): void {
    const inspecting = this.inspectingGeneration();
    if (this.store.modalDialogOpen() && (!inspecting || !this.panning)) {
      this.stopInteraction();
      return;
    }
    if (this.isOtherPointer(e)) return;
    if (e.isPrimary === false) return;
    if (this.freehandDrawing && (!(e.buttons & 1) || !this.store.freehandPathActive())) {
      this.stopInteraction();
      return;
    }
    if (this.scattering && (!(e.buttons & 1) || !this.store.scatterStrokeActive())) {
      this.stopInteraction();
    }
    const p = this.localPoint(e);
    if (this.freehandDrawing && (!p || !this.insideStage(p))) {
      this.stopInteraction();
      return;
    }
    if (!p) {
      this.previewPointer.set(null);
      this.hoverName.set(null);
      return;
    }
    this.previewPointer.set(p);
    if (this.panning && this.lastScreen) {
      this.store.panBy(p.x - this.lastScreen.x, p.y - this.lastScreen.y);
      this.lastScreen = p;
    }
    if (inspecting) return;
    const mapPoint = screenToMap(this.store.view(), p);
    if (this.movingCompass() && !this.panning) {
      if (this.compassDrag && !(e.buttons & 1)) this.stopInteraction();
      else this.previewCompassGesture(mapPoint);
      return;
    }
    if (this.legendDrag) {
      if (!(e.buttons & 1) || !this.store.legendEditing()) this.stopInteraction();
      else this.previewLegendGesture(mapPoint);
      return;
    }
    this.store.setPointer(mapPoint);
    if (this.brushPoint && this.store.strokeActive()) {
      if (e.shiftKey) this.straightBrushLine.set({ from: this.brushPoint, to: mapPoint });
      else {
        this.finishStraightBrushLine();
        this.store.extendStroke(mapPoint);
        this.brushPoint = mapPoint;
      }
    }
    if (this.scattering) this.store.extendScatterStroke(mapPoint);
    if (this.freehandDrawing) this.store.extendFreehandPath(mapPoint, p);
    if (this.symbolDragging) this.store.dragSymbol(mapPoint);
    if (this.pathDragging) this.store.dragPath(mapPoint);
    if (this.labelDragging) this.store.dragLabel(mapPoint);
    if (this.regionDragging) this.store.dragRegionPoint(mapPoint);
    if (this.measuring) this.store.extendMeasure(mapPoint);
    this.updateHover(p, mapPoint);
  }

  private updateHover(screen: Point, point: Point): void {
    const host = this.container().nativeElement;
    const width = host.clientWidth, height = host.clientHeight;
    if (screen.x < 0 || screen.y < 0 || screen.x >= width || screen.y >= height ||
        this.panning || this.stroking || this.symbolDragging || this.labelDragging || this.pathDragging ||
        this.regionDragging || this.activePointerId !== null) {
      this.hoverName.set(null);
      return;
    }
    const project = this.store.project;
    let name: string | undefined;
    switch (this.store.activeToolId()) {
      case 'select-symbol':
        name = project.symbols[this.store.symbolIndexAt(point, false)]?.name;
        break;
      case 'select-label':
        if (!this.store.isLayerHidden('labels')) name = project.labels[hitTestLabel(project.labels, point, this.store.view().scale, labelFontMetrics)]?.name;
        break;
      case 'select-region':
        if (!this.store.isLayerHidden('regions')) {
          const index = hitTestRegion(project.regions, point, this.store.view().scale, (points) => this.hoverBounds(points));
          name = project.regions[index]?.name;
        }
        break;
    }
    this.hoverName.set(name ? { name, x: screen.x + 12,
      y: screen.y + 12, context: this.hoverContext() } : null);
  }

  private hoverContext(): string {
    const view = this.store.view();
    return `${this.store.activeToolId()}|${this.store.modalDialogOpen()}|${view.x}|${view.y}|${view.scale}|${this.store.hiddenLayers().join(',')}|${this.store.placesRevision()}`;
  }

  private hoverBounds(points: readonly Point[]): RegionOutline['bounds'] {
    let bounds = this.regionHoverBounds.get(points);
    if (!bounds) {
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      for (let i = 0; i < points.length; i++) {
        const p0 = points[(i + points.length - 1) % points.length], p1 = points[i];
        const p2 = points[(i + 1) % points.length], p3 = points[(i + 2) % points.length];
        const xs = [p1.x, p1.x + (p2.x - p0.x) / 6, p2.x - (p3.x - p1.x) / 6, p2.x];
        const ys = [p1.y, p1.y + (p2.y - p0.y) / 6, p2.y - (p3.y - p1.y) / 6, p2.y];
        left = Math.min(left, ...xs); right = Math.max(right, ...xs);
        top = Math.min(top, ...ys); bottom = Math.max(bottom, ...ys);
      }
      bounds = { left, right, top, bottom };
      this.regionHoverBounds.set(points, bounds);
    }
    return bounds;
  }

  private insideStage(p: Point): boolean {
    const host = this.container().nativeElement;
    return p.x >= 0 && p.y >= 0 && p.x <= host.clientWidth && p.y <= host.clientHeight;
  }

  private previewCompassGesture(point: Point): void {
    const drag = this.compassDrag;
    if (!drag) return;
    drag.preview = { x: point.x + drag.offset.x, y: point.y + drag.offset.y };
    this.itemLayer?.batchDraw();
  }

  private stopInteraction(): void {
    this.brushPoint = null;
    this.straightBrushLine.set(null);
    if (this.compassDrag) {
      this.compassDrag = undefined;
      this.itemLayer?.batchDraw();
    }
    this.cancelLegendGesture();
    this.hoverName.set(null);
    this.freehandDrawing = false;
    this.store.cancelFreehandPath();
    if (this.scattering) {
      this.scattering = false;
      this.store.endScatterStroke();
    }
    if (this.regionDragging) {
      this.regionDragging = false;
      this.store.endRegionDrag();
    }
    if (this.measuring) {
      this.measuring = false;
      this.store.endMeasure();
    }
    this.panning = false;
    this.previewPanning.set(this.spacePan.held);
    this.lastScreen = null;
    this.activePointerId = null;
    if (this.stroking) {
      this.stroking = false;
      this.store.endStroke();
    }
    if (this.symbolDragging) {
      this.symbolDragging = false;
      this.store.endSymbolDrag();
    }
    // Ends a path drag only; the Draw path draft survives presses, releases and blur.
    if (this.pathDragging) {
      this.pathDragging = false;
      this.store.endPathDrag();
    }
    if (this.labelDragging) {
      this.labelDragging = false;
      this.store.endLabelDrag();
    }
  }

  private finishStraightBrushLine(): void {
    const line = this.straightBrushLine();
    if (!line) return;
    this.store.extendStroke(line.to);
    this.brushPoint = line.to;
    this.straightBrushLine.set(null);
  }

  private teardown(): void {
    this.cancelLegendGesture();
    this.legendSubscription?.unsubscribe();
    this.destroyed = true;
    this.deferredBiomeMask.reset();
    this.strokeCellsSubscription?.unsubscribe();
    this.biomeTextures = null;
    this.biomeSubscription?.unsubscribe();
    this.biomeLookSubscription?.unsubscribe();
    this.biomeSubscription = null;
    this.store.cancelFreehandPath();
    this.cancelDetailInstall();
    for (const remove of this.removers) remove();
    this.removers.length = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.symbolSubscription?.unsubscribe();
    this.symbolSubscription = null;
    this.pathSubscription?.unsubscribe();
    this.pathSubscription = null;
    this.labelSubscription?.unsubscribe();
    this.labelSubscription = null;
    this.regionsSubscription?.unsubscribe();
    this.regionsSubscription = null;
    this.replacedSubscription?.unsubscribe();
    this.replacedSubscription = null;
    this.themeSubscription?.unsubscribe();
    this.themeSubscription = null;
    this.coastAppearanceSubscription?.unsubscribe();
    this.coastAppearanceSubscription = null;
    this.decorationSubscription?.unsubscribe();
    this.decorationSubscription = null;
    this.scaleGridSubscription?.unsubscribe();
    this.scaleGridSubscription = null;
    this.measurementSubscription?.unsubscribe();
    this.measurementSubscription = null;
    this.iconSubscription?.unsubscribe();
    this.iconSubscription = null;
    this.texturesSubscription?.unsubscribe();
    this.texturesSubscription = null;
    this.textureImageSubscription?.unsubscribe();
    this.textureImageSubscription = null;
    this.layersSubscription?.unsubscribe();
    this.layersSubscription = null;
    this.locksSubscription?.unsubscribe();
    this.locksSubscription = null;
    this.layerOrderSubscription?.unsubscribe();
    this.layerOrderSubscription = null;
    this.terrainMasks.land = null;
    this.terrainMasks.water = null;
    this.strokeEndedSubscription?.unsubscribe();
    this.strokeEndedSubscription = null;
    this.coastlineSchedule?.cancel();
    this.coastlineSchedule = null;
    this.coastlineLayer = null;
    this.coastline = null;
    this.paperLook = null;
    this.grainPattern = null;
    this.grainPatternTheme = null;
    this.offscreen = null;
    this.ctx = null;
    this.imageData = null;
    this.image = null;
    this.layer = null;
    this.itemLayer = null;
    for (const id of Object.keys(this.itemGroups) as ItemGroupId[]) this.itemGroups[id] = null;
    this.overlayLayer = null;
    this.stage?.destroy();
    this.stage = null;
  }
}
