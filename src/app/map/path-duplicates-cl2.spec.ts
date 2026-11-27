import type { Point } from './coordinates';
import {
  hitTestPath,
  pathSegments,
  samplePath,
  samplePlacedPath,
} from './path-geometry';
import {
  PATH_KINDS,
  PATH_LINE_STYLES,
  PATH_HIT_TOLERANCE_PX,
  type PlacedPath,
} from './paths';

const controls: Point[] = [
  { x: 100, y: 100 },
  { x: 800, y: 100 },
  { x: 800, y: 800 },
  { x: 100, y: 800 },
];
const repeated = [
  controls[0],
  controls[1],
  controls[1],
  controls[2],
  controls[3],
];

function cubicAtHalf(points: readonly Point[]): Point {
  const segment = pathSegments(points)[1];
  return {
    x:
      (segment.from.x + 3 * segment.c1.x + 3 * segment.c2.x + segment.to.x) / 8,
    y:
      (segment.from.y + 3 * segment.c1.y + 3 * segment.c2.y + segment.to.y) / 8,
  };
}

describe('CL2 duplicate path geometry', () => {
  it('CL2 duplicate and collapsed paths have equal hits across zoom geometry kind and styles', () => {
    const rendered = cubicAtHalf(controls),
      displaced = cubicAtHalf(repeated);
    const probes = [
      rendered,
      displaced,
      { x: 450, y: 100 },
      { x: 450, y: 800 },
      controls[0],
      { x: 1000, y: 450 },
      { x: 450, y: 450 },
    ];
    for (const kind of PATH_KINDS) {
      for (const geometry of [undefined, 'linear'] as const) {
        for (const lineStyle of kind === 'river'
          ? [undefined]
          : [undefined, ...PATH_LINE_STYLES]) {
          const collapsed: PlacedPath = {
            kind,
            width: 1,
            points: structuredClone(controls),
            ...(geometry ? { geometry } : {}),
            ...(lineStyle ? { lineStyle } : {}),
          };
          const duplicate = { ...collapsed, points: structuredClone(repeated) };
          const before = structuredClone(duplicate);
          for (const scale of [0.5, 1, 2]) {
            if (geometry !== 'linear') {
              expect(
                hitTestPath([collapsed], rendered, scale),
                'collapsed rendered reach is selectable',
              ).toBe(0);
              expect(
                hitTestPath([collapsed], displaced, scale),
                'old displaced curve is outside tolerance',
              ).toBe(-1);
            }
            for (const point of probes)
              expect(
                hitTestPath([duplicate], point, scale),
                `${kind} ${geometry ?? 'smooth'} ${lineStyle ?? 'omitted'} at ${scale}: ${JSON.stringify(point)}`,
              ).toBe(hitTestPath([collapsed], point, scale));
          }
          expect(duplicate).toEqual(before);
        }
      }
    }
  });

  it('CL2 selection centrelines collapse only consecutive duplicates without changing saved controls', () => {
    for (const kind of ['road', 'sea-route'] as const) {
      const path: PlacedPath = {
        kind,
        width: 1,
        points: structuredClone(repeated),
      };
      const before = structuredClone(path);
      expect(samplePlacedPath(path)).toEqual(
        samplePlacedPath({ ...path, points: controls }),
      );
      expect(samplePlacedPath({ ...path, geometry: 'linear' })).toEqual(
        controls,
      );
      const revisits = [...controls, controls[0], controls[1]];
      expect(samplePlacedPath({ ...path, points: revisits })).toEqual(
        samplePath(revisits),
      );
      expect(
        samplePlacedPath({ ...path, geometry: 'linear', points: revisits }),
      ).toEqual(revisits);
      expect(path).toEqual(before);
    }
  });

  it('CL2 fully coincident paths retain point fallback without any extraneous reach', () => {
    for (const kind of PATH_KINDS) {
      for (const geometry of [undefined, 'linear'] as const) {
        const point = controls[0];
        const path: PlacedPath = {
          kind,
          width: 1,
          points: [point, point, point],
          ...(geometry ? { geometry } : {}),
        };
        for (const scale of [0.5, 1, 2]) {
          const tolerance =
            PATH_HIT_TOLERANCE_PX / scale +
            (kind === 'river' ? 0 : path.width / 2);
          expect(
            hitTestPath(
              [path],
              { x: point.x + tolerance - 0.01, y: point.y },
              scale,
            ),
          ).toBe(0);
          expect(
            hitTestPath(
              [path],
              { x: point.x + tolerance + 0.01, y: point.y },
              scale,
            ),
          ).toBe(-1);
          expect(hitTestPath([path], cubicAtHalf(controls), scale)).toBe(-1);
        }
      }
    }
  });
});
