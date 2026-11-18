import { hasSvgRoot, svgSafetyProblem } from './svg-safety';

/**
 * The pure SVG safety scan shared by import and Open (A1 AC6): one unsafe and one safe fixture per
 * rule, case-insensitivity, entity-encoded bypasses and an adversarial input that must finish quickly.
 * The wording of a problem is not pinned here; it only has to be a non-empty text.
 */

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const svg = (inner: string, attrs = ''): string =>
  `<svg ${NS} width="16" height="16" viewBox="0 0 16 16"${attrs}>${inner}</svg>`;

function expectUnsafe(text: string, why: string): void {
  const problem = svgSafetyProblem(text);
  expect(problem, why).not.toBeNull();
  expect(typeof problem, why).toBe('string');
  expect((problem ?? '').length, why).toBeGreaterThan(0);
}

function expectSafe(text: string, why: string): void {
  expect(svgSafetyProblem(text), why).toBeNull();
}

describe('hasSvgRoot', () => {
  it('finds an <svg root element', () => {
    expect(hasSvgRoot(svg('<rect width="4" height="4"/>'))).toBe(true);
    expect(hasSvgRoot('<svg>')).toBe(true);
    expect(hasSvgRoot('<svg/>')).toBe(true);
    expect(hasSvgRoot('<?xml version="1.0"?>\n<svg\n  width="4"></svg>')).toBe(true);
  });

  it('does not accept other documents', () => {
    expect(hasSvgRoot('')).toBe(false);
    expect(hasSvgRoot('plain text')).toBe(false);
    expect(hasSvgRoot('<html><body></body></html>')).toBe(false);
    expect(hasSvgRoot('<svgfoo></svgfoo>')).toBe(false);
  });
});

