import { BiomeCode } from './catalog';
import type { MapProject } from './map-project';
import type { MapTexture } from './textures';

export type PaintableBiomeCode = Exclude<BiomeCode, typeof BiomeCode.None>;
export type BiomeTextureVariant = 1 | 2 | 3;
export type BiomeLook = Readonly<{
  builtInVariant?: BiomeTextureVariant;
  randomiseTexture?: boolean;
  overrideLandTexture?: true;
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
  | { type: 'install-png'; png: MapTexture }
  | { type: 'remove-png' };

export function isTextureBiome(value: unknown): value is BiomeCode {
  return value === BiomeCode.None || isPaintableBiome(value);
}

export function hasExplicitBiomeLooks(project: MapProject): boolean {
  return Object.values(project.settings.biomeLooks ?? {}).some(
    (look) => look.mode !== 'built-in' || !!look.png,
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
        !look.randomiseTexture)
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
