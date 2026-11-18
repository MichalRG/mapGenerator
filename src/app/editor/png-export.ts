import { Injectable } from '@angular/core';
import { findProjectAsset } from '../map/assets';
import { buildCoastline, type CoastlineGeometry } from '../map/coastline';
import { drawCoastline, drawVisibleCoastline } from '../map/coastline-render';
import { drawLabels } from '../map/label-render';
import { itemDrawSteps, projectLayerOrder } from '../map/layer-order';
import { projectHiddenLayers, terrainVisibility, type TerrainVisibility } from '../map/layers';
import { compassLayout, frameLayout, projectBorderFrame, projectCompassRose } from '../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin } from '../map/map-decorations-render';
import type { MapProject } from '../map/map-project';
import { buildPaperLook, type PaperLook } from '../map/paper-look';
import { drawPaperGrain } from '../map/paper-look-render';
import { drawPaths } from '../map/path-render';
import { renderMapImage } from '../map/raster-renderer';
import { drawSymbols, type SymbolIcon, type SymbolIconLookup } from '../map/symbol-render';
import { isCustomSymbol } from '../map/symbols';
import type { TextureFill, TextureFills } from '../map/texture-render';
import { TEXTURE_AREAS, projectTexture, type TextureArea, type TextureDrawable } from '../map/textures';
import { projectTheme, type MapTheme } from '../map/themes';
import type { IconSource } from './icon-images';
import type { TextureSource } from './texture-images';
import { texturePatternFill } from './texture-patterns';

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

const textureFailed = (area: TextureArea): Error => new Error(`the ${area} texture could not be drawn`);

type LoadedTextures = Partial<Record<TextureArea, TextureDrawable>>;

/**
 * Loads every texture of the project for a paper theme (A2), land then sea, settled together, so a
 * later failure is never left unhandled. A missing source or a failed load rejects with the message
 * of the first failing area. Null when the theme is Coloured or the project has no textures.
 */
async function loadTextures(project: MapProject, theme: MapTheme, source: TextureSource | undefined): Promise<LoadedTextures | null> {
  if (theme !== 'parchment' && theme !== 'monochrome') return null;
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

/** Encodes the map, its coastline, its paths, its symbols and its labels as a PNG at 1 pixel per map unit. Every failure becomes a rejected promise. */
@Injectable({ providedIn: 'root' })
export class PngEncoder {
  /** The icon source loads the images of the used icons; it is needed only when a symbol is custom. */
  async encode(project: MapProject, icons?: IconSource, textures?: TextureSource): Promise<Blob> {
    // L1: what you see is what you export. A hidden layer is left out, so hidden symbols need no icons.
    const hidden = projectHiddenLayers(project);
    const showSymbols = !hidden.includes('symbols');
    const showPaths = !hidden.includes('paths');
    const showLabels = !hidden.includes('labels');
    // Only when Land or Water is hidden; otherwise every terrain call is exactly as before L1.
    const visibility: TerrainVisibility | null = hidden.includes('land') || hidden.includes('water') ? terrainVisibility(hidden) : null;
    const lookup = showSymbols && project.symbols.some(isCustomSymbol) ? await loadUsedIcons(project, icons) : null;
    // A2: only Parchment and Monochrome draw textures, so only they decode and wait for them.
    const loaded = await loadTextures(project, projectTheme(project), textures);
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
    if (visibility) renderMapImage(project, image, theme, visibility);
    else renderMapImage(project, image, theme);
    ctx.putImageData(image, 0, 0);
    // The order is raster, coastline, then paths, symbols and labels in the item layer order (with the
    // compass and margin paper at their places), then the frame lines, all at 1 px per map unit in array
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
    let landTexture: TextureFill | null = null;
    let failedArea = null as TextureArea | null;
    try {
      look = buildPaperLook(project, theme);
    } catch {
      throw new Error(PAPER_FAILED);
    }
    if (!look) {
      try {
        if (visibility) drawVisibleCoastline(ctx, geometry, visibility, theme);
        else drawCoastline(ctx, geometry, theme);
      } catch {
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
          drawPaperGrain(ctx, paper.grain, width, height);
        } catch (error) {
          grainFailed = true;
          throw error;
        }
      };
      try {
        if (visibility) drawVisibleCoastline(ctx, geometry, visibility, theme, paper, drawGrain, textureFills);
        else if (textureFills) drawCoastline(ctx, geometry, theme, paper, drawGrain, textureFills);
        else drawCoastline(ctx, geometry, theme, paper, drawGrain);
      } catch {
        if (failedArea) throw textureFailed(failedArea);
        throw new Error(grainFailed ? PAPER_FAILED : 'the coastline could not be drawn');
      }
    }
    // Map decorations (P1 THEME T3): with both off, or on a map whose smaller side is under 128 units,
    // nothing is drawn for them. The layouts are pure and make no context calls.
    const frameOn = projectBorderFrame(project);
    const frame = frameOn ? frameLayout(project) : null;
    const compass = projectCompassRose(project) ? compassLayout(project, frameOn) : null;
    // P1 LAYERS L3: paths, symbols, labels, the compass and the margin paper in the shared drawing order
    // of the item layers (the default gives T3's paths, symbols, compass, margin, labels); the frame
    // lines follow on top. The compass and the margin never depend on the visibility of an item layer.
    for (const step of itemDrawSteps(projectLayerOrder(project))) {
      switch (step) {
        case 'paths':
          if (showPaths && project.paths.length > 0) {
            try {
              drawPaths(ctx, project.paths, theme);
            } catch {
              throw new Error('the paths could not be drawn');
            }
          }
          break;
        case 'symbols':
          if (showSymbols && project.symbols.length > 0) {
            try {
              if (lookup) drawSymbols(ctx, project.symbols, theme, lookup);
              else drawSymbols(ctx, project.symbols, theme);
            } catch {
              throw new Error('the symbols could not be drawn');
            }
          }
          break;
        case 'compass':
          if (compass) {
            try {
              drawCompassRose(ctx, compass, theme);
            } catch {
              throw new Error(COMPASS_FAILED);
            }
          }
          break;
        case 'margin':
          if (frame) {
            try {
              if (landTexture) drawFrameMargin(ctx, frame, theme, look ? { grain: look.grain } : null, landTexture);
              else drawFrameMargin(ctx, frame, theme, look ? { grain: look.grain } : null);
            } catch {
              if (failedArea) throw textureFailed(failedArea);
              throw new Error(FRAME_FAILED);
            }
          }
          break;
        case 'labels':
          if (showLabels && project.labels.length > 0) {
            try {
              drawLabels(ctx, project.labels);
            } catch {
              throw new Error('the labels could not be drawn');
            }
          }
          break;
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
