import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import { SYMBOL_FEATHER_STOPS } from './symbol-art';
import { parchmentSymbolArt } from './parchment-symbol-art';
import { skinnedArt } from './person-skin';
import { speciesArt } from './beast-species';
import { SYMBOL_DESIGN_SIZE, compareSymbolDepth, isCustomSymbol, symbolEntry, symbolRotationRadians, type PlacedSymbol, type SymbolCatalogEntry } from './symbols';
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
  | 'rotate'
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
  | 'drawImage'
  | 'globalAlpha'
  | 'createLinearGradient'
  | 'createRadialGradient'
> & {
  filter?: string;
  drawShadedImage?(
    image: CanvasImageSource, x: number, y: number, width: number, height: number,
    transform: SymbolShadeTransform,
  ): void;
};

export interface SymbolShadeTransform {
  readonly slope: number;
  readonly offset: number;
}

/**
 * A decoded imported icon (A1), as a drawable with its intrinsic size. The editor layer decodes the
 * image; this module only draws what it is given.
 */
export interface SymbolIcon {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

/** Resolves an icon id to its decoded drawable; null or undefined when it is missing or not ready. */
export type SymbolIconLookup = (assetId: string) => SymbolIcon | null | undefined;

const positive = (n: number): boolean => Number.isFinite(n) && n > 0;

/**
 * The box of a custom symbol: the icon fitted inside the SYMBOL_DESIGN_SIZE x scale square, keeping its
 * aspect ratio and centred on (x, y). An icon without a positive, finite width or height counts as square.
 */
export function customSymbolBox(
  symbol: PlacedSymbol,
  icon: Pick<SymbolIcon, 'width' | 'height'>,
): { x: number; y: number; width: number; height: number } {
  const side = SYMBOL_DESIGN_SIZE * symbol.scale;
  let width = side;
  let height = side;
  if (positive(icon.width) && positive(icon.height)) {
    if (icon.width >= icon.height) height = (side * icon.height) / icon.width;
    else width = (side * icon.width) / icon.height;
  }
  return { x: symbol.x - width / 2, y: symbol.y - height / 2, width, height };
}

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
 * A custom symbol draws its icon from the lookup, and throws an error naming the icon before touching
 * ctx when the lookup is missing or has no drawable for it.
 */
export function drawSymbol(
  ctx: SymbolContext,
  symbol: PlacedSymbol,
  theme?: MapTheme,
  icons?: SymbolIconLookup | null,
): void {
  if (isCustomSymbol(symbol)) {
    // An imported icon: one image in its box, never recoloured by the theme (A1 AC16, AC17).
    const asset = symbol.asset as string;
    const icon = icons ? icons(asset) : null;
    if (!icon) throw new Error(`missing icon "${asset}"`);
    const box = customSymbolBox(symbol, icon);
    const outerAlpha = applyOpacity(ctx, symbol);
    try {
      const shade = symbol.shade ?? 0;
      const amount = 0.28 * Math.abs(shade);
      const transform = { slope: 1 - amount, offset: shade > 0 ? amount : 0 };
      if (shade !== 0 && !ctx.drawShadedImage) {
        if (!('filter' in ctx)) throw new Error('symbol shade requires image filter support');
        ctx.filter = shade < 0
          ? `brightness(${transform.slope})`
          : `invert(1) brightness(${transform.slope}) invert(1)`;
      }
      let x = box.x, y = box.y;
      if (symbol.rotation || symbol.mirror) {
        ctx.translate(symbol.x, symbol.y);
        if (symbol.rotation) ctx.rotate(symbolRotationRadians(symbol));
        if (symbol.mirror) ctx.scale(-1, 1);
        x = -box.width / 2;
        y = -box.height / 2;
      }
      if (shade !== 0 && ctx.drawShadedImage)
        ctx.drawShadedImage(icon.image, x, y, box.width, box.height, transform);
      else ctx.drawImage(icon.image, x, y, box.width, box.height);
    } finally {
      restoreOpacity(ctx, outerAlpha);
    }
    return;
  }
  const entry = symbolEntry(symbol.kind);
  if (!entry) throw new Error('unknown symbol kind');
  const paper = theme === 'parchment' || theme === 'parchment-tinted';
  // A person's skin tone and a beast's species are applied first, so every theme converts them by its own rules.
  const source = speciesArt(skinnedArt(entry.art, symbol.skin), symbol.species);
  const art = paper ? parchmentSymbolArt(entry.kind, source, theme) : source;
  const colour = paper ? null : colourMapper(theme);
  const shadeStrokes = paper && !art.some((shape) => shape.fill !== null);
  const outerAlpha = applyOpacity(ctx, symbol);
  try {
    const half = (SYMBOL_DESIGN_SIZE / 2) * symbol.scale;
    if (symbol.rotation || symbol.mirror) {
      ctx.translate(symbol.x, symbol.y);
      if (symbol.rotation) ctx.rotate(symbolRotationRadians(symbol));
      ctx.scale(symbol.mirror ? -symbol.scale : symbol.scale, symbol.scale);
      ctx.translate(-SYMBOL_DESIGN_SIZE / 2, -SYMBOL_DESIGN_SIZE / 2);
    } else {
      ctx.translate(symbol.x - half, symbol.y - half);
      ctx.scale(symbol.scale, symbol.scale);
    }
    const alpha = ctx.globalAlpha;
    for (const shape of art) {
      if (shape.feather) ctx.save();
      try {
        if (shape.feather) {
          ctx.translate(shape.feather.x, shape.feather.y);
          ctx.scale(shape.feather.width, shape.feather.height);
        }
        if (shape.opacity !== undefined) ctx.globalAlpha = alpha * shape.opacity;
        ctx.beginPath();
        for (const command of shape.path) replay(ctx, command);
        if (shape.fill !== null) {
          const fill = colour ? colour(shape.fill) : shape.fill;
          const shaded = symbol.shade ? shadedFill(fill, symbol.shade) : fill;
          if (shape.feather || shape.fade) {
            const gradient = shape.feather
              ? ctx.createRadialGradient(0.5, 0.5, 0, 0.5, 0.5, 0.5)
              : ctx.createLinearGradient(0, shape.fade!.from, 0, shape.fade!.to);
            const channels = shaded.startsWith('#')
              ? [1, 3, 5].map((start) => parseInt(shaded.slice(start, start + 2), 16)).join(', ')
              : shaded.slice(4, -1);
            const stops = shape.feather ? SYMBOL_FEATHER_STOPS : [{ offset: 0, alpha: 1 }, { offset: 1, alpha: 0 }];
            for (const stop of stops) gradient.addColorStop(stop.offset, `rgba(${channels}, ${stop.alpha})`);
            ctx.fillStyle = gradient;
          } else {
            ctx.fillStyle = shaded;
          }
          ctx.fill();
        }
        if (shape.stroke !== null) {
          const stroke = colour ? colour(shape.stroke) : shape.stroke;
          ctx.strokeStyle = shadeStrokes && symbol.shade ? shadedFill(stroke, symbol.shade) : stroke;
          ctx.lineWidth = shape.width ?? DEFAULT_STROKE_WIDTH;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        if (shape.opacity !== undefined) ctx.globalAlpha = alpha;
      } finally {
        if (shape.feather) ctx.restore();
      }
    }
  } finally {
    restoreOpacity(ctx, outerAlpha);
  }
}

/**
 * Saves the context and multiplies its alpha by a crest's opacity, so the opacity scales every fill,
 * stroke and image of the item. Returns the alpha to put back, or null for an opaque item.
 */
function applyOpacity(ctx: SymbolContext, symbol: PlacedSymbol): number | null {
  ctx.save();
  if (symbol.opacity === undefined || symbol.opacity === 1) return null;
  const outer = ctx.globalAlpha;
  ctx.globalAlpha = outer * symbol.opacity;
  return outer;
}

/** Restores the context; the alpha is also set back explicitly, so recorders without a state stack agree. */
function restoreOpacity(ctx: SymbolContext, outerAlpha: number | null): void {
  if (outerAlpha !== null) ctx.globalAlpha = outerAlpha;
  ctx.restore();
}

function shadedFill(colour: string, shade: number): string {
  const amount = 0.28 * Math.abs(shade);
  const offset = shade > 0 ? 255 * amount : 0;
  const channels = [1, 3, 5].map((start) =>
    parseInt(colour.slice(start, start + 2), 16) * (1 - amount) + offset);
  return `rgb(${channels.join(', ')})`;
}

/** Draws by stored y, then x, preserving placement order for identical centres. */
export function drawSymbols(
  ctx: SymbolContext,
  symbols: readonly PlacedSymbol[],
  theme?: MapTheme,
  icons?: SymbolIconLookup | null,
): void {
  for (const symbol of [...symbols].sort(compareSymbolDepth)) drawSymbol(ctx, symbol, theme, icons);
}

/** The SVG viewBox of a palette thumbnail: the symbol design box. */
export const SYMBOL_VIEWBOX = `0 0 ${SYMBOL_DESIGN_SIZE} ${SYMBOL_DESIGN_SIZE}`;

export interface SymbolThumbnailPath {
  d: string;
  fill: string;
  stroke: string;
  width: number;
  opacity?: number;
  fade?: SymbolShape['fade'];
  feather?: SymbolShape['feather'];
}

function formatNumber(n: number): string {
  return String(Number(n.toFixed(2)));
}

/** SVG path data for a palette thumbnail, one item per art shape and in art order; people in the default skin tone, beasts as wolves. */
export function symbolThumbnail(entry: SymbolCatalogEntry): SymbolThumbnailPath[] {
  return artThumbnail(skinnedArt(entry.art, undefined));
}

/** SVG path data for art, one item per shape and in art order. */
export function artThumbnail(art: SymbolArt): SymbolThumbnailPath[] {
  return art.map((shape) => ({
    d: shape.path
      .map((command) => {
        const [letter, ...numbers] = command as readonly [string, ...number[]];
        return [letter, ...numbers.map(formatNumber)].join(' ');
      })
      .join(' '),
    fill: shape.fill ?? 'none',
    stroke: shape.stroke ?? 'none',
    width: shape.width ?? DEFAULT_STROKE_WIDTH,
    ...(shape.opacity === undefined ? {} : { opacity: shape.opacity }),
    ...(shape.fade === undefined ? {} : { fade: shape.fade }),
    ...(shape.feather === undefined ? {} : { feather: shape.feather }),
  }));
}
