import type { CoastContour } from './coastline';

/**
 * Shading-only lines for the inner coast shading (P1 DEBT D4). The outline contours of
 * buildCoastline (marching squares plus two Chaikin passes) still carry cell-period waves on
 * diagonal and curved coasts; a wide stroke of such a contour turns those waves into cusps on its
 * inland edge. The shading strokes therefore follow these lines instead: each outline contour
 * resampled at a uniform spacing, low-pass smoothed with a few moving-average passes and kept within
 * SHADING_MAX_SHIFT of the resampled outline. The outline itself is unchanged.
 *
 * Pure TypeScript (no DOM, Angular, Konva, Path2D or Image), no module state, no recursion.
 */

/** Resampling spacing along the outline, in map units. */
export const SHADING_LINE_SPACING = 2;
/** Half-width of the moving-average window, in samples. */
export const SHADING_SMOOTHING_RADIUS = 2;
export const SHADING_SMOOTHING_PASSES = 3;
/** The largest distance of a smoothed point from its resampled outline point, in map units. */
export const SHADING_MAX_SHIFT = 1.5;
/** Contours with fewer vertices are used as they are (one- and two-cell islands and lakes). */
export const SHADING_MIN_POINTS = 32;
/** The smallest number of samples of a resampled closed line. */
export const SHADING_MIN_RING_POINTS = 8;

export interface PaperShadingLines {
  /** One line per outline contour, in the same order and with the same closed flag. */
  readonly shadingLines: readonly CoastContour[];
}

/**
 * The shading lines of the outline contours: one per contour, same order and closed flag. Short,
 * degenerate or non-finite contours are returned as they are (the same object). Open lines keep their
 * endpoints exactly, so they still end on the map frame. Every point is a convex combination of
 * outline points, so the lines stay inside the map. The input is never modified.
 */
export function buildShadingLines(contours: readonly CoastContour[]): CoastContour[] {
  const out: CoastContour[] = [];
  if (!contours) return out;
  for (const contour of contours) out.push(shadingLine(contour));
  return out;
}

function shadingLine(contour: CoastContour): CoastContour {
  const points = contour?.points;
  if (!points || points.length < 4 || points.length / 2 < SHADING_MIN_POINTS) return contour;
  const closed = contour.closed;
  const resampled = resample(points, closed);
  if (!resampled) return contour;
  const smoothed = smooth(resampled, closed);
  limitShift(smoothed, resampled);
  return { closed, points: smoothed };
}

/** Uniform arc-length samples, or null for a zero-length or non-finite contour. */
function resample(points: Float64Array, closed: boolean): Float64Array | null {
  const count = Math.floor(points.length / 2);
  const segments = closed ? count : count - 1;
  const cumulative = new Float64Array(segments + 1);
  let length = 0;
  for (let s = 0; s < segments; s++) {
    const a = 2 * s;
    const b = 2 * ((s + 1) % count);
    const dx = points[b] - points[a];
    const dy = points[b + 1] - points[a + 1];
    length += Math.sqrt(dx * dx + dy * dy);
    cumulative[s + 1] = length;
  }
  if (!Number.isFinite(length) || length <= 0) return null;

  const samples = closed
    ? Math.max(SHADING_MIN_RING_POINTS, Math.round(length / SHADING_LINE_SPACING))
    : Math.max(1, Math.round(length / SHADING_LINE_SPACING)) + 1;
  const step = closed ? length / samples : length / (samples - 1);
  const out = new Float64Array(2 * samples);
  let s = 0;
  for (let k = 0; k < samples; k++) {
    const target = k * step;
    while (s < segments - 1 && cumulative[s + 1] < target) s++;
    const a = 2 * s;
    const b = 2 * ((s + 1) % count);
    const span = cumulative[s + 1] - cumulative[s];
    const t = span > 0 ? Math.min(1, Math.max(0, (target - cumulative[s]) / span)) : 0;
    out[2 * k] = points[a] + t * (points[b] - points[a]);
    out[2 * k + 1] = points[a + 1] + t * (points[b + 1] - points[a + 1]);
  }
  if (!closed) {
    out[0] = points[0];
    out[1] = points[1];
    out[out.length - 2] = points[2 * count - 2];
    out[out.length - 1] = points[2 * count - 1];
  } else {
    out[0] = points[0];
    out[1] = points[1];
  }
  return out;
}

/** SHADING_SMOOTHING_PASSES moving averages in O(n) each through prefix sums. */
function smooth(input: Float64Array, closed: boolean): Float64Array {
  const n = input.length / 2;
  let current = Float64Array.from(input);
  let next = new Float64Array(input.length);
  const prefixX = new Float64Array(closed ? 3 * n + 1 : n + 1);
  const prefixY = new Float64Array(prefixX.length);
  for (let pass = 0; pass < SHADING_SMOOTHING_PASSES; pass++) {
    if (closed) {
      const r = Math.min(SHADING_SMOOTHING_RADIUS, Math.floor((n - 1) / 2));
      // Prefix sums over three copies, so every window [i - r, i + r] is one contiguous range.
      for (let k = 0; k < 3 * n; k++) {
        const i = k % n;
        prefixX[k + 1] = prefixX[k] + current[2 * i];
        prefixY[k + 1] = prefixY[k] + current[2 * i + 1];
      }
      const size = 2 * r + 1;
      for (let i = 0; i < n; i++) {
        const lo = n + i - r;
        const hi = n + i + r + 1;
        next[2 * i] = (prefixX[hi] - prefixX[lo]) / size;
        next[2 * i + 1] = (prefixY[hi] - prefixY[lo]) / size;
      }
    } else {
      for (let i = 0; i < n; i++) {
        prefixX[i + 1] = prefixX[i] + current[2 * i];
        prefixY[i + 1] = prefixY[i] + current[2 * i + 1];
      }
      for (let i = 0; i < n; i++) {
        const h = Math.min(SHADING_SMOOTHING_RADIUS, i, n - 1 - i);
        if (h === 0) {
          next[2 * i] = current[2 * i];
          next[2 * i + 1] = current[2 * i + 1];
          continue;
        }
        const lo = i - h;
        const hi = i + h + 1;
        const size = 2 * h + 1;
        next[2 * i] = (prefixX[hi] - prefixX[lo]) / size;
        next[2 * i + 1] = (prefixY[hi] - prefixY[lo]) / size;
      }
    }
    const swap = current;
    current = next;
    next = swap;
  }
  return current;
}

/** Pulls every smoothed point back to at most SHADING_MAX_SHIFT from its resampled point. */
function limitShift(smoothed: Float64Array, resampled: Float64Array): void {
  const max2 = SHADING_MAX_SHIFT * SHADING_MAX_SHIFT;
  for (let i = 0; i + 1 < smoothed.length; i += 2) {
    const dx = smoothed[i] - resampled[i];
    const dy = smoothed[i + 1] - resampled[i + 1];
    const d2 = dx * dx + dy * dy;
    if (d2 <= max2) continue;
    const k = SHADING_MAX_SHIFT / Math.sqrt(d2);
    smoothed[i] = resampled[i] + dx * k;
    smoothed[i + 1] = resampled[i + 1] + dy * k;
  }
}
