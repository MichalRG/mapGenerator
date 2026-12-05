import { Injectable, inject } from '@angular/core';
import {
  MAX_ICON_FILE_BYTES,
  iconContentProblem,
  iconDataUrl,
  iconFileKind,
  iconLimitProblem,
  iconNameFromFileName,
  projectAssets,
  type IconData,
  type MapAsset,
} from '../map/assets';
import type { MapProject } from '../map/map-project';
import { EditorStore } from './editor-store';
import { IconImages } from './icon-images';

/** The parts of a picked File that the import reads. */
export type IconFile = Pick<File, 'name' | 'type' | 'size' | 'arrayBuffer'>;

/** The icons an import added, and the message for its rejected files (null when none was rejected). */
export interface IconImportReport {
  readonly added: readonly MapAsset[];
  readonly message: string | null;
}

export const ICON_IMPORT_PREFIX = 'Could not import icon ';

const EMPTY_REPORT: IconImportReport = Object.freeze({ added: [], message: null });

/**
 * Imports picked PNG and SVG files as icons of the current project (A1). Files are untrusted: the type,
 * the size, the content (PNG signature, SVG root and safety scan), the limits and a real decode are
 * checked before an icon is added. A rejected file never changes the project. Provided by the Toolbar,
 * because EditorStore is scoped to the map editor.
 */
@Injectable()
export class IconImporter {
  private readonly store = inject(EditorStore);
  private readonly images = inject(IconImages);
  // Imports run one after another, in the order they started.
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * Never rejects. An import that finishes after New, Open or a replaced project adds nothing. With
   * target 'crest' (Import crest…) the first icon becomes the Crests picker's choice instead.
   */
  importFiles(files: readonly IconFile[], target: 'symbol' | 'crest' = 'symbol'): Promise<IconImportReport> {
    const project = this.store.project;
    const run = this.queue.then(() => this.run(files, project, target));
    this.queue = run.catch(() => undefined);
    return run.catch(() => EMPTY_REPORT);
  }

  private async run(files: readonly IconFile[], project: MapProject, target: 'symbol' | 'crest'): Promise<IconImportReport> {
    if (files.length === 0 || project !== this.store.project) return EMPTY_REPORT;
    const accepted: IconData[] = [];
    const rejections: string[] = [];
    for (const file of files) {
      const reason = await this.check(file, project, accepted);
      if (this.store.project !== project) {
        // D2: the icons loaded for the old project leave the cache, unless the new one uses their data.
        this.evict(typeof reason === 'string' ? accepted : [...accepted, reason]);
        return EMPTY_REPORT;
      }
      if (typeof reason === 'string') {
        rejections.push(`${ICON_IMPORT_PREFIX}${JSON.stringify(String(file.name))}: ${reason}.`);
      } else {
        accepted.push(reason);
      }
    }
    const added = accepted.length > 0 ? this.store.addIcons(project, accepted, target) : [];
    if (accepted.length > 0 && added.length === 0) this.evict(accepted);
    let message: string | null = null;
    if (rejections.length > 0) {
      message = rejections[0];
      if (rejections.length > 1) message += ` ${rejections.length - 1} more file(s) were not imported.`;
    }
    return { added, message };
  }

  private evict(icons: readonly IconData[]): void {
    const keep = projectAssets(this.store.project);
    for (const icon of icons) this.images.evict(icon.data, keep);
  }

  /** The accepted icon, or the reason why the file is rejected. */
  private async check(
    file: IconFile,
    project: MapProject,
    accepted: readonly IconData[],
  ): Promise<IconData | string> {
    const kind = iconFileKind(String(file.name), String(file.type));
    if (!kind) return 'only PNG and SVG files can be imported';
    if (!(file.size <= MAX_ICON_FILE_BYTES)) return 'the file is larger than 256 KiB';
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return 'the file could not be read';
    }
    if (bytes.length > MAX_ICON_FILE_BYTES) return 'the file is larger than 256 KiB';
    const problem = iconContentProblem(kind, bytes);
    if (problem !== null) return problem;
    const data = iconDataUrl(kind, bytes);
    const limit = iconLimitProblem([...projectAssets(project), ...accepted], data);
    if (limit !== null) return limit;
    const name = iconNameFromFileName(String(file.name));
    try {
      await this.images.load({ id: '', name, data });
    } catch {
      return 'the image could not be decoded';
    }
    return { name, data };
  }
}