describe('svgSafetyProblem', () => {
  it('accepts shapes, gradients, internal references and an XML declaration', () => {
    expectSafe(svg('<rect x="1" y="1" width="8" height="8" fill="#336699"/><circle cx="8" cy="8" r="3"/>'), 'shapes');
    expectSafe(
      svg(
        '<defs><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>' +
          '<path id="p" d="M0 0L8 8"/></defs><rect width="8" height="8" fill="url(#g)"/><use href="#p"/>',
      ),
      'gradient and use',
    );
    expectSafe(`<?xml version="1.0" encoding="UTF-8"?>\n${svg('<title>javascript</title><g/>')}`, 'xml declaration');
  });

  it('rejects a DOCTYPE or ENTITY declaration', () => {
    expectUnsafe(`<!DOCTYPE svg>${svg('')}`, 'doctype');
    expectUnsafe(`<!doctype svg PUBLIC "x" "y">${svg('')}`, 'lower-case doctype');
    expectUnsafe(`<!DOCTYPE svg [<!ENTITY a "b">]>${svg('<text>&a;</text>')}`, 'entity declaration');
  });

  it('rejects a script element, with any case or namespace prefix', () => {
    expectUnsafe(svg('<script>alert(1)</script>'), 'script');
    expectUnsafe(svg('<SCRIPT>alert(1)</SCRIPT>'), 'upper-case script');
    expectUnsafe(svg('<svg:script>alert(1)</svg:script>'), 'prefixed script');
    expectUnsafe(svg('<script href="#x"/>'), 'script with href');
    expectSafe(svg('<desc>a description of a map icon</desc>'), 'plain description');
  });

  it('rejects embedded content elements', () => {
    expectUnsafe(svg('<foreignObject width="4" height="4"><div/></foreignObject>'), 'foreignObject');
    expectUnsafe(svg('<FOREIGNOBJECT width="4" height="4"/>'), 'upper-case foreignObject');
    expectUnsafe(svg('<iframe src="#x"></iframe>'), 'iframe');
    expectUnsafe(svg('<embed width="4"/>'), 'embed');
    expectUnsafe(svg('<object width="4"></object>'), 'object');
    expectUnsafe(svg('<svg:foreignObject/>'), 'prefixed foreignObject');
    expectSafe(svg('<g><rect width="2" height="2"/></g>'), 'plain group');
  });

  it('rejects event handler attributes', () => {
    expectUnsafe(svg('<rect width="4" height="4" onclick="x()"/>'), 'onclick');
    expectUnsafe(svg('<rect width="4" height="4" onmouseover = "x()"/>'), 'onmouseover with spaces');
    expectUnsafe(svg('<g/>', ' onload="x()"'), 'onload on the root');
    expectUnsafe(svg('<rect ONCLICK="x()" width="4" height="4"/>'), 'upper-case handler');
    expectSafe(svg('<rect data-on="1" width="4" height="4"/><text>onclick</text>'), 'no handler attribute');
  });

  it('rejects javascript: URLs, also when written as character references', () => {
    expectUnsafe(svg('<a href="javascript:alert(1)"><rect width="4" height="4"/></a>'), 'javascript url');
    expectUnsafe(svg('<rect fill="JavaScript:x" width="4" height="4"/>'), 'mixed case');
    expectUnsafe(svg('<a href="&#106;avascript:alert(1)"><rect width="4" height="4"/></a>'), 'decimal reference');
    expectUnsafe(svg('<a href="&#x6A;avascript:alert(1)"><rect width="4" height="4"/></a>'), 'hex reference');
    expectSafe(svg('<title>javascript</title>'), 'the word alone');
  });

  it('rejects href, xlink:href and src values that do not start with #', () => {
    expectUnsafe(svg('<image href="http://example.com/a.png" width="4" height="4"/>'), 'http href');
    expectUnsafe(svg('<image href="//example.com/a.png" width="4" height="4"/>'), 'protocol-relative href');
    expectUnsafe(svg('<image href="a.png" width="4" height="4"/>'), 'relative href');
    expectUnsafe(svg('<image href="data:image/png;base64,AAAA" width="4" height="4"/>'), 'data href');
    expectUnsafe(
      `<svg ${NS} xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://example.com/a.png"/></svg>`,
      'xlink:href',
    );
    expectUnsafe(svg('<image src="http://example.com/a.png"/>'), 'src');
    expectUnsafe(svg('<image HREF="http://example.com/a.png"/>'), 'upper-case href');
    expectUnsafe(svg('<set attributeName="href" to="http://example.com/a"/>'), 'SMIL set of href');
    expectSafe(svg('<defs><path id="p" d="M0 0L8 8"/></defs><use href="#p"/><use href=" #p "/>'), 'internal href');
    expectSafe(
      `<svg ${NS} xmlns:xlink="http://www.w3.org/1999/xlink"><defs><path id="p" d="M0 0"/></defs><use xlink:href="#p"/></svg>`,
      'internal xlink:href',
    );
  });

  it('rejects a CSS url( whose argument does not start with #', () => {
    expectUnsafe(svg('<rect style="fill:url(http://example.com/x)" width="4" height="4"/>'), 'style url');
    expectUnsafe(svg('<rect fill="url(\'https://example.com/x\')" width="4" height="4"/>'), 'quoted url');
    expectUnsafe(svg('<style>rect{fill:url( "x.png" )}</style>'), 'stylesheet url');
    expectUnsafe(svg('<rect fill="&#117;rl(http://example.com/x)" width="4" height="4"/>'), 'encoded url(');
    expectSafe(
      svg('<defs><linearGradient id="g"/></defs><rect style="fill:url(#g)" width="4" height="4"/>'),
      'style with an internal url',
    );
    expectSafe(
      svg('<defs><linearGradient id="g"/></defs><rect fill="url(\'#g\')" width="4" height="4"/>'),
      'quoted internal url',
    );
  });

  it('rejects @import in any case', () => {
    expectUnsafe(svg('<style>@import "x.css";</style>'), '@import');
    expectUnsafe(svg('<style>@IMPORT "x.css";</style>'), 'upper-case @import');
    expectSafe(svg('<style>rect{fill:red}</style>'), 'a plain stylesheet');
  });

  it('rejects a backslash, because CSS escapes could hide url( or @import', () => {
    expectUnsafe(svg('<style>rect{fill:\\72 ed}</style>'), 'css escape');
    expectUnsafe(svg('<style>@\\69mport "x";</style>'), 'escaped import');
    expectSafe(svg('<style>rect{fill:red}</style>'), 'no backslash');
  });

  it('finishes quickly on adversarial input of 256 KiB', () => {
    const size = 262144;
    const inputs = [
      '<svg ' + 'a="'.repeat(size / 3),
      '<svg>' + 'url('.repeat(size / 4),
      '<svg>' + '&#'.repeat(size / 2),
      '<svg ' + ' '.repeat(size),
      '<svg>' + '<a '.repeat(size / 3),
      '<svg>' + 'href='.repeat(size / 5),
      '<svg>' + 'on'.repeat(size / 2),
    ];
    const started = Date.now();
    for (const input of inputs) {
      const result = svgSafetyProblem(input);
      expect(result === null || typeof result === 'string').toBe(true);
    }
    expect(Date.now() - started).toBeLessThan(8000);
  }, 30_000);
});
