import { Injectable, inject } from '@angular/core';
import { exportFileName, formatExportSize } from '../map/export-options';
import { messageReason as reason, messageSentence as sentence } from './error-text';
import type { EditorStore } from './editor-store';
import { FileDownload } from './file-download';
import { IconImages } from './icon-images';
import { PngEncoder } from './png-export';
import { TextureImages } from './texture-images';

const FAILED_PREFIX = 'Could not export image: ';

/** One macrotask, so the 'Exporting…' status is painted before the synchronous drawing starts. */
function nextTask(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Runs an export from the Export dialog (P1 EXPORT X1). It is root-provided and imported only by the
 * dialog, so it loads with the dialog's lazy chunk. The store is component-scoped, so it is passed in,
 * and the outcome is written into the store, never through an output of the dialog: closing the dialog
 * while an export runs keeps the export and its result.
 */
@Injectable({ providedIn: 'root' })
export class MapImageExporter {
  private readonly encoder = inject(PngEncoder);
  private readonly downloader = inject(FileDownload);
  private readonly icons = inject(IconImages);
  private readonly textures = inject(TextureImages);

  /** Never rejects. A second call while an export runs does nothing. */
  async run(store: EditorStore): Promise<void> {
    if (!store.beginExport()) return;
    // The choices and the project at the press.
    const project = store.project;
    const format = store.exportFormat();
    const scale = store.exportScale();
    const quality = store.exportQuality();
    try {
      await nextTask();
      const blob = await this.encoder.encode(project, this.icons, this.textures, { format, scale, quality });
      const name = exportFileName(project.settings.name, format, scale);
      this.downloader.download(blob, name);
      store.finishExport(`Exported ${name} (${formatExportSize(project.width * scale, project.height * scale)}).`);
    } catch (e) {
      store.finishExport(`${FAILED_PREFIX}${sentence(reason(e))}`);
    }
  }
}
