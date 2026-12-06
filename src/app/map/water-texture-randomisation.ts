import { hash2 } from './prng';
import type { MapTheme } from './themes';
import { themeWaterColor, type WaterTextureTerrain, type WaterTextureTile, type WaterTextureVariant } from './water-textures';

/**
 * Randomised (non-repeating) water textures. Pure TypeScript: no DOM, Angular, Konva, Path2D or Image.
 * Instead of repeating the 96 x 96 tile, one large tile as big as the map (at most
 * RANDOMISED_WATER_TILE_MAX per side) is drawn: the variant's motifs are placed with per-motif jitter,
 * size and opacity, line phases are warped by low-frequency noise, and a low-frequency density field
 * makes calmer and busier patches. Every term wraps at the tile size and motifs near an edge are
 * drawn wrapped onto the opposite edge, so the tile is seamless and no motif is cut. Deterministic:
 * the same input gives the same bytes; no runtime RNG.
 */

export const RANDOMISED_WATER_TILE_MAX = 2048;
const MIN_SIZE = 96;
const TAU = Math.PI * 2;
// The same shades as the plain tiles, so a randomised texture keeps the variant's contrast.
const DARK = -20;
const LIGHT = 11;

/** The randomised tile size along one map side: the map size, clamped to 96..RANDOMISED_WATER_TILE_MAX. */
export function randomisedWaterTileSize(mapSize: number): number {
  const size = Number.isFinite(mapSize) ? Math.round(mapSize) : MIN_SIZE;
  return Math.max(MIN_SIZE, Math.min(RANDOMISED_WATER_TILE_MAX, size));
}

/** The fixed seed of a randomised texture: a hash of the map size and the water terrain. */
export function randomisedWaterSeed(mapWidth: number, mapHeight: number, terrain: WaterTextureTerrain): number {
  return hash2(0x5ea7e7, Math.round(mapWidth), Math.round(mapHeight) * 2 + (terrain === 'sea' ? 0 : 1));
}

function unit(seed: number, x: number, y: number): number {
  return hash2(seed, x, y) / 4294967296;
}

/** Smooth value noise in 0..1 with lattice cells of about `cell` x `cellY` px that wraps at width x height. */
function periodicNoise(seed: number, width: number, height: number, cell: number, cellY = cell): (x: number, y: number) => number {
  const columns = Math.max(1, Math.round(width / cell));
  const rows = Math.max(1, Math.round(height / cellY));
  const values = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) values[row * columns + col] = unit(seed, col, row);
  const sx = columns / width,
    sy = rows / height;
  return (x: number, y: number): number => {
    const fx = x * sx,
      fy = y * sy;
    const ix = Math.floor(fx),
      iy = Math.floor(fy);
    let tx = fx - ix,
      ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const x0 = ((ix % columns) + columns) % columns,
      y0 = ((iy % rows) + rows) % rows;
    const x1 = x0 + 1 === columns ? 0 : x0 + 1,
      y1 = y0 + 1 === rows ? 0 : y0 + 1;
    const top = values[y0 * columns + x0] + (values[y0 * columns + x1] - values[y0 * columns + x0]) * tx;
    const bottom = values[y1 * columns + x0] + (values[y1 * columns + x1] - values[y1 * columns + x0]) * tx;
    return top + (bottom - top) * ty;
  };
}

/**
 * A low-frequency field sampled once every few pixels and interpolated bilinearly, wrapping at
 * width x height, so building a large tile stays fast.
 */
function coarse(field: (x: number, y: number) => number, width: number, height: number, step = 4): (x: number, y: number) => number {
  const columns = Math.max(1, Math.ceil(width / step)),
    rows = Math.max(1, Math.ceil(height / step));
  const sx = columns / width,
    sy = rows / height;
  const values = new Float32Array(columns * rows);
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) values[row * columns + col] = field(col / sx, row / sy);
  return (x: number, y: number): number => {
    const fx = x * sx,
      fy = y * sy;
    const ix = Math.floor(fx),
      iy = Math.floor(fy);
    const tx = fx - ix,
      ty = fy - iy;
    const x0 = ((ix % columns) + columns) % columns,
      y0 = ((iy % rows) + rows) % rows;
    const x1 = x0 + 1 === columns ? 0 : x0 + 1,
      y1 = y0 + 1 === rows ? 0 : y0 + 1;
    const top = values[y0 * columns + x0] + (values[y0 * columns + x1] - values[y0 * columns + x0]) * tx;
    const bottom = values[y1 * columns + x0] + (values[y1 * columns + x1] - values[y1 * columns + x0]) * tx;
    return top + (bottom - top) * ty;
  };
}

