import type { CoastlineGeometry } from './coastline';

/**
 * The one description of the smoothed land as a path, shared by the coastline fringe fills and the
 * texture and grain clips (P1 ASSET A2), so their edges always match. Pure TypeScript: it only calls
 * path methods on the context; the caller begins the path and clips or fills it with 'evenodd'.
 */

/** The path methods the land area uses. */
export type LandAreaPathContext = Pick<CanvasRenderingContext2D, 'rect' | 'moveTo' | 'lineTo' | 'closePath'>;

/** A fill ring with fewer than one point pair is skipped. */
export function isDrawableRing(ring: Float64Array): boolean {
  return ring.length >= 2;
}

/** True when the geometry has at least one drawable land ring. */
export function hasLandArea(geometry: CoastlineGeometry): boolean {
  return geometry.fillRings.some(isDrawableRing);
}

/** Adds every drawable fill ring as a closed subpath. */
export function addLandRings(ctx: LandAreaPathContext, rings: readonly Float64Array[]): void {
  for (const ring of rings) {
    if (!isDrawableRing(ring)) continue;
    ctx.moveTo(ring[0], ring[1]);
    for (let i = 2; i + 1 < ring.length; i += 2) ctx.lineTo(ring[i], ring[i + 1]);
    ctx.closePath();
  }
}

/**
 * Adds the subpaths of the smoothed land (outsideLand false) or of the map minus it (outsideLand
 * true: the map rectangle first, then the rings), both meant for the even-odd rule.
 */
export function addLandAreaPath(ctx: LandAreaPathContext, geometry: CoastlineGeometry, outsideLand: boolean): void {
  if (outsideLand) ctx.rect(0, 0, geometry.width, geometry.height);
  addLandRings(ctx, geometry.fillRings);
}
