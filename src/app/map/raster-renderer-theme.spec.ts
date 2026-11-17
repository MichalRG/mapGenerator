import { BiomeCode, TerrainCode } from './catalog';
import { CELL_SIZE, createMapProject, type CellRect, type MapProject } from './map-project';
import { cellColor, renderCells, renderMapImage, type PixelBuffer } from './raster-renderer';
import { MAP_THEMES, type MapTheme } from './themes';

/**
 * The theme reaches the raster: renderCells(project, buffer, rect?, theme) and renderMapImage(project,
 * buffer, theme) write cellColor(terrain, biome, theme) with alpha 255. Theme arguments go through local
 * casts so these specs compile before the production signatures widen. Rasters are compared byte by
 * byte, never with a deep toEqual.
 */

type Rgb = readonly [number, number, number];
const cellColorT = cellColor as unknown as (t: number, b: number, theme?: MapTheme) => Rgb;
const renderCellsT = renderCells as unknown as (
  project: MapProject,
  buffer: PixelBuffer,
  rect?: CellRect,
  theme?: MapTheme,
) => void;
const renderMapImageT = renderMapImage as unknown as (project: MapProject, buffer: PixelBuffer, theme?: MapTheme) => void;

function buffer(width: number, height: number, fill = 0): PixelBuffer {
  return { data: new Uint8ClampedArray(width * height * 4).fill(fill), width, height };
}

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** A 12 x 8-cell map whose cells cover every terrain and biome code. */
function mixedProject(): MapProject {
  const project = createMapProject({ width: 12 * CELL_SIZE, height: 8 * CELL_SIZE });
  for (let i = 0; i < project.terrain.length; i++) {
    project.terrain[i] = i % 3;
    project.biome[i] = (i * 5) % 8;
  }
  return project;
}

function pixel(buf: PixelBuffer, x: number, y: number): number[] {
  const o = (y * buf.width + x) * 4;
  return [buf.data[o], buf.data[o + 1], buf.data[o + 2], buf.data[o + 3]];
}

describe('renderCells with a theme', () => {
  it('writes the Coloured bytes when the theme is omitted, undefined or coloured', () => {
    const project = mixedProject();
    const omitted = buffer(project.columns, project.rows);
    const explicit = buffer(project.columns, project.rows);
    const undef = buffer(project.columns, project.rows);
    renderCellsT(project, omitted);
    renderCellsT(project, explicit, undefined, 'coloured');
    renderCellsT(project, undef, undefined, undefined);
    expect(sameBytes(omitted.data, explicit.data)).toBe(true);
    expect(sameBytes(omitted.data, undef.data)).toBe(true);
  });

  it('writes cellColor of the theme with alpha 255 for every cell, in every theme', () => {
    const project = mixedProject();
    for (const theme of MAP_THEMES) {
      const buf = buffer(project.columns, project.rows);
      renderCellsT(project, buf, undefined, theme);
      for (let i = 0; i < project.terrain.length; i++) {
        const [r, g, b] = cellColorT(project.terrain[i], project.biome[i], theme);
        const o = i * 4;
        expect([buf.data[o], buf.data[o + 1], buf.data[o + 2], buf.data[o + 3]], `${theme} cell ${i}`).toEqual([r, g, b, 255]);
      }
    }
  });

  it('writes different bytes in Parchment and Monochrome than in Coloured', () => {
    const project = mixedProject();
    const base = buffer(project.columns, project.rows);
    renderCellsT(project, base, undefined, 'coloured');
    for (const theme of ['parchment', 'monochrome'] as const) {
      const buf = buffer(project.columns, project.rows);
      renderCellsT(project, buf, undefined, theme);
      expect(sameBytes(buf.data, base.data), theme).toBe(false);
    }
  });

  it('repaints only the cells of the rect in the theme and leaves the other pixels alone', () => {
    const project = mixedProject();
    const rect: CellRect = { minCol: 2, minRow: 1, maxCol: 5, maxRow: 3 };
    for (const theme of MAP_THEMES) {
      const buf = buffer(project.columns, project.rows, 7);
      renderCellsT(project, buf, rect, theme);
      for (let row = 0; row < project.rows; row++) {
        for (let col = 0; col < project.columns; col++) {
          const inside = col >= rect.minCol && col <= rect.maxCol && row >= rect.minRow && row <= rect.maxRow;
          const idx = row * project.columns + col;
          const expected = inside ? [...cellColorT(project.terrain[idx], project.biome[idx], theme), 255] : [7, 7, 7, 7];
          expect(pixel(buf, col, row), `${theme} ${col},${row}`).toEqual(expected);
        }
      }
    }
  });
});

describe('renderMapImage with a theme', () => {
  it('writes the Coloured bytes when the theme is omitted or coloured', () => {
    const project = mixedProject();
    const omitted = buffer(project.width, project.height);
    const explicit = buffer(project.width, project.height);
    renderMapImageT(project, omitted);
    renderMapImageT(project, explicit, 'coloured');
    expect(sameBytes(omitted.data, explicit.data)).toBe(true);
  });

  it('draws every pixel in cellColor of its cell for the theme, with alpha 255', () => {
    const project = mixedProject();
    for (const theme of MAP_THEMES) {
      const buf = buffer(project.width, project.height);
      renderMapImageT(project, buf, theme);
      for (let y = 0; y < project.height; y++) {
        for (let x = 0; x < project.width; x++) {
          const idx = Math.floor(y / CELL_SIZE) * project.columns + Math.floor(x / CELL_SIZE);
          const expected = [...cellColorT(project.terrain[idx], project.biome[idx], theme), 255];
          expect(pixel(buf, x, y), `${theme} ${x},${y}`).toEqual(expected);
        }
      }
    }
  });

  it('crops the last cell column and row of a 10 x 6 map in every theme', () => {
    const project = createMapProject({ width: 10, height: 6 });
    for (let i = 0; i < project.terrain.length; i++) project.terrain[i] = i % 3;
    for (const theme of MAP_THEMES) {
      const buf = buffer(10, 6);
      renderMapImageT(project, buf, theme);
      for (let y = 0; y < 6; y++) {
        for (let x = 0; x < 10; x++) {
          const idx = Math.floor(y / CELL_SIZE) * project.columns + Math.floor(x / CELL_SIZE);
          expect(pixel(buf, x, y), `${theme} ${x},${y}`).toEqual([...cellColorT(project.terrain[idx], project.biome[idx], theme), 255]);
        }
      }
    }
  });

  it('keeps the cells sharp: a Parchment image has only the colours of the Parchment cells', () => {
    const project = createMapProject({ width: 16, height: 8 });
    project.terrain[0] = TerrainCode.Land;
    project.biome[0] = BiomeCode.Forest;
    const buf = buffer(16, 8);
    renderMapImageT(project, buf, 'parchment');
    const allowed = new Set([
      [...cellColorT(TerrainCode.Land, BiomeCode.Forest, 'parchment'), 255].join(','),
      [...cellColorT(TerrainCode.Sea, BiomeCode.None, 'parchment'), 255].join(','),
    ]);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) expect(allowed.has(pixel(buf, x, y).join(','))).toBe(true);
  });

  it('leaves a buffer of the wrong size untouched in every theme', () => {
    const project = mixedProject();
    for (const theme of MAP_THEMES) {
      const wrong = buffer(project.width + 1, project.height, 9);
      renderMapImageT(project, wrong, theme);
      for (let i = 0; i < wrong.data.length; i++) {
        if (wrong.data[i] !== 9) throw new Error(`${theme}: byte ${i} changed`);
      }
    }
  });
});
