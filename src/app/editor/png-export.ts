import { Injectable } from '@angular/core';
import { findProjectAsset } from '../map/assets';
import { buildCoastline, type CoastlineGeometry } from '../map/coastline';
import { drawCoastline } from '../map/coastline-render';
import { drawLabels } from '../map/label-render';
import { compassLayout, frameLayout, projectBorderFrame, projectCompassRose } from '../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin } from '../map/map-decorations-render';
import type { MapProject } from '../map/map-project';
import { buildPaperLook, type PaperLook } from '../map/paper-look';
import { drawPaperGrain } from '../map/paper-look-render';
import { drawPaths } from '../map/path-render';
import { renderMapImage } from '../map/raster-renderer';
import { drawSymbols, type SymbolIcon, type SymbolIconLookup } from '../map/symbol-render';
import { isCustomSymbol } from '../map/symbols';
import { projectTheme } from '../map/themes';
import type { IconSource } from './icon-images';

const PAPER_FAILED = 'the paper texture could not be drawn';
const FRAME_FAILED = 'the border frame could not be drawn';
const COMPASS_FAILED = 'the compass rose could not be drawn';

/**
 * Loads every icon used by a placed symbol (A1), each once in order of first use, and returns a lookup
 * of the decoded images; null when no symbol is custom. A missing source, an icon the project does not
 * hold or a failed decode rejects with the name of the first such icon, never skipped silently.
 */
async function loadUsedIcons(project: MapProject, icons: IconSource | undefined): Promise<SymbolIconLookup | null> {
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
  const loads = used.map((id) => {
    const asset = findProjectAsset(project, id);
    if (!asset || !icons) return Promise.reject(failed(id));
    try {
      return Promise.resolve(icons.load(asset));
    } catch (error) {
      return Promise.reject(error);
    }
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

/** Encodes the map, its coastline, its paths, its symbols and its labels as a PNG at 1 pixel per map unit. Every failure becomes a rejected promise. */
@Injectable({ providedIn: 'root' })
export class PngEncoder {
  /** The icon source loads the images of the used icons; it is needed only when a symbol is custom. */
  async encode(project: MapProject, icons?: IconSource): Promise<Blob> {
    const lookup = project.symbols.some(isCustomSymbol) ? await loadUsedIcons(project, icons) : null;
    const { width, height } = project;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('this browser cannot draw the image');

    let image: ImageData;
    try {
      image = ctx.createImageData(width, height);
    } catch {
      throw new Error('the map is too large to draw');
    }
    // The raster, coastline, paths and symbols follow the project theme; labels are never themed.
    const theme = projectTheme(project);
    renderMapImage(project, image, theme);
    ctx.putImageData(image, 0, 0);
    // The order is raster, coastline, paths, symbols, labels, all at 1 px per map unit in array
    // order. The coastline (smoothed fills and ink outline) is drawn over the blocky raster, which
    // stays untouched; a Coloured map without a Land/non-Land boundary draws no coastline. A Coloured
    // map without a coastline, paths, symbols or labels touches no context member besides
    // createImageData and putImageData. In Parchment and Monochrome the paper look (grain, inner
    // shading, ripples) is drawn inside the coastline drawing, between the fringe fills and the ink
    // outline, through the same pure modules as the canvas; its grain is drawn on every map.
    let geometry: CoastlineGeometry;
    try {
      geometry = buildCoastline(project, theme);
    } catch {
      throw new Error('the coastline could not be drawn');
    }
    let look: PaperLook | null;
    try {
      look = buildPaperLook(project, theme);
    } catch {
      throw new Error(PAPER_FAILED);
    }
    if (!look) {
      try {
        drawCoastline(ctx, geometry, theme);
      } catch {
        throw new Error('the coastline could not be drawn');
      }
    } else {
      const paper = look;
      let grainFailed = false;
      const drawGrain = (): void => {
        try {
          drawPaperGrain(ctx, paper.grain, width, height);
        } catch (error) {
          grainFailed = true;
          throw error;
        }
      };
      try {
        drawCoastline(ctx, geometry, theme, paper, drawGrain);
      } catch {
        throw new Error(grainFailed ? PAPER_FAILED : 'the coastline could not be drawn');
      }
    }
    if (project.paths.length > 0) {
      try {
        drawPaths(ctx, project.paths, theme);
      } catch {
        throw new Error('the paths could not be drawn');
      }
    }
    if (project.symbols.length > 0) {
      try {
        if (lookup) drawSymbols(ctx, project.symbols, theme, lookup);
        else drawSymbols(ctx, project.symbols, theme);
      } catch {
        throw new Error('the symbols could not be drawn');
      }
    }
    // Map decorations (P1 THEME T3): compass, margin paper, labels, frame lines. With both off, or on a
    // map whose smaller side is under 128 units, nothing new is drawn.
    const frameOn = projectBorderFrame(project);
    const frame = frameOn ? frameLayout(project) : null;
    const compass = projectCompassRose(project) ? compassLayout(project, frameOn) : null;
    if (compass) {
      try {
        drawCompassRose(ctx, compass, theme);
      } catch {
        throw new Error(COMPASS_FAILED);
      }
    }
    if (frame) {
      try {
        drawFrameMargin(ctx, frame, theme, look ? { grain: look.grain } : null);
      } catch {
        throw new Error(FRAME_FAILED);
      }
    }
    if (project.labels.length > 0) {
      try {
        drawLabels(ctx, project.labels);
      } catch {
        throw new Error('the labels could not be drawn');
      }
    }
    if (frame) {
      try {
        drawFrameLines(ctx, frame, theme);
      } catch {
        throw new Error(FRAME_FAILED);
      }
    }

    return new Promise<Blob>((resolve, reject) => {
      const failed = () => reject(new Error('the map is too large to encode'));
      try {
        canvas.toBlob((blob) => (blob ? resolve(blob) : failed()), 'image/png');
      } catch {
        failed();
      }
    });
  }
}
