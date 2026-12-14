import { Injectable, InjectionToken, assertInInjectionContext, computed, inject, signal, type Signal, type WritableSignal } from '@angular/core';
import { copyLegend, createLegend, legendValidationError, LEGEND_DEFAULT_COLUMNS, LEGEND_DEFAULT_TITLE_SIZE, LEGEND_DEFAULT_ENTRY_SIZE, type MapLegend, type LegendEdit, type LegendEditResult } from '../map/map-legend';
import { layoutLegend, type LegendTextMeasure } from '../map/legend-layout';
import { LEGEND_TEXT_MEASURE } from './legend-text-measure';
import { FreehandPathSamples, type PathWobble } from '../map/freehand-path';
import { builtInShade, copyBiomeLooks, isBiomeColor, isBiomeShade, shadeColor, isPaintableBiome, isTextureBiome, projectBiomeLook, setProjectBiomeLooks, type BiomeLook, type BiomeLookEdit } from '../map/biome-looks';
import { mapThemePalette } from '../map/themes';
import { createPrng } from '../map/prng';
import { readAtlasGeneration } from '../map/atlas-themes';
import { randomisePlacedSymbol, type SymbolRandomisation, type SymbolPlacementShade } from '../map/symbol-placement';
import { parseNumericInput } from '../map/numeric-input';
import { ScatterRandomCursor, SymbolScatterStroke, type SymbolScatterSettings } from '../map/symbol-scatter';
import { randomSeed } from './seed-source';
import { defersStrokeCoastline } from './coastline-schedule';
import type { DesktopDocumentState } from './desktop-bridge';
import { isMapDimension, type MapSize } from '../map/map-size';
import { Observable, Subject } from 'rxjs';
import { DEFAULT_BRUSH_RADIUS, normalizeBrushRadius, rasterizeSegment, type Brush, type BrushShape } from '../map/brush';
import { TerrainCode } from '../map/catalog';
import { prepareBucketFill } from '../map/bucket-fill';
import {
  ZOOM_STEP,
  fitView,
  formatMapCoordinates,
  mapToCellIndex,
  zoomAt,
  type Point,
  type ViewTransform,
} from '../map/coordinates';
import {
  DEFAULT_DECORATE,
  DEFAULT_LAND_AMOUNT,
  DEFAULT_LANDMASS_STYLE,
  DEFAULT_WORLD_MOUNTAINS,
  DEFAULT_WORLD_MOUNTAIN_PASSES,
  DEFAULT_WORLD_RIVERS,
  DEFAULT_WORLD_SETTLEMENTS,
  DEFAULT_WORLD_SETTLEMENT_STYLE,
  DEFAULT_WORLD_ROADS,
  DEFAULT_WORLD_NAME_SETTLEMENTS,
  isSettlementDensity,
  isSettlementStyle,
  isRoads,
  type SettlementDensity,
  type SettlementStyle,
  type Roads,
  type GenerationOptions,
  isRivers,
  type Rivers,
  DEFAULT_LAKES,
  isLakes,
  type Lakes,
  isSeaCoverage,
  type SeaCoverage,
  isCoastBrushChoice,
  type CoastBrushChoice,
  isGenerationGenerator,
  isMountains,
  isMountainPasses,
  isCoastline,
  isLandmassStyle,
  isMountainStyle,
  isCliffs,
  isWildsAmount,
  isTreeStyle,
  isResourceAmount,
  isResourcePlacement,
  isCrestsChoice,
  crestsModeOf,
  DEFAULT_DIALOG_RESOURCE_PLACEMENT,
  DEFAULT_DIALOG_CLIFFS,
  DEFAULT_DIALOG_WILDS,
  DEFAULT_DIALOG_TREE_STYLE,
  DEFAULT_DIALOG_SEA_CREATURES,
  DEFAULT_DIALOG_SYMBOLS_3D,
  DEFAULT_DIALOG_RESOURCES,
  DEFAULT_DIALOG_CRESTS,
  normalizeLandAmount,
  validateGenerationOptions,
  type LandmassStyle,
  type MountainStyle,
  type Cliffs,
  type WildsAmount,
  type TreeStyle,
  type ResourceAmount,
  type ResourcePlacement,
  type CrestsChoice,
  type GenerationGenerator,
  type Mountains,
  type MountainPasses,
  type Coastline,
} from '../map/generation-options';
import {
  MAP_GENERATOR_VERSION,
  copyGenerationOptions,
  copyGenerationProvenance,
  sameGenerationProvenance,
  type GenerationProvenance,
} from '../map/generation-provenance';
import {
  TEMPERATE_SHARES,
  isClimatePreset,
  isClimateAreaCount,
  CLIMATE_SHARE_KEYS,
  type ClimatePreset,
  type ClimateAreaCount,
  type ClimateShares,
} from '../map/world-climate-options';
import {
  findProjectAsset,
  iconLimitProblem,
  isAssetId,
  nextIconId,
  projectAssets,
  removeProjectAsset,
  type IconData,
  type MapAsset,
} from '../map/assets';
import {
  DEFAULT_EXPORT_FORMAT,
  DEFAULT_EXPORT_QUALITY,
  DEFAULT_EXPORT_SCALE,
  isExportScale,
  normalizeExportQuality,
} from '../map/export-options';
import { isExportDialogFormat, type ExportDialogFormat } from '../map/export-format-choices';
import {
  DEFAULT_EXPORT_LAYOUT,
  DEFAULT_EXPORT_TILE_SIZE,
  isExportLayout,
  isExportTileSize,
  type ExportLayout,
  type ExportTileSize,
  type TiledExportScale,
} from '../map/export-tile-choices';
import { applyPatch, StrokeRecorder } from '../map/history';
import { hitTestLabel } from '../map/label-geometry';
import {
  DEFAULT_LABEL_COLOR,
  DEFAULT_LABEL_CURVE,
  DEFAULT_LABEL_FONT,
  DEFAULT_LABEL_HALO,
  DEFAULT_LABEL_LETTER_SPACING,
  DEFAULT_LABEL_SIZE,
  MAX_LABELS,
  copyPlacedLabel,
  effectiveLabelBackground,
  isLabelBackground,
  isLabelColor,
  isLabelFont,
  labelCurve,
  labelFontEntry,
  normalizeLabelCurve,
  normalizeLabelLetterSpacing,
  normalizeLabelSize,
  normalizeLabelText,
  type LabelColor,
  type LabelBackground,
  type LabelFont,
  type PlacedLabel,
} from '../map/labels';
import {
  compassLayout,
  isBorderFrameShape,
  isBorderFrameStyle,
  isCompassStyle,
  isFrameCornerDepth,
  normalizeBorderColor,
  projectBorderFrame,
  projectCompassRose,
  projectFrameLayout,
  setProjectBorderFrame,
  setProjectCompassRose,
  type BorderFrameStyle,
  type BorderColorKey,
  type BorderFrameOptions,
  type CompassStyle,
} from '../map/map-decorations';
import { formatMeasurement, measureLength, normalizeMapScale, projectMapScale, projectScaleBar, setProjectMapScale, setProjectScaleBar, type MapScale, type MeasurementMark } from '../map/map-scale';
import { normalizeMapGrid, projectGrid, setProjectGrid, type MapGrid } from '../map/map-grid';
import {
  isWaterColor,
  isWaterTextureVariant,
  normalizeWaterTextures,
  projectWaterColors,
  projectWaterTextureRandomise,
  projectWaterTextures,
  setProjectWaterColors,
  setProjectWaterTextureRandomise,
  setProjectWaterTextures,
  withWaterColor,
  withWaterTexture,
  withWaterTextureRandomise,
  type WaterColors,
  type WaterTextureRandomise,
  type WaterTextures,
  type WaterTextureTerrain,
  type WaterTextureVariant,
} from '../map/water-textures';
import {
  isMapLayer,
  mapLayerEntry,
  projectHiddenLayers,
  projectLockedLayers,
  setProjectLayerHidden,
  setProjectLayerLocked,
  type MapLayer,
} from '../map/layers';
import {
  generationBlockingLayers,
  generationIntent,
  type GenerationLockRequest,
  generationLockedMessage,
  isCellPaintAllowed,
  terrainLocks,
} from '../map/layer-locks';
import { moveLayerInOrder, projectLayerOrder, setProjectLayerOrder, type ItemLayer } from '../map/layer-order';
import { createMapProject, projectDescription, setProjectDescription, projectSoftCoast, setProjectSoftCoast, projectSoftCoastStyle, setProjectSoftCoastStyle, isSoftCoastMultiplier, isCoastColor, projectCoastlineColor, setProjectCoastlineColor, projectBiomeTextures, setProjectBiomeTextures, type CellRect, type MapProject } from '../map/map-project';
import { itemNotes, normalizeNoteName, normalizeNoteDescription, type PlaceNotes } from '../map/place-notes';
import { MAX_PROJECT_NAME_LENGTH } from '../map/project-file';
import { hitTestHandle, hitTestPath } from '../map/path-geometry';
import { hitTestRegion } from '../map/region-geometry';
import { regionAnchors } from '../map/region-anchors';
import {
  copyPlacedRegion, defaultRegionBorder, DEFAULT_REGION_COLOR, DEFAULT_REGION_KIND,
  DEFAULT_REGION_BORDER_WIDTH, DEFAULT_REGION_FILL_OPACITY, regionPaletteColor,
  isRegionCustomColor, isRegionBorderWidth, isRegionFillOpacity, type RegionStyle,
  isRegionKind, isRegionColor, isRegionBorderStyle, MAX_REGIONS, MAX_REGION_POINTS, MIN_REGION_POINTS,
  type PlacedRegion,
} from '../map/regions';
import { regionThemeBorderColor } from '../map/region-render';
import {
  DEFAULT_PATH_KIND,
  DEFAULT_PATH_WIDTH,
  MAX_PATHS,
  MAX_PATH_POINTS,
  MIN_PATH_POINTS,
  PATH_MIN_POINT_SPACING_PX,
  isPathKind,
  copyPlacedPath,
  defaultPathLineStyle,
  defaultPathWidth,
  isPathLineStyle,
  isPathColor,
  normalizePathWidth,
  pathKindHasLineStyle,
  pathEntry,
  type CliffSide,
  type PathKind,
  type PathLineStyle,
  type PlacedPath,
} from '../map/paths';
import { hasPlacedItems } from '../map/map-content';
import {
  isMapTexture,
  isTextureArea,
  projectTextures,
  projectTexture,
  removeProjectTexture,
  setProjectTexture,
  type ProjectTextures,
  type TextureArea,
} from '../map/textures';
import { isMapTheme, projectTheme, setProjectTheme, pathThemeColor, type MapTheme } from '../map/themes';
import {
  ProjectHistory,
  packCells,
  unpackCells,
  type GenerateRemovedItems,
  type HistoryEffect,
  type HistoryEntry,
} from '../map/project-history';
import {
  CUSTOM_SYMBOL_KIND,
  DEFAULT_SYMBOL_KIND,
  copyPlacedSymbol,
  DEFAULT_SYMBOL_SCALE,
  MAX_SYMBOLS,
  clampToMap,
  hitTestSymbol,
  isInsideMap,
  isSymbolKind,
  isSymbolShade,
  normalizeSymbolScale,
  symbolEntry,
  symbolUsesAsset,
  type PlacedSymbol,
  type SymbolKind,
} from '../map/symbols';
import { DEFAULT_RESOURCE_KIND, isResourceKind, symbolItemLayer, type ResourceKind, type SymbolItemLayer } from '../map/resources';
import { CREST_LABELS, DEFAULT_CREST_KIND, isCrestItem, isCrestKind, normalizeCrestOpacity, type CrestKind } from '../map/crests';
import type { PersonSkin } from '../map/person-skin';
import type { BeastSpecies } from '../map/beast-species';
import {
  DEFAULT_SYMBOL_ATTRIBUTES, SYMBOL_ATTRIBUTES, isSymbolAttributeValue, setSymbolAttributeField, symbolAttribute,
  type SymbolAttributeKey, type SymbolAttributeValues,
} from '../map/symbol-attributes';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import { labelFontMetrics } from './label-fonts';
import { viewForPlace, type PlaceTarget, type PlaceNavigationOutcome } from './place-navigation';
import { admitGenerationItems, checkGenerationResult, generationResultMatchesRequest, type CheckedGenerationResult } from './generation-result';
import { createDefaultGenerationClient } from './generation-worker-factory';
// ALL_TOOLS is looked up with find, never through an object index, so names such as 'toString' never match.
import { ALL_TOOLS, DEFAULT_TOOL_ID, TOOLS, toolLayer, toolLockLayers, toolSupportsBucket, type ToolDef, type ToolId } from './tools';
import { DEFAULT_WILDS_STYLE, WILDS_STYLES, isWildsStyle, type WildsMode, type WildsStyle, type WildsEffect } from '../map/wilds';

export type PaintMode = 'brush' | 'bucket';
export type SymbolPlacementMode = 'single' | 'scatter';

/** A Select symbol drag: the symbol index, the press point and the symbol centre at the press. */
interface SymbolDrag {
  index: number;
  start: Point;
  origin: Point;
}

/** A Select path drag: one control point or the whole path, with a deep copy of the path at the press. */
interface PathDrag {
  mode: 'point' | 'whole';
  index: number;
  pointIndex: number;
  start: Point;
  before: PlacedPath;
}

/** The path editing members of EditorStore (S4a2). */
export interface PathEditing {
  readonly pathLineStyle: Signal<PathLineStyle | undefined>;
  readonly pathColorMode: Signal<'theme' | 'custom'>;
  readonly pathColorValue: Signal<string>;
  setPathLineStyle(input: unknown): void;
  setPathColorMode(input: unknown): void;
  setPathColor(input: unknown): void;
  clickPathPreview(): PlacedPath | null;
  readonly freehandEnabled: Signal<boolean>;
  readonly pathWobble: Signal<PathWobble>;
  setFreehandEnabled(enabled: boolean): void;
  setPathWobble(input: unknown): void;
  freehandPathActive(): boolean;
  freehandPathPreview(): PlacedPath | null;
  /** The index of the river a stroke or draft continues while the combined preview replaces it on screen, or -1. */
  continuedPathIndex(): number;
  beginFreehandPath(mapPoint: Point, screenPoint: Point): boolean;
  extendFreehandPath(mapPoint: Point, screenPoint: Point): void;
  finishFreehandPath(mapPoint: Point, screenPoint: Point): boolean;
  cancelFreehandPath(): boolean;
  /** The open Draw path draft (a new array on every change), or null. */
  readonly draftPath: Signal<readonly Point[] | null>;
  addPathPoint(p: Point): void;
  finishPath(): boolean;
  cancelPath(): boolean;
  selectPathAt(p: Point): void;
  dragPath(p: Point): void;
  endPathDrag(): void;
  erasePathAt(p: Point): void;
  deleteSelectedPath(): boolean;
  selectPathKind(kind: unknown): void;
  setPathWidth(input: unknown): void;
  readonly activePathKind: Signal<PathKind>;
  readonly pathWidth: Signal<number>;
  /** Index into project.paths of the selected path, or -1 for none. */
  readonly selectedPathIndex: Signal<number>;
  /** Emits after every path, draft, path-style or path-selection change. */
  readonly pathsChanged: Observable<void>;
}

/** Label change streams. */
export interface LabelStreams {
  /** Emits after every label edit, each drag step, a label-selection change and undo or redo of a label entry. */
  readonly labelsChanged: Observable<void>;
}

/** The label editing members of EditorStore (S4b2a; the UI binds to them in S4b2b). */
export interface LabelEditing extends LabelStreams {
  /** The text and style for the next Add label; selecting a label loads its values here. */
  readonly labelText: Signal<string>;
  readonly labelSize: Signal<number>;
  readonly labelFont: Signal<LabelFont>;
  readonly labelBold: Signal<boolean>;
  readonly labelItalic: Signal<boolean>;
  readonly labelColor: Signal<LabelColor>;
  readonly labelHalo: Signal<boolean>;
  readonly labelBackground: Signal<LabelBackground>;
  readonly labelBannersAllowed: Signal<boolean>;
  readonly labelLetterSpacing: Signal<number>;
  /** Index into project.labels of the selected label, or -1 for none. */
  readonly selectedLabelIndex: Signal<number>;
  /** Why the last Add label press placed nothing, or ''. */
  readonly labelMessage: Signal<string>;
  placeLabel(p: Point): void;
  selectLabelAt(p: Point): void;
  dragLabel(p: Point): void;
  endLabelDrag(): void;
  eraseLabelAt(p: Point): void;
  deleteSelectedLabel(): boolean;
  setLabelText(input: unknown): void;
  setLabelSize(input: unknown): void;
  setLabelFont(input: unknown): void;
  setLabelBold(input: unknown): void;
  setLabelItalic(input: unknown): void;
  setLabelColor(input: unknown): void;
  setLabelHalo(input: unknown): void;
  setLabelBackground(input: unknown): void;
  setLabelLetterSpacing(input: unknown): void;
}

/** The label curve members of EditorStore (C1). */
export interface LabelCurveEditing {
  /** The curve for the next Add label, in whole degrees; selecting a label loads its curve here. */
  readonly labelCurve: Signal<number>;
  /** Sets the next-label curve, or edits the selected label's curve as one undo step. */
  setLabelCurve(input: unknown): void;
}

/** How a generateMap call ended. */
export type GenerationOutcome = 'applied' | 'invalid' | 'busy' | 'failed' | 'stale' | 'locked';

/** The landmass generation members of EditorStore (S5a2; the S5b Generate dialog binds to them). */
export interface MapGeneration {
  /** True while a generation request for the current project is pending. */
  readonly generating: Signal<boolean>;
  /** Why the last generation was not (fully) applied, or ''. */
  readonly generationMessage: Signal<string>;
  /** Generates a landmass in the worker and applies it as one undo step. Never rejects. */
  generateMap(options: unknown): Promise<GenerationOutcome>;
  /** Uses client for later generations; null restores the default, lazily created worker client. */
  setGenerationClient(client: GenerationClient | null): void;
}

/** The Export dialog state of EditorStore (P1 EXPORT X1). The choices are never saved in the project file. */
export interface ExportDialogState {
  /** True while the Export dialog is open; the editor shortcuts and the canvas ignore input then. */
  readonly exportDialogOpen: Signal<boolean>;
  /** Opens the dialog (idempotent); ignored while the Generate dialog is open. */
  openExportDialog(): void;
  closeExportDialog(): void;
  /** The remembered choices, kept across Close, New and Open for the store's lifetime; not undo steps. */
  /** X3: 'svg' as well as the raster formats. */
  readonly exportFormat: Signal<ExportDialogFormat>;
  readonly exportQuality: Signal<number>;
  /** X2: 8 only after it was chosen in Tiles layout (a remembered 8 stands in Single image). */
  readonly exportScale: Signal<TiledExportScale>;
  /** Accepts only 'png', 'jpeg' or 'svg'. */
  setExportFormat(input: unknown): void;
  /** Commits through normalizeExportQuality(input, current). */
  setExportQuality(input: unknown): void;
  /** Accepts only the numbers 1, 2 and 4, and 8 while the layout is Tiles (X2). */
  setExportScale(input: unknown): void;
  /** True while either the Generate or the Export dialog is open. */
  readonly modalDialogOpen: Signal<boolean>;
}

/** The run state of an export started from the Export dialog (X1); it outlives the dialog. */
export interface ExportRunState {
  readonly exporting: Signal<boolean>;
  /** '' = no status yet; 'Exporting…' while running, then the final status of the last export. */
  readonly exportStatus: Signal<string>;
  /** Starts an export: false (and nothing changes) while one runs; otherwise exporting and 'Exporting…'. */
  beginExport(): boolean;
  /** Ends the running export with its final status. */
  finishExport(status: string): void;
}

/** The tiled export choices of the Export dialog (P1 EXPORT X2); remembered like the X1 choices, never saved. */
export interface ExportTileChoice {
  readonly exportLayout: Signal<ExportLayout>;
  readonly exportTileSize: Signal<ExportTileSize>;
  /** Accepts only 'single' and 'tiles'; a remembered 8x stays when the layout goes back to 'single'. */
  setExportLayout(input: unknown): void;
  /** Accepts only 2048 and 4096. */
  setExportTileSize(input: unknown): void;
}

/** The run state of a tiled export (X2): progress and cancel, on top of ExportRunState. */
export interface ExportTileRunState {
  /** True while the running export is a tiled one. */
  readonly exportTiled: Signal<boolean>;
  /** True once Cancel was pressed for the running tiled export. */
  readonly exportCancelRequested: Signal<boolean>;
  /** Like beginExport, for a tiled export. */
  beginTiledExport(): boolean;
  /** 'Exporting tile k of N…', only while a tiled export runs and no cancel was requested. */
  reportExportProgress(tile: number, count: number): void;
  /** True only for a running tiled export not yet cancelled; the status becomes 'Cancelling…'. */
  requestExportCancel(): boolean;
}

/** The Generate dialog state of EditorStore (S5b). */
export interface GenerateDialogState {
  /** True while the Generate dialog is open; the editor shortcuts and the canvas ignore input then. */
  readonly generateDialogOpen: Signal<boolean>;
  /** Opens the dialog (idempotent) and clears the success flag. */
  openGenerateDialog(): void;
  closeGenerateDialog(): void;
  /** The remembered dialog controls, kept across New, Open and reopening for the store's lifetime. */
  readonly generationStyle: Signal<LandmassStyle>;
  readonly generationMountainStyle: Signal<MountainStyle>;
  readonly generationGenerator: Signal<GenerationGenerator>;
  readonly generationMountains: Signal<Mountains>;
  readonly generationMountainPasses: Signal<MountainPasses>;
  readonly generationCoastline: Signal<Coastline>;
  readonly generationRivers: Signal<Rivers>;
  readonly generationLakes: Signal<Lakes>;
  readonly generationSettlements: Signal<SettlementDensity>;
  readonly generationSettlementStyle: Signal<SettlementStyle>;
  readonly generationRoads: Signal<Roads>;
  readonly generationNameSettlements: Signal<boolean>;
  readonly generationClimatePreset: Signal<ClimatePreset>;
  readonly generationDesertAreas: Signal<ClimateAreaCount>;
  readonly generationSwampAreas: Signal<ClimateAreaCount>;
  readonly generationColdNorth: Signal<boolean>;
  readonly generationCustomShares: Signal<ClimateShares>;
  readonly generationLandAmount: Signal<number>;
  readonly generationDecorate: Signal<boolean>;
  readonly generationMirrorDecorations: Signal<boolean>;
  readonly generationTerrainRelief: Signal<boolean>;
  /** The Extras controls (Cliffs, Wilds, Tree style, Sea creatures). */
  readonly generationCliffs: Signal<Cliffs>;
  readonly generationWilds: Signal<WildsAmount>;
  readonly generationTreeStyle: Signal<TreeStyle>;
  readonly generationSeaCreatures: Signal<boolean>;
  readonly generationSymbols3d: Signal<boolean>;
  /** The Extras Resources control (Resources layer badges on matching terrain). */
  readonly generationResources: Signal<ResourceAmount>;
  /** The Extras Resource placement control (whole map or near settlements). */
  readonly generationResourcePlacement: Signal<ResourcePlacement>;
  /** The Extras Crests control: off, by the largest settlements of a World map, or per region/landmass. */
  readonly generationCrests: Signal<CrestsChoice>;
  /** Accepts only a catalog style id. */
  setGenerationStyle(input: unknown): void;
  setGenerationMountainStyle(input: unknown): void;
  setGenerationGenerator(input: unknown): void;
  setGenerationMountains(input: unknown): void;
  setGenerationMountainPasses(input: unknown): void;
  setGenerationCoastline(input: unknown): void;
  setGenerationRivers(input: unknown): void;
  setGenerationLakes(input: unknown): void;
  setGenerationSettlements(input: unknown): void;
  setGenerationSettlementStyle(input: unknown): void;
  setGenerationRoads(input: unknown): void;
  setGenerationNameSettlements(input: unknown): void;
  setGenerationClimatePreset(input: unknown): void;
  setGenerationDesertAreas(input: unknown): void;
  setGenerationSwampAreas(input: unknown): void;
  setGenerationColdNorth(input: unknown): void;
  setGenerationCustomShare(key: keyof ClimateShares, input: unknown): void;
  /** Commits through normalizeLandAmount(input, current). */
  setGenerationLandAmount(input: unknown): void;
  /** Accepts only a boolean. */
  setGenerationDecorate(input: unknown): void;
  setGenerationTerrainRelief(input: unknown): void;
  setGenerationCliffs(input: unknown): void;
  setGenerationWilds(input: unknown): void;
  setGenerationTreeStyle(input: unknown): void;
  /** Accepts only a boolean. */
  setGenerationSeaCreatures(input: unknown): void;
  setGenerationSymbols3d(input: unknown): void;
  setGenerationResources(input: unknown): void;
  setGenerationResourcePlacement(input: unknown): void;
  /** Accepts 'off', 'cities' or 'regions' (and legacy booleans: true is 'cities', false 'off'). */
  setGenerationCrests(input: unknown): void;
  /**
   * Sets every remembered control from validated options (a preset or a map's provenance); Classic
   * options leave the World-only controls as they are. The seed and the map size are not
   * remembered controls. Returns false, changing nothing, for invalid options.
   */
  applyGenerationOptions(options: unknown): boolean;
  /** The current project's generation provenance, or null when it has none. */
  readonly generationProvenance: Signal<GenerationProvenance | null>;
  /** True exactly when the top undo step is a generation started from the dialog (owner S5b Q5). */
  readonly dialogGenerationOnTop: Signal<boolean>;
  /** True after a dialog request resolved 'applied'; cleared when a request starts, on open and on New/Open. */
  readonly dialogGenerationApplied: Signal<boolean>;
  /** Same-size results are edits; different dimensions install a fresh document only on success. */
  generateMapFromDialog(options: unknown, keepExisting?: boolean, size?: MapSize): Promise<GenerationOutcome>;
}

/** The Generate dialog's 'Keep existing symbols, paths and labels' choice (S5d). */
export interface GenerateKeepChoice {
  /** The remembered checkbox value, false by default and kept for the store's lifetime (never saved). */
  readonly generationKeepExisting: Signal<boolean>;
  /** Accepts only a boolean. */
  setGenerationKeepExisting(input: unknown): void;
  /**
   * Like generateMap, but an applied entry sets dialogGenerationOnTop. Only keepExisting exactly
   * false removes every symbol, path and label in the same undo step; omitted or any other value
   * keeps them. The generationKeepExisting signal is not read here: the dialog passes its value.
   */
  generateMapFromDialog(options: unknown, keepExisting?: boolean, size?: MapSize): Promise<GenerationOutcome>;
  /** True exactly when the top undo step is a dialog generation applied with keepExisting === false. */
  readonly dialogGenerationClearedOnTop: Signal<boolean>;
}

/** The map theme of the current project (P1 THEME T1). A theme change is not an undo step. */
export interface ThemeChoice {
  /** The current project's theme; New gives 'coloured' and Open the file's theme. */
  readonly theme: Signal<MapTheme>;
  /**
   * Switches the project to a valid theme id that differs from the current one, then emits
   * themeChanged once and returns true. Any other input returns false without change. Never throws.
   */
  setTheme(input: unknown): boolean;
  /** Emits after a successful setTheme, once the state reflects it. New and Open emit only projectReplaced. */
  readonly themeChanged: Observable<MapTheme>;
}

