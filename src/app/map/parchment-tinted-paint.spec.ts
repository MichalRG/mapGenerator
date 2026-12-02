import { TerrainCode } from './catalog';
import { drawLabel } from './label-render';
import { LABEL_COLOR_CATALOG, type PlacedLabel } from './labels';
import { createMapProject, type MapProject } from './map-project';
import { buildRiverEstuaryBand } from './path-geometry';
import { drawPath } from './path-render';
import type { PlacedPath } from './paths';
import { buildPlacedRegionOutline } from './region-geometry';
import { drawRegion } from './region-render';
import { REGION_COLOR_CATALOG, type PlacedRegion } from './regions';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import type { MapTheme } from './themes';

const tinted = 'parchment-tinted' as MapTheme;

class TextRecorder extends SvgRecordingContext {
  override measureText(text: string): TextMetrics {
    const width = Array.from(text).length * 10;
    return {
      width,
      actualBoundingBoxLeft: width / 2,
      actualBoundingBoxRight: width / 2,
      actualBoundingBoxAscent: 12,
      actualBoundingBoxDescent: 3,
      fontBoundingBoxAscent: 12,
      fontBoundingBoxDescent: 3,
      emHeightAscent: 12,
      emHeightDescent: 3,
      hangingBaseline: 10,
      alphabeticBaseline: 0,
      ideographicBaseline: -3,
    };
  }
}

function record(draw: (ctx: TextRecorder) => void) {
  const writer = new SvgDocumentWriter(256, 128, 'TH2 paint');
  const ctx = new TextRecorder(
    writer,
    () => null,
    () => null,
  );
  draw(ctx);
  const text = writer.finish().join('');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  expect(doc.querySelector('path, text')).not.toBeNull();
  return { text, doc };
}

function rgb(hex: string) {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
}

function muted(actual: string, base: string) {
  const a = rgb(actual),
    b = rgb(base);
  const saturation = (c: number[]) =>
    (Math.max(...c) - Math.min(...c)) / Math.max(1, ...c);
  const brightness = (c: number[]) =>
    c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
  expect(saturation(a)).toBeGreaterThan(0);
  expect(saturation(a)).toBeLessThan(saturation(b));
  expect(brightness(a)).toBeLessThan(brightness(b));
}

function geometry(doc: Document) {
  return [...doc.querySelectorAll('path, text, linearGradient, stop')].map(
    (el) => [
      el.localName,
      el.textContent,
      [...el.attributes]
        .filter((a) => !['fill', 'stroke', 'stop-color', 'id'].includes(a.name))
        .map((a) => [a.name, a.value]),
    ],
  );
}

function pathPaint(path: PlacedPath, theme: MapTheme, terrain?: MapProject) {
  return record((ctx) =>
    terrain ? drawPath(ctx, path, theme, terrain) : drawPath(ctx, path, theme),
  );
}

function regionPaint(region: PlacedRegion, theme: MapTheme) {
  return record((ctx) =>
    drawRegion(ctx, region, buildPlacedRegionOutline(region), theme),
  );
}

function regionColors(doc: Document) {
  const paths = [...doc.querySelectorAll('path')];
  return {
    fill: paths
      .find((p) => p.hasAttribute('fill') && p.getAttribute('fill') !== 'none')!
      .getAttribute('fill')!,
    stroke: paths
      .find(
        (p) => p.hasAttribute('stroke') && p.getAttribute('stroke') !== 'none',
      )!
      .getAttribute('stroke')!,
  };
}

