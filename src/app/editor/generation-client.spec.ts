import type { Mock } from 'vitest';
import type { GenerationOptions } from '../map/generation-options';
import {
  GENERATION_TIMEOUT_MS,
  createWorkerGenerationClient,
  type GenerationClient,
  type GenerationClientRequest,
  type GenerationTimers,
  type GenerationWorker,
} from './generation-client';

/** A worker double. Records posted messages and listeners; the spec drives events with emit(). */
class FakeWorker {
  posted: unknown[] = [];
  readonly listeners = new Map<string, ((event: unknown) => void)[]>();
  readonly terminate = vi.fn();
  postMessage = vi.fn((message: unknown): void => {
    this.posted.push(message);
  });

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(): void {
    // Not needed: a spec never relies on listeners being removed.
  }

  emit(type: 'message' | 'error' | 'messageerror', event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
    const handler = (this as unknown as Record<string, unknown>)['on' + type];
    if (typeof handler === 'function') (handler as (e: unknown) => void)(event);
  }

  /** Delivers a response the way a worker does: a message event whose data is the response. */
  respond(data: unknown): void {
    this.emit('message', { data });
  }

  get lastId(): number {
    return (this.posted[this.posted.length - 1] as { id: number }).id;
  }
}

interface TimerRecord {
  callback: () => void;
  ms: number;
  cleared: boolean;
}

/** A timers double that behaves like the real ones: a cleared timer never fires. */
class FakeTimers {
  readonly records: TimerRecord[] = [];

  setTimeout(callback: () => void, ms: number): unknown {
    this.records.push({ callback, ms, cleared: false });
    return this.records.length - 1;
  }

  clearTimeout(handle: unknown): void {
    const record = this.records[handle as number];
    if (record) record.cleared = true;
  }

  fire(index: number): void {
    const record = this.records[index];
    if (record && !record.cleared) record.callback();
  }
}

interface Tracked {
  state: 'pending' | 'resolved' | 'rejected';
  value: unknown;
  error: unknown;
}

/** Observes a promise without leaving an unhandled rejection behind. */
function track(promise: Promise<unknown>): Tracked {
  const t: Tracked = { state: 'pending', value: undefined, error: undefined };
  promise.then(
    (value) => {
      t.state = 'resolved';
      t.value = value;
    },
    (error: unknown) => {
      t.state = 'rejected';
      t.error = error;
    },
  );
  return t;
}

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

const OPTIONS: GenerationOptions = { seed: 5, style: 'islands', landAmount: 0.4, decorate: true };

function req(): GenerationClientRequest {
  return { options: OPTIONS, width: 256, height: 192 };
}

function ok(id: number, extra: object = {}): Record<string, unknown> {
  return {
    id,
    ok: true,
    columns: 2,
    rows: 2,
    terrain: new Uint8Array([2, 2, 1, 0]),
    biome: new Uint8Array([1, 4, 0, 0]),
    symbols: [{ kind: 'mountain', x: 10, y: 10, scale: 1 }],
    ...extra,
  };
}

interface Rig {
  workers: FakeWorker[];
  createWorker: Mock<() => GenerationWorker>;
  timers: FakeTimers;
  client: GenerationClient;
}

