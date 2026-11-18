import { base64Length, decodeBase64, decodedBase64Length, encodeBase64 } from './base64';
import type { MapProject } from './map-project';
import { hasSvgRoot, svgSafetyProblem } from './svg-safety';

/**
 * Imported icon assets (A1): the rules for names, file kinds, content, data URLs, ids and limits.
 * Pure TypeScript: no DOM, Image, Blob, FileReader or Angular. Decoding images lives in the editor.
 */

/** One imported icon, stored once per project; custom symbols refer to it by id. */
export interface MapAsset {
  id: string;
  name: string;
  /** A 'data:image/png;base64,' or 'data:image/svg+xml;base64,' URL of the exact file bytes. */
  data: string;
}

/** An accepted icon before it gets an id. */
export interface IconData {
  name: string;
  data: string;
}

export type IconImageKind = 'png' | 'svg';

export const MAX_ICON_FILE_BYTES = 262144;
export const MAX_ICONS = 64;
/** The data URLs of all icons of a project together, in characters. */
export const MAX_ICON_DATA_TOTAL = 4194304;
export const MAX_ICON_NAME_LENGTH = 100;
export const DEFAULT_ICON_NAME = 'Icon';
export const PNG_SIGNATURE: readonly number[] = Object.freeze([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';
export const SVG_DATA_URL_PREFIX = 'data:image/svg+xml;base64,';

/** The file name without its last extension, trimmed and cut to 100 characters; '' becomes 'Icon'. */
export function iconNameFromFileName(fileName: string): string {
  const text = String(fileName);
  const dot = text.lastIndexOf('.');
  let name = (dot >= 0 ? text.slice(0, dot) : text).trim();
  if (name.length > MAX_ICON_NAME_LENGTH) {
    name = name.slice(0, MAX_ICON_NAME_LENGTH);
    const last = name.charCodeAt(name.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) name = name.slice(0, -1);
    name = name.trim();
  }
  return name === '' ? DEFAULT_ICON_NAME : name;
}

/**
 * The icon kind from the MIME type; an empty or generic type falls back to a .png or .svg extension.
 * Any other type is rejected, even with a .png or .svg name.
 */
export function iconFileKind(name: string, type: string): IconImageKind | null {
  if (type === 'image/png') return 'png';
  if (type === 'image/svg+xml') return 'svg';
  if (type !== '' && type !== 'application/octet-stream') return null;
  const lower = String(name).toLowerCase();
  if (lower.endsWith('.png')) return 'png';
  if (lower.endsWith('.svg')) return 'svg';
  return null;
}

export function isPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

/** The SVG text of strict UTF-8 bytes, or null. */
function utf8Text(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export type IconContentFault = 'not-png' | 'not-svg' | 'unsafe-svg';

/** The content check shared by import and Open: the fault and, for an unsafe SVG, the scan phrase. */
export function iconContentFault(
  kind: IconImageKind,
  bytes: Uint8Array,
): { fault: IconContentFault; problem: string } | null {
  if (kind === 'png') return isPngSignature(bytes) ? null : { fault: 'not-png', problem: 'the file is not a PNG image' };
  const text = utf8Text(bytes);
  if (text === null || !hasSvgRoot(text)) return { fault: 'not-svg', problem: 'the file is not an SVG image' };
  const unsafe = svgSafetyProblem(text);
  return unsafe === null ? null : { fault: 'unsafe-svg', problem: `the SVG ${unsafe}` };
}

/** null for acceptable content, else a reason: 'the file is not a PNG image', '… SVG image' or 'the SVG …'. */
export function iconContentProblem(kind: IconImageKind, bytes: Uint8Array): string | null {
  return iconContentFault(kind, bytes)?.problem ?? null;
}

export function iconDataUrl(kind: IconImageKind, bytes: Uint8Array): string {
  return (kind === 'png' ? PNG_DATA_URL_PREFIX : SVG_DATA_URL_PREFIX) + encodeBase64(bytes);
}

/** Why a data URL is not a usable icon payload: the wrong shape, or more bytes than the per-file limit. */
export type IconDataUrlResult =
  | { ok: true; kind: IconImageKind; bytes: Uint8Array }
  | { ok: false; reason: 'format' | 'size' };

/** Parses a PNG or SVG base64 data URL with canonical base64, checking the size before decoding. */
export function inspectIconDataUrl(data: unknown): IconDataUrlResult {
  if (typeof data !== 'string') return { ok: false, reason: 'format' };
  let kind: IconImageKind;
  let payload: string;
  if (data.startsWith(PNG_DATA_URL_PREFIX)) {
    kind = 'png';
    payload = data.slice(PNG_DATA_URL_PREFIX.length);
  } else if (data.startsWith(SVG_DATA_URL_PREFIX)) {
    kind = 'svg';
    payload = data.slice(SVG_DATA_URL_PREFIX.length);
  } else {
    return { ok: false, reason: 'format' };
  }
  if (payload.length > base64Length(MAX_ICON_FILE_BYTES)) {
    return { ok: false, reason: payload.length % 4 === 0 ? 'size' : 'format' };
  }
  const byteLength = decodedBase64Length(payload);
  if (byteLength === null || byteLength === 0) return { ok: false, reason: 'format' };
  if (byteLength > MAX_ICON_FILE_BYTES) return { ok: false, reason: 'size' };
  const bytes = decodeBase64(payload, byteLength);
  if (!bytes) return { ok: false, reason: 'format' };
  return { ok: true, kind, bytes };
}

/** The kind and bytes of a PNG or SVG base64 data URL of at most MAX_ICON_FILE_BYTES, or null. */
export function parseIconDataUrl(data: unknown): { kind: IconImageKind; bytes: Uint8Array } | null {
  const result = inspectIconDataUrl(data);
  return result.ok ? { kind: result.kind, bytes: result.bytes } : null;
}

const ASSET_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 1 to 64 letters, digits, '-' or '_', starting with a letter or digit (so never '__proto__'). */
export function isAssetId(value: unknown): value is string {
  return typeof value === 'string' && ASSET_ID.test(value);
}

/** 'icon-<n>' with n one more than the largest existing icon-<n>, skipping used ids. */
export function nextIconId(assets: readonly { id: string }[]): string {
  let largest = 0;
  const used = new Set<string>();
  for (const a of assets) {
    used.add(a.id);
    const m = /^icon-([1-9][0-9]{0,8})$/.exec(a.id);
    if (m) largest = Math.max(largest, Number(m[1]));
  }
  let n = largest + 1;
  while (used.has(`icon-${n}`)) n++;
  return `icon-${n}`;
}

/** The icons of a project in order; [] when the slot is absent. */
export function projectAssets(project: MapProject): readonly MapAsset[] {
  return project.assets ?? [];
}

/** The icon with this id, found by own comparison so prototype names never match. */
export function findProjectAsset(project: MapProject, id: unknown): MapAsset | undefined {
  if (typeof id !== 'string' || id === '') return undefined;
  return projectAssets(project).find((a) => a.id === id);
}

export function iconDataTotal(assets: readonly { data: string }[]): number {
  let total = 0;
  for (const a of assets) total += a.data.length;
  return total;
}

/** null when one more icon of this data fits, else the count or the total-size reason. */
export function iconLimitProblem(existing: readonly { data: string }[], data: string): string | null {
  if (existing.length >= MAX_ICONS) return `the map already has ${MAX_ICONS} icons`;
  if (iconDataTotal(existing) + data.length > MAX_ICON_DATA_TOTAL) return 'the icons would exceed 4 MiB in total';
  return null;
}

/**
 * Removes the icon with this id, keeping the order of the others; deletes the slot with the last icon,
 * so a project without icons saves without it. No usage check: the caller decides (A1 T14).
 */
export function removeProjectAsset(project: MapProject, id: unknown): boolean {
  if (typeof id !== 'string' || id === '' || !project.assets) return false;
  const list = project.assets;
  let index = -1;
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) {
      index = i;
      break;
    }
  }
  if (index < 0) return false;
  list.splice(index, 1);
  if (list.length === 0) delete project.assets;
  return true;
}
