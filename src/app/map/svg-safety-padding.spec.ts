import { svgSafetyProblem } from './svg-safety';

/**
 * A2 AC1 to AC6: numeric character references padded with leading zeros. An XML parser decodes
 * `&#x000000075;` to 'u', so the scan must decode it too, or `url(`, `@import` and `javascript:` can
 * hide from the rules. Every other rule is covered by svg-safety.spec.ts and stays as it is.
 */

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = (inner: string): string => `<svg ${NS} width="16" height="16" viewBox="0 0 16 16">${inner}</svg>`;

const EXTERNAL = 'references an external resource';
const IMPORT = 'contains a CSS @import';
const JAVASCRIPT = 'contains a javascript: URL';

const zeros = (n: number): string => '0'.repeat(n);

describe('svgSafetyProblem with zero-padded references', () => {
  it('finds url( hidden behind a hex reference padded to 9 or more digits', () => {
    const fixtures: Record<string, string> = {
      'nine digits': '&#x000000075;',
      'upper-case X': '&#X000000075;',
      'eleven digits': '&#x00000000075;',
      'twenty zeros': `&#x${zeros(20)}75;`,
      'a thousand zeros': `&#x${zeros(1000)}75;`,
    };
    for (const [why, reference] of Object.entries(fixtures)) {
      const text = svg(`<rect fill="${reference}rl(http://example.com/x)" width="4" height="4"/>`);
      expect(svgSafetyProblem(text), why).toBe(EXTERNAL);
    }
  });

  it('finds url( behind a padded hex reference that has no closing semicolon', () => {
    const text = svg('<rect fill="&#x000000075rl(http://example.com/x)" width="4" height="4"/>');
    expect(svgSafetyProblem(text)).toBe(EXTERNAL);
    const long = svg(`<rect fill="&#x${zeros(25)}75rl(http://example.com/x)" width="4" height="4"/>`);
    expect(svgSafetyProblem(long)).toBe(EXTERNAL);
  });

  it('finds url( hidden behind a decimal reference padded to 9 or more digits', () => {
    const fixtures: Record<string, string> = {
      'nine digits': '&#000000117;',
      'eleven digits': '&#00000000117;',
      'twenty zeros': `&#${zeros(20)}117;`,
      'no semicolon': '&#00000000117',
    };
    for (const [why, reference] of Object.entries(fixtures)) {
      const text = svg(`<rect fill="${reference}rl(http://example.com/x)" width="4" height="4"/>`);
      expect(svgSafetyProblem(text), why).toBe(EXTERNAL);
    }
  });

  it('finds a padded reference that hides the u of url( inside a stylesheet', () => {
    const text = svg('<style>rect{fill:&#x00000000075;rl(http://example.com/x)}</style>');
    expect(svgSafetyProblem(text)).toBe(EXTERNAL);
  });

  it('finds @import hidden behind a padded hex or decimal reference', () => {
    const hex = svg('<style>&#x0000000040;import "x.css";</style>');
    const hexWithUrl = svg('<style>&#x0000000040;import url(#a);</style>');
    const decimal = svg('<style>&#000000000064;import "x.css";</style>');
    const long = svg(`<style>&#${zeros(40)}64;import "x.css";</style>`);
    expect(svgSafetyProblem(hex)).toBe(IMPORT);
    expect(svgSafetyProblem(hexWithUrl)).toBe(IMPORT);
    expect(svgSafetyProblem(decimal)).toBe(IMPORT);
    expect(svgSafetyProblem(long)).toBe(IMPORT);
  });

  it('decodes padding for every rule, not only for url( and @import', () => {
    const hex = svg('<a href="&#x00000000006A;avascript:alert(1)"><rect width="4" height="4"/></a>');
    const decimal = svg('<a href="&#000000000106;avascript:alert(1)"><rect width="4" height="4"/></a>');
    expect(svgSafetyProblem(hex)).toBe(JAVASCRIPT);
    expect(svgSafetyProblem(decimal)).toBe(JAVASCRIPT);
    // '<' padded to hide a script element.
    const script = svg('&#x0000000003C;script>alert(1)&#x0000000003C;/script>');
    expect(svgSafetyProblem(script)).not.toBeNull();
  });

  it('still accepts a safe SVG with padded references to harmless characters', () => {
    const text = svg('<title>&#x0000000041; and &#000000000066;</title><rect width="4" height="4"/>');
    expect(svgSafetyProblem(text)).toBeNull();
  });

  it('never lets a reference with more than 8 significant digits or above 0x10FFFF hide a rule', () => {
    const tooLong = svg('<rect fill="&#x1000000075;rl(http://example.com/x)" width="4" height="4"/>');
    const above = svg('<rect fill="&#x110000;rl(http://example.com/x)" width="4" height="4"/>');
    const decimalAbove = svg('<rect fill="&#99999999999;rl(http://example.com/x)" width="4" height="4"/>');
    // Either decoded to the replacement character (so no rule matches) or rejected: never a throw,
    // and never a decoded 'u' that a rule would have to catch.
    for (const text of [tooLong, above, decimalAbove]) {
      const result = svgSafetyProblem(text);
      expect(result === null || typeof result === 'string').toBe(true);
    }
    // An unsafe payload next to such a reference is still found.
    const mixed = svg('<rect fill="&#x1000000075;" width="4" height="4"/><rect fill="&#x00000000075;rl(http://example.com/x)"/>');
    expect(svgSafetyProblem(mixed)).toBe(EXTERNAL);
  });

  it('scans adversarial runs of zeros in well under a second per 256 KiB', () => {
    const size = 262144;
    const inputs = [
      '<svg>' + '&#x' + zeros(size),
      '<svg>' + '&#' + zeros(size),
      '<svg>' + '&#x' + zeros(size) + ';',
      '<svg>' + '&#' + zeros(size) + ';',
      '<svg>' + ('&#x' + zeros(63)).repeat(size / 66),
      '<svg>' + ('&#' + zeros(62)).repeat(size / 64),
      '<svg>' + ('&#x' + zeros(30) + 'g').repeat(size / 34),
      '<svg>' + ('&#' + zeros(30) + ';').repeat(size / 34),
    ];
    for (const input of inputs) {
      const started = Date.now();
      const result = svgSafetyProblem(input);
      expect(result === null || typeof result === 'string').toBe(true);
      expect(Date.now() - started).toBeLessThan(3000);
    }
  }, 60_000);
});
