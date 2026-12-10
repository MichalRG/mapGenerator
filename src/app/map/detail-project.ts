import { createMapProject, type MapProject } from './map-project';
import { buildDetailTerrain } from './detail-terrain';
import { validateDetailOptions, type DetailOptions } from './detail-options';
import { clipDetailPath, clipDetailRegion } from './detail-item-clipping';
import { copyPlacedSymbol, MAX_SYMBOL_SCALE } from './symbols';
import { copyPlacedLabel, MAX_LABEL_SIZE } from './labels';
import { copyPlacedPath, MAX_PATH_POINTS, MAX_PATHS, MAX_PATH_WIDTH } from './paths';
import { copyPlacedRegion, MAX_REGION_POINTS } from './regions';
import type { Point } from './coordinates';
import { projectMapScale, setProjectMapScale } from './map-scale';
import { clampGridSize, projectGrid, setProjectGrid } from './map-grid';

export function buildDetailProject(source: MapProject, options: DetailOptions): MapProject {
  const valid = validateDetailOptions(options, source);
  if (!valid.ok) throw new RangeError(valid.reason);
  const { area, scale } = options;
  const project = createMapProject({ width: area.width * scale, height: area.height * scale });
  Object.assign(project, buildDetailTerrain(source, options));
  const transform = (p: Point): Point => ({ x: (p.x - area.x) * scale, y: (p.y - area.y) * scale });
  const inside = (p: Point) => p.x >= area.x && p.y >= area.y && p.x <= area.x + area.width && p.y <= area.y + area.height;
  project.symbols = source.symbols.filter(inside).map((s) =>
    ({ ...copyPlacedSymbol(s), ...transform(s), scale: Math.min(MAX_SYMBOL_SCALE, s.scale * scale) }));
  project.labels = source.labels.filter(inside).map((l) =>
    ({ ...copyPlacedLabel(l), ...transform(l), size: Math.min(MAX_LABEL_SIZE, l.size * scale) }));
  for (let i = 0; i < source.paths.length; i++) {
    const path = source.paths[i], clipped = clipDetailPath(path, area);
    for (const points of clipped.fragments) {
      if (points.length > MAX_PATH_POINTS) throw new RangeError(`paths[${i}] exceeds ${MAX_PATH_POINTS} clipped points`);
      if (project.paths.length >= MAX_PATHS) throw new RangeError(`paths must have at most ${MAX_PATHS} entries`);
      project.paths.push({ ...copyPlacedPath(path), points: points.map(transform), width: Math.min(MAX_PATH_WIDTH, path.width * scale),
        ...(!clipped.contained ? { geometry: 'linear' as const } : {}) });
    }
  }
  for (let i = 0; i < source.regions.length; i++) {
    const region = source.regions[i], clipped = clipDetailRegion(region, area);
    if (!clipped.rings.length) continue;
    if (clipped.contained) {
      project.regions.push({ ...copyPlacedRegion(region), points: region.points.map(transform) });
      continue;
    }
    const points = clipped.rings.flat();
    if (points.length > MAX_REGION_POINTS) throw new RangeError(`regions[${i}] exceeds ${MAX_REGION_POINTS} clipped points`);
    let count = 0;
    const ringStarts = clipped.rings.map((ring) => { const start = count; count += ring.length; return start; });
    project.regions.push({ ...copyPlacedRegion(region), points: points.map(transform), ringStarts });
  }
  const used = new Set(project.symbols.flatMap((s) => s.asset ? [s.asset] : []));
  const assets = source.assets?.filter((a) => used.has(a.id)).map((a) => ({ ...a }));
  if (assets?.length) project.assets = assets;
  if (source.textures) project.textures = {
    ...(source.textures.land ? { land: { ...source.textures.land } } : {}),
    ...(source.textures.sea ? { sea: { ...source.textures.sea } } : {}),
  };
  project.settings = {
    ...source.settings, name: options.name,
    ...(source.settings.hiddenLayers ? { hiddenLayers: [...source.settings.hiddenLayers] } : {}),
    ...(source.settings.lockedLayers ? { lockedLayers: [...source.settings.lockedLayers] } : {}),
    ...(source.settings.layerOrder ? { layerOrder: [...source.settings.layerOrder] } : {}),
    detailOf: { parentTitle: source.settings.name.trim() ? source.settings.name : 'Untitled map', ...area, scale },
  };
  delete project.settings.detailSeed;
  delete project.settings.compassPosition;
  // A detail map is not the output of its parent's generation options.
  delete project.settings.generation;
  if (source.settings.biomeLooks) project.settings.biomeLooks = copyBiomeLooks(source.settings.biomeLooks);
  if (source.settings.softCoastStyle) project.settings.softCoastStyle = { ...source.settings.softCoastStyle };
  if (source.settings.waterColors) project.settings.waterColors = { ...source.settings.waterColors };
  if (options.addCoastlineDetail) project.settings.detailSeed = options.seed;
  // The detail spans only area.width of the parent's width, and its map units are scaled up.
  const mapScale = projectMapScale(source);
  if (mapScale) setProjectMapScale(project, { distance: mapScale.distance * area.width / source.width, unit: mapScale.unit });
  else delete project.settings.mapScale;
  const grid = projectGrid(source);
  if (grid) setProjectGrid(project, { shape: grid.shape, size: clampGridSize(grid.size * scale) as number });
  else delete project.settings.grid;
  return project;
}
import { copyBiomeLooks } from './biome-looks';
