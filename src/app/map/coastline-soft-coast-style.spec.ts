import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { COASTLINE_WIDTH, defaultCoastlineColor, defaultSoftCoastColors, drawCoastline, drawVisibleCoastline, softCoastStrokes } from './coastline-render';
import { createMapProject, projectCoastlineColor, setProjectCoastlineColor, setProjectSoftCoast, setProjectSoftCoastStyle, type MapProject } from './map-project';
import { MAP_THEMES, mapThemePalette, type MapTheme } from './themes';
import { parseProjectFile, serializeProject } from './project-file';
import type { PaperLookContext } from './paper-look-render';

function shore(): MapProject {
  const project = createMapProject({ width: 256, height: 192 });
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns / 2; col++) {
      const i = row * project.columns + col;
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Grass;
    }
  }
  return project;
}

/** The [lineWidth, strokeStyle] of every soft coast stroke. */
function bandStrokes(project: MapProject): [number, string][] {
  const strokes: [number, string][] = [];
  const state: Record<string, unknown> = {};
  const context = new Proxy(state, {
    get: (target, key) => key in target ? target[String(key)] : key === 'stroke'
      ? () => { if (Number(state['lineWidth']) !== COASTLINE_WIDTH && String(state['strokeStyle']).startsWith('rgba(')) strokes.push([Number(state['lineWidth']), String(state['strokeStyle'])]); }
      : () => undefined,
    set: (target, key, value) => { target[String(key)] = value; return true; },
  }) as unknown as PaperLookContext;
  drawCoastline(context, buildCoastline(project), undefined, null, () => undefined);
  return strokes;
}

const opacities = (strokes: [number, string][]) => strokes.map(([, color]) => Number(color.match(/,([\d.]+)\)$/)![1]));

