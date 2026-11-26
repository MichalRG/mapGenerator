import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import { parseProjectFile, serializeProject } from './project-file';
import { mapThemePalette } from './themes';

type LineStyle = 'solid' | 'dashed' | 'dotted' | 'slashes' | 'double';
interface StyledPath extends PlacedPath { lineStyle?: LineStyle; color?: string }
interface Wire {
  version: number;
  paths: Record<string, unknown>[];
  regions?: unknown[];
  settings: Record<string, unknown>;
}
const styles: LineStyle[] = ['solid', 'dashed', 'dotted', 'slashes', 'double'];
function path(kind: PlacedPath['kind'] = 'road'): StyledPath {
  return { kind, width: 2.5, points: [{ x: 10, y: 20 }, { x: 100, y: 60 }] };
}
function open(text: string): MapProject {
  const parsed = parseProjectFile(text);
  expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.project;
}
function wire(): Wire {
  return JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 }))) as Wire;
}

describe('W3 saved path overrides', () => {
  it('W3 current files round-trip styles and RGB while legacy and redundant defaults inherit', () => {
    for (const version of [3, 4]) {
      for (const kind of ['road', 'sea-route'] as const) {
        for (const lineStyle of styles) {
          const file = wire();
          file.version = version;
          file.paths = [{ ...path(kind), lineStyle, color: '#A1b2C3',
            ...(version === 4 ? { geometry: 'linear' } : {}) }];
          const opened = open(JSON.stringify(file));
          const actual = opened.paths[0] as StyledPath;
          expect(actual.color?.toLowerCase()).toBe('#a1b2c3');
          expect(actual.lineStyle).toBe(lineStyle === (kind === 'road' ? 'solid' : 'dashed') ? undefined : lineStyle);
          expect(actual.width).toBe(2.5);
          const saved = JSON.parse(serializeProject(opened)) as Wire;
          expect(saved.version).toBe(version);
          expect(open(JSON.stringify(saved)).paths).toEqual(opened.paths);
        }
      }
    }
    for (const version of [1, 2, 3, 4]) {
      const file = wire();
      file.version = version;
      if (version < 3) delete file.regions;
      file.paths = [path('road'), path('sea-route'), path('river')].map((p) => ({ ...p }));
      const opened = open(JSON.stringify(file));
      expect(opened.paths).toEqual(file.paths);
      const saved = JSON.parse(serializeProject(opened)) as Wire;
      expect(saved.version).toBe(3);
      expect(saved.paths.every((p) => !('color' in p) && !('lineStyle' in p))).toBe(true);
    }
    for (const kind of ['road', 'sea-route', 'river'] as const) {
      const palette = mapThemePalette('parchment');
      const color = kind === 'sea-route' ? palette.seaRoute : palette[kind];
      const file = wire();
      file.settings['theme'] = 'parchment';
      file.paths = [{ ...path(kind), color: color.toUpperCase(),
        ...(kind === 'river' ? {} : { lineStyle: kind === 'road' ? 'solid' : 'dashed' }) }];
      expect(open(JSON.stringify(file)).paths).toEqual([path(kind)]);
    }
    const river = wire();
    river.paths = [{ ...path('river'), color: '#A1b2C3' }];
    expect((open(JSON.stringify(river)).paths[0] as StyledPath).color?.toLowerCase()).toBe('#a1b2c3');
  });

  it('W3 Save omits current defaults without erasing a live palette-matching override', () => {
    const project = createMapProject({ width: 128, height: 128 });
    const color = mapThemePalette('parchment').road;
    const styled: StyledPath = { ...path(), lineStyle: 'double', color };
    project.paths.push(styled);
    project.settings.theme = 'parchment';
    const before = structuredClone(styled);
    const saved = JSON.parse(serializeProject(project)) as Wire;
    expect(saved.paths[0]['lineStyle']).toBe('double');
    expect(saved.paths[0]).not.toHaveProperty('color');
    expect(project.paths[0]).toEqual(before);
    expect(open(JSON.stringify(saved)).paths[0]).not.toHaveProperty('color');
    project.settings.theme = 'coloured';
    const colored = JSON.parse(serializeProject(project)) as Wire;
    expect(colored.paths[0]['color']).toBe(color);
    expect((project.paths[0] as StyledPath).color).toBe(color);
    for (const kind of ['road', 'sea-route'] as const) {
      const defaults = createMapProject({ width: 128, height: 128 });
      const palette = mapThemePalette('coloured');
      const p: StyledPath = { ...path(kind), color: kind === 'road' ? palette.road : palette.seaRoute,
        lineStyle: kind === 'road' ? 'solid' : 'dashed' };
      defaults.paths.push(p);
      expect((JSON.parse(serializeProject(defaults)) as Wire).paths).toEqual([path(kind)]);
      expect(defaults.paths[0]).toEqual(p);
    }
  });
});
