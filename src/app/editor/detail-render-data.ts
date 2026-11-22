import type { MapProject } from '../map/map-project';
import type { CoastlineLayers } from '../map/coastline-cap';
import type { PixelBuffer } from '../map/raster-renderer';

export interface DetailRenderData {
  raster: PixelBuffer;
  coastline: CoastlineLayers;
  masks?: Partial<Record<'land' | 'water', PixelBuffer>>;
}

const prepared = new WeakMap<MapProject, DetailRenderData>();

export function prepareDetailRender(project: MapProject, data: DetailRenderData): void {
  prepared.set(project, data);
}

export function takeDetailRender(project: MapProject): DetailRenderData | undefined {
  const data = prepared.get(project);
  prepared.delete(project);
  return data;
}
