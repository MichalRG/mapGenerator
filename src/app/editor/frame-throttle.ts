/**
 * Coalesces repeated work into at most one run per animation frame. Pure TypeScript: the frame
 * scheduler is injected (MapCanvas passes requestAnimationFrame and cancelAnimationFrame), so no
 * browser global is referenced here.
 */

export interface FrameScheduler {
  request(callback: () => void): number;
  cancel(id: number): void;
}

export interface FrameThrottle {
  /** Requests a frame unless one is already pending. */
  schedule(): void;
  /** Cancels the pending frame, if any; its run never executes. */
  cancel(): void;
  readonly pending: boolean;
}

export function createFrameThrottle(run: () => void, scheduler: FrameScheduler): FrameThrottle {
  let pending = false;
  let id = 0;
  // Identifies the current request, so a stale callback that a scheduler fires anyway does nothing.
  let token = 0;

  return {
    schedule(): void {
      if (pending) return;
      pending = true;
      const mine = ++token;
      id = scheduler.request(() => {
        if (!pending || mine !== token) return;
        // Cleared first: a schedule() inside run requests a new frame, and a throw leaves us idle.
        pending = false;
        run();
      });
    },
    cancel(): void {
      if (!pending) return;
      pending = false;
      token++;
      scheduler.cancel(id);
    },
    get pending(): boolean {
      return pending;
    },
  };
}
