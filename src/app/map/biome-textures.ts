import { BIOME_TYPES, BiomeCode, TerrainCode } from './catalog';
import { mapThemePalette, type MapTheme } from './themes';
import { shadeChannel, type BiomeTextureVariant } from './biome-looks';

export interface BiomeTextureTile {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export function buildBiomeTextureTiles(
  theme: MapTheme,
  variant: BiomeTextureVariant = 1,
): ReadonlyMap<BiomeCode, BiomeTextureTile> {
  return new Map(
    BIOME_TYPES.map(({ code }) => [
      code as BiomeCode,
      buildTile(code, theme, variant),
    ]),
  );
}

/** One biome's built-in tile, lightened (positive) or darkened (negative) by a Built-in look shade. */
export function buildShadedBiomeTextureTile(
  code: BiomeCode,
  theme: MapTheme,
  variant: BiomeTextureVariant,
  shade: number,
  textureColor?: string,
): BiomeTextureTile {
  return buildTile(code, theme, variant, shade, textureColor);
}

const SIZE = 96;
const TAU = Math.PI * 2;

function noise(x: number, y: number, seed: number): number {
  let n =
    Math.imul(((x + SIZE) % SIZE) + seed * 101, 374761393) ^
    Math.imul((y + SIZE) % SIZE, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function buildTile(
  code: number,
  theme: MapTheme,
  variant: BiomeTextureVariant,
  biomeShade = 0,
  textureColor?: string,
): BiomeTextureTile {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const palette = mapThemePalette(theme);
  const color = textureColor ??
    (code === BiomeCode.None
      ? palette.terrainColors[TerrainCode.Land]
      : palette.biomeColors[code]);
  const base = [1, 3, 5].map((start) =>
    parseInt(color.slice(start, start + 2), 16),
  );
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x * TAU) / SIZE,
        v = (y * TAU) / SIZE;
      const grain = noise(x, y, code + 1);
      let shade: number;
      switch (code) {
        case BiomeCode.Grass:
          shade = grain < 0.1 ? -24 : grain > 0.9 ? 12 : (grain - 0.5) * 5;
          break;
        case BiomeCode.Sand: {
          const ripple = Math.sin(v * 8 + Math.sin(u * 2) * 1.8);
          shade = ripple > 0.85 ? (-14 * (ripple - 0.85)) / 0.15 : ripple * 3;
          shade += grain < 0.07 ? -12 : grain * 3;
          break;
        }
        case BiomeCode.Rocks: {
          const crack = Math.abs(Math.sin(u * 5 + Math.sin(v * 3) * 2));
          shade =
            crack < 0.09 ? -29 : grain < 0.13 ? -13 : grain > 0.85 ? 16 : 1;
          break;
        }
        case BiomeCode.Forest: {
          const canopy =
            Math.sin(u * 12 + Math.sin(v * 4)) *
            Math.cos(v * 12 + Math.cos(u * 3));
          shade = canopy > 0.05 ? -22 * canopy - 4 : canopy * 10 + 3;
          shade += (grain - 0.5) * 7;
          break;
        }
        case BiomeCode.Snow:
          shade =
            -6 +
            5 * Math.sin(u * 2 + Math.sin(v * 3)) * Math.cos(v * 2) +
            (grain - 0.5) * 2;
          break;
        case BiomeCode.Swamp: {
          const patch = Math.sin(u * 4 + Math.cos(v * 3)) * Math.cos(v * 5);
          const reed = x % 12 < 1 && (y + Math.floor(x / 12) * 7) % 24 < 9;
          shade = reed ? -30 : patch * 12 + (grain - 0.5) * 5;
          break;
        }
        case BiomeCode.Hills: {
          const contour = Math.sin(v * 7 + Math.sin(u * 3) * 2);
          shade =
            contour > 0.75 ? (-11 * (contour - 0.75)) / 0.25 : contour * 2;
          shade += (grain - 0.5) * 2;
          break;
        }
        default:
          shade = (grain - 0.5) * 7;
      }
      const i = (y * SIZE + x) * 4;
      if (variant !== 1) shade = alternativeShade(code, variant, x, y, grain);
      for (let c = 0; c < 3; c++) {
        const blue =
          !textureColor && code === BiomeCode.Snow && theme === 'coloured'
            ? c === 2
              ? 3
              : c === 0
                ? -2
                : 0
            : 0;
        const value = Math.max(
          0,
          Math.min(255, Math.round(base[c] + shade + blue)),
        );
        data[i + c] = biomeShade ? shadeChannel(value, biomeShade) : value;
      }
      data[i + 3] = 255;
    }
  }
  return { width: SIZE, height: SIZE, data };
}

function alternativeShade(
  code: number,
  variant: 2 | 3,
  x: number,
  y: number,
  grain: number,
): number {
  const u = (x * TAU) / SIZE,
    v = (y * TAU) / SIZE;
  const wave = Math.sin(u * 3 + Math.sin(v * 2));
  const fleck = (grain - 0.5) * 5;
  switch (code) {
    case BiomeCode.Grass:
      return variant === 2
        ? (Math.abs(Math.sin(u * 8 + Math.sin(v * 4))) < 0.18 &&
          Math.sin(v * 6) > 0
            ? -25
            : 2) + fleck
        : grain > 0.975
          ? 30
          : grain < 0.05
            ? -23
            : Math.sin(u * 4) * Math.sin(v * 6) * 5;
    case BiomeCode.Sand:
      return variant === 2
        ? Math.sin(v * 3 + wave * 1.4) * 17 + fleck
        : Math.sin(u * 13) * Math.cos(v * 11) > 0.75
          ? -24
          : grain * 7;
    case BiomeCode.Rocks: {
      const stones = Math.sin(u * 5 + Math.cos(v * 3)) * Math.cos(v * 5);
      return variant === 2
        ? (stones > 0.1 ? stones * 23 : -15) + fleck
        : Math.sin(u * 17 + v * 9) > 0.7 && Math.cos(v * 15) > 0
          ? -27
          : grain * 12;
    }
    case BiomeCode.Forest:
      return variant === 2
        ? (Math.abs(Math.sin(u * 13 + v * 9)) < 0.2 && Math.cos(v * 8) > 0
            ? -29
            : 3) + fleck
        : Math.sin(u * 9 + Math.cos(v * 7)) *
            Math.cos(v * 8 + Math.sin(u * 5)) *
            22 +
            fleck;
    case BiomeCode.Snow:
      return variant === 2
        ? (Math.abs(Math.sin(u * 6 + Math.sin(v * 4))) < 0.12 ? -24 : 1) + fleck
        : Math.sin(v * 13 + wave) * 7 + Math.sin(v * 3 + Math.cos(u)) * 4;
    case BiomeCode.Swamp:
      return variant === 2
        ? (Math.abs(Math.sin(u * 16 + Math.sin(v * 4))) < 0.18 &&
          Math.sin(v * 4) > -0.5
            ? -31
            : 3) + fleck
        : (Math.sin(u * 3 + Math.cos(v * 2)) * Math.cos(v * 4) > 0.25
            ? -23
            : 8) + fleck;
    case BiomeCode.Hills:
      return variant === 2
        ? grain < 0.19
          ? -20
          : 3
        : Math.floor((Math.sin(v * 4 + wave) + 1) * 3) * 5 - 16 + fleck;
    default:
      return variant === 2
        ? (Math.sin(u * 32) + Math.cos(v * 32)) * 4 + fleck
        : Math.sin(u * 3 + Math.cos(v * 2)) * Math.cos(v * 3) * 11 + fleck;
  }
}
