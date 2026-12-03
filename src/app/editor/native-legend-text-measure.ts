import type { LegendTextMeasure } from '../map/legend-layout';

export const measureLegendText: LegendTextMeasure = (text, font) => {
  if (measurementDocument !== document || contextFactory !== HTMLCanvasElement.prototype.getContext) {
    measurementDocument = document;
    contextFactory = HTMLCanvasElement.prototype.getContext;
    context = undefined;
  }
  const ctx = context ??= document.createElement('canvas').getContext('2d');
  if (!ctx) throw new Error('The legend text could not be measured.');
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = '0px';
  const ink = ctx.measureText(text);
  return {
    width: ink.width, left: ink.actualBoundingBoxLeft, right: ink.actualBoundingBoxRight,
    ascent: ink.actualBoundingBoxAscent, descent: ink.actualBoundingBoxDescent,
  };
};

let measurementDocument: Document | undefined;
let contextFactory: typeof HTMLCanvasElement.prototype.getContext | undefined;
let context: CanvasRenderingContext2D | null | undefined;
