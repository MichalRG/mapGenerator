/**
 * The SVG document writer of the SVG export (P1 EXPORT X3): XML escaping that always yields a
 * well-formed document, number formatting, the allow-list for image references and the document itself,
 * built as separate definition and body chunks with a running UTF-8 byte count that stops the build as
 * soon as the 16 MiB cap is passed. Pure TypeScript: no DOM. Imported only by the lazy SVG code.
 *
 * Safety: element and attribute names come only from the callers' constants, every attribute value and
 * text is escaped, ids come from the writer's own counters, and every href must be an internal '#id' or a
 * base64 PNG or SVG data URL. Only the encoder's fixed bundled-font CSS is added as a style definition;
 * no project CSS, DOCTYPE, entity, script or event-handler attribute is written.
 */
import { MAX_SVG_EXPORT_BYTES, SVG_TOO_LARGE } from './svg-export';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>\n';

/** Characters that XML 1.0 forbids, unpaired surrogates included. */
const FORBIDDEN_XML_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Replaces every character that XML 1.0 forbids (and every unpaired surrogate) with U+FFFD. */
export function sanitizeXmlChars(text: string): string {
  return String(text).replace(FORBIDDEN_XML_CHARS, '�');
}

/** Text content: forbidden characters replaced, then & < > escaped. */
export function escapeXmlText(text: string): string {
  return sanitizeXmlChars(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * An attribute value for double or single quotes: forbidden characters replaced, then & < > " ' escaped;
 * tab, line feed and carriage return are written as references so attribute normalisation keeps them.
 */
export function escapeXmlAttr(text: string): string {
  return sanitizeXmlChars(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

/** At most 3 decimals, trailing zeros trimmed, never '-0', an exponent or a non-finite value. */
export function formatSvgNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  if (rounded === 0) return '0';
  if (Math.abs(rounded) >= 1e21) return rounded > 0 ? '1e21' : '-1e21';
  return String(rounded);
}

const SAFE_IMAGE_HREF = /^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]*={0,2}$/;
const ID_REFERENCE = /^#[A-Za-z][A-Za-z0-9_-]*$/;

/** True only for a base64 PNG or SVG data URL. */
export function isSafeImageHref(href: string): boolean {
  return typeof href === 'string' && SAFE_IMAGE_HREF.test(href);
}

/** The UTF-8 length of a string, without TextEncoder (unpaired surrogates count as U+FFFD, 3 bytes). */
function utf8Length(text: string): number {
  let bytes = 0;
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < n) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/** One attribute: a constant name and a value (numbers are formatted, strings escaped). */
export type SvgAttribute = readonly [name: string, value: string | number];

export type SvgIdKind = 'c' | 'p' | 'i' | 'f' | 'g' | 's';

/**
 * Builds one SVG 1.1 document. The title is written first; definitions (clip paths, patterns, images)
 * and drawn elements are kept apart and joined by finish(). Drawn elements are wrapped in nested
 * <g clip-path="url(#cN)"> groups that follow the clip list passed with each element.
 */
export class SvgDocumentWriter {
  private readonly head: string[];
  private readonly defs: string[] = [];
  private readonly body: string[] = [];
  private readonly open: string[] = [];
  private readonly counters: Record<SvgIdKind, number> = { c: 0, p: 0, i: 0, f: 0, g: 0, s: 0 };
  private bytes = 0;
  private overflowed = false;
  private finished = false;

  constructor(width: number, height: number, title: string) {
    const w = formatSvgNumber(width);
    const h = formatSvgNumber(height);
    const root =
      `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" version="1.1" ` + `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">`;
    this.head = [XML_DECLARATION, root, `<title>${escapeXmlText(title)}</title>`];
    for (const chunk of this.head) this.count(chunk);
    // The fixed tail is counted up front, so the cap always holds for the finished document.
    this.count('<defs></defs></svg>');
  }

  /** True once the cap was passed; the build then stops with SVG_TOO_LARGE. */
  get tooLarge(): boolean {
    return this.overflowed;
  }

  /** A fresh id such as 'c1', 'p1' or 'i1'; never taken from user text. */
  nextId(kind: SvgIdKind): string {
    this.counters[kind] += 1;
    return `${kind}${this.counters[kind]}`;
  }

  /** Writes a definition (clipPath, pattern, image) into <defs>. */
  addDefinition(markup: string): void {
    this.ensureOpen();
    this.count(markup);
    this.defs.push(markup);
  }

  /** Writes a drawn element inside the clip groups of `clips` (outermost first). */
  addDrawn(markup: string, clips: readonly string[]): void {
    this.ensureOpen();
    this.syncClips(clips);
    this.count(markup);
    this.body.push(markup);
  }

  /** The finished document as chunks, in order (join them, or pass them to a Blob). */
  finish(): string[] {
    this.ensureOpen();
    this.syncClips([]);
    this.finished = true;
    return [...this.head, '<defs>', ...this.defs, '</defs>', ...this.body, '</svg>'];
  }

  private ensureOpen(): void {
    if (this.overflowed) throw new Error(SVG_TOO_LARGE);
    if (this.finished) throw new Error('the SVG document is already finished');
  }

  private syncClips(clips: readonly string[]): void {
    let common = 0;
    while (common < this.open.length && common < clips.length && this.open[common] === clips[common]) common++;
    while (this.open.length > common) {
      this.open.pop();
      this.count('</g>');
      this.body.push('</g>');
    }
    for (let k = common; k < clips.length; k++) {
      const markup = svgElementOpen('g', [['clip-path', `url(#${clips[k]})`]]);
      this.count(markup);
      this.body.push(markup);
      this.open.push(clips[k]);
    }
  }

  private count(chunk: string): void {
    this.bytes += utf8Length(chunk);
    if (this.bytes > MAX_SVG_EXPORT_BYTES) {
      this.overflowed = true;
      throw new Error(SVG_TOO_LARGE);
    }
  }
}

function attributes(attrs: readonly SvgAttribute[]): string {
  let out = '';
  for (const [name, value] of attrs) {
    if (!/^[a-z][a-z0-9:-]*$/i.test(name) || /^on/i.test(name)) throw new Error(`unsafe SVG attribute ${name}`);
    const text = typeof value === 'number' ? formatSvgNumber(value) : value;
    if (name === 'href' || name.endsWith(':href')) {
      if (!ID_REFERENCE.test(text) && !isSafeImageHref(text)) throw new Error('unsafe SVG reference');
    }
    out += ` ${name}="${escapeXmlAttr(text)}"`;
  }
  return out;
}

/** '<name a="v" …>' with escaped values and checked references. */
export function svgElementOpen(name: string, attrs: readonly SvgAttribute[]): string {
  return `<${name}${attributes(attrs)}>`;
}

/** An element with escaped attributes, and either escaped text content, child markup or nothing. */
export function svgElement(name: string, attrs: readonly SvgAttribute[], content?: { text?: string; children?: string }): string {
  if (content?.text !== undefined) return `<${name}${attributes(attrs)}>${escapeXmlText(content.text)}</${name}>`;
  if (content?.children !== undefined) return `<${name}${attributes(attrs)}>${content.children}</${name}>`;
  return `<${name}${attributes(attrs)}/>`;
}
