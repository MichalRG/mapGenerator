import type { CoastFringeCell, CoastRgb, CoastlineGeometry } from './coastline';
import { TerrainCode } from './catalog';
import type { BiomeBorders, BiomeRegion } from './biome-borders';
import { addLandAreaPath, addLandRings, hasLandArea } from './land-area-path';
import { HIDDEN_LAYER_COLOR, type TerrainVisibility } from './layers';
import { INK } from './symbol-art';
import type { PaperLook } from './paper-look';
import { drawInnerShading, drawPaperGrain, drawRipples, type PaperLookContext } from './paper-look-render';
import { drawPaperArea, drawPaperSurface, drawWaterTextures, hasTextureFills, waterTextureParts, type TextureFills, type WaterTextureFills } from './texture-render';
import { mapThemePalette, type MapTheme } from './themes';
import { CELL_SIZE, type SoftCoastStyle } from './map-project';
import { drawCracks } from './cracks-render';
import { drawWilds } from './wilds-render';

export type { PaperLookContext } from './paper-look-render';

export interface BiomeTexturePaint {
  readonly draw: (ctx: CoastlineContext) => void;
  readonly preserveBase?: boolean;
  readonly biomeStyles?: ReadonlyMap<number, string | CanvasPattern>;
  readonly afterPaper?: (ctx: CoastlineContext) => void;
}

/**
 * Coastline drawing shared by the canvas and the PNG export. Pure TypeScript: no DOM globals,
 * no Path2D and nothing asynchronous. It only calls context methods and writes style properties;
 * it never reads a property value, never uses a return value and never transforms the context,
 * so everything is drawn in map units.
 *
 * Order: a clip to the map rectangle; the Land fringe cells in their neighbour colour outside the
 * smoothed land; the non-Land fringe cells in their Land colour inside it; then the smooth biome
 * regions (P1 DEBT D5), when the geometry has them, inside the smoothed land (inside the map clip
 * alone on a map without a coast); then the Wilds overlay (wilds-render.ts) while Land is shown, after
 * the paper surface and biome textures on paper themes; then the ink outline.
 */

/** The subset of CanvasRenderingContext2D that coastline drawing uses. */
export type CoastlineContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'rect'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'clip'
  | 'fill'
  | 'stroke'
  | 'setLineDash'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'lineCap'
  | 'globalAlpha'
> & {
  /** SVG can reference one path for all the widths in a feathered stroke. */
  strokeBands?(bands: readonly StrokeBand[]): void;
};

interface StrokeBand {
  readonly width: number;
  readonly opacity: number;
}

/** Outline width in map units, so it scales with the map like path widths. */
export const COASTLINE_WIDTH = 1.5;
export const COASTLINE_COLOR = INK;

function hex2(value: number): string {
  const v = Math.max(0, Math.min(255, Math.round(value)));
  return v.toString(16).padStart(2, '0');
}

/** Lowercase '#rrggbb'. */
export function coastlineFillStyle(rgb: CoastRgb): string {
  return `#${hex2(rgb[0])}${hex2(rgb[1])}${hex2(rgb[2])}`;
}

/** Fringe cells of one fill colour, in fringe order. */
interface FillBatch {
  readonly style: string;
  readonly cells: readonly CoastFringeCell[];
}

/** The fringe split into the outside and inside groups, each batched by colour. */
interface FillPlan {
  readonly outside: readonly FillBatch[];
  readonly inside: readonly FillBatch[];
}

// The canvas redraws the same cached geometry on every pan, zoom and resize frame, so the grouping
// and colour formatting are done once per fringe array. Geometry is immutable (readonly types), and
// buildCoastline returns a fresh fringe array for every build.
const fillPlans = new WeakMap<readonly CoastFringeCell[], FillPlan>();

/** Batches cells by colour in order of first appearance, so same-colour neighbours show no seam. */
function batchByColour(cells: readonly CoastFringeCell[]): FillBatch[] {
  const groups = new Map<string, CoastFringeCell[]>();
  for (const cell of cells) {
    const style = coastlineFillStyle(cell.rgb);
    const group = groups.get(style);
    if (group) group.push(cell);
    else groups.set(style, [cell]);
  }
  return Array.from(groups, ([style, group]) => ({ style, cells: group }));
}

