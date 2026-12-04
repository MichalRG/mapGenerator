import { BiomeCode, TerrainCode } from './catalog';
import { copyBiomeLooks, shadeChannel, type BiomeLooks } from './biome-looks';
import { buildBiomeTextureTiles, buildShadedBiomeTextureTile } from './biome-textures';
import { buildDetailProject } from './detail-project';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { cellColor } from './raster-renderer';
import { mapThemePalette } from './themes';

const hex = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
const withLooks = (biomeLooks: BiomeLooks) => ({ settings: { biomeLooks } });
const land = (biome: BiomeCode, looks?: BiomeLooks, theme: 'coloured' | 'monochrome' = 'coloured') =>
  [...cellColor(TerrainCode.Land, biome, theme, looks ? withLooks(looks) : undefined)];

describe('Biome look Shade', () => {
  it('darkens Forest by scaling each channel and lightens Grass toward white', () => {
    const forest = hex(mapThemePalette('coloured').biomeColors[BiomeCode.Forest]);
    const grass = hex(mapThemePalette('coloured').biomeColors[BiomeCode.Grass]);
    expect(land(BiomeCode.Forest, { [BiomeCode.Forest]: { mode: 'built-in', shade: -0.2 } }))
      .toEqual(forest.map((c) => Math.round(c * 0.8)));
    expect(land(BiomeCode.Grass, { [BiomeCode.Grass]: { mode: 'built-in', builtInVariant: 3, shade: 0.3 } }))
      .toEqual(grass.map((c) => Math.round(c + (255 - c) * 0.3)));
  });

  it('keeps lightened Snow within its channels and 255, and Monochrome grey', () => {
    const snow = hex(mapThemePalette('coloured').biomeColors[BiomeCode.Snow]);
    const lighter = land(BiomeCode.Snow, { [BiomeCode.Snow]: { mode: 'built-in', shade: 0.5 } });
    lighter.forEach((c, i) => expect(c).toBeGreaterThanOrEqual(snow[i]));
    lighter.forEach((c) => expect(c).toBeLessThanOrEqual(255));
    const grey = land(BiomeCode.Rocks, { [BiomeCode.Rocks]: { mode: 'built-in', shade: -0.35 } }, 'monochrome');
    expect(new Set(grey).size).toBe(1);
    expect(grey[0]).toBe(shadeChannel(hex(mapThemePalette('monochrome').biomeColors[BiomeCode.Rocks])[0], -0.35));
  });

  it('ignores the shade of Manual colour and imported PNG looks', () => {
    expect(land(BiomeCode.Forest, { [BiomeCode.Forest]: { mode: 'manual', color: '#806040', shade: -0.2 } }))
      .toEqual([0x80, 0x60, 0x40]);
    const png = { name: 'p', data: 'data:image/png;base64,AA==' };
    expect(land(BiomeCode.Forest, { [BiomeCode.Forest]: { mode: 'png', png, shade: -0.2 } })).toEqual(land(BiomeCode.Forest));
  });

  it('shades every built-in texture variant tile of the biome only', () => {
    for (const variant of [1, 2, 3] as const) {
      const plain = buildBiomeTextureTiles('coloured', variant).get(BiomeCode.Rocks)!;
      const darker = buildShadedBiomeTextureTile(BiomeCode.Rocks, 'coloured', variant, -0.2);
      expect(Array.from(darker.data)).toEqual(
        Array.from(plain.data, (c, i) => (i % 4 === 3 ? c : shadeChannel(c, -0.2))),
      );
    }
  });

  it('round-trips a shade through Save and Open, keeps it on inactive modes and carries it into detail maps', () => {
    const project = createMapProject({ width: 128, height: 128 });
    project.settings.biomeLooks = {
      [BiomeCode.Grass]: { mode: 'built-in', shade: 0.35 },
      [BiomeCode.Forest]: { mode: 'manual', color: '#123456', shade: -0.2 },
    };
    const text = serializeProject(project);
    expect(JSON.parse(text).settings.biomeLooks).toEqual({
      [BiomeCode.Grass]: { mode: 'built-in', shade: 0.35 },
      [BiomeCode.Forest]: { mode: 'manual', color: '#123456', shade: -0.2 },
    });
    const opened = parseProjectFile(text);
    if (!opened.ok) throw new Error(opened.error);
    expect(serializeProject(opened.project)).toBe(text);
    const detail = buildDetailProject(opened.project, {
      area: { x: 0, y: 0, width: 64, height: 64 },
      scale: 2,
      name: 'Shaded detail',
      addCoastlineDetail: false,
    });
    expect(detail.settings.biomeLooks?.[BiomeCode.Grass]).toEqual({ mode: 'built-in', shade: 0.35 });
  });

  it('rejects shades out of range, zero, non-numeric, over two decimals or on None', () => {
    const file = (biome: number, shade: unknown) => {
      const project = createMapProject({ width: 128, height: 128 });
      const saved = JSON.parse(serializeProject(project));
      saved.settings.biomeLooks = { [biome]: { mode: 'built-in', shade } };
      return JSON.stringify(saved);
    };
    for (const shade of [0.7, -0.51, 0, 'x', 0.125, null])
      expect(parseProjectFile(file(BiomeCode.Grass, shade)).ok, String(shade)).toBe(false);
    expect(parseProjectFile(file(BiomeCode.None, 0.2)).ok).toBe(false);
    expect(parseProjectFile(file(BiomeCode.Grass, -0.5)).ok).toBe(true);
  });

  it('drops absent or invalid shades so unshaded looks stay unchanged', () => {
    expect(copyBiomeLooks({ [BiomeCode.Grass]: { mode: 'built-in', shade: 0 } })).toEqual({});
    expect(copyBiomeLooks({ [BiomeCode.None]: { mode: 'built-in', shade: 0.2 } })).toEqual({});
  });
});
