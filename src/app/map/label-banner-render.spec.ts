import { labelBounds, type LabelLayoutMetrics } from './label-geometry';
import { drawLabel, type LabelContext } from './label-render';
import { labelColorEntry, type PlacedLabel } from './labels';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import { type MapTheme } from './themes';

type BackgroundLabel = PlacedLabel & { background?: string };
const metrics: LabelLayoutMetrics = {
  width: 80,
  left: 47,
  right: 42,
  ascent: 20,
  descent: 9,
  advances: [40, 40],
  overhang: 7,
  baselineOffset: 6,
};
function label(extra: Partial<BackgroundLabel> = {}): BackgroundLabel {
  return {
    text: 'Wi',
    x: 200,
    y: 120,
    size: 32,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'red',
    halo: true,
    letterSpacing: 0,
    ...extra,
  };
}
const draw: (
  ctx: LabelContext,
  entry: PlacedLabel,
  measured?: LabelLayoutMetrics,
  theme?: MapTheme,
) => void = drawLabel;

function render(entry: BackgroundLabel, measured = metrics): Document {
  const writer = new SvgDocumentWriter(512, 256, 'K1');
  const context = new SvgRecordingContext(
    writer,
    () => null,
    () => measured.width,
  );
  draw(context as unknown as LabelContext, entry, measured, 'coloured');
  const doc = new DOMParser().parseFromString(
    writer.finish().join(''),
    'image/svg+xml',
  );
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

describe('K1 shared label drawing', () => {
  it('K1 legacy and explicit None Halo keep text placement while resolving the effective outline', () => {
    for (const curve of [undefined, -60, 60]) {
      for (const halo of [false, true]) {
        const base = label({ halo, curve });
        const original = render(base);
        const originalFills = Array.from(
          original.querySelectorAll('text'),
        ).filter((node) => node.getAttribute('fill') !== 'none');
        expect(originalFills.length).toBeGreaterThan(0);
        for (const background of [undefined, 'none', 'halo'] as const) {
          const doc = render({ ...base, background });
          const text = Array.from(doc.querySelectorAll('text'));
          const fills = text.filter(
            (node) => node.getAttribute('fill') !== 'none',
          );
          const outlines = text.filter(
            (node) =>
              node.getAttribute('stroke') === labelColorEntry(base.color)!.halo,
          );
          expect(fills.map((node) => node.outerHTML)).toEqual(
            originalFills.map((node) => node.outerHTML),
          );
          expect(outlines.length).toBe(
            (background ? background === 'halo' : halo) ? fills.length : 0,
          );
          expect(doc.querySelectorAll('path')).toHaveLength(0);
        }
      }
    }
  });

  it('K1 Ribbon Scroll and Plaque paint distinct outlined curved vector backgrounds before unhaloed straight text', () => {
    const silhouettes: string[] = [];
    for (const background of ['ribbon', 'scroll', 'plaque'] as const) {
      const doc = render(label({ background }));
      const paths = Array.from(doc.querySelectorAll('path'));
      expect(paths.length, `${background} has vector artwork`).toBeGreaterThan(
        0,
      );
      const text = Array.from(doc.querySelectorAll('text'));
      expect(text.map((node) => node.textContent).join('')).toBe('Wi');
      for (const node of text) {
        const transform = node.getAttribute('transform') ?? '';
        expect(transform).not.toMatch(/rotate/);
        const matrix = /matrix\(([^)]+)\)/.exec(transform);
        if (matrix) {
          const parts = matrix[1].split(/[\s,]+/).map(Number);
          expect(parts[1]).toBe(0);
          expect(parts[2]).toBe(0);
        }
      }
      expect(
        text.every(
          (node) =>
            !node.hasAttribute('stroke') ||
            node.getAttribute('stroke') === 'none',
        ),
      ).toBe(true);
      expect(
        text.every(
          (node) => node.getAttribute('fill') === labelColorEntry('red')!.fill,
        ),
      ).toBe(true);
      for (const path of paths) {
        expect(
          path.compareDocumentPosition(text[0]) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      }
      const art = paths.map((path) => path.getAttribute('d') ?? '').join(' ');
      expect(art, `${background} has curved original vector art`).toMatch(
        /[QC]/,
      );
      expect(paths.some((path) => path.getAttribute('fill') !== 'none')).toBe(
        true,
      );
      const borders = paths.filter(
        (path) =>
          path.hasAttribute('stroke') && path.getAttribute('stroke') !== 'none',
      );
      expect(borders.length).toBeGreaterThan(0);
      if (background === 'plaque') {
        const contours = borders.flatMap(
          (path) => (path.getAttribute('d') ?? '').match(/M[^M]+/g) ?? [],
        );
        expect(
          new Set(contours).size,
          'Plaque has two distinct border contours',
        ).toBeGreaterThanOrEqual(2);
      }
      if (background === 'ribbon')
        expect(art, 'folded forked tails have angular edges').toMatch(/L/);
      expect(doc.querySelectorAll('image')).toHaveLength(0);
      silhouettes.push(art);
      const bounds = labelBounds(label({ background }), metrics);
      expect(bounds.left).toBeLessThan(label().x - metrics.left);
      expect(bounds.left + bounds.width).toBeGreaterThan(
        label().x + metrics.right,
      );
      expect(bounds.top).toBeLessThan(label().y - metrics.ascent);
      expect(bounds.top + bounds.height).toBeGreaterThan(
        label().y + metrics.descent,
      );
    }
    expect(
      new Set(silhouettes).size,
      'three visibly different shape definitions',
    ).toBe(silhouettes.length);
  });
});
