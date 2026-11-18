import {
  SvgRecordingContext,
  SvgPatternToken,
  type SvgImageResolver,
  type SvgImageSource,
  type SvgTextMeasure,
} from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';

/**
 * P1 DEBT D1: the SVG recorder on its own (planned in X3 T4), through its public API only. A context is
 * built over an SvgDocumentWriter, painted with canvas calls, and the finished document text is parsed
 * back with small regular expressions. Images and measuring go through doubles the spec controls.
 */

type SvgAttrMap = Record<string, string>;

interface SvgElementInfo {
  readonly attrs: SvgAttrMap;
  readonly text: string | null;
}

interface RecorderFixture {
  readonly ctx: SvgRecordingContext;
  readonly finish: () => string;
}

interface ClippedRect {
  readonly fill: string;
  readonly clips: string[];
}

type MatrixNumbers = [number, number, number, number, number, number];

const GOOD_HREF = 'data:image/png;base64,iVBORw0KGgo=';
const OTHER_GOOD_HREF = 'data:image/svg+xml;base64,PHN2Zy8+';
const GOOD_IMAGE = { name: 'good' };
const OTHER_GOOD_IMAGE = { name: 'other-good' };
const BAD_IMAGE = { name: 'bad' };
const UNKNOWN_IMAGE = { name: 'unknown' };

const UNSAFE_HREFS: readonly string[] = ['javascript:alert(1)', 'http://x/y.png', 'data:text/html,<script>alert(1)</script>'];

function makeResolver(badHref = 'javascript:alert(1)'): SvgImageResolver {
  return (image: unknown): SvgImageSource | null => {
    if (image === GOOD_IMAGE) return { href: GOOD_HREF, width: 16, height: 8 };
    if (image === OTHER_GOOD_IMAGE) return { href: OTHER_GOOD_HREF, width: 4, height: 4 };
    if (image === BAD_IMAGE) return { href: badHref, width: 16, height: 8 };
    return null;
  };
}

function fixture(resolver: SvgImageResolver = makeResolver(), measure: SvgTextMeasure = () => null): RecorderFixture {
  const writer = new SvgDocumentWriter(200, 100, 'Recorder test');
  const ctx = new SvgRecordingContext(writer, resolver, measure);
  return { ctx, finish: () => writer.finish().join('') };
}

function attrsOf(source: string): SvgAttrMap {
  const attrs: SvgAttrMap = {};
  for (const hit of source.matchAll(/([A-Za-z:-]+)="([^"]*)"/g)) attrs[hit[1]] = hit[2];
  return attrs;
}

/** The elements of one name in the document, with their attributes and their plain text content. */
function elementsOf(doc: string, name: string): SvgElementInfo[] {
  const pattern = new RegExp(`<${name}\\b([^>]*?)(?:/>|>([^<]*)</${name}>)`, 'g');
  return [...doc.matchAll(pattern)].map((hit) => ({ attrs: attrsOf(hit[1]), text: hit[2] === undefined ? null : hit[2] }));
}

const bodyOf = (doc: string): string => doc.slice(doc.indexOf('</defs>'));
const defsOf = (doc: string): string => doc.slice(doc.indexOf('<defs>'), doc.indexOf('</defs>'));

function matrixOf(value: string | undefined): MatrixNumbers {
  const hit = /^matrix\(([^)]*)\)$/.exec(value ?? '');
  if (!hit) throw new Error(`not a matrix: ${String(value)}`);
  const numbers = hit[1].trim().split(/\s+/).map(Number);
  if (numbers.length !== 6 || numbers.some((n) => !Number.isFinite(n))) throw new Error(`bad matrix: ${String(value)}`);
  return numbers as MatrixNumbers;
}

/** The numbers of an SVG path data string, by command letter, in order. */
function commandsOf(d: string): Array<{ op: string; values: number[] }> {
  const out: Array<{ op: string; values: number[] }> = [];
  for (const hit of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const text = hit[2].trim();
    out.push({ op: hit[1], values: text === '' ? [] : text.split(/\s+/).map(Number) });
  }
  return out;
}

