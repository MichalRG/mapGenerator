import { TerrainCode } from './catalog';
import { LABEL_FONT_CATALOG } from './labels';
import { frameOrnament, type BorderFrameOptions, type BorderFrameStyle, type CompassLayout, type CompassStyle, type FrameLayout } from './map-decorations';
import { paperTheme, type PaperGrain } from './paper-look';
import { drawPaperGrain, type PaperLookContext } from './paper-look-render';
import type { TextureFill } from './texture-render';
import { TEXTURE_OPACITY } from './textures';
import { mapThemePalette } from './themes';

/**
 * Drawing of the map decorations (P1 THEME T3): the compass rose, the border frame's margin paper and
 * its strokes. Shared by the canvas and Export PNG. Pure TypeScript: these functions only call
 * context methods and write properties; they never read a property, never use a return value and
 * never transform the context, so everything is drawn in map units. A null layout touches no context
 * member. Every function wraps its work in save/restore and lets errors propagate.
 *
 * Draw order (canvas and PNG): raster, coastline with paper look, paths, symbols, compass rose,
 * margin paper, labels, frame lines.
 */

/** The subset of CanvasRenderingContext2D that the decorations use. */
export type DecorationContext = PaperLookContext &
  Pick<CanvasRenderingContext2D, 'strokeRect' | 'fillText' | 'font' | 'textAlign' | 'textBaseline' | 'lineJoin' | 'closePath' | 'fill' | 'arc' | 'quadraticCurveTo' | 'bezierCurveTo'>;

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
export function drawCompassRose(
  ctx: DecorationContext,
  layout: CompassLayout | null,
  theme: unknown,
  style: CompassStyle = 'classic',
): void {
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
    if (style !== 'classic') {
      drawCompassVariant(ctx, layout, style, ink, paper);
      return;
    }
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

function drawCompassVariant(
  ctx: DecorationContext,
  { centerX: x, centerY: y, radius: r }: CompassLayout,
  style: Exclude<CompassStyle, 'classic'>,
  ink: string,
  paper: string,
): void {
  const ring = (radius: number) => {
    ctx.beginPath();
    ctx.arc(x, y, radius * r, 0, Math.PI * 2);
    ctx.stroke();
  };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (style === 'nautical') {
    ring(0.65);
    ring(0.76);
    ctx.beginPath();
    for (let i = 0; i < 32; i++) {
      const angle = i * Math.PI / 16;
      const dx = Math.cos(angle) * r;
      const dy = Math.sin(angle) * r;
      const reach = i % 4 === 0 ? 0.65 : 0.71;
      ctx.moveTo(x + reach * dx, y + reach * dy);
      ctx.lineTo(x + 0.76 * dx, y + 0.76 * dy);
    }
    ctx.stroke();
    for (const dir of CARDINALS) drawPoint(ctx, x, y, dir, 0.57 * r, 0.2 * r, ink, paper);
    ctx.fillStyle = ink;
    ctx.font = `bold ${0.17 * r}px ${serifFamily()}`;
    CARDINALS.forEach(([dx, dy], i) => ctx.fillText('NESW'[i], x + dx * 0.89 * r, y + dy * 0.89 * r));
    return;
  }
  if (style === 'star') {
    ring(0.32);
    for (const [i, dir] of CARDINALS.entries()) {
      drawPoint(ctx, x, y, dir, (i === 0 ? 0.78 : 0.68) * r, 0.24 * r, ink, paper);
    }
    for (const dir of INTERCARDINALS) drawPoint(ctx, x, y, dir, 0.56 * r, 0.18 * r, ink, paper);
    ring(0.087);
  } else {
    drawPoint(ctx, x, y, CARDINALS[0], 0.7 * r, 0.41 * r, ink, paper);
    drawPoint(ctx, x, y, CARDINALS[2], 0.52 * r, 0.15 * r, paper, ink);
    ctx.beginPath();
    ctx.moveTo(x - 0.43 * r, y);
    ctx.lineTo(x + 0.43 * r, y);
    ctx.stroke();
    ring(0.13);
  }
  ctx.fillStyle = ink;
  ctx.font = `bold ${0.2 * r}px ${serifFamily()}`;
  ctx.fillText('N', x, y - 0.89 * r);
}

/** The band between the map edge and depth margin, as the current path (fill or clip it even-odd). */
function bandPath(ctx: DecorationContext, layout: FrameLayout): void {
  ctx.beginPath();
  traceFrameOutline(ctx, layout, 0);
  traceFrameOutline(ctx, layout, layout.margin);
}

/** Adds a closed contour at the given inset. Corner coordinates follow the direction of travel. */
export function traceFrameOutline(
  ctx: Pick<DecorationContext, 'rect' | 'moveTo' | 'lineTo' | 'bezierCurveTo' | 'closePath'>,
  layout: FrameLayout,
  inset = 0,
): void {
  const { width, height, outline } = layout;
  if (!outline) {
    ctx.rect(inset, inset, width - 2 * inset, height - 2 * inset);
    return;
  }
  const { shape, depth } = outline;
  const right = width - inset;
  const bottom = height - inset;
  ctx.moveTo(inset + depth, inset);
  for (const [x, y, incomingX, incomingY, outgoingX, outgoingY] of [
    [right, inset, 1, 0, 0, 1], [right, bottom, 0, 1, -1, 0],
    [inset, bottom, -1, 0, 0, -1], [inset, inset, 0, -1, 1, 0],
  ]) {
    const point = (before: number, after: number): [number, number] => [
      x + depth * (-incomingX * before + outgoingX * after),
      y + depth * (-incomingY * before + outgoingY * after),
    ];
    ctx.lineTo(...point(1, 0));
    if (shape === 'chamfered') {
      ctx.lineTo(...point(0, 1));
    } else if (shape === 'rounded') {
      ctx.bezierCurveTo(...point(.45, 0), ...point(0, .45), ...point(0, 1));
    } else if (shape === 'scalloped') {
      ctx.bezierCurveTo(...point(1, .55), ...point(.55, 1), ...point(0, 1));
    } else {
      ctx.bezierCurveTo(...point(.52, 0), ...point(.94, .42), ...point(.65, .65));
      ctx.bezierCurveTo(...point(.42, .94), ...point(0, .52), ...point(0, 1));
    }
  }
  ctx.closePath();
}

/** Removes the pixels outside a shaped outline, or paints them in the opaque export colour. */
export function finishFrameSilhouette(
  ctx: DecorationContext & Pick<CanvasRenderingContext2D, 'globalCompositeOperation'>,
  layout: FrameLayout | null,
  background?: string,
): void {
  if (!layout?.outline) return;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = background ? 'source-over' : 'destination-out';
    ctx.fillStyle = background ?? '#000000';
    ctx.beginPath();
    ctx.rect(0, 0, layout.width, layout.height);
    traceFrameOutline(ctx, layout);
    ctx.fill('evenodd');
  } finally {
    ctx.restore();
  }
}

