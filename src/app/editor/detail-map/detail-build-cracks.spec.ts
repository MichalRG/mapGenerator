import { createWorkerDetailBuildClient } from './detail-build-client';
import type { DetailBuildRequest } from './detail-build-protocol';
import { buildDetailProject } from '../../map/detail-project';
import { createMapProject } from '../../map/map-project';
import { TerrainCode, BiomeCode } from '../../map/catalog';
import { buildCoastline } from '../../map/coastline';

it('detail worker accepts valid cracks and rejects malformed rasters before returning an installable result', async () => {
  const source = createMapProject({ width: 128, height: 128 });
  source.terrain.fill(TerrainCode.Land); source.biome.fill(BiomeCode.Grass);
  const request: DetailBuildRequest = {
    source, options: { name: 'Detail', area: { x: 0, y: 0, width: 64, height: 64 }, scale: 2, addCoastlineDetail: false }, openNow: true,
  };
  const project = buildDetailProject(source, request.options), cells = project.terrain.length;
  project.terrain[cells - 1] = TerrainCode.Sea; project.biome[cells - 1] = BiomeCode.None;
  const valid = new Uint8Array(cells); valid[0] = 1;
  const badCode = valid.slice(); badCode[0] = 2;
  const badSea = valid.slice(); badSea[cells - 1] = 1;
  for (const cracks of [valid, new Array(cells).fill(0), new Uint8Array(cells - 1), badCode, badSea]) {
    let receive!: (event: MessageEvent) => void;
    const worker = { terminate() {}, postMessage() {}, addEventListener(type: string, handler: (event: MessageEvent) => void) {
      if (type === 'message') receive = handler;
    } } as unknown as Worker;
    const client = createWorkerDetailBuildClient(() => worker);
    const pending = client.build(request);
    const outcome = pending.then(() => 'accepted', () => 'rejected');
    receive({ data: { ok: true, result: {
      blob: new Blob(['project']), project: { ...project, cracks },
      render: { raster: { width: project.columns, height: project.rows, data: new Uint8ClampedArray(cells * 4) },
        coastline: { geometry: buildCoastline(project) } },
    } } } as MessageEvent);
    expect(await outcome).toBe(cracks === valid ? 'accepted' : 'rejected'); client.dispose();
  }
});
