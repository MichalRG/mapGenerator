import { MIN_ZOOM, mapToScreen, type ViewTransform } from '../map/coordinates';
import { labelBounds } from '../map/label-geometry';
import type { PlacedLabel } from '../map/labels';
import { buildRegionOutline } from '../map/region-geometry';
import type { PlacedRegion } from '../map/regions';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../map/symbols';
import { viewForPlace, type PlaceTarget } from './place-navigation';

describe('M3 place view fitting', () => {
  const viewport = { width: 320, height: 180 };
  const initial: ViewTransform = { x: -900, y: -700, scale: 1 };

  function centred(view: ViewTransform, x: number, y: number): void {
    const screen = mapToScreen(view, { x, y });
    expect(screen.x).toBeCloseTo(viewport.width / 2);
    expect(screen.y).toBeCloseTo(viewport.height / 2);
  }

  it('M3 recentres an off-screen symbol without zooming in or out when its design box fits', () => {
    const item: PlacedSymbol = { kind: 'castle', x: 1500, y: 1000, scale: 1 };
    const target: PlaceTarget = { kind: 'symbol', item };
    const next = viewForPlace(initial, viewport, target);
    centred(next, item.x, item.y);
    expect(next.scale).toBe(initial.scale);
    const zoomedOut = viewForPlace({ ...initial, scale: MIN_ZOOM }, viewport, target);
    expect(zoomedOut.scale).toBe(MIN_ZOOM);
  });

  it('M3 fits an oversized symbol only as far as required by its public design size', () => {
    const item: PlacedSymbol = { kind: 'mountain-range', x: 700, y: 800, scale: 4 };
    const next = viewForPlace(initial, viewport, { kind: 'symbol', item });
    const side = SYMBOL_DESIGN_SIZE * item.scale;
    expect(next.scale).toBeCloseTo(Math.min(initial.scale, viewport.width / side, viewport.height / side));
    centred(next, item.x, item.y);
  });

  it('M3 fits a curved label around its saved anchor rather than its asymmetric bounds centre', () => {
    const item: PlacedLabel = {
      text: 'The Great Northern Kingdom', x: 700, y: 800, size: 64, font: 'serif',
      color: 'ink', bold: false, italic: false, halo: true, letterSpacing: 2, curve: 150,
    };
    const bounds = labelBounds(item);
    const spanX = 2 * Math.max(item.x - bounds.left, bounds.left + bounds.width - item.x);
    const spanY = 2 * Math.max(item.y - bounds.top, bounds.top + bounds.height - item.y);
    const next = viewForPlace(initial, viewport, { kind: 'label', item });
    expect(next.scale).toBeCloseTo(Math.max(MIN_ZOOM, Math.min(initial.scale, viewport.width / spanX, viewport.height / spanY)));
    centred(next, item.x, item.y);
  });

  it('M3 keeps an unfit region centred at minimum zoom using its public outline bounds', () => {
    const item: PlacedRegion = {
      kind: 'kingdom', color: 'gold', borderStyle: 'dashed',
      points: [{ x: 0, y: 0 }, { x: 8192, y: 0 }, { x: 8192, y: 8192 }, { x: 0, y: 8192 }],
    };
    const bounds = buildRegionOutline(item.points).bounds;
    expect(Math.min(viewport.width / (bounds.right - bounds.left), viewport.height / (bounds.bottom - bounds.top))).toBeLessThan(MIN_ZOOM);
    const next = viewForPlace(initial, viewport, { kind: 'region', item });
    expect(next.scale).toBe(MIN_ZOOM);
    centred(next, (bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2);
  });
});
