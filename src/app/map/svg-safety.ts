/**
 * A conservative safety scan for imported SVG icons (A1). Pure TypeScript: no DOM, DOMParser or Angular.
 * Icons are only ever decoded as images from data URLs, where browsers run no scripts and load no
 * external resources; this scan is defence in depth and rejects anything that could reach outside.
 * Every regular expression is linear: no nested quantifiers and no back-references.
 */

/** True when the text holds an <svg element, followed by whitespace, '>' or '/'. */
export function hasSvgRoot(text: string): boolean {
  return /<svg[\s>/]/.test(text);
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};

function codePoint(value: number): string {
  // Out-of-range references become a replacement character, which is never part of a rule.
  return Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '�';
}

/**
 * Decodes numeric character references and the five predefined XML entities in one pass. Leading zeros
 * are skipped in any number (A2), as an XML parser does, so a padded reference such as
 * `&#x000000075;` decodes to 'u'. At most 8 significant digits are read; a longer reference decodes
 * those 8 digits to the replacement character (the value is above 0x10FFFF) and leaves the rest as
 * text. `0*` gives back at most one character to the digit group, so the scan stays linear.
 */
function decodeReferences(text: string): string {
  return text.replace(/&(?:#x0*([0-9a-f]{1,8})|#0*([0-9]{1,8})|(lt|gt|amp|quot|apos));?/gi, (whole, hex, dec, named) => {
    if (hex !== undefined) return codePoint(parseInt(hex, 16));
    if (dec !== undefined) return codePoint(parseInt(dec, 10));
    const key = String(named).toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : whole;
  });
}

const PREFIX = '(?:[a-z0-9_.-]+:)?';
const DECLARATION = /<!(?:doctype|entity)/i;
const SCRIPT = new RegExp(`<${PREFIX}script(?![a-z0-9_.:-])`, 'i');
const EMBEDDED = new RegExp(`<${PREFIX}(?:foreignobject|iframe|embed|object)(?![a-z0-9_.:-])`, 'i');
const EVENT_HANDLER = /\son[a-z]+\s*=/i;
const JAVASCRIPT_URL = /javascript:/i;
// An href or src attribute with any or no prefix, and its quoted or unquoted value.
const LINK_ATTRIBUTE = new RegExp(`(?:^|[\\s"'])${PREFIX}(?:href|src)\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]*))`, 'gi');
// SMIL set or animate that targets href.
const ANIMATED_LINK = new RegExp(`attributename\\s*=\\s*["']?\\s*${PREFIX}(?:href|src)(?![a-z0-9_.-])`, 'i');
const CSS_URL = /url\s*\(\s*["']?\s*([^\s"')]?)/gi;
const CSS_IMPORT = /@import/i;

function hasExternalLink(text: string): boolean {
  LINK_ATTRIBUTE.lastIndex = 0;
  for (let m = LINK_ATTRIBUTE.exec(text); m !== null; m = LINK_ATTRIBUTE.exec(text)) {
    const value = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!value.startsWith('#')) return true;
    if (m[0].length === 0) LINK_ATTRIBUTE.lastIndex++;
  }
  return ANIMATED_LINK.test(text);
}

function hasExternalCssUrl(text: string): boolean {
  CSS_URL.lastIndex = 0;
  for (let m = CSS_URL.exec(text); m !== null; m = CSS_URL.exec(text)) {
    if (m[1] !== '#') return true;
  }
  return false;
}

/**
 * Returns null for a safe SVG, or a lower-case phrase that completes 'the SVG …'.
 * Character references are decoded first, so encoded 'javascript:' or 'url(' are found.
 */
export function svgSafetyProblem(text: string): string | null {
  const t = decodeReferences(text);
  if (DECLARATION.test(t)) return 'contains a DOCTYPE or ENTITY declaration';
  if (SCRIPT.test(t)) return 'contains a script';
  if (EMBEDDED.test(t)) return 'contains embedded content';
  if (EVENT_HANDLER.test(t)) return 'contains an event handler attribute';
  if (JAVASCRIPT_URL.test(t)) return 'contains a javascript: URL';
  if (hasExternalLink(t)) return 'references an external resource';
  if (hasExternalCssUrl(t)) return 'references an external resource';
  if (CSS_IMPORT.test(t)) return 'contains a CSS @import';
  if (t.includes('\\')) return 'contains a backslash escape';
  return null;
}
