import { createMapProject } from './map-project';
import { MAX_PATHS, MAX_PATH_POINTS, type PlacedPath } from './paths';
import { parseProjectFile, serializeProject } from './project-file';

interface Wire {
  version: number;
  paths: Record<string, unknown>[];
  regions?: Record<string, unknown>[];
  settings: Record<string, unknown>;
}
const path: PlacedPath = {
  kind: 'road', width: 7, geometry: 'linear',
  points: [{ x: 0, y: 10 }, { x: 63.5, y: 31.25 }, { x: 128, y: 128 }],
};
function wire(): Wire {
  const project = createMapProject({ width: 128, height: 128 });
  const file = JSON.parse(serializeProject(project)) as Wire;
  file.version = 4;
  file.paths = [structuredClone(path) as unknown as Record<string, unknown>];
  return file;
}
function rejection(file: Wire): string {
  const result = parseProjectFile(JSON.stringify(file));
  expect(result.ok, 'W1 malformed project is rejected').toBe(false);
  if (result.ok) throw new Error('W1 invalid fixture accepted');
  return result.error;
}

describe('W1 ordinary linear path file contracts', () => {
  it('W1 saves and reopens exact ordinary and detail linear paths without new fields', () => {
    for (const detail of [false, true]) {
      const project = createMapProject({ width: 128, height: 128 });
      if (detail) {
        project.settings.detailOf = { parentTitle: 'Parent', x: 0, y: 0, width: 64, height: 64, scale: 2 };
        project.settings.detailSeed = 123;
      }
      project.paths.push(structuredClone(path));
      const text = serializeProject(project);
      const written = JSON.parse(text) as Wire;
      expect(written.version).toBe(4);
      expect(written.paths).toEqual([path]);
      expect(Object.keys(written.paths[0]).sort()).toEqual(['geometry', 'kind', 'points', 'width']);
      expect(written.settings).toEqual(project.settings);
      const result = parseProjectFile(text);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);
      expect(result.project.paths).toEqual([path]);
      expect(serializeProject(result.project)).toBe(text);
    }
  });

  it('W1 keeps legacy v1 through v4 readable and normalizes ordinary smooth maps to v3', () => {
    for (const version of [1, 2, 3, 4]) {
      const file = wire();
      file.version = version;
      file.paths = [];
      if (version < 3) delete file.regions;
      const result = parseProjectFile(JSON.stringify(file));
      expect(result.ok, `legacy version ${version}`).toBe(true);
      if (!result.ok) throw new Error(result.error);
      expect((JSON.parse(serializeProject(result.project)) as Wire).version).toBe(3);
    }
  });

  it('W1 retains strict geometry bounds limits and orphan detail validation in v4', () => {
    for (const [key, value, diagnostic] of [
      ['unexpected', true, 'unknown key'],
      ['geometry', 'spline', 'geometry'],
      ['points', [{ x: -0.01, y: 0 }, { x: 128, y: 128 }], 'points[0].x'],
      ['points', [{ x: 0, y: 0 }, { x: 128.01, y: 128 }], 'points[1].x'],
      ['points', Array.from({ length: MAX_PATH_POINTS + 1 }, () => ({ x: 10, y: 10 })), 'points'],
    ] as const) {
      const file = wire();
      file.paths[0][key] = value;
      expect(rejection(file)).toContain(diagnostic);
    }
    const excess = wire();
    excess.paths = Array.from({ length: MAX_PATHS + 1 }, () => ({ ...path }));
    expect(rejection(excess)).toContain('paths');
    const seed = wire();
    seed.paths = [];
    seed.settings['detailSeed'] = 1;
    expect(rejection(seed)).toContain('detailOf');
    const rings = wire();
    rings.paths = [];
    rings.regions = [{
      kind: 'region', color: 'gold', borderStyle: 'solid', ringStarts: [0],
      points: [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 128, y: 128 }, { x: 0, y: 128 }],
    }];
    expect(rejection(rings)).toContain('detailOf');
    for (const version of [1, 2, 3]) {
      const old = wire();
      old.version = version;
      if (version < 3) delete old.regions;
      expect(rejection(old)).toContain('geometry');
    }
  });
});
