import {
  MAX_ICON_FILE_BYTES,
  MAX_ICON_NAME_LENGTH,
  PNG_DATA_URL_PREFIX,
  iconFileKind,
  inspectIconDataUrl,
  isPngSignature,
} from './assets';
import type { MapProject } from './map-project';

/**
 * Imported textures (P1 ASSET A2): one PNG per area, tiled over the area in place of the procedural
 * paper grain in Parchment and Monochrome. Pure TypeScript: no DOM, Image or Angular. Decoding lives
 * in the editor (texture-images.ts); the drawing lives in texture-render.ts.
 */

/** 'land' is Land terrain, 'sea' is Sea and Water terrain together. */
export const TEXTURE_AREAS = ['land', 'sea'] as const;
export type TextureArea = (typeof TEXTURE_AREAS)[number];

export interface TextureAreaEntry {
  readonly id: TextureArea;
  readonly label: string;
}

export const TEXTURE_AREA_CATALOG: readonly TextureAreaEntry[] = Object.freeze([
  Object.freeze({ id: 'land', label: 'Land' } as const),
  Object.freeze({ id: 'sea', label: 'Sea and water' } as const),
]);

export function isTextureArea(value: unknown): value is TextureArea {
  return value === 'land' || value === 'sea';
}

/** One imported texture: the name from the file name and a PNG data URL of the exact file bytes. */
export interface MapTexture {
  name: string;
  data: string;
}

/** The textures of a project, at most one per area. */
export interface ProjectTextures {
  land?: MapTexture;
  sea?: MapTexture;
}

export function importedTextureReferences(project: MapProject): readonly { field: string; texture: MapTexture }[] {
  const refs: { field: string; texture: MapTexture }[] = [];
  for (const area of TEXTURE_AREAS) {
    const texture = projectTexture(project, area);
    if (texture) refs.push({ field: `textures.${area}`, texture });
  }
  for (const [biome, look] of Object.entries(project.settings.biomeLooks ?? {})) {
    if (look.png) refs.push({ field: `settings.biomeLooks.${biome}.png`, texture: look.png });
  }
  return refs;
}

/** A decoded texture image, ready to draw (the same shape as SymbolIcon). */
export interface TextureDrawable {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

export const MAX_TEXTURE_FILE_BYTES = MAX_ICON_FILE_BYTES;
export const MAX_TEXTURE_NAME_LENGTH = MAX_ICON_NAME_LENGTH;
/** The largest decoded width and height in pixels. */
export const MAX_TEXTURE_DIMENSION = 1024;
/** The fixed opacity at which a texture is drawn over the theme colours (source-over). */
export const TEXTURE_OPACITY = 0.4;

/** PNG only: by MIME type, or by the .png extension when the type is empty or generic. */
export function textureFileIsPng(name: string, type: string): boolean {
  return iconFileKind(name, type) === 'png';
}

export function textureContentProblem(bytes: Uint8Array): string | null {
  return isPngSignature(bytes) ? null : 'the file is not a PNG image';
}

/** Whole pixels from 1 to MAX_TEXTURE_DIMENSION in both directions. */
export function textureSizeOk(width: number, height: number): boolean {
  const ok = (v: number): boolean => Number.isInteger(v) && v >= 1 && v <= MAX_TEXTURE_DIMENSION;
  return ok(width) && ok(height);
}

export type TextureDataUrlResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: 'format' | 'size' | 'not-png' };

/** Parses a canonical 'data:image/png;base64,' URL of at most MAX_TEXTURE_FILE_BYTES with the PNG signature. */
export function inspectTextureDataUrl(data: unknown): TextureDataUrlResult {
  if (typeof data !== 'string' || !data.startsWith(PNG_DATA_URL_PREFIX)) return { ok: false, reason: 'format' };
  const result = inspectIconDataUrl(data);
  if (!result.ok) return { ok: false, reason: result.reason };
  if (!isPngSignature(result.bytes)) return { ok: false, reason: 'not-png' };
  return { ok: true, bytes: result.bytes };
}

function own(obj: object, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
}

/** A plain object with an own name of 1 to 100 characters and an own PNG data URL. */
export function isMapTexture(value: unknown): value is MapTexture {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const name = own(value, 'name');
  const data = own(value, 'data');
  return (
    typeof name === 'string' &&
    name.length >= 1 &&
    name.length <= MAX_TEXTURE_NAME_LENGTH &&
    typeof data === 'string' &&
    data.startsWith(PNG_DATA_URL_PREFIX)
  );
}

function slot(project: MapProject): ProjectTextures | undefined {
  return Object.prototype.hasOwnProperty.call(project, 'textures') ? project.textures : undefined;
}

/** The texture of one area, or undefined. */
export function projectTexture(project: MapProject, area: TextureArea): MapTexture | undefined {
  const textures = slot(project);
  if (!textures || !isTextureArea(area)) return undefined;
  const texture = own(textures, area);
  return isMapTexture(texture) ? texture : undefined;
}

/** A fresh copy of the textures, keys in the order land, sea; {} without textures. */
export function projectTextures(project: MapProject): ProjectTextures {
  const copy: ProjectTextures = {};
  for (const area of TEXTURE_AREAS) {
    const texture = projectTexture(project, area);
    if (texture) copy[area] = { name: texture.name, data: texture.data };
  }
  return copy;
}

export function hasProjectTextures(project: MapProject): boolean {
  return TEXTURE_AREAS.some((area) => projectTexture(project, area) !== undefined);
}

/** Sets the texture of an area (a fresh copy), rebuilding the slot in the order land, sea. */
export function setProjectTexture(project: MapProject, area: TextureArea, texture: MapTexture): void {
  const next = projectTextures(project);
  next[area] = { name: texture.name, data: texture.data };
  const rebuilt: ProjectTextures = {};
  for (const key of TEXTURE_AREAS) {
    const t = next[key];
    if (t) rebuilt[key] = t;
  }
  project.textures = rebuilt;
}

/** Removes the texture of an area; deletes the slot with the last texture. False when there was none. */
export function removeProjectTexture(project: MapProject, area: TextureArea): boolean {
  if (!isTextureArea(area) || !projectTexture(project, area)) return false;
  const textures = project.textures as ProjectTextures;
  delete textures[area];
  if (!hasProjectTextures(project)) delete project.textures;
  return true;
}

/** Converts RGBA pixels in place to the luminance grey of greyscaleColor; alpha is kept. */
export function greyscalePixels(data: Uint8ClampedArray): void {
  for (let i = 0; i + 3 < data.length; i += 4) {
    const y = Math.min(255, Math.max(0, Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])));
    data[i] = y;
    data[i + 1] = y;
    data[i + 2] = y;
  }
}
