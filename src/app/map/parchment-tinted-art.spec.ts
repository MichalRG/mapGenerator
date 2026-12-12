import { isMonochromeSymbolKind, MONOCHROME_SYMBOL_SOURCES, monochromeSymbolKind, SYMBOL_CATEGORIES } from './symbol-categories';
import { HARBOUR_SURFACES } from './symbol-art';
import { drawSymbol } from './symbol-render';
import { symbolEntry, type PlacedSymbol } from './symbols';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import { mutedColor, type MapTheme } from './themes';

const tinted = 'parchment-tinted' as MapTheme;
const iconHref = 'data:image/png;base64,iVBORw0KGgo=';
const iconImage = document.createElement('canvas');

function render(kind: PlacedSymbol['kind'], theme: MapTheme, shade?: number) {
  const writer = new SvgDocumentWriter(256, 256, 'TH2 art');
  const ctx = new SvgRecordingContext(
    writer,
    (image) =>
      image === iconImage ? { href: iconHref, width: 40, height: 20 } : null,
    () => null,
  );
  ctx.globalAlpha = 0.6;
  drawSymbol(
    ctx,
    {
      kind,
      x: 120,
      y: 110,
      scale: 1.25,
      rotation: 27,
      mirror: true,
      ...(shade === undefined ? {} : { shade }),
      ...(kind === 'custom' ? { asset: 'icon' } : {}),
    },
    theme,
    () => ({ image: iconImage, width: 40, height: 20 }),
  );
  expect(ctx.globalAlpha).toBe(0.6);
  const text = writer.finish().join('');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  expect(doc.querySelector('path, image')).not.toBeNull();
  return { text, doc, paths: [...doc.querySelectorAll('path')] };
}

function rgb(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  const channels = /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
  if (!channels || channels.length < 3)
    throw new Error(`Unsupported paint: ${color}`);
  return channels.slice(0, 3);
}

