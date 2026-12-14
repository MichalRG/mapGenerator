/// <reference types="node" />
import { createHash } from 'node:crypto';
import type { SymbolShape } from './symbol-art';
import { isMonochromeSymbolKind, BEASTFOLK_KINDS, CREST_KINDS, FLAT_TREE_KINDS, FRUIT_TREE_KINDS, ISO_KINDS, PEOPLE_KINDS, PICTOGRAM_MARKER_KINDS, RESOURCE_KINDS, SKETCHED_ADDITION_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { symbolThumbnail, type SymbolThumbnailPath } from './symbol-render';
import { SYMBOL_CATALOG, SYMBOL_DESIGN_SIZE, symbolEntry } from './symbols';

type Point = readonly [number, number];
type FadingShape = SymbolShape & {
  readonly fade?: { readonly from: number; readonly to: number };
};
const mountainKinds = [
  'blended-peak',
  'blended-range',
  'foothills',
  'shaded-peak',
];
function contours(shape: SymbolShape): Point[][] {
  const paths: Point[][] = [];
  let current: Point[] = [];
  let previous: Point = [0, 0];
  for (const command of shape.path) {
    const start = previous;
    if (command[0] === 'M') {
      current = [[command[1], command[2]]];
      paths.push(current);
      previous = current[0];
    } else if (command[0] === 'L') {
      previous = [command[1], command[2]];
      current.push(previous);
    } else if (command[0] === 'Q' || command[0] === 'C') {
      for (let i = 1; i <= SYMBOL_DESIGN_SIZE; i++) {
        const t = i / SYMBOL_DESIGN_SIZE,
          u = 1 - t;
        previous =
          command[0] === 'Q'
            ? [
                u * u * start[0] + 2 * u * t * command[1] + t * t * command[3],
                u * u * start[1] + 2 * u * t * command[2] + t * t * command[4],
              ]
            : [
                u ** 3 * start[0] +
                  3 * u * u * t * command[1] +
                  3 * u * t * t * command[3] +
                  t ** 3 * command[5],
                u ** 3 * start[1] +
                  3 * u * u * t * command[2] +
                  3 * u * t * t * command[4] +
                  t ** 3 * command[6],
              ];
        current.push(previous);
      }
    } else if (command[0] === 'Z') current.push(current[0]);
  }
  return paths;
}
function inside(paths: Point[][], x: number, y: number): boolean {
  let winding = 0;
  for (const points of paths) {
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      const side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1]);
      if (a[1] <= y && b[1] > y && side > 0) winding++;
      if (a[1] > y && b[1] <= y && side < 0) winding--;
    }
  }
  return winding !== 0;
}

