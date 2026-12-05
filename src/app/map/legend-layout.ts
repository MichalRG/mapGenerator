import { labelCssFont } from './labels';
import { LEGEND_DEFAULT_COLUMNS, LEGEND_DEFAULT_ENTRY_SIZE, LEGEND_DEFAULT_TITLE_SIZE, LEGEND_MIN_HEIGHT, LEGEND_MIN_WIDTH, type MapLegend } from './map-legend';
import { settlementMarkerArtworkHeight } from './settlement-markers';
import { SYMBOL_DESIGN_SIZE } from './symbols';
import type { MapSize } from './map-size';
import { RESOURCE_BADGE_RADIUS, isResourceKind } from './resources';
import { CREST_HALF_HEIGHT, isCrestKind } from './crests';
import { PICTOGRAM_MARKER_HALF, isPictogramMarkerKind } from './marker-art';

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
  x: number;
  y: number;
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  title: LegendTextRun;
  rows: { text: LegendTextRun; icon: { x: number; y: number; scale: number } }[];
}
export const LEGEND_ROW_FONT = '22px serif';
export const LEGEND_ICON_SIZE = 40;

export function layoutLegend(legend: MapLegend, measure: LegendTextMeasure, map?: MapSize): LegendLayout {
  const pad = 24;
  const gap = 12;
  const entrySize = legend.entrySize ?? LEGEND_DEFAULT_ENTRY_SIZE;
  const entryFont = `${entrySize}px serif`;
  const iconMinimum = LEGEND_ICON_SIZE * entrySize / LEGEND_DEFAULT_ENTRY_SIZE;
  const titleFont = labelCssFont({ font: legend.titleFont, size: legend.titleSize ?? LEGEND_DEFAULT_TITLE_SIZE, bold: false, italic: false });
  const title = measure(legend.title, titleFont);
  const measured = legend.entries.map((entry) => measure(entry.label, entryFont));
  const cap = measure('H', entryFont);
  const artworkHeight = cap.ascent + cap.descent + 2 * entrySize / LEGEND_DEFAULT_ENTRY_SIZE;
  // Ordinary catalogue art paints at least 29 design units tall in every theme.
  const iconSize = Math.max(iconMinimum, artworkHeight * SYMBOL_DESIGN_SIZE / 29);
  const icons = legend.entries.map((entry) => {
    if (isResourceKind(entry.kind)) {
      // A resource badge fills most of its icon box instead of 26 of the 64 design units.
      const size = Math.max(iconMinimum, artworkHeight);
      return { size, scale: (size * 0.85) / (2 * RESOURCE_BADGE_RADIUS) };
    }
    if (isCrestKind(entry.kind)) {
      // A crest's shield fills most of its icon box height.
      const size = Math.max(iconMinimum, artworkHeight * 1.2);
      return { size, scale: (size * 0.9) / (2 * CREST_HALF_HEIGHT) };
    }
    if (isPictogramMarkerKind(entry.kind)) {
      // A pictogram marker's compact square footprint fills its icon box instead of 28 of the 64 design units.
      const size = Math.max(iconMinimum, artworkHeight * 1.2);
      return { size, scale: size / (2 * PICTOGRAM_MARKER_HALF) };
    }
    const markerHeight = settlementMarkerArtworkHeight(entry.kind);
    return markerHeight === undefined
      ? { size: iconSize, scale: iconSize / SYMBOL_DESIGN_SIZE }
      : { size: Math.max(iconMinimum, artworkHeight), scale: artworkHeight / markerHeight };
  });
  const inkWidth = (ink: LegendInk): number => Math.max(ink.width, ink.left + ink.right);
  const titleHeight = title.ascent + title.descent;
  const rowHeights = measured.map((ink, index) => Math.max(icons[index].size, ink.ascent + ink.descent) + gap);
  const columns = legend.columns ?? LEGEND_DEFAULT_COLUMNS;
  const header = pad * 2 + titleHeight + gap;
  const groups: number[][] = [];
  let minHeight: number;
  if (columns === 'auto') {
    minHeight = Math.max(LEGEND_MIN_HEIGHT, header + Math.max(0, ...rowHeights));
    const capacity = Math.max(legend.height, minHeight) - header;
    let used = 0;
    measured.forEach((_, index) => {
      if (!groups.length || used + rowHeights[index] > capacity + 1e-8) {
        groups.push([]);
        used = 0;
      }
      groups[groups.length - 1].push(index);
      used += rowHeights[index];
    });
  } else {
    const count = Math.min(columns, measured.length);
    let next = 0;
    for (let column = 0; column < count; column++) {
      const length = Math.floor(measured.length / count) + (column < measured.length % count ? 1 : 0);
      groups.push(Array.from({ length }, () => next++));
    }
    minHeight = Math.max(LEGEND_MIN_HEIGHT, header + Math.max(0,
      ...groups.map((group) => group.reduce((sum, index) => sum + rowHeights[index], 0))));
  }
  const columnWidths = groups.map((group) => Math.max(...group.map((index) =>
    icons[index].size + gap + inkWidth(measured[index]))));
  const minWidth = Math.max(LEGEND_MIN_WIDTH, pad * 2 + inkWidth(title),
    pad * 2 + columnWidths.reduce((sum, width) => sum + width, 0) + Math.max(0, groups.length - 1) * gap);
  const width = Math.max(legend.width, minWidth);
  const height = Math.max(legend.height, minHeight);
  const x = map ? Math.max(0, Math.min(legend.x, Math.max(0, map.width - width))) : legend.x;
  const y = map ? Math.max(0, Math.min(legend.y, Math.max(0, map.height - height))) : legend.y;
  const rows: LegendLayout['rows'] = [];
  let left = x + pad;
  groups.forEach((group, column) => {
    let top = y + pad + titleHeight + gap;
    group.forEach((index) => {
      const ink = measured[index];
      const rowHeight = rowHeights[index] - gap;
      const icon = icons[index];
      rows.push({
        icon: { x: left + icon.size / 2, y: top + rowHeight / 2, scale: icon.scale },
        text: {
          text: legend.entries[index].label, font: entryFont,
          x: left + icon.size + gap + Math.max(0, ink.left),
          y: top + (rowHeight - ink.ascent - ink.descent) / 2 + ink.ascent,
        },
      });
      top += rowHeights[index];
    });
    left += columnWidths[column] + gap;
  });
  return {
    x, y, width, height, minWidth, minHeight, rows,
    title: {
      text: legend.title, font: titleFont,
      x: x + (width - inkWidth(title)) / 2 + Math.max(0, title.left),
      y: y + pad + title.ascent,
    },
  };
}
