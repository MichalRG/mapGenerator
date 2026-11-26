import { buildDetailProject } from '../../map/detail-project';
import { serializeProject, parseProjectFile, MAX_PROJECT_FILE_BYTES, PROJECT_FILE_TOO_LARGE_REASON } from '../../map/project-file';
import { renderCells, renderHiddenTerrainMask, type PixelBuffer } from '../../map/raster-renderer';
import { buildCoastlineLayers } from '../../map/coastline-cap';
import { projectTheme } from '../../map/themes';
import type { DetailBuildRequest, DetailBuildResult } from './detail-build-protocol';

addEventListener('message', (event: MessageEvent<DetailBuildRequest>) => {
  try {
    const request = event.data;
    const built = buildDetailProject(request.source, request.options);
    const text = serializeProject(built);
    const blob = new Blob([text], { type: 'application/json' });
    if (blob.size > MAX_PROJECT_FILE_BYTES) throw new Error(PROJECT_FILE_TOO_LARGE_REASON);
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error);
    const project = parsed.project;
    const result: DetailBuildResult = { blob };
    const transfer: Transferable[] = [];
    if (request.openNow) {
      project.paths.forEach((path, index) => {
        const color = built.paths[index].color;
        if (color !== undefined) path.color = color;
      });
      const raster = { width: project.columns, height: project.rows, data: new Uint8ClampedArray(project.columns * project.rows * 4) };
      renderCells(project, raster, undefined, projectTheme(project));
      result.project = project;
      result.render = { raster, coastline: buildCoastlineLayers(project, projectTheme(project)) };
      transfer.push(project.terrain.buffer, project.biome.buffer, raster.data.buffer);
      const masks: Partial<Record<'land' | 'water', PixelBuffer>> = {};
      for (const area of ['land', 'water'] as const) if (project.settings.hiddenLayers?.includes(area)) {
        const mask = { width: project.columns, height: project.rows, data: new Uint8ClampedArray(raster.data.length) };
        renderHiddenTerrainMask(project, mask, undefined, area);
        masks[area] = mask;
        transfer.push(mask.data.buffer);
      }
      result.render.masks = masks;
    }
    postMessage({ ok: true, result }, transfer);
  } catch (error) {
    postMessage({ ok: false, error: error instanceof Error ? error.message : 'Detail creation failed' });
  }
});
