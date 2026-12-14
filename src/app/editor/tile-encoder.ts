import { Injectable } from '@angular/core';
import { DEFAULT_EXPORT_QUALITY, isExportFormat, normalizeExportQuality, type ExportFormat } from '../map/export-options';
import { tileGrid, type ExportTile, type TiledExportScale } from '../map/export-tiles';
import type { MapProject } from '../map/map-project';
import { projectFrameLayout } from '../map/map-decorations';
import { finishFrameSilhouette } from '../map/map-decorations-render';
import { projectTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import {
  JPEG_BACKGROUND,
  buildMapLayers,
  drawMapLayers,
  encodeCanvas,
  exportVisibility,
  loadTextures,
  loadUsedIcons,
  exportNeedsIcons,
  prepareBiomeDrawing,
  releaseCanvas,
  renderRasterScratch,
  type MapDrawing,
} from './png-export';
import type { TextureSource } from './texture-images';
import { prepareWaterDrawing } from './water-texture-tiles';
import { prepareExportLabelFonts } from './label-fonts';

/** The options of a tiled export. */
export interface TiledExportOptions {
  readonly format: ExportFormat;
  readonly scale: TiledExportScale;
  readonly quality?: number;
  readonly tileSize: number;
}

/** The grid of a prepared tiled export. */
export interface TiledExportGrid {
  readonly width: number;
  readonly height: number;
  readonly columns: number;
  readonly rows: number;
  readonly tiles: readonly ExportTile[];
}

/** A prepared tiled export: the shared raster and layers, drawn tile by tile. */
export interface TiledExportJob {
  readonly grid: TiledExportGrid;
  /** Draws and encodes one tile on its own canvas of exactly the tile size, released afterwards. */
  encodeTile(tile: ExportTile): Promise<Blob>;
  /** Releases the shared map-size raster; idempotent. */
  release(): void;
}

/**
 * Draws the tiles of a tiled export (P1 EXPORT X2) through the same pipeline as the single-image export:
 * one project snapshot, one load of the icons and textures, one terrain raster at 1 px per map unit, then
 * per tile a canvas of exactly the tile size under a translation of (-x, -y). It is imported only by the
 * Export runner, so it loads with the Export dialog's lazy chunk.
 */
@Injectable({ providedIn: 'root' })
export class TileEncoder {
  /**
   * The only entry point. The project must already be a private snapshot (from snapshotProject, taken by
   * the caller at the press, before anything is awaited) that nobody else changes, so it is not copied
   * again here.
   */
  async prepareSnapshot(
    project: MapProject,
    icons: IconSource | undefined,
    textures: TextureSource | undefined,
    options: TiledExportOptions,
  ): Promise<TiledExportJob> {
    const format: unknown = options.format;
    if (!isExportFormat(format)) throw new Error('the image format must be PNG or JPEG');
    // The tiled caps are checked again before anything is loaded or any canvas is made.
    const grid = tileGrid(project.width, project.height, options.scale, options.tileSize);
    if (!grid.ok) throw new Error(grid.reason);
    const scale = options.scale;
    const jpeg = format === 'jpeg';
    const quality = jpeg ? normalizeExportQuality(options.quality, DEFAULT_EXPORT_QUALITY) : undefined;
    const { visibility } = exportVisibility(project);
    const lookup = exportNeedsIcons(project) ? await loadUsedIcons(project, icons) : null;
    const theme = projectTheme(project);
    const loaded = await loadTextures(project, theme, textures);
    await prepareExportLabelFonts(project);
    let scratch: HTMLCanvasElement | null = renderRasterScratch(project, theme, visibility);
    let drawing: MapDrawing;
    try {
      const layers = buildMapLayers(project, theme);
      const biomes = await prepareBiomeDrawing({ project, theme, visibility, lookup, loaded, ...layers }, textures);
      const water = prepareWaterDrawing(project, theme, visibility);
      drawing = { project, theme, visibility, lookup, loaded, ...layers, biomes, ...(water ? { water } : {}) };
    } catch (error) {
      releaseCanvas(scratch);
      throw error;
    }
    const fullWidth = grid.width;
    const fullHeight = grid.height;
    const frame = projectFrameLayout(project);
    const release = (): void => {
      if (scratch) releaseCanvas(scratch);
      scratch = null;
    };

    const encodeTile = async (tile: ExportTile): Promise<Blob> => {
      const raster = scratch;
      if (!raster) throw new Error('the export was already released');
      const canvas = document.createElement('canvas');
      canvas.width = tile.width;
      canvas.height = tile.height;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('this browser cannot draw the image');
        if (jpeg) {
          ctx.fillStyle = JPEG_BACKGROUND;
          ctx.fillRect(0, 0, tile.width, tile.height);
        }
        ctx.translate(-tile.x, -tile.y);
        // The raster is magnified nearest-neighbour from map units, also at 1x, so cell edges fall on
        // whole output pixels and the tiles join without seams; the canvas clips it to the tile.
        ctx.save();
        try {
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(raster, 0, 0, fullWidth, fullHeight);
        } catch {
          throw new Error('the map is too large to draw');
        } finally {
          ctx.restore();
        }
        if (scale !== 1) ctx.scale(scale, scale);
        drawMapLayers(ctx, drawing);
        finishFrameSilhouette(ctx, frame, jpeg ? JPEG_BACKGROUND : undefined);
        return await encodeCanvas(canvas, jpeg, quality);
      } finally {
        releaseCanvas(canvas);
      }
    };

    return { grid, encodeTile, release };
  }
}
