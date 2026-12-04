import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { defaultSoftCoastColors, drawCoastline } from './coastline-render';
import { createMapProject, setProjectSoftCoast, type MapProject } from './map-project';
import type { PaperLookContext } from './paper-look-render';
import { parseProjectFile, serializeProject } from './project-file';
import { cellColor, renderMapImage, type PixelBuffer } from './raster-renderer';
import { MAP_THEMES, mapThemePalette, setProjectTheme, type MapTheme } from './themes';
import { buildWaterTextureTile, projectWaterColors, setProjectWaterColors, waterColor } from './water-textures';

const SEA = '#1e6fa8';
const LAKE = '#7fc8e0';

/**
 * Land on the left half with a lake in it, Sea on the right half. Land fringe cells take the colour of
 * the water next to them.
 */
function shoreWithLake(): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  const { columns, rows } = project;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns / 2; col++) {
      const i = row * columns + col;
      const lake = row >= 8 && row < 16 && col >= 6 && col < 12;
      project.terrain[i] = lake ? TerrainCode.Water : TerrainCode.Land;
      project.biome[i] = lake ? BiomeCode.None : BiomeCode.Grass;
    }
  }
  return project;
}

function render(project: MapProject, theme?: MapTheme): Uint8ClampedArray {
  const buffer: PixelBuffer = { data: new Uint8ClampedArray(project.width * project.height * 4), width: project.width, height: project.height };
  renderMapImage(project, buffer, theme);
  return buffer.data;
}