function addTriangle(ctx: SvgRecordingContext): void {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(10, 0);
  ctx.lineTo(10, 10);
}

/** The first path element of the finished document. */
function onlyPath(doc: string): SvgAttrMap {
  const paths = elementsOf(bodyOf(doc), 'path');
  expect(paths).toHaveLength(1);
  return paths[0].attrs;
}

describe('SvgRecordingContext paint colours', () => {
  it('writes the fill colour set before fill() and no stroke', () => {
    const { ctx, finish } = fixture();
    ctx.fillStyle = '#ff0000';
    ctx.strokeStyle = '#00ff00';
    addTriangle(ctx);
    ctx.fill();
    const path = onlyPath(finish());
    expect(path['fill']).toBe('#ff0000');
    expect(path['d']).toBe('M0 0L10 0L10 10');
    expect(path['stroke']).toBeUndefined();
  });

  it('writes the stroke colour set before stroke() with fill none', () => {
    const { ctx, finish } = fixture();
    ctx.fillStyle = '#ff0000';
    ctx.strokeStyle = '#00ff00';
    addTriangle(ctx);
    ctx.stroke();
    const path = onlyPath(finish());
    expect(path['stroke']).toBe('#00ff00');
    expect(path['fill']).toBe('none');
  });
});

describe('SvgRecordingContext line width under transforms', () => {
  function strokedUnder(apply: (ctx: SvgRecordingContext) => void, lineWidth: number): SvgAttrMap {
    const { ctx, finish } = fixture();
    apply(ctx);
    ctx.lineWidth = lineWidth;
    addTriangle(ctx);
    ctx.stroke();
    return onlyPath(finish());
  }

  /** The width a stroke has in map space: stroke-width times the length of the matrix's x axis. */
  function mapWidth(path: SvgAttrMap): number {
    const m = matrixOf(path['transform']);
    return Number(path['stroke-width']) * Math.hypot(m[0], m[1]);
  }

  it('writes no transform attribute for the identity transform', () => {
    const path = strokedUnder(() => undefined, 3);
    expect(path['stroke-width']).toBe('3');
    expect(path['stroke']).toBeDefined();
    expect('transform' in path).toBe(false);
  });

  it('keeps the line width and writes the matrix under translate', () => {
    const path = strokedUnder((ctx) => ctx.translate(10, 20), 3);
    expect(path['stroke-width']).toBe('3');
    expect(matrixOf(path['transform'])).toEqual([1, 0, 0, 1, 10, 20]);
    expect(path['d']).toBe('M0 0L10 0L10 10');
  });

  it('keeps the line width, so the width in map space is the line width times the scale', () => {
    const path = strokedUnder((ctx) => {
      ctx.translate(10, 20);
      ctx.scale(2, 2);
    }, 3);
    expect(path['stroke-width']).toBe('3');
    expect(matrixOf(path['transform'])).toEqual([2, 0, 0, 2, 10, 20]);
    expect(mapWidth(path)).toBeCloseTo(6, 6);
  });

  it('keeps the line width under rotate, so rotation does not change the width in map space', () => {
    const path = strokedUnder((ctx) => ctx.rotate(Math.PI / 6), 3);
    expect(path['stroke-width']).toBe('3');
    const m = matrixOf(path['transform']);
    expect(m[0]).toBeCloseTo(Math.cos(Math.PI / 6), 3);
    expect(m[1]).toBeCloseTo(Math.sin(Math.PI / 6), 3);
    expect(mapWidth(path)).toBeCloseTo(3, 3);
  });

  it('combines scale and rotate into one matrix with the width scaled only by the scale', () => {
    const path = strokedUnder((ctx) => {
      ctx.scale(2, 2);
      ctx.rotate(Math.PI / 2);
    }, 1.5);
    expect(path['stroke-width']).toBe('1.5');
    expect(matrixOf(path['transform'])).toEqual([0, 2, -2, 0, 0, 0]);
    expect(mapWidth(path)).toBeCloseTo(3, 6);
  });
});