function rig(): Rig {
  const workers: FakeWorker[] = [];
  const createWorker = vi.fn<() => GenerationWorker>(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w as unknown as GenerationWorker;
  });
  const timers = new FakeTimers();
  return { workers, createWorker, timers, client: createWorkerGenerationClient(createWorker, timers as unknown as GenerationTimers) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('worker generation client laziness and ids', () => {
  it('does not call the worker factory when the client is created', () => {
    const { createWorker } = rig();
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('calls the worker factory exactly once on the first generate', () => {
    const { client, createWorker } = rig();
    track(client.generate(req()));
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  it('reuses the same worker for later generates while it is healthy', () => {
    const { client, createWorker, workers } = rig();
    track(client.generate(req()));
    track(client.generate(req()));
    track(client.generate(req()));
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(workers[0].posted).toHaveLength(3);
  });

  it('posts exactly the members id, options, width and height', () => {
    const { client, workers } = rig();
    track(client.generate({ options: OPTIONS, width: 300, height: 200 }));
    const message = workers[0].posted[0] as Record<string, unknown>;
    expect(Object.keys(message).sort()).toEqual(['height', 'id', 'options', 'width']);
    expect(typeof message['id']).toBe('number');
    expect(message['options']).toEqual(OPTIONS);
    expect(message['width']).toBe(300);
    expect(message['height']).toBe(200);
  });

  it('gives each request a unique id that increases strictly', () => {
    const { client, workers } = rig();
    track(client.generate(req()));
    track(client.generate(req()));
    track(client.generate(req()));
    const ids = workers[0].posted.map((m) => (m as { id: number }).id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[1]).toBeGreaterThan(ids[0]);
    expect(ids[2]).toBeGreaterThan(ids[1]);
  });

  it('keeps ids increasing across a fresh worker created after an error event', () => {
    const { client, workers } = rig();
    track(client.generate(req()));
    track(client.generate(req()));
    const last = workers[0].lastId;
    workers[0].emit('error', {});
    track(client.generate(req()));
    expect(workers).toHaveLength(2);
    expect(workers[1].lastId).toBeGreaterThan(last);
  });
});

describe('worker generation client response matching', () => {
  it('resolves the matching request with columns, rows, terrain, biome and symbols', async () => {
    const { client, workers } = rig();
    const t = track(client.generate(req()));
    workers[0].respond(ok(workers[0].lastId));
    await flush();
    expect(t.state).toBe('resolved');
    const value = t.value as Record<string, unknown>;
    expect(value['columns']).toBe(2);
    expect(value['rows']).toBe(2);
    expect(Array.from(value['terrain'] as Uint8Array)).toEqual([2, 2, 1, 0]);
    expect(Array.from(value['biome'] as Uint8Array)).toEqual([1, 4, 0, 0]);
    expect(value['symbols']).toEqual([{ kind: 'mountain', x: 10, y: 10, scale: 1 }]);
  });

  it('leaves other pending requests pending when one response arrives', async () => {
    const { client, workers } = rig();
    const first = track(client.generate(req()));
    const second = track(client.generate(req()));
    const [firstId, secondId] = workers[0].posted.map((m) => (m as { id: number }).id);
    workers[0].respond(ok(secondId));
    await flush();
    expect(second.state).toBe('resolved');
    expect(first.state).toBe('pending');
    workers[0].respond(ok(firstId));
    await flush();
    expect(first.state).toBe('resolved');
  });

  it('ignores a response with an unknown id', async () => {
    const { client, workers } = rig();
    const t = track(client.generate(req()));
    workers[0].respond(ok(workers[0].lastId + 100));
    workers[0].respond({ id: workers[0].lastId + 101, ok: false, error: 'nope' });
    await flush();
    expect(t.state).toBe('pending');
  });

  it('ignores a second response for an already settled request', async () => {
    const { client, workers } = rig();
    const t = track(client.generate(req()));
    const id = workers[0].lastId;
    workers[0].respond(ok(id));
    await flush();
    workers[0].respond(ok(id, { columns: 99 }));
    workers[0].respond({ id, ok: false, error: 'late' });
    await flush();
    expect(t.state).toBe('resolved');
    expect((t.value as { columns: number }).columns).toBe(2);
  });

  it('ignores a response that is not an object', async () => {
    const { client, workers } = rig();
    const t = track(client.generate(req()));
    workers[0].respond(null);
    workers[0].respond(undefined);
    workers[0].respond(42);
    workers[0].respond('response');
    workers[0].emit('message', {});
    workers[0].emit('message', null);
    await flush();
    expect(t.state).toBe('pending');
  });

  it('ignores a response without a numeric id', async () => {
    const { client, workers } = rig();
    const t = track(client.generate(req()));
    const message = ok(workers[0].lastId);
    delete message['id'];
    workers[0].respond(message);
    workers[0].respond(ok(workers[0].lastId, { id: String(workers[0].lastId) }));
    await flush();
    expect(t.state).toBe('pending');
  });
});

describe('worker generation client failures', () => {
  it('rejects with an Error that includes the error text for an ok false response', async () => {
    const { client, workers } = rig();
    const failing = track(client.generate(req()));
    const other = track(client.generate(req()));
    const id = workers[0].posted.map((m) => (m as { id: number }).id)[0];
    workers[0].respond({ id, ok: false, error: 'the generator failed: kaboom' });
    await flush();
    expect(failing.state).toBe('rejected');
    expect(failing.error).toBeInstanceOf(Error);
    expect((failing.error as Error).message).toContain('kaboom');
    expect(other.state).toBe('pending');
  });

  it('rejects every pending request with an Error on an error event', async () => {
    const { client, workers } = rig();
    const a = track(client.generate(req()));
    const b = track(client.generate(req()));
    workers[0].emit('error', { message: 'worker crashed' });
    await flush();
    expect(a.state).toBe('rejected');
    expect(b.state).toBe('rejected');
    expect(a.error).toBeInstanceOf(Error);
    expect(b.error).toBeInstanceOf(Error);
  });

  it('terminates the worker exactly once after an error event', async () => {
    const { client, workers } = rig();
    track(client.generate(req()));
    workers[0].emit('error', {});
    workers[0].emit('error', {});
    await flush();
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  });

  it('calls the factory again for the next generate after an error event', async () => {
    const { client, createWorker, workers } = rig();
    track(client.generate(req()));
    workers[0].emit('error', {});
    const next = track(client.generate(req()));
    expect(createWorker).toHaveBeenCalledTimes(2);
    workers[1].respond(ok(workers[1].lastId));
    await flush();
    expect(next.state).toBe('resolved');
  });

  it('ignores events from the terminated worker for requests on the fresh worker', async () => {
    const { client, workers } = rig();
    track(client.generate(req()));
    workers[0].emit('error', {});
    const next = track(client.generate(req()));
    workers[0].emit('error', {});
    workers[0].emit('messageerror', {});
    await flush();
    expect(next.state).toBe('pending');
    expect(workers[1].terminate).not.toHaveBeenCalled();
  });

  it('rejects every pending request with an Error on a messageerror event', async () => {
    const { client, workers } = rig();
    const a = track(client.generate(req()));
    const b = track(client.generate(req()));
    workers[0].emit('messageerror', {});
    await flush();
    expect(a.state).toBe('rejected');
    expect(b.state).toBe('rejected');
    expect(a.error).toBeInstanceOf(Error);
    expect(b.error).toBeInstanceOf(Error);
  });

  it('rejects the request with an Error when postMessage throws', async () => {
    const { client, workers, createWorker } = rig();
    createWorker.mockImplementationOnce(() => {
      const w = new FakeWorker();
      w.postMessage = vi.fn(() => {
        throw new Error('could not clone');
      });
      workers.push(w);
      return w as unknown as GenerationWorker;
    });
    const t = track(client.generate(req()));
    await flush();
    expect(t.state).toBe('rejected');
    expect(t.error).toBeInstanceOf(Error);
  });

  it('rejects the request with an Error when the factory throws a ReferenceError', async () => {
    const { client, createWorker } = rig();
    createWorker.mockImplementationOnce(() => {
      throw new ReferenceError('Worker is not defined');
    });
    const t = track(client.generate(req()));
    await flush();
    expect(t.state).toBe('rejected');
    expect(t.error).toBeInstanceOf(Error);
  });

  it('calls the factory again for the next generate after a factory throw', async () => {
    const { client, createWorker, workers } = rig();
    createWorker.mockImplementationOnce(() => {
      throw new ReferenceError('Worker is not defined');
    });
    const first = track(client.generate(req()));
    await flush();
    expect(first.state).toBe('rejected');
    const second = track(client.generate(req()));
    expect(createWorker).toHaveBeenCalledTimes(2);
    workers[0].respond(ok(workers[0].lastId));
    await flush();
    expect(second.state).toBe('resolved');
  });
});

describe('worker generation client dispose', () => {
  it('terminates the current worker and rejects every pending request with an Error', async () => {
    const { client, workers } = rig();
    const a = track(client.generate(req()));
    const b = track(client.generate(req()));
    client.dispose();
    await flush();
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    expect(a.state).toBe('rejected');
    expect(b.state).toBe('rejected');
    expect(a.error).toBeInstanceOf(Error);
    expect(b.error).toBeInstanceOf(Error);
  });

  it('does not call the factory when dispose is called', async () => {
    const { client, createWorker } = rig();
    track(client.generate(req()));
    createWorker.mockClear();
    client.dispose();
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('does not throw when dispose is called before any worker exists', () => {
    const { client, createWorker } = rig();
    expect(() => client.dispose()).not.toThrow();
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('does not throw when dispose is called twice', () => {
    const { client } = rig();
    track(client.generate(req()));
    expect(() => {
      client.dispose();
      client.dispose();
    }).not.toThrow();
  });
});

describe('worker generation client timeout', () => {
  it('exports GENERATION_TIMEOUT_MS equal to 30000', () => {
    expect(GENERATION_TIMEOUT_MS).toBe(30000);
  });

  it('starts a timer of exactly GENERATION_TIMEOUT_MS for each request', () => {
    const { client, timers } = rig();
    track(client.generate(req()));
    track(client.generate(req()));
    expect(timers.records.length).toBeGreaterThanOrEqual(2);
    for (const record of timers.records) expect(record.ms).toBe(30000);
  });

  it('terminates the worker when the timer fires before a response', async () => {
    const { client, timers, workers } = rig();
    track(client.generate(req()));
    timers.fire(0);
    await flush();
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  });

  it('rejects the timed out request and every other in-flight request on that worker', async () => {
    const { client, timers, workers } = rig();
    const a = track(client.generate(req()));
    const b = track(client.generate(req()));
    timers.fire(0);
    await flush();
    expect(a.state).toBe('rejected');
    expect(b.state).toBe('rejected');
    expect(a.error).toBeInstanceOf(Error);
    expect(b.error).toBeInstanceOf(Error);
    timers.fire(1);
    await flush();
    expect(workers[0].terminate).toHaveBeenCalledTimes(1);
  });

  it('ignores a response that arrives after the timeout', async () => {
    const { client, timers, workers } = rig();
    const t = track(client.generate(req()));
    const id = workers[0].lastId;
    timers.fire(0);
    await flush();
    expect(() => workers[0].respond(ok(id))).not.toThrow();
    await flush();
    expect(t.state).toBe('rejected');
  });

  it('calls the factory again for the next generate after a timeout', async () => {
    const { client, timers, createWorker, workers } = rig();
    track(client.generate(req()));
    timers.fire(0);
    await flush();
    const next = track(client.generate(req()));
    expect(createWorker).toHaveBeenCalledTimes(2);
    workers[0].respond(ok(workers[0].lastId));
    await flush();
    expect(next.state).toBe('pending');
    workers[1].respond(ok(workers[1].lastId));
    await flush();
    expect(next.state).toBe('resolved');
  });

  it('clears the timer of a request whose response arrives in time', async () => {
    const { client, timers, workers } = rig();
    const t = track(client.generate(req()));
    workers[0].respond(ok(workers[0].lastId));
    await flush();
    expect(t.state).toBe('resolved');
    expect(timers.records[0].cleared).toBe(true);
    timers.fire(0);
    await flush();
    expect(workers[0].terminate).not.toHaveBeenCalled();
  });

  it('uses the global timers when none are injected and rejects after 30000 ms', async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const client = createWorkerGenerationClient(() => worker as unknown as GenerationWorker);
    const t = track(client.generate(req()));
    vi.advanceTimersByTime(29999);
    await flush();
    expect(t.state).toBe('pending');
    expect(worker.terminate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    await flush();
    expect(t.state).toBe('rejected');
    expect(t.error).toBeInstanceOf(Error);
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('leaves no global timer running after a response arrives in time', async () => {
    vi.useFakeTimers();
    const worker = new FakeWorker();
    const client = createWorkerGenerationClient(() => worker as unknown as GenerationWorker);
    const t = track(client.generate(req()));
    worker.respond(ok(worker.lastId));
    await flush();
    expect(t.state).toBe('resolved');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(GENERATION_TIMEOUT_MS * 2);
    await flush();
    expect(worker.terminate).not.toHaveBeenCalled();
    expect(t.state).toBe('resolved');
  });
});
