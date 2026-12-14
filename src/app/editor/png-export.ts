import { Injectable } from '@angular/core';
import { copyLegend } from '../map/map-legend';
import { layoutLegend, type LegendLayout } from '../map/legend-layout';
import { drawLegend } from '../map/legend-render';
import { measureLegendText } from './native-legend-text-measure';
import type { BiomeCode } from '../map/catalog';
import { copyBiomeLooks, hasExplicitBiomeLooks } from '../map/biome-looks';
import type { BiomeTextureCoverage } from '../map/biome-texture-render';
import { projectBiomeTextures } from '../map/map-project';
import { findProjectAsset } from '../map/assets';
import { buildCoastline, type CoastlineGeometry } from '../map/coastline';
import { emptyCoastline, exceedsCoastlineCap } from '../map/coastline-cap';
import { drawCoastline, drawVisibleCoastline, type CoastlineContext } from '../map/coastline-render';
import {
  DEFAULT_EXPORT_QUALITY,
  exportSize,
  isExportFormat,
  normalizeExportQuality,
  type ExportImageOptions,
  type ExportScale,
} from '../map/export-options';
import { drawLabels, type LabelContext } from '../map/label-render';
import { itemDrawSteps, projectLayerOrder } from '../map/layer-order';
import { projectHiddenLayers, terrainVisibility, type TerrainVisibility } from '../map/layers';
import { compassLayout, projectCompassRose, projectFrameLayout } from '../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin, finishFrameSilhouette, type DecorationContext } from '../map/map-decorations-render';
import { drawGrid, projectGrid } from '../map/map-grid';
import { drawScaleBar, projectMapScale, projectScaleBar, scaleBarLayout } from '../map/map-scale';
import type { MapProject } from '../map/map-project';
import { buildPaperLook, paperTheme, type PaperLook } from '../map/paper-look';
import { drawPaperGrain, type PaperLookContext } from '../map/paper-look-render';
import { drawPaths, type GradientPathContext } from '../map/path-render';
import { buildPlacedRegionOutline, type RegionOutline } from '../map/region-geometry';
import { drawRegion, type RegionContext } from '../map/region-render';
import { copyPlacedRegion } from '../map/regions';
import { renderMapImage } from '../map/raster-renderer';
import { drawSymbols, type SymbolContext, type SymbolIcon, type SymbolIconLookup } from '../map/symbol-render';
import { layerSymbols, symbolItemLayer } from '../map/resources';
import { isCustomSymbol } from '../map/symbols';
import type { TextureFill, TextureFills, WaterTextureFills } from '../map/texture-render';
import { TEXTURE_AREAS, projectTexture, type TextureArea, type TextureDrawable } from '../map/textures';
import { projectTheme, type MapTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import { hasThemedCreatureArtwork, resolveCreatureArtwork } from './bundled-creatures';
import type { TextureSource } from './texture-images';
import { texturePatternFill } from './texture-patterns';
import { prepareWaterDrawing, WATER_TEXTURES_FAILED, waterTextureFills, type WaterTextureDrawing } from './water-texture-tiles';
import { labelFontMetrics, prepareExportLabelFonts } from './label-fonts';

const PAPER_FAILED = 'the paper texture could not be drawn';
const FRAME_FAILED = 'the border frame could not be drawn';
const COMPASS_FAILED = 'the compass rose could not be drawn';
const GRID_FAILED = 'the grid could not be drawn';
const SCALE_BAR_FAILED = 'the scale bar could not be drawn';
export const JPEG_BACKGROUND = '#ffffff';

/**
 * Loads every icon used by a placed symbol (A1), each once in order of first use, and returns a lookup
 * of the decoded images; null when no symbol is custom. A missing source, an icon the project does not
 * hold or a failed decode rejects with the name of the first such icon, never skipped silently.
 */
export async function loadUsedIcons(project: MapProject, icons: IconSource | undefined): Promise<SymbolIconLookup | null> {
  const used: string[] = [];
  const seen = new Set<string>();
  for (const s of project.symbols) {
    if (isCustomSymbol(s) && !seen.has(s.asset as string)) {
      seen.add(s.asset as string);
      used.push(s.asset as string);
    }
  }
  if (used.length === 0) return null;
  const failed = (id: string): Error => {
    const asset = findProjectAsset(project, id);
    return new Error(`the icon "${asset ? asset.name : id}" could not be drawn`);
  };
  const theme = projectTheme(project);
  const loads = used.map(async (id) => {
    const asset = findProjectAsset(project, id);
    if (!asset || !icons) throw failed(id);
    const artwork = hasThemedCreatureArtwork(asset, theme)
      ? await resolveCreatureArtwork(asset, theme) : asset;
    return icons.load(artwork);
  });
  // Settled together, so a later failure is never left as an unhandled rejection.
  const results = await Promise.allSettled(loads);
  const decoded = new Map<string, SymbolIcon>();
  for (let i = 0; i < used.length; i++) {
    const result = results[i];
    if (result.status === 'rejected' || !result.value) throw failed(used[i]);
    decoded.set(used[i], result.value);
  }
  return (id) => decoded.get(id) ?? null;
}

const textureFailed = (area: TextureArea): Error => new Error(`the ${area} texture could not be drawn`);

export type LoadedTextures = Partial<Record<TextureArea, TextureDrawable>>;

/**
 * Loads every texture of the project for a paper theme (A2), land then sea, settled together, so a
 * later failure is never left unhandled. A missing source or a failed load rejects with the message
 * of the first failing area. Null when the theme is Coloured or the project has no textures.
 */
export async function loadTextures(project: MapProject, theme: MapTheme, source: TextureSource | undefined): Promise<LoadedTextures | null> {
  if (!paperTheme(theme)) return null;
  const areas = TEXTURE_AREAS.filter((area) => projectTexture(project, area) !== undefined);
  if (areas.length === 0) return null;
  const loads = areas.map((area) => {
    const texture = projectTexture(project, area);
    if (!texture || !source) return Promise.reject(textureFailed(area));
    try {
      return Promise.resolve(source.load(texture, theme));
    } catch (error) {
      return Promise.reject(error);
    }
  });
  const results = await Promise.allSettled(loads);
  const loaded: LoadedTextures = {};
  for (let i = 0; i < areas.length; i++) {
    const result = results[i];
    if (result.status === 'rejected' || !result.value) throw textureFailed(areas[i]);
    loaded[areas[i]] = result.value;
  }
  return loaded;
}

/**
 * A copy of everything an export reads that edits change in place: the rasters, the item arrays and
 * their elements, the settings, the icons and the textures. Elements are copied as they are (no
 * validation or normalisation), so the drawing sees exactly the values of the call.
 */
export function snapshotProject(project: MapProject): MapProject {
  let regions: MapProject['regions'];
  try {
    regions = project.regions.map(copyPlacedRegion);
  } catch {
    throw new Error('the regions could not be drawn');
  }
  const copy: MapProject = {
    ...project,
    terrain: project.terrain.slice(),
    biome: project.biome.slice(),
    symbols: project.symbols.map((s) => ({ ...s })),
    paths: project.paths.map((p) => ({ ...p, points: p.points.map((pt) => ({ ...pt })) })),
    labels: project.labels.map((l) => ({ ...l })),
    regions,
    settings: { ...project.settings },
  };
  const settings = copy.settings;
  if (settings.compassPosition) settings.compassPosition = { ...settings.compassPosition };
  if (settings.borderFrameOptions) settings.borderFrameOptions = { ...settings.borderFrameOptions };
  if (project.wilds) copy.wilds = project.wilds.slice();
  if (project.cracks) copy.cracks = project.cracks.slice();
  if (project.legend) copy.legend = copyLegend(project.legend);
  if (settings.biomeLooks) settings.biomeLooks = copyBiomeLooks(settings.biomeLooks);
  if (settings.hiddenLayers) settings.hiddenLayers = settings.hiddenLayers.slice();
  if (settings.lockedLayers) settings.lockedLayers = settings.lockedLayers.slice();
  if (settings.layerOrder) settings.layerOrder = settings.layerOrder.slice();
  if (settings.mapScale) settings.mapScale = { ...settings.mapScale };
  if (settings.grid) settings.grid = { ...settings.grid };
  if (settings.waterTextures) settings.waterTextures = { ...settings.waterTextures };
  if (settings.waterTextureRandomise) settings.waterTextureRandomise = { ...settings.waterTextureRandomise };
  if (settings.waterColors) settings.waterColors = { ...settings.waterColors };
  if (project.assets) copy.assets = project.assets.map((a) => ({ ...a }));
  if (project.textures) {
    const { land, sea } = project.textures;
    copy.textures = { ...project.textures, ...(land ? { land: { ...land } } : {}), ...(sea ? { sea: { ...sea } } : {}) };
  }
  return copy;
}

/**
 * What the drawing after the raster needs (shared by the single-image export and the X2 tiles): the
 * snapshot, its theme and visibility, the loaded icons and textures, and the coastline and paper look.
 */
export interface MapDrawing {
  readonly legendLayout?: LegendLayout;
  readonly biomes?: BiomeDrawing | null;
  /** The built-in water textures; absent or null, every call is exactly as without them. */
  readonly water?: WaterTextureDrawing | null;
  readonly project: MapProject;
  readonly theme: MapTheme;
  readonly visibility: TerrainVisibility | null;
  readonly lookup: SymbolIconLookup | null;
  readonly loaded: LoadedTextures | null;
  readonly geometry: CoastlineGeometry;
  readonly look: PaperLook | null;
  readonly regionOutlines?: readonly RegionOutline[];
  /**
   * X3: an optional fill of the whole map with the paper grain, used for the coastline paper and the
   * margin paper instead of the speckle-by-speckle drawPaperGrain (the SVG export embeds one grain tile
   * as a pattern). Absent or null, every call is exactly as before.
   */
  readonly drawGrain?: (() => void) | null;
}

export interface BiomeDrawing {
  readonly tiles: ReadonlyMap<BiomeCode, HTMLCanvasElement>;
  readonly coverage: BiomeTextureCoverage;
  readonly selective?: boolean;
  readonly above?: ReadonlyMap<BiomeCode, HTMLCanvasElement>;
  readonly colors?: ReadonlyMap<BiomeCode, string>;
}

export async function prepareBiomeDrawing(
  drawing: Omit<MapDrawing, 'biomes'>,
  textures?: TextureSource,
): Promise<BiomeDrawing | null> {
  if (!projectBiomeTextures(drawing.project) && !hasExplicitBiomeLooks(drawing.project)) return null;
  try {
    const { prepareBiomeTextures } = await import('./biome-texture-drawing');
    return await prepareBiomeTextures(drawing, textures);
  } catch {
    throw new Error('the biome textures could not be prepared');
  }
}

/**
 * The context members the shared drawing after the raster uses: the union of the pure modules' Picks
 * plus createPattern for the texture fills. A CanvasRenderingContext2D fits; so does the X3 SVG recorder.
 */
export type MapLayersContext = CoastlineContext &
  PaperLookContext &
  SymbolContext &
  LabelContext &
  GradientPathContext &
  RegionContext &
  DecorationContext &
  Pick<CanvasRenderingContext2D, 'createPattern'>;

/**
 * Whether an export must load imported icons: a custom symbol or an imported crest sits on a shown layer.
 * Without crests this is a shown Symbols layer with a custom symbol, as before the Crests layer.
 */
export function exportNeedsIcons(project: MapProject): boolean {
  const hidden = projectHiddenLayers(project);
  return project.symbols.some((s) => isCustomSymbol(s) && !hidden.includes(symbolItemLayer(s)));
}

/** The hidden layers of the project: what is shown, and the terrain visibility only when Land or Water is hidden. */
export function exportVisibility(project: MapProject): { showSymbols: boolean; visibility: TerrainVisibility | null } {
  const hidden = projectHiddenLayers(project);
  // Only when Land or Water is hidden; otherwise every terrain call is exactly as before L1.
  const visibility = hidden.includes('land') || hidden.includes('water') ? terrainVisibility(hidden) : null;
  return { showSymbols: !hidden.includes('symbols'), visibility };
}

/**
 * Renders the terrain raster at 1 px per map unit on a new scratch canvas of the map size. On a failure
 * the scratch is released before the error is thrown; otherwise the caller releases it.
 */
export function renderRasterScratch(project: MapProject, theme: MapTheme, visibility: TerrainVisibility | null): HTMLCanvasElement {
  const { width, height } = project;
  const scratch = document.createElement('canvas');
  scratch.width = width;
  scratch.height = height;
  try {
    const sctx = scratch.getContext('2d');
    if (!sctx) throw new Error('this browser cannot draw the image');
    let image: ImageData;
    try {
      image = sctx.createImageData(width, height);
    } catch {
      throw new Error('the map is too large to draw');
    }
    if (visibility) renderMapImage(project, image, theme, visibility);
    else renderMapImage(project, image, theme);
    sctx.putImageData(image, 0, 0);
    return scratch;
  } catch (error) {
    releaseCanvas(scratch);
    throw error;
  }
}

/** Frees the pixel memory of a canvas at once. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** The coastline geometry and the paper look of the project, with the export error texts. */
export function buildMapLayers(project: MapProject, theme: MapTheme): { geometry: CoastlineGeometry; look: PaperLook | null; regionOutlines?: readonly RegionOutline[]; legendLayout?: LegendLayout } {
  let regions: { regionOutlines?: readonly RegionOutline[] } = {};
  try {
    if (!projectHiddenLayers(project).includes('regions') && project.regions.length > 0) {
      regions = { regionOutlines: project.regions.map((r) => buildPlacedRegionOutline(r)) };
    }
  } catch {
    throw new Error('the regions could not be drawn');
  }
  const legend = project.legend?.visible ? { legendLayout: layoutLegend(project.legend, measureLegendText, project) } : {};
  let geometry: CoastlineGeometry;
  try {
    // D3b: above the coastal-cell cap every export draws the raster only, like the canvas.
    if (exceedsCoastlineCap(project)) return { geometry: emptyCoastline(project.width, project.height), look: null, ...regions, ...legend };
    geometry = buildCoastline(project, theme);
  } catch {
    throw new Error('the coastline could not be drawn');
  }
  let look: PaperLook | null;
  try {
    look = buildPaperLook(project, theme, undefined, geometry);
  } catch {
    throw new Error(PAPER_FAILED);
  }
  return { geometry, look, ...regions, ...legend };
}

/**
 * Draws everything after the raster, in map units on the given context: the coastline with the paper
 * look and textures, the item layers with the compass and margin paper in the layer order, the grid
 * and the scale bar, the legend, then the frame lines. Texture patterns are created on this context.
 */
export function drawMapLayers(ctx: MapLayersContext, drawing: MapDrawing): void {
  const { project, theme, visibility, lookup, loaded, geometry, look } = drawing;
  const grainFill = typeof drawing.drawGrain === 'function' ? drawing.drawGrain : null;
  const { width, height } = project;
  const hidden = projectHiddenLayers(project);
  const showSymbols = !hidden.includes('symbols');
  const showPaths = !hidden.includes('paths');
  const showLabels = !hidden.includes('labels');
  let landTexture: TextureFill | null = null;
  let failedArea = null as TextureArea | null;
  const prepared = drawing.biomes;
  const biomePaint = prepared?.coverage.paint(ctx, prepared.tiles, geometry, false, prepared.selective, prepared.above ? undefined : prepared.colors);
  if (biomePaint && prepared?.above) {
    const above = prepared.coverage.paint(ctx, prepared.above, geometry, false, true, prepared.colors);
    Object.assign(biomePaint, { afterPaper: above.draw });
  }
  let waterFailed = false;
  let waterFills: WaterTextureFills | null = null;
  // An imported sea texture (A2, paper themes only) covers all water, so no water patterns are made.
  if (drawing.water && visibility?.water !== false && !(look && loaded?.sea)) {
    const fills = waterTextureFills(ctx, drawing.water, width, height);
    const guard = (fill: TextureFill | null): TextureFill | null => fill && ((): void => {
      try {
        fill();
      } catch (error) {
        waterFailed = true;
        throw error;
      }
    });
    waterFills = { ...fills, sea: guard(fills.sea), water: guard(fills.water) };
  }
  const allVisible = { land: true, water: true };
  if (!look) {
    try {
      if (waterFills) drawVisibleCoastline(ctx, geometry, visibility ?? allVisible, theme, null, undefined, null, biomePaint ?? null, waterFills);
      else if (visibility || biomePaint) drawVisibleCoastline(ctx, geometry, visibility ?? { land: true, water: true }, theme, null, undefined, null, biomePaint);
      else drawCoastline(ctx, geometry, theme);
    } catch (error) {
      if (error instanceof Error && /biome texture/.test(error.message)) throw error;
      if (waterFailed) throw new Error(WATER_TEXTURES_FAILED);
      throw new Error('the coastline could not be drawn');
    }
  } else {
    const paper = look;
    // One repeating pattern per loaded texture, filling the map from its origin at 1 px per map unit.
    const fills: { land?: TextureFill; sea?: TextureFill } = {};
    if (loaded) {
      for (const area of TEXTURE_AREAS) {
        const drawable = loaded[area];
        if (!drawable) continue;
        let pattern: CanvasPattern | null;
        try {
          pattern = ctx.createPattern(drawable.image, 'repeat');
        } catch {
          pattern = null;
        }
        if (!pattern) throw textureFailed(area);
        const fill = texturePatternFill(ctx, pattern, width, height);
        fills[area] = (): void => {
          try {
            fill();
          } catch (error) {
            failedArea = area;
            throw error;
          }
        };
      }
    }
    landTexture = fills.land ?? null;
    const textureFills: TextureFills | null = loaded ? fills : null;
    let grainFailed = false;
    const drawGrain = (): void => {
      try {
        if (grainFill) grainFill();
        else drawPaperGrain(ctx, paper.grain, width, height);
      } catch (error) {
        grainFailed = true;
        throw error;
      }
    };
    try {
      if (waterFills) drawVisibleCoastline(ctx, geometry, visibility ?? allVisible, theme, paper, drawGrain, textureFills, biomePaint ?? null, waterFills);
      else if (visibility || biomePaint) drawVisibleCoastline(ctx, geometry, visibility ?? { land: true, water: true }, theme, paper, drawGrain, textureFills, biomePaint);
      else if (textureFills) drawCoastline(ctx, geometry, theme, paper, drawGrain, textureFills);
      else drawCoastline(ctx, geometry, theme, paper, drawGrain);
    } catch (error) {
      if (error instanceof Error && /biome texture/.test(error.message)) throw error;
      if (waterFailed) throw new Error(WATER_TEXTURES_FAILED);
      if (failedArea) throw textureFailed(failedArea);
      throw new Error(grainFailed ? PAPER_FAILED : 'the coastline could not be drawn');
    }
  }
  // Map decorations (P1 THEME T3): with both off, or on a map whose smaller side is under 128 units,
  // nothing is drawn for them. The layouts are pure and make no context calls.
  const frame = projectFrameLayout(project);
  const compass = projectCompassRose(project) ? compassLayout(project, frame, project.settings.compassPosition) : null;
  // P1 LAYERS L3: paths, symbols, labels, the compass and the margin paper in the shared drawing order
  // of the item layers (the default gives T3's paths, symbols, compass, margin, labels); the frame
  // lines follow on top. The compass and the margin never depend on the visibility of an item layer.
  for (const step of itemDrawSteps(projectLayerOrder(project))) {
    switch (step) {
      case 'regions':
        if (!hidden.includes('regions') && project.regions.length > 0) {
          try {
            const outlines = drawing.regionOutlines ?? project.regions.map((r) => buildPlacedRegionOutline(r));
            ctx.save();
            try {
              ctx.beginPath();
              ctx.rect(0, 0, width, height);
              ctx.clip();
              project.regions.forEach((r, i) => drawRegion(ctx, r, outlines[i], theme));
            } finally {
              ctx.restore();
            }
          } catch {
            throw new Error('the regions could not be drawn');
          }
        }
        break;
      case 'paths':
        if (showPaths && project.paths.length > 0) {
          try {
            drawPaths(ctx, project.paths, theme, project);
          } catch {
            throw new Error('the paths could not be drawn');
          }
        }
        break;
      case 'symbols': {
        const symbols = layerSymbols(project.symbols, 'symbols');
        if (showSymbols && symbols.length > 0) {
          try {
            if (lookup) drawSymbols(ctx, symbols, theme, lookup);
            else drawSymbols(ctx, symbols, theme);
          } catch {
            throw new Error('the symbols could not be drawn');
          }
        }
        break;
      }
      case 'crests': {
        const crests = hidden.includes('crests') ? [] : layerSymbols(project.symbols, 'crests');
        if (crests.length > 0) {
          try {
            if (lookup) drawSymbols(ctx, crests, theme, lookup);
            else drawSymbols(ctx, crests, theme);
          } catch {
            throw new Error('the crests could not be drawn');
          }
        }
        break;
      }
      case 'resources': {
        const resources = hidden.includes('resources') ? [] : layerSymbols(project.symbols, 'resources');
        if (resources.length > 0) {
          try {
            drawSymbols(ctx, resources, theme);
          } catch {
            throw new Error('the resources could not be drawn');
          }
        }
        break;
      }
      case 'compass':
        if (compass) {
          try {
            drawCompassRose(ctx, compass, theme, project.settings.compassStyle);
          } catch {
            throw new Error(COMPASS_FAILED);
          }
        }
        break;
      case 'margin':
        if (frame) {
          try {
            const marginGrain = look ? (grainFill ? { grain: look.grain, drawGrain: grainFill } : { grain: look.grain }) : null;
            drawFrameMargin(ctx, frame, theme, marginGrain, landTexture, project.settings.borderFrameOptions?.margin);
          } catch {
            if (failedArea) throw textureFailed(failedArea);
            throw new Error(FRAME_FAILED);
          }
        }
        break;
      case 'labels':
        if (showLabels && project.labels.length > 0) {
          try {
            drawLabels(ctx, project.labels, labelFontMetrics, theme);
          } catch {
            throw new Error('the labels could not be drawn');
          }
        }
        break;
    }
  }
  // The grid and the scale bar lie over every item layer and under the legend and the frame lines;
  // neither depends on the visibility of a layer.
  const grid = projectGrid(project);
  if (grid) {
    try {
      drawGrid(ctx, grid, width, height, theme, frame);
    } catch {
      throw new Error(GRID_FAILED);
    }
  }
  const scaleBar = projectScaleBar(project) ? scaleBarLayout(project, projectMapScale(project), frame) : null;
  if (scaleBar) {
    try {
      drawScaleBar(ctx, scaleBar, theme);
    } catch {
      throw new Error(SCALE_BAR_FAILED);
    }
  }
  if (project.legend?.visible && drawing.legendLayout) {
    drawLegend(ctx, project.legend, drawing.legendLayout, project, theme);
  }
  if (frame) {
    try {
      drawFrameLines(ctx, frame, theme, project.settings.borderFrameStyle, project.settings.borderFrameOptions);
    } catch {
      throw new Error(FRAME_FAILED);
    }
  }
}

/**
 * Encodes a canvas as PNG, or as JPEG at the quality; a browser that falls back from JPEG to another
 * type is refused. Every failure becomes a rejected promise.
 */
export function encodeCanvas(canvas: HTMLCanvasElement, jpeg: boolean, quality: number | undefined): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const failed = () => reject(new Error('the map is too large to encode'));
    try {
      if (jpeg) {
        canvas.toBlob(
          (blob) => {
            if (!blob) failed();
            // A browser without a JPEG encoder falls back to PNG; that is not the file asked for.
            else if (blob.type !== 'image/jpeg') reject(new Error('this browser cannot encode JPEG images'));
            else resolve(blob);
          },
          'image/jpeg',
          quality,
        );
      } else {
        canvas.toBlob((blob) => (blob ? resolve(blob) : failed()), 'image/png');
      }
    } catch {
      failed();
    }
  });
}