describe('SvgRecordingContext arcs and paths', () => {
  it('turns a full circle into four cubic Béziers on the circle that start and end at (cx + r, cy)', () => {
    const { ctx, finish } = fixture();
    const cx = 50;
    const cy = 60;
    const r = 20;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    const commands = commandsOf(onlyPath(finish())['d']);
    expect(commands[0]).toEqual({ op: 'M', values: [cx + r, cy] });
    const curves = commands.slice(1);
    expect(curves.map((c) => c.op)).toEqual(['C', 'C', 'C', 'C']);
    let [px, py] = commands[0].values;
    for (const curve of curves) {
      expect(curve.values).toHaveLength(6);
      const [x1, y1, x2, y2, x3, y3] = curve.values;
      for (let step = 0; step <= 20; step++) {
        const t = step / 20;
        const u = 1 - t;
        const x = u * u * u * px + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
        const y = u * u * u * py + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
        expect(Math.abs(Math.hypot(x - cx, y - cy) - r)).toBeLessThan(0.001 * r);
      }
      px = x3;
      py = y3;
    }
    expect(px).toBeCloseTo(cx + r, 2);
    expect(py).toBeCloseTo(cy, 2);
  });

  it('uses curves of at most a quarter turn for a half circle', () => {
    const { ctx, finish } = fixture();
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI);
    ctx.stroke();
    const commands = commandsOf(onlyPath(finish())['d']);
    expect(commands[0].op).toBe('M');
    expect(commands.slice(1).map((c) => c.op)).toEqual(['C', 'C']);
  });

  it('treats lineTo without a current point as moveTo', () => {
    const { ctx, finish } = fixture();
    ctx.beginPath();
    ctx.lineTo(30, 40);
    ctx.lineTo(50, 60);
    ctx.stroke();
    expect(onlyPath(finish())['d']).toBe('M30 40L50 60');
  });
});

describe('SvgRecordingContext save, restore and clips', () => {
  it('nests clips, and ends each clip at its matching restore', () => {
    const { ctx, finish } = fixture();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 100, 100);
    ctx.clip();
    ctx.save();
    ctx.beginPath();
    ctx.rect(10, 10, 50, 50);
    ctx.clip();
    ctx.fillStyle = '#ff0000';
    ctx.fillRect(20, 20, 5, 5);
    ctx.restore();
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(30, 30, 5, 5);
    ctx.restore();
    ctx.fillStyle = '#0000ff';
    ctx.fillRect(40, 40, 5, 5);
    const doc = finish();

    const clipIds = [...doc.matchAll(/<clipPath id="([^"]+)"/g)].map((hit) => hit[1]);
    expect(clipIds).toHaveLength(2);

    const rects: ClippedRect[] = [];
    const open: string[] = [];
    for (const token of bodyOf(doc).matchAll(/<g clip-path="url\(#([^)]+)\)">|<\/g>|<rect\b[^>]*\/>/g)) {
      if (token[0] === '</g>') open.pop();
      else if (token[0].startsWith('<g')) open.push(token[1]);
      else rects.push({ fill: attrsOf(token[0])['fill'], clips: [...open] });
    }
    expect(rects).toEqual([
      { fill: '#ff0000', clips: clipIds },
      { fill: '#00ff00', clips: [clipIds[0]] },
      { fill: '#0000ff', clips: [] },
    ]);
  });

  it('restores the paint state and the transform', () => {
    const { ctx, finish } = fixture();
    ctx.fillStyle = '#123456';
    ctx.lineWidth = 2;
    ctx.save();
    ctx.fillStyle = '#abcdef';
    ctx.lineWidth = 9;
    ctx.globalAlpha = 0.5;
    ctx.translate(7, 8);
    ctx.restore();
    expect(ctx.fillStyle).toBe('#123456');
    expect(ctx.lineWidth).toBe(2);
    expect(ctx.globalAlpha).toBe(1);
    ctx.fillRect(1, 2, 3, 4);
    const rects = elementsOf(bodyOf(finish()), 'rect');
    expect(rects).toHaveLength(1);
    expect(rects[0].attrs['fill']).toBe('#123456');
    expect('transform' in rects[0].attrs).toBe(false);
    expect('opacity' in rects[0].attrs).toBe(false);
  });

  it('does not save the current path', () => {
    const { ctx, finish } = fixture();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(10, 0);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.lineTo(10, 5);
    ctx.restore();
    ctx.stroke();
    expect(onlyPath(finish())['d']).toBe('M0 5L10 5');
  });
});