/**
 * The map decorations of the current project (P1 THEME T3): the border frame and the compass rose.
 * Not to be confused with the generator's decorations (auto-placed symbols). A toggle is not an undo step.
 */
export interface MapDecorationsChoice {
  /** settings.borderFrame of the current project; New gives false and Open the file's value. */
  readonly borderFrame: Signal<boolean>;
  readonly borderFrameStyle: Signal<BorderFrameStyle>;
  readonly borderFrameOptions: Signal<BorderFrameOptions>;
  setBorderFrameStyle(input: unknown): void;
  setBorderFrameShape(input: unknown): void;
  setBorderFrameCornerDepth(input: unknown): void;
  setBorderFrameColor(key: BorderColorKey, input: unknown): void;
  /** settings.compassRose of the current project; New gives false and Open the file's value. */
  readonly compassRose: Signal<boolean>;
  /**
   * Accepts only a boolean that differs from the current value: updates the project settings and the
   * signal, emits decorationsChanged once and returns true. Any other input returns false. Never throws.
   */
  setBorderFrame(input: unknown): boolean;
  /** As setBorderFrame, for the compass rose. */
  setCompassRose(input: unknown): boolean;
  /**
   * settings.waterTextures of the current project: the variant of each textured area (sea, lakes), set
   * per area from the Sea and Water brush Properties; null while neither area is textured.
   */
  readonly waterTextures: Signal<WaterTextures | null>;
  /**
   * null turns the water textures off; { sea?, water? } with at least one valid variant sets them.
   * Returns true when the project changed (and emits decorationsChanged once); invalid input returns
   * false. Never throws.
   */
  setWaterTextures(input: unknown): boolean;
  /**
   * Sets the variant of one water area (sea or lakes), or removes it for null, leaving the other area
   * as it is; the settings key goes when neither remains. Same result and events as setWaterTextures.
   */
  setWaterTexture(terrain: WaterTextureTerrain, variant: WaterTextureVariant | null): boolean;
  /**
   * settings.waterColors of the current project: the custom Sea and Water (lake) colours, set per area
   * from the Sea and Water brush Properties; null while both use the theme colours.
   */
  readonly waterColors: Signal<WaterColors | null>;
  /**
   * Sets the custom colour ('#rrggbb') of one water area, or removes it for null so the theme colour is
   * used again; the settings key goes when neither remains. Returns true when the project changed (and
   * emits decorationsChanged once); invalid input returns false. Not an undo step. Never throws.
   */
  setWaterColor(terrain: WaterTextureTerrain, color: string | null): boolean;
  /**
   * settings.waterTextureRandomise of the current project: which water areas draw their texture
   * randomised (without a visible repeat); null while neither does.
   */
  readonly waterTextureRandomise: Signal<WaterTextureRandomise | null>;
  /**
   * Switches the randomised texture of one water area on or off. An undo step; returns true when the
   * project changed (and emits decorationsChanged once). Invalid input, or a call while generating or
   * during a stroke, returns false. Never throws.
   */
  setWaterTextureRandomise(terrain: WaterTextureTerrain, enabled: boolean): boolean;
  /** Emits after an accepted setter call, once the state reflects it. New and Open emit only projectReplaced. */
  readonly decorationsChanged: Observable<void>;
}

/**
 * The map scale, the scale bar and the grid of the current project, and the Measure tool's transient
 * measurement. A change of scale, scale bar or grid marks the document dirty but is not an undo step;
 * measuring never changes the document.
 */
export interface MapScaleGridChoice {
  /** settings.mapScale of the current project, or null; New gives null and Open the file's value. */
  readonly mapScale: Signal<MapScale | null>;
  /** settings.scaleBar of the current project; always false without a scale. */
  readonly scaleBar: Signal<boolean>;
  /** settings.grid of the current project, or null. */
  readonly grid: Signal<MapGrid | null>;
  /**
   * null clears the scale (and the scale bar); a { distance, unit } with a distance of 0.001 to
   * 1 000 000 and a unit of 1 to 16 characters after trimming sets it. Returns true when the project
   * changed; invalid input returns false without change. Never throws.
   */
  setMapScale(input: unknown): boolean;
  /** Accepts a boolean that differs from the current value; true needs a scale. */
  setScaleBar(input: unknown): boolean;
  /** null removes the grid; { shape, size } sets it with the size rounded and clamped to 16..1024. */
  setGrid(input: unknown): boolean;
  /** Emits after an accepted scale, scale bar or grid change. New and Open emit only projectReplaced. */
  readonly scaleGridChanged: Observable<void>;
  /** The current measurement (start, end and its text), or null. */
  readonly measurement: Signal<MeasurementMark | null>;
  /** Emits after every change of the measurement, once the signal reflects it. */
  readonly measurementChanged: Observable<void>;
  /** Starts a new measurement at a map point under the Measure tool; anything else is ignored. */
  beginMeasure(point: unknown): boolean;
  /** Moves the end of the measurement being dragged. */
  extendMeasure(point: unknown): void;
  /** Ends the drag; the measurement stays shown. */
  endMeasure(): void;
  /** Removes the measurement; true when there was one. */
  clearMeasurement(): boolean;
}

/**
 * The imported icons of the current project and the active palette choice (A1). Importing is not an
 * undo step, and undo and redo never add or remove icons.
 */
export interface IconChoice {
  /** A fresh copy of project.assets after every change; [] without icons. */
  readonly icons: Signal<readonly MapAsset[]>;
  /** The id of the active Custom palette choice, or null while a built-in kind is the choice. */
  readonly activeIconId: Signal<string | null>;
  /** Makes an icon of the project the active choice; anything else is ignored. No history step. */
  selectIcon(id: unknown): void;
  /**
   * Appends the icons to the project, which must still be the current one, as {id, name, data} with
   * fresh 'icon-<n>' ids, and makes the first one active (in the Crests picker for target 'crest'). All
   * or nothing: returns [] and changes nothing when the project was replaced or the icons would pass the
   * count or total-size limit.
   */
  addIcons(project: MapProject, icons: readonly (IconData & { readonly id?: string })[], target?: 'symbol' | 'crest'): readonly MapAsset[];
}

/** Whether the active palette choice can be removed: no icon is active, it is in use, or it is removable. */
export type IconRemovalState = 'no-icon' | 'in-use' | 'removable';

/**
 * Removing an imported icon that is not in use (A1 T14). An icon is in use while a placed symbol or
 * any undo or redo step refers to it. Removing is not an undo step.
 */
export interface IconRemoval {
  readonly activeIconRemoval: Signal<IconRemovalState>;
  /** True only for an icon of the project that a placed symbol or an undo or redo step refers to. */
  isIconInUse(id: unknown): boolean;
  /** Removes an icon of the project that is not in use and returns true; anything else returns false. */
  removeIcon(id: unknown): boolean;
}

/**
 * Imported textures (A2): at most one PNG texture per area, kept in project.textures. Setting and
 * removing a texture is not an undo step; undo and redo never change textures. New gives none and
 * Open the file's, silently (projectReplaced tells the canvas).
 */
export interface TextureChoice {
  /** A fresh copy of the project textures, keys land then sea; {} without textures. */
  readonly textures: Signal<ProjectTextures>;
  /** Sets the texture of an area of the current project; false, changing nothing, for anything else. */
  setTexture(project: MapProject, area: unknown, texture: unknown): boolean;
  /** Removes the texture of an area; false when the area has none or is not an area. */
  removeTexture(area: unknown): boolean;
  /** Emits the area after each set or removal. */
  readonly texturesChanged: Observable<TextureArea>;
}

/**
 * Layer visibility of the current project (P1 LAYERS L1): the Layers list's eye toggles. A toggle is
 * not an undo step and never touches the history. Items of a hidden layer cannot be selected, dragged,
 * erased or deleted; the tools that create items, the brushes and generation keep working.
 */
export interface LayerVisibility {
  /** The hidden layers of the current project, in the canonical order; New gives [] and Open the file's. */
  readonly hiddenLayers: Signal<readonly MapLayer[]>;
  /** True only for a known layer id that is hidden. Never throws. */
  isLayerHidden(layer: unknown): boolean;
  /**
   * Accepts only a known layer id and a boolean (true = shown) that differs from the current state:
   * hiding Symbols, Paths or Labels first ends that kind's drag like a release and clears its selection
   * (an open path draft is kept); then updates the project settings and the signal, emits layersChanged
   * once and returns true. Any other input returns false without change. Never throws.
   */
  setLayerVisible(layer: unknown, visible: unknown): boolean;
  /** Emits after an accepted setLayerVisible, once the state reflects it. New and Open emit only projectReplaced. */
  readonly layersChanged: Observable<void>;
}

/**
 * Layer locks of the current project (P1 LAYERS L2): the Layers list's lock toggles. A toggle is not an
 * undo step. While a layer is locked, its items cannot be placed, selected, dragged, erased, deleted or
 * edited, terrain and biome brushes leave the cells of a locked area alone, and Generate is blocked
 * while it would change a locked layer ('locked'). Undo, redo, New and Open ignore locks.
 */
export interface LayerLocking {
  /** The locked layers of the current project, in the canonical order; New gives [] and Open the file's. */
  readonly lockedLayers: Signal<readonly MapLayer[]>;
  /** True only for a known layer id that is locked. Never throws. */
  isLayerLocked(layer: unknown): boolean;
  /**
   * Accepts only a known layer id and a boolean that differs from the current state. Locking first ends
   * that kind's interactions: a symbol, path or label drag like a release and its selection; an open
   * path draft like finishPath; an open terrain stroke (Land or Water) like endStroke. Then it updates
   * the project settings and the signal, emits locksChanged once and returns true. Any other input
   * returns false without change. Never throws.
   */
  setLayerLocked(layer: unknown, locked: unknown): boolean;
  /** Emits after an accepted setLayerLocked, once the state reflects it. New and Open emit only projectReplaced. */
  readonly locksChanged: Observable<void>;
  /**
   * The locked layers that would block a dialog generation with these options and keep choice, in the
   * canonical order; [] for invalid options. Lets the Generate dialog skip its confirmation.
   */
  generationLockedLayers(options: unknown, keepExisting?: boolean): readonly MapLayer[];
}

/**
 * The item-layer order of the current project (P1 LAYERS L3): the Layers list's Move up and Move down
 * buttons. The order is the drawing order (top first = drawn last). A move is not an undo step and
 * changes only the drawing order: no drag, draft, stroke, selection, tool or status changes. Hidden and
 * locked layers can be moved. Hit-testing never depends on the order.
 */
export interface LayerOrdering {
  /** Labels, Symbols and Paths, top first; New gives the default and Open the file's order. */
  readonly layerOrder: Signal<readonly ItemLayer[]>;
  /**
   * Accepts only an item layer id and 'up' or 'down' that really move it: swaps it with its neighbour,
   * updates the project settings and the signal, emits layerOrderChanged once and returns true. Any
   * other input, and up at the top or down at the bottom, returns false without change. Never throws.
   */
  moveLayer(layer: unknown, direction: unknown): boolean;
  /** Emits after an accepted moveLayer, once the state reflects it. New and Open emit only projectReplaced. */
  readonly layerOrderChanged: Observable<void>;
}

/**
 * A problem the editor canvas reports to the menu-bar alert (P1 DEBT D2), for example a hidden-terrain
 * mask that could not be allocated. MapCanvas and the Toolbar are siblings, so the store carries it.
 */
export interface CanvasProblemReport {
  /** The latest reported problem; '' means none. New and Open clear it. */
  readonly canvasMessage: Signal<string>;
  /** Accepts only a non-blank string, which replaces the earlier message; anything else is ignored. */
  reportCanvasProblem(message: unknown): void;
}

/**
 * Clears the canvas problem shown in the menu-bar banner (P1 POLISH U1), used by its 'Dismiss message'
 * button, so that the same problem reported again is a change and shows again.
 */
export interface CanvasProblemDismissal {
  /** Sets canvasMessage to ''; touches nothing else (no history, settings, layers or events). */
  dismissCanvasProblem(): void;
}

/**
 * Whether a terrain stroke is open, and when one ended (P1 DEBT D3b). The canvas defers the coastline
 * rebuild of large grids to the stroke end.
 */
export interface StrokeActivity {
  /** True only while a stroke recorder exists; already true at the first region change of the stroke. */
  readonly strokeActive: Signal<boolean>;
  /** Emits once for each stroke that endStroke ends; New and Open drop a stroke without emitting. */
  readonly strokeEnded: Observable<void>;
}

/** A Select label drag: the label index, the press point and the label anchor at the press. */
interface LabelDrag {
  index: number;
  start: Point;
  origin: Point;
}

const DEFAULT_LABEL_TEXT = 'New label';
const LABEL_TEXT_MESSAGE = 'Label not placed: enter a label text first.';
const LABEL_LIMIT_MESSAGE = `Label not placed: the map already has ${String(MAX_LABELS)} labels.`;

const GENERATION_FAILED_MESSAGE = 'Map not generated: the generator failed.';
const GENERATION_INVALID_RESULT_MESSAGE = 'Map not generated: the generator returned an invalid result.';

