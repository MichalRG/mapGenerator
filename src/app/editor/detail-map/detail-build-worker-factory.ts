import { createWorkerDetailBuildClient } from './detail-build-client';

export function createDetailBuildClient() {
  return createWorkerDetailBuildClient(() =>
    new Worker(new URL('./detail-build.worker', import.meta.url), { type: 'module' }));
}
