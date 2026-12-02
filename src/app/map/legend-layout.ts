import { labelCssFont } from './labels';
import { LEGEND_MIN_HEIGHT, LEGEND_MIN_WIDTH, type MapLegend } from './map-legend';

export interface LegendInk {
  width: number;
  left: number;
  right: number;
  ascent: number;
  descent: number;
}
export type LegendTextMeasure = (text: string, font: string) => LegendInk;
export interface LegendTextRun {
  text: string;
  font: string;
  x: number;
  y: number;
}
export interface LegendLayout {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  title: LegendTextRun;
  rows: { text: LegendTextRun; icon: { x: number; y: number } }[];
}
export const LEGEND_ROW_FONT = '18px serif';
export const LEGEND_ICON_SIZE = 40;

export function layoutLegend(legend: MapLegend, measure: LegendTextMeasure): LegendLayout {
  const pad = 24;
  const gap = 12;
  const titleFont = labelCssFont({ font: legend.titleFont, size: 26, bold: false, italic: false });
  const title = measure(legend.title, titleFont);
  const measured = legend.entries.map((entry) => measure(entry.label, LEGEND_ROW_FONT));
  const inkWidth = (ink: LegendInk): number => Math.max(ink.width, ink.left + ink.right);
  const titleHeight = title.ascent + title.descent;
  const rowHeights = measured.map((ink) => Math.max(LEGEND_ICON_SIZE, ink.ascent + ink.descent) + gap);
  const minWidth = Math.max(LEGEND_MIN_WIDTH, pad * 2 + inkWidth(title),
    ...measured.map((ink) => pad * 2 + LEGEND_ICON_SIZE + gap + inkWidth(ink)));
  const minHeight = Math.max(LEGEND_MIN_HEIGHT, pad * 2 + titleHeight + gap + rowHeights.reduce((sum, height) => sum + height, 0));
  const width = Math.max(legend.width, minWidth);
  const height = Math.max(legend.height, minHeight);
  let top = legend.y + pad + titleHeight + gap;
  const rows = measured.map((ink, index) => {
    const rowHeight = rowHeights[index] - gap;
    const result = {
      icon: { x: legend.x + pad + LEGEND_ICON_SIZE / 2, y: top + rowHeight / 2 },
      text: {
        text: legend.entries[index].label, font: LEGEND_ROW_FONT,
        x: legend.x + pad + LEGEND_ICON_SIZE + gap + Math.max(0, ink.left),
        y: top + (rowHeight - ink.ascent - ink.descent) / 2 + ink.ascent,
      },
    };
    top += rowHeights[index];
    return result;
  });
  return {
    width, height, minWidth, minHeight, rows,
    title: {
      text: legend.title, font: titleFont,
      x: legend.x + (width - inkWidth(title)) / 2 + Math.max(0, title.left),
      y: legend.y + pad + title.ascent,
    },
  };
}
