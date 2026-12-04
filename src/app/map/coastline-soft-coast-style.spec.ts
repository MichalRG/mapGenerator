import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { COASTLINE_WIDTH, drawCoastline, softCoastStrokes } from './coastline-render';
import { createMapProject, setProjectSoftCoast, setProjectSoftCoastStyle, type MapProject } from './map-project';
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
      [{ strength: 1 }, true, 3, 'settings.softCoastStyle.width must be a number'],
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