/** 0..1 density of calm (low) and busy (high) patches, stretched so both extremes appear. */
function densityField(seed: number, width: number, height: number): (x: number, y: number) => number {
  const broad = periodicNoise(seed ^ 0x1d1d, width, height, 380);
  const fine = periodicNoise(seed ^ 0x2e2e, width, height, 140);
  // Domain warping bends the straight, axis-aligned edges value noise tends to show.
  const warpX = periodicNoise(seed ^ 0x3f3f, width, height, 110);
  const warpY = periodicNoise(seed ^ 0x4a4a, width, height, 110);
  return coarse((x, y) => {
    const wx = x + 90 * (warpX(x, y) - 0.5),
      wy = y + 90 * (warpY(x, y) - 0.5);
    return Math.max(0, Math.min(1, (0.65 * broad(wx, wy) + 0.35 * fine(wx, wy) - 0.5) * 1.8 + 0.5));
  }, width, height);
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Whole cycles of a feature of about `period` px across `size`, so sin(TAU * cycles * p / size) wraps. */
function cycles(size: number, period: number): number {
  return Math.max(1, Math.round(size / period));
}

type Shades = Float32Array;

function waves(shades: Shades, width: number, height: number, seed: number): void {
  const density = densityField(seed, width, height);
  const columns = cycles(width, 24),
    rows = cycles(height, 16);
  const dx = width / columns,
    dy = height / rows;
  for (let i = 0; i < shades.length; i++) {
    const x = i % width,
      y = (i / width) | 0;
    shades[i] = (unit(seed ^ 0x9a1, x, y) - 0.5) * 3;
  }
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const h = hash2(seed, col, row);
      const r1 = (h & 0xff) / 255,
        r2 = ((h >>> 8) & 0xff) / 255,
        r3 = ((h >>> 16) & 0xff) / 255,
        r4 = (h >>> 24) / 255;
      const stagger = row % 2 ? dx / 2 : 0;
      const cx = col * dx + stagger + (r1 - 0.5) * dx * 0.45;
      const cy = row * dy + (r2 - 0.5) * dy * 0.4 + dy * 0.7;
      const busy = density(((cx % width) + width) % width, ((cy % height) + height) % height);
      // Calm patches keep only a few crests; busy patches nearly all of them.
      if (r3 > 0.45 + 0.55 * smoothstep(0.05, 0.6, busy)) continue;
      const radius = 6 * (0.75 + 0.5 * unit(seed ^ 0x4c, col, row));
      const strength = 0.65 + 0.35 * smoothstep(0.1, 0.8, busy);
      // The crest spans the upper half circle, trimmed unevenly on either side.
      const from = Math.PI + 0.35 * r4,
        to = TAU - 0.35 * unit(seed ^ 0x77, col, row);
      stampCrest(shades, width, height, cx, cy, radius, from, to, strength);
    }
  }
}

function stampCrest(
  shades: Shades, width: number, height: number, cx: number, cy: number, radius: number, from: number, to: number, strength: number,
): void {
  const inner = radius * 0.73;
  const left = Math.floor(cx - radius - 1),
    right = Math.ceil(cx + radius + 1);
  const top = Math.floor(cy - radius - 1);
  for (let py = top; py <= Math.ceil(cy); py++) {
    const wy = ((py % height) + height) % height;
    for (let px = left; px <= right; px++) {
      const ddx = px - cx,
        ddy = py - cy;
      const angle = Math.atan2(ddy, ddx) + TAU;
      if (ddy > 0 || angle < from || angle > to) continue;
      const d = Math.hypot(ddx, ddy);
      const i = wy * width + (((px % width) + width) % width);
      if (Math.abs(d - radius) < 0.9) shades[i] = Math.min(shades[i], DARK * strength);
      else if (Math.abs(d - inner) < 0.6 && shades[i] > DARK * 0.3) shades[i] = Math.max(shades[i], LIGHT * 0.7 * strength);
    }
  }
}

