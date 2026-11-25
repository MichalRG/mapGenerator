import { Injectable, inject } from '@angular/core';
import { iconDataUrl, iconNameFromFileName } from '../map/assets';
import type { MapProject } from '../map/map-project';
import { isPaintableBiome, type PaintableBiomeCode } from '../map/biome-looks';
import {
  MAX_TEXTURE_FILE_BYTES,
  isTextureArea,
  importedTextureReferences,
  textureContentProblem,
  textureFileIsPng,
  textureSizeOk,
  type MapTexture,
} from '../map/textures';
import { EditorStore } from './editor-store';
import { TextureImages } from './texture-images';

/** The parts of a picked File that the import reads. */
export type TextureFile = Pick<File, 'name' | 'type' | 'size' | 'arrayBuffer'>;

/** Whether the texture was set, and the message for a rejected file (null when none). */
export interface TextureImportReport {
  readonly applied: boolean;
  readonly message: string | null;
}

export const TEXTURE_IMPORT_PREFIX = 'Could not import texture ';

const NOTHING: TextureImportReport = Object.freeze({ applied: false, message: null });

/** Thrown inside a run when the project was replaced while it waited. */
class Stale {}

/**
 * Imports one picked PNG file as the texture of an area (A2). The file is untrusted: the type, the
 * size, the PNG signature, a real decode and the decoded size are checked before the texture is set.
 * A rejected file never changes the project; importing is not an undo step. Provided by the
 * TextureProperties component, because EditorStore is scoped to the map editor.
 */
@Injectable()
export class TextureImporter {
  private readonly store = inject(EditorStore);
  private readonly textures = inject(TextureImages);
  // Imports run one after another, in the order they started.
  private queue: Promise<unknown> = Promise.resolve();

  /** Never rejects. An import that finishes after New, Open or a replaced project sets nothing. */
  importFile(area: unknown, file: TextureFile): Promise<TextureImportReport> {
    const run = this.queue.then(() => this.run(area, file));
    this.queue = run.catch(() => undefined);
    return run.catch(() => NOTHING);
  }

  importBiomeFile(project: MapProject, biome: unknown, file: TextureFile): Promise<TextureImportReport> {
    if (!isPaintableBiome(biome) || !file) return Promise.resolve(NOTHING);
    const run = this.queue.then(() => this.runBiome(project, biome, file));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async runBiome(project: MapProject, biome: PaintableBiomeCode, file: TextureFile): Promise<TextureImportReport> {
    try {
      this.checkCurrent(project);
      const result = await this.check(file, project);
      this.checkCurrent(project);
      if (typeof result === 'string') return { applied: false, message: `${TEXTURE_IMPORT_PREFIX}${JSON.stringify(String(file.name))}: ${result}.` };
      const applied = this.store.setBiomeLook(project, biome, { type: 'install-png', png: result });
      this.textures.retain(importedTextureReferences(this.store.project));
      return { applied, message: null };
    } catch (error) {
      if (error instanceof Stale) return NOTHING;
      throw error;
    }
  }

  private async run(area: unknown, file: TextureFile): Promise<TextureImportReport> {
    if (!isTextureArea(area) || !file) return NOTHING;
    const project = this.store.project;
    let result: MapTexture | string;
    try {
      result = await this.check(file, project);
    } catch (error) {
      if (error instanceof Stale) return NOTHING;
      throw error;
    }
    if (this.store.project !== project) {
      // D2b: a texture accepted for a project that was replaced afterwards leaves the cache too.
      if (typeof result !== 'string') this.textures.evict(result.data, importedTextureReferences(this.store.project));
      return NOTHING;
    }
    if (typeof result === 'string') {
      return { applied: false, message: `${TEXTURE_IMPORT_PREFIX}${JSON.stringify(String(file.name))}: ${result}.` };
    }
    if (!this.store.setTexture(project, area, result)) {
      this.textures.evict(result.data, importedTextureReferences(this.store.project));
      return NOTHING;
    }
    this.textures.retain(importedTextureReferences(this.store.project));
    return { applied: true, message: null };
  }

  /** The accepted texture, or the reason why the file is rejected; throws Stale after a replacement. */
  private async check(file: TextureFile, project: MapProject): Promise<MapTexture | string> {
    const name = String(file.name);
    if (!textureFileIsPng(name, String(file.type))) return 'only PNG files can be used as textures';
    if (!(file.size <= MAX_TEXTURE_FILE_BYTES)) return 'the file is larger than 256 KiB';
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      this.checkCurrent(project);
      return 'the file could not be read';
    }
    this.checkCurrent(project);
    if (bytes.length > MAX_TEXTURE_FILE_BYTES) return 'the file is larger than 256 KiB';
    const problem = textureContentProblem(bytes);
    if (problem !== null) return problem;
    const texture: MapTexture = { name: iconNameFromFileName(name), data: iconDataUrl('png', bytes) };
    let width: number;
    let height: number;
    try {
      ({ width, height } = await this.textures.decode(texture));
    } catch {
      this.checkCurrent(project);
      return 'the image could not be decoded';
    }
    // D2: a decoded texture that is not used leaves the cache at once, unless the project uses its data.
    if (this.store.project !== project) {
      this.textures.evict(texture.data, importedTextureReferences(this.store.project));
      throw new Stale();
    }
    if (!textureSizeOk(width, height)) {
      this.textures.evict(texture.data, importedTextureReferences(this.store.project));
      return 'the image must be 1 to 1024 pixels wide and high';
    }
    return texture;
  }

  private checkCurrent(project: MapProject): void {
    if (this.store.project !== project) throw new Stale();
  }
}
