import { createWorkerGenerationClient, type GenerationClient, type GenerationWorker } from './generation-client';

/**
 * The only module that names Worker. The literal `new Worker(new URL('./generation.worker',
 * import.meta.url), { type: 'module' })` is what the Angular build detects to bundle the worker
 * chunk. Nothing runs at module load; the global Worker is read only when a worker is created.
 */
export function createGenerationWorker(): GenerationWorker {
  return new Worker(new URL('./generation.worker', import.meta.url), { type: 'module' });
}

/** The default worker client of an EditorStore: the worker is created on the first generate. */
export function createDefaultGenerationClient(): GenerationClient {
  const client = createWorkerGenerationClient(createGenerationWorker);
  let disposed = false;
  return {
    async generate(request) {
      if (disposed) throw new Error('Map generation failed: disposed');
      if (request.options.generator !== 'world' || request.options.settlements === 'none')
        return client.generate(request);
      const { measureGenerationNameBounds } = await import('./generation-name-bounds');
      if (disposed) throw new Error('Map generation failed: disposed');
      return client.generate({ ...request, nameBounds: measureGenerationNameBounds(request.options.seed) });
    },
    dispose() {
      disposed = true;
      client.dispose();
    },
  };
}
