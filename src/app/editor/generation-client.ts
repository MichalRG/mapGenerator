import type { GenerationOptions } from '../map/generation-options';
import { errorText } from './error-text';
import type { GenerationRequest, GenerationResult } from './generation-protocol';
import type { SettlementNameBounds } from '../map/world-settlement-name-runs';
import type { RegionAnchor } from '../map/generated-crests';

/**
 * Talks to the landmass generation worker: lazy worker creation through an injectable factory,
 * per-request ids, a timeout, and terminate-and-replace when the worker fails.
 * Only type imports from the protocol, so the generator itself stays out of the main bundle.
 */

/** How long a request may wait for the worker before the worker is terminated (owner S5a Q3). */
export const GENERATION_TIMEOUT_MS = 30000;

export interface GenerationClientRequest {
  options: GenerationOptions;
  width: number;
  height: number;
  nameBounds?: readonly SettlementNameBounds[];
  regionAnchors?: readonly RegionAnchor[];
}

export interface GenerationClient {
  generate(request: GenerationClientRequest): Promise<GenerationResult>;
  dispose(): void;
}

/** The part of a Worker the client uses. */
export interface GenerationWorker {
  postMessage(message: GenerationRequest): void;
  addEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: unknown) => void): void;
  terminate(): void;
}

export interface GenerationTimers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

// Read the globals at call time, so fake timers installed later are honoured.
const GLOBAL_TIMERS: GenerationTimers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface Pending {
  resolve(result: GenerationResult): void;
  reject(error: Error): void;
  timer: unknown;
}

interface Slot {
  worker: GenerationWorker;
  pending: Map<number, Pending>;
}

export function createWorkerGenerationClient(
  createWorker: () => GenerationWorker,
  timers: GenerationTimers = GLOBAL_TIMERS,
): GenerationClient {
  let nextId = 1;
  let current: Slot | null = null;

  function failSlot(slot: Slot, reason: string): void {
    if (slot !== current) return;
    current = null;
    try {
      slot.worker.terminate();
    } catch {
      // A worker that cannot be terminated is dropped anyway.
    }
    const pending = [...slot.pending.values()];
    slot.pending.clear();
    for (const entry of pending) {
      timers.clearTimeout(entry.timer);
      entry.reject(new Error('Map generation failed: ' + reason));
    }
  }

  function onMessage(slot: Slot, event: unknown): void {
    if (typeof event !== 'object' || event === null) return;
    const data: unknown = (event as { data?: unknown }).data;
    if (typeof data !== 'object' || data === null) return;
    const response = data as Record<string, unknown>;
    const id = response['id'];
    if (typeof id !== 'number') return;
    const entry = slot.pending.get(id);
    if (!entry) return;
    slot.pending.delete(id);
    timers.clearTimeout(entry.timer);
    if (response['ok'] === true) {
      entry.resolve({
        columns: response['columns'] as number,
        rows: response['rows'] as number,
        terrain: response['terrain'] as Uint8Array,
        biome: response['biome'] as Uint8Array,
        symbols: response['symbols'] as GenerationResult['symbols'],
        ...(Object.hasOwn(response, 'paths') ? { paths: response['paths'] as GenerationResult['paths'] } : {}),
        ...(Object.hasOwn(response, 'labels') ? { labels: response['labels'] as GenerationResult['labels'] } : {}),
        ...(Object.hasOwn(response, 'settlementCount') ? { settlementCount: response['settlementCount'] as GenerationResult['settlementCount'] } : {}),
        ...(Object.hasOwn(response, 'roadSpanCounts') ? { roadSpanCounts: response['roadSpanCounts'] as GenerationResult['roadSpanCounts'] } : {}),
        ...(Object.hasOwn(response, 'roadLinks') ? { roadLinks: response['roadLinks'] as GenerationResult['roadLinks'] } : {}),
        ...(Object.hasOwn(response, 'roadCapacityOmitted') ? { roadCapacityOmitted: response['roadCapacityOmitted'] as GenerationResult['roadCapacityOmitted'] } : {}),
        ...(Object.hasOwn(response, 'cliffs') ? { cliffs: response['cliffs'] as GenerationResult['cliffs'] } : {}),
        ...(Object.hasOwn(response, 'wilds') ? { wilds: response['wilds'] as GenerationResult['wilds'] } : {}),
        ...(Object.hasOwn(response, 'resources') ? { resources: response['resources'] as GenerationResult['resources'] } : {}),
        ...(Object.hasOwn(response, 'crests') ? { crests: response['crests'] as GenerationResult['crests'] } : {}),
      });
    } else {
      entry.reject(new Error('Map generation failed: ' + errorText(response['error'])));
    }
  }

  function openSlot(): Slot {
    const worker = createWorker();
    const slot: Slot = { worker, pending: new Map() };
    worker.addEventListener('message', (event) => onMessage(slot, event));
    worker.addEventListener('error', () => failSlot(slot, 'the worker reported an error'));
    worker.addEventListener('messageerror', () => failSlot(slot, 'a worker message could not be read'));
    return slot;
  }

  return {
    generate(request: GenerationClientRequest): Promise<GenerationResult> {
      const id = nextId++;
      return new Promise<GenerationResult>((resolve, reject) => {
        let slot = current;
        if (!slot) {
          try {
            slot = openSlot();
          } catch (error) {
            reject(new Error('Map generation worker could not start: ' + errorText(error)));
            return;
          }
          current = slot;
        }
        const owner = slot;
        const timer = timers.setTimeout(() => failSlot(owner, 'timed out'), GENERATION_TIMEOUT_MS);
        owner.pending.set(id, { resolve, reject, timer });
        try {
          owner.worker.postMessage({
            id,
            options: request.options,
            width: request.width,
            height: request.height,
            ...(request.nameBounds ? { nameBounds: request.nameBounds } : {}),
            ...(request.regionAnchors ? { regionAnchors: request.regionAnchors } : {}),
          });
        } catch (error) {
          owner.pending.delete(id);
          timers.clearTimeout(timer);
          reject(new Error('Map generation request could not be sent: ' + errorText(error)));
        }
      });
    },

    dispose(): void {
      if (current) failSlot(current, 'disposed');
    },
  };
}
