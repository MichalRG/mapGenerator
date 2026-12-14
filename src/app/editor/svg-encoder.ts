import { Injectable } from '@angular/core';
import { projectFrameLayout } from '../map/map-decorations';
import { traceFrameOutline } from '../map/map-decorations-render';
import type { MapAsset } from '../map/assets';
import type { MapProject } from '../map/map-project';
import type { PaperGrain } from '../map/paper-look';
import { drawPaperGrain } from '../map/paper-look-render';
import type { SymbolIcon } from '../map/symbol-render';
import { SVG_TOO_LARGE, SVG_UNTITLED_TITLE } from '../map/svg-export';
import { SvgRecordingContext, type SvgImageSource, type SvgTextBaselineMeasure, type SvgTextMeasure } from '../map/svg-recording-context';
import { SvgDocumentWriter, isSafeImageHref } from '../map/svg-writer';
import type { MapTexture, TextureDrawable } from '../map/textures';
import { projectTheme, type MapTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import {
  buildMapLayers,
  drawMapLayers,
  exportVisibility,
  loadTextures,
  loadUsedIcons,
  exportNeedsIcons,
  prepareBiomeDrawing,
  releaseCanvas,
  renderRasterScratch,
  snapshotProject,
  type MapLayersContext,
} from './png-export';
import type { TextureSource } from './texture-images';
import { prepareWaterDrawing } from './water-texture-tiles';
import { texturePatternFill } from './texture-patterns';
import { prepareExportLabelFonts } from './label-fonts';
import { encodeBase64 } from '../map/base64';

const PAPER_FAILED = 'the paper texture could not be drawn';
const RASTER_FAILED = 'the terrain image could not be encoded';
const SVG_MIME = 'image/svg+xml';

/** The PNG data URL of a canvas, or null when it cannot be encoded as a safe base64 PNG. */
function canvasDataUrl(canvas: HTMLCanvasElement): string | null {
  let href: unknown;
  try {
    href = canvas.toDataURL('image/png');
  } catch {
    return null;
  }
  return typeof href === 'string' && href.startsWith('data:image/png;base64,') && isSafeImageHref(href) ? href : null;
}

/** A hidden canvas context that measures text in the same browser fonts as the PNG; null when none exists. */
function textMeasurements(): { width: SvgTextMeasure; middleBaseline: SvgTextBaselineMeasure } {
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = document.createElement('canvas').getContext('2d') ?? null;
  } catch {
    ctx = null;
  }
  const measuring = ctx;
  const width: SvgTextMeasure = (text, font, letterSpacing) => {
    if (!measuring) return null;
    try {
      measuring.font = font;
      try {
        measuring.letterSpacing = letterSpacing as CanvasRenderingContext2D['letterSpacing'];
      } catch {
        // Browsers without letterSpacing measure unspaced text, as they draw it.
      }
      const width: unknown = measuring.measureText(text).width;
      return typeof width === 'number' && Number.isFinite(width) && width >= 0 ? width : null;
    } catch {
      return null;
    }
  };
  const middleBaseline: SvgTextBaselineMeasure = (text, font) => {
    if (!measuring) return null;
    measuring.font = font;
    measuring.textBaseline = 'middle';
    const run = measuring.measureText(text);
    let offset = -run.alphabeticBaseline;
    if (!Number.isFinite(offset)) {
      measuring.textBaseline = 'alphabetic';
      offset = measuring.measureText(text).actualBoundingBoxAscent - run.actualBoundingBoxAscent;
    }
    return Number.isFinite(offset) ? offset : null;
  };
  return { width, middleBaseline };
}

/**
 * Encodes the map as an SVG 1.1 document (P1 EXPORT X3) at 1 map unit per SVG unit, from the same shared
 * drawing as Export PNG (drawMapLayers), through an SVG-recording context. The terrain raster, the paper
 * grain tile, imported textures and icons are embedded as base64 data URLs; everything else is vector.
 * Root-provided with no constructor side effects; imported only by the lazy export runner.
 */
