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
  return createWorkerGenerationClient(createGenerationWorker);
}