function strokeFrameOutline(ctx: DecorationContext, layout: FrameLayout, inset: number): void {
  if (!layout.outline) {
    ctx.strokeRect(inset, inset, layout.width - 2 * inset, layout.height - 2 * inset);
    return;
  }
  ctx.beginPath();
  traceFrameOutline(ctx, layout, inset);
  ctx.stroke();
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
  color?: string,
): void {
  if (!layout) return;
  const paper = color ?? mapThemePalette(theme).terrainColors[TerrainCode.Land];
  const paperLook = paperTheme(theme) !== null;
  const grainy = paperLook && !!grain && !!grain.grain;
  ctx.save();
  try {
    ctx.fillStyle = paper;
    bandPath(ctx, layout);
    ctx.fill('evenodd');
    if (paperLook && typeof landTexture === 'function') {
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

/** Draw the selected frame design within the paper margin. */
export function drawFrameLines(
  ctx: DecorationContext,
  layout: FrameLayout | null,
  theme: unknown,
  style: BorderFrameStyle = 'classic',
  options?: BorderFrameOptions,
): void {
  if (!layout) return;
  const ink = mapThemePalette(theme).ink;
  const ornament = frameOrnament(style, options);
  const outerInk = options?.outer ?? ink;
  const ornamentInk = options?.ornamentColor ?? (style === 'floral' ? outerInk : ink);
  const { outerInset: o, innerInset: i } = layout;
  ctx.save();
  try {
    ctx.strokeStyle = outerInk;
    ctx.lineJoin = layout.outline ? 'round' : 'miter';
    ctx.setLineDash([]);
    if (style === 'floral') {
      drawFloralFrame(ctx, layout, outerInk, ornamentInk);
      return;
    }
    ctx.lineWidth = layout.outerWidth;
    strokeFrameOutline(ctx, layout, layout.outline ? Math.max(o, layout.margin * 0.1) : o);
    ctx.setLineDash([]);
    if (options?.outer || options?.inner) ctx.strokeStyle = options.inner ?? ink;
    ctx.lineWidth = layout.innerWidth;
    strokeFrameOutline(ctx, layout, i);
    if (ornament === 'none') return;
    ctx.strokeStyle = ornamentInk;
    if (ornament === 'ornate') drawOrnateFrame(ctx, layout, ornamentInk);
    else if (ornament === 'nautical' || ornament === 'inlaid')
      drawPatternedFrame(ctx, layout, ornamentInk, ornament);
    else drawWovenFrame(ctx, layout, ornamentInk, ornament);
  } finally {
    ctx.restore();
  }
}

function drawFloralFrame(
  ctx: DecorationContext,
  layout: FrameLayout,
  lineInk: string,
  leafInk: string,
): void {
  const { width, height, margin, outline } = layout;
  const rail = 0.45;
  const railStart = 3.55;
  ctx.lineWidth = Math.max(0.65, margin * 0.07);
  ctx.lineCap = 'round';
  ctx.strokeStyle = lineInk;
  if (outline) {
    strokeFrameOutline(ctx, layout, rail * margin);
  } else {
    ctx.beginPath();
    for (const [length, opposite, horizontal] of [[width, height, true], [height, width, false]] as const) {
      for (const edge of [0, opposite]) {
        const start = railStart * margin;
        const end = length - start;
        const across = edge === 0 ? rail * margin : edge - rail * margin;
        ctx.moveTo(...(horizontal ? [start, across] as const : [across, start] as const));
        ctx.lineTo(...(horizontal ? [end, across] as const : [across, end] as const));
      }
    }
    ctx.stroke();
  }

  // Draw both arms of each corner from the same artwork, reflected at the map edges.
  for (const [cornerX, cornerY, signX, signY] of [
    [0, 0, 1, 1], [width, 0, -1, 1], [0, height, 1, -1], [width, height, -1, -1],
  ]) {
    for (const horizontal of [true, false]) {
      const point = (along: number, across: number): [number, number] => {
        const offset = along * margin + (outline?.depth ?? 0);
        return [
          cornerX + signX * (horizontal ? offset : across * margin),
          cornerY + signY * (horizontal ? across * margin : offset),
        ];
      };
      if (!outline) {
        ctx.strokeStyle = lineInk;
        ctx.beginPath();
        ctx.moveTo(...point(railStart, rail));
        ctx.bezierCurveTo(...point(3.13, rail), ...point(3.11, 0.96), ...point(3.52, 0.87));
        ctx.stroke();
        ctx.fillStyle = lineInk;
        ctx.beginPath();
        ctx.arc(...point(3.52, 0.87), margin * 0.095, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.strokeStyle = leafInk;
      ctx.beginPath();
      ctx.moveTo(...point(0.82, 0.86));
      ctx.bezierCurveTo(...point(1.63, 0.34), ...point(2.12, 1.03), ...point(2.72, 0.87));
      ctx.bezierCurveTo(...point(3.22, 0.74), ...point(3.11, 0.09), ...point(2.70, 0.22));
      ctx.bezierCurveTo(...point(2.49, 0.27), ...point(2.46, 0.51), ...point(2.67, 0.48));
      ctx.moveTo(...point(0.78, 0.84));
      ctx.bezierCurveTo(...point(1.13, 0.57), ...point(1.47, 0.77), ...point(1.38, 0.94));
      ctx.bezierCurveTo(...point(1.31, 1.07), ...point(1.15, 1.00), ...point(1.20, 0.92));
      ctx.stroke();

      ctx.fillStyle = leafInk;
      ctx.beginPath();
      ctx.arc(...point(2.67, 0.48), margin * 0.14, 0, Math.PI * 2);
      ctx.fill();
      for (const [start, base, tip, reach] of [
        [0.83, 0.75, 0.53, 0.26], [1.01, 0.67, 1.48, 0.25],
        [1.38, 0.66, 2.03, 0.37], [1.60, 0.72, 2.15, 1.07],
      ]) {
        ctx.beginPath();
        ctx.moveTo(...point(start, base));
        ctx.bezierCurveTo(...point(start, (base + reach) / 2), ...point(tip, base), ...point(tip, reach));
        ctx.bezierCurveTo(...point(tip, (base + reach) / 2), ...point(start, reach), ...point(start, base));
        ctx.fill();
      }
    }
  }
}

function drawWovenFrame(
  ctx: DecorationContext,
  layout: FrameLayout,
  ink: string,
  ornament: 'botanical' | 'knotwork',
): void {
  const { width, height, margin, outline } = layout;
  const botanical = ornament === 'botanical';
  ctx.lineWidth = margin * 0.042;
  frameRail(ctx, layout, 0.18);
  frameRail(ctx, layout, 0.82);
  ctx.lineJoin = 'round';
  ctx.fillStyle = ink;
  const start = margin + (outline?.depth ?? 0);
  for (const [length, opposite, horizontal] of [[width, height, true], [height, width, false]] as const) {
    const count = Math.max(2, Math.min(140, Math.round((length - 2 * start) / (1.55 * margin))));
    const step = (length - 2 * start) / count;
    for (const edge of [0, opposite]) {
      const direction = edge === 0 ? 1 : -1;
      for (let index = 0; index < count; index++) {
        const point = (along: number, across: number): [number, number] => {
          const a = start + (index + along) * step;
          const b = edge + direction * across * margin;
          return horizontal ? [a, b] : [b, a];
        };
        ctx.beginPath();
        if (botanical) {
          const sign = index % 2 === 0 ? 1 : -1;
          ctx.moveTo(...point(0, .50));
          ctx.quadraticCurveTo(...point(.25, .50 + .39 * sign), ...point(.52, .50));
          ctx.quadraticCurveTo(...point(.75, .50 - .39 * sign), ...point(1, .50));
          ctx.stroke();
          ctx.beginPath();
          for (const [from, direction] of [[.23, sign], [.73, -sign]]) {
            ctx.moveTo(...point(from, .50 + .16 * direction));
            ctx.quadraticCurveTo(...point(from + .10, .50 + .28 * direction), ...point(from + .22, .50 + .25 * direction));
            ctx.quadraticCurveTo(...point(from + .17, .50 + .10 * direction), ...point(from, .50 + .16 * direction));
          }
          ctx.fill();
        } else {
          ctx.moveTo(...point(0, .50));
          ctx.quadraticCurveTo(...point(.25, .89), ...point(.53, .50));
          ctx.quadraticCurveTo(...point(.76, .11), ...point(1, .50));
          ctx.moveTo(...point(0, .50));
          ctx.quadraticCurveTo(...point(.22, .11), ...point(.44, .40));
          ctx.moveTo(...point(.62, .60));
          ctx.quadraticCurveTo(...point(.81, .83), ...point(1, .50));
          ctx.stroke();
        }
      }
    }
  }
  if (outline) return;
  for (const x of [margin / 2, width - margin / 2]) {
    for (const y of [margin / 2, height - margin / 2]) {
      if (botanical) {
        for (let petal = 0; petal < 5; petal++) {
          const angle = petal * Math.PI * 2 / 5 - Math.PI / 2;
          ctx.beginPath();
          ctx.arc(x + Math.cos(angle) * margin * .18, y + Math.sin(angle) * margin * .18, margin * .085, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(x, y - margin * .29);
        ctx.quadraticCurveTo(x + margin * .25, y - margin * .22, x + margin * .29, y);
        ctx.quadraticCurveTo(x + margin * .21, y + margin * .27, x, y + margin * .29);
        ctx.quadraticCurveTo(x - margin * .25, y + margin * .22, x - margin * .29, y);
        ctx.quadraticCurveTo(x - margin * .21, y - margin * .27, x, y - margin * .29);
        ctx.closePath();
        ctx.stroke();
      }
      frameDiamond(ctx, x, y, margin * .067, margin * .067);
    }
  }
}

function frameRail(ctx: DecorationContext, layout: FrameLayout, depth: number): void {
  strokeFrameOutline(ctx, layout, depth * layout.margin);
}

function drawOrnateFrame(ctx: DecorationContext, layout: FrameLayout, ink: string): void {
  const { width, height, margin, outline } = layout;
  ctx.lineWidth = margin * 0.045;
  frameRail(ctx, layout, 0.24);
  frameRail(ctx, layout, 0.81);
  ctx.lineWidth = margin * 0.064;
  ctx.lineJoin = 'round';
  ctx.fillStyle = ink;
  for (const [x, y, sx, sy] of [
    [0, 0, 1, 1], [width, 0, -1, 1], [0, height, 1, -1], [width, height, -1, -1],
  ]) {
    const point = (u: number, v: number): [number, number] => [x + u * sx * margin, y + v * sy * margin];
    const shift = (outline?.depth ?? 0) / margin;
    ctx.beginPath();
    for (const horizontal of [true, false]) {
      const arm = (along: number, across: number) => horizontal
        ? point(along + shift, across) : point(across, along + shift);
      ctx.moveTo(...arm(0.43, 0.58));
      ctx.quadraticCurveTo(...arm(0.72, 0.23), ...arm(1.13, 0.48));
      ctx.quadraticCurveTo(...arm(1.59, 0.78), ...arm(1.97, 0.46));
      ctx.quadraticCurveTo(...arm(1.72, 0.32), ...arm(1.48, 0.45));
    }
    ctx.stroke();
    if (!outline) {
      ctx.beginPath();
      ctx.moveTo(...point(0.53, 0.36));
      ctx.quadraticCurveTo(...point(0.56, 0.50), ...point(0.73, 0.52));
      ctx.quadraticCurveTo(...point(0.57, 0.57), ...point(0.52, 0.73));
      ctx.quadraticCurveTo(...point(0.50, 0.56), ...point(0.36, 0.53));
      ctx.quadraticCurveTo(...point(0.50, 0.48), ...point(0.53, 0.36));
      ctx.closePath();
      ctx.fill();
    }
    for (const centre of [point(2.17 + shift, 0.50), point(0.50, 2.17 + shift)]) {
      ctx.beginPath();
      ctx.arc(...centre, margin * 0.069, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawPatternedFrame(
  ctx: DecorationContext,
  layout: FrameLayout,
  ink: string,
  style: 'nautical' | 'inlaid',
): void {
  const { width, height, margin, outline } = layout;
  const nautical = style === 'nautical';
  ctx.lineWidth = margin * 0.04;
  frameRail(ctx, layout, nautical ? 0.28 : 0.31);
  frameRail(ctx, layout, nautical ? 0.71 : 0.69);
  ctx.fillStyle = ink;
  for (const [length, opposite, horizontal] of [[width, height, true], [height, width, false]] as const) {
    const start = margin + (outline?.depth ?? 0);
    const target = margin * (nautical ? 2.35 : 1.26);
    const count = Math.max(2, Math.min(160, 2 * Math.round((length - start * 2) / (target * 2))));
    const step = (length - start * 2) / count;
    for (const edge of [0, opposite]) {
      const direction = edge === 0 ? 1 : -1;
      const centre = edge + direction * margin / 2;
      for (let index = 0; index < count; index += nautical ? 2 : 1) {
        const along = start + index * step;
        if (nautical) {
          const v = centre - margin * 0.20;
          if (horizontal) ctx.fillRect(along, v, step, margin * 0.40);
          else ctx.fillRect(v, along, margin * 0.40, step);
        } else {
          const middle = along + step / 2;
          const x = horizontal ? middle : centre;
          const y = horizontal ? centre : middle;
          const halfLength = Math.min(step * 0.27, margin * 0.33);
          frameDiamond(ctx, x, y, horizontal ? halfLength : margin * 0.13,
            horizontal ? margin * 0.13 : halfLength);
        }
      }
    }
  }
  if (outline) return;
  for (const x of [margin / 2, width - margin / 2]) {
    for (const y of [margin / 2, height - margin / 2]) {
      if (nautical) {
        ctx.strokeRect(x - margin * 0.14, y - margin * 0.14, margin * 0.28, margin * 0.28);
      } else {
        frameDiamond(ctx, x, y, margin * 0.26, margin * 0.26);
      }
    }
  }
}

function frameDiamond(ctx: DecorationContext, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.moveTo(x - rx, y);
  ctx.lineTo(x, y - ry);
  ctx.lineTo(x + rx, y);
  ctx.lineTo(x, y + ry);
  ctx.closePath();
  ctx.fill();
}
