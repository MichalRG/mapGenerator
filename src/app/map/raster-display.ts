import { CELL_SIZE, type MapProject } from './map-project';

/** The visible map rectangle of the displayed raster, in map units. */
export interface RasterDisplayRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * How the editor canvas shows the terrain raster (P1 DEBT D1): the image is columns x rows whole cells of
 * exactly CELL_SIZE map units, and the clip is the map rectangle, so the last column and row are cropped
 * at the map edge exactly like Export PNG. `cropped` is false when the image already equals the map.
 */
export interface RasterDisplay {
  readonly imageWidth: number;
  readonly imageHeight: number;
  readonly clip: RasterDisplayRect;
  readonly cropped: boolean;
}

/** The displayed raster size and the crop to the map rectangle; pure. */
export function rasterDisplay(project: Pick<MapProject, 'width' | 'height' | 'columns' | 'rows'>): RasterDisplay {
  const imageWidth = project.columns * CELL_SIZE;
  const imageHeight = project.rows * CELL_SIZE;
  return {
    imageWidth,
    imageHeight,
    clip: { x: 0, y: 0, width: project.width, height: project.height },
    cropped: imageWidth !== project.width || imageHeight !== project.height,
  };
}
