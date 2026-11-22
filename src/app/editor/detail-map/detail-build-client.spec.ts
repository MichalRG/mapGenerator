import {
  createWorkerDetailBuildClient, DETAIL_BUILD_TIMEOUT_MS,
} from './detail-build-client';
import type { DetailBuildRequest } from './detail-build-protocol';
import { createMapProject } from '../../map/map-project';

describe('DT1 worker failure boundary', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('DT1 terminates a silent detail worker on the configured timeout and rejects without mutating source buffers', async () => {
    vi.useFakeTimers();
    const source = createMapProject({ width: 128, height: 128 });
    const terrain = source.terrain, biome = source.biome;
    const terminate = vi.fn(), postMessage = vi.fn<(message: unknown, options?: unknown) => void>();
    const worker = { postMessage, terminate, addEventListener: vi.fn() } as unknown as Worker;
    const client = createWorkerDetailBuildClient(() => worker);
    const request: DetailBuildRequest = {
      source, options: { area: { x: 0, y: 0, width: 64, height: 64 }, scale: 2, name: 'Detail', addCoastlineDetail: false },
      openNow: false,
    };
    const result = client.build(request);
    const rejection = expect(result).rejects.toThrow(/timeout|timed out|failed/i);
    await vi.advanceTimersByTimeAsync(DETAIL_BUILD_TIMEOUT_MS + 1);
    await rejection;
    expect(terminate).toHaveBeenCalled();
    expect(postMessage).toHaveBeenCalled();
    for (const [, options] of postMessage.mock.calls) {
      const transfer = Array.isArray(options) ? options :
        typeof options === 'object' && options !== null ?
          (options as { transfer?: readonly unknown[] }).transfer ?? [] : [];
      expect(transfer).not.toContain(terrain.buffer);
      expect(transfer).not.toContain(biome.buffer);
    }
    expect(source.terrain).toBe(terrain);
    expect(source.biome).toBe(biome);
    expect(terrain.byteLength).toBe(source.columns * source.rows);
    expect(biome.byteLength).toBe(source.columns * source.rows);
    client.dispose();
  });
});
