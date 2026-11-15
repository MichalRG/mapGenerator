import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject, type MapProject } from './map-project';
import { cellColor, renderMapImage, type PixelBuffer } from './raster-renderer';

const SENTINEL = 77;

function makeBuffer(width: number, height: number, length = width * height * 4): PixelBuffer {
  const data = new Uint8ClampedArray(length);
  data.fill(SENTINEL);
  return { data, width, height };
}

function pixel(buffer: PixelBuffer, x: number, y: number): number[] {
  const o = (y * buffer.width + x) * 4;
  return Array.from(buffer.data.slice(o, o + 4));
}

/** Every cell gets a distinct-looking mix of terrain and biome, so cropping or stretching shows up. */
function patterned(width: number, height: number): MapProject {
  const p = createMapProject({ width, height });
  for (let i = 0; i < p.terrain.length; i++) {
    const terrain = i % 3;
    p.terrain[i] = terrain;
    p.biome[i] = terrain === TerrainCode.Land ? (i >> 1) % 8 : BiomeCode.None;
  }
  return p;
}

function expectedPixel(project: MapProject, x: number, y: number): number[] {
  const i = Math.floor(y / 4) * project.columns + Math.floor(x / 4);
  return [...cellColor(project.terrain[i], project.biome[i]), 255];
}

/** Counts mismatching pixels instead of asserting 600k times. */
function mismatches(project: MapProject, buffer: PixelBuffer): number {
  let bad = 0;
  for (let y = 0; y < project.height; y++) {
    for (let x = 0; x < project.width; x++) {
      const o = (y * buffer.width + x) * 4;
      const [r, g, b, a] = expectedPixel(project, x, y);
      if (
        buffer.data[o] !== r ||
        buffer.data[o + 1] !== g ||
        buffer.data[o + 2] !== b ||
        buffer.data[o + 3] !== a
      ) {
        bad++;
      }
    }
  }
  return bad;
}

function untouched(buffer: PixelBuffer): boolean {
  return buffer.data.every((v) => v === SENTINEL);
}