describe('SvgRecordingContext dashes and alpha', () => {
  function strokedWith(setup: (ctx: SvgRecordingContext) => void): SvgAttrMap {
    const { ctx, finish } = fixture();
    setup(ctx);
    ctx.strokeStyle = '#112233';
    addTriangle(ctx);
    ctx.stroke();
    const path = onlyPath(finish());
    expect(path['stroke']).toBe('#112233');
    return path;
  }

  it('writes the dash pattern of setLineDash on the next stroke', () => {
    expect(strokedWith((ctx) => ctx.setLineDash([6, 3]))['stroke-dasharray']).toBe('6 3');
  });

  it('writes no dash pattern after setLineDash with an empty list', () => {
    const path = strokedWith((ctx) => {
      ctx.setLineDash([6, 3]);
      ctx.setLineDash([]);
    });
    expect('stroke-dasharray' in path).toBe(false);
  });

  it('writes opacity for a global alpha below 1', () => {
    expect(strokedWith((ctx) => (ctx.globalAlpha = 0.4))['opacity']).toBe('0.4');
  });

  it('writes no opacity for a global alpha of 1', () => {
    const path = strokedWith((ctx) => {
      ctx.globalAlpha = 0.4;
      ctx.globalAlpha = 1;
    });
    expect('opacity' in path).toBe(false);
  });

  it('writes opacity on filled rectangles too', () => {
    const { ctx, finish } = fixture();
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#445566';
    ctx.fillRect(0, 0, 4, 4);
    const rects = elementsOf(bodyOf(finish()), 'rect');
    expect(rects).toHaveLength(1);
    expect(rects[0].attrs['fill']).toBe('#445566');
    expect(rects[0].attrs['opacity']).toBe('0.25');
  });
});

describe('SvgRecordingContext text', () => {
  it('writes fillText as a text element with the fill colour and the position', () => {
    const { ctx, finish } = fixture();
    ctx.font = '20px serif';
    ctx.fillStyle = '#336699';
    ctx.fillText('Northmere', 5, 6);
    const texts = elementsOf(bodyOf(finish()), 'text');
    expect(texts).toHaveLength(1);
    expect(texts[0].text).toBe('Northmere');
    expect(texts[0].attrs['fill']).toBe('#336699');
    expect(texts[0].attrs['x']).toBe('5');
    expect(texts[0].attrs['y']).toBe('6');
    expect(texts[0].attrs['font-size']).toBe('20');
    expect('transform' in texts[0].attrs).toBe(false);
  });

  it('escapes the text so that markup in it shows up only as characters', () => {
    const { ctx, finish } = fixture();
    ctx.fillText('<script>alert(1)</script> & "x"', 0, 0);
    const doc = finish();
    const texts = elementsOf(bodyOf(doc), 'text');
    expect(texts).toHaveLength(1);
    expect(texts[0].text).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &amp; "x"');
    expect(doc).not.toContain('<script');
  });

  it('writes the current matrix on text under a non-identity transform', () => {
    const { ctx, finish } = fixture();
    ctx.translate(3, 4);
    ctx.scale(2, 2);
    ctx.fillText('Moved', 1, 1);
    ctx.strokeText('Moved', 1, 1);
    const texts = elementsOf(bodyOf(finish()), 'text');
    expect(texts).toHaveLength(2);
    for (const text of texts) expect(matrixOf(text.attrs['transform'])).toEqual([2, 0, 0, 2, 3, 4]);
  });

  it('writes strokeText with the stroke colour and fill none', () => {
    const { ctx, finish } = fixture();
    ctx.fillStyle = '#ff0000';
    ctx.strokeStyle = '#0000ff';
    ctx.lineWidth = 2;
    ctx.strokeText('Halo', 8, 9);
    const texts = elementsOf(bodyOf(finish()), 'text');
    expect(texts).toHaveLength(1);
    expect(texts[0].text).toBe('Halo');
    expect(texts[0].attrs['fill']).toBe('none');
    expect(texts[0].attrs['stroke']).toBe('#0000ff');
    expect(texts[0].attrs['stroke-width']).toBe('2');
  });

  it('measures text through the callback and gives NaN when it has no answer', () => {
    const answers: Array<number | null> = [42, null];
    const asked: string[] = [];
    const { ctx } = fixture(makeResolver(), (text) => {
      asked.push(text);
      return answers.shift() ?? null;
    });
    expect(ctx.measureText('abc').width).toBe(42);
    expect(Number.isNaN(ctx.measureText('def').width)).toBe(true);
    expect(asked).toEqual(['abc', 'def']);
  });
});