function ripples(shades: Shades, width: number, height: number, seed: number): void {
  const density = densityField(seed, width, height);
  const warp = coarse(periodicNoise(seed ^ 0x51, width, height, 170), width, height);
  const drift = coarse(periodicNoise(seed ^ 0x52, width, height, 260), width, height);
  // Breaks are stretched along the lines, so lines fade in long segments rather than blotches.
  const breaks = coarse(periodicNoise(seed ^ 0x53, width, height, 110, 40), width, height);
  const lines = cycles(height, 96 / 14);
  const wobble = cycles(width, 32);
  for (let y = 0; y < height; y++) {
    const base = (TAU * lines * y) / height;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const line = Math.sin(
        base + 0.9 * Math.sin((TAU * wobble * x) / width + TAU * drift(x, y)) + TAU * 1.7 * (warp(x, y) - 0.5),
      );
      const grain = (unit(seed ^ 0x23, x, y) - 0.5) * 2;
      const strength = (0.5 + 0.5 * smoothstep(0.1, 0.65, density(x, y))) * (0.45 + 0.55 * smoothstep(0.3, 0.55, breaks(x, y)));
      if (line > 0.9) shades[i] = (DARK * strength * (line - 0.9)) / 0.1 + grain;
      else if (line < -0.94) shades[i] = (LIGHT * strength * (-0.94 - line)) / 0.06 + grain;
      else shades[i] = grain;
    }
  }
}

function currents(shades: Shades, width: number, height: number, seed: number): void {
  const density = densityField(seed, width, height);
  const warp = coarse(periodicNoise(seed ^ 0x61, width, height, 420), width, height);
  const bend = coarse(periodicNoise(seed ^ 0x62, width, height, 190), width, height);
  const segments = coarse(periodicNoise(seed ^ 0x63, width, height, 45), width, height);
  const mottle = coarse(periodicNoise(seed ^ 0x64, width, height, 110), width, height);
  const ax = cycles(width, 32),
    ay = cycles(height, 48),
    bx = cycles(width, 80),
    by = cycles(height, 160);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const swirl = Math.sin(
        TAU * ((ax * x) / width + (ay * y) / height) +
          0.7 * Math.sin(TAU * ((bx * x) / width - (by * y) / height + 2 * bend(x, y))) +
          TAU * 4 * (warp(x, y) - 0.5),
      );
      const busy = density(x, y);
      const segment = segments(x, y) > 0.5 - 0.3 * busy;
      const tone = 3 * (2 * mottle(x, y) - 1);
      const strength = 0.65 + 0.35 * busy;
      if (segment && Math.abs(swirl) < 0.08) shades[i] = DARK * 0.9 * strength + tone;
      else if (segment && swirl > 0.985) shades[i] = LIGHT * 0.8 * strength + tone;
      else shades[i] = tone;
    }
  }
}

function stipple(shades: Shades, width: number, height: number, seed: number): void {
  const density = densityField(seed, width, height);
  // Dots are 2 x 2 pixels so they survive downscaled exports; the hash wraps with the dot grid.
  const dotColumns = Math.ceil(width / 2),
    dotRows = Math.ceil(height / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const share = 0.025 + 0.17 * Math.pow(density(x, y), 1.3);
      const dot = unit(seed ^ 0x37, Math.floor(x / 2) % dotColumns, Math.floor(y / 2) % dotRows);
      const i = y * width + x;
      if (dot < share) shades[i] = DARK * 1.4;
      else if (dot > 1 - share * 0.35) shades[i] = LIGHT;
      else shades[i] = 0;
    }
  }
}

/**
 * One seamless, non-repeating width x height tile of a variant in the given colour ('#rrggbb'), by
 * default the theme's Sea or Water terrain colour. Same input, same bytes.
 */
export function buildRandomisedWaterTile(
  theme: MapTheme,
  terrain: WaterTextureTerrain,
  variant: WaterTextureVariant,
  width: number,
  height: number,
  seed: number,
  color: string = themeWaterColor(theme, terrain),
): WaterTextureTile {
  const w = randomisedWaterTileSize(width),
    h = randomisedWaterTileSize(height);
  const shades = new Float32Array(w * h);
  const s = seed >>> 0;
  if (variant === 'waves') waves(shades, w, h, s);
  else if (variant === 'ripples') ripples(shades, w, h, s);
  else if (variant === 'currents') currents(shades, w, h, s);
  else stipple(shades, w, h, s);
  const base = [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, j = 0; i < shades.length; i++, j += 4) {
    const shade = shades[i];
    data[j] = Math.round(base[0] + shade);
    data[j + 1] = Math.round(base[1] + shade);
    data[j + 2] = Math.round(base[2] + shade);
    data[j + 3] = 255;
  }
  return { width: w, height: h, data };
}
