import { BiomeCode } from './catalog';
import type { MapProject } from './map-project';
import type { MapTexture } from './textures';

export type PaintableBiomeCode = Exclude<BiomeCode, typeof BiomeCode.None>;
export type BiomeTextureVariant = 1 | 2 | 3;
export type BiomeLook = Readonly<{
  builtInVariant?: BiomeTextureVariant;
  randomiseTexture?: boolean;
  overrideLandTexture?: true;
  shade?: number;
  textureColor?: string;
}> &
  (
    | Readonly<{ mode: 'built-in'; png?: MapTexture }>
    | Readonly<{ mode: 'manual'; color: string; png?: MapTexture }>
    | Readonly<{ mode: 'png'; png: MapTexture }>
  );
export type BiomeLooks = Readonly<Partial<Record<BiomeCode, BiomeLook>>>;
export type BiomeLookEdit =
  | { type: 'select-built-in'; variant: BiomeTextureVariant }
  | { type: 'randomise'; enabled: boolean }
  | { type: 'select'; mode: BiomeLook['mode'] }
  | { type: 'color'; color: string }
  | { type: 'texture-color'; color: string | null }
  | { type: 'install-png'; png: MapTexture }
  | { type: 'remove-png' }
  | { type: 'shade'; shade: number };

export const MIN_BIOME_SHADE = -0.5;
export const MAX_BIOME_SHADE = 0.5;

/** A stored shade: a finite non-zero number in −0.5…0.5 with at most two decimals. */
export function isBiomeShade(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value !== 0 &&
    value >= MIN_BIOME_SHADE &&
    value <= MAX_BIOME_SHADE &&
    Math.round(value * 100) / 100 === value
  );
}

/** The shade drawn for a look: only Built-in looks of paintable biomes are shaded. */
export function builtInShade(
  biome: number,
  look: BiomeLook | undefined,
): number {
  return look &&
    look.mode === 'built-in' &&
    isPaintableBiome(biome) &&
    isBiomeShade(look.shade)
    ? look.shade
    : 0;
}

/** Mixes a colour channel toward white (positive shade) or black (negative shade). */
export function shadeChannel(channel: number, shade: number): number {
  return Math.round(
    shade > 0 ? channel + (255 - channel) * shade : channel * (1 + shade),
  );
}

/** A '#rrggbb' colour with every channel shaded. */
export function shadeColor(color: string, shade: number): string {
  return `#${[1, 3, 5]
    .map((i) =>
      shadeChannel(parseInt(color.slice(i, i + 2), 16), shade)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export function isTextureBiome(value: unknown): value is BiomeCode {
  return value === BiomeCode.None || isPaintableBiome(value);
}

export function hasExplicitBiomeLooks(project: MapProject): boolean {
  return Object.values(project.settings.biomeLooks ?? {}).some(
    (look) => look.mode !== 'built-in' || !!look.png || !!look.textureColor,
  );
}

export function isPaintableBiome(value: unknown): value is PaintableBiomeCode {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 7
  );
}

export function isBiomeColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function projectBiomeLook(
  project: MapProject,
  biome: BiomeCode,
): BiomeLook {
  return project.settings.biomeLooks?.[biome] ?? { mode: 'built-in' };
}

export function copyBiomeLooks(looks: BiomeLooks | undefined): BiomeLooks {
  const copy: Partial<Record<BiomeCode, BiomeLook>> = {};
  for (const key of Object.keys(looks ?? {})) {
    const biome = Number(key);
    if (!isTextureBiome(biome)) continue;
    const look = looks![biome];
    if (
      !look ||
      (look.mode === 'built-in' &&
        !look.png &&
        !look.overrideLandTexture &&
        (!look.builtInVariant || look.builtInVariant === 1) &&
        !look.randomiseTexture &&
        !look.textureColor &&
        !(isPaintableBiome(biome) && isBiomeShade(look.shade)))
    )
      continue;
    const preferences = {
      ...(look.builtInVariant && look.builtInVariant !== 1
        ? { builtInVariant: look.builtInVariant }
        : {}),
      ...(look.randomiseTexture ? { randomiseTexture: true } : {}),
      ...(isPaintableBiome(biome) && look.overrideLandTexture
        ? { overrideLandTexture: true as const }
        : {}),
      ...(isPaintableBiome(biome) && isBiomeShade(look.shade)
        ? { shade: look.shade }
        : {}),
      ...(isPaintableBiome(biome) && isBiomeColor(look.textureColor)
        ? { textureColor: look.textureColor.toLowerCase() }
        : {}),
    };
    const png = look.png
      ? { png: { name: look.png.name, data: look.png.data } }
      : {};
    copy[biome] =
      look.mode === 'manual'
        ? { mode: 'manual', color: look.color, ...png, ...preferences }
        : look.mode === 'png'
          ? { mode: 'png', png: { ...look.png }, ...preferences }
          : { mode: 'built-in', ...png, ...preferences };
  }
  return copy;
}

export function setProjectBiomeLooks(
  project: MapProject,
  looks: BiomeLooks | undefined,
): void {
  const copy = copyBiomeLooks(looks);
  if (Object.keys(copy).length) project.settings.biomeLooks = copy;
  else delete project.settings.biomeLooks;
}
