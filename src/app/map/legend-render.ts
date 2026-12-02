import type { LegendLayout } from './legend-layout';
import { LEGEND_ICON_SIZE } from './legend-layout';
import type { MapLegend } from './map-legend';
import { drawSymbol, type SymbolContext } from './symbol-render';
import { SYMBOL_DESIGN_SIZE } from './symbols';
import { mapThemePalette, type MapTheme } from './themes';

export type LegendContext = SymbolContext & Pick<CanvasRenderingContext2D,
  'rect' | 'clip' | 'fillText' | 'font' | 'textAlign' | 'textBaseline' | 'letterSpacing'>;

export function drawLegend(
  ctx: LegendContext, legend: MapLegend, layout: LegendLayout,
  map: { width: number; height: number }, theme: MapTheme,
): void {
  if (!legend.visible) return;
  const { x, y } = legend;
  const { width, height } = layout;
  const palette = mapThemePalette(theme);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, map.width, map.height);
    ctx.clip();
    ctx.fillStyle = palette.parchment;
    ctx.strokeStyle = palette.ink;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (legend.style === 'torn') {
      const corners = [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];
      corners.forEach(([cx, cy], edge) => {
        const [nx, ny] = corners[(edge + 1) % 4];
        if (!edge) ctx.moveTo(cx, cy);
        const segments = Math.max(2, Math.ceil(Math.hypot(nx - cx, ny - cy) / 16));
        for (let step = 1; step <= segments; step++) {
          const offset = step === segments ? 0 : (step % 3 - 1) * 3;
          ctx.lineTo(cx + (nx - cx) * step / segments + (edge % 2 ? offset : 0),
            cy + (ny - cy) * step / segments + (edge % 2 ? 0 : offset));
        }
      });
      ctx.closePath();
    } else ctx.rect(x, y, width, height);
    ctx.fill();
    ctx.stroke();
    if (legend.style === 'double-frame') {
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.rect(x + 6, y + 6, width - 12, height - 12); ctx.stroke();
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.rect(x + 12, y + 12, width - 24, height - 24); ctx.stroke();
      ctx.fillStyle = palette.ink;
      for (const cx of [x + 12, x + width - 12]) {
        for (const cy of [y + 12, y + height - 12]) {
          ctx.beginPath(); ctx.moveTo(cx - 4, cy); ctx.lineTo(cx, cy - 4);
          ctx.lineTo(cx + 4, cy); ctx.lineTo(cx, cy + 4); ctx.closePath(); ctx.fill();
        }
      }
    } else if (legend.style === 'aged') {
      ctx.save();
      ctx.globalAlpha *= 0.15;
      ctx.strokeStyle = palette.ink;
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.rect(x + 5, y + 5, width - 10, height - 10); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = palette.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.letterSpacing = '0px';
    ctx.font = layout.title.font;
    ctx.fillText(layout.title.text, layout.title.x, layout.title.y);
    layout.rows.forEach((row, index) => {
      drawSymbol(ctx, { kind: legend.entries[index].kind, ...row.icon, scale: LEGEND_ICON_SIZE / SYMBOL_DESIGN_SIZE }, theme);
      ctx.font = row.text.font;
      ctx.fillText(row.text.text, row.text.x, row.text.y);
    });
  } finally {
    ctx.restore();
  }
}