/** Puts the original elements back into target in place, element by element (no large spread). */
function restoreArray<T>(target: T[], original: readonly T[]): void {
  target.length = 0;
  for (const item of original) target.push(item);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

type LabelStyle = Pick<
  PlacedLabel,
  'size' | 'font' | 'bold' | 'italic' | 'color' | 'halo' | 'letterSpacing' | 'curve' | 'background'
>;

function copyPoints(points: readonly Point[]): Point[] {
  return points.map((q) => ({ x: q.x, y: q.y }));
}

function copyPath(p: PlacedPath): PlacedPath {
  return copyPlacedPath(p);
}

/** A river a stroke started on an end of: the stroke's points join it instead of forming a new river. */
interface RiverContinuation {
  index: number;
  /** The river as it was when the stroke started; a stroke whose river changed meanwhile adds a new river. */
  path: PlacedPath;
  end: 'mouth' | 'source';
}

/**
 * Joins a stroke (its first point snapped onto the river's end) to the continued river, evenly thinned to fit
 * MAX_PATH_POINTS; null when no point fits or none lies beyond minSpacing of the end.
 */
function continuedRiverPoints(continuation: RiverContinuation, stroke: readonly Point[], minSpacing: number): Point[] | null {
  const existing = copyPoints(continuation.path.points);
  const end = continuation.end === 'mouth' ? existing[existing.length - 1] : existing[0];
  let first = 1;
  while (first < stroke.length && Math.hypot(stroke[first].x - end.x, stroke[first].y - end.y) <= minSpacing) first++;
  let added = copyPoints(stroke.slice(first));
  const budget = MAX_PATH_POINTS - existing.length;
  if (added.length === 0 || budget < 1) return null;
  if (added.length > budget) {
    const source = added;
    added = Array.from({ length: budget }, (_, i) => source[Math.round(((i + 1) * source.length) / budget) - 1]);
  }
  return continuation.end === 'mouth' ? [...existing, ...added] : [...added.reverse(), ...existing];
}

function samePoints(a: readonly Point[], b: readonly Point[]): boolean {
  return a.length === b.length && a.every((q, i) => q.x === b[i].x && q.y === b[i].y);
}

function isFinitePoint(p: Point | null | undefined): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

export interface MapDetailsChoice {
  readonly mapDetailsOpen: Signal<boolean>;
  readonly mapTitle: Signal<string>;
  readonly mapDescription: Signal<string>;
  readonly detailsChanged: Observable<void>;
  openMapDetails(): void;
  closeMapDetails(): void;
  setMapTitle(input: unknown): void;
  setMapDescription(input: unknown): void;
}

export interface DetailDialogState {
  readonly detailDialogOpen: Signal<boolean>;
  openDetailDialog(): void;
  closeDetailDialog(): void;
  detailViewport(): { width: number; height: number };
}

export interface ItemNotes {
  readonly selectedItemNotes: Signal<PlaceNotes | null>;
  readonly notesChanged: Observable<void>;
  setSelectedItemName(input: unknown): void;
  setSelectedItemDescription(input: unknown): void;
}

export interface PlaceNavigation {
  readonly selectedItemNotesReadOnly: Signal<boolean>;
  readonly placesRevision: Signal<number>;
  goToPlace(target: PlaceTarget): PlaceNavigationOutcome;
}

export interface RegionEditing {
  readonly draftRegion: Signal<readonly Point[] | null>;
  readonly drawRegionStyle: Signal<Readonly<RegionStyle>>;
  readonly draftRegionPreview: Signal<PlacedRegion | null>;
  readonly selectedRegionIndex: Signal<number>;
  readonly selectedRegion: Signal<PlacedRegion | null>;
  readonly regionDragPreview: Signal<PlacedRegion | null>;
  readonly regionsChanged: Observable<void>;
  readonly regionMessage: Signal<string>;
  addRegionPoint(point: Point): void;
  finishRegion(): boolean;
  cancelRegion(): boolean;
  selectRegionAt(point: Point): void;
  dragRegionPoint(point: Point): void;
  endRegionDrag(): void;
  deleteSelectedRegion(): boolean;
  setRegionKind(input: unknown): boolean;
  setRegionColor(input: unknown): boolean;
  setRegionBorderStyle(input: unknown): boolean;
  setRegionBorderColor(input: unknown): boolean;
  setRegionFillColor(input: unknown): boolean;
  setRegionBorderWidth(input: unknown): boolean;
  setRegionFillOpacity(input: unknown): boolean;
}

interface RegionDrag {
  index: number;
  pointIndex: number;
  start: Point;
  before: PlacedRegion;
}

export const SYMBOL_PLACEMENT_SEED_SOURCE = new InjectionToken<() => number>(
  'Symbol placement seed source',
  { providedIn: 'root', factory: () => randomSeed },
);

export const FREEHAND_PATH_SEED_SOURCE = new InjectionToken<() => number>(
  'Freehand path seed source', { providedIn: 'root', factory: () => randomSeed },
);

/** Editor state for one map. Also supports direct construction without an injector. */
@Injectable()
export class EditorStore
  implements PathEditing, LabelEditing, LabelCurveEditing, MapGeneration, GenerateDialogState, GenerateKeepChoice, ThemeChoice,
    MapDecorationsChoice, MapScaleGridChoice, IconChoice, IconRemoval, TextureChoice, LayerVisibility, LayerLocking,
    LayerOrdering, ExportDialogState, ExportRunState, ExportTileChoice, ExportTileRunState, CanvasProblemReport,
    CanvasProblemDismissal, StrokeActivity, MapDetailsChoice, ItemNotes, RegionEditing, PlaceNavigation, DetailDialogState,
    DesktopDocumentState
{
  private readonly legendTextMeasure = this.injectLegendTextMeasure();

  private injectLegendTextMeasure(): LegendTextMeasure | null {
    try {
      assertInInjectionContext(EditorStore);
    } catch {
      return null;
    }
    return inject(LEGEND_TEXT_MEASURE, { optional: true });
  }

  private fitLegend(legend: MapLegend, map: MapSize): void {
    if (!this.legendTextMeasure) return;
    const { x, y } = layoutLegend(legend, this.legendTextMeasure, map);
    legend.x = x;
    legend.y = y;
  }

  refitLegendAfterFontLoad(project: MapProject, font: LabelFont): void {
    if (this.project !== project || project.legend?.titleFont !== font) return;
    try {
      this.fitLegend(project.legend, project);
      this.publishLegend();
    } catch (error: unknown) {
      this.reportCanvasProblem(error instanceof Error ? error.message : 'The legend could not be measured.');
    }
  }

  private readonly placementSeedValue = this.seedSource(SYMBOL_PLACEMENT_SEED_SOURCE)();
  private readonly placementPrng = createPrng(this.placementSeedValue);
  private readonly scatterPrng = new ScatterRandomCursor(createPrng(this.placementSeedValue ^ 0x73636174).next);

  private seedSource(token: InjectionToken<() => number>): () => number {
    try {
      assertInInjectionContext(EditorStore);
    } catch {
      // Direct construction intentionally uses the default seed provider.
      return randomSeed;
    }
    return inject(token);
  }
  // A signal, so computed values such as coordinateText follow a replaced project.
  private readonly projectState = signal<MapProject>(createMapProject());
  private readonly legendState = signal<Readonly<MapLegend> | undefined>(undefined);
  readonly legend = this.legendState.asReadonly();
  private readonly legendEditingState = signal(false);
  readonly legendEditing = this.legendEditingState.asReadonly();
  private readonly legendSubject = new Subject<'edit-activated' | void>();
  readonly legendChanged = this.legendSubject.asObservable();

  setLegendEditing(active: boolean): void {
    const next = active && this.project.legend?.visible === true;
    if (this.legendEditingState() === next) return;
    this.legendEditingState.set(next);
    this.legendSubject.next(next ? 'edit-activated' : undefined);
  }

  applyLegendEdit(change: LegendEdit): LegendEditResult {
    const before = this.project.legend;
    if (!before && (change.type !== 'visibility' || !change.visible)) return { status: 'unchanged' };
    const after = before ? copyLegend(before) : createLegend(this.project);
    const indexOk = (index: number): boolean => Number.isInteger(index) && index >= 0 && index < after.entries.length;
    const rejected = (field: string, error: string): LegendEditResult => ({ status: 'rejected', field, error });
    switch (change.type) {
      case 'visibility': after.visible = change.visible; break;
      case 'style':
        if (change.style !== 'aged' && change.style !== 'torn' && change.style !== 'double-frame') return rejected('legend.style', 'Choose an existing legend style.');
        after.style = change.style; break;
      case 'title': after.title = change.title; break;
      case 'font':
        if (!isLabelFont(change.titleFont)) return rejected('legend.titleFont', 'Choose an existing label font.');
        after.titleFont = change.titleFont; break;
      case 'columns':
        if (change.columns === (after.columns ?? LEGEND_DEFAULT_COLUMNS)) return { status: 'unchanged' };
        after.columns = change.columns; break;
      case 'title-size':
        if (change.titleSize === (after.titleSize ?? LEGEND_DEFAULT_TITLE_SIZE)) return { status: 'unchanged' };
        after.titleSize = change.titleSize; break;
      case 'entry-size':
        if (change.entrySize === (after.entrySize ?? LEGEND_DEFAULT_ENTRY_SIZE)) return { status: 'unchanged' };
        after.entrySize = change.entrySize; break;
      case 'entry-add': after.entries.push({ ...change.entry }); break;
      case 'entry-replace':
        if (!indexOk(change.index)) return rejected('legend.entries', 'The legend entry no longer exists.');
        after.entries[change.index] = { ...change.entry }; break;
      case 'entry-remove':
        if (!indexOk(change.index)) return rejected('legend.entries', 'The legend entry no longer exists.');
        after.entries.splice(change.index, 1); break;
      case 'entry-move':
        if (!indexOk(change.from) || !indexOk(change.to)) return rejected('legend.entries', 'The legend entry no longer exists.');
        after.entries.splice(change.to, 0, after.entries.splice(change.from, 1)[0]); break;
      case 'position': after.x = change.x; after.y = change.y; break;
      case 'size': after.width = change.width; after.height = change.height; break;
    }
    const error = legendValidationError(after, this.project);
    if (error) return rejected(error.split(' ')[0], error);
    try {
      this.fitLegend(after, this.project);
    } catch (error: unknown) {
      return rejected('legend', error instanceof Error ? error.message : 'The legend could not be measured.');
    }
    if (before && JSON.stringify(before) === JSON.stringify(after)) return { status: 'unchanged' };
    this.project.legend = after;
    this.pushHistory({ type: 'legend-edit', before, after });
    this.syncHistory();
    this.publishLegend();
    return { status: 'changed' };
  }

  private publishLegend(): void {
    this.legendState.set(this.project.legend && copyLegend(this.project.legend));
    if (!this.project.legend?.visible) this.legendEditingState.set(false);
    this.legendSubject.next();
  }
  private readonly documentRevisionState = signal(0);
  readonly documentRevision = this.documentRevisionState.asReadonly();
  private readonly documentDirtyState = signal(false);
  readonly documentDirty = this.documentDirtyState.asReadonly();

  markDocumentSaved(revision: number): boolean {
    if (revision !== this.documentRevision()) return false;
    this.documentDirtyState.set(false);
    return true;
  }

  private documentChanged(): void {
    this.documentRevisionState.update((value) => value + 1);
    this.documentDirtyState.set(true);
  }

  private history = new ProjectHistory();
  private readonly metadataRevision = signal(0);
  private readonly placesRevisionState = signal(0);
  readonly placesRevision = this.placesRevisionState.asReadonly();
  private readonly detailsSubject = new Subject<void>();
  readonly detailsChanged = this.detailsSubject.asObservable();
  private readonly notesSubject = new Subject<void>();
  readonly notesChanged = this.notesSubject.asObservable();
  private readonly mapDetailsOpenState = signal(false);
  readonly mapDetailsOpen = this.mapDetailsOpenState.asReadonly();
  readonly mapTitle = computed(() => {
    this.metadataRevision();
    return this.project.settings.name;
  });
  readonly mapDescription = computed(() => {
    this.metadataRevision();
    return projectDescription(this.project);
  });
  readonly selectedItemNotes = computed(() => {
    this.metadataRevision();
    const target = this.selectedNoteTarget();
    return target ? itemNotes(target.item) : null;
  });
  readonly selectedItemNotesReadOnly = computed(() => {
    const selected = this.selectedNoteTarget();
    return selected !== null && this.isLayerLocked(
      selected.target === 'symbol' ? symbolItemLayer(selected.item as PlacedSymbol) : selected.target === 'label' ? 'labels' : 'regions',
    );
  });

  goToPlace(target: PlaceTarget): PlaceNavigationOutcome {
    if (this.modalDialogOpen()) return 'modal';
    if (this.draftPath() || this.draftRegion()) return 'draft';
    if (this.strokeActive() || this.scatterStrokeActive() || this.freehandPathActive() || this.symbolDrag || this.labelDrag || this.pathDrag || this.regionDrag) return 'busy';
    const index = target.kind === 'symbol' ? this.project.symbols.indexOf(target.item)
      : target.kind === 'label' ? this.project.labels.indexOf(target.item)
      : this.project.regions.indexOf(target.item);
    if (index < 0) return 'stale';
    this.viewState.set(viewForPlace(this.view(), {
      width: this.viewportWidth, height: this.viewportHeight,
    }, target));
    const layer = target.kind === 'symbol' ? symbolItemLayer(target.item) : target.kind === 'label' ? 'labels' : 'regions';
    if (this.isLayerHidden(layer)) return 'hidden';
    this.selectTool(target.kind === 'symbol' ? 'select-symbol' : target.kind === 'label' ? 'select-label' : 'select-region');
    if (target.kind === 'symbol') this.setSelection(index);
    else if (target.kind === 'label') {
      this.setLabelSelection(index);
      this.loadLabelControls(target.item);
    } else this.setRegionSelection(index);
    return 'selected';
  }

  openMapDetails(): void {
    if (this.modalDialogOpen()) return;
    this.prepareHistoryStep();
    this.mapDetailsOpenState.set(true);
  }

  closeMapDetails(): void {
    this.mapDetailsOpenState.set(false);
  }

  setMapTitle(input: unknown): void {
    if (typeof input !== 'string' || input.length > MAX_PROJECT_NAME_LENGTH) return;
    const text = normalizeNoteName(input);
    if (text !== null) this.applyDetailsEdit('title', text);
  }

  setMapDescription(input: unknown): void {
    const text = normalizeNoteDescription(input);
    if (text !== null) this.applyDetailsEdit('description', text);
  }

  setSelectedItemName(input: unknown): void {
    const text = normalizeNoteName(input);
    if (text !== null) this.applyNoteEdit('name', text);
  }

  setSelectedItemDescription(input: unknown): void {
    const text = normalizeNoteDescription(input);
    if (text !== null) this.applyNoteEdit('description', text);
  }

  private selectedNoteTarget(): { target: 'symbol' | 'label' | 'region'; index: number; item: PlaceNotes } | null {
    if (this.activeToolId() === 'select-region' && !this.isLayerHidden('regions')) {
      const index = this.selectedRegionIndex();
      const item = this.project.regions[index];
      if (item) return { target: 'region', index, item };
    }
    if (this.activeToolId() === 'select-symbol') {
      const index = this.selectedSymbolIndex();
      const item = this.project.symbols[index];
      if (item && !this.isLayerHidden(symbolItemLayer(item))) return { target: 'symbol', index, item };
    }
    if (this.activeToolId() === 'select-label' && !this.isLayerHidden('labels')) {
      const index = this.selectedLabelIndex();
      const item = this.project.labels[index];
      if (item) return { target: 'label', index, item };
    }
    return null;
  }

  private applyDetailsEdit(field: 'title' | 'description', after: string): void {
    const before = field === 'title' ? this.project.settings.name : projectDescription(this.project);
    if (before === after) return;
    if (field === 'title') this.project.settings.name = after;
    else setProjectDescription(this.project, after);
    this.pushHistory({ type: 'details-edit', field, before, after });
    this.applyEffect({ type: 'details' });
    this.syncHistory();
  }

  private applyNoteEdit(field: keyof PlaceNotes, after: string): void {
    let selected = this.selectedNoteTarget();
    if (!selected || this.selectedItemNotesReadOnly()) return;
    const before = selected.item[field] ?? '';
    if (before === after) return;
    if (selected.target === 'symbol') this.endSymbolDrag();
    else if (selected.target === 'label') this.endLabelDrag();
    else this.endRegionDrag();
    selected = this.selectedNoteTarget();
    if (!selected || this.selectedItemNotesReadOnly()) return;
    if (after === '') delete selected.item[field];
    else selected.item[field] = after;
    this.pushHistory({ type: 'note-edit', target: selected.target, index: selected.index, field, before, after });
    this.applyEffect({ type: 'notes' });
    this.syncHistory();
  }

  private readonly canvasMessageState = signal('');
  readonly canvasMessage: Signal<string> = this.canvasMessageState.asReadonly();

  reportCanvasProblem(message: unknown): void {
    // Never touches the hidden layers, the settings or the history (D2).
    if (typeof message === 'string' && message.trim() !== '') this.canvasMessageState.set(message);
  }

  dismissCanvasProblem(): void {
    // U1: only the message; the same text reported later is a signal change again.
    this.canvasMessageState.set('');
  }

  /** The current project. Replaced as a whole by newProject and loadProject. */
  get project(): MapProject {
    return this.projectState();
  }

  // Mirrors projectTheme(project), because settings is mutated in place by setTheme.
  private readonly themeState = signal<MapTheme>(projectTheme(this.projectState()));
  readonly theme: Signal<MapTheme> = this.themeState.asReadonly();
  private readonly themeSubject = new Subject<MapTheme>();
  readonly themeChanged: Observable<MapTheme> = this.themeSubject.asObservable();

  private readonly softCoastState = signal(projectSoftCoast(this.projectState()));
  readonly softCoast: Signal<boolean> = this.softCoastState.asReadonly();
  private readonly softCoastSubject = new Subject<boolean>();
  /** Emits the soft coast state on any change of the coast drawing: Soft coast, its style or a coast colour. */
  readonly softCoastChanged: Observable<boolean> = this.softCoastSubject.asObservable();
  // Remembered for the session while soft coast is off; only written to the project while it is on.
  private readonly softCoastStrengthState = signal(projectSoftCoastStyle(this.projectState()).strength);
  readonly softCoastStrength: Signal<number> = this.softCoastStrengthState.asReadonly();
  private readonly softCoastWidthState = signal(projectSoftCoastStyle(this.projectState()).width);
  readonly softCoastWidth: Signal<number> = this.softCoastWidthState.asReadonly();
  // The custom glow colours ('#rrggbb'), null for the theme colour; remembered like strength and width.
  private readonly softCoastLandColorState = signal<string | null>(projectSoftCoastStyle(this.projectState()).landColor ?? null);
  readonly softCoastLandColor: Signal<string | null> = this.softCoastLandColorState.asReadonly();
  private readonly softCoastWaterColorState = signal<string | null>(projectSoftCoastStyle(this.projectState()).waterColor ?? null);
  readonly softCoastWaterColor: Signal<string | null> = this.softCoastWaterColorState.asReadonly();
  /** The custom coastline edge colour ('#rrggbb'), null for the theme ink; independent of Soft coast. */
  private readonly coastlineColorState = signal<string | null>(projectCoastlineColor(this.projectState()));
  readonly coastlineColor: Signal<string | null> = this.coastlineColorState.asReadonly();

  private readonly biomeTexturesState = signal(projectBiomeTextures(this.projectState()));
  readonly biomeTextures: Signal<boolean> = this.biomeTexturesState.asReadonly();
  private readonly biomeTexturesSubject = new Subject<boolean>();
  readonly biomeTexturesChanged: Observable<boolean> = this.biomeTexturesSubject.asObservable();

  private readonly smoothBiomeTransitionsState = signal(this.project.settings.smoothBiomeTransitions === true);
  readonly smoothBiomeTransitions = this.smoothBiomeTransitionsState.asReadonly();
  private readonly smoothBiomeTransitionsSubject = new Subject<void>();
  readonly smoothBiomeTransitionsChanged = this.smoothBiomeTransitionsSubject.asObservable();

  private readonly biomeLooksState = signal(copyBiomeLooks(this.project.settings.biomeLooks));
  readonly biomeLooks = this.biomeLooksState.asReadonly();
  private readonly biomeLooksSubject = new Subject<void>();
  readonly biomeLooksChanged = this.biomeLooksSubject.asObservable();

  setBiomeLook(project: MapProject, biome: unknown, edit: BiomeLookEdit): boolean {
    if (project !== this.project || !isTextureBiome(biome) || this.generating() ||
        this.strokeActive() || this.scatterStrokeActive() || this.freehandPathActive()) return false;
    const before = projectBiomeLook(project, biome);
    const retained = before.png ? { png: before.png } : {};
    const preferences = {
      ...(before.builtInVariant ? { builtInVariant: before.builtInVariant } : {}),
      ...(before.randomiseTexture ? { randomiseTexture: true } : {}),
      ...(before.overrideLandTexture ? { overrideLandTexture: true as const } : {}),
      ...(before.shade ? { shade: before.shade } : {}),
      ...(before.textureColor ? { textureColor: before.textureColor } : {}),
    };
    let after: BiomeLook;
    switch (edit.type) {
      case 'select-built-in':
        if (![1, 2, 3].includes(edit.variant)) return false;
        after = { mode: 'built-in', ...retained, ...preferences, builtInVariant: edit.variant };
        break;
      case 'randomise':
        if (before.mode === 'manual' || typeof edit.enabled !== 'boolean') return false;
        after = { ...before, randomiseTexture: edit.enabled };
        break;
      case 'select':
        if (edit.mode === before.mode) return false;
        if (edit.mode === 'manual' && isPaintableBiome(biome)) {
          // A shaded Built-in look starts Manual at the shaded colour, so the map does not jump.
          const shade = builtInShade(biome, before), color = before.textureColor ?? mapThemePalette(this.theme()).biomeColors[biome];
          after = { mode: 'manual', color: shade ? shadeColor(color, shade) : color, ...retained, ...preferences };
        }
        else if (edit.mode === 'png' && isPaintableBiome(biome) && before.png) after = { mode: 'png', png: before.png, ...preferences };
        else if (edit.mode === 'built-in') after = { mode: 'built-in', ...retained, ...preferences };
        else return false;
        break;
      case 'color':
        if (before.mode !== 'manual' || !isBiomeColor(edit.color)) return false;
        after = { ...before, color: edit.color };
        break;
      case 'texture-color': {
        if (!isPaintableBiome(biome) || before.mode === 'manual' ||
            (edit.color !== null && !isBiomeColor(edit.color))) return false;
        const { textureColor: _previous, ...rest } = before;
        after = edit.color === null ? rest : { ...rest, textureColor: edit.color.toLowerCase() };
        break;
      }
      case 'install-png':
        if (!isPaintableBiome(biome) || !isMapTexture(edit.png)) return false;
        after = { mode: 'png', png: { ...edit.png }, ...preferences };
        break;
      case 'remove-png':
        if (!before.png) return false;
        after = before.mode === 'manual' ? { mode: 'manual', color: before.color, ...preferences } : { mode: 'built-in', ...preferences };
        break;
      case 'shade': {
        if (!isPaintableBiome(biome) || before.mode !== 'built-in' || (edit.shade !== 0 && !isBiomeShade(edit.shade))) return false;
        const { shade: _previous, ...rest } = before;
        after = edit.shade ? { ...rest, shade: edit.shade } : rest;
        break;
      }
      default: return false;
    }
    if (JSON.stringify(copyBiomeLooks({ [biome]: before })) === JSON.stringify(copyBiomeLooks({ [biome]: after }))) return false;
    if (isPaintableBiome(biome) && after.mode === 'built-in' &&
        (edit.type === 'select-built-in' || edit.type === 'select' ||
          (edit.type === 'randomise' && before.mode === 'built-in')))
      after = { ...after, overrideLandTexture: true };
    setProjectBiomeLooks(project, { ...project.settings.biomeLooks, [biome]: after });
    this.pushHistory({ type: 'biome-look', biome, before: copyBiomeLooks({ [biome]: before }), after: copyBiomeLooks({ [biome]: after }) });
    this.publishBiomeLooks();
    this.syncHistory();
    return true;
  }

  private publishGenerationProvenance(): void {
    const provenance = this.project.settings.generation;
    this.generationProvenanceState.set(provenance ? copyGenerationProvenance(provenance) : null);
  }

  private publishBiomeLooks(emit = true): void {
    this.biomeLooksState.set(copyBiomeLooks(this.project.settings.biomeLooks));
    if (emit) this.biomeLooksSubject.next();
  }

  setBiomeTextures(input: unknown): boolean {
    if (typeof input !== 'boolean' || input === this.biomeTexturesState()) return false;
    setProjectBiomeTextures(this.project, input);
    this.documentChanged();
    this.biomeTexturesState.set(input);
    this.biomeTexturesSubject.next(input);
    return true;
  }

  setSmoothBiomeTransitions(enabled: boolean): void {
    if (this.generating() || enabled === this.smoothBiomeTransitions()) return;
    if (enabled) this.project.settings.smoothBiomeTransitions = true;
    else delete this.project.settings.smoothBiomeTransitions;
    this.smoothBiomeTransitionsState.set(enabled);
    this.documentChanged();
    this.smoothBiomeTransitionsSubject.next();
  }

  setSoftCoast(input: unknown): boolean {
    if (typeof input !== 'boolean' || input === this.softCoastState()) return false;
    setProjectSoftCoast(this.project, input);
    if (input) this.writeSoftCoastStyle();
    this.documentChanged();
    this.softCoastState.set(input);
    this.softCoastSubject.next(input);
    return true;
  }

  /** Sets the soft coast strength multiplier (0.25 to 3, two decimals) while soft coast is on. Not an undo step. */
  setSoftCoastStrength(input: unknown): boolean {
    return this.setSoftCoastMultiplier(this.softCoastStrengthState, input);
  }

  /** Sets the soft coast width multiplier (0.25 to 3, two decimals) while soft coast is on. Not an undo step. */
  setSoftCoastWidth(input: unknown): boolean {
    return this.setSoftCoastMultiplier(this.softCoastWidthState, input);
  }

  private setSoftCoastMultiplier(state: WritableSignal<number>, input: unknown): boolean {
    if (!this.softCoastState() || !isSoftCoastMultiplier(input) || input === state()) return false;
    state.set(input);
    this.writeSoftCoastStyle();
    this.documentChanged();
    this.softCoastSubject.next(true);
    return true;
  }

  /** Sets the land-side glow colour ('#rrggbb', or null for the theme colour) while soft coast is on. Not an undo step. */
  setSoftCoastLandColor(input: unknown): boolean {
    return this.setSoftCoastColor(this.softCoastLandColorState, input);
  }

  /** Sets the water-side glow colour ('#rrggbb', or null for the theme colour) while soft coast is on. Not an undo step. */
  setSoftCoastWaterColor(input: unknown): boolean {
    return this.setSoftCoastColor(this.softCoastWaterColorState, input);
  }

  private setSoftCoastColor(state: WritableSignal<string | null>, input: unknown): boolean {
    if (!this.softCoastState() || (input !== null && !isCoastColor(input))) return false;
    const color = input === null ? null : input.toLowerCase();
    if (color === state()) return false;
    state.set(color);
    this.writeSoftCoastStyle();
    this.documentChanged();
    this.softCoastSubject.next(true);
    return true;
  }

  /** Sets the coastline edge colour ('#rrggbb', or null for the theme ink). Not an undo step. */
  setCoastlineColor(input: unknown): boolean {
    if (input !== null && !isCoastColor(input)) return false;
    const color = input === null ? null : input.toLowerCase();
    if (color === this.coastlineColorState()) return false;
    setProjectCoastlineColor(this.project, color);
    this.coastlineColorState.set(color);
    this.documentChanged();
    this.softCoastSubject.next(this.softCoastState());
    return true;
  }

  private writeSoftCoastStyle(): void {
    const landColor = this.softCoastLandColorState();
    const waterColor = this.softCoastWaterColorState();
    setProjectSoftCoastStyle(this.project, {
      strength: this.softCoastStrengthState(), width: this.softCoastWidthState(),
      ...(landColor ? { landColor } : {}), ...(waterColor ? { waterColor } : {}),
    });
  }

  setTheme(input: unknown): boolean {
    if (!isMapTheme(input) || input === this.themeState()) return false;
    // Not an undo step: history, selections, drafts, the view and the dialog markers are untouched.
    setProjectTheme(this.project, input);
    this.documentChanged();
    this.themeState.set(input);
    this.themeSubject.next(input);
    return true;
  }

  // Mirror projectBorderFrame and projectCompassRose, because settings is mutated in place by the setters.
  private readonly borderFrameState = signal<boolean>(projectBorderFrame(this.projectState()));
  readonly borderFrame: Signal<boolean> = this.borderFrameState.asReadonly();
  private readonly borderFrameStyleState = signal<BorderFrameStyle>('classic');
  readonly borderFrameStyle = this.borderFrameStyleState.asReadonly();
  private readonly borderFrameOptionsState = signal<BorderFrameOptions>({});
  readonly borderFrameOptions = this.borderFrameOptionsState.asReadonly();
  private readonly compassRoseState = signal<boolean>(projectCompassRose(this.projectState()));
  readonly compassRose: Signal<boolean> = this.compassRoseState.asReadonly();
  private readonly compassStyleState = signal<CompassStyle>('classic');
  readonly compassStyle = this.compassStyleState.asReadonly();
  private readonly movingCompassState = signal(false);
  readonly movingCompass = this.movingCompassState.asReadonly();
  readonly canMoveCompass = computed(() => this.compassRose() &&
    compassLayout(this.projectState(), this.borderFrame()) !== null && !this.generating());
  private readonly decorationsSubject = new Subject<void>();
  readonly decorationsChanged: Observable<void> = this.decorationsSubject.asObservable();

  setBorderFrame(input: unknown): boolean {
    if (typeof input !== 'boolean' || input === this.borderFrameState()) return false;
    // Not an undo step: history, selections, drafts, the view and the dialog markers are untouched.
    setProjectBorderFrame(this.project, input);
    this.documentChanged();
    this.borderFrameState.set(input);
    this.decorationsSubject.next();
    return true;
  }

  setBorderFrameStyle(input: unknown): void {
    if (!isBorderFrameStyle(input) || this.generating()) return;
    const options = { ...this.borderFrameOptions() };
    if (input === this.borderFrameStyle() && options.ornament === undefined) return;
    if (input === 'classic') delete this.project.settings.borderFrameStyle;
    else this.project.settings.borderFrameStyle = input;
    this.borderFrameStyleState.set(input);
    delete options.ornament;
    this.updateBorderFrameOptions(options);
  }

  setBorderFrameColor(key: BorderColorKey, input: unknown): void {
    const color = input === null ? undefined : normalizeBorderColor(input);
    if (color === null || color === this.borderFrameOptions()[key] || this.generating()) return;
    const options = { ...this.borderFrameOptions() };
    if (color === undefined) delete options[key];
    else options[key] = color;
    this.updateBorderFrameOptions(options);
  }

  setBorderFrameShape(input: unknown): void {
    if (!isBorderFrameShape(input) || this.generating()) return;
    const options = { ...this.borderFrameOptions() };
    const shape = input === 'square' ? undefined : input;
    if (options.shape === shape) return;
    if (shape === undefined) delete options.shape;
    else options.shape = shape;
    this.updateBorderFrameOptions(options);
  }

  setBorderFrameCornerDepth(input: unknown): void {
    if (!isFrameCornerDepth(input) || input === this.borderFrameOptions().cornerDepth || this.generating()) return;
    this.updateBorderFrameOptions({ ...this.borderFrameOptions(), cornerDepth: input });
  }

  private updateBorderFrameOptions(options: BorderFrameOptions): void {
    if (Object.keys(options).length) this.project.settings.borderFrameOptions = options;
    else delete this.project.settings.borderFrameOptions;
    this.borderFrameOptionsState.set(options);
    this.documentChanged();
    this.decorationsSubject.next();
  }

  setCompassRose(input: unknown): boolean {
    if (typeof input !== 'boolean' || input === this.compassRoseState()) return false;
    setProjectCompassRose(this.project, input);
    this.documentChanged();
    this.compassRoseState.set(input);
    if (!input) this.movingCompassState.set(false);
    this.decorationsSubject.next();
    return true;
  }

  setCompassStyle(style: unknown): void {
    if (!isCompassStyle(style) || style === this.compassStyle() || this.generating()) return;
    if (style === 'classic') delete this.project.settings.compassStyle;
    else this.project.settings.compassStyle = style;
    this.compassStyleState.set(style);
    this.documentChanged();
    this.decorationsSubject.next();
  }

  setMovingCompass(enabled: boolean): void {
    this.movingCompassState.set(enabled && this.canMoveCompass());
  }

  moveCompass(position: Point): void {
    if (!this.canMoveCompass() || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
    const frame = projectFrameLayout(this.project);
    const current = compassLayout(this.project, frame, this.project.settings.compassPosition);
    const next = compassLayout(this.project, frame, position);
    if (!current || !next || (next.centerX === current.centerX && next.centerY === current.centerY)) return;
    this.project.settings.compassPosition = { x: next.centerX, y: next.centerY };
    this.documentChanged();
    this.decorationsSubject.next();
  }

  private readonly waterTexturesState = signal<WaterTextures | null>(projectWaterTextures(this.projectState()));
  readonly waterTextures: Signal<WaterTextures | null> = this.waterTexturesState.asReadonly();

  setWaterTextures(input: unknown): boolean {
    const next = input === null ? null : normalizeWaterTextures(input);
    if (input !== null && next === null) return false;
    const current = this.waterTexturesState();
    if (next === null ? current === null : current !== null && current.sea === next.sea && current.water === next.water) return false;
    // Not an undo step, like the other map decorations.
    setProjectWaterTextures(this.project, next);
    this.documentChanged();
    this.waterTexturesState.set(projectWaterTextures(this.project));
    this.decorationsSubject.next();
    return true;
  }

  setWaterTexture(terrain: WaterTextureTerrain, variant: WaterTextureVariant | null): boolean {
    if (terrain !== 'sea' && terrain !== 'water') return false;
    if (variant !== null && !isWaterTextureVariant(variant)) return false;
    return this.setWaterTextures(withWaterTexture(this.waterTexturesState(), terrain, variant));
  }

  private readonly waterTextureRandomiseState = signal<WaterTextureRandomise | null>(projectWaterTextureRandomise(this.projectState()));
  readonly waterTextureRandomise: Signal<WaterTextureRandomise | null> = this.waterTextureRandomiseState.asReadonly();

  setWaterTextureRandomise(terrain: WaterTextureTerrain, enabled: boolean): boolean {
    if ((terrain !== 'sea' && terrain !== 'water') || typeof enabled !== 'boolean' || this.generating() ||
        this.strokeActive() || this.scatterStrokeActive() || this.freehandPathActive()) return false;
    const before = projectWaterTextureRandomise(this.project);
    const after = withWaterTextureRandomise(before, terrain, enabled);
    if (!!before?.[terrain] === enabled) return false;
    // An undo step, like the biome looks' Randomise texture.
    setProjectWaterTextureRandomise(this.project, after);
    this.pushHistory({ type: 'water-texture-randomise', before: before ? { ...before } : null, after: after ? { ...after } : null });
    this.publishWaterTextureRandomise();
    this.syncHistory();
    return true;
  }

  private publishWaterTextureRandomise(): void {
    this.waterTextureRandomiseState.set(projectWaterTextureRandomise(this.project));
    this.decorationsSubject.next();
  }

  private readonly waterColorsState = signal<WaterColors | null>(projectWaterColors(this.projectState()));
  readonly waterColors: Signal<WaterColors | null> = this.waterColorsState.asReadonly();

  setWaterColor(terrain: WaterTextureTerrain, color: string | null): boolean {
    if (terrain !== 'sea' && terrain !== 'water') return false;
    if (color !== null && !isWaterColor(color)) return false;
    const current = this.waterColorsState();
    const next = withWaterColor(current, terrain, color);
    if ((next?.sea ?? null) === (current?.sea ?? null) && (next?.water ?? null) === (current?.water ?? null)) return false;
    // Not an undo step, like the water textures.
    setProjectWaterColors(this.project, next);
    this.documentChanged();
    this.waterColorsState.set(projectWaterColors(this.project));
    this.decorationsSubject.next();
    return true;
  }

  // Mirror projectMapScale, projectScaleBar and projectGrid, because settings is mutated in place by the setters.
  private readonly mapScaleState = signal<MapScale | null>(projectMapScale(this.projectState()));
  readonly mapScale: Signal<MapScale | null> = this.mapScaleState.asReadonly();
  private readonly scaleBarState = signal<boolean>(projectScaleBar(this.projectState()) && projectMapScale(this.projectState()) !== null);
  readonly scaleBar: Signal<boolean> = this.scaleBarState.asReadonly();
  private readonly gridState = signal<MapGrid | null>(projectGrid(this.projectState()));
  readonly grid: Signal<MapGrid | null> = this.gridState.asReadonly();
  private readonly scaleGridSubject = new Subject<void>();
  readonly scaleGridChanged: Observable<void> = this.scaleGridSubject.asObservable();

  setMapScale(input: unknown): boolean {
    const scale = input === null ? null : normalizeMapScale(input);
    if (input !== null && scale === null) return false;
    const current = this.mapScaleState();
    if (scale === null ? current === null : current !== null && current.distance === scale.distance && current.unit === scale.unit) return false;
    // Not an undo step, like the other map decorations.
    setProjectMapScale(this.project, scale);
    this.documentChanged();
    this.mapScaleState.set(projectMapScale(this.project));
    this.scaleBarState.set(projectScaleBar(this.project));
    this.refreshMeasurementText();
    this.scaleGridSubject.next();
    return true;
  }

  setScaleBar(input: unknown): boolean {
    if (typeof input !== 'boolean' || input === this.scaleBarState()) return false;
    if (input && this.mapScaleState() === null) return false;
    setProjectScaleBar(this.project, input);
    this.documentChanged();
    this.scaleBarState.set(input);
    this.scaleGridSubject.next();
    return true;
  }

  setGrid(input: unknown): boolean {
    const grid = input === null ? null : normalizeMapGrid(input);
    if (input !== null && grid === null) return false;
    const current = this.gridState();
    if (grid === null ? current === null : current !== null && current.shape === grid.shape && current.size === grid.size) return false;
    setProjectGrid(this.project, grid);
    this.documentChanged();
    this.gridState.set(projectGrid(this.project));
    this.scaleGridSubject.next();
    return true;
  }

  private readonly measurementState = signal<MeasurementMark | null>(null);
  readonly measurement: Signal<MeasurementMark | null> = this.measurementState.asReadonly();
  private readonly measurementSubject = new Subject<void>();
  readonly measurementChanged: Observable<void> = this.measurementSubject.asObservable();
  private measuring = false;

  private setMeasurement(mark: MeasurementMark | null): void {
    this.measurementState.set(mark);
    this.measurementSubject.next();
  }

  beginMeasure(point: unknown): boolean {
    if (this.activeToolId() !== 'measure' || !isFinitePoint(point as Point)) return false;
    const start = { x: (point as Point).x, y: (point as Point).y };
    this.measuring = true;
    this.setMeasurement(this.measurementMark(start, start));
    return true;
  }

  extendMeasure(point: unknown): void {
    const current = this.measurementState();
    if (!this.measuring || !current || !isFinitePoint(point as Point)) return;
    this.setMeasurement(this.measurementMark(current.start, { x: (point as Point).x, y: (point as Point).y }));
  }

  endMeasure(): void {
    this.measuring = false;
  }

  clearMeasurement(): boolean {
    this.measuring = false;
    if (this.measurementState() === null) return false;
    this.setMeasurement(null);
    return true;
  }

  private measurementMark(start: Point, end: Point): MeasurementMark {
    return { start, end, text: formatMeasurement(measureLength(start, end), this.mapScaleState(), this.project.width) };
  }

  private refreshMeasurementText(): void {
    const current = this.measurementState();
    if (current) this.setMeasurement(this.measurementMark(current.start, current.end));
  }

  // Mirrors projectHiddenLayers(project), because settings is mutated in place by setLayerVisible.
  private readonly hiddenLayersState = signal<readonly MapLayer[]>(projectHiddenLayers(this.projectState()));
  readonly hiddenLayers: Signal<readonly MapLayer[]> = this.hiddenLayersState.asReadonly();
  private readonly layersSubject = new Subject<void>();
  readonly layersChanged: Observable<void> = this.layersSubject.asObservable();

  isLayerHidden(layer: unknown): boolean {
    return isMapLayer(layer) && this.hiddenLayersState().includes(layer);
  }

  setLayerVisible(layer: unknown, visible: unknown): boolean {
    if (!isMapLayer(layer) || typeof visible !== 'boolean') return false;
    if (visible !== this.isLayerHidden(layer)) return false;
    // Not an undo step: only a drag that hiding ends like a release can add its own move step.
    if (!visible) {
      if (layer === 'symbols' || layer === 'resources' || layer === 'crests') {
        this.endSymbolDrag();
        this.setSelection(-1);
      } else if (layer === 'paths') {
        // An open path draft is kept; only the drag and the selection end.
        this.endPathDrag();
        this.setPathSelection(-1);
      } else if (layer === 'labels') {
        this.endLabelDrag();
        this.setLabelSelection(-1);
      } else if (layer === 'regions') {
        this.cancelRegion();
        this.endRegionDrag();
        this.setRegionSelection(-1);
      }
    }
    setProjectLayerHidden(this.project, layer, !visible);
    this.documentChanged();
    this.hiddenLayersState.set(projectHiddenLayers(this.project));
    this.layersSubject.next();
    return true;
  }

  // Mirrors projectLockedLayers(project), because settings is mutated in place by setLayerLocked.
  private readonly lockedLayersState = signal<readonly MapLayer[]>(projectLockedLayers(this.projectState()));
  readonly lockedLayers: Signal<readonly MapLayer[]> = this.lockedLayersState.asReadonly();
  private readonly locksSubject = new Subject<void>();
  readonly locksChanged: Observable<void> = this.locksSubject.asObservable();

  isLayerLocked(layer: unknown): boolean {
    return isMapLayer(layer) && this.lockedLayersState().includes(layer);
  }

  setLayerLocked(layer: unknown, locked: unknown): boolean {
    if (!isMapLayer(layer) || typeof locked !== 'boolean') return false;
    if (locked === this.isLayerLocked(layer)) return false;
    // Not an undo step: only what locking ends (a drag, a path draft, a stroke) can add its own step.
    if (locked) {
      if (layer === 'symbols' || layer === 'resources' || layer === 'crests') {
        this.endScatterStroke();
        this.endSymbolDrag();
        this.setSelection(-1);
      } else if (layer === 'paths') {
        this.cancelFreehandPath();
        this.endPathDrag();
        this.setPathSelection(-1);
        // Finished like Enter, so a later undo, redo or generation never commits it onto the locked layer.
        if (this.draftPath()) this.finishPath();
      } else if (layer === 'labels') {
        this.endLabelDrag();
        this.setLabelSelection(-1);
      } else if (layer === 'regions') {
        this.finishRegion();
        this.endRegionDrag();
        this.setRegionSelection(-1);
      } else {
        this.endStroke();
      }
    }
    setProjectLayerLocked(this.project, layer, locked);
    this.documentChanged();
    this.lockedLayersState.set(projectLockedLayers(this.project));
    this.locksSubject.next();
    return true;
  }

  // Mirrors projectLayerOrder(project), because settings is mutated in place by moveLayer.
  private readonly layerOrderState = signal<readonly ItemLayer[]>(projectLayerOrder(this.projectState()));
  readonly layerOrder: Signal<readonly ItemLayer[]> = this.layerOrderState.asReadonly();
  private readonly layerOrderSubject = new Subject<void>();
  readonly layerOrderChanged: Observable<void> = this.layerOrderSubject.asObservable();

  moveLayer(layer: unknown, direction: unknown): boolean {
    // moveLayerInOrder validates the layer id and the direction and gives null for any no-op.
    const next = moveLayerInOrder(this.layerOrderState(), layer, direction);
    if (!next) return false;
    // Not an undo step, and nothing else ends or changes: only the drawing order moves (A3).
    setProjectLayerOrder(this.project, next);
    this.documentChanged();
    this.layerOrderState.set(projectLayerOrder(this.project));
    this.layerOrderSubject.next();
    return true;
  }

  generationLockedLayers(options: unknown, keepExisting?: boolean): readonly MapLayer[] {
    const validated = validateGenerationOptions(options);
    if (!validated.ok) return [];
    return generationBlockingLayers(this.lockedLayersState(), generationIntent(validated.options, keepExisting === false));
  }

  private recorder: StrokeRecorder | null = null;
  private readonly strokeActiveState = signal(false);
  readonly strokeActive: Signal<boolean> = this.strokeActiveState.asReadonly();
  private readonly strokeEndedSubject = new Subject<void>();
  readonly strokeEnded: Observable<void> = this.strokeEndedSubject.asObservable();
  private readonly strokeCellsSubject = new Subject<readonly number[]>();
  /** Exact changed cells on deferred grids, emitted after their matching region update. */
  readonly strokeCellsChanged: Observable<readonly number[]> = this.strokeCellsSubject.asObservable();
  // Captured at beginStroke so a tool or size change mid-stroke cannot switch brushes or widths.
  private strokeBrush: Brush | null = null;
  private strokeRadius = DEFAULT_BRUSH_RADIUS;
  private strokeShape: BrushShape = 'hard';
  private lastPoint: Point | null = null;

  private readonly regionSubject = new Subject<CellRect>();
  readonly regionChanged: Observable<CellRect> = this.regionSubject.asObservable();

  private readonly projectReplacedSubject = new Subject<MapProject>();
  /** Emits once per replacement, after the store already reflects the new project and view. */
  readonly projectReplaced: Observable<MapProject> = this.projectReplacedSubject.asObservable();

  private readonly symbolsSubject = new Subject<void>();
  /**
   * Emits after every symbol change (place, each drag step, delete, erase, undo or redo of a
   * symbol entry, and a selection change), once project.symbols and the selection reflect it.
   * Project replacement is signalled only by projectReplaced.
   */
  readonly symbolsChanged: Observable<void> = this.symbolsSubject.asObservable();

  private readonly activeToolIdState = signal<ToolId>(DEFAULT_TOOL_ID);
  readonly activeToolId = this.activeToolIdState.asReadonly();
  readonly activeTool = computed<ToolDef>(
    () => ALL_TOOLS.find((t) => t.id === this.activeToolId()) ?? TOOLS[0],
  );

  private readonly activeSymbolKindState = signal<SymbolKind>(DEFAULT_SYMBOL_KIND);
  readonly activeSymbolKind = this.activeSymbolKindState.asReadonly();
  // The Resource tool's own choice and size, apart from the Symbols palette.
  private readonly activeResourceKindState = signal<ResourceKind>(DEFAULT_RESOURCE_KIND);
  readonly activeResourceKind = this.activeResourceKindState.asReadonly();
  private readonly resourceScaleState = signal(DEFAULT_SYMBOL_SCALE);
  readonly resourceScale = this.resourceScaleState.asReadonly();
  // The Crest tool's own choice (a built-in crest, or an imported image when set), size and opacity.
  private readonly activeCrestKindState = signal<CrestKind>(DEFAULT_CREST_KIND);
  readonly activeCrestKind = this.activeCrestKindState.asReadonly();
  private readonly activeCrestIconIdState = signal<string | null>(null);
  readonly activeCrestIconId = this.activeCrestIconIdState.asReadonly();
  private readonly crestScaleState = signal(DEFAULT_SYMBOL_SCALE);
  readonly crestScale = this.crestScaleState.asReadonly();
  private readonly crestOpacityState = signal(1);
  readonly crestOpacity = this.crestOpacityState.asReadonly();
  // Imported icons (A1): a copy of project.assets, the active Custom choice and its removal state.
  private readonly iconsState = signal<readonly MapAsset[]>([]);
  readonly icons = this.iconsState.asReadonly();
  private readonly activeIconIdState = signal<string | null>(null);
  readonly activeIconId = this.activeIconIdState.asReadonly();
  private readonly activeIconRemovalState = signal<IconRemovalState>('no-icon');
  readonly activeIconRemoval = this.activeIconRemovalState.asReadonly();
  // Imported textures (A2): a copy of project.textures.
  private readonly texturesState = signal<ProjectTextures>({});
  readonly textures = this.texturesState.asReadonly();
  private readonly texturesSubject = new Subject<TextureArea>();
  readonly texturesChanged: Observable<TextureArea> = this.texturesSubject.asObservable();
  private readonly symbolScaleState = signal(DEFAULT_SYMBOL_SCALE);
  readonly symbolScale = this.symbolScaleState.asReadonly();
  private readonly symbolMirroredState = signal(false);
  readonly symbolMirrored = this.symbolMirroredState.asReadonly();
  // The attributes (skin tone, species, roof, sail, fruit) of the next symbol placed (Place symbol, also by scatter), remembered.
  private readonly symbolAttributesState = signal<Readonly<SymbolAttributeValues>>(DEFAULT_SYMBOL_ATTRIBUTES);
  readonly symbolAttributes = this.symbolAttributesState.asReadonly();
  readonly personSkin = computed((): PersonSkin => this.symbolAttributes().skin);
  readonly beastSpecies = computed((): BeastSpecies => this.symbolAttributes().species);
  private readonly symbolRandomisationState = signal<Readonly<SymbolRandomisation>>({
    size: false, rotation: false, mirror: false, variant: false,
  });
  readonly symbolRandomisation = this.symbolRandomisationState.asReadonly();
  private readonly symbolShadePreferencesState = signal<Readonly<{
    random: boolean; fixed: number; darkest: number; lightest: number;
  }>>({ random: false, fixed: 0, darkest: -0.4, lightest: 0.4 });
  readonly symbolShadePreferences = this.symbolShadePreferencesState.asReadonly();
  private readonly symbolPlacementModeState = signal<SymbolPlacementMode>('single');
  readonly symbolPlacementMode = this.symbolPlacementModeState.asReadonly();
  private readonly scatterRadiusState = signal(DEFAULT_BRUSH_RADIUS);
  readonly scatterRadius = this.scatterRadiusState.asReadonly();
  private readonly scatterDensityState = signal(4);
  readonly scatterDensity = this.scatterDensityState.asReadonly();
  private readonly scatterOnlyOnLandState = signal(true);
  readonly scatterOnlyOnLand = this.scatterOnlyOnLandState.asReadonly();
  private readonly scatterStrokeActiveState = signal(false);
  readonly scatterStrokeActive = this.scatterStrokeActiveState.asReadonly();
  private scatterStroke: {
    sampler: SymbolScatterStroke;
    index: number;
    symbols: PlacedSymbol[];
    radius: number;
    asset?: string;
  } | null = null;
  readonly effectiveScatterRadius = computed(() => this.scatterStrokeActive()
    ? this.scatterStroke!.radius : this.scatterRadius());
  private readonly selectedSymbolIndicesState = signal<readonly number[]>([]);
  readonly selectedSymbolIndices = this.selectedSymbolIndicesState.asReadonly();
  /** Single-symbol properties apply only when exactly one item is selected. */
  readonly selectedSymbolIndex = computed(() => {
    const indices = this.selectedSymbolIndices();
    return indices.length === 1 ? indices[0] : -1;
  });
  readonly selectedSymbolSize = computed(() => {
    this.documentRevision();
    if (this.activeToolId() !== 'select-symbol') return null;
    const selected = this.selectedSymbolIndices().map((index) => this.project.symbols[index]);
    const first = selected[0];
    if (!first || selected.some((symbol) => !symbol || !this.isSymbolEditable(symbol))) return null;
    return { scale: first.scale, mixed: selected.some((symbol) => symbol.scale !== first.scale) };
  });
  readonly selectedSymbolMirrored = computed(() => {
    this.documentRevision();
    if (this.activeToolId() !== 'select-symbol') return null;
    const symbol = this.project.symbols[this.selectedSymbolIndex()];
    return symbol && this.isSymbolEditable(symbol) ? symbol.mirror === true : null;
  });
  readonly selectedSymbolShade = computed(() => {
    this.documentRevision();
    if (this.activeToolId() !== 'select-symbol') return null;
    const symbol = this.project.symbols[this.selectedSymbolIndex()];
    return symbol && this.isSymbolEditable(symbol) ? symbol.shade ?? 0 : null;
  });
  /** The attributes the selected symbol carries, with their values, while Select symbol can edit it. */
  readonly selectedSymbolAttributes = computed((): Readonly<Partial<SymbolAttributeValues>> => {
    this.documentRevision();
    if (this.activeToolId() !== 'select-symbol') return {};
    const symbol = this.project.symbols[this.selectedSymbolIndex()];
    if (!symbol || !this.isSymbolEditable(symbol)) return {};
    return Object.fromEntries(SYMBOL_ATTRIBUTES.filter((attribute) => attribute.supports(symbol.kind))
      .map((attribute) => [attribute.key, symbol[attribute.key] ?? attribute.defaultValue]));
  });
  /** The skin tone of the selected person while Select symbol can edit it, else null. */
  readonly selectedPersonSkin = computed((): PersonSkin | null => this.selectedSymbolAttributes().skin ?? null);
  /** The species of the selected beast while Select symbol can edit it, else null. */
  readonly selectedBeastSpecies = computed((): BeastSpecies | null => this.selectedSymbolAttributes().species ?? null);
  /** The opacity of the selected crest while Select symbol can edit it, else null. */
  readonly selectedCrestOpacity = computed(() => {
    this.documentRevision();
    if (this.activeToolId() !== 'select-symbol') return null;
    const symbol = this.project.symbols[this.selectedSymbolIndex()];
    return symbol && isCrestItem(symbol) && this.isSymbolEditable(symbol) ? symbol.opacity ?? 1 : null;
  });
  private symbolDrag: SymbolDrag | null = null;

  private readonly pathsSubject = new Subject<void>();
  readonly pathsChanged: Observable<void> = this.pathsSubject.asObservable();
  private readonly labelsSubject = new Subject<void>();
  readonly labelsChanged: Observable<void> = this.labelsSubject.asObservable();
  private readonly activePathKindState = signal<PathKind>(DEFAULT_PATH_KIND);
  readonly activePathKind = this.activePathKindState.asReadonly();
  private readonly pathWidthState = signal(DEFAULT_PATH_WIDTH);
  readonly pathWidth = this.pathWidthState.asReadonly();
  private readonly pathLineStyleState = signal<PathLineStyle | undefined>(undefined);
  readonly pathLineStyle = computed(() => this.pathLineStyleState() ?? defaultPathLineStyle(this.activePathKind()));
  private readonly pathColorState = signal<string | undefined>(undefined);
  private readonly pathColorModeState = signal<'theme' | 'custom'>('theme');
  readonly pathColorMode = this.pathColorModeState.asReadonly();
  readonly pathColorValue = computed(() => this.pathColorState() ?? pathThemeColor(this.activePathKind(), this.theme()));
  private readonly pathCliffSideState = signal<'left' | undefined>(undefined);
  /** The drop side of a cliff: the face is on this side of the drawing direction. */
  readonly pathCliffSide = computed<CliffSide>(() => this.pathCliffSideState() ?? 'right');
  private readonly selectedPathIndexState = signal(-1);
  readonly selectedPathIndex = this.selectedPathIndexState.asReadonly();
  private readonly draftPathState = signal<readonly Point[] | null>(null);
  readonly draftPath = this.draftPathState.asReadonly();
  private pathDrag: PathDrag | null = null;
  private readonly freehandEnabledState = signal(false);
  readonly freehandEnabled = this.freehandEnabledState.asReadonly();
  private readonly pathWobbleState = signal<PathWobble>('off');
  readonly pathWobble = this.pathWobbleState.asReadonly();
  private readonly freehandSeed = this.seedSource(FREEHAND_PATH_SEED_SOURCE);
  private freehand: {
    samples: FreehandPathSamples; start: Point; distance: number;
    kind: PathKind; width: number; wobble: PathWobble; seed: number;
    lineStyle?: PathLineStyle; color?: string; cliffSide?: 'left'; continuation: RiverContinuation | null;
  } | null = null;
  private draftContinuation: RiverContinuation | null = null;

  private readonly labelTextState = signal(DEFAULT_LABEL_TEXT);
  readonly labelText = this.labelTextState.asReadonly();
  private readonly labelSizeState = signal(DEFAULT_LABEL_SIZE);
  readonly labelSize = this.labelSizeState.asReadonly();
  private readonly labelFontState = signal<LabelFont>(DEFAULT_LABEL_FONT);
  readonly labelFont = this.labelFontState.asReadonly();
  private readonly labelBoldState = signal(false);
  readonly labelBold = this.labelBoldState.asReadonly();
  private readonly labelItalicState = signal(false);
  readonly labelItalic = this.labelItalicState.asReadonly();
  private readonly labelColorState = signal<LabelColor>(DEFAULT_LABEL_COLOR);
  readonly labelColor = this.labelColorState.asReadonly();
  private readonly labelHaloState = signal(DEFAULT_LABEL_HALO);
  readonly labelHalo = this.labelHaloState.asReadonly();
  private readonly labelLetterSpacingState = signal(DEFAULT_LABEL_LETTER_SPACING);
  readonly labelLetterSpacing = this.labelLetterSpacingState.asReadonly();
  private readonly labelCurveState = signal(DEFAULT_LABEL_CURVE);
  readonly labelCurve = this.labelCurveState.asReadonly();
  private readonly selectedLabelIndexState = signal(-1);
  readonly selectedLabelIndex = this.selectedLabelIndexState.asReadonly();
  private readonly labelBackgroundState = signal<LabelBackground>('halo');
  readonly labelBackground = this.labelBackgroundState.asReadonly();
  readonly labelBannersAllowed = computed(() => {
    this.documentRevision();
    const curve = this.labelCurve();
    const selected = this.activeToolId() === 'select-label'
      ? this.project.labels[this.selectedLabelIndex()] : undefined;
    return (selected ? labelCurve(selected) : curve) === 0;
  });
  private readonly labelMessageState = signal('');
  readonly labelMessage = this.labelMessageState.asReadonly();
  private labelDrag: LabelDrag | null = null;

  private readonly generatingState = signal(false);
  readonly generating = this.generatingState.asReadonly();
  private readonly generationMessageState = signal('');
  readonly generationMessage = this.generationMessageState.asReadonly();
  private customGenerationClient: GenerationClient | null = null;
  private defaultGenerationClient: GenerationClient | null = null;
  // A unique token per pending request for the current project; New and Open clear it.
  private pendingGeneration: object | null = null;

  private readonly generateDialogOpenState = signal(false);
  private readonly newDialogOpenState = signal(false);
  readonly newDialogOpen = this.newDialogOpenState.asReadonly();

  openNewDialog(): void {
    if (this.modalDialogOpen()) return;
    this.cancelFreehandPath();
    this.endScatterStroke();
    this.newDialogOpenState.set(true);
  }

  closeNewDialog(): void {
    this.newDialogOpenState.set(false);
  }

  readonly generateDialogOpen = this.generateDialogOpenState.asReadonly();
  private readonly recoveryDialogOpenState = signal(false);
  readonly recoveryDialogOpen = this.recoveryDialogOpenState.asReadonly();

  /** The autosave "Recover unsaved map?" dialog; it opens only while no other modal dialog is open. */
  openRecoveryDialog(): boolean {
    if (this.modalDialogOpen()) return false;
    this.cancelFreehandPath();
    this.endScatterStroke();
    this.recoveryDialogOpenState.set(true);
    return true;
  }

  closeRecoveryDialog(): void {
    this.recoveryDialogOpenState.set(false);
  }
  private readonly exportDialogOpenState = signal(false);
  private readonly detailDialogOpenState = signal(false);
  readonly detailDialogOpen = this.detailDialogOpenState.asReadonly();

  openDetailDialog(): void {
    if (this.modalDialogOpen() || this.generating() || this.strokeActive() || this.scatterStrokeActive() ||
        this.symbolDrag || this.labelDrag || this.pathDrag || this.regionDrag) return;
    this.cancelFreehandPath();
    this.detailDialogOpenState.set(true);
  }

  closeDetailDialog(): void {
    this.detailDialogOpenState.set(false);
  }

  detailViewport(): { width: number; height: number } {
    return { width: this.viewportWidth, height: this.viewportHeight };
  }

  readonly exportDialogOpen = this.exportDialogOpenState.asReadonly();
  readonly modalDialogOpen = computed(() => this.newDialogOpenState() || this.generateDialogOpenState() || this.exportDialogOpenState() || this.mapDetailsOpenState() || this.detailDialogOpenState() || this.recoveryDialogOpenState());
  private readonly exportFormatState = signal<ExportDialogFormat>(DEFAULT_EXPORT_FORMAT);
  readonly exportFormat = this.exportFormatState.asReadonly();
  private readonly exportQualityState = signal(DEFAULT_EXPORT_QUALITY);
  readonly exportQuality = this.exportQualityState.asReadonly();
  private readonly exportScaleState = signal<TiledExportScale>(DEFAULT_EXPORT_SCALE);
  readonly exportScale = this.exportScaleState.asReadonly();
  private readonly exportLayoutState = signal<ExportLayout>(DEFAULT_EXPORT_LAYOUT);
  readonly exportLayout = this.exportLayoutState.asReadonly();
  private readonly exportTileSizeState = signal<ExportTileSize>(DEFAULT_EXPORT_TILE_SIZE);
  readonly exportTileSize = this.exportTileSizeState.asReadonly();
  private readonly exportingState = signal(false);
  readonly exporting = this.exportingState.asReadonly();
  private readonly exportTiledState = signal(false);
  readonly exportTiled = this.exportTiledState.asReadonly();
  private readonly exportCancelRequestedState = signal(false);
  readonly exportCancelRequested = this.exportCancelRequestedState.asReadonly();
  private readonly exportStatusState = signal('');
  readonly exportStatus = this.exportStatusState.asReadonly();
  private readonly generationStyleState = signal<LandmassStyle>(DEFAULT_LANDMASS_STYLE);
  readonly generationStyle = this.generationStyleState.asReadonly();
  private readonly generationSeaCoverageState = signal<SeaCoverage>('standard');
  readonly generationSeaCoverage = this.generationSeaCoverageState.asReadonly();
  private readonly generationCoastBrushState = signal<CoastBrushChoice>('original');
  readonly generationCoastBrush = this.generationCoastBrushState.asReadonly();
  private readonly generationMountainStyleState = signal<MountainStyle>('blended');
  readonly generationMountainStyle = this.generationMountainStyleState.asReadonly();
  private readonly generationGeneratorState = signal<GenerationGenerator>('world');
  readonly generationGenerator = this.generationGeneratorState.asReadonly();
  private readonly generationMountainsState = signal<Mountains>(DEFAULT_WORLD_MOUNTAINS);
  readonly generationMountains = this.generationMountainsState.asReadonly();
  private readonly generationMountainPassesState = signal<MountainPasses>(DEFAULT_WORLD_MOUNTAIN_PASSES);
  readonly generationMountainPasses = this.generationMountainPassesState.asReadonly();
  private readonly generationCoastlineState = signal<Coastline>('mixed');
  readonly generationCoastline = this.generationCoastlineState.asReadonly();
  private readonly generationRiversState = signal<Rivers>(DEFAULT_WORLD_RIVERS);
  readonly generationRivers = this.generationRiversState.asReadonly();
  private readonly generationLakesState = signal<Lakes>(DEFAULT_LAKES);
  readonly generationLakes = this.generationLakesState.asReadonly();
  private readonly generationSettlementsState = signal<SettlementDensity>(DEFAULT_WORLD_SETTLEMENTS);
  readonly generationSettlements = this.generationSettlementsState.asReadonly();
  private readonly generationSettlementStyleState = signal<SettlementStyle>(DEFAULT_WORLD_SETTLEMENT_STYLE);
  readonly generationSettlementStyle = this.generationSettlementStyleState.asReadonly();
  private readonly generationRoadsState = signal<Roads>(DEFAULT_WORLD_ROADS);
  readonly generationRoads = this.generationRoadsState.asReadonly();
  private readonly generationNameSettlementsState = signal(DEFAULT_WORLD_NAME_SETTLEMENTS);
  readonly generationNameSettlements = this.generationNameSettlementsState.asReadonly();
  private readonly generationClimatePresetState =
    signal<ClimatePreset>('temperate');
  readonly generationClimatePreset =
    this.generationClimatePresetState.asReadonly();
  private readonly generationDesertAreasState =
    signal<ClimateAreaCount>('some');
  readonly generationDesertAreas = this.generationDesertAreasState.asReadonly();
  private readonly generationSwampAreasState = signal<ClimateAreaCount>('some');
  readonly generationSwampAreas = this.generationSwampAreasState.asReadonly();
  private readonly generationColdNorthState = signal(false);
  readonly generationColdNorth = this.generationColdNorthState.asReadonly();
  private readonly generationCustomSharesState =
    signal<ClimateShares>(TEMPERATE_SHARES);
  readonly generationCustomShares =
    this.generationCustomSharesState.asReadonly();
  private readonly generationLandAmountState = signal(DEFAULT_LAND_AMOUNT);
  readonly generationLandAmount = this.generationLandAmountState.asReadonly();
  private readonly generationDecorateState = signal(DEFAULT_DECORATE);
  readonly generationDecorate = this.generationDecorateState.asReadonly();
  private readonly generationMirrorDecorationsState = signal(true);
  readonly generationMirrorDecorations = this.generationMirrorDecorationsState.asReadonly();
  private readonly generationTerrainReliefState = signal(true);
  readonly generationTerrainRelief = this.generationTerrainReliefState.asReadonly();
  private readonly generationCliffsState = signal<Cliffs>(DEFAULT_DIALOG_CLIFFS);
  readonly generationCliffs = this.generationCliffsState.asReadonly();
  private readonly generationWildsState = signal<WildsAmount>(DEFAULT_DIALOG_WILDS);
  readonly generationWilds = this.generationWildsState.asReadonly();
  private readonly generationTreeStyleState = signal<TreeStyle>(DEFAULT_DIALOG_TREE_STYLE);
  readonly generationTreeStyle = this.generationTreeStyleState.asReadonly();
  private readonly generationSeaCreaturesState = signal(DEFAULT_DIALOG_SEA_CREATURES);
  readonly generationSeaCreatures = this.generationSeaCreaturesState.asReadonly();
  private readonly generationSymbols3dState = signal(DEFAULT_DIALOG_SYMBOLS_3D);
  readonly generationSymbols3d = this.generationSymbols3dState.asReadonly();
  private readonly generationResourcesState = signal<ResourceAmount>(DEFAULT_DIALOG_RESOURCES);
  readonly generationResources = this.generationResourcesState.asReadonly();
  private readonly generationResourcePlacementState = signal<ResourcePlacement>(DEFAULT_DIALOG_RESOURCE_PLACEMENT);
  readonly generationResourcePlacement = this.generationResourcePlacementState.asReadonly();
  private readonly generationCrestsState = signal<CrestsChoice>(DEFAULT_DIALOG_CRESTS);
  readonly generationCrests = this.generationCrestsState.asReadonly();
  private readonly generationProvenanceState = signal<GenerationProvenance | null>(
    this.project.settings.generation ? copyGenerationProvenance(this.project.settings.generation) : null);
  readonly generationProvenance = this.generationProvenanceState.asReadonly();
  // Set only after a dialog-origin generation pushes its entry; every other push, undo, redo, New and Open clears it.
  private readonly dialogGenerationOnTopState = signal(false);
  readonly dialogGenerationOnTop = this.dialogGenerationOnTopState.asReadonly();
  // Set together with dialogGenerationOnTopState when that dialog generation removed items; cleared at the same sites.
  private readonly dialogGenerationClearedOnTopState = signal(false);
  readonly dialogGenerationClearedOnTop = this.dialogGenerationClearedOnTopState.asReadonly();
  private readonly generationKeepExistingState = signal(false);
  readonly generationKeepExisting = this.generationKeepExistingState.asReadonly();
  private readonly dialogGenerationAppliedState = signal(false);
  readonly dialogGenerationApplied = this.dialogGenerationAppliedState.asReadonly();

  private readonly brushRadiusState = signal(DEFAULT_BRUSH_RADIUS);
  readonly brushRadius = this.brushRadiusState.asReadonly();
  private readonly paintModeState = signal<PaintMode>('brush');
  readonly paintMode: Signal<PaintMode> = this.paintModeState.asReadonly();
  /** True while a click Bucket fills: Paint mode is Bucket fill and the active tool supports it (not Wilds). */
  readonly bucketFillActive: Signal<boolean> = computed(
    () => this.paintModeState() === 'bucket' && toolSupportsBucket(this.activeTool()),
  );
  // The Wilds Mode and Style (Properties panel), for the editor session like the brush size.
  private readonly wildsEffectState = signal<WildsEffect>('wilds');
  readonly wildsEffect = this.wildsEffectState.asReadonly();
  private readonly wildsModeState = signal<WildsMode>('add');
  readonly wildsMode: Signal<WildsMode> = this.wildsModeState.asReadonly();
  private readonly wildsStyleState = signal<WildsStyle>(DEFAULT_WILDS_STYLE);
  readonly wildsStyle: Signal<WildsStyle> = this.wildsStyleState.asReadonly();
  private readonly brushShapeState = signal<BrushShape>('hard');
  readonly brushShape: Signal<BrushShape> = this.brushShapeState.asReadonly();
  readonly effectiveBrushFootprint: Signal<Readonly<{ radius: number; shape: BrushShape }>> = computed(
    () => this.strokeActive()
      ? { radius: this.strokeRadius, shape: this.strokeShape }
      : { radius: this.brushRadius(), shape: this.brushShape() },
  );

  private readonly viewState = signal<ViewTransform>({ x: 0, y: 0, scale: 1 });
  readonly view = this.viewState.asReadonly();
  /** Zoom percentage: screen pixels per map unit, rounded to a whole percent. */
  readonly zoomText = computed(() => `${Math.round(this.view().scale * 100)}%`);
  private viewportWidth = 0;
  private viewportHeight = 0;

  private readonly pointerState = signal<Point | null>(null);
  readonly pointerMapPosition = this.pointerState.asReadonly();
  readonly coordinateText = computed(() =>
    formatMapCoordinates(this.pointerState(), this.project.width, this.project.height),
  );

  // ProjectHistory is not reactive, so these are refreshed by syncHistory() after each mutation.
  private readonly canUndoState = signal(false);
  private readonly canRedoState = signal(false);
  readonly canUndo = this.canUndoState.asReadonly();
  readonly canRedo = this.canRedoState.asReadonly();

  /**
   * The status text, followed by ' · <Layer> layer hidden' while the active tool's layer is hidden (L1),
   * then one ' · <Layer> layer locked' per locked layer that can block the active tool (L2).
   */
  readonly statusText = computed(() => {
    const tool = this.activeTool();
    let text = this.baseStatusText();
    const layer = toolLayer(tool);
    if (layer !== null && this.hiddenLayersState().includes(layer)) {
      text += ` · ${mapLayerEntry(layer)?.label ?? layer} layer hidden`;
    }
    const locked = this.lockedLayersState();
    for (const id of toolLockLayers(tool)) {
      if (locked.includes(id)) text += ` · ${mapLayerEntry(id)?.label ?? id} layer locked`;
    }
    return text;
  });

  private readonly baseStatusText = computed(() => {
    const tool = this.activeTool();
    const size = this.brushRadius();
    if (tool.id === 'measure') {
      const measurement = this.measurementState();
      return measurement ? `${tool.label}: ${measurement.text}` : tool.label;
    }
    if (tool.group === 'view') return tool.label;
    if (tool.group === 'region') return tool.label;
    if (tool.group === 'symbol') {
      if (tool.id !== 'place-symbol') return tool.label;
      const iconId = this.activeIconId();
      const icon = iconId === null ? undefined : this.icons().find((a) => a.id === iconId);
      const label = icon ? icon.name : (symbolEntry(this.activeSymbolKind())?.label ?? this.activeSymbolKind());
      return `${tool.label}: ${label} · Scale ${String(this.symbolScale())}`;
    }
    if (tool.id === 'crest') {
      const icon = findProjectAsset(this.project, this.activeCrestIconId());
      const label = icon ? icon.name : CREST_LABELS[this.activeCrestKind()];
      return `${tool.label}: ${label} · Scale ${String(this.crestScale())} · Opacity ${Math.round(this.crestOpacity() * 100)}%`;
    }
    if (tool.group === 'resource') {
      const label = symbolEntry(this.activeResourceKind())?.label ?? this.activeResourceKind();
      return `${tool.label}: ${label} · Scale ${String(this.resourceScale())}`;
    }
    if (tool.group === 'path') {
      if (tool.id !== 'draw-path') return tool.label;
      const label = pathEntry(this.activePathKind())?.label ?? this.activePathKind();
      return `${tool.label}: ${label} · Width ${String(this.pathWidth())}`;
    }
    if (tool.group === 'label') {
      if (tool.id !== 'add-label') return tool.label;
      const label = labelFontEntry(this.labelFont())?.label ?? this.labelFont();
      return `${tool.label}: ${label} · Size ${String(this.labelSize())}`;
    }
    if (tool.id === 'wilds') {
      const style = this.wildsMode() === 'erase' ? (this.wildsEffect() === 'cracks' ? 'Erase cracks' : 'Erase')
        : this.wildsEffect() === 'cracks' ? 'Cracks' : WILDS_STYLES.find((entry) => entry.value === this.wildsStyle())?.label ?? '';
      return `Wilds brush: ${style} · Size ${size}`;
    }
    if (this.paintMode() === 'bucket') return `Bucket fill: ${tool.label}`;
    const kind = tool.group === 'terrain' ? 'Terrain brush' : 'Biome brush';
    return `${kind}: ${tool.label} · Size ${size}`;
  });

  selectTool(id: ToolId): void {
    this.setLegendEditing(false);
    const tool = ALL_TOOLS.find((t) => t.id === id);
    if (!tool) return;
    if (tool.id !== this.activeToolId()) this.cancelFreehandPath();
    if (tool.id !== this.activeToolId()) this.endScatterStroke();
    // A tool switch ends a drag like a release, and finishes a draft unless Draw path stays active.
    this.endSymbolDrag();
    this.endPathDrag();
    this.endLabelDrag();
    this.endRegionDrag();
    if (tool.id !== 'draw-region' && this.draftRegion()) this.finishRegion();
    if (tool.id !== 'draw-path' && this.draftPath()) this.finishPath();
    if (tool.id !== this.activeToolId()) this.clearMeasurement();
    this.activeToolIdState.set(tool.id);
    this.labelMessageState.set('');
    this.regionMessageState.set('');
    if (tool.id !== 'select-symbol') this.setSelection(-1);
    if (tool.id !== 'select-path') this.setPathSelection(-1);
    if (tool.id !== 'select-label') this.setLabelSelection(-1);
    if (tool.id !== 'select-region') this.setRegionSelection(-1);
  }

  private readonly draftRegionState = signal<readonly Point[] | null>(null);
  readonly draftRegion = this.draftRegionState.asReadonly();
  private readonly drawRegionStyleState = signal<Readonly<RegionStyle>>({
    kind: DEFAULT_REGION_KIND, color: DEFAULT_REGION_COLOR, borderStyle: defaultRegionBorder(DEFAULT_REGION_KIND),
  });
  readonly drawRegionStyle = this.drawRegionStyleState.asReadonly();
  readonly draftRegionPreview = computed<PlacedRegion | null>(() => {
    const points = this.draftRegion();
    return points && points.length >= MIN_REGION_POINTS
      ? { ...this.drawRegionStyle(), points: [...points] } : null;
  });
  private readonly selectedRegionIndexState = signal(-1);
  readonly selectedRegionIndex = this.selectedRegionIndexState.asReadonly();
  private readonly regionsRevision = signal(0);
  readonly selectedRegion = computed(() => {
    this.regionsRevision();
    return this.project.regions[this.selectedRegionIndex()] ?? null;
  });
  private readonly regionDragPreviewState = signal<PlacedRegion | null>(null);
  readonly regionDragPreview = this.regionDragPreviewState.asReadonly();
  private regionDrag: RegionDrag | null = null;
  private readonly regionsSubject = new Subject<void>();
  readonly regionsChanged = this.regionsSubject.asObservable();
  private readonly regionMessageState = signal('');
  readonly regionMessage = this.regionMessageState.asReadonly();

  addRegionPoint(point: Point): void {
    if (this.activeToolId() !== 'draw-region' || !this.regionEditable() ||
        !isFinitePoint(point) || !isInsideMap(this.project, point)) return;
    const draft = this.draftRegion();
    if (!draft) {
      if (this.project.regions.length >= MAX_REGIONS) {
        this.regionMessageState.set(`Region not drawn: the map already has ${MAX_REGIONS} regions.`);
        return;
      }
      this.regionMessageState.set('');
      this.draftRegionState.set([{ ...point }]);
      this.emitRegions();
      return;
    }
    if (hitTestHandle([draft[0]], point, this.viewScale()) >= 0) {
      if (draft.length >= MIN_REGION_POINTS) this.finishRegion();
      return;
    }
    if (draft.length >= MAX_REGION_POINTS ||
        Math.hypot(point.x - draft[draft.length - 1].x, point.y - draft[draft.length - 1].y) <= PATH_MIN_POINT_SPACING_PX / this.viewScale()) return;
    this.draftRegionState.set([...draft, { ...point }]);
    this.emitRegions();
  }

  finishRegion(): boolean {
    const draft = this.draftRegion();
    if (!draft) return false;
    this.draftRegionState.set(null);
    if (draft.length >= MIN_REGION_POINTS && this.regionEditable() && this.project.regions.length < MAX_REGIONS) {
      const region: PlacedRegion = {
        ...this.drawRegionStyle(), points: copyPoints(draft),
      };
      this.project.regions.push(region);
      this.pushHistory({ type: 'region-add', index: this.project.regions.length - 1, region });
      this.syncHistory();
    }
    this.emitRegions();
    return true;
  }

  cancelRegion(): boolean {
    if (!this.draftRegion()) return false;
    this.draftRegionState.set(null);
    this.emitRegions();
    return true;
  }

  selectRegionAt(point: Point): void {
    if (this.activeToolId() !== 'select-region' || !this.regionEditable() || !isFinitePoint(point)) return;
    this.endRegionDrag();
    const index = this.selectedRegionIndex();
    const selected = this.project.regions[index];
    if (selected) {
      const pointIndex = hitTestHandle(selected.points, point, this.viewScale());
      if (pointIndex >= 0) {
        this.regionDrag = { index, pointIndex, start: { ...point }, before: copyPlacedRegion(selected) };
        return;
      }
    }
    this.setRegionSelection(hitTestRegion(this.project.regions, point, this.viewScale()));
  }

  dragRegionPoint(point: Point): void {
    const drag = this.regionDrag;
    if (!drag || this.activeToolId() !== 'select-region' || !this.regionEditable() || !isFinitePoint(point)) return;
    const preview = copyPlacedRegion(drag.before);
    const origin = drag.before.points[drag.pointIndex];
    preview.points[drag.pointIndex] = clampToMap(this.project, {
      x: origin.x + point.x - drag.start.x, y: origin.y + point.y - drag.start.y,
    });
    this.regionDragPreviewState.set(preview);
    this.emitRegions();
  }

  endRegionDrag(): void {
    const drag = this.regionDrag, preview = this.regionDragPreview();
    this.regionDrag = null;
    this.regionDragPreviewState.set(null);
    if (!drag || !preview) return;
    if (this.regionEditable() && this.project.regions[drag.index] && !samePoints(preview.points, drag.before.points)) {
      this.project.regions[drag.index] = preview;
      this.pushHistory({ type: 'region-edit', index: drag.index, before: drag.before, after: preview });
      this.syncHistory();
    }
    this.emitRegions();
  }

  cancelRegionDrag(): void {
    this.regionDrag = null;
    this.regionDragPreviewState.set(null);
    this.emitRegions();
  }

  deleteSelectedRegion(): boolean {
    if (this.activeToolId() !== 'select-region' || !this.regionEditable()) return false;
    this.endRegionDrag();
    const index = this.selectedRegionIndex();
    if (!this.project.regions[index]) return false;
    const [region] = this.project.regions.splice(index, 1);
    this.pushHistory({ type: 'region-delete', index, region });
    this.selectedRegionIndexState.set(-1);
    this.syncHistory();
    this.emitRegions();
    return true;
  }

  setRegionKind(input: unknown): boolean {
    return this.activeToolId() === 'select-region' && isRegionKind(input) &&
      this.editRegionStyle({ kind: input, borderStyle: defaultRegionBorder(input) });
  }

  setRegionColor(input: unknown): boolean {
    return isRegionColor(input) && this.editRegionStyle({ color: input });
  }

  setRegionBorderStyle(input: unknown): boolean {
    return isRegionBorderStyle(input) && this.editRegionStyle({ borderStyle: input });
  }

  setRegionBorderColor(input: unknown): boolean {
    return (input === undefined || isRegionCustomColor(input)) && this.editRegionStyle({ borderColor: input });
  }

  setRegionFillColor(input: unknown): boolean {
    return (input === undefined || isRegionCustomColor(input)) && this.editRegionStyle({ fillColor: input });
  }

  setRegionBorderWidth(input: unknown): boolean {
    return isRegionBorderWidth(input) && this.editRegionStyle({ borderWidth: input });
  }

  setRegionFillOpacity(input: unknown): boolean {
    return isRegionFillOpacity(input) && this.editRegionStyle({ fillOpacity: input });
  }

  private editRegionStyle(style: Partial<RegionStyle>): boolean {
    if (!this.regionEditable()) return false;
    if (this.activeToolId() === 'draw-region') {
      const before = this.drawRegionStyle(), after = this.updatedRegionStyle(before, style);
      if (this.sameRegionStyle(before, after)) return false;
      this.drawRegionStyleState.set(after);
      if (this.draftRegionPreview()) this.emitRegions();
      return true;
    }
    if (this.activeToolId() !== 'select-region' || !this.regionEditable()) return false;
    this.endRegionDrag();
    const index = this.selectedRegionIndex(), before = this.project.regions[index];
    if (!before || (style.kind !== undefined && style.kind === before.kind)) return false;
    const after = this.updatedRegionStyle(copyPlacedRegion(before), style);
    if (this.sameRegionStyle(before, after)) return false;
    this.project.regions[index] = after;
    this.pushHistory({ type: 'region-edit', index, before, after });
    this.syncHistory();
    this.emitRegions();
    return true;
  }

  private updatedRegionStyle<T extends RegionStyle>(before: T, style: Partial<RegionStyle>): T {
    const after = { ...before, ...style };
    if (after.borderColor === undefined) delete after.borderColor;
    if (after.fillColor === undefined) delete after.fillColor;
    return after;
  }

  private sameRegionStyle(a: RegionStyle, b: RegionStyle): boolean {
    if (this.theme() === 'parchment-tinted' &&
        ((a.fillColor === undefined) !== (b.fillColor === undefined) ||
         (a.borderColor === undefined) !== (b.borderColor === undefined))) return false;
    if ((a.fillColor !== undefined && b.fillColor === undefined) ||
        (a.borderColor !== undefined && b.borderColor === undefined)) return false;
    return a.kind === b.kind && a.color === b.color && a.borderStyle === b.borderStyle &&
      (a.borderWidth ?? DEFAULT_REGION_BORDER_WIDTH) === (b.borderWidth ?? DEFAULT_REGION_BORDER_WIDTH) &&
      (a.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY) === (b.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY) &&
      (a.fillColor ?? regionPaletteColor(a.color)).toLowerCase() ===
        (b.fillColor ?? regionPaletteColor(b.color)).toLowerCase() &&
      (a.borderColor ?? regionThemeBorderColor(a.color, this.theme())).toLowerCase() ===
        (b.borderColor ?? regionThemeBorderColor(b.color, this.theme())).toLowerCase();
  }

  private regionEditable(): boolean {
    return !this.isLayerHidden('regions') && !this.isLayerLocked('regions');
  }

  private setRegionSelection(index: number): void {
    if (this.selectedRegionIndex() === index) return;
    this.selectedRegionIndexState.set(index);
    this.emitRegions();
  }

  private emitRegions(): void {
    this.regionsRevision.update((v) => v + 1);
    this.metadataRevision.update((v) => v + 1);
    this.regionsSubject.next();
  }

  /** Add label: appends one label with the current text and style, centred at a point inside the map. */
  placeLabel(p: Point): void {
    if (this.activeToolId() !== 'add-label' || !isFinitePoint(p) || this.isLayerLocked('labels')) return;
    if (!isInsideMap(this.project, p)) return;
    const text = normalizeLabelText(this.labelText());
    if (text === null) {
      this.labelMessageState.set(LABEL_TEXT_MESSAGE);
      return;
    }
    const labels = this.project.labels;
    if (labels.length >= MAX_LABELS) {
      this.labelMessageState.set(LABEL_LIMIT_MESSAGE);
      return;
    }
    const label: PlacedLabel = { text, x: p.x, y: p.y, ...this.labelStyle() };
    // Only a curved label carries the key, so straight labels keep exactly the ten fields.
    const curve = this.labelCurve();
    if (curve !== 0) label.curve = curve;
    labels.push(label);
    // ProjectHistory.push deep-copies every entry, so the live label can be passed as is.
    this.pushHistory({ type: 'label-add', index: labels.length - 1, label });
    this.syncHistory();
    this.labelMessageState.set('');
    this.labelsSubject.next();
  }

  /** Select label: selects the topmost label under the point (or none), loads its style and starts a drag. */
  selectLabelAt(p: Point): void {
    if (this.activeToolId() !== 'select-label' || !isFinitePoint(p)) return;
    // Items of a hidden (L1) or locked (L2) layer are not hit-tested.
    if (this.isLayerHidden('labels') || this.isLayerLocked('labels')) return;
    this.endLabelDrag();
    const index = hitTestLabel(this.project.labels, p, this.viewScale(), labelFontMetrics);
    this.setLabelSelection(index);
    if (index < 0) return;
    const label = this.project.labels[index];
    this.loadLabelControls(label);
    this.labelDrag = { index, start: { x: p.x, y: p.y }, origin: { x: label.x, y: label.y } };
  }

  private loadLabelControls(label: PlacedLabel): void {
    // Selecting loads the label's text and style into the controls (no history entry).
    this.labelTextState.set(label.text);
    this.labelSizeState.set(normalizeLabelSize(label.size, this.labelSize()));
    if (isLabelFont(label.font)) this.labelFontState.set(label.font);
    this.labelBoldState.set(label.bold === true);
    this.labelItalicState.set(label.italic === true);
    if (isLabelColor(label.color)) this.labelColorState.set(label.color);
    this.labelHaloState.set(label.halo === true);
    this.labelBackgroundState.set(effectiveLabelBackground(label));
    this.labelLetterSpacingState.set(normalizeLabelLetterSpacing(label.letterSpacing, this.labelLetterSpacing()));
    this.labelCurveState.set(normalizeLabelCurve(labelCurve(label), 0));
  }

  /** Moves the dragged label to its press-time anchor plus the pointer delta, clamped to the map. */
  dragLabel(p: Point): void {
    const drag = this.labelDrag;
    if (!drag || !isFinitePoint(p) || this.isLayerLocked('labels')) return;
    const label = this.project.labels[drag.index];
    if (!label) return;
    const next = clampToMap(this.project, {
      x: drag.origin.x + (p.x - drag.start.x),
      y: drag.origin.y + (p.y - drag.start.y),
    });
    if (label.x !== next.x || label.y !== next.y) this.documentChanged();
    label.x = next.x;
    label.y = next.y;
    this.labelsSubject.next();
  }

  /** Ends a label drag, committing one edit entry only if the position changed. */
  endLabelDrag(): void {
    const drag = this.labelDrag;
    if (!drag) return;
    this.labelDrag = null;
    const label = this.project.labels[drag.index];
    if (!label || (label.x === drag.origin.x && label.y === drag.origin.y)) return;
    const before = { ...copyPlacedLabel(label), x: drag.origin.x, y: drag.origin.y };
    this.pushHistory({ type: 'label-edit', index: drag.index, before, after: label }, true);
    this.syncHistory();
  }

  /** Erase label: removes the topmost label under the point as one undo entry. */
  eraseLabelAt(p: Point): void {
    if (this.activeToolId() !== 'erase-label' || !isFinitePoint(p) || this.isLayerHidden('labels')) return;
    if (this.isLayerLocked('labels')) return;
    const index = hitTestLabel(this.project.labels, p, this.viewScale(), labelFontMetrics);
    if (index < 0) return;
    this.removeLabel(index);
  }

  /** Deletes the selected label while Select label is active. Returns whether it deleted one. */
  deleteSelectedLabel(): boolean {
    if (this.activeToolId() !== 'select-label' || this.isLayerHidden('labels') || this.isLayerLocked('labels')) {
      return false;
    }
    const index = this.selectedLabelIndex();
    if (!this.project.labels[index]) return false;
    this.endLabelDrag();
    this.selectedLabelIndexState.set(-1);
    this.removeLabel(index);
    return true;
  }

  /**
   * Sets the text for new labels, or edits the selected label's text. Without a selection an unusable
   * text sets '' (Add label then places nothing); with a selection it is rejected. Non-strings are ignored.
   */
  setLabelText(input: unknown): void {
    if (typeof input !== 'string') return;
    const text = normalizeLabelText(input);
    const label = this.selectedLabelForEdit();
    if (!label) {
      this.labelTextState.set(text ?? '');
      return;
    }
    if (text === null) {
      this.labelTextState.set(label.text);
      return;
    }
    this.labelTextState.set(text);
    this.applyLabelEdit({ text });
  }

  setLabelSize(input: unknown): void {
    const size = normalizeLabelSize(input, NaN);
    if (Number.isNaN(size)) return;
    this.styleLabel(() => this.labelSizeState.set(size), { size });
  }

  setLabelLetterSpacing(input: unknown): void {
    const letterSpacing = normalizeLabelLetterSpacing(input, NaN);
    if (Number.isNaN(letterSpacing)) return;
    this.styleLabel(() => this.labelLetterSpacingState.set(letterSpacing), { letterSpacing });
  }

  setLabelCurve(input: unknown): void {
    const curve = normalizeLabelCurve(input, NaN);
    if (Number.isNaN(curve) || this.selectedItemNotesReadOnly()) return;
    const background = this.labelBackground();
    const clearBanner = curve !== 0 && background !== 'none' && background !== 'halo';
    const patch: Partial<LabelStyle> = clearBanner ? { curve, background: undefined } : { curve };
    this.styleLabel(() => {
      this.labelCurveState.set(curve);
      if (clearBanner) this.labelBackgroundState.set(this.labelHalo() ? 'halo' : 'none');
    }, patch);
  }

  setLabelFont(input: unknown): void {
    if (!isLabelFont(input)) return;
    this.styleLabel(() => this.labelFontState.set(input), { font: input });
  }

  setLabelColor(input: unknown): void {
    if (!isLabelColor(input)) return;
    this.styleLabel(() => this.labelColorState.set(input), { color: input });
  }

  setLabelBold(input: unknown): void {
    if (typeof input !== 'boolean') return;
    this.styleLabel(() => this.labelBoldState.set(input), { bold: input });
  }

  setLabelItalic(input: unknown): void {
    if (typeof input !== 'boolean') return;
    this.styleLabel(() => this.labelItalicState.set(input), { italic: input });
  }

  setLabelHalo(input: unknown): void {
    if (typeof input !== 'boolean') return;
    this.setLabelBackground(input ? 'halo' : 'none');
  }

  setLabelBackground(input: unknown): void {
    if (!isLabelBackground(input) || this.selectedItemNotesReadOnly()) return;
    const banner = input !== 'none' && input !== 'halo';
    if (banner && !this.labelBannersAllowed()) return;
    const current = this.selectedLabelForEdit();
    if ((current ? effectiveLabelBackground(current) : this.labelBackground()) === input) return;
    this.styleLabel(() => {
      this.labelBackgroundState.set(input);
      if (!banner) this.labelHaloState.set(input === 'halo');
    }, banner ? { background: input } : { halo: input === 'halo', background: undefined });
  }

  /**
   * Sets one default; with a selected label it edits that field. applyLabelEdit ends an open drag
   * first, but only when the value really changes.
   */
  private styleLabel(setDefault: () => void, patch: Partial<LabelStyle>): void {
    setDefault();
    this.applyLabelEdit(patch);
  }

  private labelStyle(): LabelStyle {
    return {
      size: this.labelSize(),
      font: this.labelFont(),
      bold: this.labelBold(),
      italic: this.labelItalic(),
      color: this.labelColor(),
      halo: this.labelHalo(),
      letterSpacing: this.labelLetterSpacing(),
      ...(this.labelBackground() !== (this.labelHalo() ? 'halo' : 'none')
        ? { background: this.labelBackground() } : {}),
    };
  }

  /** The selected label while Select label is active and Labels is not locked, or null. */
  private selectedLabelForEdit(): PlacedLabel | null {
    if (this.activeToolId() !== 'select-label' || this.isLayerLocked('labels')) return null;
    return this.project.labels[this.selectedLabelIndex()] ?? null;
  }

  /** Edits the selected label as one label-edit entry, only if a patched field differs. */
  private applyLabelEdit(patch: Partial<PlacedLabel>): void {
    const index = this.selectedLabelIndex();
    const current = this.selectedLabelForEdit();
    if (!current) return;
    const keys = Object.keys(patch) as (keyof PlacedLabel)[];
    // The curve compares as read (an absent key is 0), so setting 0 on a straight label is a no-op.
    const differs = (k: keyof PlacedLabel): boolean =>
      k === 'curve' ? labelCurve(current) !== labelCurve(patch) : current[k] !== patch[k];
    if (!keys.some(differs)) return;
    // Only a real change ends an open drag (as its own entry), so a repeated value never commits a move early.
    this.endLabelDrag();
    const label = this.project.labels[index];
    if (!label) return;
    const before = copyPlacedLabel(label);
    // The shared copy drops a curve of 0, so straightening removes the key.
    const after: PlacedLabel = copyPlacedLabel({ ...before, ...patch });
    this.project.labels[index] = after;
    this.pushHistory({ type: 'label-edit', index, before, after });
    this.syncHistory();
    this.labelsSubject.next();
  }

  setFreehandEnabled(enabled: boolean): void {
    if (enabled === this.freehandEnabled()) return;
    this.cancelFreehandPath();
    if (enabled) this.finishPath();
    this.freehandEnabledState.set(enabled);
  }

  setPathWobble(input: unknown): void {
    if (input === 'off' || input === 'low' || input === 'high') this.pathWobbleState.set(input);
  }

  freehandPathActive(): boolean { return this.freehand !== null; }

  freehandPathPreview(): PlacedPath | null {
    const stroke = this.freehand;
    if (!stroke || stroke.distance <= PATH_MIN_POINT_SPACING_PX) return null;
    const points = stroke.samples.previewPoints();
    return this.continuedRiverPreview(stroke.continuation, points) ??
      { kind: stroke.kind, width: stroke.width, ...this.pathOverrides(stroke), geometry: 'linear', points };
  }

  /** The index of the river a stroke or draft continues while its combined preview replaces it on screen, or -1. */
  continuedPathIndex(): number {
    const stroke = this.freehand;
    if (stroke) {
      return stroke.continuation && stroke.distance > PATH_MIN_POINT_SPACING_PX &&
        this.continuedRiverPreview(stroke.continuation, stroke.samples.previewPoints()) ? stroke.continuation.index : -1;
    }
    const draft = this.draftPath();
    const continuation = this.draftRiverContinuation();
    return continuation && draft && draft.length >= MIN_PATH_POINTS &&
      this.continuedRiverPreview(continuation, draft) ? continuation.index : -1;
  }

  /** The combined river, or null when the continuation no longer applies (a new path is drawn instead). */
  private continuedRiverPreview(continuation: RiverContinuation | null, stroke: readonly Point[]): PlacedPath | null {
    if (!continuation || this.project.paths[continuation.index] !== continuation.path || this.isLayerHidden('paths')) return null;
    const points = continuedRiverPoints(continuation, stroke, PATH_MIN_POINT_SPACING_PX / this.viewScale());
    return points ? { ...copyPath(continuation.path), points } : null;
  }

  /** A click draft continues its river only while River is still the active kind. */
  private draftRiverContinuation(): RiverContinuation | null {
    return this.activePathKind() === 'river' ? this.draftContinuation : null;
  }

  /**
   * The river whose first or last point lies within max(12 screen px, half its width) of p, while drawing a river
   * on a visible, unlocked Paths layer. The nearest end wins; ties go to the topmost river.
   */
  private riverContinuationAt(p: Point): RiverContinuation | null {
    if (this.activePathKind() !== 'river' || this.isLayerHidden('paths') || this.isLayerLocked('paths')) return null;
    const scale = this.viewScale();
    let best: RiverContinuation | null = null;
    let bestDistance = Infinity;
    for (const [index, path] of this.project.paths.entries()) {
      if (path.kind !== 'river' || path.points.length === 0) continue;
      const reach = Math.max(12 / scale, path.width / 2);
      const ends = [['source', path.points[0]], ['mouth', path.points[path.points.length - 1]]] as const;
      for (const [end, q] of ends) {
        const distance = Math.hypot(p.x - q.x, p.y - q.y);
        if (distance <= reach && distance <= bestDistance) {
          best = { index, path, end };
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  /** Commits a continued river as one path-edit entry; false when it no longer applies (a new river is added instead). */
  private commitRiverContinuation(continuation: RiverContinuation | null, stroke: readonly Point[]): boolean {
    const after = this.continuedRiverPreview(continuation, stroke);
    if (!continuation || !after) return false;
    const before = copyPath(continuation.path);
    this.project.paths[continuation.index] = after;
    this.pushHistory({ type: 'path-edit', index: continuation.index, before, after });
    this.syncHistory();
    return true;
  }

  beginFreehandPath(mapPoint: Point, screenPoint: Point): boolean {
    if (this.freehand || !this.freehandAllowed() || !isFinitePoint(mapPoint) ||
        !isFinitePoint(screenPoint) || !isInsideMap(this.project, mapPoint)) return false;
    const wobble = this.pathWobble();
    this.freehand = {
      samples: new FreehandPathSamples(mapPoint, this.viewScale()), start: { ...screenPoint }, distance: 0,
      kind: this.activePathKind(), width: this.pathWidth(), wobble, seed: wobble === 'off' ? 0 : this.freehandSeed(),
      ...this.pathOverrides(), continuation: this.riverContinuationAt(mapPoint),
    };
    return true;
  }

  extendFreehandPath(mapPoint: Point, screenPoint: Point): void {
    const stroke = this.freehand;
    if (!stroke || !isFinitePoint(mapPoint) || !isFinitePoint(screenPoint)) return;
    stroke.distance = Math.max(stroke.distance, Math.hypot(screenPoint.x - stroke.start.x, screenPoint.y - stroke.start.y));
    stroke.samples.append(clampToMap(this.project, mapPoint));
    this.pathsSubject.next();
  }

  finishFreehandPath(mapPoint: Point, screenPoint: Point): boolean {
    const stroke = this.freehand;
    if (!stroke) return false;
    const allowed = this.freehandAllowed() && isFinitePoint(mapPoint) && isFinitePoint(screenPoint);
    if (allowed) this.extendFreehandPath(mapPoint, screenPoint);
    this.freehand = null;
    if (allowed && stroke.distance > PATH_MIN_POINT_SPACING_PX) {
      let points = stroke.samples.finish(stroke.kind, stroke.wobble, stroke.seed).map((p) => clampToMap(this.project, p));
      if (points.length && !points.some((p) => p.x !== points[0].x || p.y !== points[0].y)) {
        points = stroke.samples.finish(stroke.kind);
      }
      if (points.length >= MIN_PATH_POINTS && !this.commitRiverContinuation(stroke.continuation, points)) {
        const path: PlacedPath = { kind: stroke.kind, width: stroke.width, ...this.pathOverrides(stroke), geometry: 'linear', points };
        this.project.paths.push(path);
        this.pushHistory({ type: 'path-add', index: this.project.paths.length - 1, path });
        this.syncHistory();
      }
    }
    this.pathsSubject.next();
    return true;
  }

  cancelFreehandPath(): boolean {
    if (!this.freehand) return false;
    this.freehand = null;
    this.pathsSubject.next();
    return true;
  }

  private freehandAllowed(): boolean {
    return this.activeToolId() === 'draw-path' && this.freehandEnabled() && !this.modalDialogOpen() &&
      !this.isLayerLocked('paths') && this.project.paths.length < MAX_PATHS;
  }

  /** Draw path: appends a point inside the map to the draft, starting one if needed. */
  addPathPoint(p: Point): void {
    if (this.freehandEnabled()) return;
    if (this.activeToolId() !== 'draw-path' || !isFinitePoint(p) || this.isLayerLocked('paths')) return;
    if (!isInsideMap(this.project, p)) return;
    const draft = this.draftPath();
    const point = { x: p.x, y: p.y };
    if (!draft) {
      if (this.project.paths.length >= MAX_PATHS) return;
      this.draftContinuation = this.riverContinuationAt(point);
      this.draftPathState.set([point]);
      this.pathsSubject.next();
      return;
    }
    if (draft.length >= MAX_PATH_POINTS) return;
    const last = draft[draft.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) <= PATH_MIN_POINT_SPACING_PX / this.viewScale()) return;
    this.draftPathState.set([...draft, point]);
    this.pathsSubject.next();
  }

  /** Ends the draft: a valid one becomes a path (one undo entry). Returns whether a draft existed. */
  finishPath(): boolean {
    const draft = this.draftPath();
    if (!draft) return false;
    const continuation = this.draftRiverContinuation();
    this.draftPathState.set(null);
    this.draftContinuation = null;
    const paths = this.project.paths;
    // Locking Paths finishes the draft first, so a draft left here while locked is dropped.
    if (draft.length >= MIN_PATH_POINTS && paths.length < MAX_PATHS && !this.isLayerLocked('paths') &&
        !this.commitRiverContinuation(continuation, draft)) {
      const path: PlacedPath = {
        kind: this.activePathKind(),
        width: this.pathWidth(),
        ...this.pathOverrides(),
        points: copyPoints(draft),
      };
      paths.push(path);
      this.pushHistory({ type: 'path-add', index: paths.length - 1, path });
      this.syncHistory();
    }
    this.pathsSubject.next();
    return true;
  }

  /** Discards the draft. Returns whether a draft existed. */
  cancelPath(): boolean {
    if (!this.draftPath()) return false;
    this.draftPathState.set(null);
    this.draftContinuation = null;
    this.pathsSubject.next();
    return true;
  }

  /** Select path: drags a handle of the selected path, or selects the topmost path under the point. */
  selectPathAt(p: Point): void {
    if (this.activeToolId() !== 'select-path' || !isFinitePoint(p)) return;
    // Items of a hidden (L1) or locked (L2) layer are not hit-tested, handles included.
    if (this.isLayerHidden('paths') || this.isLayerLocked('paths')) return;
    this.endPathDrag();
    const scale = this.viewScale();
    const start = { x: p.x, y: p.y };
    const selectedIndex = this.selectedPathIndex();
    const selected = this.project.paths[selectedIndex];
    if (selected) {
      const pointIndex = hitTestHandle(selected.points, p, scale);
      if (pointIndex >= 0) {
        this.pathDrag = { mode: 'point', index: selectedIndex, pointIndex, start, before: copyPath(selected) };
        return;
      }
    }
    const index = hitTestPath(this.project.paths, p, scale);
    this.setPathSelection(index);
    if (index < 0) return;
    const path = this.project.paths[index];
    // Selecting loads the path's style into the controls (no history entry).
    this.activePathKindState.set(path.kind);
    this.pathWidthState.set(normalizePathWidth(path.width, this.pathWidth()));
    this.loadPathOverrides(path);
    this.pathDrag = { mode: 'whole', index, pointIndex: -1, start, before: copyPath(path) };
  }

  /** Moves the dragged control point or the whole path by the pointer delta, kept inside the map. */
  dragPath(p: Point): void {
    const drag = this.pathDrag;
    if (!drag || !isFinitePoint(p) || this.isLayerLocked('paths')) return;
    const path = this.project.paths[drag.index];
    if (!path) return;
    const previous = copyPoints(path.points);
    const dx = p.x - drag.start.x;
    const dy = p.y - drag.start.y;
    const before = drag.before.points;
    if (drag.mode === 'point') {
      const origin = before[drag.pointIndex];
      if (!origin || !path.points[drag.pointIndex]) return;
      path.points[drag.pointIndex] = clampToMap(this.project, { x: origin.x + dx, y: origin.y + dy });
    } else {
      const xs = before.map((q) => q.x);
      const ys = before.map((q) => q.y);
      const cx = Math.min(Math.max(dx, -Math.min(...xs)), this.project.width - Math.max(...xs));
      const cy = Math.min(Math.max(dy, -Math.min(...ys)), this.project.height - Math.max(...ys));
      path.points = before.map((q) => ({ x: q.x + cx, y: q.y + cy }));
    }
    if (!samePoints(previous, path.points)) this.documentChanged();
    this.pathsSubject.next();
  }

  /** Ends a path drag, committing one edit entry only if a point changed. */
  endPathDrag(): void {
    const drag = this.pathDrag;
    if (!drag) return;
    this.pathDrag = null;
    const path = this.project.paths[drag.index];
    if (!path || samePoints(path.points, drag.before.points)) return;
    this.pushHistory({ type: 'path-edit', index: drag.index, before: drag.before, after: copyPath(path) }, true);
    this.syncHistory();
  }

  /** Erase path: removes the topmost path under the point as one undo entry. */
  erasePathAt(p: Point): void {
    if (this.activeToolId() !== 'erase-path' || !isFinitePoint(p) || this.isLayerHidden('paths')) return;
    if (this.isLayerLocked('paths')) return;
    const index = hitTestPath(this.project.paths, p, this.viewScale());
    if (index < 0) return;
    this.removePath(index);
  }

  /** Deletes the selected path while Select path is active. Returns whether it deleted one. */
  deleteSelectedPath(): boolean {
    if (this.activeToolId() !== 'select-path' || this.isLayerHidden('paths') || this.isLayerLocked('paths')) return false;
    const index = this.selectedPathIndex();
    if (!this.project.paths[index]) return false;
    this.endPathDrag();
    this.selectedPathIndexState.set(-1);
    this.removePath(index);
    return true;
  }

  /** Sets the path kind default; under Select path it also restyles the selected path. */
  selectPathKind(kind: unknown): void {
    if (!isPathKind(kind)) return;
    this.endPathDrag();
    const previous = this.activePathKind();
    const changed = previous !== kind;
    this.activePathKindState.set(kind);
    let width: number | undefined;
    if (changed) {
      const overrides = this.pathOverrides();
      if (!pathKindHasLineStyle(kind) || overrides.lineStyle === defaultPathLineStyle(kind)) delete overrides.lineStyle;
      if (this.theme() !== 'parchment-tinted' &&
          overrides.color?.toLowerCase() === pathThemeColor(kind, this.theme()).toLowerCase()) delete overrides.color;
      if (kind !== 'cliff') delete overrides.cliffSide;
      this.loadPathOverrides(overrides);
      // A width still at the previous kind's default follows the new kind's default (14 for cliffs).
      if (this.pathWidth() === defaultPathWidth(previous) && defaultPathWidth(kind) !== this.pathWidth()) {
        width = defaultPathWidth(kind);
        this.pathWidthState.set(width);
      }
    }
    this.applyPathStyle(width === undefined ? { kind } : { kind, width }, changed);
  }

  /** Sets the path width default; under Select path it also restyles the selected path. */
  setPathWidth(input: unknown): void {
    const width = normalizePathWidth(input, NaN);
    if (Number.isNaN(width)) return;
    this.endPathDrag();
    const changed = this.pathWidth() !== width;
    this.pathWidthState.set(width);
    this.applyPathStyle({ width }, changed);
  }

  setPathLineStyle(input: unknown): void {
    if (!isPathLineStyle(input) || !pathKindHasLineStyle(this.activePathKind())) return;
    this.endPathDrag();
    const lineStyle = input === defaultPathLineStyle(this.activePathKind()) ? undefined : input;
    const changed = this.pathLineStyleState() !== lineStyle;
    this.pathLineStyleState.set(lineStyle);
    this.applyPathStyle({ lineStyle }, changed);
  }

  /** Sets the drop side of cliffs; under Select path it also flips the selected cliff (one undo step). */
  setPathCliffSide(input: unknown): void {
    if ((input !== 'left' && input !== 'right') || this.activePathKind() !== 'cliff') return;
    this.endPathDrag();
    const cliffSide = input === 'left' ? input : undefined;
    const changed = this.pathCliffSideState() !== cliffSide;
    this.pathCliffSideState.set(cliffSide);
    this.applyPathStyle({ cliffSide }, changed);
  }

  setPathColorMode(input: unknown): void {
    if (input !== 'theme' && input !== 'custom') return;
    this.pathColorModeState.set(input);
    if (input === 'theme') {
      this.endPathDrag();
      const changed = this.pathColorState() !== undefined;
      this.pathColorState.set(undefined);
      this.applyPathStyle({ color: undefined }, changed);
    }
  }

  setPathColor(input: unknown): void {
    if (!isPathColor(input)) return;
    this.endPathDrag();
    const color = this.theme() !== 'parchment-tinted' &&
      input.toLowerCase() === pathThemeColor(this.activePathKind(), this.theme()).toLowerCase() ? undefined : input;
    const changed = this.pathColorState()?.toLowerCase() !== color?.toLowerCase();
    this.pathColorState.set(color);
    this.pathColorModeState.set(color ? 'custom' : 'theme');
    this.applyPathStyle({ color }, changed);
  }

  clickPathPreview(): PlacedPath | null {
    const points = this.draftPath();
    if (points && points.length >= MIN_PATH_POINTS) {
      const continued = this.continuedRiverPreview(this.draftRiverContinuation(), points);
      if (continued) return continued;
    }
    return points && points.length >= MIN_PATH_POINTS
      ? { kind: this.activePathKind(), width: this.pathWidth(), points: copyPoints(points), ...this.pathOverrides() }
      : null;
  }

  private pathOverrides(source: { lineStyle?: PathLineStyle; color?: string; cliffSide?: 'left' } = {
    lineStyle: this.pathLineStyleState(), color: this.pathColorState(), cliffSide: this.pathCliffSideState(),
  }): Pick<PlacedPath, 'lineStyle' | 'color' | 'cliffSide'> {
    return {
      ...(source.lineStyle !== undefined ? { lineStyle: source.lineStyle } : {}),
      ...(source.color !== undefined ? { color: source.color } : {}),
      ...(source.cliffSide !== undefined ? { cliffSide: source.cliffSide } : {}),
    };
  }

  private loadPathOverrides(path: Pick<PlacedPath, 'lineStyle' | 'color' | 'cliffSide'>): void {
    this.pathCliffSideState.set(path.cliffSide);
    this.pathLineStyleState.set(path.lineStyle);
    this.pathColorState.set(path.color);
    this.pathColorModeState.set(path.color ? 'custom' : 'theme');
  }

  private applyPathStyle(
    style: Partial<Pick<PlacedPath, 'kind' | 'width' | 'lineStyle' | 'color' | 'cliffSide'>>, defaultChanged: boolean,
  ): void {
    const tool = this.activeToolId();
    if (tool === 'draw-path') {
      if (defaultChanged && this.draftPath()) this.pathsSubject.next();
      return;
    }
    if (tool !== 'select-path' || this.isLayerLocked('paths')) return;
    const index = this.selectedPathIndex();
    const path = this.project.paths[index];
    if (!path) return;
    const kind = style.kind ?? path.kind;
    const width = style.width ?? path.width;
    const before = copyPath(path);
    const after: PlacedPath = { ...copyPath(path), ...style, kind, width };
    if (style.kind !== undefined && style.kind !== path.kind) {
      if (!pathKindHasLineStyle(kind) || after.lineStyle === defaultPathLineStyle(kind)) delete after.lineStyle;
      if (this.theme() !== 'parchment-tinted' &&
          after.color?.toLowerCase() === pathThemeColor(kind, this.theme()).toLowerCase()) delete after.color;
    }
    if (after.lineStyle === undefined) delete after.lineStyle;
    if (after.color === undefined) delete after.color;
    if (kind !== 'cliff' || after.cliffSide !== 'left') delete after.cliffSide;
    if (kind === path.kind && width === path.width && after.lineStyle === path.lineStyle &&
      after.cliffSide === path.cliffSide && after.color?.toLowerCase() === path.color?.toLowerCase()) return;
    this.loadPathOverrides(after);
    this.project.paths[index] = after;
    this.pushHistory({ type: 'path-edit', index, before, after });
    this.syncHistory();
    this.pathsSubject.next();
  }

  selectSymbolKind(kind: unknown): void {
    if (!isSymbolKind(kind)) return;
    this.activeSymbolKindState.set(kind);
    this.activeIconIdState.set(null);
    this.syncIconRemoval();
  }

  selectResourceKind(kind: unknown): void {
    if (isResourceKind(kind)) this.activeResourceKindState.set(kind);
  }

  setResourceScale(input: unknown): void {
    this.resourceScaleState.set(normalizeSymbolScale(input, this.resourceScale()));
  }

  /** Crest tool: chooses a built-in crest (and drops an imported choice). */
  selectCrestKind(kind: unknown): void {
    if (!isCrestKind(kind)) return;
    this.activeCrestKindState.set(kind);
    this.activeCrestIconIdState.set(null);
  }

  /** Crest tool: chooses an imported image of the project as the crest to place. */
  selectCrestIcon(id: unknown): void {
    const asset = findProjectAsset(this.project, id);
    if (asset) this.activeCrestIconIdState.set(asset.id);
  }

  setCrestScale(input: unknown): void {
    this.crestScaleState.set(normalizeSymbolScale(input, this.crestScale()));
  }

  /** The opacity of the next crest placed: 0.1 to 1 in steps of 0.05. */
  setCrestOpacity(input: unknown): void {
    this.crestOpacityState.set(normalizeCrestOpacity(input, this.crestOpacity()));
  }

  selectIcon(id: unknown): void {
    const asset = findProjectAsset(this.project, id);
    if (!asset) return;
    this.activeIconIdState.set(asset.id);
    this.syncIconRemoval();
  }

  /**
   * Adds imported icons to the project; the first becomes the active choice of the Symbols palette, or
   * of the Crests picker for an Import crest… (`target` 'crest').
   */
  addIcons(project: MapProject, icons: readonly (IconData & { readonly id?: string })[], target: 'symbol' | 'crest' = 'symbol'): readonly MapAsset[] {
    if (project !== this.project || !Array.isArray(icons) || icons.length === 0) return [];
    // All or nothing: check every limit before touching the project.
    const pending: { data: string }[] = [...projectAssets(project)];
    for (const icon of icons) {
      if (iconLimitProblem(pending, icon.data) !== null) return [];
      pending.push(icon);
    }
    const list = project.assets ?? [];
    const added: MapAsset[] = [];
    for (const icon of icons) {
      const id = isAssetId(icon.id) && !list.some((asset) => asset.id === icon.id) ? icon.id : nextIconId(list);
      const asset: MapAsset = { id, name: icon.name, data: icon.data };
      list.push(asset);
      added.push(asset);
    }
    project.assets = list;
    this.documentChanged();
    this.iconsState.set([...list]);
    if (target === 'crest') this.activeCrestIconIdState.set(added[0].id);
    else this.activeIconIdState.set(added[0].id);
    this.syncIconRemoval();
    return added;
  }

  isIconInUse(id: unknown): boolean {
    const asset = findProjectAsset(this.project, id);
    if (!asset) return false;
    return this.scatterStroke?.asset === asset.id ||
      this.project.symbols.some((s) => symbolUsesAsset(s, asset.id)) || this.history.usesAsset(asset.id);
  }

  removeIcon(id: unknown): boolean {
    const asset = findProjectAsset(this.project, id);
    if (!asset || this.isIconInUse(asset.id)) return false;
    if (!removeProjectAsset(this.project, asset.id)) return false;
    this.documentChanged();
    this.iconsState.set([...projectAssets(this.project)]);
    if (this.activeIconId() === asset.id) this.activeIconIdState.set(null);
    if (this.activeCrestIconId() === asset.id) this.activeCrestIconIdState.set(null);
    this.syncIconRemoval();
    return true;
  }

  setTexture(project: MapProject, area: unknown, texture: unknown): boolean {
    if (project !== this.project || !isTextureArea(area) || !isMapTexture(texture)) return false;
    const previous = projectTexture(project, area);
    if (previous?.name === texture.name && previous.data === texture.data) return true;
    setProjectTexture(this.project, area, { name: texture.name, data: texture.data });
    this.documentChanged();
    this.texturesState.set(projectTextures(this.project));
    this.texturesSubject.next(area);
    return true;
  }

  removeTexture(area: unknown): boolean {
    if (!isTextureArea(area) || !removeProjectTexture(this.project, area)) return false;
    this.documentChanged();
    this.texturesState.set(projectTextures(this.project));
    this.texturesSubject.next(area);
    return true;
  }

  /** Recomputes activeIconRemoval for the active choice; no scan while a built-in kind is active. */
  private syncIconRemoval(): void {
    const id = this.activeIconIdState();
    let state: IconRemovalState = 'no-icon';
    if (id !== null) state = this.isIconInUse(id) ? 'in-use' : 'removable';
    this.activeIconRemovalState.set(state);
  }

  setSymbolScale(input: unknown): void {
    this.symbolScaleState.set(normalizeSymbolScale(input, this.symbolScale()));
  }

  setSymbolRandomisation(effect: keyof SymbolRandomisation, enabled: boolean): void {
    if (effect === 'mirror' && enabled) this.symbolMirroredState.set(false);
    this.symbolRandomisationState.update((options) => ({ ...options, [effect]: enabled }));
  }

  setSymbolMirrored(enabled: boolean): void {
    this.symbolMirroredState.set(enabled);
    if (enabled && this.symbolRandomisation().mirror) this.setSymbolRandomisation('mirror', false);
  }

  setSelectedSymbolMirrored(enabled: boolean): boolean {
    const current = this.selectedSymbolMirrored();
    if (current === null || current === enabled || this.modalDialogOpen()) return false;
    const index = this.selectedSymbolIndex();
    const symbol = this.project.symbols[index];
    this.endSymbolDrag();
    const after = enabled ? true : undefined;
    if (after) this.project.symbols[index] = { ...symbol, mirror: after };
    else {
      const { mirror: _mirror, ...unmirrored } = symbol;
      this.project.symbols[index] = unmirrored;
    }
    this.pushHistory({ type: 'symbol-mirror', index, before: symbol.mirror, after });
    this.syncHistory();
    this.symbolsSubject.next();
    return true;
  }

  toggleSymbolMirror(): boolean {
    if (this.modalDialogOpen()) return false;
    const tool = this.activeToolId();
    if (tool === 'place-symbol' || tool === 'resource' || tool === 'crest') {
      this.setSymbolMirrored(!this.symbolMirrored());
      return true;
    }
    const selected = this.selectedSymbolMirrored();
    return selected !== null && this.setSelectedSymbolMirrored(!selected);
  }

  setRandomSymbolShade(enabled: boolean): void {
    this.symbolShadePreferencesState.update((preferences) => ({ ...preferences, random: enabled }));
  }

  setSymbolShadePreference(field: 'fixed' | 'darkest' | 'lightest', input: unknown): boolean {
    const value = parseNumericInput(input);
    if (!isSymbolShade(value)) return false;
    const previous = this.symbolShadePreferences();
    if (previous[field] === value ||
        (field === 'darkest' && value > previous.lightest) ||
        (field === 'lightest' && value < previous.darkest)) return false;
    this.symbolShadePreferencesState.set({ ...previous, [field]: value });
    return true;
  }

  private placementShade(): SymbolPlacementShade {
    const preferences = this.symbolShadePreferences();
    return preferences.random
      ? { mode: 'random', darkest: preferences.darkest, lightest: preferences.lightest }
      : { mode: 'fixed', value: preferences.fixed };
  }

  setSelectedSymbolShade(input: unknown): boolean {
    const value = parseNumericInput(input);
    if (!isSymbolShade(value) || this.selectedSymbolShade() === null) return false;
    const index = this.selectedSymbolIndex(), symbol = this.project.symbols[index];
    if (!symbol || (symbol.shade ?? 0) === value) return false;
    this.endSymbolDrag();
    const after = value === 0 ? undefined : value;
    this.project.symbols[index] = { ...symbol };
    if (after === undefined) delete this.project.symbols[index].shade;
    else this.project.symbols[index].shade = after;
    this.pushHistory({ type: 'symbol-shade', index, before: symbol.shade, after });
    this.syncHistory();
    this.symbolsSubject.next();
    return true;
  }

  /** The attribute value of the next symbol placed; anything but a known value is ignored. */
  setSymbolAttribute(key: SymbolAttributeKey, value: unknown): void {
    if (isSymbolAttributeValue(key, value)) this.symbolAttributesState.update((current) => ({ ...current, [key]: value }));
  }

  /** Sets an attribute of the selected symbol as one undo step. Returns whether it changed. */
  setSelectedSymbolAttribute(key: SymbolAttributeKey, value: unknown): boolean {
    const current = this.selectedSymbolAttributes()[key];
    if (current === undefined || !isSymbolAttributeValue(key, value) || value === current) return false;
    const index = this.selectedSymbolIndex(), symbol = this.project.symbols[index];
    if (!symbol) return false;
    this.endSymbolDrag();
    const after = value === symbolAttribute(key).defaultValue ? undefined : value;
    this.project.symbols[index] = { ...symbol };
    setSymbolAttributeField(this.project.symbols[index], key, after);
    this.pushHistory({ type: 'symbol-attribute', key, index, before: symbol[key], after });
    this.syncHistory();
    this.symbolsSubject.next();
    return true;
  }

  setPersonSkin(skin: unknown): void {
    this.setSymbolAttribute('skin', skin);
  }

  setSelectedPersonSkin(skin: unknown): boolean {
    return this.setSelectedSymbolAttribute('skin', skin);
  }

  setBeastSpecies(species: unknown): void {
    this.setSymbolAttribute('species', species);
  }

  setSelectedBeastSpecies(species: unknown): boolean {
    return this.setSelectedSymbolAttribute('species', species);
  }

  /** Sets the selected crest's opacity (0.1 to 1, snapped) as one undo step. Returns whether it changed. */
  setSelectedCrestOpacity(input: unknown): boolean {
    const current = this.selectedCrestOpacity();
    if (current === null) return false;
    const value = normalizeCrestOpacity(input, current);
    const index = this.selectedSymbolIndex(), symbol = this.project.symbols[index];
    if (!symbol || value === current) return false;
    this.endSymbolDrag();
    const after = value === 1 ? undefined : value;
    this.project.symbols[index] = { ...symbol };
    if (after === undefined) delete this.project.symbols[index].opacity;
    else this.project.symbols[index].opacity = after;
    this.pushHistory({ type: 'symbol-opacity', index, before: symbol.opacity, after });
    this.syncHistory();
    this.symbolsSubject.next();
    return true;
  }

  setSymbolPlacementMode(mode: unknown): void {
    if ((mode !== 'single' && mode !== 'scatter') || mode === this.symbolPlacementMode()) return;
    this.endScatterStroke();
    this.symbolPlacementModeState.set(mode);
  }

  setScatterRadius(value: number | string | null | undefined): void {
    this.scatterRadiusState.set(normalizeBrushRadius(value, this.scatterRadius()));
  }

  setScatterDensity(value: number | string | null | undefined): void {
    if ((typeof value !== 'number' && typeof value !== 'string') ||
        (typeof value === 'string' && !value.trim())) return;
    const number = Number(value);
    if (Number.isFinite(number)) this.scatterDensityState.set(Math.min(16, Math.max(1, Math.round(number))));
  }

  setScatterOnlyOnLand(value: boolean): void {
    this.scatterOnlyOnLandState.set(value);
  }

  beginScatterStroke(point: Point): boolean {
    if (!this.scatterAllowed() || !isFinitePoint(point) || !isInsideMap(this.project, point)) return false;
    this.endScatterStroke();
    const asset = findProjectAsset(this.project, this.activeIconId())?.id;
    const settings: SymbolScatterSettings = {
      kind: asset ? CUSTOM_SYMBOL_KIND : this.activeSymbolKind(),
      ...(asset ? { asset } : {}),
      scale: this.symbolScale(),
      mirrored: this.symbolMirrored(),
      ...this.symbolRandomisation(),
      placementShade: this.placementShade(),
      attributes: this.symbolAttributes(),
      radius: this.scatterRadius(),
      density: this.scatterDensity(),
      onlyOnLand: this.scatterOnlyOnLand(),
    };
    this.scatterStroke = {
      sampler: new SymbolScatterStroke(this.project, this.project.symbols, settings, this.scatterPrng),
      index: this.project.symbols.length, symbols: [], radius: settings.radius, asset,
    };
    this.scatterStrokeActiveState.set(true);
    this.syncIconRemoval();
    this.extendScatterStroke(point);
    return true;
  }

  extendScatterStroke(point: Point): void {
    const stroke = this.scatterStroke;
    if (!stroke) return;
    if (!this.scatterAllowed()) {
      this.endScatterStroke();
      return;
    }
    const batch = stroke.sampler.sampleTo(point);
    const replaceFrom = stroke.sampler.replaceFrom;
    const previous = stroke.symbols.slice(replaceFrom);
    const changed = previous.length !== batch.length || previous.some((symbol, index) => {
      const next = batch[index];
      return symbol.x !== next.x || symbol.y !== next.y || symbol.kind !== next.kind ||
        symbol.asset !== next.asset || symbol.scale !== next.scale ||
        symbol.rotation !== next.rotation || symbol.mirror !== next.mirror || symbol.shade !== next.shade ||
        SYMBOL_ATTRIBUTES.some((attribute) => symbol[attribute.key] !== next[attribute.key]);
    });
    if (changed) {
      this.project.symbols.length = stroke.index + replaceFrom;
      stroke.symbols.length = replaceFrom;
      for (const symbol of batch) {
        this.project.symbols.push(symbol);
        stroke.symbols.push(symbol);
      }
      this.documentChanged();
      this.placesRevisionState.update((value) => value + 1);
      this.symbolsSubject.next();
    }
    if (stroke.sampler.atLimit) {
      this.reportCanvasProblem(`The per-map symbol limit is ${MAX_SYMBOLS.toLocaleString('en-US')}.`);
      if (stroke.sampler.committedLimit) this.endScatterStroke();
    }
  }

  endScatterStroke(): void {
    const stroke = this.scatterStroke;
    if (!stroke) return;
    stroke.sampler.commit();
    this.scatterStroke = null;
    this.scatterStrokeActiveState.set(false);
    if (stroke.symbols.length) this.pushHistory({
      type: 'symbol-scatter', index: stroke.index, symbols: stroke.symbols,
    }, true);
    this.syncHistory();
  }

  private scatterAllowed(): boolean {
    return this.activeToolId() === 'place-symbol' && this.symbolPlacementMode() === 'scatter' &&
      !this.modalDialogOpen() && !this.isLayerLocked('symbols');
  }

  /** Place symbol: appends one symbol of the active kind and scale at a point inside the map. */
  placeSymbol(p: Point): void {
    // isInsideMap also rejects non-finite coordinates; only a missing point needs a separate guard.
    if (this.activeToolId() !== 'place-symbol' || !p || this.isLayerLocked('symbols')) return;
    const symbols = this.project.symbols;
    if (!isInsideMap(this.project, p) || symbols.length >= MAX_SYMBOLS) return;
    const base = this.placementSymbol(p, 'place-symbol');
    const symbol = randomisePlacedSymbol(base, this.symbolRandomisation(), this.placementPrng.next, this.placementShade(), this.symbolAttributes());
    symbols.push(symbol);
    this.pushHistory({ type: 'symbol-add', index: symbols.length - 1, symbol });
    this.syncHistory();
    this.symbolsSubject.next();
  }

  /**
   * Resource: appends one resource of the chosen kind and size at a point inside the map, as one undo
   * step. Nothing is placed while the Resources layer is hidden or locked.
   */
  placeResource(p: Point): void {
    if (this.activeToolId() !== 'resource' || !p || !this.isSymbolLayerEditable('resources')) return;
    const symbols = this.project.symbols;
    if (!isInsideMap(this.project, p) || symbols.length >= MAX_SYMBOLS) return;
    const symbol = this.placementSymbol(p, 'resource');
    symbols.push(symbol);
    this.pushHistory({ type: 'symbol-add', index: symbols.length - 1, symbol });
    this.syncHistory();
    this.symbolsSubject.next();
  }

  /**
   * Crest: appends one crest (the chosen built-in, or the chosen imported image marked as a crest) at the
   * Crest tool's size and opacity at a point inside the map, as one undo step. Nothing is placed while
   * the Crests layer is hidden or locked.
   */
  placeCrest(p: Point): void {
    if (this.activeToolId() !== 'crest' || !p || !this.isSymbolLayerEditable('crests')) return;
    const symbols = this.project.symbols;
    if (!isInsideMap(this.project, p) || symbols.length >= MAX_SYMBOLS) return;
    const symbol = this.placementSymbol(p, 'crest');
    symbols.push(symbol);
    this.pushHistory({ type: 'symbol-add', index: symbols.length - 1, symbol });
    this.syncHistory();
    this.symbolsSubject.next();
  }

  private isSymbolLayerEditable(layer: SymbolItemLayer): boolean {
    return !this.isLayerHidden(layer) && !this.isLayerLocked(layer);
  }

  private placementSymbol({ x, y }: Point, tool: 'place-symbol' | 'resource' | 'crest'): PlacedSymbol {
    const mirror = this.symbolMirrored() ? { mirror: true } : {};
    if (tool === 'resource') return { x, y, ...mirror, kind: this.activeResourceKind(), scale: this.resourceScale() };
    if (tool === 'crest') {
      const asset = findProjectAsset(this.project, this.activeCrestIconId());
      const opacity = this.crestOpacity();
      return { x, y, ...mirror, scale: this.crestScale(), ...(opacity !== 1 ? { opacity } : {}),
        ...(asset ? { kind: CUSTOM_SYMBOL_KIND, asset: asset.id, crest: true } : { kind: this.activeCrestKind() }) };
    }
    const asset = findProjectAsset(this.project, this.activeIconId());
    return { x, y, ...mirror, scale: this.symbolScale(),
      ...(asset ? { kind: CUSTOM_SYMBOL_KIND, asset: asset.id } : { kind: this.activeSymbolKind() }) };
  }

  previewPlacedSymbol(p: Point): PlacedSymbol | null {
    const tool = this.activeToolId();
    if (tool !== 'place-symbol' && tool !== 'resource' && tool !== 'crest') return null;
    if (!isInsideMap(this.project, p) || this.project.symbols.length >= MAX_SYMBOLS) return null;
    const base = this.placementSymbol(p, tool);
    if (!this.isSymbolEditable(base)) return null;
    if (tool !== 'place-symbol') return base;
    // Use the chosen design and fixed settings without consuming the placement random sequence.
    return randomisePlacedSymbol(base, { size: false, mirror: false, rotation: false, variant: false },
      () => 0.5, { mode: 'fixed', value: this.symbolShadePreferences().fixed }, this.symbolAttributes());
  }

  private isSymbolEditable(symbol: PlacedSymbol): boolean {
    return this.isSymbolLayerEditable(symbolItemLayer(symbol));
  }

  /**
   * The index of the depth-front symbol, resource or crest under the point, or -1. Only items of a shown
   * layer count, and with `editable` only those of an unlocked one; where several layers have a hit, the
   * layer drawn in front wins. Without resources and crests this is hitTestSymbol over every symbol.
   */
  symbolIndexAt(p: Point, editable = true): number {
    const symbols = this.project.symbols;
    const usable = (layer: SymbolItemLayer): boolean =>
      !this.isLayerHidden(layer) && (!editable || !this.isLayerLocked(layer));
    if (!symbols.some((s) => symbolItemLayer(s) !== 'symbols')) return usable('symbols') ? hitTestSymbol(symbols, p) : -1;
    for (const layer of this.layerOrderState()) {
      if ((layer !== 'symbols' && layer !== 'resources' && layer !== 'crests') || !usable(layer)) continue;
      const indices: number[] = [];
      symbols.forEach((s, i) => {
        if (symbolItemLayer(s) === layer) indices.push(i);
      });
      const hit = hitTestSymbol(indices.map((i) => symbols[i]), p);
      if (hit >= 0) return indices[hit];
    }
    return -1;
  }

  /** Select symbol: selects the topmost symbol or resource under the point (or none) and starts a drag on a hit. */
  selectSymbolAt(p: Point, extend = false): void {
    if (this.activeToolId() !== 'select-symbol' || !isFinitePoint(p)) return;
    // Items of a hidden (L1) or locked (L2) layer are not hit-tested.
    if (!this.isSymbolLayerEditable('symbols') && !this.isSymbolLayerEditable('resources') && !this.isSymbolLayerEditable('crests')) return;
    this.endSymbolDrag();
    const index = this.symbolIndexAt(p);
    if (extend) {
      if (index < 0) return;
      const current = this.selectedSymbolIndices();
      this.selectedSymbolIndicesState.set(current.includes(index)
        ? current.filter((selected) => selected !== index)
        : [...current, index]);
      this.symbolsSubject.next();
      return;
    }
    this.setSelection(index);
    if (index >= 0) {
      const s = this.project.symbols[index];
      this.symbolDrag = { index, start: { x: p.x, y: p.y }, origin: { x: s.x, y: s.y } };
    }
  }

  setSelectedSymbolScale(input: unknown): boolean {
    const size = this.selectedSymbolSize();
    const value = parseNumericInput(input);
    if (!size || value === null || this.generating() || this.modalDialogOpen()) return false;
    const scale = normalizeSymbolScale(value, size.scale);
    const items = this.selectedSymbolIndices().flatMap((index) => {
      const before = this.project.symbols[index].scale;
      return before === scale ? [] : [{ index, before }];
    });
    if (!items.length) return false;
    this.endSymbolDrag();
    for (const { index } of items) this.project.symbols[index].scale = scale;
    this.pushHistory({ type: 'symbol-scale', scale, items });
    this.syncHistory();
    this.symbolsSubject.next();
    return true;
  }

  /** Moves the dragged symbol to its press-time centre plus the pointer delta, clamped to the map. */
  dragSymbol(p: Point): void {
    const drag = this.symbolDrag;
    if (!drag || !isFinitePoint(p)) return;
    const symbol = this.project.symbols[drag.index];
    if (!symbol || this.isLayerLocked(symbolItemLayer(symbol))) return;
    const next = clampToMap(this.project, {
      x: drag.origin.x + (p.x - drag.start.x),
      y: drag.origin.y + (p.y - drag.start.y),
    });
    if (symbol.x !== next.x || symbol.y !== next.y) this.documentChanged();
    symbol.x = next.x;
    symbol.y = next.y;
    this.symbolsSubject.next();
  }

  /** Ends a drag, committing one move entry only if the position changed. */
  endSymbolDrag(): void {
    const drag = this.symbolDrag;
    if (!drag) return;
    this.symbolDrag = null;
    const symbol = this.project.symbols[drag.index];
    if (!symbol || (symbol.x === drag.origin.x && symbol.y === drag.origin.y)) return;
    this.pushHistory({
      type: 'symbol-move',
      index: drag.index,
      from: drag.origin,
      to: { x: symbol.x, y: symbol.y },
    }, true);
    this.syncHistory();
  }

  /** Erase symbol: removes the topmost symbol under the point as one undo entry. */
  eraseSymbolAt(p: Point): void {
    if (this.activeToolId() !== 'erase-symbol' || !isFinitePoint(p)) return;
    if (!this.isSymbolLayerEditable('symbols') && !this.isSymbolLayerEditable('resources') && !this.isSymbolLayerEditable('crests')) return;
    const index = this.symbolIndexAt(p);
    if (index < 0) return;
    this.removeSymbol(index);
  }

  /** Deletes the editable selection as one history entry while Select symbol is active. */
  deleteSelectedSymbol(): boolean {
    if (this.activeToolId() !== 'select-symbol') return false;
    const indices = this.selectedSymbolIndices()
      .filter((index) => this.project.symbols[index] && this.isSymbolEditable(this.project.symbols[index]))
      .sort((a, b) => a - b);
    if (!indices.length) return false;
    this.endSymbolDrag();
    this.selectedSymbolIndicesState.set([]);
    if (indices.length === 1) {
      this.removeSymbol(indices[0]);
    } else {
      const symbols = this.project.symbols;
      const items = indices.map((index) => ({ index, symbol: symbols[index] }));
      for (let i = indices.length - 1; i >= 0; i--) symbols.splice(indices[i], 1);
      this.pushHistory({ type: 'symbol-delete-many', items });
      this.syncHistory();
      this.symbolsSubject.next();
    }
    return true;
  }

  setBrushRadius(input: number | string | null | undefined): void {
    this.brushRadiusState.set(normalizeBrushRadius(input, this.brushRadius()));
  }

  setBrushShape(input: unknown): void {
    if (input === 'hard' || input === 'soft' || input === 'rough') this.brushShapeState.set(input);
  }

  setPaintMode(input: unknown): void {
    if (input === 'brush' || input === 'bucket') this.paintModeState.set(input);
  }

  setWildsEffect(input: unknown): void {
    if (input === 'wilds' || input === 'cracks') this.wildsEffectState.set(input);
  }

  setWildsMode(input: unknown): void {
    if (input === 'add' || input === 'erase') this.wildsModeState.set(input);
  }

  setWildsStyle(input: unknown): void {
    const value = typeof input === 'string' ? Number(input) : input;
    if (isWildsStyle(value)) this.wildsStyleState.set(value);
  }

  /** The brush a stroke paints with: the tool's brush, or for Wilds the code of the current Mode and Style. */
  private toolBrush(tool: ToolDef): Brush | null {
    if (tool.brush?.kind !== 'wilds') return tool.brush;
    if (this.wildsEffect() === 'cracks') return { kind: 'cracks', cracks: this.wildsMode() === 'erase' ? 0 : 1 };
    return { kind: 'wilds', wilds: this.wildsMode() === 'erase' ? 0 : this.wildsStyle() };
  }

  fillAt(point: Point): void {
    const brush = this.activeTool().brush;
    if (!this.bucketFillActive() || !brush || this.modalDialogOpen() ||
        this.recorder || !isFinitePoint(point)) return;
    let patch;
    try {
      patch = prepareBucketFill(
        this.project,
        mapToCellIndex(this.project, point.x, point.y),
        brush,
        terrainLocks(this.lockedLayersState()),
      );
      if (!patch) return;
      this.pushHistory({ type: 'stroke', patch }, true);
    } catch {
      this.reportCanvasProblem('Could not complete Bucket fill. The map has not been changed.');
      return;
    }
    applyPatch(this.project, patch, 'redo');
    this.syncHistory();
    this.emit(patch.bounds);
  }

  setViewportSize(width: number, height: number): void {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) return;
    this.viewportWidth = width;
    this.viewportHeight = height;
  }

  resetView(): void {
    this.viewState.set(
      fitView(this.project.width, this.project.height, this.viewportWidth, this.viewportHeight),
    );
  }

  zoomAt(screenPoint: Point, factor: number): void {
    if (!Number.isFinite(factor) || factor <= 0 || !isFinitePoint(screenPoint)) return;
    const view = this.view();
    // coordinates.zoomAt takes an absolute scale, not a factor.
    this.viewState.set(zoomAt(view, screenPoint, view.scale * factor));
  }

  zoomIn(): void {
    this.zoomAt(this.viewportCentre(), ZOOM_STEP);
  }

  zoomOut(): void {
    this.zoomAt(this.viewportCentre(), 1 / ZOOM_STEP);
  }

  panBy(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    const view = this.view();
    this.viewState.set({ x: view.x + dx, y: view.y + dy, scale: view.scale });
  }

  setPointer(p: Point | null): void {
    this.pointerState.set(isFinitePoint(p) ? { x: p.x, y: p.y } : null);
  }

  beginStroke(p: Point): void {
    const brush = this.toolBrush(this.activeTool());
    if (!brush || !isFinitePoint(p)) return;
    this.endStroke();
    this.recorder = new StrokeRecorder(this.project);
    this.strokeBrush = brush;
    this.strokeRadius = this.brushRadius();
    this.strokeShape = this.brushShape();
    this.lastPoint = { x: p.x, y: p.y };
    this.strokeActiveState.set(true);
    this.paintSegment(this.lastPoint, this.lastPoint);
  }

  extendStroke(p: Point): void {
    if (!this.recorder || !this.lastPoint || !isFinitePoint(p)) return;
    const next = { x: p.x, y: p.y };
    this.paintSegment(this.lastPoint, next);
    this.lastPoint = next;
  }

  /** True while the open stroke paints Wilds (which leave terrain and biomes unchanged). */
  isWildsStroke(): boolean {
    return this.recorder !== null && (this.strokeBrush?.kind === 'wilds' || this.strokeBrush?.kind === 'cracks');
  }

  endStroke(): void {
    const recorder = this.recorder;
    if (!recorder) return;
    const patch = recorder.finish();
    if (patch) this.pushHistory({ type: 'stroke', patch }, true);
    this.recorder = null;
    this.strokeBrush = null;
    this.lastPoint = null;
    this.syncHistory();
    this.strokeActiveState.set(false);
    this.strokeEndedSubject.next();
  }

  undo(): void {
    this.prepareHistoryStep();
    this.dialogGenerationOnTopState.set(false);
    this.dialogGenerationClearedOnTopState.set(false);
    const effect = this.history.undo(this.project);
    if (effect) this.documentChanged();
    this.applyEffect(effect);
    this.syncHistory();
  }

  redo(): void {
    this.prepareHistoryStep();
    // Even when the redone step is a dialog generation, the next dialog Generate asks again (owner S5b Q5).
    this.dialogGenerationOnTopState.set(false);
    this.dialogGenerationClearedOnTopState.set(false);
    const effect = this.history.redo(this.project);
    if (effect) this.documentChanged();
    this.applyEffect(effect);
    this.syncHistory();
  }

  /** Finishes a draft and ends every interaction before one undo or redo step. */
  private prepareHistoryStep(): void {
    this.setLegendEditing(false);
    this.cancelFreehandPath();
    this.endScatterStroke();
    this.finishRegion();
    this.endRegionDrag();
    this.setRegionSelection(-1);
    if (this.draftPath()) this.finishPath();
    this.endStroke();
    this.endSymbolDrag();
    this.endPathDrag();
    this.endLabelDrag();
    this.setSelection(-1);
    this.setPathSelection(-1);
    this.setLabelSelection(-1);
  }

  setGenerationClient(client: GenerationClient | null): void {
    this.customGenerationClient = client;
  }

  openGenerateDialog(): void {
    if (this.generateDialogOpenState()) return;
    // Keep generation controls and document dialogs mutually exclusive.
    if (this.newDialogOpenState() || this.exportDialogOpenState() || this.mapDetailsOpenState() || this.detailDialogOpenState() || this.recoveryDialogOpenState()) return;
    this.cancelFreehandPath();
    this.endScatterStroke();
    this.dialogGenerationAppliedState.set(false);
    this.generateDialogOpenState.set(true);
  }

  closeGenerateDialog(): void {
    this.generateDialogOpenState.set(false);
  }

  openExportDialog(): void {
    if (this.newDialogOpenState() || this.generateDialogOpenState() || this.mapDetailsOpenState() || this.detailDialogOpenState() || this.recoveryDialogOpenState()) return;
    this.cancelFreehandPath();
    this.endScatterStroke();
    this.exportDialogOpenState.set(true);
  }

  closeExportDialog(): void {
    this.exportDialogOpenState.set(false);
  }

  setExportFormat(input: unknown): void {
    if (isExportDialogFormat(input)) this.exportFormatState.set(input);
  }

  setExportQuality(input: unknown): void {
    this.exportQualityState.set(normalizeExportQuality(input, this.exportQualityState()));
  }

  setExportScale(input: unknown): void {
    if (isExportScale(input)) this.exportScaleState.set(input);
    else if (input === 8 && this.exportLayoutState() === 'tiles') this.exportScaleState.set(8);
  }

  setExportLayout(input: unknown): void {
    if (isExportLayout(input)) this.exportLayoutState.set(input);
  }

  setExportTileSize(input: unknown): void {
    if (isExportTileSize(input)) this.exportTileSizeState.set(input);
  }

  beginTiledExport(): boolean {
    if (!this.beginExport()) return false;
    this.exportTiledState.set(true);
    this.exportCancelRequestedState.set(false);
    return true;
  }

  reportExportProgress(tile: number, count: number): void {
    if (!this.exportingState() || !this.exportTiledState() || this.exportCancelRequestedState()) return;
    this.exportStatusState.set(`Exporting tile ${tile} of ${count}…`);
  }

  requestExportCancel(): boolean {
    if (!this.exportingState() || !this.exportTiledState() || this.exportCancelRequestedState()) return false;
    this.exportCancelRequestedState.set(true);
    this.exportStatusState.set('Cancelling…');
    return true;
  }

  beginExport(): boolean {
    if (this.exportingState()) return false;
    this.exportingState.set(true);
    this.exportStatusState.set('Exporting…');
    return true;
  }

  finishExport(status: string): void {
    this.exportingState.set(false);
    this.exportTiledState.set(false);
    this.exportCancelRequestedState.set(false);
    this.exportStatusState.set(String(status));
  }

  setGenerationStyle(input: unknown): void {
    if (isLandmassStyle(input)) this.generationStyleState.set(input);
  }

  setGenerationSeaCoverage(input: unknown): void {
    if (isSeaCoverage(input)) this.generationSeaCoverageState.set(input);
  }

  setGenerationCoastBrush(input: unknown): void {
    if (isCoastBrushChoice(input)) this.generationCoastBrushState.set(input);
  }

  setGenerationMountainStyle(input: unknown): void {
    if (isMountainStyle(input)) this.generationMountainStyleState.set(input);
  }

  setGenerationGenerator(input: unknown): void {
    if (isGenerationGenerator(input)) this.generationGeneratorState.set(input);
  }

  setGenerationMountains(input: unknown): void {
    if (isMountains(input)) this.generationMountainsState.set(input);
  }

  setGenerationMountainPasses(input: unknown): void {
    if (isMountainPasses(input)) this.generationMountainPassesState.set(input);
  }

  setGenerationCoastline(input: unknown): void {
    if (isCoastline(input)) this.generationCoastlineState.set(input);
  }

  setGenerationRivers(input: unknown): void {
    if (isRivers(input)) this.generationRiversState.set(input);
  }

  setGenerationLakes(input: unknown): void {
    if (isLakes(input)) this.generationLakesState.set(input);
  }

  setGenerationSettlements(input: unknown): void {
    if (isSettlementDensity(input)) this.generationSettlementsState.set(input);
  }

  setGenerationSettlementStyle(input: unknown): void {
    if (isSettlementStyle(input)) this.generationSettlementStyleState.set(input);
  }

  setGenerationRoads(input: unknown): void {
    if (isRoads(input)) this.generationRoadsState.set(input);
  }

  setGenerationNameSettlements(input: unknown): void {
    if (typeof input === 'boolean') this.generationNameSettlementsState.set(input);
  }

  setGenerationClimatePreset(input: unknown): void {
    if (!isClimatePreset(input)) return;
    this.generationClimatePresetState.set(input);
    this.generationColdNorthState.set(input === 'cold');
    if (input === 'zoned' && this.generationSeaCoverage() === 'standard') this.setGenerationSeaCoverage('none');
  }

  setGenerationDesertAreas(input: unknown): void {
    if (isClimateAreaCount(input)) this.generationDesertAreasState.set(input);
  }

  setGenerationSwampAreas(input: unknown): void {
    if (isClimateAreaCount(input)) this.generationSwampAreasState.set(input);
  }

  setGenerationColdNorth(input: unknown): void {
    if (typeof input === 'boolean') this.generationColdNorthState.set(input);
  }

  setGenerationCustomShare(key: keyof ClimateShares, input: unknown): void {
    if (!CLIMATE_SHARE_KEYS.includes(key)) return;
    const value = parseNumericInput(input);
    if (value === null) return;
    this.generationCustomSharesState.set(
      Object.freeze({
        ...this.generationCustomShares(),
        [key]: Math.max(0, Math.min(100, Math.round(value))),
      }),
    );
  }

  setGenerationLandAmount(input: unknown): void {
    this.generationLandAmountState.set(normalizeLandAmount(input, this.generationLandAmount()));
  }

  setGenerationDecorate(input: unknown): void {
    if (typeof input === 'boolean') this.generationDecorateState.set(input);
  }

  setGenerationMirrorDecorations(input: boolean): void {
    this.generationMirrorDecorationsState.set(input);
  }

  setGenerationTerrainRelief(input: unknown): void {
    if (typeof input === 'boolean') this.generationTerrainReliefState.set(input);
  }

  setGenerationCliffs(input: unknown): void {
    if (isCliffs(input)) this.generationCliffsState.set(input);
  }

  setGenerationWilds(input: unknown): void {
    if (isWildsAmount(input)) this.generationWildsState.set(input);
  }

  setGenerationTreeStyle(input: unknown): void {
    if (isTreeStyle(input)) this.generationTreeStyleState.set(input);
  }

  setGenerationSeaCreatures(input: unknown): void {
    if (typeof input === 'boolean') this.generationSeaCreaturesState.set(input);
  }

  setGenerationSymbols3d(input: unknown): void {
    if (typeof input === 'boolean') this.generationSymbols3dState.set(input);
  }

  setGenerationResources(input: unknown): void {
    if (isResourceAmount(input)) this.generationResourcesState.set(input);
  }

  setGenerationResourcePlacement(input: unknown): void {
    if (isResourcePlacement(input)) this.generationResourcePlacementState.set(input);
  }

  setGenerationCrests(input: unknown): void {
    if (typeof input === 'boolean') this.generationCrestsState.set(input ? 'cities' : 'off');
    else if (isCrestsChoice(input)) this.generationCrestsState.set(input);
  }

  applyGenerationOptions(input: unknown): boolean {
    const validated = validateGenerationOptions(input);
    if (!validated.ok) return false;
    const options = validated.options;
    this.generationStyleState.set(options.style);
    this.generationSeaCoverageState.set(options.seaCoverage ?? 'standard');
    this.generationCoastBrushState.set(options.coastBrushShape ?? 'original');
    this.generationLandAmountState.set(options.landAmount);
    this.generationDecorateState.set(options.decorate);
    this.generationMirrorDecorationsState.set(options.mirrorDecorations === true);
    this.generationTerrainReliefState.set(options.terrainRelief === true);
    this.generationLakesState.set(options.lakes ?? DEFAULT_LAKES);
    this.generationMountainStyleState.set(options.mountainStyle ?? 'classic');
    // Options without the extras (older presets and maps) generate without them, as before.
    this.generationCliffsState.set(options.cliffs ?? 'none');
    this.generationWildsState.set(options.wilds ?? 'none');
    this.generationTreeStyleState.set(options.treeStyle ?? 'classic');
    this.generationSeaCreaturesState.set(options.seaCreatures ?? false);
    this.generationSymbols3dState.set(options.symbols3d ?? false);
    this.generationResourcesState.set(options.resources ?? 'none');
    this.generationResourcePlacementState.set(options.resourcePlacement ?? 'map');
    this.generationCrestsState.set(crestsModeOf(options) ?? 'off');
    if (options.generator !== 'world') {
      // World-only choices stay remembered, so switching back to World restores them.
      this.generationGeneratorState.set('classic');
      return true;
    }
    this.generationGeneratorState.set('world');
    this.generationMountainsState.set(options.mountains);
    this.generationMountainPassesState.set(options.mountainPasses);
    this.generationCoastlineState.set(options.coastline);
    this.generationRiversState.set(options.rivers ?? DEFAULT_WORLD_RIVERS);
    this.generationSettlementsState.set(options.settlements ?? DEFAULT_WORLD_SETTLEMENTS);
    this.generationSettlementStyleState.set(options.settlementStyle ?? DEFAULT_WORLD_SETTLEMENT_STYLE);
    this.generationRoadsState.set(options.roads ?? DEFAULT_WORLD_ROADS);
    this.generationNameSettlementsState.set(options.nameSettlements ?? DEFAULT_WORLD_NAME_SETTLEMENTS);
    const preset = options.climatePreset ?? 'temperate';
    this.generationClimatePresetState.set(preset);
    this.generationDesertAreasState.set(options.desertAreas ?? 'some');
    this.generationSwampAreasState.set(options.swampAreas ?? 'some');
    this.generationColdNorthState.set(options.coldNorth ?? preset === 'cold');
    this.generationCustomSharesState.set(Object.freeze({ ...(options.customShares ?? TEMPERATE_SHARES) }));
    return true;
  }

  setGenerationKeepExisting(input: unknown): void {
    if (typeof input === 'boolean') this.generationKeepExistingState.set(input);
  }

  /** Always keeps symbols, paths and labels (S5a2), whatever the dialog's keep choice is. */
  generateMap(options: unknown): Promise<GenerationOutcome> {
    return this.runGeneration(options, false, false);
  }

  generateMapFromDialog(options: unknown, keepExisting?: boolean, size?: MapSize): Promise<GenerationOutcome> {
    // Captured here, once per request: only exactly false removes the items (owner S5d Q1).
    return this.runGeneration(options, true, keepExisting === false, size);
  }

  /** Generates a complete atlas as a fresh document, the same way a size-changing generation does. */
  async generateAtlasFromDialog(options: unknown): Promise<GenerationOutcome> {
    if (this.pendingGeneration) return 'busy';
    const atlas = readAtlasGeneration(options);
    if (!atlas) {
      this.generationMessageState.set('Map not generated: choose a valid atlas theme and seed.');
      return 'invalid';
    }

    const source = this.project;
    const revision = this.documentRevision();
    const token = this.beginGeneration();
    try {
      const { prepareAtlas, finishAtlasDetails } = await import('./atlas-generation');
      if (!this.isCurrentGeneration(token, source) || revision !== this.documentRevision()) {
        return this.failGeneration(token, source, revision);
      }
      const { project, options } = prepareAtlas(atlas);
      const size = { width: project.width, height: project.height };
      const result = await this.requestGeneration({ options, ...size });
      return await this.finishSizedGeneration(token, source, revision, size, result, options, {
        project, finishDetails: finishAtlasDetails,
      });
    } catch {
      return this.failGeneration(token, source, revision);
    }
  }

  private beginGeneration(): object {
    const token = {};
    this.pendingGeneration = token;
    this.generatingState.set(true);
    this.generationMessageState.set('');
    this.dialogGenerationAppliedState.set(false);
    return token;
  }

  private runGeneration(options: unknown, fromDialog: boolean, clearItems: boolean, size?: MapSize): Promise<GenerationOutcome> {
    if (this.pendingGeneration) return Promise.resolve('busy');
    const validated = validateGenerationOptions(options);
    if (!validated.ok) {
      this.generationMessageState.set('Map not generated: ' + validated.reason);
      return Promise.resolve('invalid');
    }
    if (size !== undefined && (!isMapDimension(size?.width) || !isMapDimension(size?.height))) {
      this.generationMessageState.set('Map not generated: width and height must be integers from 1 to 8192.');
      return Promise.resolve('invalid');
    }
    const project = this.project;
    const targetSize = { width: size?.width ?? project.width, height: size?.height ?? project.height };
    const replacing = targetSize.width !== project.width || targetSize.height !== project.height;
    const intent = generationIntent(validated.options, clearItems);
    const blocking = replacing ? [] : generationBlockingLayers(this.lockedLayersState(), intent);
    if (blocking.length > 0) {
      // Nothing is requested; the project, the history and the dialog markers stay as they are.
      this.generationMessageState.set(generationLockedMessage(blocking));
      return Promise.resolve('locked');
    }
    const revision = this.documentRevision();
    const token = this.beginGeneration();

    let request: Promise<unknown>;
    try {
      // Regions survive a generation that keeps the items on the same map; their centres anchor 'regions' crests.
      const anchors = crestsModeOf(validated.options) === 'regions' && !clearItems && !replacing
        ? regionAnchors(project.regions, targetSize) : [];
      request = Promise.resolve(
        this.requestGeneration({ options: validated.options, ...targetSize, ...(anchors.length ? { regionAnchors: anchors } : {}) }),
      );
    } catch (error) {
      request = Promise.reject(error);
    }
    return request
      .then(
        (result) => replacing
          ? this.finishSizedGeneration(token, project, revision, targetSize, result, validated.options)
          : this.finishGeneration(token, project, result, fromDialog, clearItems, intent, validated.options),
        () => this.failGeneration(token, project, replacing ? revision : undefined),
      )
      .catch(() => this.failGeneration(token, project, replacing ? revision : undefined));
  }

  private requestGeneration(request: GenerationClientRequest) {
    const client = this.customGenerationClient ?? (this.defaultGenerationClient ??= createDefaultGenerationClient());
    return client.generate(request);
  }

  private async finishSizedGeneration(
    token: object, source: MapProject, revision: number, size: MapSize, result: unknown, options: GenerationOptions,
    atlas?: { project: MapProject; finishDetails: (project: MapProject) => Promise<void> },
  ): Promise<GenerationOutcome> {
    if (!this.isCurrentGeneration(token, source)) return 'stale';
    if (revision !== this.documentRevision()) {
      this.pendingGeneration = null;
      this.generatingState.set(false);
      return 'stale';
    }
    const target = atlas?.project ?? createMapProject(size);
    const checked = checkGenerationResult(result, target);
    if (!checked || !generationResultMatchesRequest(checked, options)) {
      this.pendingGeneration = null;
      this.generatingState.set(false);
      this.generationMessageState.set(GENERATION_INVALID_RESULT_MESSAGE);
      return 'failed';
    }
    target.terrain = checked.terrain.slice();
    target.biome = checked.biome.slice();
    if (checked.wilds) target.wilds = checked.wilds.slice();
    const admitted = admitGenerationItems(checked, target);
    target.symbols = admitted.symbols;
    target.paths = admitted.paths.map(copyPlacedPath);
    target.labels = admitted.labels.map(copyPlacedLabel);
    if (atlas) {
      await atlas.finishDetails(target);
      if (!this.isCurrentGeneration(token, source) || revision !== this.documentRevision()) {
        return this.failGeneration(token, source, revision);
      }
    } else {
      target.settings.generation = { generatorVersion: MAP_GENERATOR_VERSION, options: copyGenerationOptions(options) };
    }
    this.replaceProject(target, true);
    this.generationMessageState.set(admitted.message);
    this.dialogGenerationAppliedState.set(true);
    return 'applied';
  }

  private isCurrentGeneration(token: object, project: MapProject): boolean {
    return this.pendingGeneration === token && this.project === project;
  }

  private failGeneration(token: object, project: MapProject, revision?: number): GenerationOutcome {
    if (!this.isCurrentGeneration(token, project)) return 'stale';
    this.pendingGeneration = null;
    this.generatingState.set(false);
    if (revision !== undefined && revision !== this.documentRevision()) return 'stale';
    this.generationMessageState.set(GENERATION_FAILED_MESSAGE);
    return 'failed';
  }

  /** Applies a result for the current project as one undo step, after checking it completely. */
  private finishGeneration(
    token: object,
    project: MapProject,
    result: unknown,
    fromDialog: boolean,
    clearItems: boolean,
    intent: GenerationLockRequest,
    options: GenerationOptions,
  ): GenerationOutcome {
    if (!this.isCurrentGeneration(token, project)) return 'stale';
    // A lock set while the request was pending discards its result (L2).
    const blocking = generationBlockingLayers(this.lockedLayersState(), intent);
    if (blocking.length > 0) {
      this.pendingGeneration = null;
      this.generatingState.set(false);
      this.generationMessageState.set(generationLockedMessage(blocking));
      return 'locked';
    }
    const checked = checkGenerationResult(result, project);
    this.pendingGeneration = null;
    this.generatingState.set(false);
    if (!checked || !generationResultMatchesRequest(checked, options)) {
      this.generationMessageState.set(GENERATION_INVALID_RESULT_MESSAGE);
      return 'failed';
    }

    try {
      const outcome = this.applyGeneration(project, checked, fromDialog, clearItems, options);
      if (fromDialog) this.dialogGenerationAppliedState.set(true);
      return outcome;
    } catch {
      // Not expected for a checked result; report it as a failure rather than as 'stale'.
      this.generationMessageState.set(GENERATION_FAILED_MESSAGE);
      return 'failed';
    }
  }

  /**
   * Applies a checked result as one undo step. With clearItems (a keep-off dialog generation, S5d)
   * every symbol, path and label present at apply time is removed in the same step, before the
   * decorations are appended. If anything throws before the history entry is pushed, the rasters,
   * symbols, paths and labels are restored to their state after the undo preparation.
   */
  private applyGeneration(
    project: MapProject,
    checked: CheckedGenerationResult,
    fromDialog: boolean,
    clearItems: boolean,
    options: GenerationOptions,
  ): GenerationOutcome {
    // First, so a draft finished here is its own earlier step and is removed with the other items.
    this.prepareHistoryStep();
    const removing = clearItems && hasPlacedItems(project);
    // Generated cliffs are paths: a locked Paths layer skips them and keeps the existing paths.
    const skipCliffs = !!checked.cliffs?.length && this.lockedLayersState().includes('paths');
    const admitted = admitGenerationItems(skipCliffs ? { ...checked, cliffs: undefined } : checked,
      removing ? { symbols: [], paths: [], labels: [] } : project);
    const { symbols: accepted, paths, labels } = admitted;
    const message = [admitted.message, skipCliffs ? 'Cliffs were not generated: the Paths layer is locked.' : '']
      .filter(Boolean).join(' ');
    const cracksBefore = project.cracks?.slice() ?? null;
    const keptCracks = project.cracks?.map((c, i) => checked.terrain[i] === TerrainCode.Land ? c : 0);
    const cracksAfter = keptCracks?.some(Boolean) ? keptCracks : null;
    const cracksChanged = !sameBytes(cracksBefore ?? new Uint8Array(0), cracksAfter ?? new Uint8Array(0));
    const before = packCells(project.terrain, project.biome, project.wilds);
    // Generated Wilds replace the old ones; otherwise Wilds stay on cells that are still Land and are
    // cleared where the result is not Land.
    const keptWilds = checked.wilds ? checked.wilds.slice()
      : project.wilds && project.wilds.length === checked.terrain.length
        ? project.wilds.map((w, i) => (checked.terrain[i] === TerrainCode.Land ? w : 0)) : undefined;
    const after = packCells(checked.terrain, checked.biome, keptWilds);
    const biomeLooks = copyBiomeLooks(project.settings.biomeLooks);
    const clearingLooks = Object.keys(biomeLooks).length > 0;
    const oldProvenance = project.settings.generation;
    const newProvenance: GenerationProvenance = { generatorVersion: MAP_GENERATOR_VERSION, options: copyGenerationOptions(options) };
    const provenanceChanged = !sameGenerationProvenance(oldProvenance, newProvenance);
    // An identical result changes nothing, including the settings (so provenance is not updated).
    if (!clearingLooks && !removing && accepted.length === 0 && paths.length === 0 && labels.length === 0 && !cracksChanged && sameBytes(before, after)) {
      this.generationMessageState.set(message);
      return 'applied';
    }

    const oldSymbols = project.symbols.slice();
    const oldPaths = project.paths.slice();
    const oldLabels = project.labels.slice();
    const oldRegions = project.regions.slice();
    const removed: GenerateRemovedItems = {};
    if (removing) {
      removed.removedSymbols = oldSymbols;
      removed.removedPaths = oldPaths;
      removed.removedLabels = oldLabels;
      removed.removedRegions = oldRegions;
    }
    try {
      delete project.settings.biomeLooks;
      if (provenanceChanged) project.settings.generation = copyGenerationProvenance(newProvenance);
      unpackCells(project, after);
      if (cracksAfter) project.cracks = cracksAfter.slice();
      else delete project.cracks;
      if (removing) {
        project.symbols.length = 0;
        project.paths.length = 0;
        project.labels.length = 0;
        project.regions.length = 0;
      }
      const insertIndex = project.symbols.length;
      const pathInsertIndex = project.paths.length;
      const labelInsertIndex = project.labels.length;
      for (const path of paths) project.paths.push(copyPlacedPath(path));
      for (const label of labels) project.labels.push(copyPlacedLabel(label));
      for (const s of accepted) project.symbols.push(copyPlacedSymbol(s));
      this.pushHistory({ type: 'generate', before, after, insertIndex, symbols: accepted,
        ...(cracksBefore || cracksAfter ? { cracks: { before: cracksBefore, after: cracksAfter } } : {}),
        ...(paths.length ? { paths, pathInsertIndex } : {}),
        ...(labels.length ? { labels, labelInsertIndex } : {}), ...removed, ...(clearingLooks ? { biomeLooks } : {}),
        ...(provenanceChanged ? { provenance: { before: oldProvenance ?? null, after: newProvenance } } : {}) });
      // A dialog generation on top lets the next dialog Generate skip the confirmation (owner S5b Q5);
      // the cleared marker says the top step is a dialog generation made with keepExisting === false,
      // whether or not it had items to remove, so a keep-off Generate may skip asking (owner S5d Q4).
      // Do not narrow it to "items were removed": a keep-off try on an item-free map must still skip.
      this.dialogGenerationOnTopState.set(fromDialog);
      this.dialogGenerationClearedOnTopState.set(fromDialog && clearItems);
    } catch (error) {
      setProjectBiomeLooks(project, biomeLooks);
      if (oldProvenance) project.settings.generation = oldProvenance;
      else delete project.settings.generation;
      unpackCells(project, before);
      if (cracksBefore) project.cracks = cracksBefore.slice();
      else delete project.cracks;
      restoreArray(project.symbols, oldSymbols);
      restoreArray(project.paths, oldPaths);
      restoreArray(project.labels, oldLabels);
      restoreArray(project.regions, oldRegions);
      throw error;
    }
    this.syncHistory();
    if (clearingLooks) this.publishBiomeLooks(false);
    if (provenanceChanged) this.publishGenerationProvenance();
    this.regionSubject.next({ minCol: 0, minRow: 0, maxCol: project.columns - 1, maxRow: project.rows - 1 });
    if (accepted.length > 0 || (removing && oldSymbols.length > 0)) this.symbolsSubject.next();
    if (paths.length > 0 || (removing && oldPaths.length > 0)) this.pathsSubject.next();
    if (labels.length > 0 || (removing && oldLabels.length > 0)) this.labelsSubject.next();
    if (removing && oldRegions.length > 0) this.emitRegions();
    this.generationMessageState.set(message);
    return 'applied';
  }

  /** Replaces the map with a fresh all-Sea map and a fresh undo history. */
  newProject(size?: MapSize): void {
    this.replaceProject(createMapProject(size));
  }

  /** Installs an already validated project as-is, with a fresh undo history. */
  loadProject(project: MapProject): void {
    this.replaceProject(project);
  }

  /** Installs a recovered autosave snapshot like loadProject, but as an unsaved (dirty) document. */
  restoreProject(project: MapProject): void {
    this.replaceProject(project, true);
  }

  private replaceProject(project: MapProject, dirty = false): void {
    if (project.legend) {
      const error = legendValidationError(project.legend, project);
      if (error) throw new Error(error);
      this.fitLegend(project.legend, project);
    }
    this.legendEditingState.set(false);
    this.drawRegionStyleState.set({
      kind: DEFAULT_REGION_KIND, color: DEFAULT_REGION_COLOR, borderStyle: defaultRegionBorder(DEFAULT_REGION_KIND),
    });
    this.freehand = null;
    this.scatterStroke = null;
    this.scatterStrokeActiveState.set(false);
    this.documentRevisionState.update((value) => value + 1);
    this.documentDirtyState.set(dirty);
    this.draftRegionState.set(null);
    this.regionDrag = null;
    this.regionDragPreviewState.set(null);
    this.selectedRegionIndexState.set(-1);
    this.regionMessageState.set('');
    // Drop an in-progress stroke without pushing it: its recorder is bound to the old project.
    this.recorder = null;
    this.strokeBrush = null;
    this.lastPoint = null;
    this.strokeActiveState.set(false);
    // Likewise drop a symbol drag and the selection silently; projectReplaced tells the canvas.
    this.symbolDrag = null;
    this.selectedSymbolIndicesState.set([]);
    // The path draft, drag and selection too, without pathsChanged.
    this.draftPathState.set(null);
    this.draftContinuation = null;
    this.pathDrag = null;
    this.selectedPathIndexState.set(-1);
    // The label drag, selection and message too, without labelsChanged; the label controls are kept.
    this.labelDrag = null;
    this.selectedLabelIndexState.set(-1);
    this.labelMessageState.set('');
    // A pending generation becomes stale: its result never touches the new project.
    this.pendingGeneration = null;
    this.generatingState.set(false);
    this.generationMessageState.set('');
    // The dialog's open flag and remembered controls are kept; the marker and the success note are not.
    this.dialogGenerationOnTopState.set(false);
    this.dialogGenerationClearedOnTopState.set(false);
    this.dialogGenerationAppliedState.set(false);
    this.projectState.set(project);
    this.publishLegend();
    // The icons follow the new project; the active choice returns to the last built-in kind (A1).
    this.iconsState.set([...projectAssets(project)]);
    this.activeIconIdState.set(null);
    this.activeCrestIconIdState.set(null);
    // The textures follow the new project silently (A2).
    this.texturesState.set(projectTextures(project));
    // The theme follows the new project silently; projectReplaced tells the canvas.
    this.themeState.set(projectTheme(project));
    this.borderFrameState.set(projectBorderFrame(project));
    this.borderFrameStyleState.set(project.settings.borderFrameStyle ?? 'classic');
    this.borderFrameOptionsState.set({ ...project.settings.borderFrameOptions });
    this.compassRoseState.set(projectCompassRose(project));
    this.compassStyleState.set(project.settings.compassStyle ?? 'classic');
    this.movingCompassState.set(false);
    this.waterTexturesState.set(projectWaterTextures(project));
    this.waterTextureRandomiseState.set(projectWaterTextureRandomise(project));
    this.waterColorsState.set(projectWaterColors(project));
    this.mapScaleState.set(projectMapScale(project));
    this.scaleBarState.set(projectScaleBar(project) && projectMapScale(project) !== null);
    this.gridState.set(projectGrid(project));
    this.clearMeasurement();
    this.softCoastState.set(projectSoftCoast(project));
    const softCoastStyle = projectSoftCoastStyle(project);
    this.softCoastStrengthState.set(softCoastStyle.strength);
    this.softCoastWidthState.set(softCoastStyle.width);
    this.softCoastLandColorState.set(softCoastStyle.landColor ?? null);
    this.softCoastWaterColorState.set(softCoastStyle.waterColor ?? null);
    this.coastlineColorState.set(projectCoastlineColor(project));
    this.biomeTexturesState.set(projectBiomeTextures(project));
    this.smoothBiomeTransitionsState.set(project.settings.smoothBiomeTransitions === true);
    this.publishBiomeLooks(false);
    this.publishGenerationProvenance();
    // The layer visibility follows the new project silently (L1); projectReplaced tells the canvas.
    this.hiddenLayersState.set(projectHiddenLayers(project));
    // The locks follow the new project silently too (L2).
    this.lockedLayersState.set(projectLockedLayers(project));
    // And the item-layer order (L3).
    this.layerOrderState.set(projectLayerOrder(project));
    // A canvas problem belonged to the old project; the canvas tries again for the new one (D2).
    this.canvasMessageState.set('');
    this.history = new ProjectHistory();
    this.syncHistory();
    this.setPointer(null);
    this.resetView();
    this.projectReplacedSubject.next(project);
  }

  private paintSegment(from: Point, to: Point): void {
    if (!this.recorder || !this.strokeBrush) return;
    const indices = rasterizeSegment(this.project, from, to, this.strokeRadius, this.strokeShape);
    const locks = terrainLocks(this.lockedLayersState());
    // Wilds never change the biome fills, so their cells are not reported for the deferred biome mask.
    const changed: number[] | undefined =
      defersStrokeCoastline(this.project.columns, this.project.rows) && this.strokeBrush.kind !== 'wilds' && this.strokeBrush.kind !== 'cracks' ? [] : undefined;
    if (!locks.land && !locks.water) {
      this.emit(this.recorder.paint(this.strokeBrush, indices, changed));
      if (changed?.length) this.strokeCellsSubject.next(changed);
      return;
    }
    // L2: skip every cell whose current or resulting area is locked, so the patch records only real changes.
    const { terrain, biome } = this.project;
    const brush = this.strokeBrush;
    const allowed: number[] = [];
    for (const idx of indices) {
      if (idx >= 0 && idx < terrain.length && isCellPaintAllowed(brush, terrain[idx], biome[idx], locks)) allowed.push(idx);
    }
    this.emit(this.recorder.paint(brush, allowed, changed));
    if (changed?.length) this.strokeCellsSubject.next(changed);
  }

  private emit(rect: CellRect | null): void {
    if (rect) {
      this.documentChanged();
      this.regionSubject.next(rect);
    }
  }

  private applyEffect(effect: HistoryEffect): void {
    if (!effect) return;
    if (effect.type === 'notes' || effect.type === 'symbols' || effect.type === 'labels' ||
        effect.type === 'regions' || (effect.type === 'generate' && (effect.symbols || effect.labels || effect.regions))) {
      this.placesRevisionState.update((value) => value + 1);
    }
    switch (effect.type) {
      case 'legend':
        if (this.project.legend) {
          try {
            this.fitLegend(this.project.legend, this.project);
          } catch (error: unknown) {
            this.reportCanvasProblem(error instanceof Error ? error.message : 'The legend could not be measured.');
          }
        }
        this.publishLegend();
        return;
      case 'biome-looks':
        this.publishBiomeLooks();
        return;
      case 'water-texture-randomise':
        this.publishWaterTextureRandomise();
        return;
      case 'details':
        this.metadataRevision.update((value) => value + 1);
        this.detailsSubject.next();
        return;
      case 'notes':
        this.metadataRevision.update((value) => value + 1);
        this.notesSubject.next();
        return;
      case 'region':
        this.regionSubject.next(effect.rect);
        return;
      case 'symbols':
        this.symbolsSubject.next();
        return;
      case 'paths':
        this.pathsSubject.next();
        return;
      case 'labels':
        if (effect.backgroundIndex !== undefined && this.activeToolId() === 'select-label') {
          const label = this.project.labels[effect.backgroundIndex];
          if (label) {
            this.labelBackgroundState.set(effectiveLabelBackground(label));
            this.labelHaloState.set(label.halo);
            this.labelCurveState.set(normalizeLabelCurve(labelCurve(label), 0));
          }
        }
        this.labelsSubject.next();
        return;
      case 'regions':
        this.emitRegions();
        return;
      case 'generate':
        if (effect.biomeLooks) this.publishBiomeLooks(false);
        if (effect.provenance) this.publishGenerationProvenance();
        this.regionSubject.next(effect.rect);
        if (effect.symbols) this.symbolsSubject.next();
        if (effect.paths) this.pathsSubject.next();
        if (effect.labels) this.labelsSubject.next();
        if (effect.regions) this.emitRegions();
        return;
    }
  }

  /** Sets the path selection, emitting pathsChanged only if it changed. */
  private setPathSelection(index: number): void {
    if (this.selectedPathIndex() === index) return;
    this.selectedPathIndexState.set(index);
    this.pathsSubject.next();
  }

  private removePath(index: number): void {
    const [path] = this.project.paths.splice(index, 1);
    this.pushHistory({ type: 'path-delete', index, path });
    this.syncHistory();
    this.pathsSubject.next();
  }

  /** Sets the label selection, emitting labelsChanged only if it changed. */
  private setLabelSelection(index: number): void {
    if (this.selectedLabelIndex() === index) return;
    this.selectedLabelIndexState.set(index);
    this.labelsSubject.next();
  }

  private removeLabel(index: number): void {
    const [label] = this.project.labels.splice(index, 1);
    this.pushHistory({ type: 'label-delete', index, label });
    this.syncHistory();
    this.labelsSubject.next();
  }

  /** The view scale, or 1 when it is not a usable positive number. */
  private viewScale(): number {
    const scale = this.view().scale;
    return Number.isFinite(scale) && scale > 0 ? scale : 1;
  }

  /** Sets the selection, emitting symbolsChanged only if it changed. */
  private setSelection(index: number): void {
    const current = this.selectedSymbolIndices();
    if (index < 0 ? !current.length : current.length === 1 && current[0] === index) return;
    this.selectedSymbolIndicesState.set(index < 0 ? [] : [index]);
    this.symbolsSubject.next();
  }

  private removeSymbol(index: number): void {
    const [symbol] = this.project.symbols.splice(index, 1);
    this.pushHistory({ type: 'symbol-delete', index, symbol });
    this.syncHistory();
    this.symbolsSubject.next();
  }

  /** The only way an entry joins the history: every push except a dialog generation clears the marker. */
  private pushHistory(entry: HistoryEntry, alreadyTracked = false): void {
    this.history.push(entry);
    if (!alreadyTracked) this.documentChanged();
    if (entry.type === 'note-edit' || entry.type.startsWith('symbol-') || entry.type.startsWith('label-') ||
        entry.type.startsWith('region-') || (entry.type === 'generate' &&
          (entry.symbols.length > 0 || entry.removedSymbols || entry.removedLabels || entry.removedRegions))) {
      this.placesRevisionState.update((value) => value + 1);
    }
    this.dialogGenerationOnTopState.set(false);
    this.dialogGenerationClearedOnTopState.set(false);
  }

  private syncHistory(): void {
    this.canUndoState.set(this.history.canUndo);
    this.canRedoState.set(this.history.canRedo);
    this.syncIconRemoval();
  }

  private viewportCentre(): Point {
    return { x: this.viewportWidth / 2, y: this.viewportHeight / 2 };
  }
}
