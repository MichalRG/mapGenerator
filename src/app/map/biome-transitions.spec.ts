import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { drawVisibleCoastline } from './coastline-render';
import { createMapProject } from './map-project';
import { SvgRecordingContext } from './svg-recording-context';
import { SvgDocumentWriter } from './svg-writer';

it('adds feathered strokes on shared land borders in visible SVG output', () => {
  const project = createMapProject({ width: 96, height: 64 });
  project.terrain.fill(TerrainCode.Land);
  for (let row = 0; row < project.rows; row++) {
    const start = row * project.columns;
    project.biome.fill(BiomeCode.Forest, start, start + 12);
    project.biome.fill(BiomeCode.Sand, start + 12, start + project.columns);
    project.terrain[start] = TerrainCode.Water;
  }
  const sharp = buildCoastline(project);
  project.settings.smoothBiomeTransitions = true;
  const smooth = buildCoastline(project);
  expect(smooth.biomes?.regions).toEqual(sharp.biomes?.regions);
  expect(smooth.fillRings).toEqual(sharp.fillRings);
  expect(smooth.biomes?.transitions).toHaveLength(1);
  const [{ segments }] = smooth.biomes!.transitions!;
  expect(segments.length).toBeGreaterThan(0);
  expect(segments.filter((_, i) => i % 2 === 0)).toEqual(
    Array(segments.length / 2).fill(48),
  );

  const exportSvg = (geometry: typeof smooth, land: boolean) => {
    const writer = new SvgDocumentWriter(project.width, project.height, 'Transitions');
    const ctx = new SvgRecordingContext(writer, () => null, () => null);
    drawVisibleCoastline(ctx as unknown as CanvasRenderingContext2D, geometry, { land, water: true });
    const svg = new DOMParser().parseFromString(writer.finish().join(''), 'image/svg+xml');
    return [...svg.querySelectorAll('use[stroke][opacity]')];
  };
  expect(exportSvg(sharp, true)).toHaveLength(0);
  expect(exportSvg(smooth, false)).toHaveLength(0);
  const strokes = exportSvg(smooth, true);
  expect(strokes.length).toBeGreaterThan(2);
  expect(new Set(strokes.map((stroke) => stroke.getAttribute('stroke'))))
    .toEqual(new Set(['#2f6b2f', '#e6d08a']));
  expect(new Set(strokes.map((stroke) => stroke.getAttribute('stroke-width'))).size)
    .toBeGreaterThan(2);
  expect(strokes.every((stroke) => stroke.closest('g[clip-path]'))).toBe(true);
  expect(new Set(strokes.map((stroke) => stroke.getAttribute('href'))).size).toBe(2);
});

it('keeps biomes on opposite sides of a water channel distinct', () => {
  const project = createMapProject({ width: 96, height: 64 });
  project.terrain.fill(TerrainCode.Land);
  for (let row = 0; row < project.rows; row++) {
    const start = row * project.columns;
    project.biome.fill(BiomeCode.Forest, start, start + 12);
    project.biome.fill(BiomeCode.Sand, start + 13, start + project.columns);
    project.terrain[start + 12] = TerrainCode.Water;
  }
  // An unrelated transition ensures the map still builds biome geometry.
  project.biome[0] = BiomeCode.Hills;
  project.settings.smoothBiomeTransitions = true;
  const pairs = buildCoastline(project).biomes?.transitions;
  expect(pairs?.map(({ a, b }) => [a.biome, b.biome])).toEqual([[BiomeCode.Forest, BiomeCode.Hills]]);
});
