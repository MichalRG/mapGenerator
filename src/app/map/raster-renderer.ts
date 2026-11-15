import { BIOME_TYPES, BiomeCode, CatalogEntry, TERRAIN_TYPES, TerrainCode } from './catalog';
import type { CellRect, MapProject } from './map-project';

/** A browser canvas pixel-data object satisfies this shape structurally, so this module stays DOM-free. */
export interface PixelBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

type Rgb = readonly [number, number, number];

// Magenta makes unknown codes obvious on screen instead of failing.
const FALLBACK_RGB: Rgb = [255, 0, 255];

function parseHex(hex: string): Rgb {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function buildTable(entries: readonly CatalogEntry[]): Rgb[] {
  const table: Rgb[] = [];
  for (const entry of entries) table[entry.code] = parseHex(entry.color);
  return table;
}

const TERRAIN_RGB = buildTable(TERRAIN_TYPES);
const BIOME_RGB = buildTable(BIOME_TYPES);

export function cellColor(terrain: number, biome: number): Rgb {
  if (terrain === TerrainCode.Land && biome !== BiomeCode.None) {
    const biomeRgb = BIOME_RGB[biome];
    if (biomeRgb) return biomeRgb;
  }
  return TERRAIN_RGB[terrain] ?? FALLBACK_RGB;
}

export function renderCells(project: MapProject, buffer: PixelBuffer, rect?: CellRect): void {
  const { columns, rows, terrain, biome } = project;
  const minCol = Math.max(0, rect ? rect.minCol : 0);
  const minRow = Math.max(0, rect ? rect.minRow : 0);
  const maxCol = Math.min(columns - 1, rect ? rect.maxCol : columns - 1);
  const maxRow = Math.min(rows - 1, rect ? rect.maxRow : rows - 1);
  if (minCol > maxCol || minRow > maxRow) return;

  const data = buffer.data;
  for (let row = minRow; row <= maxRow; row++) {
    for (let col = minCol; col <= maxCol; col++) {
      const idx = row * columns + col;
      const [r, g, b] = cellColor(terrain[idx], biome[idx]);
      const o = idx * 4;
      // Typed-array writes past the end are silently dropped, so a mismatched buffer cannot throw.
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
}
