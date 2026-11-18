import {
  DEFAULT_EXPORT_LAYOUT,
  DEFAULT_EXPORT_TILE_SIZE,
  EXPORT_LAYOUTS,
  EXPORT_TILE_SIZES,
  MAX_EXPORT_TILES,
  MAX_TILE_ARCHIVE_BYTES,
  MAX_TILED_EXPORT_PIXELS,
  TILED_EXPORT_SCALES,
  formatTileCount,
  formatTileGrid,
  isExportLayout,
  isExportTileSize,
  isTiledExportScale,
  singleScaleRefusal,
  tileArchiveName,
  tileFileName,
  tileGrid,
  tileManifest,
} from './export-tiles';

/**
 * The pure rules of the tiled export (P1 EXPORT X2, AC2 to AC6, AC14): the layouts, the tiled scales and
 * tile sizes, the grid with its caps, the refusal reasons, the tile and archive names and the manifest.
 * The functions are reached through local shapes, so no assertion depends on the declared parameter
 * types of the new module.
 */

interface TileShape {
  row: number;
  column: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface GridOkShape {
  ok: true;
  width: number;
  height: number;
  columns: number;
  rows: number;
  tiles: TileShape[];
}

interface GridFailShape {
  ok: false;
  reason: string;
}

type GridShape = GridOkShape | GridFailShape;

const grid = tileGrid as unknown as (mapWidth: unknown, mapHeight: unknown, scale: unknown, tileSize: unknown) => GridShape;
const fileName = tileFileName as unknown as (
  name: string,
  format: string,
  scale: number,
  row: number,
  column: number,
  rows: number,
  columns: number,
) => string;
const archiveName = tileArchiveName as unknown as (name: string, scale: number) => string;
const manifestText = tileManifest as unknown as (grid: unknown, scale: number, tileSize: number, format: string, name: string) => string;
const isLayout = isExportLayout as unknown as (value: unknown) => boolean;
const isTiledScale = isTiledExportScale as unknown as (value: unknown) => boolean;
const isTileSize = isExportTileSize as unknown as (value: unknown) => boolean;
const refusal = singleScaleRefusal as unknown as (scale: unknown) => string;

function okGrid(mapWidth: number, mapHeight: number, scale: number, tileSize: number): GridOkShape {
  const result = grid(mapWidth, mapHeight, scale, tileSize);
  if (!result.ok) throw new Error(`expected a grid, got: ${result.reason}`);
  return result;
}

function refused(mapWidth: number, mapHeight: number, scale: number, tileSize: number): string {
  const result = grid(mapWidth, mapHeight, scale, tileSize);
  if (result.ok) throw new Error('expected a refusal');
  return result.reason;
}

describe('the tiled export constants and guards', () => {
  it('offers the layouts single and tiles with single as the default, and accepts exactly those two strings', () => {
    expect(Array.from(EXPORT_LAYOUTS as readonly unknown[])).toEqual(['single', 'tiles']);
    expect(DEFAULT_EXPORT_LAYOUT as unknown).toBe('single');
    expect(isLayout('single')).toBe(true);
    expect(isLayout('tiles')).toBe(true);
    for (const bad of ['Tiles', 'tile', '', 'constructor', '__proto__', 'toString', 1, null, undefined, {}, ['tiles']]) {
      expect(isLayout(bad), String(bad)).toBe(false);
    }
  });

  it('accepts exactly the tiled scales 1, 2, 4 and 8', () => {
    expect(Array.from(TILED_EXPORT_SCALES as readonly unknown[])).toEqual([1, 2, 4, 8]);
    for (const good of [1, 2, 4, 8]) expect(isTiledScale(good), String(good)).toBe(true);
    for (const bad of [0, 3, 16, -1, 1.5, NaN, Infinity, '8', '8x', null, undefined, {}]) {
      expect(isTiledScale(bad), String(bad)).toBe(false);
    }
  });

  it('offers the tile sizes 2048 and 4096 with 4096 as the default, and accepts only those two numbers', () => {
    expect(Array.from(EXPORT_TILE_SIZES as readonly unknown[])).toEqual([2048, 4096]);
    expect(DEFAULT_EXPORT_TILE_SIZE as unknown).toBe(4096);
    expect(isTileSize(2048)).toBe(true);
    expect(isTileSize(4096)).toBe(true);
    for (const bad of [0, 1024, 8192, 4095, 2048.5, -4096, NaN, Infinity, '4096', null, undefined, {}]) {
      expect(isTileSize(bad), String(bad)).toBe(false);
    }
  });

  it('fixes the caps at 2^30 pixels, 256 tiles and a 2 GiB archive', () => {
    expect(MAX_TILED_EXPORT_PIXELS).toBe(1073741824);
    expect(MAX_EXPORT_TILES).toBe(256);
    expect(MAX_TILE_ARCHIVE_BYTES).toBe(2147483648);
  });

  it('says that 8x is available only for tiles, and nothing for the single-image scales', () => {
    expect(refusal(8)).toBe('8x is available only for tiles');
    for (const ok of [1, 2, 4]) expect(refusal(ok), String(ok)).toBe('');
  });
});

describe('tileGrid', () => {
  it('splits a 2048 map at 4x into 2 x 2 tiles of 4096 px in row-major order, rows and columns from 1', () => {
    const g = okGrid(2048, 2048, 4, 4096);
    expect([g.width, g.height, g.columns, g.rows]).toEqual([8192, 8192, 2, 2]);
    expect(g.tiles).toEqual([
      { row: 1, column: 1, x: 0, y: 0, width: 4096, height: 4096 },
      { row: 1, column: 2, x: 4096, y: 0, width: 4096, height: 4096 },
      { row: 2, column: 1, x: 0, y: 4096, width: 4096, height: 4096 },
      { row: 2, column: 2, x: 4096, y: 4096, width: 4096, height: 4096 },
    ]);
  });

  it('makes edge tiles smaller when the tile size does not divide the image, and covers every pixel exactly once', () => {
    const cases: Array<[number, number, number, number, number, number]> = [
      // mapWidth, mapHeight, scale, tileSize, columns, rows
      [10, 7, 2, 4, 5, 4],
      [13, 9, 4, 16, 4, 3],
      [5, 5, 1, 5, 1, 1],
      [5, 5, 1, 7, 1, 1],
      [6, 3, 8, 5, 10, 5],
    ];
    for (const [mw, mh, scale, tile, columns, rows] of cases) {
      const label = `${mw}x${mh} at ${scale}x in tiles of ${tile}`;
      const g = okGrid(mw, mh, scale, tile);
      const width = mw * scale;
      const height = mh * scale;
      expect([g.width, g.height], label).toEqual([width, height]);
      expect([g.columns, g.rows], label).toEqual([columns, rows]);
      expect(g.tiles.length, label).toBe(columns * rows);
      const cover = new Uint8Array(width * height);
      g.tiles.forEach((t: TileShape, index: number) => {
        // Row-major order, positions from the tile size, sizes within the tile size.
        expect([t.row, t.column], `${label} tile ${index}`).toEqual([Math.floor(index / columns) + 1, (index % columns) + 1]);
        expect([t.x, t.y], `${label} tile ${index}`).toEqual([(t.column - 1) * tile, (t.row - 1) * tile]);
        expect(t.width, label).toBe(Math.min(tile, width - t.x));
        expect(t.height, label).toBe(Math.min(tile, height - t.y));
        expect(t.width > 0 && t.height > 0, label).toBe(true);
        for (let yy = t.y; yy < t.y + t.height; yy++) {
          for (let xx = t.x; xx < t.x + t.width; xx++) cover[yy * width + xx]++;
        }
      });
      let wrong = 0;
      for (let i = 0; i < cover.length; i++) if (cover[i] !== 1) wrong++;
      expect(wrong, `${label}: pixels not covered exactly once`).toBe(0);
    }
  });

  it('allows a single tile when the whole image fits', () => {
    const g = okGrid(640, 512, 1, 4096);
    expect([g.columns, g.rows, g.tiles.length]).toEqual([1, 1, 1]);
    expect(g.tiles[0]).toEqual({ row: 1, column: 1, x: 0, y: 0, width: 640, height: 512 });
  });

  it('gives the grids named by the owner: 2048 map at 8x and 8192 map at 4x', () => {
    const a = okGrid(2048, 2048, 8, 4096);
    expect([a.width, a.height, a.columns, a.rows]).toEqual([16384, 16384, 4, 4]);
    const b = okGrid(2048, 2048, 8, 2048);
    expect([b.columns, b.rows, b.tiles.length]).toEqual([8, 8, 64]);
    const c = okGrid(8192, 8192, 4, 4096);
    expect([c.width, c.height, c.columns, c.rows, c.tiles.length]).toEqual([32768, 32768, 8, 8, 64]);
  });

  it('allows exactly 2^30 pixels and exactly 256 tiles', () => {
    const edge = okGrid(8192, 8192, 4, 2048);
    expect(edge.width * edge.height).toBe(MAX_TILED_EXPORT_PIXELS);
    expect(edge.tiles.length).toBe(256);

    const wide = okGrid(4096, 16, 1, 16);
    expect(wide.tiles.length).toBe(256);
  });

  it('refuses one pixel row more than 2^30 pixels with the pixel reason', () => {
    expect(okGrid(32768, 32768, 1, 4096).tiles.length).toBe(64);
    const reason = refused(32768, 32769, 1, 4096);
    expect(reason).toContain('1073741824');
    expect(reason).toContain('32768 × 32769 px');
  });

  it('refuses an 8192 map at 8x with the reason named in the specification', () => {
    expect(refused(8192, 8192, 8, 4096)).toBe('8x would be 65536 × 65536 px, more than 1073741824 pixels');
    expect(refused(8192, 8192, 8, 2048)).toBe('8x would be 65536 × 65536 px, more than 1073741824 pixels');
  });

  it('refuses a grid of 257 tiles with the tile count reason, and allows the same map with bigger tiles', () => {
    expect(refused(4112, 16, 1, 16)).toBe('1x in tiles of 16 px would need 257 tiles, more than 256');
    // A map that is allowed in tiles of 4096 px but needs 272 tiles of 2048 px.
    expect(refused(4100, 3844, 8, 2048)).toBe('8x in tiles of 2048 px would need 272 tiles, more than 256');
    const bigger = okGrid(4100, 3844, 8, 4096);
    expect([bigger.columns, bigger.rows]).toEqual([9, 8]);
  });

  it('checks the pixel cap before the tile count', () => {
    // Over both caps: 8192 map at 8x in tiles of 16 px would need far more than 256 tiles too.
    const reason = refused(8192, 8192, 8, 16);
    expect(reason).toContain('more than 1073741824 pixels');
    expect(reason).not.toContain('tiles, more than 256');
  });

  it('has no cap on a single side in tiles', () => {
    const g = okGrid(8192, 128, 8, 4096);
    expect([g.width, g.height]).toEqual([65536, 1024]);
  });

  it('refuses invalid input with a reason and never throws', () => {
    // A throw would fail the test with its own error, so a plain call shows that nothing throws.
    const expectRefusal = (result: GridShape, label: string): void => {
      expect(result.ok, label).toBe(false);
      expect(result.ok ? '' : result.reason.length, label).toBeGreaterThan(0);
    };
    for (const bad of [0, -1, 1.5, NaN, Infinity, '10', null, undefined, {}]) {
      expectRefusal(grid(bad, 10, 2, 4), `map width ${String(bad)}`);
      expectRefusal(grid(10, bad, 2, 4), `map height ${String(bad)}`);
    }
    for (const bad of [0, -4, 2.5, NaN, Infinity, '4', null, undefined, {}]) {
      expectRefusal(grid(10, 10, 2, bad), `tile size ${String(bad)}`);
    }
    for (const bad of [0, 3, 16, -1, 1.5, NaN, '8', null, undefined, {}]) {
      expectRefusal(grid(10, 10, bad, 4), `scale ${String(bad)}`);
    }
    // Anchor: the same call with valid input is a grid.
    expect(grid(10, 10, 2, 4).ok).toBe(true);
  });
});

describe('the grid texts', () => {
  it('writes the grid line with the multiplication sign and a singular tile for one tile', () => {
    expect(formatTileGrid(2, 2, 4096)).toBe('2 × 2 tiles of 4096 px');
    expect(formatTileGrid(4, 4, 4096)).toBe('4 × 4 tiles of 4096 px');
    expect(formatTileGrid(3, 2, 2048)).toBe('3 × 2 tiles of 2048 px');
    expect(formatTileGrid(1, 3, 2048)).toBe('1 × 3 tiles of 2048 px');
    expect(formatTileGrid(1, 1, 4096)).toBe('1 × 1 tile of 4096 px');
  });

  it('writes the tile count for the success status', () => {
    expect(formatTileCount(2, 2)).toBe('2 × 2 tiles');
    expect(formatTileCount(3, 1)).toBe('3 × 1 tiles');
  });
});

describe('tile and archive names', () => {
  it('names a tile after the project, the scale, the row and the column', () => {
    expect(fileName('', 'png', 4, 1, 2, 2, 2)).toBe('untitled-map@4x-r1c2.png');
    expect(fileName('Untitled map', 'png', 4, 2, 1, 2, 2)).toBe('untitled-map@4x-r2c1.png');
    expect(fileName('My Kingdom', 'png', 2, 1, 1, 1, 1)).toBe('my-kingdom@2x-r1c1.png');
    expect(fileName('My Kingdom', 'png', 8, 1, 3, 2, 3)).toBe('my-kingdom@8x-r1c3.png');
  });

  it('leaves out the scale suffix at 1x and uses jpg for JPEG', () => {
    expect(fileName('', 'png', 1, 1, 2, 1, 2)).toBe('untitled-map-r1c2.png');
    expect(fileName('', 'jpeg', 4, 1, 2, 2, 2)).toBe('untitled-map@4x-r1c2.jpg');
    expect(fileName('', 'jpeg', 1, 2, 1, 2, 1)).toBe('untitled-map-r2c1.jpg');
  });

  it('pads rows and columns with zeros to the digits of the row and column count', () => {
    const columns = Array.from({ length: 12 }, (_, i) => fileName('', 'png', 2, 1, i + 1, 2, 12).replace(/^.*-(r\d+c\d+)\.png$/, '$1'));
    expect(columns[0]).toBe('r1c01');
    expect(columns[8]).toBe('r1c09');
    expect(columns[9]).toBe('r1c10');
    expect(columns[11]).toBe('r1c12');
    expect(fileName('', 'png', 2, 3, 2, 10, 3)).toBe('untitled-map@2x-r03c2.png');
    expect(fileName('', 'png', 2, 10, 2, 10, 3)).toBe('untitled-map@2x-r10c2.png');
    expect(fileName('', 'png', 8, 7, 100, 8, 128)).toBe('untitled-map@8x-r7c100.png');
    expect(fileName('', 'png', 8, 7, 5, 8, 128)).toBe('untitled-map@8x-r7c005.png');
  });

  it('falls back to untitled-map for a name without letters and keeps names to safe characters', () => {
    expect(fileName('???', 'png', 2, 1, 1, 1, 1)).toBe('untitled-map@2x-r1c1.png');
    expect(fileName('Ünïcode / Map: 1', 'png', 2, 1, 1, 1, 1)).toMatch(/^[a-z0-9_-]+@2x-r1c1\.png$/);
  });

  it('names the archive after the project and the scale', () => {
    expect(archiveName('', 4)).toBe('untitled-map@4x-tiles.zip');
    expect(archiveName('My Kingdom', 8)).toBe('my-kingdom@8x-tiles.zip');
    expect(archiveName('', 1)).toBe('untitled-map-tiles.zip');
  });
});

describe('the manifest', () => {
  it('is JSON with the specified keys in order and the grid values', () => {
    const g = okGrid(10, 7, 2, 4);
    const text = manifestText(g, 2, 4, 'png', 'Northmere');
    const manifest = JSON.parse(text) as Record<string, unknown>;
    expect(Object.keys(manifest)).toEqual(['format', 'version', 'image', 'scale', 'tileSize', 'columns', 'rows', 'fileFormat', 'tiles']);
    expect(manifest['format']).toBe('fantasy-map-generator/tiles');
    expect(manifest['version']).toBe(1);
    expect(manifest['image']).toEqual({ width: 20, height: 14 });
    expect(manifest['scale']).toBe(2);
    expect(manifest['tileSize']).toBe(4);
    expect(manifest['columns']).toBe(5);
    expect(manifest['rows']).toBe(4);
    expect(manifest['fileFormat']).toBe('png');

    const tiles = manifest['tiles'] as Array<Record<string, unknown>>;
    expect(tiles.length).toBe(20);
    expect(Object.keys(tiles[0])).toEqual(['file', 'row', 'column', 'x', 'y', 'width', 'height']);
    tiles.forEach((entry: Record<string, unknown>, index: number) => {
      const t = g.tiles[index];
      expect(entry).toEqual({
        file: fileName('Northmere', 'png', 2, t.row, t.column, 4, 5),
        row: t.row,
        column: t.column,
        x: t.x,
        y: t.y,
        width: t.width,
        height: t.height,
      });
    });
  });

  it('names JPEG tiles with jpg and records fileFormat jpeg', () => {
    const g = okGrid(8, 8, 1, 4);
    const manifest = JSON.parse(manifestText(g, 1, 4, 'jpeg', '')) as { fileFormat: string; scale: number; tiles: Array<{ file: string }> };
    expect(manifest.fileFormat).toBe('jpeg');
    expect(manifest.scale).toBe(1);
    expect(manifest.tiles.map((t: { file: string }) => t.file)).toEqual([
      'untitled-map-r1c1.jpg',
      'untitled-map-r1c2.jpg',
      'untitled-map-r2c1.jpg',
      'untitled-map-r2c2.jpg',
    ]);
  });
});
