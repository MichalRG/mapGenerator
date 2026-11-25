import { BiomeCode } from './catalog';
import type { MapProject } from './map-project';
import type { MapTexture } from './textures';

export type PaintableBiomeCode = Exclude<BiomeCode, typeof BiomeCode.None>;
export type BiomeLook =
  | Readonly<{ mode: 'built-in'; png?: MapTexture }>
  | Readonly<{ mode: 'manual'; color: string; png?: MapTexture }>
  | Readonly<{ mode: 'png'; png: MapTexture }>;
export type BiomeLooks = Readonly<
  Partial<Record<PaintableBiomeCode, BiomeLook>>
>;
export type BiomeLookEdit =
  | { type: 'select'; mode: BiomeLook['mode'] }
  | { type: 'color'; color: string }
  | { type: 'install-png'; png: MapTexture }
  | { type: 'remove-png' };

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
  biome: PaintableBiomeCode,
): BiomeLook {
  return project.settings.biomeLooks?.[biome] ?? { mode: 'built-in' };
}

export function copyBiomeLooks(looks: BiomeLooks | undefined): BiomeLooks {
  const copy: Partial<Record<PaintableBiomeCode, BiomeLook>> = {};
  for (const key of Object.keys(looks ?? {})) {
    const biome = Number(key);
    if (!isPaintableBiome(biome)) continue;
    const look = looks![biome];
    if (!look || (look.mode === 'built-in' && !look.png)) continue;
    const png = look.png
      ? { png: { name: look.png.name, data: look.png.data } }
      : {};
    copy[biome] =
      look.mode === 'manual'
        ? { mode: 'manual', color: look.color, ...png }
        : look.mode === 'png'
          ? { mode: 'png', png: { ...look.png } }
          : { mode: 'built-in', ...png };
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
