import { createFrameThrottle, type FrameScheduler } from './frame-throttle';

/**
 * When the canvas rebuilds the coastline after terrain changes (P1 DEBT D3b). Pure TypeScript: the
 * build, the frame scheduler and the policy are injected, so no browser global is referenced here.
 *
 * Grids of at most LIVE_COASTLINE_MAX_CELLS cells keep the live once-per-frame rebuild. On larger
 * grids a region change during a terrain stroke only marks the schedule deferred (the coastline layer
 * keeps its last build), and the stroke end schedules exactly one rebuild on the next frame.
 */

/** 512 x 512 cells: every 2048 x 2048 map keeps the live rebuild during strokes (owner Q2, A4). */
export const LIVE_COASTLINE_MAX_CELLS = 262144;

/** True when strokes on a grid of this size defer the coastline rebuild to the stroke end. */
export function defersStrokeCoastline(columns: number, rows: number, limit: number = LIVE_COASTLINE_MAX_CELLS): boolean {
  return columns * rows > limit;
}

export interface CoastlineSchedulePolicy {
  /** True while a terrain stroke is open. */
  strokeActive(): boolean;
  /** True when the current grid defers stroke rebuilds. */
  deferStrokes(): boolean;
}

export interface CoastlineSchedule {
  /** A terrain region changed: defer during a stroke on a deferring grid, else one throttled frame. */
  regionChanged(): void;
  /** A stroke ended: one frame when a change was deferred, nothing otherwise. */
  strokeEnded(): void;
  /** Drops the deferral and any pending frame, because the caller rebuilds now (or the project changed). */
  cancel(): void;
  readonly pending: boolean;
  readonly deferred: boolean;
}

export function createCoastlineSchedule(run: () => void, scheduler: FrameScheduler, policy: CoastlineSchedulePolicy): CoastlineSchedule {
  const throttle = createFrameThrottle(run, scheduler);
  let deferred = false;
  return {
    regionChanged(): void {
      if (policy.deferStrokes() && policy.strokeActive()) {
        deferred = true;
        throttle.cancel();
        return;
      }
      throttle.schedule();
    },
    strokeEnded(): void {
      if (!deferred) return;
      deferred = false;
      throttle.schedule();
    },
    cancel(): void {
      deferred = false;
      throttle.cancel();
    },
    get pending(): boolean {
      return throttle.pending;
    },
    get deferred(): boolean {
      return deferred;
    },
  };
}
