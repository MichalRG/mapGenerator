import { clampZoom, type ViewTransform } from '../map/coordinates';
import { labelBounds } from '../map/label-geometry';
import type { PlacedLabel } from '../map/labels';
import { buildPlacedRegionOutline } from '../map/region-geometry';
import type { PlacedRegion } from '../map/regions';
import { SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../map/symbols';
import { labelFontMetrics } from './label-fonts';

export type PlaceTarget =
  | { kind: 'symbol'; item: PlacedSymbol }
  | { kind: 'label'; item: PlacedLabel }
  | { kind: 'region'; item: PlacedRegion };

export type PlaceNavigationOutcome = 'selected' | 'hidden' | 'stale' | 'modal' | 'draft' | 'busy';

export function viewForPlace(
  view: ViewTransform,
  viewport: { width: number; height: number },
  target: PlaceTarget,
): ViewTransform {
  let x: number, y: number, spanX: number, spanY: number;
  if (target.kind === 'region') {
    const b = buildPlacedRegionOutline(target.item).bounds;
    x = (b.left + b.right) / 2;
    y = (b.top + b.bottom) / 2;
    spanX = b.right - b.left;
    spanY = b.bottom - b.top;
  } else {
    ({ x, y } = target.item);
    if (target.kind === 'symbol') {
      spanX = spanY = SYMBOL_DESIGN_SIZE * target.item.scale;
    } else {
      const b = labelBounds(target.item, labelFontMetrics(target.item));
      spanX = 2 * Math.max(x - b.left, b.left + b.width - x);
      spanY = 2 * Math.max(y - b.top, b.top + b.height - y);
    }
  }
  const scale = clampZoom(Math.min(view.scale, viewport.width / spanX, viewport.height / spanY));
  return { x: viewport.width / 2 - x * scale, y: viewport.height / 2 - y * scale, scale };
}