/**
 * Encodes the map, its coastline, its paths, its symbols and its labels as a PNG at 1 pixel per map unit,
 * or (X1) as PNG or JPEG at 2x or 4x. Every failure becomes a rejected promise.
 */
@Injectable({ providedIn: 'root' })
export class PngEncoder {
  /** The icon source loads the images of the used icons; it is needed only when a symbol is custom. */
  async encode(live: MapProject | { snapshot: MapProject }, icons?: IconSource, textures?: TextureSource, options?: ExportImageOptions): Promise<Blob> {
    // The picture at the call: the icon and texture loads below are awaited, and strokes, drags and
    // generations change the project in place meanwhile (for example after the Export dialog closes).
    const project = 'snapshot' in live ? live.snapshot : snapshotProject(live);
    // X1: the Export dialog's format and scale. No options (Export PNG) is a PNG at 1x, exactly as before.
    const format: unknown = options ? options.format : 'png';
    const scale: unknown = options ? options.scale : 1;
    if (!isExportFormat(format)) throw new Error('the image format must be PNG or JPEG');
    // The cap is checked before anything is loaded or any canvas is made.
    const size = exportSize(project.width, project.height, scale as ExportScale);
    if (!size.ok) throw new Error(size.reason);
    const factor = scale as ExportScale;
    const jpeg = format === 'jpeg';
    const quality = jpeg ? normalizeExportQuality(options?.quality, DEFAULT_EXPORT_QUALITY) : undefined;
    // L1: what you see is what you export. A hidden layer is left out, so hidden symbols need no icons.
    const { visibility } = exportVisibility(project);
    const lookup = exportNeedsIcons(project) ? await loadUsedIcons(project, icons) : null;
    // A2: only Parchment and Monochrome draw textures, so only they decode and wait for them.
    const loaded = await loadTextures(project, projectTheme(project), textures);
    await prepareExportLabelFonts(project);
    const { width, height } = project;
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('this browser cannot draw the image');
    // JPEG has no transparency: the whole image starts opaque white, so nothing is encoded black.
    if (jpeg) {
      ctx.fillStyle = JPEG_BACKGROUND;
      ctx.fillRect(0, 0, size.width, size.height);
    }

    // The raster, coastline, paths and symbols follow the project theme; labels are never themed.
    const theme = projectTheme(project);
    if (factor === 1) {
      let image: ImageData;
      try {
        image = ctx.createImageData(width, height);
      } catch {
        throw new Error('the map is too large to draw');
      }
      if (visibility) renderMapImage(project, image, theme, visibility);
      else renderMapImage(project, image, theme);
      ctx.putImageData(image, 0, 0);
    } else {
      // putImageData ignores the transform, so the raster goes through a scratch canvas at 1 px per map
      // unit and is magnified nearest-neighbour, keeping the cells sharp.
      const scratch = renderRasterScratch(project, theme, visibility);
      try {
        ctx.save();
        try {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(scratch, 0, 0, size.width, size.height);
        } catch {
          throw new Error('the map is too large to draw');
        } finally {
          ctx.restore();
        }
      } finally {
        // Release the scratch memory at once.
        releaseCanvas(scratch);
      }
      // Every later step draws in map units under this uniform transform, so vectors stay crisp.
      ctx.scale(factor, factor);
    }
    // The order is raster, coastline, then paths, symbols and labels in the item layer order (with the
    // compass and margin paper at their places), then the frame lines, all at 1 px per map unit in array
    // order. The coastline (smoothed fills and ink outline) is drawn over the blocky raster, which
    // stays untouched; a Coloured map without a Land/non-Land boundary draws no coastline. A Coloured
    // map without a coastline, paths, symbols or labels touches no context member besides
    // createImageData and putImageData. In Parchment and Monochrome the paper look (grain, inner
    // shading, ripples) is drawn inside the coastline drawing, between the fringe fills and the ink
    // outline, through the same pure modules as the canvas; its grain is drawn on every map.
    const layers = buildMapLayers(project, theme);
    const drawing = { project, theme, visibility, lookup, loaded, ...layers };
    const biomes = await prepareBiomeDrawing(drawing, textures);
    const water = prepareWaterDrawing(project, theme, visibility);
    drawMapLayers(ctx, water ? { ...drawing, biomes, water } : { ...drawing, biomes });
    finishFrameSilhouette(ctx, projectFrameLayout(project), jpeg ? JPEG_BACKGROUND : undefined);
    return encodeCanvas(canvas, jpeg, quality);
  }
}
