import { TerrainCode } from './catalog';
import { HIDDEN_LAYER_COLOR, type TerrainVisibility } from './layers';
import { CELL_SIZE, createMapProject, type CellRect, type MapProject } from './map-project';
import {
  cellColor,
  renderCells,
  renderHiddenTerrainMask,
  renderMapImage,
  type PixelBuffer,
} from './raster-renderer';
import { MAP_THEMES, type MapTheme } from './themes';

/**
 * Terrain drawing with layer visibility (P1 LAYERS L1, AC17), shared by the canvas and Export PNG.
 * renderCells(project, buffer, rect?, theme?, visibility?) and renderMapImage(project, buffer, theme?,
 * visibility?) take an optional TerrainVisibility ({land, water}, true = shown). Omitted or all-visible
 * gives the base bytes; a hidden class gets the one opaque HIDDEN_LAYER_COLOR. renderHiddenTerrainMask
 * writes that colour on the cells of one class and transparent black elsewhere, for the canvas, which
 * lays the masks over the full-colour raster. New arguments go through local casts, so these specs
 * compile against the base signatures. Rasters are compared byte by byte, never with a deep toEqual.
 */

type Rgb = readonly [number, number, number];
type Area = 'land' | 'water';

const renderCellsV = renderCells as unknown as (
  project: MapProject,
  buffer: PixelBuffer,
  rect?: CellRect,
  theme?: MapTheme,
  visibility?: TerrainVisibility,
) => void;
const renderMapImageV = renderMapImage as unknown as (
  project: MapProject,
  buffer: PixelBuffer,
  theme?: MapTheme,
  visibility?: TerrainVisibility,
) => void;
const maskV = renderHiddenTerrainMask as unknown as (
  project: MapProject,
  buffer: PixelBuffer,
  rect: CellRect | undefined,
  area: Area,
) => void;

const SHOWN: TerrainVisibility = { land: true, water: true };
const NO_LAND: TerrainVisibility = { land: false, water: true };
const NO_WATER: TerrainVisibility = { land: true, water: false };
const NONE: TerrainVisibility = { land: false, water: false };

const HIDDEN: Rgb = [
  parseInt(HIDDEN_LAYER_COLOR.slice(1, 3), 16),
  parseInt(HIDDEN_LAYER_COLOR.slice(3, 5), 16),
  parseInt(HIDDEN_LAYER_COLOR.slice(5, 7), 16),
];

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

function pixelAt(buf: PixelBuffer, x: number, y: number): number[] {
  const o = (y * buf.width + x) * 4;
  return [buf.data[o], buf.data[o + 1], buf.data[o + 2], buf.data[o + 3]];
}

function cellHidden(terrain: number, visibility: TerrainVisibility): boolean {
  return terrain === TerrainCode.Land ? !visibility.land : !visibility.water;
}

/** The expected RGBA of one cell under a visibility. */
function expectedCell(project: MapProject, index: number, theme: MapTheme, visibility: TerrainVisibility): number[] {
  const terrain = project.terrain[index];
  if (cellHidden(terrain, visibility)) return [...HIDDEN, 255];
  return [...cellColor(terrain, project.biome[index], theme), 255];
}

