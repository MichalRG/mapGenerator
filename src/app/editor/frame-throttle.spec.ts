import { createFrameThrottle, type FrameScheduler, type FrameThrottle } from './frame-throttle';

/** A scheduler double: frames are stored by id and fired by hand, never by a real timer. */
interface SchedulerDouble extends FrameScheduler {
  requested: number[];
  cancelled: number[];
  /** Ids of the frames that are waiting to fire. */
  waiting(): number[];
  /** Fires one waiting frame (the oldest when no id is given). */
  fire(id?: number): void;
}

function schedulerDouble(): SchedulerDouble {
  const frames = new Map<number, () => void>();
  const requested: number[] = [];
  const cancelled: number[] = [];
  let next = 41;
  return {
    requested,
    cancelled,
    request(callback: () => void): number {
      const id = next++;
      frames.set(id, callback);
      requested.push(id);
      return id;
    },
    cancel(id: number): void {
      cancelled.push(id);
      frames.delete(id);
    },
    waiting(): number[] {
      return Array.from(frames.keys());
    },
    fire(id?: number): void {
      const target = id ?? frames.keys().next().value;
      if (target === undefined) throw new Error('no frame is waiting');
      const callback = frames.get(target);
      if (!callback) throw new Error(`frame ${target} is not waiting`);
      frames.delete(target);
      callback();
    },
  };
}

describe('createFrameThrottle coalescing', () => {
  it('requests one frame however often schedule is called before the frame fires', () => {
    const scheduler = schedulerDouble();
    const run = vi.fn();
    const throttle = createFrameThrottle(run, scheduler);
    for (let i = 0; i < 25; i++) throttle.schedule();
    expect(scheduler.requested).toHaveLength(1);
    expect(run).not.toHaveBeenCalled();
  });

  it('calls run exactly once when that frame fires', () => {
    const scheduler = schedulerDouble();
    const run = vi.fn();
    const throttle = createFrameThrottle(run, scheduler);
    for (let i = 0; i < 10; i++) throttle.schedule();
    scheduler.fire();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not call run before the frame fires', () => {
    const scheduler = schedulerDouble();
    const run = vi.fn();
    const throttle = createFrameThrottle(run, scheduler);
    throttle.schedule();
    expect(run).not.toHaveBeenCalled();
  });

  it('reports pending from the first schedule until the frame fires', () => {
    const scheduler = schedulerDouble();
    const throttle = createFrameThrottle(() => undefined, scheduler);
    expect(throttle.pending).toBe(false);
    throttle.schedule();
    expect(throttle.pending).toBe(true);
    scheduler.fire();
    expect(throttle.pending).toBe(false);
  });

  it('requests nothing until schedule is called', () => {
    const scheduler = schedulerDouble();
    createFrameThrottle(() => undefined, scheduler);
    expect(scheduler.requested).toHaveLength(0);
  });
});

describe('createFrameThrottle rescheduling', () => {
  it('requests a new frame for the next schedule after the frame has run', () => {
    const scheduler = schedulerDouble();
    const run = vi.fn();
    const throttle = createFrameThrottle(run, scheduler);
    throttle.schedule();
    scheduler.fire();
    throttle.schedule();
    throttle.schedule();
    expect(scheduler.requested).toHaveLength(2);
    scheduler.fire();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('requests exactly one new frame for schedule calls made inside run', () => {
    const scheduler = schedulerDouble();
    let throttle: FrameThrottle | null = null;
    let calls = 0;
    throttle = createFrameThrottle(() => {
      calls++;
      if (calls === 1) {
        throttle!.schedule();
        throttle!.schedule();
      }
    }, scheduler);
    throttle.schedule();
    scheduler.fire();
    expect(calls).toBe(1);
    expect(scheduler.requested).toHaveLength(2);
    expect(throttle.pending).toBe(true);
    scheduler.fire();
    expect(calls).toBe(2);
    expect(scheduler.requested).toHaveLength(2);
    expect(throttle.pending).toBe(false);
  });

  it('gives each requested frame its own id from the scheduler', () => {
    const scheduler = schedulerDouble();
    const throttle = createFrameThrottle(() => undefined, scheduler);
    throttle.schedule();
    scheduler.fire();
    throttle.schedule();
    expect(new Set(scheduler.requested).size).toBe(2);
  });
});

describe('createFrameThrottle cancel', () => {
  it('cancels the pending frame with its id and never runs', () => {
    const scheduler = schedulerDouble();
    const run = vi.fn();
    const throttle = createFrameThrottle(run, scheduler);
    throttle.schedule();
    const id = scheduler.requested[0];
    throttle.cancel();
    expect(scheduler.cancelled).toEqual([id]);
    expect(scheduler.waiting()).toEqual([]);
    expect(run).not.toHaveBeenCalled();
    expect(throttle.pending).toBe(false);
  });

  it('calls nothing when nothing is pending', () => {
    const scheduler = schedulerDouble();
    const throttle = createFrameThrottle(() => undefined, scheduler);
    throttle.cancel();
    expect(scheduler.cancelled).toHaveLength(0);
    expect(scheduler.requested).toHaveLength(0);
  });

  it('calls nothing when the last frame has already run', () => {
    const scheduler = schedulerDouble();
    const throttle = createFrameThrottle(() => undefined, scheduler);
    throttle.schedule();
    scheduler.fire();
    throttle.cancel();
    expect(scheduler.cancelled).toHaveLength(0);
  });

  it('cancels only once when cancel is called twice in a row', () => {
    const scheduler = schedulerDouble();
    const throttle = createFrameThrottle(() => undefined, scheduler);
    throttle.schedule();
    throttle.cancel();
    throttle.cancel();
    expect(scheduler.cancelled).toHaveLength(1);
  });

  it('requests a frame again when schedule is called after cancel', () => {
    const scheduler = schedulerDouble();
    const run = vi.fn();
    const throttle = createFrameThrottle(run, scheduler);
    throttle.schedule();
    throttle.cancel();
    throttle.schedule();
    expect(scheduler.requested).toHaveLength(2);
    expect(throttle.pending).toBe(true);
    scheduler.fire();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('createFrameThrottle run errors', () => {
  it('lets an error thrown by run propagate out of the frame callback', () => {
    const scheduler = schedulerDouble();
    const failure = new Error('run failed');
    const throttle = createFrameThrottle(() => {
      throw failure;
    }, scheduler);
    throttle.schedule();
    expect(() => scheduler.fire()).toThrow(failure);
  });

  it('is no longer pending after run threw', () => {
    const scheduler = schedulerDouble();
    const throttle = createFrameThrottle(() => {
      throw new Error('run failed');
    }, scheduler);
    throttle.schedule();
    expect(() => scheduler.fire()).toThrow();
    expect(throttle.pending).toBe(false);
  });

  it('requests a new frame for the next schedule after run threw', () => {
    const scheduler = schedulerDouble();
    let attempts = 0;
    const throttle = createFrameThrottle(() => {
      attempts++;
      if (attempts === 1) throw new Error('first run failed');
    }, scheduler);
    throttle.schedule();
    expect(() => scheduler.fire()).toThrow();
    throttle.schedule();
    expect(scheduler.requested).toHaveLength(2);
    scheduler.fire();
    expect(attempts).toBe(2);
  });
});
