import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject } from './map-project';
import { cellColor } from './raster-renderer';
import { INK } from './symbol-art';
import {
  DEFAULT_MAP_THEME,
  MAP_THEMES,
  MAP_THEME_CATALOG,
  greyscaleColor,
  isMapTheme,
  mapThemeEntry,
  projectTheme,
  setProjectTheme,
  themeSymbolColor,
  type MapTheme,
} from './themes';

/**
 * The theme module and the palettes it defines, checked through the public colour lookups: cellColor
 * for terrain and biomes, themeSymbolColor(theme, INK) for the theme ink. Palette bounds are the
 * spec's testable stand-ins for "warm tan and sepia", "muted blue-grey", "dark brown ink", "greyscale"
 * and "black ink".
 */

type Rgb = readonly [number, number, number];
type CellColorFn = (terrain: number, biome: number, theme?: MapTheme) => Rgb;

const cellColorT = cellColor as unknown as CellColorFn;

const BIOMES_OTHER_THAN_NONE = [
  BiomeCode.Grass,
  BiomeCode.Sand,
  BiomeCode.Rocks,
  BiomeCode.Forest,
  BiomeCode.Snow,
  BiomeCode.Swamp,
  BiomeCode.Hills,
];

function parseHex(hex: string): Rgb {
  expect(hex).toMatch(/^#[0-9a-fA-F]{6}$/);
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

const key = (c: Rgb): string => c.join(',');
const inkOf = (theme: MapTheme): Rgb => parseHex(themeSymbolColor(theme, INK));

/** Every colour of one theme that the map can show, by name. */
function terrainColors(theme: MapTheme): { sea: Rgb; water: Rgb; land: Rgb } {
  return {
    sea: cellColorT(TerrainCode.Sea, BiomeCode.None, theme),
    water: cellColorT(TerrainCode.Water, BiomeCode.None, theme),
    land: cellColorT(TerrainCode.Land, BiomeCode.None, theme),
  };
}

function landBiomeColors(theme: MapTheme): Rgb[] {
  return BIOMES_OTHER_THAN_NONE.map((b: number) => cellColorT(TerrainCode.Land, b, theme));
}

const NOT_THEMES: unknown[] = [
  'Coloured',
  'Parchment',
  'MONOCHROME',
  'dark',
  '',
  ' coloured',
  'toString',
  'constructor',
  '__proto__',
  'hasOwnProperty',
  'valueOf',
  null,
  undefined,
  0,
  1,
  true,
  {},
  [],
  ['parchment'],
  { id: 'parchment' },
];

describe('map theme ids', () => {
  it('lists coloured, parchment and monochrome in that order, with Coloured as the default', () => {
    expect([...MAP_THEMES]).toEqual(['coloured', 'parchment', 'parchment-tinted', 'monochrome']);
    expect(DEFAULT_MAP_THEME).toBe('coloured');
  });

  it('labels the three themes Coloured, Parchment and Monochrome in MAP_THEMES order', () => {
    expect(MAP_THEME_CATALOG.map((e) => e.id)).toEqual([...MAP_THEMES]);
    expect(MAP_THEME_CATALOG.map((e) => e.label)).toEqual(['Coloured', 'Parchment', 'Parchment (tinted)', 'Monochrome']);
  });

  it('finds the catalog entry of each id with mapThemeEntry', () => {
    for (const entry of MAP_THEME_CATALOG) {
      const found = mapThemeEntry(entry.id);
      expect(found?.id).toBe(entry.id);
      expect(found?.label).toBe(entry.label);
    }
  });

  it('accepts exactly the three theme ids in isMapTheme', () => {
    for (const id of MAP_THEMES) expect(isMapTheme(id), id).toBe(true);
  });

  it('rejects every other value in isMapTheme, including prototype names and non-strings', () => {
    for (const value of NOT_THEMES) {
      expect(isMapTheme(value), String(JSON.stringify(value))).toBe(false);
    }
  });

  it('returns undefined from mapThemeEntry for every other value and never throws', () => {
    for (const value of NOT_THEMES) {
      expect(() => mapThemeEntry(value), String(JSON.stringify(value))).not.toThrow();
      expect(mapThemeEntry(value), String(JSON.stringify(value))).toBeUndefined();
    }
  });
});

describe('theme palettes through cellColor', () => {
  it('gives pairwise distinct colours to Sea, Water, Land and every Land biome in every theme', () => {
    for (const theme of MAP_THEMES) {
      const t = terrainColors(theme);
      const all = [t.sea, t.water, t.land, ...landBiomeColors(theme)];
      expect(new Set(all.map(key)).size, theme).toBe(all.length);
    }
  });

  it('paints Land with no biome in the Land terrain colour in every theme', () => {
    for (const theme of MAP_THEMES) {
      // A biome on Sea or Water never shows, and Land + None is the plain Land colour.
      expect(Array.from(cellColorT(TerrainCode.Land, BiomeCode.None, theme))).toEqual(
        Array.from(terrainColors(theme).land),
      );
      expect(Array.from(cellColorT(TerrainCode.Sea, BiomeCode.Forest, theme))).toEqual(
        Array.from(terrainColors(theme).sea),
      );
    }
  });

  it('gives Parchment and Monochrome different Sea, Water and Land colours than Coloured', () => {
    const base = terrainColors('coloured');
    for (const theme of ['parchment', 'monochrome'] as const) {
      const t = terrainColors(theme);
      expect(key(t.sea), `${theme} sea`).not.toBe(key(base.sea));
      expect(key(t.water), `${theme} water`).not.toBe(key(base.water));
      expect(key(t.land), `${theme} land`).not.toBe(key(base.land));
    }
  });

  it('keeps the Coloured palette on the catalog colours', () => {
    expect(Array.from(cellColorT(TerrainCode.Sea, BiomeCode.None, 'coloured'))).toEqual([0x1f, 0x4e, 0x79]);
    expect(Array.from(cellColorT(TerrainCode.Land, BiomeCode.Forest, 'coloured'))).toEqual([0x2f, 0x6b, 0x2f]);
    expect(Array.from(cellColorT(TerrainCode.Land, BiomeCode.Grass))).toEqual(
      Array.from(cellColorT(TerrainCode.Land, BiomeCode.Grass, 'coloured')),
    );
  });

  it('makes Parchment land and biomes warm (red at least green at least blue)', () => {
    const colours = [terrainColors('parchment').land, ...landBiomeColors('parchment')];
    for (const [r, g, b] of colours) {
      expect(r >= g && g >= b, `${r},${g},${b}`).toBe(true);
    }
  });

  it('makes Parchment sea and water muted blue-grey', () => {
    const t = terrainColors('parchment');
    for (const [r, g, b] of [t.sea, t.water]) {
      expect(b >= r && b >= g, `${r},${g},${b} leans blue`).toBe(true);
      expect(Math.max(r, g, b) - Math.min(r, g, b), `${r},${g},${b} is muted`).toBeLessThanOrEqual(64);
    }
  });

  it('makes the Parchment ink dark brown (red above green above blue, at most 0x50)', () => {
    const [r, g, b] = inkOf('parchment');
    expect(r > g && g > b).toBe(true);
    expect(Math.max(r, g, b)).toBeLessThanOrEqual(0x50);
  });

  it('makes every Monochrome terrain and biome colour a grey', () => {
    const t = terrainColors('monochrome');
    for (const [r, g, b] of [t.sea, t.water, t.land, ...landBiomeColors('monochrome')]) {
      expect(r === g && g === b, `${r},${g},${b}`).toBe(true);
    }
  });

  it('makes the Monochrome ink black (a grey of at most 0x20)', () => {
    const [r, g, b] = inkOf('monochrome');
    expect(r === g && g === b).toBe(true);
    expect(r).toBeLessThanOrEqual(0x20);
  });

  it('keeps the Coloured ink on the symbol INK colour', () => {
    expect(themeSymbolColor('coloured', INK)).toBe(INK);
  });
});

describe('greyscaleColor and themeSymbolColor', () => {
  it('maps white to white and black to black, always as #rrggbb', () => {
    expect(greyscaleColor('#ffffff').toLowerCase()).toBe('#ffffff');
    expect(greyscaleColor('#000000').toLowerCase()).toBe('#000000');
  });

  it('weights red, green and blue by luminance, not by their average', () => {
    // Rec. 601: 0.299 * 255 = 76.2 (0x4c) and 0.587 * 255 = 149.7 (0x96).
    expect(greyscaleColor('#ff0000').toLowerCase()).toBe('#4c4c4c');
    expect(greyscaleColor('#00ff00').toLowerCase()).toBe('#969696');
  });

  it('returns a grey for any colour and the same answer for the same input', () => {
    for (const hex of ['#6b4a2b', '#4f6b3a', '#a5503a', '#7d9bb0', '#123456']) {
      const [r, g, b] = parseHex(greyscaleColor(hex));
      expect(r === g && g === b, hex).toBe(true);
      expect(greyscaleColor(hex)).toBe(greyscaleColor(hex));
    }
  });

  it('returns the colour unchanged for Coloured', () => {
    for (const hex of [INK, '#6b4a2b', '#ffffff']) expect(themeSymbolColor('coloured', hex)).toBe(hex);
  });

  it('turns the symbol INK colour into a different, theme-specific ink in Parchment and Monochrome', () => {
    expect(themeSymbolColor('parchment', INK).toLowerCase()).not.toBe(INK);
    expect(themeSymbolColor('monochrome', INK).toLowerCase()).not.toBe(INK);
    expect(themeSymbolColor('parchment', INK).toLowerCase()).not.toBe(themeSymbolColor('monochrome', INK).toLowerCase());
  });

  it('leaves non-INK colours as drawn in Parchment', () => {
    for (const hex of ['#6b4a2b', '#4f6b3a', '#d8ccb0', '#ffffff']) {
      expect(themeSymbolColor('parchment', hex), hex).toBe(hex);
    }
  });

  it('turns non-INK colours into their luminance grey in Monochrome', () => {
    for (const hex of ['#6b4a2b', '#4f6b3a', '#d8ccb0', '#ffffff']) {
      expect(themeSymbolColor('monochrome', hex).toLowerCase(), hex).toBe(greyscaleColor(hex).toLowerCase());
    }
  });
});

describe('projectTheme and setProjectTheme', () => {
  function withTheme(value: unknown): ReturnType<typeof createMapProject> {
    const project = createMapProject({ width: 16, height: 16 });
    (project.settings as unknown as { theme?: unknown }).theme = value;
    return project;
  }

  it('reads Coloured from a project without a theme', () => {
    expect(projectTheme(createMapProject({ width: 16, height: 16 }))).toBe('coloured');
  });

  it('reads the stored theme of a Parchment or Monochrome project', () => {
    expect(projectTheme(withTheme('parchment'))).toBe('parchment');
    expect(projectTheme(withTheme('monochrome'))).toBe('monochrome');
  });

  it('reads Coloured from an invalid stored theme', () => {
    for (const value of ['dark', 'Parchment', '', 'toString', 5, null, true, {}, []]) {
      expect(projectTheme(withTheme(value)), JSON.stringify(value)).toBe('coloured');
    }
  });

  it('stores Parchment and Monochrome in the settings and keeps the name', () => {
    const project = createMapProject({ width: 16, height: 16 });
    setProjectTheme(project, 'parchment');
    expect(projectTheme(project)).toBe('parchment');
    setProjectTheme(project, 'monochrome');
    expect(projectTheme(project)).toBe('monochrome');
    expect(project.settings.name).toBe('Untitled map');
  });

  it('never stores Coloured: setting it leaves settings with exactly the key name', () => {
    const project = createMapProject({ width: 16, height: 16 });
    setProjectTheme(project, 'monochrome');
    setProjectTheme(project, 'coloured');
    expect(projectTheme(project)).toBe('coloured');
    expect(Object.keys(project.settings)).toEqual(['name']);
  });
});
