import { buildCoastline, type CoastContour, type CoastlineGeometry } from './coastline';
import { isPositiveInteger } from './contour-geometry';
import { buildLandDistance, traceIsolines, type IsoLine } from './distance-field';
import type { MapProject } from './map-project';
import { hash2 } from './prng';
import { buildShadingLines, type PaperShadingLines } from './shading-lines';
import { mapThemePalette } from './themes';

/**
 * The paper look of the Parchment theme and its grey Monochrome version (P1 THEME T2): a paper grain
 * speckle over the whole map, a soft inner shading band on the land side of every coastline and
 * ripple lines in the sea and water at fixed distances from the land. Coloured has no paper look.
 *
 * Pure TypeScript (no DOM, Angular, Konva, Path2D or Image). The grain uses a fixed seed and depends
 * only on the theme, so painting never moves it and the canvas and Export PNG draw the same grain.
 * Drawing lives in paper-look-render.ts; drawCoastline places it between the fills and the outline.
 */

export type PaperTheme = 'parchment' | 'monochrome';

/** The fixed grain seed; projects store no seed of their own. */
export const PAPER_GRAIN_SEED = 0x7a3c19e5;
/** The grain repeats every tile, anchored at the map origin, in map units. */
export const PAPER_GRAIN_TILE_SIZE = 256;
/** One speckle candidate per spacing x spacing lattice square. */
export const PAPER_GRAIN_SPACING = 2;
/** Speckle opacities; their mean is about 0.08. */
export const PAPER_GRAIN_OPACITIES: readonly number[] = [0.05, 0.08, 0.11];
export const PAPER_GRAIN_MAX_OPACITY = 0.15;
/** The share of lattice squares (out of 256) that hold a speckle. */
const PAPER_GRAIN_DENSITY = 90;

/** Warm dark brown on Parchment (red above blue), neutral grey on Monochrome. */
export const PAPER_GRAIN_COLORS: Readonly<Record<PaperTheme, string>> = {
  parchment: '#5a4630',
  monochrome: '#4d4d4d',
};

/** The inner shading band, in map units, its opacity at the coast and the number of nested strokes. */
export const INNER_SHADING_WIDTH = 12;
export const INNER_SHADING_OPACITY = 0.35;
export const INNER_SHADING_STEPS = 4;

/** Ripple lines at these distances from the nearest land, in map units, with these opacities. */
export const RIPPLE_DISTANCES: readonly number[] = [8, 16, 24];
export const RIPPLE_OPACITIES: readonly number[] = [0.55, 0.35, 0.18];
export const RIPPLE_WIDTH = 0.6;

export interface PaperGrainBatch {
  readonly opacity: number;
  /** x, y, width, height of every speckle, in tile units. */
  readonly rects: Float64Array;
}

export interface PaperGrain {
  readonly tileSize: number;
  readonly color: string;
  readonly batches: readonly PaperGrainBatch[];
}

/** One nested shading stroke: it reaches this far inland at this opacity. */
export interface PaperShadingStep {
  readonly reach: number;
  readonly opacity: number;
}

export interface PaperRippleLevel {
  readonly distance: number;
  readonly opacity: number;
  readonly lines: readonly IsoLine[];
}

export interface PaperLook extends PaperShadingLines {
  readonly theme: PaperTheme;
  readonly width: number;
  readonly height: number;
  readonly grain: PaperGrain;
  /** Widest first. */
  readonly shading: readonly PaperShadingStep[];
  readonly ripples: readonly PaperRippleLevel[];
  readonly inkColor: string;
  readonly rippleColor: string;
}

export type PaperLookSource = Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain'>;

export function paperTheme(theme?: unknown): PaperTheme | null {
  if (theme === 'parchment' || theme === 'parchment-tinted') return 'parchment';
  return theme === 'monochrome' ? 'monochrome' : null;
}

