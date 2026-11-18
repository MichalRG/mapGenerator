import { TerrainCode } from './catalog';
import { LABEL_FONT_CATALOG } from './labels';
import type { CompassLayout, FrameLayout } from './map-decorations';
import type { PaperGrain } from './paper-look';
import { drawPaperGrain, type PaperLookContext } from './paper-look-render';
import type { TextureFill } from './texture-render';
import { TEXTURE_OPACITY } from './textures';
import { mapThemePalette } from './themes';

/**
 * Drawing of the map decorations (P1 THEME T3): the compass rose, the border frame's margin paper and
 * its two lines. Shared by the canvas and Export PNG. Pure TypeScript: these functions only call
 * context methods and write properties; they never read a property, never use a return value and
 * never transform the context, so everything is drawn in map units. A null layout touches no context
 * member. Every function wraps its work in save/restore and lets errors propagate.
 *
 * Draw order (canvas and PNG): raster, coastline with paper look, paths, symbols, compass rose,
 * margin paper, labels, frame lines.
 */

/** The subset of CanvasRenderingContext2D that the decorations use. */
export type DecorationContext = PaperLookContext &
  Pick<CanvasRenderingContext2D, 'strokeRect' | 'fillText' | 'font' | 'textAlign' | 'textBaseline' | 'lineJoin' | 'closePath' | 'fill' | 'arc'>;

/** The grain of the margin paper: the T2 grain, drawn through drawGrain when given (the canvas pattern). */
export interface MarginGrain {
  readonly grain: PaperGrain | null | undefined;
  readonly drawGrain?: () => void;
}

// Compass proportions, as fractions of the radius.
const CARDINAL_REACH = 0.78;
const CARDINAL_HALF_WIDTH = 0.12;
const INTERCARDINAL_REACH = 0.45;
const INTERCARDINAL_HALF_WIDTH = 0.08;
const RING_RADIUS = 0.55;
const OUTLINE_WIDTH = 0.015;
const LETTER_SIZE = 0.2;
const LETTER_CENTRE = 0.89;

const D = Math.SQRT1_2;
/** Directions in map units (north is negative y), each with its two neighbours 45 degrees away. */
const CARDINALS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const INTERCARDINALS: ReadonlyArray<readonly [number, number]> = [
  [D, -D],
  [D, D],
  [-D, D],
  [-D, -D],
];

/** Rotates a unit vector by +45 or -45 degrees. */
function turn45(dir: readonly [number, number], sign: 1 | -1): [number, number] {
  const [x, y] = dir;
  return [D * x - sign * D * y, sign * D * x + D * y];
}

function serifFamily(): string {
  return LABEL_FONT_CATALOG.find((entry) => entry.id === 'serif')?.family ?? 'serif';
}

/** One point of the rose as two triangles: the left half in the ink, the right half in the paper colour. */
function drawPoint(
  ctx: DecorationContext,
  cx: number,
  cy: number,
  dir: readonly [number, number],
  reach: number,
  halfWidth: number,
  ink: string,
  paper: string,
): void {
  const tipX = cx + dir[0] * reach;
  const tipY = cy + dir[1] * reach;
  for (const sign of [-1, 1] as const) {
    const side = turn45(dir, sign);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(cx + side[0] * halfWidth, cy + side[1] * halfWidth);
    ctx.closePath();
    ctx.fillStyle = sign < 0 ? ink : paper;
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * An original eight-point compass rose centred in the layout box: four long cardinal points (north
 * toward negative y), four shorter intercardinal points, a thin ring and a small serif 'N' above the
 * north point, in the theme ink and Land colour.
 */
export function drawCompassRose(ctx: DecorationContext, layout: CompassLayout | null, theme: unknown): void {
  if (!layout) return;
  const palette = mapThemePalette(theme);
  const ink = palette.ink;
  const paper = palette.terrainColors[TerrainCode.Land];
  const { centerX: cx, centerY: cy, radius: r } = layout;
  ctx.save();
  try {
    ctx.setLineDash([]);
    ctx.strokeStyle = ink;
    ctx.lineWidth = OUTLINE_WIDTH * r;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.arc(cx, cy, RING_RADIUS * r, 0, Math.PI * 2);
    ctx.stroke();
    // The shorter points first, so the cardinal points lie on top.
    for (const dir of INTERCARDINALS) {
      drawPoint(ctx, cx, cy, dir, INTERCARDINAL_REACH * r, INTERCARDINAL_HALF_WIDTH * r, ink, paper);
    }
    for (const dir of CARDINALS) {
      drawPoint(ctx, cx, cy, dir, CARDINAL_REACH * r, CARDINAL_HALF_WIDTH * r, ink, paper);
    }
    ctx.fillStyle = ink;
    ctx.font = `bold ${LETTER_SIZE * r}px ${serifFamily()}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cx, cy - LETTER_CENTRE * r);
  } finally {
    ctx.restore();
  }
}

/** The band between the map edge and depth margin, as the current path (fill or clip it even-odd). */
function bandPath(ctx: DecorationContext, layout: FrameLayout): void {
  const { width: w, height: h, margin: m } = layout;
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.rect(m, m, w - 2 * m, h - 2 * m);
}

/**
 * The margin paper: the band filled with the theme Land colour. In Parchment and Monochrome, with a
 * grain, the T2 grain is drawn clipped to the band (through grain.drawGrain when given). Coloured has
 * no grain. The interior is never touched. With a land texture (A2) in Parchment or Monochrome, the
 * texture is drawn clipped to the band at TEXTURE_OPACITY instead of the grain.
 */
export function drawFrameMargin(
  ctx: DecorationContext,
  layout: FrameLayout | null,
  theme: unknown,
  grain?: MarginGrain | null,
  landTexture?: TextureFill | null,
): void {
  if (!layout) return;
  const paper = mapThemePalette(theme).terrainColors[TerrainCode.Land];
  const paperTheme = theme === 'parchment' || theme === 'monochrome';
  const grainy = paperTheme && !!grain && !!grain.grain;
  ctx.save();
  try {
    ctx.fillStyle = paper;
    bandPath(ctx, layout);
    ctx.fill('evenodd');
    if (paperTheme && typeof landTexture === 'function') {
      // A2: the land texture takes the place of the grain on the margin paper, at the texture blend.
      ctx.clip('evenodd');
      ctx.globalAlpha = TEXTURE_OPACITY;
      landTexture();
    } else if (grainy && grain && grain.grain) {
      ctx.clip('evenodd');
      if (grain.drawGrain) grain.drawGrain();
      else drawPaperGrain(ctx, grain.grain, layout.width, layout.height);
    }
  } finally {
    ctx.restore();
  }
}

/** The two frame lines in the theme ink: the heavier outer line at the map edge, the thin inner line at depth margin. */
export function drawFrameLines(ctx: DecorationContext, layout: FrameLayout | null, theme: unknown): void {
  if (!layout) return;
  const ink = mapThemePalette(theme).ink;
  const { width: w, height: h, outerInset: o, innerInset: i } = layout;
  ctx.save();
  try {
    ctx.strokeStyle = ink;
    ctx.lineJoin = 'miter';
    ctx.setLineDash([]);
    ctx.lineWidth = layout.outerWidth;
    ctx.strokeRect(o, o, w - 2 * o, h - 2 * o);
    ctx.setLineDash([]);
    ctx.lineWidth = layout.innerWidth;
    ctx.strokeRect(i, i, w - 2 * i, h - 2 * i);
  } finally {
    ctx.restore();
  }
}
