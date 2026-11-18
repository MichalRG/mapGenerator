import { CELL_SIZE, createMapProject } from './map-project';
import { rasterDisplay } from './raster-display';

/**
 * P1 DEBT D1: the display rule of the editor canvas raster. Every raster cell covers exactly CELL_SIZE
 * map units, so the displayed image is columns x rows cells (never stretched to the map size) and the
 * visible part is the map rectangle: the last column and row are cropped at the map edge, as in Export
 * PNG. The function is pure; the projects below come from createMapProject, so columns and rows are the
 * ones the application really uses.
 */

interface DisplaySize {
  readonly width: number;
  readonly height: number;
}

/** The sizes of the table tests: multiples of 4, cropped on one axis, on both axes, tiny and maximal. */
const SIZES: readonly DisplaySize[] = [
  { width: 2048, height: 2048 },
  { width: 2046, height: 2042 },
  { width: 2048, height: 2042 },
  { width: 2046, height: 2048 },
  { width: 8192, height: 8192 },
  { width: 1, height: 1 },
  { width: 3, height: 4 },
  { width: 4, height: 5 },
  { width: 5, height: 8 },
  { width: 2045, height: 2047 },
];

describe('rasterDisplay', () => {
  it('sizes a 2046 x 2042 map to 2048 x 2044 and clips it to the map', () => {
    const project = createMapProject({ width: 2046, height: 2042 });
    expect(project.columns).toBe(512);
    expect(project.rows).toBe(511);
    const display = rasterDisplay(project);
    expect(display.imageWidth).toBe(2048);
    expect(display.imageHeight).toBe(2044);
    expect(display.clip).toEqual({ x: 0, y: 0, width: 2046, height: 2042 });
    expect(display.cropped).toBe(true);
  });

  it('shows a 2048 x 2048 map as an uncropped image with a clip equal to the image', () => {
    const display = rasterDisplay(createMapProject({ width: 2048, height: 2048 }));
    expect(display.imageWidth).toBe(2048);
    expect(display.imageHeight).toBe(2048);
    expect(display.clip).toEqual({ x: 0, y: 0, width: 2048, height: 2048 });
    expect(display.cropped).toBe(false);
  });

  it('gives a 1 x 1 map a 4 x 4 image clipped to 1 x 1', () => {
    const project = createMapProject({ width: 1, height: 1 });
    expect(project.columns).toBe(1);
    expect(project.rows).toBe(1);
    const display = rasterDisplay(project);
    expect(display.imageWidth).toBe(CELL_SIZE);
    expect(display.imageHeight).toBe(CELL_SIZE);
    expect(display.clip).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(display.cropped).toBe(true);
  });

  it('crops only the axis whose map size is not a multiple of 4', () => {
    const wide = rasterDisplay(createMapProject({ width: 2046, height: 2048 }));
    expect([wide.imageWidth, wide.imageHeight]).toEqual([2048, 2048]);
    expect(wide.clip).toEqual({ x: 0, y: 0, width: 2046, height: 2048 });
    expect(wide.cropped).toBe(true);

    const tall = rasterDisplay(createMapProject({ width: 2048, height: 2042 }));
    expect([tall.imageWidth, tall.imageHeight]).toEqual([2048, 2044]);
    expect(tall.clip).toEqual({ x: 0, y: 0, width: 2048, height: 2042 });
    expect(tall.cropped).toBe(true);
  });

  it('keeps the image whole cells, never smaller than the map and less than one cell larger', () => {
    for (const size of SIZES) {
      const project = createMapProject(size);
      const display = rasterDisplay(project);
      const label = `${size.width} x ${size.height}`;
      expect(display.imageWidth, `${label} image width`).toBe(project.columns * CELL_SIZE);
      expect(display.imageHeight, `${label} image height`).toBe(project.rows * CELL_SIZE);
      expect(display.imageWidth, `${label} not narrower than the map`).toBeGreaterThanOrEqual(size.width);
      expect(display.imageHeight, `${label} not shorter than the map`).toBeGreaterThanOrEqual(size.height);
      expect(display.imageWidth - size.width, `${label} width excess`).toBeLessThan(CELL_SIZE);
      expect(display.imageHeight - size.height, `${label} height excess`).toBeLessThan(CELL_SIZE);
    }
  });

  it('clips every map to its own rectangle and marks it cropped exactly when the image differs from the map', () => {
    for (const size of SIZES) {
      const display = rasterDisplay(createMapProject(size));
      const label = `${size.width} x ${size.height}`;
      expect(display.clip, `${label} clip`).toEqual({ x: 0, y: 0, width: size.width, height: size.height });
      const differs = display.imageWidth !== size.width || display.imageHeight !== size.height;
      expect(display.cropped, `${label} cropped`).toBe(differs);
    }
  });
});
