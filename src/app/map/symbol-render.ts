import type { PathCommand } from './symbol-art';
import { SYMBOL_DESIGN_SIZE, symbolEntry, type PlacedSymbol, type SymbolCatalogEntry } from './symbols';
import { isMapTheme, themeSymbolColor, type MapTheme } from './themes';

/**
 * Draws symbols from their vector art onto a 2D context, and derives palette thumbnail data from
 * the same art. Pure TypeScript: no DOM globals, no Path2D, no Image and nothing asynchronous,
 * so the canvas, the PNG export and tests share one drawing routine.
 */

export type SymbolContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'translate'
  | 'scale'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'quadraticCurveTo'
  | 'bezierCurveTo'
  | 'closePath'
  | 'fill'
  | 'stroke'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
  | 'lineCap'
>;

const DEFAULT_STROKE_WIDTH = 2;

function replay(ctx: SymbolContext, command: PathCommand): void {
  switch (command[0]) {
    case 'M':
      ctx.moveTo(command[1], command[2]);
      break;
    case 'L':
      ctx.lineTo(command[1], command[2]);
      break;
    case 'Q':
      ctx.quadraticCurveTo(command[1], command[2], command[3], command[4]);
      break;
    case 'C':
      ctx.bezierCurveTo(command[1], command[2], command[3], command[4], command[5], command[6]);
      break;
    case 'Z':
      ctx.closePath();
      break;
  }
}

// Per-theme colour caches, so thousands of symbols map each art colour only once.
const colourCaches = new Map<MapTheme, Map<string, string>>();

/** The colour mapping of a theme, or null for Coloured (and an omitted or unknown theme): art as drawn. */
function colourMapper(theme: MapTheme | undefined): ((color: string) => string) | null {
  if (!isMapTheme(theme) || theme === 'coloured') return null;
  let cache = colourCaches.get(theme);
  if (!cache) colourCaches.set(theme, (cache = new Map()));
  const map = cache;
  return (color) => {
    let mapped = map.get(color);
    if (mapped === undefined) map.set(color, (mapped = themeSymbolColor(theme, color)));
    return mapped;
  };
}

/**
 * Draws one symbol centred on (x, y) at its scale, its art colours mapped through the theme
 * (default Coloured: the art as drawn). Throws 'unknown symbol kind' before touching ctx.
 */
export function drawSymbol(ctx: SymbolContext, symbol: PlacedSymbol, theme?: MapTheme): void {
  const entry = symbolEntry(symbol.kind);
  if (!entry) throw new Error('unknown symbol kind');
  const colour = colourMapper(theme);
  ctx.save();
  try {
    const half = (SYMBOL_DESIGN_SIZE / 2) * symbol.scale;
    ctx.translate(symbol.x - half, symbol.y - half);
    ctx.scale(symbol.scale, symbol.scale);
    for (const shape of entry.art) {
      ctx.beginPath();
      for (const command of shape.path) replay(ctx, command);
      if (shape.fill !== null) {
        ctx.fillStyle = colour ? colour(shape.fill) : shape.fill;
        ctx.fill();
      }
      if (shape.stroke !== null) {
        ctx.strokeStyle = colour ? colour(shape.stroke) : shape.stroke;
        ctx.lineWidth = shape.width ?? DEFAULT_STROKE_WIDTH;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
}

/** Draws the symbols in placement order, index 0 first (so later symbols are on top). */
export function drawSymbols(ctx: SymbolContext, symbols: readonly PlacedSymbol[], theme?: MapTheme): void {
  for (let i = 0; i < symbols.length; i++) drawSymbol(ctx, symbols[i], theme);
}

/** The SVG viewBox of a palette thumbnail: the symbol design box. */
export const SYMBOL_VIEWBOX = `0 0 ${SYMBOL_DESIGN_SIZE} ${SYMBOL_DESIGN_SIZE}`;

export interface SymbolThumbnailPath {
  d: string;
  fill: string;
  stroke: string;
  width: number;
}

function formatNumber(n: number): string {
  return String(Number(n.toFixed(2)));
}

/** SVG path data for a palette thumbnail, one item per art shape and in art order. */
export function symbolThumbnail(entry: SymbolCatalogEntry): SymbolThumbnailPath[] {
  return entry.art.map((shape) => ({
    d: shape.path
      .map((command) => {
        const [letter, ...numbers] = command as readonly [string, ...number[]];
        return [letter, ...numbers.map(formatNumber)].join(' ');
      })
      .join(' '),
    fill: shape.fill ?? 'none',
    stroke: shape.stroke ?? 'none',
    width: shape.width ?? DEFAULT_STROKE_WIDTH,
  }));
}
