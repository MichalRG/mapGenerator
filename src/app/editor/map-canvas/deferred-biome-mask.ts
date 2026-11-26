import type { MapProject } from '../../map/map-project';
import { createFrameThrottle, type FrameScheduler } from '../frame-throttle';

/** Clears only edited cells, retaining a sparse mask for subsequent full layer redraws. */
export class DeferredBiomeMask {
  private readonly accumulated = new Set<number>();
  private readonly pending = new Set<number>();
  private readonly frame;

  constructor(
    draw: (cells: ReadonlySet<number>) => void,
    scheduler: FrameScheduler,
  ) {
    this.frame = createFrameThrottle(() => {
      draw(this.pending);
      this.pending.clear();
    }, scheduler);
  }

  add(cells: readonly number[]): void {
    for (const cell of cells) {
      this.accumulated.add(cell);
      this.pending.add(cell);
    }
    if (this.pending.size) this.frame.schedule();
  }

  apply(
    ctx: CanvasRenderingContext2D,
    project: MapProject,
    cells: ReadonlySet<number> = this.accumulated,
  ): void {
    const { columns, cellSize, width, height } = project;
    for (const cell of cells) {
      const x = (cell % columns) * cellSize;
      const y = Math.floor(cell / columns) * cellSize;
      ctx.clearRect(
        x,
        y,
        Math.min(cellSize, width - x),
        Math.min(cellSize, height - y),
      );
    }
    this.pending.clear();
  }

  reset(): void {
    this.frame.cancel();
    this.pending.clear();
    this.accumulated.clear();
  }
}