function fillPlan(fringe: readonly CoastFringeCell[]): FillPlan {
  let plan = fillPlans.get(fringe);
  if (!plan) {
    plan = {
      outside: batchByColour(fringe.filter((cell) => cell.side === 'outside')),
      inside: batchByColour(fringe.filter((cell) => cell.side === 'inside')),
    };
    fillPlans.set(fringe, plan);
  }
  return plan;
}

function fillGroup(
  ctx: CoastlineContext,
  geometry: CoastlineGeometry,
  batches: readonly FillBatch[],
  outsideLand: boolean,
  biomes?: BiomeBorders | null,
): void {
  if (batches.length === 0 && !biomes) return;
  ctx.save();
  try {
    ctx.beginPath();
    // Even-odd over the map rectangle plus the land rings is the map minus the smoothed land.
    addLandAreaPath(ctx, geometry, outsideLand);
    ctx.clip('evenodd');
    for (const batch of batches) {
      ctx.fillStyle = batch.style;
      ctx.beginPath();
      for (const cell of batch.cells) ctx.rect(cell.x, cell.y, cell.width, cell.height);
      ctx.fill();
    }
    if (biomes) fillBiomeRegions(ctx, biomes);
  } finally {
    ctx.restore();
  }
}

/** The biome borders of the geometry when they have regions, else null. */
function biomesOf(geometry: CoastlineGeometry): BiomeBorders | null {
  const biomes = geometry.biomes;
  return biomes && biomes.regions.length > 0 ? biomes : null;
}

/** True when the geometry draws nothing without a look: no contour, ring, fringe cell or biome region. */
function isBlank(geometry: CoastlineGeometry, withBiomes: boolean): boolean {
  const { contours, fillRings, fringe } = geometry;
  return contours.length === 0 && fillRings.length === 0 && fringe.length === 0 && !(withBiomes && biomesOf(geometry));
}

/**
 * The inside fringe fills and then, in the same clip to the smoothed land, the smooth biome regions:
 * one even-odd fill per region, in ascending class order. On a map without a coast (no fringe) the
 * regions are filled inside the enclosing map clip alone. Without biome regions this is exactly the
 * inside fillGroup.
 */
function fillInsideAndBiomes(ctx: CoastlineContext, geometry: CoastlineGeometry, batches: readonly FillBatch[], paint?: BiomeTexturePaint | null): void {
  const biomes = biomesOf(geometry);
  if (!paint || paint.preserveBase) {
    if (biomes && geometry.fringe.length === 0) fillBiomeRegions(ctx, biomes);
    else fillGroup(ctx, geometry, batches, false, biomes);
  }
  paint?.draw(ctx);
  drawBiomeTransitions(ctx, geometry, paint?.biomeStyles);
}

function fillBiomeRegions(ctx: CoastlineContext, biomes: BiomeBorders): void {
  for (const region of biomes.regions) {
    ctx.fillStyle = coastlineFillStyle(region.rgb);
    ctx.beginPath();
    addLandRings(ctx, region.rings);
    ctx.fill('evenodd');
  }
}

const BIOME_BLEND_BANDS = (() => {
  const steps = 8;
  let opacity = 0;
  return Array.from({ length: steps }, (_, step): StrokeBand => {
    const t = (step + 1) / steps;
    const next = 0.5 * t * t * (3 - 2 * t);
    // Each narrower stroke builds on the opacity of the broader ones underneath it.
    const band = { width: 6 * CELL_SIZE * (1 - step / steps), opacity: (next - opacity) / (1 - opacity) };
    opacity = next;
    return band;
  });
})();

