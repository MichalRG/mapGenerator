import { projectAssets } from '../map/assets';
import { ATLAS_THEMES, type AtlasGeneration, type AtlasThemeId } from '../map/atlas-themes';
import { BiomeCode } from '../map/catalog';
import { mapToCellIndex, type Point } from '../map/coordinates';
import { findCoveEncounter } from '../map/generated-sea-creatures';
import { generateSeaRoutes } from '../map/generated-sea-routes';
import type { WorldGenerationOptions } from '../map/generation-options';
import { findIceDragonCave, ICE_DRAGON_CAVE_NAME } from '../map/ice-dragon-cave';
import { DRAGON_ISLE_NAME, PIRATE_HARBOUR_NAME } from '../map/island-chain';
import { MAX_LABELS } from '../map/labels';
import { createMapProject, type MapProject } from '../map/map-project';
import { MAX_PATHS } from '../map/paths';
import { hash2 } from '../map/prng';
import { parseProjectFile } from '../map/project-file';
import { MAX_SYMBOLS } from '../map/symbols';
import { setProjectTheme } from '../map/themes';
import { BUNDLED_CREATURES, dragonIconName, loadCreatureIcon, type DragonColour } from './bundled-creatures';
import frostglassCrown from './atlas-projects/frostglass-crown.json';
import lanternwakeIsles from './atlas-projects/lanternwake-isles.json';
import saffronBasin from './atlas-projects/saffron-basin.json';

const ATLAS_PROJECTS: Record<AtlasThemeId, unknown> = {
  'frostglass-crown': frostglassCrown,
  'lanternwake-isles': lanternwakeIsles,
  'saffron-basin': saffronBasin,
};

const ATLAS_PROFILES: Record<
  AtlasThemeId,
  Omit<WorldGenerationOptions, 'seed' | 'generator' | 'decorate' | 'settlementStyle' | 'mountainStyle'>
> = {
  'lanternwake-isles': {
    style: 'archipelago', landAmount: 0.3, seaCoverage: 'island-chain', climatePreset: 'temperate',
    mountains: 'few', rivers: 'few', settlements: 'some', roads: 'main', seaCreatures: true,
  },
  'frostglass-crown': {
    style: 'continents', landAmount: 0.55, seaCoverage: 'none', climatePreset: 'cold',
    mountains: 'many', lakes: 'some', rivers: 'many', settlements: 'some', roads: 'main',
    symbols3d: true, treeStyle: '3d', terrainRelief: true,
  },
  'saffron-basin': {
    style: 'pangaea', landAmount: 0.65, seaCoverage: 'none', climatePreset: 'arid',
    mountains: 'few', cliffs: 'many', terrainRelief: true, lakes: 'few', rivers: 'few',
    settlements: 'some', roads: 'all',
  },
};

export function prepareAtlas(atlas: AtlasGeneration) {
  const template = parseProjectFile(JSON.stringify(ATLAS_PROJECTS[atlas.theme]));
  if (!template.ok) throw new Error(template.error);

  const project = createMapProject(template.project);
  project.settings = {
    ...template.project.settings,
    description: ATLAS_THEMES.find((theme) => theme.id === atlas.theme)!.summary,
    atlasGeneration: { ...atlas },
  };
  if (atlas.style !== undefined) setProjectTheme(project, atlas.style);

  const options: WorldGenerationOptions = {
    generator: 'world',
    seed: atlas.seed,
    decorate: true,
    ...ATLAS_PROFILES[atlas.theme],
    settlementStyle: '3d',
    mountainStyle: '3d',
  };
  return { project, options };
}

