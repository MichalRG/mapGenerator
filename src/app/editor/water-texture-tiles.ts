import type { TerrainVisibility } from '../map/layers';
import type { MapProject } from '../map/map-project';
import type { WaterTextureFills } from '../map/texture-render';
import type { MapTheme } from '../map/themes';
import {
  buildWaterTextureTile,
  projectWaterColors,
  projectWaterTextureRandomise,
  projectWaterTextures,
  waterTextureAreas,
  type WaterTextureAreas,
  type WaterTextureTerrain,
  type WaterTextureVariant,
} from '../map/water-textures';
import { buildRandomisedWaterTile, randomisedWaterSeed, randomisedWaterTileSize } from '../map/water-texture-randomisation';
import { texturePatternFill } from './texture-patterns';

export const WATER_TEXTURES_FAILED = 'the water textures could not be drawn';

/** The water texture tiles of a project and its lake area, shared by the canvas and every export. */
export interface WaterTextureDrawing extends WaterTextureAreas {
  readonly sea: HTMLCanvasElement | null;
  readonly water: HTMLCanvasElement | null;
}

const tiles = new Map<string, HTMLCanvasElement>();
// Randomised tiles are as large as the map (up to 2048 x 2048), so only a few are kept.
const randomisedTiles = new Map<string, HTMLCanvasElement>();
const RANDOMISED_TILES_KEPT = 4;

/** The map size a randomised water texture is built for; its tile covers the map without repeating. */
export interface WaterTextureMapSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The tile of one theme, terrain and variant on a canvas, in the given custom colour or else the
 * theme's, built once and then reused. With a map size, the randomised (non-repeating) tile for that
 * map size instead.
 */
export function waterTextureCanvas(
  theme: MapTheme,
  terrain: WaterTextureTerrain,
  variant: WaterTextureVariant,
  color?: string | null,
  randomised?: WaterTextureMapSize | null,
): HTMLCanvasElement {
  const custom = color || undefined;
  const key = `${theme}:${terrain}:${variant}${custom ? `:${custom}` : ''}`;
  if (randomised) return randomisedWaterTextureCanvas(theme, terrain, variant, custom, randomised, key);
  const cached = tiles.get(key);
  if (cached) return cached;
  const canvas = tileCanvas(buildWaterTextureTile(theme, terrain, variant, custom));
  // Every picked custom colour adds tiles, so a long session starts over instead of growing.
  if (tiles.size >= 64) tiles.clear();
  tiles.set(key, canvas);
  return canvas;
}

function randomisedWaterTextureCanvas(
  theme: MapTheme,
  terrain: WaterTextureTerrain,
  variant: WaterTextureVariant,
  color: string | undefined,
  size: WaterTextureMapSize,
  plainKey: string,
): HTMLCanvasElement {
  const key = `${plainKey}:random:${size.width}x${size.height}`;
  const cached = randomisedTiles.get(key);
  if (cached) {
    // Most recently used last, so the oldest goes first.
    randomisedTiles.delete(key);
    randomisedTiles.set(key, cached);
    return cached;
  }
  const seed = randomisedWaterSeed(size.width, size.height, terrain);
  const canvas = tileCanvas(
    buildRandomisedWaterTile(theme, terrain, variant, randomisedWaterTileSize(size.width), randomisedWaterTileSize(size.height), seed, color),
  );
  if (randomisedTiles.size >= RANDOMISED_TILES_KEPT) randomisedTiles.delete(randomisedTiles.keys().next().value as string);
  randomisedTiles.set(key, canvas);
  return canvas;
}

function tileCanvas(tile: { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = tile.width;
  canvas.height = tile.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('the water texture pixels could not be prepared');
  const image = ctx.createImageData(tile.width, tile.height);
  image.data.set(tile.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** The water textures to draw, or null while they are off or the Water layer is hidden. */
export function prepareWaterDrawing(
  project: MapProject,
  theme: MapTheme,
  visibility: TerrainVisibility | null,
): WaterTextureDrawing | null {
  const choice = projectWaterTextures(project);
  if (!choice || visibility?.water === false) return null;
  const colors = projectWaterColors(project);
  const randomise = projectWaterTextureRandomise(project);
  const size = { width: project.width, height: project.height };
  try {
    return {
      sea: choice.sea ? waterTextureCanvas(theme, 'sea', choice.sea, colors?.sea, randomise?.sea ? size : null) : null,
      water: choice.water ? waterTextureCanvas(theme, 'water', choice.water, colors?.water, randomise?.water ? size : null) : null,
      ...waterTextureAreas(project),
    };
  } catch {
    throw new Error('the water textures could not be prepared');
  }
}

/** One repeating pattern per tile on this context, filling the map from its origin at 1 px per map unit. */
export function waterTextureFills(
  ctx: Pick<CanvasRenderingContext2D, 'createPattern' | 'save' | 'restore' | 'fillStyle' | 'fillRect'>,
  drawing: WaterTextureDrawing,
  width: number,
  height: number,
): WaterTextureFills {
  const pattern = (tile: HTMLCanvasElement): CanvasPattern => {
    let made: CanvasPattern | null;
    try {
      made = ctx.createPattern(tile, 'repeat');
    } catch {
      made = null;
    }
    if (!made) throw new Error(WATER_TEXTURES_FAILED);
    return made;
  };
  return {
    sea: drawing.sea ? texturePatternFill(ctx, pattern(drawing.sea), width, height) : null,
    water: drawing.water ? texturePatternFill(ctx, pattern(drawing.water), width, height) : null,
    hasSea: drawing.hasSea,
    hasLand: drawing.hasLand,
    lakes: drawing.lakes,
    waterCells: drawing.waterCells,
  };
}
