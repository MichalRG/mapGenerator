import type { PathCommand, SymbolArt, SymbolShape } from './symbol-art';
import type { SymbolKind } from './symbols';

export const MARKER_KINDS = [
  'dot',
  'big-dot',
  'ringed-dot',
  'double-ring',
  'star-circle',
  'square-dot',
] as const;

export function settlementMarkerArtworkHeight(kind: SymbolKind): number | undefined {
  switch (kind) {
    case 'dot': return DOT * 2;
    case 'big-dot': return BIG_DOT * 2;
    case 'ringed-dot': return OUTER_RING * 2 + STROKE;
    case 'double-ring': return OUTER_DOUBLE * 2 + STROKE;
    case 'star-circle': return CAPITAL * 2 + STROKE;
    case 'square-dot': return SQUARE_HALF * 2;
    default: return undefined;
  }
}

export function createSettlementMarkerArt(
  ink: string,
  lightFill: string,
): Readonly<Record<(typeof MARKER_KINDS)[number], SymbolArt>> {
  const disk = (radius: number): SymbolShape => ({
    path: circle(radius),
    fill: ink,
    stroke: null,
  });
  const ring = (radius: number): SymbolShape => ({
    path: circle(radius),
    fill: null,
    stroke: ink,
    width: STROKE,
  });
  return {
    dot: [disk(DOT)],
    'big-dot': [disk(BIG_DOT)],
    'ringed-dot': [disk(CORE), ring(OUTER_RING)],
    'double-ring': [ring(INNER_DOUBLE), ring(OUTER_DOUBLE)],
    'star-circle': [
      { ...ring(CAPITAL), fill: lightFill },
      {
        path: Array.from({ length: 10 }, (_, i): PathCommand => {
          const angle = -Math.PI / 2 + (i * Math.PI) / 5;
          const radius = i % 2 === 0 ? 7 : 3.25;
          return [
            i === 0 ? 'M' : 'L',
            32 + Math.cos(angle) * radius,
            32 + Math.sin(angle) * radius,
          ];
        }).concat([['Z']]),
        fill: ink,
        stroke: null,
      },
    ],
    'square-dot': [
      {
        path: [
          ['M', 32 - SQUARE_HALF, 32 - SQUARE_HALF],
          ['L', 32 + SQUARE_HALF, 32 - SQUARE_HALF],
          ['L', 32 + SQUARE_HALF, 32 + SQUARE_HALF],
          ['L', 32 - SQUARE_HALF, 32 + SQUARE_HALF],
          ['Z'],
        ],
        fill: ink,
        stroke: null,
      },
    ],
  };
}

/** Coordinates and edge tolerance are local map units relative to the marker centre.
 * Undefined identifies non-markers; false is a transparent part of a marker.
 */
export function markerContainsPoint(
  kind: string,
  x: number,
  y: number,
  tolerance: number,
): boolean | undefined {
  const radius = Math.hypot(x, y);
  switch (kind) {
    case 'dot':
      return radius <= DOT + tolerance;
    case 'big-dot':
      return radius <= BIG_DOT + tolerance;
    case 'ringed-dot':
      return (
        radius <= CORE + tolerance || onRing(radius, OUTER_RING, tolerance)
      );
    case 'double-ring':
      return (
        onRing(radius, INNER_DOUBLE, tolerance) ||
        onRing(radius, OUTER_DOUBLE, tolerance)
      );
    case 'star-circle':
      return radius <= CAPITAL + STROKE / 2 + tolerance;
    case 'square-dot':
      return (
        Math.abs(x) <= SQUARE_HALF + tolerance &&
        Math.abs(y) <= SQUARE_HALF + tolerance
      );
    default:
      return undefined;
  }
}

const STROKE = 1.5;
const DOT = 4.5;
const BIG_DOT = 7;
const CORE = 4;
const OUTER_RING = 8;
const INNER_DOUBLE = 5;
const OUTER_DOUBLE = 9.5;
const CAPITAL = 10.5;
const SQUARE_HALF = 5;

function onRing(
  radius: number,
  centreline: number,
  tolerance: number,
): boolean {
  return Math.abs(radius - centreline) <= STROKE / 2 + tolerance;
}

function circle(radius: number): PathCommand[] {
  const c = 32;
  const k = radius * 0.5522847498307936;
  return [
    ['M', c + radius, c],
    ['C', c + radius, c + k, c + k, c + radius, c, c + radius],
    ['C', c - k, c + radius, c - radius, c + k, c - radius, c],
    ['C', c - radius, c - k, c - k, c - radius, c, c - radius],
    ['C', c + k, c - radius, c + radius, c - k, c + radius, c],
    ['Z'],
  ];
}
