import { labelCssFont } from './labels';
import { LEGEND_MIN_HEIGHT, LEGEND_MIN_WIDTH, type MapLegend } from './map-legend';
import { settlementMarkerArtworkHeight } from './settlement-markers';
import { SYMBOL_DESIGN_SIZE } from './symbols';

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
  rows: { text: LegendTextRun; icon: { x: number; y: number; scale: number } }[];
}
export const LEGEND_ROW_FONT = '22px serif';
export const LEGEND_ICON_SIZE = 40;

export function layoutLegend(legend: MapLegend, measure: LegendTextMeasure): LegendLayout {
  const pad = 24;
  const gap = 12;
  const titleFont = labelCssFont({ font: legend.titleFont, size: 30, bold: false, italic: false });
  const title = measure(legend.title, titleFont);
  const measured = legend.entries.map((entry) => measure(entry.label, LEGEND_ROW_FONT));
  const cap = measure('H', LEGEND_ROW_FONT);
  const artworkHeight = cap.ascent + cap.descent + 2;
  // Ordinary catalogue art paints at least 29 design units tall in every theme.
  const iconSize = Math.max(LEGEND_ICON_SIZE, artworkHeight * SYMBOL_DESIGN_SIZE / 29);
  const icons = legend.entries.map((entry) => {
    const markerHeight = settlementMarkerArtworkHeight(entry.kind);
    return markerHeight === undefined
      ? { size: iconSize, scale: iconSize / SYMBOL_DESIGN_SIZE }
      : { size: Math.max(LEGEND_ICON_SIZE, artworkHeight), scale: artworkHeight / markerHeight };
  });
  const inkWidth = (ink: LegendInk): number => Math.max(ink.width, ink.left + ink.right);
  const titleHeight = title.ascent + title.descent;
  const rowHeights = measured.map((ink, index) => Math.max(icons[index].size, ink.ascent + ink.descent) + gap);
  const minWidth = Math.max(LEGEND_MIN_WIDTH, pad * 2 + inkWidth(title),
    ...measured.map((ink, index) => pad * 2 + icons[index].size + gap + inkWidth(ink)));
  const minHeight = Math.max(LEGEND_MIN_HEIGHT, pad * 2 + titleHeight + gap + rowHeights.reduce((sum, height) => sum + height, 0));
  const width = Math.max(legend.width, minWidth);
  const height = Math.max(legend.height, minHeight);
  let top = legend.y + pad + titleHeight + gap;
  const rows = measured.map((ink, index) => {
    const rowHeight = rowHeights[index] - gap;
    const icon = icons[index];
    const result = {
      icon: { x: legend.x + pad + icon.size / 2, y: top + rowHeight / 2, scale: icon.scale },
      text: {
        text: legend.entries[index].label, font: LEGEND_ROW_FONT,
        x: legend.x + pad + icon.size + gap + Math.max(0, ink.left),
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