/** Fade in each neighbour's fill on the opposite side of their common border. */
function drawBiomeTransitions(
  ctx: CoastlineContext,
  geometry: CoastlineGeometry,
  styles?: BiomeTexturePaint['biomeStyles'],
): void {
  const biomes = geometry.biomes;
  if (!biomes?.transitions?.length) return;
  const styleOf = (region: BiomeRegion) => styles?.get(region.biome) ?? coastlineFillStyle(region.rgb);
  ctx.save();
  try {
    if (hasLandArea(geometry)) {
      ctx.beginPath();
      addLandRings(ctx, geometry.fillRings);
      ctx.clip('evenodd');
    }
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const region of biomes.regions) {
      const style = styleOf(region);
      const neighbours = biomes.transitions.flatMap(({ a, b, segments }) => {
        const other = a === region ? b : b === region ? a : null;
        if (!other) return [];
        const otherStyle = styleOf(other);
        return otherStyle === style ? [] : [{ style: otherStyle, segments }];
      });
      if (!neighbours.length) continue;
      ctx.save();
      try {
        ctx.beginPath();
        addLandRings(ctx, region.rings);
        ctx.clip('evenodd');
        for (const neighbour of neighbours) blendBiomeSide(ctx, neighbour.style, neighbour.segments);
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
}

function blendBiomeSide(
  ctx: CoastlineContext,
  style: string | CanvasPattern,
  segments: readonly number[],
): void {
  ctx.beginPath();
  for (let i = 0; i < segments.length; i += 4) {
    ctx.moveTo(segments[i], segments[i + 1]);
    ctx.lineTo(segments[i + 2], segments[i + 3]);
  }
  ctx.strokeStyle = style;
  if (ctx.strokeBands) {
    ctx.strokeBands(BIOME_BLEND_BANDS);
    return;
  }
  for (const { width, opacity } of BIOME_BLEND_BANDS) {
    ctx.globalAlpha = opacity;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** The theme's coastline edge colour: the ink. */
export function defaultCoastlineColor(theme: MapTheme | undefined): string {
  return mapThemePalette(theme).ink.toLowerCase();
}

/**
 * The default soft coast glow colours ('#rrggbb'): the ink on the land side, the Water colour (the
 * custom lake colour when given, else the theme's) lightened halfway to white on the water side.
 */
export function defaultSoftCoastColors(theme: MapTheme | undefined, lakeColor?: string | null): { readonly land: string; readonly water: string } {
  const palette = mapThemePalette(theme);
  const water = hexRgb(lakeColor ?? palette.terrainColors[TerrainCode.Water]).map((c) => Math.round((c + 255) / 2));
  return { land: palette.ink.toLowerCase(), water: `#${water.map(hex2).join('')}` };
}

function hexRgb(color: string): number[] {
  return [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
}

/** The outline of every contour, in the custom coastline colour or else the theme ink. */
function strokeOutline(ctx: CoastlineContext, geometry: CoastlineGeometry, theme: MapTheme | undefined): void {
  const { contours } = geometry;
  if (contours.length === 0) return;
  ctx.setLineDash([]);
  ctx.strokeStyle = geometry.coastlineColor ?? mapThemePalette(theme).ink;
  ctx.lineWidth = COASTLINE_WIDTH;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  contourPath(ctx, geometry);
  ctx.stroke();
}

function contourPath(ctx: CoastlineContext, geometry: CoastlineGeometry): void {
  ctx.beginPath();
  for (const contour of geometry.contours) {
    const p = contour.points;
    if (p.length < 4) continue;
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i + 1 < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    if (contour.closed) ctx.closePath();
  }
}

const SOFT_COAST_STROKES: readonly (readonly [number, number])[] = [[24, 0.04], [18, 0.06], [12, 0.09], [6, 0.14]];

/** The [width, opacity] soft coast strokes: width scales the widths, strength the opacities (capped at 1). */
export function softCoastStrokes(
  style: SoftCoastStyle | undefined, base: readonly (readonly [number, number])[] = SOFT_COAST_STROKES,
): (readonly [number, number])[] {
  if (!style) return base.map(([width, opacity]) => [width, opacity] as const);
  return base.map(([width, opacity]) => [
    Math.round(width * style.width * 1e4) / 1e4,
    Math.min(1, Math.round(opacity * style.strength * 1e4) / 1e4),
  ] as const);
}

function drawSoftCoast(
  ctx: CoastlineContext, geometry: CoastlineGeometry, theme: MapTheme | undefined, land = true, water = true,
): void {
  if (!geometry.softCoast || geometry.contours.length === 0) return;
  const defaults = defaultSoftCoastColors(theme, geometry.lakeColor);
  const style = geometry.softCoastStyle;
  const strokes = softCoastStrokes(style);
  for (const outside of [false, true]) {
    if (outside ? !water : !land) continue;
    // A custom colour is used as-is, without the water-side lightening.
    const rgb = hexRgb(outside ? style?.waterColor ?? defaults.water : style?.landColor ?? defaults.land);
    ctx.save();
    try {
      ctx.beginPath();
      addLandAreaPath(ctx, geometry, outside);
      ctx.clip('evenodd');
      ctx.setLineDash([]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'butt';
      contourPath(ctx, geometry);
      for (const [width, opacity] of strokes) {
        ctx.strokeStyle = `rgba(${rgb.join(',')},${opacity})`;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }
}

/**
 * The water textures to draw: none while an imported sea texture covers the water (A2 wins) or when
 * the geometry leaves neither texture anything to draw.
 */
function activeWater(
  geometry: CoastlineGeometry,
  water: WaterTextureFills | null | undefined,
  look: PaperLook | null | undefined,
  textures: TextureFills | null | undefined,
): WaterTextureFills | null {
  if (!water || (look && typeof textures?.sea === 'function')) return null;
  const parts = waterTextureParts(geometry, water);
  return parts.sea || parts.lakes ? water : null;
}

/**
 * The outline is stroked in the theme ink (Coloured: COASTLINE_COLOR); fills use the geometry's fringe rgb.
 *
 * With a paper look (P1 THEME T2, Parchment and Monochrome) the order inside the map clip is: the
 * fringe fills, the grain (through `drawGrain` when given, else the pure drawPaperGrain), the inner
 * shading, the ripples, then the ink outline. The grain is drawn even when the map has no coastline.
 * Without a look (null or undefined) the drawing is exactly the three-argument one.
 *
 * Imported textures (A2) come as fills per area in `textures`, used only with a paper look: they take
 * the place of the grain on their area (see drawPaperSurface). Without any fill the drawing is exactly
 * the five-argument one.
 *
 * Built-in water textures (`water`) are drawn after the fringe fills and before the paper surface, soft
 * coast and outline, in both paths; an imported sea texture (with a look) takes their place on all water.
 */
export function drawCoastline(ctx: CoastlineContext, geometry: CoastlineGeometry, theme?: MapTheme): void;
export function drawCoastline(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  theme: MapTheme | undefined,
  look: PaperLook | null | undefined,
  drawGrain?: () => void,
  textures?: TextureFills | null,
  biomePaint?: BiomeTexturePaint | null,
  water?: WaterTextureFills | null,
): void;
export function drawCoastline(
  ctx: CoastlineContext,
  geometry: CoastlineGeometry,
  theme?: MapTheme,
  look?: PaperLook | null,
  drawGrain?: () => void,
  textures?: TextureFills | null,
  biomePaint?: BiomeTexturePaint | null,
  water?: WaterTextureFills | null,
): void {
  if (look) {
    drawWithPaperLook(ctx as PaperLookContext, geometry, theme, look, drawGrain, textures, biomePaint, activeWater(geometry, water, look, textures));
    return;
  }
  const waterPaint = activeWater(geometry, water, look, textures);
  // Nothing to draw touches no context member at all.
  if (!biomePaint && !waterPaint && !geometry.wilds && !geometry.cracks && isBlank(geometry, true)) return;
  const { outside, inside } = fillPlan(geometry.fringe);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, geometry.width, geometry.height);
    ctx.clip();
    fillGroup(ctx, geometry, outside, true);
    fillInsideAndBiomes(ctx, geometry, inside, biomePaint);
    drawWilds(ctx, geometry, theme);
    drawCracks(ctx, geometry, theme);
    if (waterPaint) drawWaterTextures(ctx, geometry, waterPaint);
    drawSoftCoast(ctx, geometry, theme);
    strokeOutline(ctx, geometry, theme);
  } finally {
    ctx.restore();
  }
}

function drawWithPaperLook(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  theme: MapTheme | undefined,
  look: PaperLook,
  drawGrain: (() => void) | undefined,
  textures: TextureFills | null | undefined,
  biomePaint?: BiomeTexturePaint | null,
  water?: WaterTextureFills | null,
): void {
  const { outside, inside } = fillPlan(geometry.fringe);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, geometry.width, geometry.height);
    ctx.clip();
    fillGroup(ctx, geometry, outside, true);
    fillInsideAndBiomes(ctx, geometry, inside, biomePaint);
    if (water) drawWaterTextures(ctx, geometry, water);
    if (hasTextureFills(textures)) drawPaperSurface(ctx, geometry, look, drawGrain, textures);
    else if (drawGrain) drawGrain();
    else drawPaperGrain(ctx, look.grain, look.width, look.height);
    biomePaint?.afterPaper?.(ctx);
    drawWilds(ctx, geometry, theme);
    drawCracks(ctx, geometry, theme);
    if (!geometry.softCoast) drawInnerShading(ctx, geometry, look);
    drawRipples(ctx, look);
    drawSoftCoast(ctx, geometry, theme);
    strokeOutline(ctx, geometry, theme);
  } finally {
    ctx.restore();
  }
}

/** The cells of a fringe group as one batch in the hidden-area colour. */
function hiddenBatch(batches: readonly FillBatch[]): FillBatch[] {
  const cells = batches.flatMap((batch) => batch.cells);
  return cells.length > 0 ? [{ style: HIDDEN_LAYER_COLOR, cells }] : [];
}

/**
 * The coastline and paper look with terrain layer visibility (P1 LAYERS L1), shared by the canvas
 * and Export PNG. With both layers shown it is exactly drawCoastline. With both hidden it touches
 * nothing. Otherwise, inside the map clip: the fringe fills of the shown side in their colours, the
 * fringe cells of the hidden side once in HIDDEN_LAYER_COLOR (so the edge to the hidden area stays
 * smooth), then with a look the paper surface (texture, else grain) of the shown area only, then the
 * inner shading and the ink outline only while Land is shown, and the ripples only while Water is shown.
 * Land owns the 'inside' fringe (non-Land cells inside the smoothed land), Water the 'outside' one.
 * The water textures (`water`) are drawn only while Water is shown.
 */
export function drawVisibleCoastline(
  ctx: PaperLookContext,
  geometry: CoastlineGeometry,
  visibility: TerrainVisibility,
  theme?: MapTheme,
  look?: PaperLook | null,
  drawGrain?: () => void,
  textures?: TextureFills | null,
  biomePaint?: BiomeTexturePaint | null,
  waterFills?: WaterTextureFills | null,
): void {
  const land = visibility.land !== false;
  const water = visibility.water !== false;
  if (land && water) {
    drawCoastline(ctx, geometry, theme, look, drawGrain, textures, biomePaint, waterFills);
    return;
  }
  if (!land && !water) return;
  const waterPaint = water ? activeWater(geometry, waterFills, look, textures) : null;
  // The biome regions belong to Land, so with Land hidden they count as nothing to draw.
  if (!look && !biomePaint && !waterPaint && !(land && (geometry.wilds || geometry.cracks)) && isBlank(geometry, land)) return;
  const { outside, inside } = fillPlan(geometry.fringe);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, geometry.width, geometry.height);
    ctx.clip();
    if (land) {
      fillGroup(ctx, geometry, hiddenBatch(outside), true);
      fillInsideAndBiomes(ctx, geometry, inside, biomePaint);
      if (!look) {
        drawWilds(ctx, geometry, theme);
        drawCracks(ctx, geometry, theme);
      }
    } else {
      fillGroup(ctx, geometry, outside, true);
      fillGroup(ctx, geometry, hiddenBatch(inside), false);
    }
    if (waterPaint) drawWaterTextures(ctx, geometry, waterPaint);
    if (look) {
      const area = land ? 'land' : 'sea';
      drawPaperArea(ctx, geometry, area, look, drawGrain, textures?.[area]);
      if (land) {
        biomePaint?.afterPaper?.(ctx);
        drawWilds(ctx, geometry, theme);
        drawCracks(ctx, geometry, theme);
      }
      if (land && !geometry.softCoast) drawInnerShading(ctx, geometry, look);
      if (water) drawRipples(ctx, look);
    }
    drawSoftCoast(ctx, geometry, theme, land, water);
    if (land) strokeOutline(ctx, geometry, theme);
  } finally {
    ctx.restore();
  }
}
