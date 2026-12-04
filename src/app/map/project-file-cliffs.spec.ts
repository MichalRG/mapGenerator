import { createMapProject, type MapProject } from './map-project';
import type { PlacedPath } from './paths';
import { parseProjectFile, serializeProject } from './project-file';

interface Wire {
  version: number;
  paths: Record<string, unknown>[];
  regions?: unknown[];
}

const points = [{ x: 10, y: 20 }, { x: 100, y: 60 }];

function wire(version = 3): Wire {
  const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 }))) as Wire;
  file.version = version;
  if (version < 3) delete file.regions;
  return file;
}

function parse(file: Wire): ReturnType<typeof parseProjectFile> {
  return parseProjectFile(JSON.stringify(file));
}

function open(file: Wire): MapProject {
  const parsed = parse(file);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.project;
}

describe('cliff paths in project files', () => {
  it('round-trips cliffs facing either side from version 2 and writes cliffSide only when left', () => {
    const project = createMapProject({ width: 128, height: 128 });
    const right: PlacedPath = { kind: 'cliff', width: 8, points };
    const left: PlacedPath = { kind: 'cliff', width: 8, points, cliffSide: 'left', color: '#a0522d' };
    project.paths.push(right, left);
    const text = serializeProject(project);
    const saved = JSON.parse(text) as Wire;
    expect(saved.paths[0]).toEqual({ kind: 'cliff', width: 8, points });
    expect(Object.keys(saved.paths[1])).toEqual(['kind', 'width', 'points', 'color', 'cliffSide']);
    const reopened = open(saved);
    expect(reopened.paths).toEqual([right, left]);
    expect(serializeProject(reopened)).toBe(text);

    for (const version of [2, 3, 4]) {
      const file = wire(version);
      file.paths = [{ kind: 'cliff', width: 8, points, cliffSide: 'left' }];
      expect(open(file).paths).toEqual([{ kind: 'cliff', width: 8, points, cliffSide: 'left' }]);
    }
  });

  it('rejects cliffSide on other kinds, unknown cliffSide values, line styles on cliffs and version 1 cliffs', () => {
    const bad: [number, Record<string, unknown>][] = [
      [3, { kind: 'road', width: 4, points, cliffSide: 'left' }],
      [3, { kind: 'river', width: 4, points, cliffSide: 'left' }],
      [3, { kind: 'cliff', width: 8, points, cliffSide: 'up' }],
      [3, { kind: 'cliff', width: 8, points, cliffSide: 'right' }],
      [3, { kind: 'cliff', width: 8, points, lineStyle: 'solid' }],
      [1, { kind: 'cliff', width: 8, points }],
    ];
    for (const [version, path] of bad) {
      const file = wire(version);
      file.paths = [path];
      expect(parse(file).ok, JSON.stringify(path)).toBe(false);
    }
  });
});
