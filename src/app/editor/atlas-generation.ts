import { iconDataUrl, isPngSignature, MAX_ICON_FILE_BYTES, projectAssets } from '../map/assets';
import { ATLAS_THEMES, type AtlasGeneration, type AtlasThemeId } from '../map/atlas-themes';
import { findCoveEncounter } from '../map/generated-sea-creatures';
import type { WorldGenerationOptions } from '../map/generation-options';
import { DRAGON_ISLE_NAME, PIRATE_HARBOUR_NAME } from '../map/island-chain';
import { createMapProject, type MapProject } from '../map/map-project';
import { hash2 } from '../map/prng';
import { parseProjectFile } from '../map/project-file';
import { MAX_SYMBOLS } from '../map/symbols';
import { setProjectTheme } from '../map/themes';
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
  if (atlas?.theme !== 'lanternwake-isles') return;

  const dragonIndex = project.symbols.findIndex(({ kind, name }) => kind === 'flying-dragon' && name === DRAGON_ISLE_NAME);
  if (dragonIndex >= 0) {
    const dragon = project.symbols[dragonIndex];
    if (hash2(atlas.seed, 156, 2) % 2 === 0) {
      const asset = await loadAtlasIcon(project, 'perched-dragon', 'Perched Dragon');
      project.symbols[dragonIndex] = { ...dragon, kind: 'custom', asset };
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
  const name = creature === 'kraken' ? 'Kraken' : 'Leviathan';
  const asset = await loadAtlasIcon(project, creature, name);
  project.symbols.push({ kind: 'custom', asset, name, x, y, scale: 1.65 });
}

async function loadAtlasIcon(project: MapProject, slug: string, name: string): Promise<string> {
  const response = await fetch(new URL(`atlas/${slug}.png`, document.baseURI));
  if (!response.ok) throw new Error('The atlas creature artwork could not be loaded.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_ICON_FILE_BYTES || !isPngSignature(bytes)) {
    throw new Error('The atlas creature artwork is not a supported PNG.');
  }
  const id = `atlas-${slug}`;
  project.assets = [...projectAssets(project), { id, name, data: iconDataUrl('png', bytes) }];
  return id;
}