describe('SvgRecordingContext images and patterns', () => {
  it('defines a drawn image once and reuses it with the matrix of each draw', () => {
    const { ctx, finish } = fixture();
    ctx.drawImage(GOOD_IMAGE, 1, 2, 30, 40);
    ctx.translate(100, 0);
    ctx.drawImage(GOOD_IMAGE, 0, 0, 10, 10);
    const doc = finish();
    const defined = elementsOf(defsOf(doc), 'image');
    expect(defined).toHaveLength(1);
    expect(defined[0].attrs['xlink:href']).toBe(GOOD_HREF);
    const uses = elementsOf(bodyOf(doc), 'use');
    expect(uses).toHaveLength(2);
    for (const use of uses) expect(use.attrs['xlink:href']).toBe(`#${defined[0].attrs['id']}`);
    expect(matrixOf(uses[0].attrs['transform'])).toEqual([30, 0, 0, 40, 1, 2]);
    expect(matrixOf(uses[1].attrs['transform'])).toEqual([10, 0, 0, 10, 100, 0]);
  });

  it('defines two different images separately', () => {
    const { ctx, finish } = fixture();
    ctx.drawImage(GOOD_IMAGE, 0, 0, 5, 5);
    ctx.drawImage(OTHER_GOOD_IMAGE, 0, 0, 5, 5);
    const defined = elementsOf(defsOf(finish()), 'image');
    expect(defined.map((image) => image.attrs['xlink:href'])).toEqual([GOOD_HREF, OTHER_GOOD_HREF]);
    expect(defined[0].attrs['id']).not.toBe(defined[1].attrs['id']);
  });

  it('throws for an image the resolver cannot embed and writes nothing for it', () => {
    const { ctx, finish } = fixture();
    ctx.drawImage(GOOD_IMAGE, 0, 0, 5, 5);
    expect(() => ctx.drawImage(UNKNOWN_IMAGE, 0, 0, 5, 5)).toThrow();
    const doc = finish();
    expect(elementsOf(bodyOf(doc), 'use')).toHaveLength(1);
    expect(elementsOf(defsOf(doc), 'image')).toHaveLength(1);
  });

  it('fills with a repeating pattern: the token is the fill and the pattern holds the image', () => {
    const { ctx, finish } = fixture();
    const token = ctx.createPattern(GOOD_IMAGE, 'repeat');
    expect(token).toBeInstanceOf(SvgPatternToken);
    if (!token) throw new Error('no pattern');
    ctx.fillStyle = token;
    ctx.fillRect(0, 0, 50, 40);
    const doc = finish();
    const rects = elementsOf(bodyOf(doc), 'rect');
    expect(rects).toHaveLength(1);
    expect(rects[0].attrs['fill']).toBe(`url(#${token.id})`);
    expect(defsOf(doc)).toContain(`<pattern id="${token.id}"`);
    expect(defsOf(doc)).toContain(`xlink:href="${GOOD_HREF}"`);
  });

  it('returns null from createPattern for another repetition or an image it cannot embed', () => {
    const { ctx } = fixture();
    expect(ctx.createPattern(GOOD_IMAGE, 'no-repeat')).toBeNull();
    expect(ctx.createPattern(GOOD_IMAGE, 'repeat-x')).toBeNull();
    expect(ctx.createPattern(GOOD_IMAGE, null)).toBeNull();
    expect(ctx.createPattern(UNKNOWN_IMAGE, 'repeat')).toBeNull();
  });
});