describe('TH2 geography and lettering paints', () => {
  it('TH2 inherited paths use sepia slate blue and teal while explicit river paint survives an actual estuary', () => {
    for (const kind of ['road', 'sea-route', 'river'] as const) {
      const path: PlacedPath = {
        kind,
        width: 8,
        geometry: 'linear',
        points: [
          { x: 20, y: 60 },
          { x: 120, y: 60 },
          { x: 240, y: 60 },
        ],
      };
      const actual = pathPaint(path, tinted),
        ink = pathPaint(path, 'parchment');
      expect(geometry(actual.doc), kind).toEqual(geometry(ink.doc));
      const paintRole = kind === 'river' ? 'fill' : 'stroke';
      const paints = [...actual.doc.querySelectorAll('path')]
        .map((p) => p.getAttribute(paintRole))
        .filter((c): c is string => !!c && c !== 'none');
      const priorPaints = [...ink.doc.querySelectorAll('path')]
        .map((p) => p.getAttribute(paintRole))
        .filter((c): c is string => !!c && c !== 'none');
      const color = paints[kind === 'river' ? 1 : 0];
      const prior = priorPaints[kind === 'river' ? 1 : 0];
      if (kind === 'river') {
        expect(paints[0], 'preserved sepia river bank').toBe('#3b2a1a');
        expect(paints[0]).toBe(priorPaints[0]);
        const [r, g, b] = rgb(color);
        expect(g, 'blue-teal river, not the original blue').toBeGreaterThan(b);
        expect(b).toBeGreaterThan(r);
        expect(color).not.toBe(prior);
      } else expect(color).toBe(prior);
      const explicit = pathPaint({ ...path, color: '#b24f91' }, tinted);
      expect(
        [...explicit.doc.querySelectorAll('path')].some(
          (p) => p.getAttribute(paintRole) === '#b24f91',
        ),
      ).toBe(true);
      expect(geometry(explicit.doc)).toEqual(geometry(actual.doc));
    }
    const project = createMapProject({ width: 256, height: 128 });
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns / 2; col++)
        project.terrain[row * project.columns + col] = TerrainCode.Land;
    const river: PlacedPath = {
      kind: 'river',
      width: 16,
      geometry: 'linear',
      color: '#b24f91',
      points: [
        { x: 40, y: 80 },
        { x: 100, y: 80 },
        { x: 240, y: 80 },
      ],
    };
    expect(
      buildRiverEstuaryBand(river, project),
      'fixture crosses shoreline and ends in Sea',
    ).not.toBeNull();
    const actual = pathPaint(river, tinted, project),
      ink = pathPaint(river, 'parchment', project);
    expect(geometry(actual.doc)).toEqual(geometry(ink.doc));
    expect(
      [...actual.doc.querySelectorAll('path')].some(
        (p) => p.getAttribute('fill') === river.color,
      ),
    ).toBe(true);
    const gradients = [...actual.doc.querySelectorAll('linearGradient')];
    expect(gradients.length).toBeGreaterThan(0);
    expect(
      gradients.some(
        (g) =>
          g.querySelector('stop')?.getAttribute('stop-color') === river.color,
      ),
    ).toBe(true);
    expect(
      gradients.some(
        (g) =>
          g.querySelector('stop:last-child')?.getAttribute('stop-color') ===
          '#7d8f9c',
      ),
    ).toBe(true);
  });

  it('TH2 region swatches and inherited borders mute together without coupling independent RGB overrides', () => {
    for (const entry of REGION_COLOR_CATALOG) {
      const region: PlacedRegion = {
        kind: 'province',
        color: entry.id,
        borderStyle: 'dash-dot',
        fillOpacity: 37,
        borderWidth: 3,
        points: [
          { x: 10, y: 10 },
          { x: 200, y: 20 },
          { x: 180, y: 100 },
          { x: 15, y: 90 },
        ],
      };
      const base = regionPaint(region, tinted),
        colors = regionColors(base.doc);
      muted(colors.fill, entry.fill);
      const expectedBorder =
        '#' +
        rgb(colors.fill)
          .map((c, i) =>
            Math.round(0.35 * c + 0.65 * rgb('#3b2a1a')[i])
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      expect(colors.stroke).toBe(expectedBorder);
      for (const override of [
        { fillColor: '#1269c7' },
        { borderColor: '#e53572' },
        { fillColor: '#1269c7', borderColor: '#e53572' },
      ]) {
        const changed = regionPaint({ ...region, ...override }, tinted);
        expect(regionColors(changed.doc)).toEqual({
          fill: override.fillColor ?? colors.fill,
          stroke: override.borderColor ?? colors.stroke,
        });
        expect(geometry(changed.doc)).toEqual(geometry(base.doc));
      }
    }
  });

  it('TH2 straight and curved coloured labels mute only text and retain neutral presets halos banners and layout', () => {
    for (const entry of LABEL_COLOR_CATALOG) {
      for (const curve of [0, 45, -45]) {
        const label: PlacedLabel = {
          text: 'Northmere',
          x: 120,
          y: 60,
          size: 16,
          font: 'serif',
          bold: true,
          italic: false,
          color: entry.id,
          halo: true,
          letterSpacing: 1,
          curve,
        };
        const actual = record((ctx) =>
          drawLabel(ctx, label, undefined, tinted),
        );
        const ink = record((ctx) =>
          drawLabel(ctx, label, undefined, 'parchment'),
        );
        expect(geometry(actual.doc)).toEqual(geometry(ink.doc));
        const text = [...actual.doc.querySelectorAll('text')];
        const filled = text.filter(
          (t) => t.hasAttribute('fill') && t.getAttribute('fill') !== 'none',
        );
        expect(filled.length).toBeGreaterThan(0);
        for (const t of filled) {
          const color = t.getAttribute('fill')!;
          if (['red', 'blue', 'green'].includes(entry.id))
            muted(color, entry.fill);
          else expect(color).toBe(entry.fill);
        }
        const halos = text.filter(
          (t) =>
            t.hasAttribute('stroke') && t.getAttribute('stroke') !== 'none',
        );
        expect(halos.length).toBeGreaterThan(0);
        expect(
          halos.every((t) => t.getAttribute('stroke') === entry.halo),
        ).toBe(true);
        if (curve === 0) {
          const banner = { ...label, background: 'ribbon' as const };
          const tintedBanner = record((ctx) =>
            drawLabel(ctx, banner, undefined, tinted),
          );
          const inkBanner = record((ctx) =>
            drawLabel(ctx, banner, undefined, 'parchment'),
          );
          expect(
            tintedBanner.doc.querySelectorAll('path').length,
          ).toBeGreaterThan(0);
          expect(
            [...tintedBanner.doc.querySelectorAll('path')].map(
              (p) => p.outerHTML,
            ),
          ).toEqual(
            [...inkBanner.doc.querySelectorAll('path')].map((p) => p.outerHTML),
          );
        }
      }
    }
  });
});
