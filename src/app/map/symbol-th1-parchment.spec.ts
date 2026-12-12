/// <reference types="node" />
import { createHash } from 'node:crypto';
import { isMonochromeSymbolKind, BEASTFOLK_KINDS, CREST_KINDS, FLAT_TREE_KINDS, FRUIT_TREE_KINDS, ISO_KINDS, PEOPLE_KINDS, PICTOGRAM_MARKER_KINDS, RESOURCE_KINDS, SKETCHED_ADDITION_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { MARKER_KINDS } from './settlement-markers';
import { drawSymbol } from './symbol-render';
import {
  SYMBOL_CATALOG,
  SYMBOL_DESIGN_SIZE,
  type PlacedSymbol,
} from './symbols';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';
import type { MapTheme } from './themes';

const centre = SYMBOL_DESIGN_SIZE / 2;
const placed = (kind: PlacedSymbol['kind']): PlacedSymbol => ({
  kind,
  x: centre,
  y: centre,
  scale: 1,
});
function render(symbol: PlacedSymbol, theme: MapTheme = 'parchment') {
  const writer = new SvgDocumentWriter(512, 512, 'TH1');
  const ctx = new SvgRecordingContext(
    writer,
    () => null,
    () => null,
  );
  ctx.globalAlpha = 0.6;
  drawSymbol(ctx, symbol, theme);
  expect(ctx.globalAlpha, 'symbol paint restores incoming alpha').toBe(0.6);
  const text = writer.finish().join('');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return { text, doc, paths: [...doc.querySelectorAll('path')] };
}
function rgb(color: string): number[] {
  if (/^#[0-9a-f]{6}$/i.test(color))
    return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const values = /^rgba?\(([^)]+)\)$/.exec(color)?.[1].split(',').map(Number);
  if (!values || values.length < 3)
    throw new Error(`Unsupported TH1 paint ${color}`);
  return values.slice(0, 3);
}
function sepia(color: string, context: string): void {
  const [r, g, b] = rgb(color);
  expect(
    [r, g, b].every((v) => Number.isFinite(v) && v >= 0 && v <= 255),
    context,
  ).toBe(true);
  expect(
    r >= g && g > b,
    `${context}: brown ink or tan paper, not grey or colour (${color})`,
  ).toBe(true);
  expect(r - b, `${context}: no saturated orange`).toBeLessThan(112);
  expect(
    r - g,
    `${context}: brown rather than saturated red`,
  ).toBeLessThanOrEqual(2 * (g - b) + 12);
}
function paints(doc: Document): string[] {
  return [...doc.querySelectorAll('path')].flatMap((path) =>
    ['fill', 'stroke'].flatMap((role) => {
      const value = path.getAttribute(role);
      if (!value || value === 'none') return [];
      if (!value.startsWith('url(')) return [value];
      const id = /^url\(#([^)]+)\)$/.exec(value)?.[1];
      const gradient = id ? doc.getElementById(id) : null;
      expect(gradient, 'every symbol gradient resolves').not.toBeNull();
      const stops = [...gradient!.querySelectorAll('stop')];
      expect(stops.length).toBeGreaterThan(1);
      return stops.map((stop) => stop.getAttribute('stop-color')!);
    }),
  );
}
function profile(doc: Document): unknown[] {
  return [
    ...doc.querySelectorAll('path, linearGradient, radialGradient, stop'),
  ].map((element) => [
    element.localName,
    [...element.attributes]
      .filter(
        (attr) => !['fill', 'stroke', 'stop-color', 'id'].includes(attr.name),
      )
      .map((attr) => [attr.name, attr.value]),
  ]);
}
function shortStrokes(paths: Element[]): { x: number; y: number }[] {
  const segments: { x: number; y: number }[] = [];
  for (const path of paths) {
    if (!path.getAttribute('stroke') || path.getAttribute('stroke') === 'none')
      continue;
    const commands =
      (path.getAttribute('d') ?? '').match(/[MLQCZ][^MLQCZ]*/g) ?? [];
    let start: number[] | undefined;
    for (const command of commands) {
      const values = command
        .slice(1)
        .trim()
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      if (['L', 'Q', 'C'].includes(command[0]) && start) {
        let length = 0,
          prior = start;
        for (let i = 0; i < values.length; i += 2) {
          length += Math.hypot(values[i] - prior[0], values[i + 1] - prior[1]);
          prior = values.slice(i, i + 2);
        }
        const end = values.slice(-2);
        if (
          length >= SYMBOL_DESIGN_SIZE / 40 &&
          length <= SYMBOL_DESIGN_SIZE / 5
        )
          segments.push({
            x: (start[0] + end[0]) / 2,
            y: (start[1] + end[1]) / 2,
          });
      }
      start = ['M', 'L', 'Q', 'C'].includes(command[0])
        ? values.slice(-2)
        : undefined;
    }
  }
  return segments;
}
function lightSurfaces(paths: Element[]): Element[] {
  return paths.filter((path) => {
    const fill = path.getAttribute('fill');
    if (fill === 'none' && (path.getAttribute('d') ?? '').includes('Z')) {
      const coordinates = (path.getAttribute('d') ?? '')
        .match(/-?\d+(?:\.\d+)?/g)!
        .map(Number);
      const xs = coordinates.filter((_value, i) => i % 2 === 0);
      const ys = coordinates.filter((_value, i) => i % 2 !== 0);
      return (
        Math.max(...xs) - Math.min(...xs) > SYMBOL_DESIGN_SIZE / 5 &&
        Math.max(...ys) - Math.min(...ys) > SYMBOL_DESIGN_SIZE / 5
      );
    }
    return (
      fill && fill !== 'none' && !fill.startsWith('url(') && rgb(fill)[0] > 180
    );
  });
}

describe('TH1 placed Parchment ink', () => {
  it('TH1 Parchment uses sepia paper and ink for themed built-ins', () => {
    // Resources and crests are in no category; they are drawn in Parchment ink too.
    const roster = [...SYMBOL_CATEGORIES.flatMap((category) => [...category.kinds]), ...RESOURCE_KINDS, ...CREST_KINDS];
    expect(new Set(roster)).toEqual(
      new Set(SYMBOL_CATALOG.map((entry) => entry.kind)),
    );
    for (const kind of roster) {
      const { doc, paths } = render(placed(kind));
      expect(paths.length, kind).toBeGreaterThan(0);
      const colors = paints(doc);
      expect(colors.length, kind).toBeGreaterThan(0);
      if (!isMonochromeSymbolKind(kind)) colors.forEach((color) => sepia(color, kind));
    }
    const cave = render(placed('cave'));
    const fills = cave.paths
      .map((path) => path.getAttribute('fill'))
      .filter((fill): fill is string => !!fill && fill !== 'none');
    expect(
      fills.some((fill) => rgb(fill)[0] < 100),
      'cave opening remains dark',
    ).toBe(true);
    expect(
      fills.some((fill) => rgb(fill)[0] > 180),
      'cave face remains distinguishable',
    ).toBe(true);
    for (const kind of MARKER_KINDS) {
      const original = render(placed(kind), 'coloured');
      const themed = render(placed(kind));
      expect(
        profile(themed.doc),
        `${kind}: marker footprint and alpha`,
      ).toEqual(profile(original.doc));
      for (const path of themed.paths) {
        const stroke = path.getAttribute('stroke');
        if (stroke && stroke !== 'none') expect(stroke).toBe('#3b2a1a');
      }
    }
  });

  it('TH1 trees have light outlined foliage and directional short ink hatching with readable grouped trunks', () => {
    for (const kind of [
      'conifer',
      'deciduous',
      'conifer-group',
      'deciduous-group',
      'jungle-tree',
      'palm-tree',
    ] as const) {
      const { paths } = render(placed(kind));
      const surfaces = lightSurfaces(paths);
      expect(surfaces.length, `${kind}: paper foliage`).toBeGreaterThan(0);
      expect(
        surfaces.some((path) => {
          const stroke = path.getAttribute('stroke');
          return stroke && stroke !== 'none' && rgb(stroke)[0] < 120;
        }),
        `${kind}: dark foliage outline`,
      ).toBe(true);
      const canopyBottom =
        kind === 'palm-tree' ? centre : SYMBOL_DESIGN_SIZE * 0.8;
      const hatches = shortStrokes(paths).filter((p) => p.y < canopyBottom);
      const old = shortStrokes(render(placed(kind), 'coloured').paths);
      expect(
        hatches.some(
          (p) => !old.some((prior) => prior.x === p.x && prior.y === p.y),
        ),
        `${kind}: adds foliage hatching, not recolouring alone`,
      ).toBe(true);
      if (!kind.endsWith('-group')) {
        const right = hatches.filter((p) => p.x > centre);
        const left = hatches.filter((p) => p.x < centre);
        expect(
          Math.max(right.length, left.length),
          `${kind}: hatching concentrated on one flank`,
        ).toBeGreaterThan(Math.min(right.length, left.length));
      } else {
        expect(
          hatches.some((p) => p.x < centre),
          `${kind}: rear left tree hatch`,
        ).toBe(true);
        expect(
          hatches.some((p) => p.x > centre),
          `${kind}: right or foreground hatch`,
        ).toBe(true);
        expect(
          surfaces.filter((path) => path.getAttribute('stroke') !== 'none')
            .length,
          `${kind}: individually outlined overlapping trees`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
    const dead = render(placed('dead-tree'));
    const legacy = render(placed('dead-tree'), 'coloured');
    expect(
      dead.paths.map((path) => path.getAttribute('d')),
      'leafless branch linework',
    ).toEqual(legacy.paths.map((path) => path.getAttribute('d')));
    expect(
      dead.paths.some((path) => {
        const stroke = path.getAttribute('stroke');
        return stroke && stroke !== 'none' && rgb(stroke)[0] < 120;
      }),
    ).toBe(true);
  });

  it('TH1 every mountain has a light face dark crest and shadow hatches while blended bases stay open and faded', () => {
    const category = SYMBOL_CATEGORIES.find(
      (entry) => entry.id === 'mountains',
    )!;
    for (const kind of category.kinds) {
      const { paths, doc } = render(placed(kind));
      const gradients = [...doc.querySelectorAll('linearGradient')];
      expect(
        lightSurfaces(paths).length +
          gradients.filter(
            (gradient) =>
              rgb(
                gradient.querySelector('stop')!.getAttribute('stop-color')!,
              )[0] > 180,
          ).length,
        `${kind}: light mountain face`,
      ).toBeGreaterThan(0);
      const strokes = paths.filter(
        (path) =>
          path.getAttribute('stroke') && path.getAttribute('stroke') !== 'none',
      );
      expect(
        strokes.some((path) => rgb(path.getAttribute('stroke')!)[0] < 120),
        `${kind}: ink crest`,
      ).toBe(true);
      const hatches = shortStrokes(strokes).filter(
        (p) =>
          p.x > 0 &&
          p.x < SYMBOL_DESIGN_SIZE &&
          p.y < SYMBOL_DESIGN_SIZE * 0.86,
      );
      expect(
        hatches.length,
        `${kind}: shadow flank strokes, not recolouring alone`,
      ).toBeGreaterThanOrEqual(2);
      if (
        ![
          'blended-peak',
          'blended-range',
          'foothills',
          'shaded-peak',
          // The sketched mountains draw their own shadow hatching in every theme.
          ...SKETCHED_ADDITION_KINDS,
          // The 3D mountains shade by tone and translucent ink in every theme, like the other 3D symbols.
          ...ISO_KINDS,
        ].includes(kind)
      ) {
        const old = shortStrokes(render(placed(kind), 'coloured').paths);
        expect(
          hatches.some(
            (p) => !old.some((prior) => prior.x === p.x && prior.y === p.y),
          ),
          `${kind}: adds shadow hatching rather than just recolouring`,
        ).toBe(true);
      }
      if (
        ['ice-mountains', 'rock-mountains', 'blended-peak', 'blended-range', 'foothills', 'shaded-peak'].includes(
          kind,
        )
      ) {
        expect(gradients.length, `${kind}: actual base fade`).toBeGreaterThan(
          0,
        );
        for (const gradient of gradients) {
          const stops = [...gradient.querySelectorAll('stop')];
          expect(
            stops.map((stop) => Number(stop.getAttribute('offset'))),
          ).toEqual([0, 1]);
          expect(Number(stops[0].getAttribute('stop-opacity') ?? 1)).toBe(1);
          expect(Number(stops.at(-1)!.getAttribute('stop-opacity'))).toBe(0);
          expect(Number(gradient.getAttribute('y2'))).toBeGreaterThan(
            Number(gradient.getAttribute('y1')),
          );
        }
        for (const path of strokes) {
          const coords = (path.getAttribute('d') ?? '')
            .match(/-?\d+(?:\.\d+)?/g)!
            .map(Number);
          const ys = coords.filter((_value, index) => index % 2);
          if (ys.some((y) => y > SYMBOL_DESIGN_SIZE * 0.82))
            expect(
              Number(path.getAttribute('opacity') ?? 1),
              `${kind}: no hard base outline`,
            ).toBeLessThan(0.6);
        }
      }
    }
  });

  it('TH1 Fog keeps feathered transparent overlap without acquiring ink outlines', () => {
    const { paths, doc } = render(placed('fog'));
    expect(paths.length).toBeGreaterThan(1);
    let transmission = 1;
    for (const path of paths) {
      expect(path.getAttribute('stroke') ?? 'none').toBe('none');
      const id = /^url\(#([^)]+)\)$/.exec(path.getAttribute('fill') ?? '')?.[1];
      const gradient = id ? doc.getElementById(id) : null;
      expect(gradient?.localName).toBe('radialGradient');
      const stops = [...gradient!.querySelectorAll('stop')];
      const alphas = stops.map((stop) =>
        Number(stop.getAttribute('stop-opacity') ?? 1),
      );
      expect(alphas[0]).toBeGreaterThan(0);
      expect(alphas.at(-1)).toBe(0);
      expect(alphas.slice(1).every((alpha, i) => alpha <= alphas[i])).toBe(
        true,
      );
      const opacity = Number(path.getAttribute('opacity') ?? 1);
      expect(opacity).toBeGreaterThan(0);
      expect(opacity).toBeLessThan(0.6);
      transmission *= 1 - opacity * alphas[0];
    }
    expect(
      transmission,
      'even overlapping centres transmit underlying contrast',
    ).toBeGreaterThan(0);
    expect(transmission).toBeLessThan(1);
  });

  it('TH1 signed shade changes sepia tone for filled faded and stroke-only art without changing geometry or opacity', () => {
    for (const kind of [
      'conifer',
      'blended-peak',
      'fog',
      'double-ring',
    ] as const) {
      const base = placed(kind);
      const neutral = render(base);
      expect(render({ ...base, shade: 0 }).text).toBe(neutral.text);
      const colors = paints(neutral.doc);
      expect(colors.length).toBeGreaterThan(0);
      for (const shade of [-1, -0.37, 0.61, 1]) {
        const changed = render({ ...base, shade });
        expect(profile(changed.doc)).toEqual(profile(neutral.doc));
        const actual = paints(changed.doc);
        expect(actual).toHaveLength(colors.length);
        let visibleChange = false;
        actual.forEach((color, i) => {
          sepia(color, `${kind} shade ${shade}`);
          const before = rgb(colors[i]),
            after = rgb(color);
          after.forEach((channel, j) => {
            if (shade < 0)
              expect(channel).toBeLessThanOrEqual(before[j] + 0.001);
            else expect(channel).toBeGreaterThanOrEqual(before[j] - 0.001);
            if (Math.abs(channel - before[j]) > 1) visibleChange = true;
          });
        });
        expect(visibleChange, `${kind}: signed shade is visible`).toBe(true);
      }
    }
  });

  it('TH1 Coloured and Monochrome keep fixed transformed paint traces with the revised snowy peak', () => {
    const traces: string[] = [];
    for (const theme of ['coloured', 'monochrome'] as const)
      for (const entry of SYMBOL_CATALOG.filter((item) => !isMonochromeSymbolKind(item.kind) && !['stone-cottages', 'round-walled-town', 'stone-watchtower', 'ice-mountains', 'rock-mountains', 'sea-waves', 'crater', 'hill-pair', 'hill-range', 'desert-hill', 'dune', 'dune-pair', 'dune-field', 'mountain-hills', 'mountain-dunes'].includes(item.kind) && !FLAT_TREE_KINDS.includes(item.kind) && !SKETCHED_ADDITION_KINDS.includes(item.kind) && !ISO_KINDS.includes(item.kind) && !PICTOGRAM_MARKER_KINDS.includes(item.kind) && !PEOPLE_KINDS.includes(item.kind) && !BEASTFOLK_KINDS.includes(item.kind) && !FRUIT_TREE_KINDS.includes(item.kind) && !RESOURCE_KINDS.includes(item.kind) && !CREST_KINDS.includes(item.kind)))
        for (const shade of [-0.37, 0, 0.61])
          traces.push(
            render(
              {
                ...placed(entry.kind),
                x: 200.25,
                y: 180.5,
                scale: 1.35,
                rotation: 37,
                mirror: true,
                shade,
              },
              theme,
            ).text,
          );
    expect(
      createHash('sha256').update(JSON.stringify(traces)).digest('hex'),
    ).toBe('bfa6d78c11d194f5ca13599a77db0ab0431d4e7f795503f9060f7bb76e019c55');
  });
});
