import type { MapProject } from '../../map/map-project';
import type { DetailOptions } from '../../map/detail-options';
import type { DetailRenderData } from '../detail-render-data';

export interface DetailBuildRequest {
  source: MapProject;
  options: DetailOptions;
  openNow: boolean;
}

export interface DetailBuildResult {
  blob: Blob;
  project?: MapProject;
  render?: DetailRenderData;
}
