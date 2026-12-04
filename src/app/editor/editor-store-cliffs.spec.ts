import type { Point } from '../map/coordinates';
import type { PlacedPath } from '../map/paths';
import { EditorStore } from './editor-store';

const pt = (x: number, y: number): Point => ({ x, y });

function drawCliff(store: EditorStore, from: Point, to: Point): PlacedPath {
  store.selectTool('draw-path');
  store.selectPathKind('cliff');
  store.addPathPoint(from);
  store.addPathPoint(to);
  store.finishPath();
  return store.project.paths.at(-1)!;
}

describe('cliff paths in the editor store', () => {
  it('draws a cliff with width 14 and switches the width default back for other kinds', () => {
    const store = new EditorStore();
    expect(store.pathWidth()).toBe(4);
    const path = drawCliff(store, pt(100, 100), pt(300, 100));
    expect(path).toEqual({ kind: 'cliff', width: 14, points: [pt(100, 100), pt(300, 100)] });
    store.selectPathKind('road');
    expect(store.pathWidth()).toBe(4);
    store.setPathWidth(12);
    store.selectPathKind('cliff');
    expect(store.pathWidth()).toBe(12);
  });

  it('flips the drop side of a selected cliff as one undo step and ignores it for other kinds', () => {
    const store = new EditorStore();
    drawCliff(store, pt(100, 100), pt(300, 100));
    store.selectTool('select-path');
    store.selectPathAt(pt(200, 104));
    store.endPathDrag();
    expect(store.selectedPathIndex()).toBe(0);
    expect(store.pathCliffSide()).toBe('right');
    store.setPathCliffSide('left');
    expect(store.project.paths[0].cliffSide).toBe('left');
    expect(store.pathCliffSide()).toBe('left');
    store.setPathCliffSide('up');
    expect(store.project.paths[0].cliffSide).toBe('left');
    store.undo();
    expect(store.project.paths[0].cliffSide).toBeUndefined();
    store.redo();
    expect(store.project.paths[0].cliffSide).toBe('left');

    store.selectPathAt(pt(200, 96));
    store.endPathDrag();
    store.selectPathKind('road');
    expect(store.project.paths[0].kind).toBe('road');
    expect(store.project.paths[0].cliffSide).toBeUndefined();
    expect(store.project.paths[0].width).toBe(4);
    store.setPathCliffSide('left');
    expect(store.project.paths[0].cliffSide).toBeUndefined();
    store.undo();
    expect(store.project.paths[0]).toMatchObject({ kind: 'cliff', width: 14, cliffSide: 'left' });
  });

  it('draws new cliffs on the chosen side, never continues a river and respects a locked Paths layer', () => {
    const store = new EditorStore();
    store.project.paths.push({ kind: 'river', width: 6, points: [pt(50, 50), pt(100, 50)] });
    store.selectTool('draw-path');
    store.selectPathKind('cliff');
    store.setPathCliffSide('left');
    const cliff = drawCliff(store, pt(100, 50), pt(200, 50));
    expect(store.project.paths).toHaveLength(2);
    expect(cliff.cliffSide).toBe('left');
    expect(store.project.paths[0].points).toHaveLength(2);

    store.setLayerLocked('paths', true);
    store.addPathPoint(pt(10, 10));
    store.addPathPoint(pt(60, 10));
    store.finishPath();
    expect(store.project.paths).toHaveLength(2);
    store.selectTool('select-path');
    store.selectPathAt(pt(150, 46));
    expect(store.selectedPathIndex()).toBe(-1);
  });
});
