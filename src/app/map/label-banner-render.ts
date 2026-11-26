import type { LabelBannerLayout, LabelBounds } from './label-geometry';
import { mapThemePalette, type MapTheme } from './themes';

export type LabelBannerContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'quadraticCurveTo'
  | 'closePath'
  | 'fill'
  | 'stroke'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineJoin'
>;

export function drawLabelBanner(
  ctx: LabelBannerContext,
  layout: LabelBannerLayout,
  theme: MapTheme,
): void {
  const { panel: p, end, bend, strokeWidth, style } = layout;
  const right = p.left + p.width;
  const bottom = p.top + p.height;
  const palette = mapThemePalette(theme);
  ctx.save();
  try {
    ctx.strokeStyle = palette.ink;
    ctx.fillStyle = palette.parchment;
    ctx.lineWidth = strokeWidth;
    ctx.lineJoin = 'round';
    if (style === 'ribbon') {
      ctx.fillStyle = palette.parchmentFold;
      for (const side of [-1, 1]) {
        const x = side < 0 ? p.left : right;
        ctx.beginPath();
        ctx.moveTo(x + side * end, p.top + bend * 2);
        ctx.lineTo(x - side * end * 0.3, p.top + bend * 2);
        ctx.lineTo(x - side * end * 0.3, bottom - bend);
        ctx.lineTo(x + side * end, bottom + bend);
        ctx.lineTo(x + side * end * 0.65, (p.top + bottom) / 2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, bottom - bend);
        ctx.lineTo(x - side * end * 0.3, bottom - bend);
        ctx.lineTo(x, bottom + bend);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = palette.parchment;
      ctx.beginPath();
      ctx.moveTo(p.left, p.top + bend);
      ctx.quadraticCurveTo(
        p.left + p.width / 2,
        p.top - bend,
        right,
        p.top + bend,
      );
      ctx.lineTo(right, bottom);
      ctx.quadraticCurveTo(
        p.left + p.width / 2,
        bottom - bend * 2,
        p.left,
        bottom,
      );
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (style === 'scroll') {
      roundedPanel(ctx, p, bend);
      ctx.fill();
      ctx.stroke();
      for (const side of [-1, 1]) {
        const x = side < 0 ? p.left : right;
        ctx.beginPath();
        ctx.moveTo(x, p.top);
        ctx.quadraticCurveTo(
          x + side * end,
          p.top,
          x + side * end,
          p.top + end,
        );
        ctx.lineTo(x + side * end, bottom - end);
        ctx.quadraticCurveTo(x + side * end, bottom, x, bottom);
        ctx.quadraticCurveTo(
          x - side * end * 0.5,
          bottom,
          x - side * end * 0.5,
          bottom - end * 0.6,
        );
        ctx.lineTo(x - side * end * 0.5, p.top + end * 0.6);
        ctx.quadraticCurveTo(x - side * end * 0.5, p.top, x, p.top);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - side * end * 0.5, p.top + end * 0.6);
        ctx.quadraticCurveTo(
          x + side * end * 0.65,
          p.top + end * 1.2,
          x + side * end * 0.65,
          p.top + end * 0.4,
        );
        ctx.stroke();
      }
    } else {
      roundedPanel(ctx, p, bend * 2);
      ctx.fill();
      ctx.stroke();
      const inset = strokeWidth * 3;
      roundedPanel(
        ctx,
        {
          left: p.left + inset,
          top: p.top + inset,
          width: p.width - inset * 2,
          height: p.height - inset * 2,
        },
        bend,
      );
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

function roundedPanel(
  ctx: LabelBannerContext,
  p: LabelBounds,
  radius: number,
): void {
  const r = Math.min(radius, p.width / 2, p.height / 2);
  const x = p.left + p.width;
  const y = p.top + p.height;
  ctx.beginPath();
  ctx.moveTo(p.left + r, p.top);
  ctx.lineTo(x - r, p.top);
  ctx.quadraticCurveTo(x, p.top, x, p.top + r);
  ctx.lineTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.lineTo(p.left + r, y);
  ctx.quadraticCurveTo(p.left, y, p.left, y - r);
  ctx.lineTo(p.left, p.top + r);
  ctx.quadraticCurveTo(p.left, p.top, p.left + r, p.top);
  ctx.closePath();
}