function pixel(data: Uint8ClampedArray, project: MapProject, x: number, y: number): number[] {
  const o = (y * project.width + x) * 4;
  return [data[o], data[o + 1], data[o + 2]];
}

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function reopen(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

/** The colour strings of every soft coast glow stroke. */
function glowStrokes(project: MapProject, theme?: MapTheme): string[] {
  const strokes: string[] = [];
  const state: Record<string, unknown> = {};
  const context = new Proxy(state, {
    get: (target, key) => key in target ? target[String(key)] : key === 'stroke'
      ? () => { if (String(state['strokeStyle']).startsWith('rgba(')) strokes.push(String(state['strokeStyle'])); }
      : () => undefined,
    set: (target, key, value) => { target[String(key)] = value; return true; },
  }) as unknown as PaperLookContext;
  drawCoastline(context, buildCoastline(project, theme), theme, null, () => undefined);
  return strokes;
}

describe('custom Sea and Water colours', () => {
  it('draws and saves exactly as before without custom colours, and again after a reset', () => {
    const project = shoreWithLake();
    setProjectSoftCoast(project, true);
    const raster = render(project, 'parchment');
    const fringe = buildCoastline(project, 'parchment');
    const glow = glowStrokes(project, 'parchment');
    const file = serializeProject(project);
    expect(JSON.parse(file).settings.waterColors).toBeUndefined();

    setProjectWaterColors(project, { sea: SEA, water: LAKE });
    expect(render(project, 'parchment')).not.toEqual(raster);
    setProjectWaterColors(project, null);
    expect(Object.hasOwn(project.settings, 'waterColors')).toBe(false);
    expect(render(project, 'parchment')).toEqual(raster);
    expect(buildCoastline(project, 'parchment')).toEqual(fringe);
    expect(glowStrokes(project, 'parchment')).toEqual(glow);
    expect(serializeProject(project)).toBe(file);
    expect(buildWaterTextureTile('parchment', 'sea', 'waves', waterColor('parchment', 'sea', project)).data)
      .toEqual(buildWaterTextureTile('parchment', 'sea', 'waves').data);
  });

  it('paints Sea cells, the sea fringe and the sea texture in the custom Sea colour in every theme', () => {
    const project = shoreWithLake();
    setProjectWaterColors(project, { sea: SEA.toUpperCase() });
    expect(projectWaterColors(project)).toEqual({ sea: SEA });
    for (const theme of MAP_THEMES) {
      const data = render(project, theme);
      expect(pixel(data, project, 120, 50), theme).toEqual([30, 111, 168]);
      // The other colours follow the theme.
      expect(pixel(data, project, 30, 40), theme).toEqual([...cellColor(TerrainCode.Water, BiomeCode.None, theme)]);
      expect(pixel(data, project, 2, 2), theme).toEqual([...cellColor(TerrainCode.Land, BiomeCode.Grass, theme)]);
      const seaFringe = buildCoastline(project, theme).fringe.filter((cell) => cell.side === 'outside' && cell.x === 60);
      expect(seaFringe.length).toBeGreaterThan(0);
      expect(seaFringe.every((cell) => cell.rgb.join() === '30,111,168'), theme).toBe(true);
      const tile = buildWaterTextureTile(theme, 'sea', 'stipple', waterColor(theme, 'sea', project));
      const plain = Array.from({ length: tile.data.length / 4 }, (_, i) => Array.from(tile.data.slice(i * 4, i * 4 + 3)).join());
      expect(plain.filter((p) => p === '30,111,168').length, theme).toBeGreaterThan(plain.length / 2);
    }
  });

  it('paints Water cells, the lake fringe, the lake texture and the default water glow from the Lake colour', () => {
    const project = shoreWithLake();
    setProjectSoftCoast(project, true);
    setProjectWaterColors(project, { water: LAKE });
    for (const theme of MAP_THEMES) {
      const data = render(project, theme);
      expect(pixel(data, project, 40, 40), theme).toEqual(rgb(LAKE));
      expect(pixel(data, project, 120, 50), theme).toEqual([...cellColor(TerrainCode.Sea, BiomeCode.None, theme)]);
      const lakeFringe = buildCoastline(project, theme).fringe.filter((cell) => cell.side === 'outside' && cell.x < 56);
      expect(lakeFringe.length).toBeGreaterThan(0);
      expect(lakeFringe.every((cell) => cell.rgb.join() === rgb(LAKE).join()), theme).toBe(true);
      expect(buildWaterTextureTile(theme, 'water', 'waves', waterColor(theme, 'water', project)).data)
        .not.toEqual(buildWaterTextureTile(theme, 'water', 'waves').data);
      // The water glow is the Lake colour lightened halfway to white: rgb(191,228,240).
      expect(defaultSoftCoastColors(theme, LAKE).water).toBe('#bfe4f0');
      const glow = glowStrokes(project, theme);
      expect(glow.slice(4).every((c) => c.startsWith('rgba(191,228,240,')), theme).toBe(true);
    }
    // A custom glow colour wins over the Lake colour.
    project.settings.softCoastStyle = { waterColor: '#40e0d0' };
    expect(glowStrokes(project, 'coloured').slice(4).every((c) => c.startsWith('rgba(64,224,208,'))).toBe(true);
  });

  it('keeps the custom colour through a theme switch while the other colours follow the theme', () => {
    const project = shoreWithLake();
    setProjectWaterColors(project, { sea: SEA });
    setProjectTheme(project, 'monochrome');
    const data = render(project, 'monochrome');
    expect(pixel(data, project, 120, 50)).toEqual([30, 111, 168]);
    expect(pixel(data, project, 40, 40)).toEqual(rgb(mapThemePalette('monochrome').terrainColors[TerrainCode.Water]));
  });

  it('round-trips both colours and stays valid in version 2 files', () => {
    const project = shoreWithLake();
    setProjectWaterColors(project, { sea: SEA, water: LAKE });
    const text = serializeProject(project);
    expect(JSON.parse(text).settings.waterColors).toEqual({ sea: SEA, water: LAKE });
    const opened = reopen(text);
    expect(opened.settings.waterColors).toEqual({ sea: SEA, water: LAKE });
    expect(serializeProject(opened)).toBe(text);

    const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
    file.version = 2;
    delete file.regions;
    file.settings.waterColors = { water: '#7FC8E0' };
    expect(reopen(JSON.stringify(file)).settings.waterColors).toEqual({ water: LAKE });
  });

  it('rejects invalid colours, empty objects, unknown keys and version 1 files', () => {
    const base = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
    const cases: [unknown, number, string][] = [
      [{ sea: 'blue' }, 3, 'settings.waterColors.sea must be a six-digit RGB colour'],
      [{ water: '#12345' }, 3, 'settings.waterColors.water must be a six-digit RGB colour'],
      [{ sea: null }, 3, 'settings.waterColors.sea must be a six-digit RGB colour'],
      [{}, 3, 'settings.waterColors must have a sea or a water key'],
      [{ sea: SEA, land: SEA }, 3, 'settings.waterColors has an unknown key'],
      ['#1e6fa8', 3, 'settings.waterColors must be an object'],
      [{ sea: SEA }, 1, 'settings has an unknown key'],
    ];
    for (const [waterColors, version, message] of cases) {
      const file = structuredClone(base);
      file.version = version;
      if (version < 3) delete file.regions;
      file.settings.waterColors = waterColors;
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok, JSON.stringify(waterColors)).toBe(false);
      if (!result.ok) expect(result.error).toContain(message);
    }
  });
});
