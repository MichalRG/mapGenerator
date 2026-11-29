import { labelCssFont } from '../map/labels';
import { LABEL_HALO_WIDTH_RATIO } from '../map/label-render';
import {
  settlementNameRuns,
  validSettlementNameBounds,
  type SettlementNameBounds,
} from '../map/world-settlement-name-runs';

export function measureGenerationNameBounds(
  seed: number,
): SettlementNameBounds[] {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('Settlement names could not be measured.');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  document.body.appendChild(svg);
  try {
    const bounds = settlementNameRuns(seed).map((run) => {
      const font = labelCssFont({ ...run, font: 'serif', italic: false });
      context.font = font;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.letterSpacing = '0px';
      const metrics = context.measureText(run.text);
      const text = document.createElementNS(ns, 'text');
      text.textContent = run.text;
      text.style.font = font;
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'central');
      svg.appendChild(text);
      const box = text.getBBox();
      text.remove();
      if (
        !Number.isFinite(metrics.width) ||
        metrics.width <= 0 ||
        box.width <= 0 ||
        box.height <= 0
      )
        throw new Error('Settlement names could not be measured.');
      const halo = Math.max(1, run.size * LABEL_HALO_WIDTH_RATIO) / 2;
      return {
        ...run,
        left: Math.min(-metrics.actualBoundingBoxLeft, box.x) - halo,
        right:
          Math.max(metrics.actualBoundingBoxRight, box.x + box.width) + halo,
        top: Math.min(-metrics.actualBoundingBoxAscent, box.y) - halo,
        bottom:
          Math.max(metrics.actualBoundingBoxDescent, box.y + box.height) + halo,
      };
    });
    if (!validSettlementNameBounds(seed, bounds))
      throw new Error('Invalid settlement name measurements.');
    return bounds;
  } finally {
    svg.remove();
  }
}