@Injectable({ providedIn: 'root' })
export class SvgEncoder {
  async encode(live: MapProject, icons?: IconSource, textures?: TextureSource): Promise<Blob> {
    // The picture at the call: icon and texture loads are awaited, and edits change the project meanwhile.
    const project = snapshotProject(live);
    const theme = projectTheme(project);
    const { visibility } = exportVisibility(project);
    // Every loaded image is mapped back to the data URL it is embedded with.
    const images = new Map<unknown, SvgImageSource>();
    const recordingIcons: IconSource | undefined = icons
      ? {
          load: async (asset: MapAsset): Promise<SymbolIcon> => {
            if (!isSafeImageHref(asset.data)) throw new Error('the icon cannot be embedded');
            const icon = await icons.load(asset);
            if (icon) images.set(icon.image, { href: asset.data, width: icon.width, height: icon.height });
            return icon;
          },
        }
      : undefined;
    const recordingTextures: TextureSource | undefined = textures
      ? {
          load: async (texture: MapTexture, textureTheme: MapTheme): Promise<TextureDrawable> => {
            const drawable = await textures.load(texture, textureTheme);
            if (drawable) {
              // A Monochrome texture is a grey canvas copy: re-encode it; otherwise embed the stored data URL.
              const href = drawable.image instanceof HTMLCanvasElement ? canvasDataUrl(drawable.image) : texture.data;
              if (!href || !isSafeImageHref(href)) throw new Error('the texture cannot be embedded');
              images.set(drawable.image, { href, width: drawable.width, height: drawable.height });
            }
            return drawable;
          },
        }
      : undefined;
    // L1: a hidden layer is left out, so hidden symbols need no icons; A2: only paper themes load textures.
    const lookup = exportNeedsIcons(project) ? await loadUsedIcons(project, recordingIcons) : null;
    const loaded = await loadTextures(project, theme, recordingTextures);
    const faces = await prepareExportLabelFonts(project);

    const { width, height } = project;
    const name = project.settings.name;
    const title = typeof name === 'string' && name.trim() !== '' ? name : SVG_UNTITLED_TITLE;
    let writer: SvgDocumentWriter | null = null;
    try {
      writer = new SvgDocumentWriter(width, height, title);
      if (faces.length) {
        const css = faces.map((face) =>
          `@font-face{font-family:"${face.family}";font-weight:${face.weight};font-style:${face.style};src:url("data:font/ttf;base64,${encodeBase64(face.bytes)}") format("truetype");}`,
        ).join('');
        writer.addDefinition(`<style>${css}</style>`);
      }
      const raster = this.encodeRaster(project, theme, visibility);
      const layers = buildMapLayers(project, theme);
      const { look } = layers;
      const biomes = await prepareBiomeDrawing({ project, theme, visibility, lookup, loaded, ...layers }, recordingTextures);
      if (biomes) {
        for (const tile of [...biomes.tiles.values(), ...(biomes.above?.values() ?? [])]) {
          const href = canvasDataUrl(tile);
          if (!href) throw new Error('the biome texture tile could not be encoded');
          images.set(tile, { href, width: tile.width, height: tile.height });
        }
      }
      const water = prepareWaterDrawing(project, theme, visibility);
      if (water) {
        for (const tile of [water.sea, water.water]) {
          if (!tile) continue;
          const href = canvasDataUrl(tile);
          if (!href) throw new Error('the water texture tile could not be encoded');
          images.set(tile, { href, width: tile.width, height: tile.height });
        }
      }
      const measurements = textMeasurements();
      // Canvas middle is not SVG central. Resolve TH2 to the measured alphabetic baseline;
      // legacy themes retain their deterministic SVG payloads.
      const recorder = new SvgRecordingContext(
        writer, (image) => images.get(image) ?? null, measurements.width,
        theme === 'parchment-tinted' ? measurements.middleBaseline : undefined,
      );
      // The recorder implements the members of MapLayersContext that the shared drawing uses; its
      // createPattern returns its own pattern token instead of a CanvasPattern.
      const ctx = recorder as unknown as MapLayersContext;
      let drawGrain: (() => void) | null = null;
      if (look && look.grain) {
        const tile = this.grainTile(look.grain);
        images.set(tile.key, tile.source);
        const pattern = recorder.createPattern(tile.key, 'repeat');
        if (!pattern) throw new Error(PAPER_FAILED);
        drawGrain = texturePatternFill(ctx, pattern as unknown as CanvasPattern, width, height);
      }
      const frame = projectFrameLayout(project);
      if (frame?.outline) {
        recorder.save();
        recorder.beginPath();
        traceFrameOutline(recorder, frame);
        recorder.clip();
      }
      try {
        recorder.drawEmbeddedImage(raster, 0, 0, width, height, { pixelated: true });
        drawMapLayers(ctx, { project, theme, visibility, lookup, loaded, ...layers, drawGrain, biomes, ...(water ? { water } : {}) });
      } finally {
        if (frame?.outline) recorder.restore();
      }
      return new Blob(writer.finish(), { type: SVG_MIME });
    } catch (error) {
      // The cap error is raised inside the drawing, whose steps rethrow their own messages.
      if (writer?.tooLarge || (error instanceof Error && error.message === SVG_TOO_LARGE)) throw new Error(SVG_TOO_LARGE);
      throw error;
    }
  }

  /** The terrain raster at 1 px per map unit as a PNG data URL; the scratch canvas is always released. */
  private encodeRaster(project: MapProject, theme: MapTheme, visibility: ReturnType<typeof exportVisibility>['visibility']): string {
    const scratch = renderRasterScratch(project, theme, visibility);
    try {
      const href = canvasDataUrl(scratch);
      if (!href) throw new Error(RASTER_FAILED);
      return href;
    } finally {
      releaseCanvas(scratch);
    }
  }

  /** One grain tile drawn by the shared drawPaperGrain at 1 px per unit and encoded as a PNG data URL. */
  private grainTile(grain: PaperGrain): { key: object; source: SvgImageSource } {
    const size = grain.tileSize;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    try {
      const tctx = canvas.getContext('2d');
      if (!tctx) throw new Error(PAPER_FAILED);
      drawPaperGrain(tctx, grain, size, size);
      const href = canvasDataUrl(canvas);
      if (!href) throw new Error(PAPER_FAILED);
      // The tile is identified by its own key, so the released canvas is never drawn.
      return { key: {}, source: { href, width: size, height: size } };
    } catch {
      throw new Error(PAPER_FAILED);
    } finally {
      releaseCanvas(canvas);
    }
  }
}
