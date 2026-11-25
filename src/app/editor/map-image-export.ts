import { Injectable, inject } from '@angular/core';
import { exportFileName, formatExportSize, isExportFormat, isExportScale } from '../map/export-options';
import { svgExportFileName } from '../map/svg-export';
import {
  MAX_TILE_ARCHIVE_BYTES,
  TILE_MANIFEST_NAME,
  formatTileCount,
  singleScaleRefusal,
  tileArchiveName,
  tileFileName,
  tileManifest,
} from '../map/export-tiles';
import { StoreZipWriter, crc32 } from '../map/zip-store';
import { messageReason as reason, messageSentence as sentence } from './error-text';
import type { EditorStore } from './editor-store';
import { FileDownload } from './file-download';
import { IconImages } from './icon-images';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TextureImages } from './texture-images';
import { TileEncoder, type TiledExportJob } from './tile-encoder';

const FAILED_PREFIX = 'Could not export image: ';
const RASTER_FORMAT_REFUSED = 'the image format must be PNG or JPEG';

/** One macrotask, so the 'Exporting…' status is painted before the synchronous drawing starts. */
function nextTask(): Promise<void> {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/** A failure of one tile, named in the status. */
class TileFailure extends Error {
  constructor(
    readonly where: string,
    readonly failure: unknown,
  ) {
    super(where);
  }
}

/** Ends a run early after Cancel. */
class Cancelled extends Error {}

/**
 * Runs an export from the Export dialog (P1 EXPORT X1, X2). It is root-provided and imported only by the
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
  private readonly tiles = inject(TileEncoder);
  private readonly svg = inject(SvgEncoder);

  /** Never rejects. A second call while an export runs does nothing. */
  async run(store: EditorStore): Promise<void> {
    // X3: SVG is always one file at the map size, whatever scale, layout or quality is remembered.
    if (store.exportFormat() === 'svg') return this.runSvg(store);
    if (store.exportLayout() === 'tiles') return this.runTiles(store);
    if (!store.beginExport()) return;
    // The choices and the project at the press.
    const chosenFormat = store.exportFormat();
    const chosen = store.exportScale();
    const quality = store.exportQuality();
    try {
      const project = snapshotProject(store.project);
      await nextTask();
      if (!isExportFormat(chosenFormat)) throw new Error(RASTER_FORMAT_REFUSED);
      const format = chosenFormat;
      // The store's scale may be a remembered 8x (Tiles only); the single image refuses it before
      // anything is encoded. The dialog disables Export then, so this guards direct calls.
      if (!isExportScale(chosen)) throw new Error(singleScaleRefusal(chosen) || 'the scale must be 1x, 2x or 4x');
      const scale = chosen;
      const blob = await this.encoder.encode({ snapshot: project }, this.icons, this.textures, { format, scale, quality });
      const name = exportFileName(project.settings.name, format, scale);
      const delivery = this.downloader.download(blob, name);
      if (delivery && (await delivery).status === 'cancelled') {
        store.finishExport('Export cancelled.');
        return;
      }
      store.finishExport(`Exported ${name} (${formatExportSize(project.width * scale, project.height * scale)}).`);
    } catch (e) {
      store.finishExport(`${FAILED_PREFIX}${sentence(reason(e))}`);
    }
  }

  /**
   * The SVG export (X3): one image/svg+xml file at the map size from the snapshot taken at the press. It
   * never reaches the PNG or the tile encoder and reports no tile progress.
   */
  private async runSvg(store: EditorStore): Promise<void> {
    if (!store.beginExport()) return;
    const project = snapshotProject(store.project);
    try {
      await nextTask();
      const blob = await this.svg.encode(project, this.icons, this.textures);
      const name = svgExportFileName(project.settings.name);
      const delivery = this.downloader.download(blob, name);
      if (delivery && (await delivery).status === 'cancelled') {
        store.finishExport('Export cancelled.');
        return;
      }
      store.finishExport(`Exported ${name} (${formatExportSize(project.width, project.height)}).`);
    } catch (e) {
      store.finishExport(`${FAILED_PREFIX}${sentence(reason(e))}`);
    }
  }

  /** The tiled export (X2): one store-only ZIP with manifest.json and the tiles in row-major order. */
  private async runTiles(store: EditorStore): Promise<void> {
    if (!store.beginTiledExport()) return;
    // The choices and the project at the press.
    const project = snapshotProject(store.project);
    const chosenFormat = store.exportFormat();
    const scale = store.exportScale();
    const quality = store.exportQuality();
    const tileSize = store.exportTileSize();
    const started = new Date();
    const name = project.settings.name;
    let job: TiledExportJob | null = null;
    try {
      await nextTask();
      if (!isExportFormat(chosenFormat)) throw new Error(RASTER_FORMAT_REFUSED);
      const format = chosenFormat;
      if (store.exportCancelRequested()) throw new Cancelled();
      // The runner owns this snapshot, so the encoder uses it without copying it again.
      job = await this.tiles.prepareSnapshot(project, this.icons, this.textures, { format, scale, quality, tileSize });
      const { grid } = job;
      const writer = new StoreZipWriter(started);
      const parts: BlobPart[] = [];
      const manifest = new TextEncoder().encode(tileManifest(grid, scale, tileSize, format, name));
      parts.push(writer.add(TILE_MANIFEST_NAME, crc32(manifest), manifest.length), manifest);
      const count = grid.tiles.length;
      for (let k = 1; k <= count; k++) {
        if (store.exportCancelRequested()) throw new Cancelled();
        const tile = grid.tiles[k - 1];
        store.reportExportProgress(k, count);
        // Lets the editor paint and handle input between tiles.
        await nextTask();
        if (store.exportCancelRequested()) throw new Cancelled();
        try {
          const blob = await job.encodeTile(tile);
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const header = writer.add(tileFileName(name, format, scale, tile.row, tile.column, grid.rows, grid.columns), crc32(bytes), bytes.length);
          if (writer.projectedSize() > MAX_TILE_ARCHIVE_BYTES) throw new Error('the tiles would be larger than 2 GiB together');
          parts.push(header, blob);
        } catch (e) {
          throw new TileFailure(`tile ${k} of ${count} (row ${tile.row}, column ${tile.column})`, e);
        }
      }
      if (store.exportCancelRequested()) throw new Cancelled();
      parts.push(writer.finish());
      job.release();
      const archive = tileArchiveName(name, scale);
      const delivery = this.downloader.download(new Blob(parts, { type: 'application/zip' }), archive);
      if (delivery && (await delivery).status === 'cancelled') throw new Cancelled();
      store.finishExport(
        `Exported ${archive} (${formatTileCount(grid.columns, grid.rows)}, ${formatExportSize(grid.width, grid.height)}).`,
      );
    } catch (e) {
      if (e instanceof Cancelled) store.finishExport('Export cancelled.');
      else if (e instanceof TileFailure) store.finishExport(`${FAILED_PREFIX}${e.where}: ${sentence(reason(e.failure))}`);
      else store.finishExport(`${FAILED_PREFIX}${sentence(reason(e))}`);
    } finally {
      job?.release();
    }
  }
}
