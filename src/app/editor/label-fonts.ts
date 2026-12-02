import type { LabelLayoutMetrics } from '../map/label-geometry';
import {
  effectiveLabelBackground,
  labelCssFont,
  labelCurve,
  labelFontEntry,
  type PlacedLabel,
} from '../map/labels';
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
  const ready = metrics?.(label);
  if (ready) return ready;
  const background = effectiveLabelBackground(label);
  if (
    labelCurve(label) !== 0 ||
    background === 'none' ||
    background === 'halo' ||
    typeof document === 'undefined'
  )
    return undefined;
  if (
    measurementDocument !== document ||
    contextFactory !== HTMLCanvasElement.prototype.getContext
  ) {
    measurementDocument = document;
    contextFactory = HTMLCanvasElement.prototype.getContext;
    measurementContext = undefined;
  }
  const ctx = (measurementContext ??= document
    .createElement('canvas')
    .getContext('2d'));
  if (!ctx) throw new Error('The label banner text could not be measured.');
  ctx.font = labelCssFont(label);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = `${label.letterSpacing}px`;
  const run = ctx.measureText(label.text);
  let baselineOffset = -run.alphabeticBaseline;
  if (!Number.isFinite(baselineOffset)) {
    ctx.textBaseline = 'alphabetic';
    baselineOffset =
      ctx.measureText(label.text).actualBoundingBoxAscent -
      run.actualBoundingBoxAscent;
  }
  return {
    width: run.width,
    left: run.actualBoundingBoxLeft,
    right: run.actualBoundingBoxRight,
    ascent: run.actualBoundingBoxAscent,
    descent: run.actualBoundingBoxDescent,
    advances: [],
    overhang: 0,
    baselineOffset,
  };
}

export function prepareExportLabelFonts(
  project: MapProject,
): Promise<readonly LoadedLabelFontFace[]> {
  return prepareLabelFonts(
    [
      ...(projectHiddenLayers(project).includes('labels') ? [] : project.labels),
      ...(project.legend?.visible ? [{ font: project.legend.titleFont, bold: false, italic: false }] : []),
    ],
  );
}

let metrics:
  ((label: PlacedLabel) => LabelLayoutMetrics | undefined) | undefined;
let measurementDocument: Document | undefined;
let measurementContext: CanvasRenderingContext2D | null | undefined;
let contextFactory: typeof HTMLCanvasElement.prototype.getContext | undefined;
