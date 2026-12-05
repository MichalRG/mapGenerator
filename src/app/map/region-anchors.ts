import { distanceToSegment, type Point } from './coordinates';
import type { RegionAnchor } from './generated-crests';
import { buildPlacedRegionOutline } from './region-geometry';
import type { PlacedRegion } from './regions';

/**
 * The visual centre of a region for a generated crest: the point of the region inside the map that lies
 * farthest from its outline (a pole of inaccessibility found by a coarse grid search refined twice), so it
 * lies inside even a crescent or ring-shaped region. Pure TypeScript: no DOM, Angular, Konva or Worker
 * globals.
 */

const GRID = 16;
const REFINEMENTS = 2;

/** The closed rings of a region outline (a smooth region's sampled curve, or a clipped region's rings). */
function regionRings(region: PlacedRegion): Point[][] {
  const outline = buildPlacedRegionOutline(region);
  return outline.rings ?? [outline.samples];
}

function inside(rings: readonly Point[][], p: Point): boolean {
  let result = false;
  for (const ring of rings) {
    for (let j = 0; j < ring.length; j++) {
      const a = ring[j], b = ring[(j + 1) % ring.length];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) result = !result;
    }
  }
  return result;
}

function edgeDistance(rings: readonly Point[][], p: Point): number {
  let best = Infinity;
  for (const ring of rings) {
    for (let j = 0; j < ring.length; j++) best = Math.min(best, distanceToSegment(p, ring[j], ring[(j + 1) % ring.length]));
  }
  return best;
}

/**
 * The anchor of a region's crest, inside the region and the map, with r the distance from it to the
 * outline or the map frame (0 for a region too thin for the grid); null when no part of the region lies
 * on the map. Rounded down to 2 decimals.
 */
export function regionAnchor(region: PlacedRegion, map: { readonly width: number; readonly height: number }): RegionAnchor | null {
  let rings: Point[][];
  try {
    rings = regionRings(region);
  } catch {
    return null;
  }
  const xs = rings.flat().map((p) => p.x), ys = rings.flat().map((p) => p.y);
  let left = Math.max(0, Math.min(...xs)), right = Math.min(map.width, Math.max(...xs));
  let top = Math.max(0, Math.min(...ys)), bottom = Math.min(map.height, Math.max(...ys));
  if (!(left < right && top < bottom)) return null;
  // The map frame counts as an edge too, so the anchor keeps clear of it.
  const score = (p: Point): number =>
    Math.min(edgeDistance(rings, p), p.x, p.y, map.width - p.x, map.height - p.y);
  let best: Point | null = null;
  let bestScore = -Infinity;
  for (let round = 0; round <= REFINEMENTS; round++) {
    const stepX = (right - left) / GRID, stepY = (bottom - top) / GRID;
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        const p = { x: left + (c + 0.5) * stepX, y: top + (r + 0.5) * stepY };
        if (!inside(rings, p)) continue;
        const s = score(p);
        if (s > bestScore) {
          bestScore = s;
          best = p;
        }
      }
    }
    if (!best) break;
    // Search again around the best point, over a window of a few cells.
    left = Math.max(0, best.x - 2 * stepX);
    right = Math.min(map.width, best.x + 2 * stepX);
    top = Math.max(0, best.y - 2 * stepY);
    bottom = Math.min(map.height, best.y + 2 * stepY);
  }
  if (!best) {
    // A region too thin for the grid: its first control point on the map, if any.
    const point = region.points.find((p) => p.x >= 0 && p.y >= 0 && p.x <= map.width && p.y <= map.height);
    return point ? { x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100, r: 0 } : null;
  }
  // Rounding the centre moves it by up to 0.005 * sqrt(2), so the radius gives that back.
  const r = Math.max(0, Math.floor((bestScore - 0.01) * 100) / 100);
  return { x: Math.round(best.x * 100) / 100, y: Math.round(best.y * 100) / 100, r };
}

/** The anchors of the regions that have one, in region order. */
export function regionAnchors(regions: readonly PlacedRegion[], map: { readonly width: number; readonly height: number }): RegionAnchor[] {
  return regions.map((region) => regionAnchor(region, map)).filter((p): p is RegionAnchor => p !== null);
}
