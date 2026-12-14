import { projectAssets } from '../map/assets';
import { ATLAS_THEMES, type AtlasGeneration, type AtlasThemeId } from '../map/atlas-themes';
import { findCoveEncounter } from '../map/generated-sea-creatures';
import { generateSeaRoutes } from '../map/generated-sea-routes';
import type { WorldGenerationOptions } from '../map/generation-options';
import { DRAGON_ISLE_NAME, PIRATE_HARBOUR_NAME } from '../map/island-chain';
import { createMapProject, type MapProject } from '../map/map-project';
import { MAX_PATHS } from '../map/paths';
import { hash2 } from '../map/prng';
import { parseProjectFile } from '../map/project-file';
import { MAX_SYMBOLS } from '../map/symbols';
import { setProjectTheme } from '../map/themes';
import { BUNDLED_CREATURES, loadCreatureIcon } from './bundled-creatures';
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
    symbols3d: true, treeStyle: '3d',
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
      if (symbol.kind === 'iso-hill') symbol.kind = 'iso-snowy-hill';
      if (symbol.kind === 'iso-foothills') symbol.kind = 'iso-snowy-foothills';
    }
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

async function addCreatureToAtlas(project: MapProject, slug: typeof BUNDLED_CREATURES[number]['slug']) {
  const icon = await loadCreatureIcon(BUNDLED_CREATURES.find((creature) => creature.slug === slug)!);
  project.assets = [...projectAssets(project), icon];
  return icon;
}
