import { MAX_COASTAL_CELLS } from '../map/coastline-cap';

/** The menu-bar message the canvas reports once per project when it uses the coastline fallback (D3b). */
export const COASTLINE_CAP_MESSAGE =
  `The coastline is too detailed to draw: this map has more than ${String(MAX_COASTAL_CELLS)} coastal cells, ` +
  'so the coast ink, soft coast, paper, shading and ripples are omitted.';

/**
 * Reports COASTLINE_CAP_MESSAGE on the first capped note since construction or the last reset. Pure:
 * the report sink is injected (MapCanvas passes EditorStore.reportCanvasProblem and resets on New and Open).
 */
export class CoastlineCapNotice {
  private reported = false;

  constructor(private readonly report: (message: string) => void) {}

  note(capped: boolean): void {
    if (!capped || this.reported) return;
    this.reported = true;
    this.report(COASTLINE_CAP_MESSAGE);
  }

  reset(): void {
    this.reported = false;
  }
}
