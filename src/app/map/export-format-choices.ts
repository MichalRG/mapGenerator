/**
 * The formats of the Export dialog (P1 EXPORT X3) that the editor store needs: PNG, JPEG and SVG, and
 * their guard. Kept apart from the SVG modules (svg-export.ts, svg-writer.ts, svg-recording-context.ts),
 * so those stay in the Export dialog's lazy chunk. EXPORT_FORMATS in export-options.ts stays the raster
 * formats (PNG and JPEG) that PngEncoder and TileEncoder accept. Pure TypeScript.
 */

export const EXPORT_DIALOG_FORMATS = ['png', 'jpeg', 'svg'] as const;
export type ExportDialogFormat = (typeof EXPORT_DIALOG_FORMATS)[number];

/** True only for exactly 'png', 'jpeg' or 'svg' (strict equality, so prototype keys never pass). */
export function isExportDialogFormat(value: unknown): value is ExportDialogFormat {
  return value === 'png' || value === 'jpeg' || value === 'svg';
}