function reopen(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('Soft coast strength and width', () => {
  it('keeps the default strokes and geometry at 100 %/100 % and scales widths and opacities otherwise', () => {
    expect(softCoastStrokes(undefined)).toEqual([[24, 0.04], [18, 0.06], [12, 0.09], [6, 0.14]]);
    expect(softCoastStrokes({ strength: 2, width: 1 }).map(([, o]) => o)).toEqual([0.08, 0.12, 0.18, 0.28]);
    expect(softCoastStrokes({ strength: 1, width: 0.5 }).map(([w]) => w)).toEqual([12, 9, 6, 3]);
    expect(softCoastStrokes({ strength: 3, width: 1 }, [[10, 0.5], [5, 0.2]])).toEqual([[10, 1], [5, 0.6]]);

    const project = shore();
    expect(bandStrokes(project)).toEqual([]);
    setProjectSoftCoast(project, true);
    const plain = bandStrokes(project);
    expect(plain.map(([w]) => w)).toEqual([24, 18, 12, 6, 24, 18, 12, 6]);
    setProjectSoftCoastStyle(project, { strength: 1, width: 1 });
    expect(Object.hasOwn(project.settings, 'softCoastStyle')).toBe(false);
    expect(Object.hasOwn(buildCoastline(project), 'softCoastStyle')).toBe(false);
    expect(bandStrokes(project)).toEqual(plain);

    setProjectSoftCoastStyle(project, { strength: 2, width: 1 });
    expect(opacities(bandStrokes(project))).toEqual([0.08, 0.12, 0.18, 0.28, 0.08, 0.12, 0.18, 0.28]);
    setProjectSoftCoastStyle(project, { strength: 1, width: 0.5 });
    expect(bandStrokes(project).map(([w]) => w)).toEqual([12, 9, 6, 3, 12, 9, 6, 3]);

    setProjectSoftCoast(project, false);
    expect(Object.hasOwn(project.settings, 'softCoastStyle')).toBe(false);
    expect(bandStrokes(project)).toEqual([]);
    setProjectSoftCoastStyle(project, { strength: 2, width: 2 });
    expect(Object.hasOwn(project.settings, 'softCoastStyle')).toBe(false);
  });

  it('round-trips a style and serialises maps at 100 %/100 % or with soft coast off exactly as before', () => {
    const project = shore();
    setProjectSoftCoast(project, true);
    const plain = serializeProject(project);
    expect(JSON.parse(plain).settings).not.toHaveProperty('softCoastStyle');
    setProjectSoftCoastStyle(project, { strength: 1.5, width: 0.75 });
    const text = serializeProject(project);
    expect(JSON.parse(text).settings.softCoastStyle).toEqual({ strength: 1.5, width: 0.75 });
    const opened = reopen(text);
    expect(opened.settings.softCoastStyle).toEqual({ strength: 1.5, width: 0.75 });
    expect(serializeProject(opened)).toBe(text);

    const explicitDefault = JSON.parse(plain);
    explicitDefault.settings.softCoastStyle = { strength: 1, width: 1 };
    expect(serializeProject(reopen(JSON.stringify(explicitDefault)))).toBe(plain);
  });

  it('rejects malformed, out-of-range or orphaned soft coast styles', () => {
    const project = shore();
    setProjectSoftCoast(project, true);
    const base = JSON.parse(serializeProject(project));
    const cases: [unknown, boolean, number, string][] = [
      [{ strength: 1, width: 10 }, true, 3, 'settings.softCoastStyle.width must be a number'],
      [{ strength: 0.2, width: 1 }, true, 3, 'settings.softCoastStyle.strength must be a number'],
      [{ strength: 1.234, width: 1 }, true, 3, 'settings.softCoastStyle.strength must be a number'],
      [{ strength: '1', width: 1 }, true, 3, 'settings.softCoastStyle.strength must be a number'],
      [{ strength: 1, width: null }, true, 3, 'settings.softCoastStyle.width must be a number'],
      [{ strength: 1, width: 2, extra: 1 }, true, 3, 'settings.softCoastStyle has an unknown key'],
      [[1, 2], true, 3, 'settings.softCoastStyle must be an object'],
      [{ strength: 2, width: 2 }, false, 3, 'settings.softCoastStyle requires settings.softCoast'],
      [{ strength: 2, width: 2 }, true, 1, 'settings has an unknown key'],
    ];
    for (const [style, softCoast, version, message] of cases) {
      const file = structuredClone(base);
      file.version = version;
      if (version < 3) delete file.regions;
      if (!softCoast) delete file.settings.softCoast;
      file.settings.softCoastStyle = style;
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok, JSON.stringify(style)).toBe(false);
      if (!result.ok) expect(result.error).toContain(message);
    }
    for (const version of [2, 3]) {
      const file = structuredClone(base);
      file.version = version;
      if (version < 3) delete file.regions;
      file.settings.softCoastStyle = { strength: 0.25, width: 3 };
      expect(reopen(JSON.stringify(file)).settings.softCoastStyle).toEqual({ strength: 0.25, width: 3 });
    }
  });
});

/** Every stroke as [lineWidth, strokeStyle], drawn with the given theme (and visibility when given). */
function allStrokes(project: MapProject, theme?: MapTheme, visibility?: { land: boolean; water: boolean }): [number, string][] {
  const strokes: [number, string][] = [];
  const state: Record<string, unknown> = {};
  const context = new Proxy(state, {
    get: (target, key) => key in target ? target[String(key)] : key === 'stroke'
      ? () => { strokes.push([Number(state['lineWidth']), String(state['strokeStyle'])]); }
      : () => undefined,
    set: (target, key, value) => { target[String(key)] = value; return true; },
  }) as unknown as PaperLookContext;
  const geometry = buildCoastline(project, theme);
  if (visibility) drawVisibleCoastline(context, geometry, visibility, theme, null);
  else drawCoastline(context, geometry, theme, null, () => undefined);
  return strokes;
}

const outline = (strokes: [number, string][]) => strokes.filter(([w]) => w === COASTLINE_WIDTH).map(([, c]) => c);
const glow = (strokes: [number, string][]) => strokes.filter(([w]) => w !== COASTLINE_WIDTH).map(([, c]) => c);