describe('S8 mountain body and ink coverage', () => {
  it('S8 existing mountain IDs labels palette order and design coordinates remain compatible', () => {
    const category = SYMBOL_CATEGORIES.find((entry) => entry.id === 'mountains');
    expect(category).toBeDefined();
    expect(category!.kinds.map((kind) => {
      const entry = symbolEntry(kind);
      expect(entry, `registered Mountains choice ${kind}`).toBeDefined();
      return [entry!.kind, entry!.label];
    })).toEqual([
      ['mountain', 'Mountain'],
      ['mountain-range', 'Mountain range'],
      ['mountain-trio', 'Mountain trio'],
      ['snowy-peak', 'Snowy peak'],
      ['ice-mountains', 'Ice Mountains'],
      ['rock-mountains', 'Rock Mountains'],
      ['hill', 'Hill'],
      ['blended-peak', 'Blended peak'],
      ['blended-range', 'Blended range'],
      ['foothills', 'Foothills'],
      ['shaded-peak', 'Shaded peak'],
      ['sketched-peak', 'Sketched peak'],
      ['sketched-range', 'Sketched range'],
      ['sketched-ridge', 'Sketched ridge'],
      ['hill-pair', 'Hill pair'],
      ['hill-range', 'Hill range'],
      ['desert-hill', 'Desert hill'],
      ['dune', 'Dune'],
      ['dune-pair', 'Dune pair'],
      ['dune-field', 'Dune field'],
      ['mountain-hills', 'Mountains and hills'],
      ['mountain-dunes', 'Mountains and dunes'],
      ['iso-peak', '3D peak'],
      ['iso-peak-outlined', '3D peak (outlined)'],
      ['iso-snowy-peak', '3D snowy peak'],
      ['iso-snowy-peak-outlined', '3D snowy peak (outlined)'],
      ['iso-range', '3D mountain range'],
      ['iso-range-outlined', '3D mountain range (outlined)'],
      ['iso-hill', '3D hill'],
      ['iso-hill-outlined', '3D hill (outlined)'],
      ['iso-foothills', '3D foothills'],
      ['iso-foothills-outlined', '3D foothills (outlined)'],
      ['iso-snowy-hill', '3D snowy hill'],
      ['iso-snowy-foothills', '3D snowy foothills'],
    ]);
    expect(SYMBOL_DESIGN_SIZE).toBe(64);
    for (const kind of mountainKinds) {
      const entry = symbolEntry(kind)!;
      expect(symbolThumbnail(entry).length).toBeGreaterThan(0);
      const points = entry.art.flatMap((shape) => contours(shape).flat());
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(SYMBOL_DESIGN_SIZE);
      }
    }
  });

  it('S8 all four mountain bodies blend continuously with translucent faces and progressively faint short slope ink', () => {
    const silhouettes = new Set<string>();
    for (const kind of mountainKinds) {
      const art: readonly FadingShape[] = symbolEntry(kind)!.art;
      const fills = art
        .filter((shape) => shape.fill !== null)
        .map((shape) => ({ shape, paths: contours(shape) }));
      expect(
        fills.length,
        `${kind} has filled terrain-visible faces`,
      ).toBeGreaterThan(0);
      silhouettes.add(JSON.stringify(fills.map(({ paths }) => paths)));
      const ys = fills.flatMap(({ paths }) =>
        paths.flat().map((point) => point[1]),
      );
      const top = Math.min(...ys),
        bottom = Math.max(...ys),
        height = bottom - top;
      const coverage = (x: number, y: number) => {
        let alpha = 0;
        for (const { shape, paths } of fills) {
          if (!inside(paths, x, y)) continue;
          const fade = shape.fade;
          const opacity =
            (shape.opacity ?? 1) *
            (fade
              ? 1 -
                Math.max(
                  0,
                  Math.min(1, (y - fade.from) / (fade.to - fade.from)),
                )
              : 1);
          alpha = opacity + alpha * (1 - opacity);
        }
        return alpha;
      };
      const row = (fraction: number) => {
        const y = top + height * fraction;
        return Array.from({ length: SYMBOL_DESIGN_SIZE * 2 }, (_, i) =>
          coverage((i + 0.5) / 2, y),
        ).filter((alpha) => alpha > 0);
      };
      const body = row(0.4);
      expect(
        body.length,
        `${kind} has broad faces above the fade`,
      ).toBeGreaterThan(SYMBOL_DESIGN_SIZE / 8);
      for (const alpha of body) {
        expect(
          alpha,
          `${kind} terrain shows through both faces, including overlaps`,
        ).toBeGreaterThanOrEqual(0.8);
        expect(alpha).toBeLessThanOrEqual(0.9);
      }
      const fades = fills.flatMap(({ shape }) =>
        shape.fade ? [shape.fade] : [],
      );
      expect(
        fades.length,
        `${kind} has a continuous faded base`,
      ).toBeGreaterThan(0);
      for (const fade of fades) {
        expect(fade!.to).toBeGreaterThan(fade!.from);
        expect((fade!.to - fade!.from) / height).toBeGreaterThanOrEqual(0.3);
        expect((fade!.to - fade!.from) / height).toBeLessThanOrEqual(0.5);
        expect(Math.abs(fade!.to - bottom)).toBeLessThanOrEqual(height * 0.08);
      }
      const lower = [0.75, 0.8, 0.85, 0.9, 0.95, 0.995].map((fraction) =>
        Math.max(0, ...row(fraction)),
      );
      expect(lower[0]).toBeGreaterThan(0.3);
      expect(lower.at(-1)!).toBeLessThan(0.04);
      for (let i = 1; i < lower.length; i++) {
        expect(lower[i]).toBeLessThan(lower[i - 1]);
        expect(
          lower[i - 1] - lower[i],
          `${kind} has no sudden base opacity step`,
        ).toBeLessThan(0.2);
      }
      let previous = Math.max(0, ...row(0.55));
      for (let fraction = 0.56; fraction < 0.995; fraction += 0.01) {
        const next = Math.max(0, ...row(fraction));
        expect(
          Math.abs(next - previous),
          `${kind} dense probes detect bands between coarse samples`,
        ).toBeLessThan(0.04);
        previous = next;
      }
      const marks = art
        .filter((shape) => shape.stroke !== null)
        .flatMap((shape) =>
          contours(shape).map((points) => ({
            points,
            alpha: shape.opacity ?? 1,
            length: points
              .slice(1)
              .reduce(
                (sum, point, i) =>
                  sum +
                  Math.hypot(point[0] - points[i][0], point[1] - points[i][1]),
                0,
              ),
            y: points.reduce((sum, point) => sum + point[1], 0) / points.length,
          })),
        );
      expect(
        marks.some((mark) => mark.alpha >= 0.7 && mark.y < top + height * 0.6),
        `${kind} upper ink remains readable`,
      ).toBe(true);
      const short = marks.filter(
        (mark) => mark.length > 0 && mark.length < SYMBOL_DESIGN_SIZE / 4,
      );
      const down = short.filter((mark) => mark.y > top + height * 0.65);
      expect(
        short.some((mark) => mark.y < top + height * 0.65),
        `${kind} has short upper slope hatching`,
      ).toBe(true);
      expect(down.some((mark) => mark.alpha > 0 && mark.alpha < 0.7)).toBe(
        true,
      );
      const lowest = [...down].sort((a, b) => a.y - b.y);
      expect(lowest.at(-1)!.alpha).toBeLessThan(lowest[0].alpha);
      for (const mark of marks.filter((mark) => mark.y > top + height * 0.8)) {
        const xs = mark.points.map((point) => point[0]),
          ys = mark.points.map((point) => point[1]);
        expect(
          Math.max(...xs) - Math.min(...xs) > SYMBOL_DESIGN_SIZE / 3 &&
            Math.max(...ys) - Math.min(...ys) < height * 0.02,
          `${kind} has no long flat lower ink baseline`,
        ).toBe(false);
      }
    }
    expect(silhouettes.size).toBe(mountainKinds.length);
  });

  it('Snowy peak has a shaped lower edge without an ink baseline', () => {
    const art = symbolEntry('snowy-peak')!.art;
    expect(art.some((shape) => !shape.stroke && shape.fill && shape.path.some(
      (command) => command[0] === 'Q' && command[4] >= 55,
    ))).toBe(true);
    for (const shape of art.filter((item) => item.stroke)) {
      for (const points of contours(shape)) {
        expect(points.some(([x, y], i) => {
          const next = points[i + 1];
          return next && y >= 54 && next[1] >= 54 && Math.abs(next[1] - y) < 1 && Math.abs(next[0] - x) > 10;
        })).toBe(false);
      }
    }
  });

  it('S8 non-blended catalogue artwork retains its vector paint contract with the revised snowy peak', () => {
    const thumbnails = SYMBOL_CATALOG.filter(
      (entry) => !isMonochromeSymbolKind(entry.kind) && !['stone-cottages', 'round-walled-town', 'stone-watchtower', 'ice-mountains', 'rock-mountains', 'sea-waves', 'crater', 'hill-pair', 'hill-range', 'desert-hill', 'dune', 'dune-pair', 'dune-field', 'mountain-hills', 'mountain-dunes'].includes(entry.kind) && entry.kind !== 'fog' && !mountainKinds.includes(entry.kind) &&
        !['deer', 'wolf', 'brown-bear', 'polar-bear', 'camel', 'beaver', 'flying-dragon', 'griffin', 'eagle', 'sea-serpent'].includes(entry.kind) &&
        !SKETCHED_ADDITION_KINDS.includes(entry.kind) &&
        !ISO_KINDS.includes(entry.kind) &&
        !PICTOGRAM_MARKER_KINDS.includes(entry.kind) &&
        !PEOPLE_KINDS.includes(entry.kind) &&
        !BEASTFOLK_KINDS.includes(entry.kind) &&
        !FRUIT_TREE_KINDS.includes(entry.kind) &&
        !FLAT_TREE_KINDS.includes(entry.kind) &&
        !RESOURCE_KINDS.includes(entry.kind) &&
        !CREST_KINDS.includes(entry.kind),
    ).map((entry) => [
      entry.kind,
      symbolThumbnail(entry).map((path) => [
        (path.d.match(/[MLQCZ]|[-+]?(?:\d*\.?\d+)(?:e[-+]?\d+)?/gi) ?? []).map(
          (token) =>
            /^[MLQCZ]$/i.test(token) ? token.toUpperCase() : Number(token),
        ),
        path.fill.toLowerCase(),
        path.stroke.toLowerCase(),
        path.width,
        path.opacity ?? 1,
        (path as SymbolThumbnailPath & { fade?: { from: number; to: number } })
          .fade ?? null,
      ]),
    ]);
    // Captured from a8ddc5462c8bffbc1d17fd2d0ced064e897904fe, excluding the four S8 designs and Fog.
    expect(
      createHash('sha256').update(JSON.stringify(thumbnails)).digest('hex'),
    ).toBe('1f72b4373b123ed644a7aead23fd16f216a1106904ae1b7808a311382963ba8f');
  });
});
