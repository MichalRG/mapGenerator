import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject, parseProjectFile } from '../map/project-file';
import { samplePlacedPath } from '../map/path-geometry';
import { buildPlacedRegionOutline, hitTestRegion } from '../map/region-geometry';
import { EditorStore, type PathEditing, type RegionEditing } from './editor-store';

function reopenedGeometry(): MapProject {
  const project = createMapProject({ width: 256, height: 256 });
  Object.assign(project.settings, {
    detailOf: { parentTitle: 'Northreach', x: 0, y: 0, width: 128, height: 128, scale: 2 },
  });
  project.paths.push(Object.assign({
    kind: 'road' as const, width: 4,
    points: [{ x: 20, y: 20 }, { x: 100, y: 20 }, { x: 100, y: 100 }],
  }, { geometry: 'linear' as const }));
  project.regions.push(Object.assign({
    kind: 'kingdom' as const, color: 'gold' as const, borderStyle: 'dashed' as const, name: 'Ring Kingdom',
    points: [
      { x: 10, y: 10 }, { x: 240, y: 10 }, { x: 240, y: 240 }, { x: 10, y: 240 },
      { x: 80, y: 80 }, { x: 180, y: 80 }, { x: 180, y: 180 }, { x: 80, y: 180 },
    ],
  }, { ringStarts: [0, 4] }));
  const result = parseProjectFile(serializeProject(project));
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('DT1 reopened bounded geometry editing', () => {
  it('DT1 selects and edits a reopened linear path without resmoothing it through undo and redo', () => {
    const store = new EditorStore(), paths = store as unknown as PathEditing;
    store.loadProject(reopenedGeometry());
    store.setViewportSize(256, 256);
    store.selectTool('select-path');
    paths.selectPathAt({ x: 60, y: 20 });
    expect(paths.selectedPathIndex()).toBe(0);
    paths.endPathDrag();
    const before = serializeProject(store.project);
    paths.selectPathAt({ x: 100, y: 20 });
    paths.dragPath({ x: 120, y: 20 });
    paths.endPathDrag();
    expect(store.project.paths[0].points[1]).toEqual({ x: 120, y: 20 });
    expect(store.project.paths[0]).toMatchObject({ geometry: 'linear', width: 4 });
    const samples = samplePlacedPath(store.project.paths[0]);
    expect(samples[0]).toEqual(store.project.paths[0].points[0]);
    expect(samples[samples.length - 1]).toEqual(store.project.paths[0].points[store.project.paths[0].points.length - 1]);
    for (const p of samples) {
      expect(p.y === 20 || Math.abs(p.x - (120 - (p.y - 20) / 4)) < 1e-6).toBe(true);
    }
    const after = serializeProject(store.project);
    expect(after).not.toBe(before);
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    store.redo();
    expect(serializeProject(store.project)).toBe(after);
  });

  it('DT1 edits a reopened multiring region and preserves its hole geometry notes and style through history', () => {
    const store = new EditorStore(), regions = store as unknown as RegionEditing;
    store.loadProject(reopenedGeometry());
    store.setViewportSize(256, 256);
    store.selectTool('select-region');
    regions.selectRegionAt({ x: 30, y: 30 });
    expect(regions.selectedRegionIndex()).toBe(0);
    expect(hitTestRegion(store.project.regions, { x: 130, y: 130 }, 16)).toBe(-1);
    expect(buildPlacedRegionOutline(store.project.regions[0]).bounds).toEqual({ left: 10, top: 10, right: 240, bottom: 240 });
    const before = serializeProject(store.project);
    regions.selectRegionAt({ x: 10, y: 10 });
    regions.dragRegionPoint({ x: 20, y: 10 });
    regions.endRegionDrag();
    expect(store.project.regions[0].points[0]).toEqual({ x: 20, y: 10 });
    expect(store.project.regions[0]).toMatchObject({ ringStarts: [0, 4], name: 'Ring Kingdom', color: 'gold', borderStyle: 'dashed' });
    expect(hitTestRegion(store.project.regions, { x: 130, y: 130 }, 16)).toBe(-1);
    const after = serializeProject(store.project);
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    store.redo();
    expect(serializeProject(store.project)).toBe(after);
  });
});