describe('Coast colours', () => {
  it('draws exactly as before without custom colours, and again after a reset', () => {
    const project = shore();
    setProjectSoftCoast(project, true);
    setProjectSoftCoastStyle(project, { strength: 1.5, width: 1 });
    const plain = allStrokes(project, 'parchment');
    const file = serializeProject(project);
    setProjectCoastlineColor(project, '#8B4513');
    setProjectSoftCoastStyle(project, { strength: 1.5, width: 1, landColor: '#e8d39a', waterColor: '#40e0d0' });
    expect(allStrokes(project, 'parchment')).not.toEqual(plain);
    setProjectCoastlineColor(project, null);
    setProjectSoftCoastStyle(project, { strength: 1.5, width: 1 });
    expect(Object.hasOwn(project.settings, 'coastlineColor')).toBe(false);
    expect(allStrokes(project, 'parchment')).toEqual(plain);
    expect(serializeProject(project)).toBe(file);
    expect(Object.hasOwn(buildCoastline(project), 'coastlineColor')).toBe(false);
  });

  it('strokes the outline in the custom coastline colour in every theme, with or without soft coast', () => {
    const project = shore();
    setProjectCoastlineColor(project, '#8B4513');
    expect(projectCoastlineColor(project)).toBe('#8b4513');
    for (const theme of MAP_THEMES) {
      expect(outline(allStrokes(project, theme)), theme).toEqual(['#8b4513']);
      setProjectSoftCoast(project, true);
      expect(outline(allStrokes(project, theme)), theme).toEqual(['#8b4513']);
      expect(glow(allStrokes(project, theme)).every((c) => !c.startsWith('rgba(139,69,19,')), theme).toBe(true);
      setProjectSoftCoast(project, false);
    }
    expect(outline(allStrokes(project, 'coloured', { land: true, water: false }))).toEqual(['#8b4513']);
    setProjectCoastlineColor(project, null);
    expect(outline(allStrokes(project, 'parchment'))).toEqual([mapThemePalette('parchment').ink]);
  });

  it('uses the custom glow colours as-is, keeping the Strength-scaled opacities', () => {
    const project = shore();
    setProjectSoftCoast(project, true);
    setProjectSoftCoastStyle(project, { strength: 2, width: 1, landColor: '#e8d39a', waterColor: '#40e0d0' });
    for (const theme of MAP_THEMES) {
      expect(glow(allStrokes(project, theme)), theme).toEqual([
        'rgba(232,211,154,0.08)', 'rgba(232,211,154,0.12)', 'rgba(232,211,154,0.18)', 'rgba(232,211,154,0.28)',
        'rgba(64,224,208,0.08)', 'rgba(64,224,208,0.12)', 'rgba(64,224,208,0.18)', 'rgba(64,224,208,0.28)',
      ]);
    }
    expect(glow(allStrokes(project, 'coloured', { land: false, water: true }))).toEqual(
      ['rgba(64,224,208,0.08)', 'rgba(64,224,208,0.12)', 'rgba(64,224,208,0.18)', 'rgba(64,224,208,0.28)']);
    // Only one side custom: the other keeps the theme colour (the water side lightened).
    setProjectSoftCoastStyle(project, { strength: 1, width: 1, landColor: '#e8d39a' });
    const water = defaultSoftCoastColors('coloured').water;
    const rgb = [1, 3, 5].map((i) => parseInt(water.slice(i, i + 2), 16)).join(',');
    expect(glow(allStrokes(project, 'coloured'))[4]).toBe(`rgba(${rgb},0.04)`);
  });

  it('gives the theme defaults the pickers show', () => {
    for (const theme of MAP_THEMES) {
      const palette = mapThemePalette(theme);
      expect(defaultCoastlineColor(theme)).toBe(palette.ink.toLowerCase());
      expect(defaultSoftCoastColors(theme).land).toBe(palette.ink.toLowerCase());
      expect(defaultSoftCoastColors(theme).water).toMatch(/^#[\da-f]{6}$/);
    }
    const project = shore();
    setProjectSoftCoast(project, true);
    const strokes = glow(allStrokes(project, 'parchment'));
    const hex = (c: string) => '#' + c.match(/^rgba\((\d+),(\d+),(\d+),/)!.slice(1).map((v) => Number(v).toString(16).padStart(2, '0')).join('');
    expect(hex(strokes[0])).toBe(defaultSoftCoastColors('parchment').land);
    expect(hex(strokes[4])).toBe(defaultSoftCoastColors('parchment').water);
  });

  it('round-trips all three colours with 150 %/75 % and opens previous files unchanged', () => {
    const project = shore();
    setProjectSoftCoast(project, true);
    setProjectCoastlineColor(project, '#8b4513');
    setProjectSoftCoastStyle(project, { strength: 1.5, width: 0.75, landColor: '#E8D39A', waterColor: '#40e0d0' });
    const text = serializeProject(project);
    const settings = JSON.parse(text).settings;
    expect(settings.coastlineColor).toBe('#8b4513');
    expect(settings.softCoastStyle).toEqual({ strength: 1.5, width: 0.75, landColor: '#e8d39a', waterColor: '#40e0d0' });
    const opened = reopen(text);
    expect(opened.settings.softCoastStyle).toEqual(settings.softCoastStyle);
    expect(opened.settings.coastlineColor).toBe('#8b4513');
    expect(serializeProject(opened)).toBe(text);

    const colourOnly = shore();
    setProjectSoftCoast(colourOnly, true);
    setProjectSoftCoastStyle(colourOnly, { landColor: '#e8d39a' });
    expect(reopen(serializeProject(colourOnly)).settings.softCoastStyle).toEqual({ strength: 1, width: 1, landColor: '#e8d39a' });

    const old = shore();
    setProjectSoftCoast(old, true);
    const file = JSON.parse(serializeProject(old));
    file.settings.softCoastStyle = { strength: 1.5, width: 1 };
    const oldText = JSON.stringify(file);
    expect(serializeProject(reopen(oldText))).toBe(serializeProject(reopen(serializeProject(reopen(oldText)))));
    expect(JSON.parse(serializeProject(reopen(oldText))).settings.softCoastStyle).toEqual({ strength: 1.5, width: 1 });
    file.settings.softCoastStyle = { width: 2 };
    expect(reopen(JSON.stringify(file)).settings.softCoastStyle).toEqual({ strength: 1, width: 2 });
  });

  it('rejects invalid colours, unknown keys and glow colours without soft coast', () => {
    const project = shore();
    setProjectSoftCoast(project, true);
    const base = JSON.parse(serializeProject(project));
    const cases: [Record<string, unknown>, number, string][] = [
      [{ coastlineColor: 'red' }, 3, 'settings.coastlineColor must be a six-digit RGB colour'],
      [{ coastlineColor: '#12345' }, 3, 'settings.coastlineColor must be a six-digit RGB colour'],
      [{ coastlineColor: 0x123456 }, 3, 'settings.coastlineColor must be a six-digit RGB colour'],
      [{ coastlineColor: '#123456' }, 1, 'settings has an unknown key'],
      [{ softCoastStyle: { landColor: '#12' } }, 3, 'settings.softCoastStyle.landColor must be a six-digit RGB colour'],
      [{ softCoastStyle: { waterColor: 'turquoise' } }, 3, 'settings.softCoastStyle.waterColor must be a six-digit RGB colour'],
      [{ softCoastStyle: { landColor: '#123456', glowColor: '#123456' } }, 3, 'settings.softCoastStyle has an unknown key'],
      [{ softCoast: undefined, softCoastStyle: { landColor: '#123456' } }, 3, 'settings.softCoastStyle requires settings.softCoast'],
    ];
    for (const [settings, version, message] of cases) {
      const file = structuredClone(base);
      file.version = version;
      if (version < 3) delete file.regions;
      Object.assign(file.settings, settings);
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok, JSON.stringify(settings)).toBe(false);
      if (!result.ok) expect(result.error).toContain(message);
    }
    for (const version of [2, 3]) {
      const file = structuredClone(base);
      file.version = version;
      if (version < 3) delete file.regions;
      file.settings.coastlineColor = '#ABCDEF';
      expect(reopen(JSON.stringify(file)).settings.coastlineColor).toBe('#abcdef');
    }
  });
});
