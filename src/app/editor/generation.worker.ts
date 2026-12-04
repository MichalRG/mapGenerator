import { handleGenerationRequest } from './generation-protocol';

// The landmass generation worker: answers each request message and transfers the raster buffers.
// The options-object postMessage form type-checks under both the 'webworker' and the 'dom' libs.
self.addEventListener('message', (event: MessageEvent<unknown>) => {
  const response = handleGenerationRequest(event.data);
  if (response.ok) {
    self.postMessage(response, {
      transfer: [
        response.terrain.buffer as ArrayBuffer,
        response.biome.buffer as ArrayBuffer,
        ...(response.wilds ? [response.wilds.buffer as ArrayBuffer] : []),
      ],
    });
  } else {
    self.postMessage(response);
  }
});