describe('renderCells with terrain visibility', () => {
  it('writes the base bytes when the visibility is omitted, undefined or all shown, in every theme', () => {
    const project = mixedProject();
    for (const theme of MAP_THEMES) {
      const base = buffer(project.columns, project.rows);
      const undef = buffer(project.columns, project.rows);
      const shown = buffer(project.columns, project.rows);
      renderCellsV(project, base, undefined, theme);
      renderCellsV(project, undef, undefined, theme, undefined);
      renderCellsV(project, shown, undefined, theme, SHOWN);
      expect(sameBytes(base.data, undef.data), theme).toBe(true);
      expect(sameBytes(base.data, shown.data), theme).toBe(true);
      // Anchor: a hidden class does change the bytes.
      const hidden = buffer(project.columns, project.rows);
      renderCellsV(project, hidden, undefined, theme, NONE);
      expect(sameBytes(base.data, hidden.data), `${theme} hidden differs`).toBe(false);
    }
  });

  it('paints every Land cell of every biome in the hidden colour and keeps Sea and Water when Land is hidden', () => {
    const project = mixedProject();
    for (const theme of MAP_THEMES) {
      const out = buffer(project.columns, project.rows);
      renderCellsV(project, out, undefined, theme, NO_LAND);
      let lands = 0;
      let others = 0;
      for (let i = 0; i < project.terrain.length; i++) {
        const o = i * 4;
        expect(Array.from(out.data.subarray(o, o + 4)), `${theme} cell ${i}`).toEqual(expectedCell(project, i, theme, NO_LAND));
        if (project.terrain[i] === TerrainCode.Land) lands++;
        else others++;
      }
      expect(lands).toBeGreaterThan(0);
      expect(others).toBeGreaterThan(0);
    }
  });

  it('paints every Sea and Water cell in the hidden colour and keeps Land when Water is hidden', () => {
    const project = mixedProject();
    for (const theme of MAP_THEMES) {
      const out = buffer(project.columns, project.rows);
      renderCellsV(project, out, undefined, theme, NO_WATER);
      for (let i = 0; i < project.terrain.length; i++) {
        const o = i * 4;
        expect(Array.from(out.data.subarray(o, o + 4)), `${theme} cell ${i}`).toEqual(expectedCell(project, i, theme, NO_WATER));
      }
    }
  });

  it('paints every cell in the hidden colour when both are hidden, with alpha 255', () => {
    const project = mixedProject();
    const out = buffer(project.columns, project.rows);
    renderCellsV(project, out, undefined, 'parchment', NONE);
    for (let i = 0; i < project.terrain.length; i++) {
      expect(Array.from(out.data.subarray(i * 4, i * 4 + 4)), `cell ${i}`).toEqual([...HIDDEN, 255]);
    }
  });

  it('writes only inside the rectangle when a rectangle is given', () => {
    const project = mixedProject();
    const rect: CellRect = { minCol: 2, minRow: 1, maxCol: 5, maxRow: 3 };
    const out = buffer(project.columns, project.rows, 9);
    renderCellsV(project, out, rect, 'coloured', NO_LAND);
    for (let row = 0; row < project.rows; row++) {
      for (let col = 0; col < project.columns; col++) {
        const i = row * project.columns + col;
        const inside = col >= rect.minCol && col <= rect.maxCol && row >= rect.minRow && row <= rect.maxRow;
        const actual = Array.from(out.data.subarray(i * 4, i * 4 + 4));
        expect(actual, `col ${col} row ${row}`).toEqual(inside ? expectedCell(project, i, 'coloured', NO_LAND) : [9, 9, 9, 9]);
      }
    }
  });
});

describe('renderMapImage with terrain visibility', () => {
  const sizes: Array<[number, number]> = [
    [12 * CELL_SIZE, 8 * CELL_SIZE],
    [50, 34],
  ];

  function projectOf(width: number, height: number): MapProject {
    const project = createMapProject({ width, height });
    for (let i = 0; i < project.terrain.length; i++) {
      project.terrain[i] = i % 3;
      project.biome[i] = (i * 5) % 8;
    }
    return project;
  }

  it('writes the base bytes when the visibility is omitted, undefined or all shown, in every theme', () => {
    for (const [w, h] of sizes) {
      const project = projectOf(w, h);
      for (const theme of MAP_THEMES) {
        const base = buffer(w, h);
        const undef = buffer(w, h);
        const shown = buffer(w, h);
        renderMapImageV(project, base, theme);
        renderMapImageV(project, undef, theme, undefined);
        renderMapImageV(project, shown, theme, SHOWN);
        expect(sameBytes(base.data, undef.data), `${theme} ${w}x${h}`).toBe(true);
        expect(sameBytes(base.data, shown.data), `${theme} ${w}x${h}`).toBe(true);
        // Anchor: a hidden class does change the bytes.
        const hidden = buffer(w, h);
        renderMapImageV(project, hidden, theme, NONE);
        expect(sameBytes(base.data, hidden.data), `${theme} ${w}x${h} hidden differs`).toBe(false);
      }
    }
  });

  it('gives every pixel the colour of its cell under each visibility, including cropped edge cells', () => {
    const cases: Array<[string, TerrainVisibility]> = [
      ['land hidden', NO_LAND],
      ['water hidden', NO_WATER],
      ['both hidden', NONE],
    ];
    for (const [w, h] of sizes) {
      const project = projectOf(w, h);
      for (const theme of MAP_THEMES) {
        for (const [name, visibility] of cases) {
          const out = buffer(w, h);
          renderMapImageV(project, out, theme, visibility);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const index = Math.floor(y / CELL_SIZE) * project.columns + Math.floor(x / CELL_SIZE);
              expect(pixelAt(out, x, y), `${name} ${theme} ${w}x${h} at ${x},${y}`).toEqual(expectedCell(project, index, theme, visibility));
            }
          }
        }
      }
    }
  });
});