export async function finishAtlasDetails(project: MapProject): Promise<void> {
  const atlas = project.settings.atlasGeneration;
  if (atlas?.theme === 'frostglass-crown') {
    for (const symbol of project.symbols) {
      const foothills = symbol.kind === 'iso-foothills';
      if (!foothills && symbol.kind !== 'iso-hill') continue;
      const biome = frostglassHillBiome(project, symbol);
      if (biome === BiomeCode.Snow) symbol.kind = foothills ? 'iso-snowy-foothills' : 'iso-snowy-hill';
      if (biome === BiomeCode.Sand) symbol.kind = foothills ? 'dune-field' : 'dune';
    }
    await addIceDragonCave(project, atlas.seed);
    return;
  }
  if (atlas?.theme !== 'lanternwake-isles') return;

  const pathSlots = MAX_PATHS - project.paths.length;
  if (pathSlots > 0) project.paths.push(...generateSeaRoutes(project).slice(0, pathSlots));

  const dragonIndex = project.symbols.findIndex(({ kind, name }) => kind === 'flying-dragon' && name === DRAGON_ISLE_NAME);
  if (dragonIndex >= 0) {
    const dragon = project.symbols[dragonIndex];
    if (hash2(atlas.seed, 156, 2) % 2 === 0) {
      const { id } = await addCreatureToAtlas(project, 'perched-dragon');
      project.symbols[dragonIndex] = { ...dragon, kind: 'custom', asset: id };
    }
    project.labels.push({
      text: DRAGON_ISLE_NAME, x: dragon.x, y: dragon.y + 57, size: 23, font: 'im-fell-dw-pica',
      bold: false, italic: true, color: 'ink', halo: true, letterSpacing: 1,
    });
  }

  if (project.symbols.length >= MAX_SYMBOLS) return;
  const harbour = project.symbols.find(({ name }) => name === PIRATE_HARBOUR_NAME);
  if (!harbour) return;
  const encounter = findCoveEncounter(atlas.seed, project, harbour, project.symbols);
  if (!encounter) return;

  const { creature, x, y } = encounter;
  const { id, name } = await addCreatureToAtlas(project, creature);
  project.symbols.push({ kind: 'custom', asset: id, name, x, y, scale: 1.65 });
}

/** The Hills biome records relief. Nearby land cover supplies the surface shown on it. */
function frostglassHillBiome(project: MapProject, hill: Point & { scale: number }): number {
  const { biome, columns, rows, cellSize } = project;
  const cell = mapToCellIndex(project, hill.x, hill.y);
  if (biome[cell] !== BiomeCode.Hills) return biome[cell];

  // Sample the area around the mound, ignoring Hills and Rocks as they describe elevation.
  const radius = Math.max(1, Math.ceil(24 * hill.scale / cellSize));
  const col = cell % columns;
  const row = Math.floor(cell / columns);
  let snow = 0, sand = 0, green = 0;
  for (let y = Math.max(0, row - radius); y <= Math.min(rows - 1, row + radius); y++) {
    for (let x = Math.max(0, col - radius); x <= Math.min(columns - 1, col + radius); x++) {
      if ((x - col) ** 2 + (y - row) ** 2 > radius ** 2) continue;
      const cover = biome[y * columns + x];
      if (cover === BiomeCode.Snow) snow++;
      else if (cover === BiomeCode.Sand) sand++;
      else if (cover === BiomeCode.Forest || cover === BiomeCode.Grass || cover === BiomeCode.Swamp) green++;
    }
  }
  if (snow > sand + green) return BiomeCode.Snow;
  if (sand > snow + green) return BiomeCode.Sand;
  return BiomeCode.Hills;
}

async function addIceDragonCave(project: MapProject, seed: number): Promise<void> {
  if (project.symbols.length + 2 > MAX_SYMBOLS) return;
  const site = findIceDragonCave(seed, project);
  if (!site) return;

  const { id } = await addCreatureToAtlas(project, 'perched-dragon', 'ice-blue');
  project.symbols.push(
    { kind: 'iso-cave', ...site.cave, scale: 1.15, name: ICE_DRAGON_CAVE_NAME,
      description: 'High on the snowy slope, a cave holds the ice dragon’s frozen hoard.' },
    { kind: 'custom', asset: id, ...site.dragon, scale: 1.25, name: 'Ice Dragon' },
  );
  if (project.labels.length < MAX_LABELS) {
    project.labels.push({
      text: ICE_DRAGON_CAVE_NAME, x: (site.cave.x + site.dragon.x) / 2,
      y: Math.max(site.cave.y, site.dragon.y) + 35, size: 23, font: 'im-fell-dw-pica',
      bold: false, italic: true, color: 'ink', halo: true, letterSpacing: 1,
    });
  }
}

async function addCreatureToAtlas(
  project: MapProject, slug: typeof BUNDLED_CREATURES[number]['slug'], colour: DragonColour = 'copper',
) {
  const creature = BUNDLED_CREATURES.find((entry) => entry.slug === slug)!;
  const icon = await loadCreatureIcon(creature, 'coloured', colour);
  if (creature.slug === 'perched-dragon') icon.name = dragonIconName(creature, colour);
  project.assets = [...projectAssets(project), icon];
  return icon;
}