describe('SvgRecordingContext safety', () => {
  /** Asserts the safety rules over a finished document; the good content must be in it. */
  function expectSafeDocument(doc: string, unsafeHref: string): void {
    expect(elementsOf(bodyOf(doc), 'use')).toHaveLength(1);
    expect(elementsOf(bodyOf(doc), 'text')).toHaveLength(1);
    expect(defsOf(doc)).toContain('<pattern');
    expect(doc).not.toContain(unsafeHref);
    expect(doc).not.toContain('<script');
    expect(/\son[a-z]+\s*=/i.test(doc)).toBe(false);
    for (const hit of doc.matchAll(/href="([^"]*)"/g)) {
      const value = hit[1];
      if (value.startsWith('#')) expect(doc, `${value} must be defined`).toContain(`id="${value.slice(1)}"`);
      else expect(value, 'an external reference').toMatch(/^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]*={0,2}$/);
    }
  }

  for (const badHref of UNSAFE_HREFS) {
    it(`never emits the reference ${badHref.slice(0, 18)} from drawImage, createPattern or drawEmbeddedImage`, () => {
      const { ctx, finish } = fixture(makeResolver(badHref), () => 7);
      ctx.drawImage(GOOD_IMAGE, 0, 0, 5, 5);
      const token = ctx.createPattern(OTHER_GOOD_IMAGE, 'repeat');
      if (!token) throw new Error('no pattern');
      ctx.fillStyle = token;
      ctx.fillRect(0, 0, 20, 20);
      ctx.fillStyle = '#000000';
      ctx.fillText('Hello', 3, 3);

      expect(() => ctx.drawImage(BAD_IMAGE, 0, 0, 5, 5)).toThrow();
      let pattern: unknown = 'not called';
      let patternThrew = false;
      try {
        pattern = ctx.createPattern(BAD_IMAGE, 'repeat');
      } catch {
        patternThrew = true;
      }
      expect(patternThrew || pattern === null).toBe(true);
      expect(() => ctx.drawEmbeddedImage(badHref, 0, 0, 10, 10)).toThrow();

      expectSafeDocument(finish(), badHref);
    });
  }

  it('does not emit a dangling image reference when an unsafe source is drawn again', () => {
    for (const badHref of UNSAFE_HREFS) {
      const { ctx, finish } = fixture(makeResolver(badHref), () => 7);
      ctx.drawImage(GOOD_IMAGE, 0, 0, 5, 5);
      const token = ctx.createPattern(OTHER_GOOD_IMAGE, 'repeat');
      if (!token) throw new Error('no pattern');
      ctx.fillStyle = token;
      ctx.fillRect(0, 0, 20, 20);
      ctx.fillStyle = '#000000';
      ctx.fillText('Hello', 3, 3);

      expect(() => ctx.drawImage(BAD_IMAGE, 0, 0, 5, 5), `${badHref} first draw`).toThrow();
      expect(() => ctx.drawImage(BAD_IMAGE, 1, 1, 5, 5), `${badHref} second draw`).toThrow();
      expectSafeDocument(finish(), badHref);
    }
  });

  it('embeds the terrain raster through drawEmbeddedImage as one image element at its box', () => {
    const { ctx, finish } = fixture();
    ctx.drawEmbeddedImage(GOOD_HREF, 2, 3, 40, 30, { pixelated: true });
    const images = elementsOf(bodyOf(finish()), 'image');
    expect(images).toHaveLength(1);
    expect(images[0].attrs['xlink:href']).toBe(GOOD_HREF);
    expect([images[0].attrs['x'], images[0].attrs['y'], images[0].attrs['width'], images[0].attrs['height']]).toEqual(['2', '3', '40', '30']);
  });
});