function muted(actual: string, original: string): void {
  const a = rgb(actual),
    b = rgb(original);
  const saturation = (c: number[]) =>
    (Math.max(...c) - Math.min(...c)) / Math.max(1, ...c);
  const luminance = (c: number[]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  expect(saturation(a), `${actual} retains colour`).toBeGreaterThan(0);
  expect(saturation(a), `${actual} desaturates ${original}`).toBeLessThan(
    saturation(b),
  );
  expect(luminance(a), `${actual} darkens ${original}`).toBeLessThan(
    luminance(b),
  );
}

function profile(doc: Document) {
  return [
    ...doc.querySelectorAll('path, linearGradient, radialGradient, stop'),
  ].map((el) => [
    el.localName,
    [...el.attributes]
      .filter((a) => !['fill', 'stroke', 'stop-color', 'id'].includes(a.name))
      .map((a) => [a.name, a.value]),
  ]);
}

function fillPaints(doc: Document): string[] {
  return [...doc.querySelectorAll('path')].flatMap((p) => {
    const fill = p.getAttribute('fill');
    if (!fill || fill === 'none') return [];
    if (!fill.startsWith('url(')) return [fill];
    const id = /^url\(#([^)]+)\)$/.exec(fill)?.[1];
    const gradient = id ? doc.getElementById(id) : null;
    expect(gradient).not.toBeNull();
    return [...gradient!.querySelectorAll('stop')].map((s) =>
      s.getAttribute('stop-color')!,
    );
  });
}

describe('TH2 placed ink and tinted surfaces', () => {
  it('TH2 retains TH1 linework and darkens desaturated foliage sea and natural creature fills', () => {
    const cases = [
      { kind: 'conifer', fill: '#4f6b3a', hue: 'green' },
      { kind: 'deciduous', fill: '#6f8f4e', hue: 'green' },
      { kind: 'desert-bush', fill: '#8a6a3e', hue: 'khaki' },
      { kind: 'sea-serpent', fill: '#4f6b3a', hue: 'green' },
      { kind: 'brown-bear', fill: '#8a5a3b', hue: 'brown' },
    ] as const;
    for (const { kind, fill, hue } of cases) {
      const original = render(kind, 'coloured'),
        ink = render(kind, 'parchment');
      const actual = render(kind, tinted);
      expect(profile(actual.doc), kind).toEqual(profile(ink.doc));
      const surfaces = original.paths.filter(
        (p) => p.getAttribute('fill') === fill,
      );
      expect(
        surfaces.length,
        `${kind}: fixture contains the chromatic role`,
      ).toBeGreaterThan(0);
      for (const surface of surfaces) {
        const path = actual.paths.find(
          (p) => p.getAttribute('d') === surface.getAttribute('d'),
        );
        expect(path, `${kind}: retains silhouette`).toBeDefined();
        const paint = path!.getAttribute('fill')!;
        muted(paint, fill);
        const [r, g, b] = rgb(paint);
        if (hue === 'green') {
          expect(g).toBeGreaterThan(b);
          expect(r).toBeGreaterThan(b);
          expect(g).toBeGreaterThanOrEqual(r * 0.85);
        } else {
          expect(r).toBeGreaterThan(g);
          expect(g).toBeGreaterThan(b);
        }
      }
      for (const path of ink.paths.filter(
        (p) => p.getAttribute('stroke') === '#3b2a1a',
      )) {
        expect(
          actual.paths
            .find(
              (p) =>
                p.getAttribute('d') === path.getAttribute('d') &&
                p.hasAttribute('stroke'),
            )
            ?.getAttribute('stroke'),
          `${kind}: ink and hatches stay ink`,
        ).toBe('#3b2a1a');
      }
      expect(
        render(kind, 'parchment').text,
        `${kind}: no cache contamination`,
      ).toBe(ink.text);
      expect(render(kind, 'coloured').text).toBe(original.text);
    }
    const original = render('sea-serpent', 'coloured');
    const actual = render('sea-serpent', tinted);
    const water = original.paths.filter(
      (p) => p.getAttribute('stroke') === '#7d9bb0',
    );
    expect(water.length, 'fixture includes blue water accents').toBeGreaterThan(
      0,
    );
    for (const p of water) {
      const paint = actual.paths
        .find(
          (a) =>
            a.getAttribute('d') === p.getAttribute('d') &&
            a.hasAttribute('stroke'),
        )!
        .getAttribute('stroke')!;
      muted(paint, '#7d9bb0');
      const [r, g, b] = rgb(paint);
      expect(b).toBeGreaterThan(r);
      expect(g).toBeGreaterThan(r);
    }
  });

  it('TH2 classic mountain art retains byte-identical Parchment hatches and fading bases', () => {
    const mountains = SYMBOL_CATEGORIES.find((c) => c.id === 'mountains')!;
    expect(mountains.kinds).toContain('blended-peak');
    for (const kind of mountains.kinds.filter((kind) => kind !== 'ice-mountains' && kind !== 'rock-mountains')) {
      for (const shade of [undefined, 0, -0.5, 0.5]) {
        expect(render(kind, tinted, shade).text, kind).toBe(
          render(kind, 'parchment', shade).text,
        );
      }
    }
  });

  it.each([
    ['ice-mountains', (red: number, blue: number) => blue > red],
    ['rock-mountains', (red: number, blue: number) => red > blue],
  ] as const)('keeps the %s palette and fade geometry in tinted parchment', (kind, hasMatchingTone) => {
    const colored = render(kind, tinted);
    const sepia = render(kind, 'parchment');
    expect(profile(colored.doc)).toEqual(profile(sepia.doc));
    expect(colored.text).not.toBe(sepia.text);
    const fills = [...colored.doc.querySelectorAll('linearGradient stop')].map((stop) =>
      rgb(stop.getAttribute('stop-color')!),
    );
    expect(fills.some(([red, , blue]) => hasMatchingTone(red, blue))).toBe(true);
  });

  it('TH2 settlements fortifications and markers use neutral ink and paper without adding marker fills', () => {
    const kinds = SYMBOL_CATEGORIES.filter((c) =>
      ['settlements', 'fortifications', 'markers'].includes(c.id),
    ).flatMap((c) => [...c.kinds]);
    for (const kind of kinds) {
      const accentFills = symbolEntry(kind)!.art.flatMap((shape) =>
        shape.tintInParchment && shape.fill ? [mutedColor(shape.fill)] : [],
      );
      const actual = render(kind, tinted),
        ink = render(kind, 'parchment');
      expect(profile(actual.doc), kind).toEqual(profile(ink.doc));
      if (isMonochromeSymbolKind(kind)) continue;
      actual.paths.forEach((path, i) => {
        const stroke = path.getAttribute('stroke');
        if (stroke && stroke !== 'none') {
          const c = rgb(stroke);
          expect(
            Math.max(...c) - Math.min(...c),
            `${kind}: neutral stroke`,
          ).toBeLessThanOrEqual(8);
          expect(Math.max(...c), `${kind}: dark stroke`).toBeLessThan(80);
        }
        const fill = path.getAttribute('fill');
        expect(fill === 'none', `${kind}: retains fill absence`).toBe(
          ink.paths[i].getAttribute('fill') === 'none',
        );
        if (fill && fill !== 'none') {
          if (accentFills.includes(fill) ||
            ((kind === 'harbour-town' || kind === 'port') &&
              HARBOUR_SURFACES.some((color) => mutedColor(color) === fill))) return;
          const [r, g, b] = rgb(fill);
          if (Math.max(r, g, b) < 100)
            expect(
              Math.max(r, g, b) - Math.min(r, g, b),
              `${kind}: neutral deep detail`,
            ).toBeLessThanOrEqual(8);
          else {
            expect(Math.min(r, g, b), `${kind}: light paper`).toBeGreaterThan(
              150,
            );
            expect(
              r >= g && g >= b,
              `${kind}: paper rather than coloured accent`,
            ).toBe(true);
            expect(r - b).toBeLessThan(65);
          }
        }
      });
    }
  });

  it.each(['parchment', tinted] as const)('distinguishes Harbour town masonry and timber in %s', (theme) => {
    const harbour = render('harbour-town', theme);
    const fills = fillPaints(harbour.doc);
    for (const material of HARBOUR_SURFACES) expect(fills).toContain(mutedColor(material));
    expect(fills.some((fill) => Math.min(...rgb(fill)) > 150)).toBe(true);
  });

  it('keeps the Harbour town roof, pennant and lantern accents in tinted parchment', () => {
    const fills = fillPaints(render('harbour-town', tinted).doc);
    for (const color of ['#a5503a', '#57768e', '#ecc477']) {
      expect(fills).toContain(mutedColor(color));
    }
  });

  it.each(MONOCHROME_SYMBOL_SOURCES)('keeps the black-and-white %s achromatic in every map theme', (source) => {
    const colour = render(source, 'coloured');
    const kind = monochromeSymbolKind(source);
    const monochrome = render(kind, 'coloured');
    expect(profile(monochrome.doc)).toEqual(profile(colour.doc));
    for (const theme of ['parchment', tinted, 'monochrome'] as const) {
      expect(render(kind, theme).text).toBe(monochrome.text);
    }
    const paints = monochrome.paths.flatMap((path) => ['fill', 'stroke']
      .map((key) => path.getAttribute(key))
      .filter((paint): paint is string => !!paint && paint !== 'none'));
    expect(paints).toContain('#000000');
    expect(new Set(paints).size).toBeGreaterThan(2);
    for (const paint of paints) {
      const [red, green, blue] = rgb(paint);
      expect(red).toBe(green);
      expect(red).toBe(blue);
    }
  });

  it('TH2 signed shade affects fills and gradients but preserves filled-art ink geometry alpha and Fog feathering', () => {
    for (const kind of ['conifer', 'blended-peak', 'fog'] as const) {
      const base = render(kind, tinted);
      expect(render(kind, tinted, 0).text).toBe(base.text);
      const colors = fillPaints(base.doc);
      expect(colors.length).toBeGreaterThan(0);
      for (const shade of [-1, 1]) {
        const changed = render(kind, tinted, shade);
        expect(profile(changed.doc)).toEqual(profile(base.doc));
        expect(changed.paths.map((p) => p.getAttribute('stroke'))).toEqual(
          base.paths.map((p) => p.getAttribute('stroke')),
        );
        const after = fillPaints(changed.doc);
        expect(after).toHaveLength(colors.length);
        expect(after).not.toEqual(colors);
        after.forEach((color, i) =>
          rgb(color).forEach((value, j) => {
            if (shade < 0) expect(value).toBeLessThanOrEqual(rgb(colors[i])[j]);
            else expect(value).toBeGreaterThanOrEqual(rgb(colors[i])[j]);
          }),
        );
      }
    }
    const fog = render('fog', tinted);
    expect(profile(fog.doc)).toEqual(profile(render('fog', 'parchment').doc));
    expect(fog.doc.querySelectorAll('radialGradient').length).toBeGreaterThan(
      0,
    );
    expect(
      fog.paths.every(
        (p) => !p.hasAttribute('stroke') || p.getAttribute('stroke') === 'none',
      ),
    ).toBe(true);
    const neutral = render('double-ring', tinted);
    expect(neutral.paths.every((p) => p.getAttribute('fill') === 'none')).toBe(
      true,
    );
    const before = rgb(neutral.paths[0].getAttribute('stroke')!);
    for (const shade of [-1, 1]) {
      const changed = render('double-ring', tinted, shade);
      expect(profile(changed.doc)).toEqual(profile(neutral.doc));
      const after = rgb(changed.paths[0].getAttribute('stroke')!);
      expect(after).not.toEqual(before);
      after.forEach((value, i) => {
        if (shade < 0) expect(value).toBeLessThanOrEqual(before[i]);
        else expect(value).toBeGreaterThanOrEqual(before[i]);
      });
    }
  });

  it('TH2 Custom images retain Parchment transparency transforms and signed brightness with no ink art', () => {
    for (const shade of [undefined, -0.7, 0, 0.7]) {
      const actual = render('custom', tinted, shade);
      expect(actual.text).toBe(render('custom', 'parchment', shade).text);
      expect(
        actual.doc.querySelector('image')?.getAttribute('xlink:href'),
      ).toBe(iconHref);
      expect(actual.doc.querySelector('use')?.getAttribute('opacity')).toBe(
        '0.6',
      );
      expect(actual.paths).toHaveLength(0);
    }
  });
});
