import type { LabelLayoutMetrics } from '../map/label-geometry';
import { labelFontEntry, type PlacedLabel } from '../map/labels';
import { projectHiddenLayers } from '../map/layers';
import type { MapProject } from '../map/map-project';

export type LabelFontStyle = Pick<PlacedLabel, 'font' | 'bold' | 'italic'>;

export interface BundledLabelFace {
  readonly path: string;
  readonly family: string;
  readonly weight: string;
  readonly style: string;
}

export interface LoadedLabelFontFace extends BundledLabelFace {
  readonly bytes: Uint8Array;
}

export function isBundledLabelFont(style: LabelFontStyle): boolean {
  return (
    style.font !== 'serif' &&
    style.font !== 'sans' &&
    !!labelFontEntry(style.font)
  );
}

export async function prepareLabelFonts(
  styles: readonly LabelFontStyle[],
): Promise<readonly LoadedLabelFontFace[]> {
  const bundled = styles
    .filter(isBundledLabelFont)
    .map(({ font, bold, italic }) => ({ font, bold, italic }));
  if (!bundled.length) return [];
  const loader = await import('./label-font-loader');
  metrics = loader.labelFontMetrics;
  return loader.prepareLabelFonts(bundled);
}

export function labelFontMetrics(
  label: PlacedLabel,
): LabelLayoutMetrics | undefined {
  return metrics?.(label);
}

export function prepareExportLabelFonts(
  project: MapProject,
): Promise<readonly LoadedLabelFontFace[]> {
  return prepareLabelFonts(
    projectHiddenLayers(project).includes('labels') ? [] : project.labels,
  );
}

let metrics:
  ((label: PlacedLabel) => LabelLayoutMetrics | undefined) | undefined;