describe('renderMapImage', () => {
  it('writes each pixel as the colour of its cell with alpha 255', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(24, 16);
    renderMapImage(project, buffer);
    expect(mismatches(project, buffer)).toBe(0);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 24; x++) {
        expect(pixel(buffer, x, y)[3]).toBe(255);
      }
    }
  });

  it('draws the default map as a uniform sea colour', () => {
    const project = createMapProject({ width: 16, height: 8 });
    const buffer = makeBuffer(16, 8);
    renderMapImage(project, buffer);
    const sea = [...cellColor(TerrainCode.Sea, BiomeCode.None), 255];
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 16; x++) {
        expect(pixel(buffer, x, y)).toEqual(sea);
      }
    }
  });

  it('draws every 4x4 cell block as one uniform colour', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(24, 16);
    renderMapImage(project, buffer);
    for (let row = 0; row < project.rows; row++) {
      for (let col = 0; col < project.columns; col++) {
        const first = pixel(buffer, col * 4, row * 4);
        for (let dy = 0; dy < 4; dy++) {
          for (let dx = 0; dx < 4; dx++) {
            expect(pixel(buffer, col * 4 + dx, row * 4 + dy), `cell ${col},${row}`).toEqual(first);
          }
        }
      }
    }
  });

  it('keeps neighbouring cells sharp, with no blending across a cell edge', () => {
    const project = createMapProject({ width: 8, height: 4 });
    project.terrain[0] = TerrainCode.Land;
    project.biome[0] = BiomeCode.Forest;
    project.terrain[1] = TerrainCode.Water;
    const buffer = makeBuffer(8, 4);
    renderMapImage(project, buffer);
    const forest = [...cellColor(TerrainCode.Land, BiomeCode.Forest), 255];
    const water = [...cellColor(TerrainCode.Water, BiomeCode.None), 255];
    expect(pixel(buffer, 3, 0)).toEqual(forest);
    expect(pixel(buffer, 4, 0)).toEqual(water);
    expect(pixel(buffer, 3, 3)).toEqual(forest);
    expect(pixel(buffer, 4, 3)).toEqual(water);
  });

  it('crops the last cell column and row of a 1001x603 map instead of stretching them', () => {
    const project = patterned(1001, 603);
    expect(project.columns).toBe(251);
    expect(project.rows).toBe(151);
    const buffer = makeBuffer(1001, 603);
    renderMapImage(project, buffer);
    expect(mismatches(project, buffer)).toBe(0);
    // x = 996..999 belong to column 249 and only x = 1000 to column 250, so a stretched edge would differ.
    expect(pixel(buffer, 999, 0)).toEqual(expectedPixel(project, 996, 0));
    expect(pixel(buffer, 1000, 0)).toEqual(expectedPixel(project, 1000, 0));
    expect(pixel(buffer, 1000, 0)).not.toEqual(pixel(buffer, 999, 0));
    expect(pixel(buffer, 1000, 602)).toEqual(
      [...cellColor(project.terrain[150 * 251 + 250], project.biome[150 * 251 + 250]), 255],
    );
  });

  it('crops a map whose size is not a multiple of 4 in one direction only', () => {
    const wide = patterned(10, 8);
    const wideBuffer = makeBuffer(10, 8);
    renderMapImage(wide, wideBuffer);
    expect(mismatches(wide, wideBuffer)).toBe(0);

    const tall = patterned(8, 6);
    const tallBuffer = makeBuffer(8, 6);
    renderMapImage(tall, tallBuffer);
    expect(mismatches(tall, tallBuffer)).toBe(0);
  });

  it('renders a 1x1 map as one pixel', () => {
    const project = createMapProject({ width: 1, height: 1 });
    project.terrain[0] = TerrainCode.Land;
    project.biome[0] = BiomeCode.Snow;
    const buffer = makeBuffer(1, 1);
    renderMapImage(project, buffer);
    expect(pixel(buffer, 0, 0)).toEqual([...cellColor(TerrainCode.Land, BiomeCode.Snow), 255]);
  });

  it('writes nothing when the buffer width differs from the project width', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(25, 16);
    expect(() => renderMapImage(project, buffer)).not.toThrow();
    expect(untouched(buffer)).toBe(true);
  });

  it('writes nothing when the buffer height differs from the project height', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(24, 15);
    expect(() => renderMapImage(project, buffer)).not.toThrow();
    expect(untouched(buffer)).toBe(true);
  });

  it('writes nothing when the buffer data is shorter than width x height x 4', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(24, 16, 24 * 16 * 4 - 1);
    expect(() => renderMapImage(project, buffer)).not.toThrow();
    expect(untouched(buffer)).toBe(true);
  });

  it('writes nothing for the cell-sized buffer that renderCells would use', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(project.columns, project.rows);
    expect(() => renderMapImage(project, buffer)).not.toThrow();
    expect(untouched(buffer)).toBe(true);
  });

  it('does not write past width x height x 4 when the data array is longer', () => {
    const project = patterned(24, 16);
    const length = 24 * 16 * 4 + 16;
    const buffer = makeBuffer(24, 16, length);
    renderMapImage(project, buffer);
    expect(mismatches(project, buffer)).toBe(0);
    for (let i = 24 * 16 * 4; i < length; i++) {
      expect(buffer.data[i]).toBe(SENTINEL);
    }
  });

  it('does not change the project rasters', () => {
    const project = patterned(24, 16);
    const terrain = new Uint8Array(project.terrain);
    const biome = new Uint8Array(project.biome);
    renderMapImage(project, makeBuffer(24, 16));
    expect(Array.from(project.terrain)).toEqual(Array.from(terrain));
    expect(Array.from(project.biome)).toEqual(Array.from(biome));
  });

  it('overwrites earlier pixel content so rendering twice gives the same image', () => {
    const project = patterned(24, 16);
    const buffer = makeBuffer(24, 16);
    renderMapImage(project, buffer);
    const first = new Uint8ClampedArray(buffer.data);
    project.terrain.fill(TerrainCode.Sea);
    project.biome.fill(BiomeCode.None);
    renderMapImage(project, buffer);
    expect(Array.from(buffer.data)).not.toEqual(Array.from(first));
    expect(mismatches(project, buffer)).toBe(0);
  });
});
