import { TerrainCode } from '../../map/catalog';
import { InjectionToken } from '@angular/core';
import type { DetailBuildRequest, DetailBuildResult } from './detail-build-protocol';

export interface DetailBuildClient {
  build(request: DetailBuildRequest): Promise<DetailBuildResult>;
  dispose(): void;
}

export const DETAIL_BUILD_TIMEOUT_MS = 30000;
export const DETAIL_BUILD_CLIENT = new InjectionToken<DetailBuildClient>('DetailBuildClient');

export function createWorkerDetailBuildClient(factory: () => Worker): DetailBuildClient {
  let pending: { fail(error: Error): void } | null = null;
  return {
    build(request) {
      if (pending) return Promise.reject(new Error('Detail creation is busy'));
      return new Promise((resolve, reject) => {
        let worker: Worker;
        try { worker = factory(); } catch (error) { reject(error); return; }
        let done = false;
        const finish = (error?: Error, result?: DetailBuildResult) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try { worker.terminate(); } catch (failure) {
            error = failure instanceof Error ? failure : new Error('Detail worker could not be terminated');
          }
          pending = null;
          if (error) reject(error); else resolve(result!);
        };
        const timer = setTimeout(() => finish(new Error('Detail creation timed out')), DETAIL_BUILD_TIMEOUT_MS);
        pending = { fail: (error) => finish(error) };
        worker.addEventListener('message', (event: MessageEvent<unknown>) => {
          const value = event.data;
          if (!value || typeof value !== 'object') { finish(new Error('Invalid detail worker reply')); return; }
          const reply = value as { ok?: unknown; result?: DetailBuildResult; error?: unknown };
          if (reply.ok !== true) {
            finish(new Error(typeof reply.error === 'string' ? reply.error : 'Detail creation failed'));
            return;
          }
          const result = reply.result;
          if (!validResult(result, request)) {
            finish(new Error('Invalid detail worker reply'));
            return;
          }

          function validResult(value: DetailBuildResult | undefined, request: DetailBuildRequest): value is DetailBuildResult {
            if (!value || !(value.blob instanceof Blob) || value.blob.size === 0 || value.blob.size > 16 * 1024 * 1024) return false;
            if (!request.openNow) return true;
            const project = value.project, render = value.render;
            if (!project || !render) return false;
            const width = request.options.area.width * request.options.scale;
            const height = request.options.area.height * request.options.scale;
            const columns = Math.ceil(width / 4), rows = Math.ceil(height / 4), cells = columns * rows;
            return project.version === 1 && project.width === width && project.height === height && project.cellSize === 4 &&
              project.columns === columns && project.rows === rows && project.terrain instanceof Uint8Array &&
              project.biome instanceof Uint8Array && project.terrain.length === cells && project.biome.length === cells &&
              (project.wilds === undefined || (project.wilds instanceof Uint8Array && project.wilds.length === cells)) &&
              (project.cracks === undefined || (project.cracks instanceof Uint8Array && project.cracks.length === cells &&
                project.cracks.every((c, i) => c === 0 || (c === 1 && project.terrain[i] === TerrainCode.Land)))) &&
              Array.isArray(project.symbols) && Array.isArray(project.paths) && Array.isArray(project.labels) &&
              Array.isArray(project.regions) && project.settings?.name === request.options.name &&
              render.raster?.width === columns && render.raster.height === rows &&
              render.raster.data instanceof Uint8ClampedArray && render.raster.data.length === cells * 4 &&
              !!render.coastline && render.coastline.geometry?.width === width && render.coastline.geometry.height === height;
          }
          finish(undefined, result);
        });
        worker.addEventListener('error', () => finish(new Error('Detail worker failed')));
        worker.addEventListener('messageerror', () => finish(new Error('Detail worker reply could not be read')));
        try {
          // Structured clone captures committed source data, without detaching live world buffers.
          worker.postMessage(request);
        } catch (error) {
          finish(error instanceof Error ? error : new Error('Detail request could not be sent'));
        }
      });
    },
    dispose() {
      pending?.fail(new Error('Detail creation disposed'));
    },
  };
}