describe('renderHiddenTerrainMask', () => {
  it('writes the hidden colour opaque on the cells of the area and transparent black elsewhere', () => {
    const project = mixedProject();
    for (const area of ['land', 'water'] as const) {
      const out = buffer(project.columns, project.rows, 7);
      maskV(project, out, undefined, area);
      for (let i = 0; i < project.terrain.length; i++) {
        const inArea = area === 'land' ? project.terrain[i] === TerrainCode.Land : project.terrain[i] !== TerrainCode.Land;
        expect(Array.from(out.data.subarray(i * 4, i * 4 + 4)), `${area} cell ${i}`).toEqual(inArea ? [...HIDDEN, 255] : [0, 0, 0, 0]);
      }
    }
  });

  it('writes only inside the rectangle when a rectangle is given', () => {
    const project = mixedProject();
    const rect: CellRect = { minCol: 3, minRow: 2, maxCol: 8, maxRow: 5 };
    const out = buffer(project.columns, project.rows, 7);
    maskV(project, out, rect, 'water');
    for (let row = 0; row < project.rows; row++) {
      for (let col = 0; col < project.columns; col++) {
        const i = row * project.columns + col;
        const inside = col >= rect.minCol && col <= rect.maxCol && row >= rect.minRow && row <= rect.maxRow;
        const actual = Array.from(out.data.subarray(i * 4, i * 4 + 4));
        if (!inside) {
          expect(actual, `col ${col} row ${row}`).toEqual([7, 7, 7, 7]);
        } else {
          const water = project.terrain[i] !== TerrainCode.Land;
          expect(actual, `col ${col} row ${row}`).toEqual(water ? [...HIDDEN, 255] : [0, 0, 0, 0]);
        }
      }
    }
  });

  it('lies over the full-colour raster exactly as the visibility render does', () => {
    const project = mixedProject();
    const cases: Array<[TerrainVisibility, Area[]]> = [
      [NO_LAND, ['land']],
      [NO_WATER, ['water']],
      [NONE, ['land', 'water']],
      [SHOWN, []],
    ];
    for (const theme of MAP_THEMES) {
      const full = buffer(project.columns, project.rows);
      renderCellsV(project, full, undefined, theme);
      for (const [visibility, areas] of cases) {
        const composed = buffer(project.columns, project.rows);
        composed.data.set(full.data);
        for (const area of areas) {
          const mask = buffer(project.columns, project.rows);
          maskV(project, mask, undefined, area);
          for (let o = 0; o < mask.data.length; o += 4) {
            if (mask.data[o + 3] === 255) {
              composed.data[o] = mask.data[o];
              composed.data[o + 1] = mask.data[o + 1];
              composed.data[o + 2] = mask.data[o + 2];
              composed.data[o + 3] = 255;
            }
          }
        }
        const direct = buffer(project.columns, project.rows);
        renderCellsV(project, direct, undefined, theme, visibility);
        expect(sameBytes(composed.data, direct.data), `${theme} land ${visibility.land} water ${visibility.water}`).toBe(true);
        // Anchor: hiding something changes the raster, so the masks are not composing nothing with nothing.
        expect(sameBytes(full.data, direct.data), `${theme} hiding changes the raster`).toBe(areas.length === 0);
      }
    }
  });
});
