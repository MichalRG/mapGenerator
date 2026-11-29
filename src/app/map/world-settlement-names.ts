import type { PlacedLabel } from './labels';
import {
  settlementNameTexts,
  referenceSettlementNameBounds,
  type SettlementNameBounds,
} from './world-settlement-name-runs';
import type { WorldSettlementSite } from './world-settlements';

export function buildSettlementLabels(
  seed: number,
  sites: readonly WorldSettlementSite[],
  size: { width: number; height: number },
  bounds: readonly SettlementNameBounds[] = referenceSettlementNameBounds(seed),
): PlacedLabel[] {
  const texts = settlementNameTexts(seed);
  const labels: PlacedLabel[] = [];
  const boxes: Rectangle[] = sites.map((site) => {
    const half = { capital: 51.2, large: 41.6, medium: 32, small: 24 }[
      site.tier
    ];
    return {
      left: site.x - half,
      right: site.x + half,
      top: site.y - half,
      bottom: site.y + half,
    };
  });
  for (const [index, site] of sites.entries()) {
    const text = texts[index];
    const label: PlacedLabel = {
      text,
      x: site.x,
      y: site.y,
      size: site.tier === 'capital' ? 24 : site.tier === 'small' ? 14 : 18,
      font: 'serif',
      bold: site.tier === 'capital',
      italic: false,
      color: 'ink',
      halo: true,
      letterSpacing: 0,
    };
    const ink = bounds.find(
      (r) => r.text === text && r.size === label.size && r.bold === label.bold,
    );
    if (!ink) throw new Error('Missing settlement name measurement.');
    const xs = new Set([site.x, -ink.left, size.width - ink.right]);
    const ys = new Set([site.y, -ink.top, size.height - ink.bottom]);
    for (const box of boxes) {
      xs.add(box.left - ink.right - 1);
      xs.add(box.right - ink.left + 1);
      ys.add(box.top - ink.bottom - 1);
      ys.add(box.bottom - ink.top + 1);
    }
    const positions = [...xs]
      .flatMap((x) => [...ys].map((y) => ({ x, y })))
      .filter((p) => Math.hypot(p.x - site.x, p.y - site.y) < 128)
      .sort(
        (a, b) =>
          Math.hypot(a.x - site.x, a.y - site.y - 26) -
            Math.hypot(b.x - site.x, b.y - site.y - 26) ||
          a.y - b.y ||
          a.x - b.x,
      );
    const position = positions.find((p) => {
      const box = {
        left: p.x + ink.left,
        right: p.x + ink.right,
        top: p.y + ink.top,
        bottom: p.y + ink.bottom,
      };
      return (
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= size.width &&
        box.bottom <= size.height &&
        boxes.every((other) => !overlaps(box, other))
      );
    });
    if (!position) return labels;
    Object.assign(label, position);
    labels.push(label);
    boxes.push({
      left: label.x + ink.left,
      right: label.x + ink.right,
      top: label.y + ink.top,
      bottom: label.y + ink.bottom,
    });
  }
  return labels;
}

interface Rectangle {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
function overlaps(a: Rectangle, b: Rectangle): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}
