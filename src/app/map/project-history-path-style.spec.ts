import { createMapProject } from './map-project';
import type { PlacedPath } from './paths';
import { packCells, ProjectHistory, type HistoryEntry } from './project-history';

interface StyledPath extends PlacedPath { color?: string; lineStyle?: 'double' | 'dotted' }
function styled(): StyledPath {
  return { kind: 'road', width: 2.5, color: '#123456', lineStyle: 'double', geometry: 'linear',
    points: [{ x: 10, y: 10 }, { x: 30, y: 20 }] };
}

describe('W3 history snapshots', () => {
  it('W3 add delete edit and generation replay restore independent path overrides', () => {
    for (const type of ['path-add', 'path-delete', 'path-edit', 'generate'] as const) {
      const project = createMapProject({ width: 64, height: 64 });
      const history = new ProjectHistory();
      const original = styled(), expected = structuredClone(original);
      const inherited: PlacedPath = { kind: 'road', width: 2.5, geometry: 'linear',
        points: structuredClone(original.points) };
      let entry: HistoryEntry;
      if (type === 'path-add') {
        project.paths.push(original);
        entry = { type, index: 0, path: original };
      } else if (type === 'path-delete') {
        entry = { type, index: 0, path: original };
      } else if (type === 'path-edit') {
        project.paths.push(original);
        entry = { type, index: 0, before: inherited, after: original };
      } else {
        const cells = packCells(project.terrain, project.biome);
        entry = { type, before: cells, after: cells.slice(), insertIndex: 0, symbols: [], removedPaths: [original] };
      }
      history.push(entry);
      original.color = '#abcdef';
      original.lineStyle = 'dotted';
      original.points[0].x = 55;
      history.undo(project);
      if (type === 'path-delete' || type === 'generate') expect(project.paths).toEqual([expected]);
      else if (type === 'path-edit') expect(project.paths).toEqual([inherited]);
      else expect(project.paths).toEqual([]);
      history.redo(project);
      if (type === 'path-add' || type === 'path-edit') expect(project.paths).toEqual([expected]);
      else expect(project.paths).toEqual([]);
      history.undo(project);
      history.redo(project);
      if (type === 'path-add' || type === 'path-edit') {
        expect(project.paths[0]).toEqual(expected);
        expect(project.paths[0].points).not.toBe(expected.points);
      }
    }
  });
});
