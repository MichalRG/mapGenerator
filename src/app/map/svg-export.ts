/**
 * The SVG export rules that are plain values (P1 EXPORT X3): the size cap with its message, the title of
 * an unnamed map and the download name. Imported only by the lazy SVG code. Pure TypeScript.
 */
import { projectFileName } from './project-file';

/** At most this many UTF-8 bytes in an exported SVG file (16 MiB); exactly 16 MiB is allowed. */
export const MAX_SVG_EXPORT_BYTES = 16777216;
/** The reason shown when the cap is passed: 'Could not export image: the SVG would be larger than 16 MiB.' */
export const SVG_TOO_LARGE = 'the SVG would be larger than 16 MiB';
/** The <title> of a map whose name is blank. */
export const SVG_UNTITLED_TITLE = 'Untitled map';

/** The project-based PNG name with '.svg' in place of '.png', never with a scale suffix. */
export function svgExportFileName(name: string): string {
  const png = projectFileName(name, 'png');
  return `${png.slice(0, png.length - '.png'.length)}.svg`;
}