/** The grain of a paper theme; null for Coloured, an omitted theme or an unknown value. */
export function buildPaperGrain(theme?: unknown): PaperGrain | null {
  const paper = paperTheme(theme);
  if (!paper) return null;
  const cells = PAPER_GRAIN_TILE_SIZE / PAPER_GRAIN_SPACING;
  const lists: number[][] = PAPER_GRAIN_OPACITIES.map(() => []);
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const h = hash2(PAPER_GRAIN_SEED, i, j);
      if ((h & 0xff) >= PAPER_GRAIN_DENSITY) continue;
      // A 1 x 1 speckle somewhere inside its lattice square, so it never crosses a tile edge.
      const ox = (h >>> 8) % PAPER_GRAIN_SPACING;
      const oy = (h >>> 12) % PAPER_GRAIN_SPACING;
      const batch = (h >>> 16) % PAPER_GRAIN_OPACITIES.length;
      lists[batch].push(i * PAPER_GRAIN_SPACING + ox, j * PAPER_GRAIN_SPACING + oy, 1, 1);
    }
  }
  return {
    tileSize: PAPER_GRAIN_TILE_SIZE,
    color: PAPER_GRAIN_COLORS[paper],
    batches: PAPER_GRAIN_OPACITIES.map((opacity, k) => ({
      opacity: Math.min(opacity, PAPER_GRAIN_MAX_OPACITY),
      rects: Float64Array.from(lists[k]),
    })),
  };
}

/**
 * The nested shading strokes: reaches 12, 9, 6 and 3 units, each at the opacity that makes the four
 * of them add up to INNER_SHADING_OPACITY at the coast, so the band steps down to 0 at 12 units.
 */
function shadingSteps(): PaperShadingStep[] {
  const opacity = 1 - Math.pow(1 - INNER_SHADING_OPACITY, 1 / INNER_SHADING_STEPS);
  const steps: PaperShadingStep[] = [];
  for (let k = 0; k < INNER_SHADING_STEPS; k++) {
    steps.push({ reach: (INNER_SHADING_WIDTH * (INNER_SHADING_STEPS - k)) / INNER_SHADING_STEPS, opacity });
  }
  return steps;
}

/**
 * The paper look of a project in a theme: null for Coloured, an omitted or unknown theme, or a map
 * size that is not a positive integer. Deterministic; it never changes the project.
 *
 * The grain depends only on the theme, so a caller that rebuilds the look on every terrain change
 * (the canvas) passes the grain of its previous look as `reuseGrain`; it is kept when it is the grain
 * of the same theme (same tile size and colour) and built afresh otherwise.
 *
 * The inner shading follows shadingLines (D4): buildShadingLines of the coastline contours. A caller
 * that has just built the coastline of the same project (buildCoastline(project, theme)) passes it as
 * `coastline`, so it is not built twice; without it the contours are built here. Contours depend only
 * on which cells are Land, so the result is the same either way.
 */
export function buildPaperLook(
  project: PaperLookSource,
  theme?: unknown,
  reuseGrain?: PaperGrain | null,
  coastline?: Pick<CoastlineGeometry, 'contours'> | null,
): PaperLook | null {
  const paper = paperTheme(theme);
  if (!paper || !project) return null;
  const { width, height, columns, rows, terrain } = project;
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) return null;
  const grain =
    reuseGrain && reuseGrain.tileSize === PAPER_GRAIN_TILE_SIZE && reuseGrain.color === PAPER_GRAIN_COLORS[paper]
      ? reuseGrain
      : (buildPaperGrain(paper) as PaperGrain);

  const valid = isPositiveInteger(columns) && isPositiveInteger(rows) && !!terrain && terrain.length === columns * rows;
  const field = valid ? buildLandDistance(columns, rows, terrain) : null;
  const ripples: PaperRippleLevel[] = RIPPLE_DISTANCES.map((distance, k) => ({
    distance,
    opacity: RIPPLE_OPACITIES[k],
    lines: field ? traceIsolines(field, columns, rows, distance, width, height) : [],
  }));
  const palette = mapThemePalette(paper);
  let contours: readonly CoastContour[] = [];
  if (coastline && Array.isArray(coastline.contours)) contours = coastline.contours;
  else if (valid) {
    contours = buildCoastline({ width, height, columns, rows, terrain, biome: new Uint8Array(terrain.length) }).contours;
  }
  return {
    theme: paper,
    width,
    height,
    grain,
    shading: shadingSteps(),
    shadingLines: buildShadingLines(contours),
    ripples,
    inkColor: palette.ink,
    rippleColor: palette.seaRoute,
  };
}
