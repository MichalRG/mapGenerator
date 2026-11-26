import type { Point } from '../map/coordinates';
import type { PlacedPath } from '../map/paths';
import { greyscaleColor, mapThemePalette } from '../map/themes';
import { EditorStore } from './editor-store';

type LineStyle = 'solid' | 'dashed' | 'dotted' | 'slashes' | 'double';
interface StyledPath extends PlacedPath { color?: string; lineStyle?: LineStyle }
interface StyleEditing {
  setPathLineStyle(style: LineStyle): void;
  setPathColorMode(mode: 'theme' | 'custom'): void;
  setPathColor(color: string): void;
  clickPathPreview(): StyledPath | null;
}
function editor(): EditorStore & StyleEditing {
  const store = new EditorStore() as EditorStore & StyleEditing;
  expect(typeof store.setPathLineStyle, 'W3 line-style preference is available').toBe('function');
  expect(typeof store.setPathColorMode, 'W3 inherited/custom colour preference is available').toBe('function');
  expect(typeof store.setPathColor, 'W3 colour editing is available').toBe('function');
  return store;
}
function road(y = 100): StyledPath {
  return { kind: 'road', width: 2.5, geometry: 'linear', color: '#123456', lineStyle: 'double',
    points: [{ x: 100, y }, { x: 300, y }] };
}
function select(store: EditorStore, point: Point = { x: 200, y: 100 }): void {
  store.selectTool('select-path');
  store.selectPathAt(point);
  store.endPathDrag();
}

describe('W3 path editing contracts', () => {
  it('W3 changing kind carries compatible overrides and permanently clears river line style', () => {
    const store = new EditorStore();
    store.project.paths.push(road());
    select(store);
    const original = structuredClone(store.project.paths[0]);
    store.selectPathKind('sea-route');
    expect(store.project.paths[0]).toEqual({ ...original, kind: 'sea-route' });
    store.selectPathKind('river');
    const { lineStyle: _removed, ...river } = { ...road(), kind: 'river' };
    expect(store.project.paths[0]).toEqual(river);
    store.selectPathKind('road');
    expect(store.project.paths[0]).toEqual({ ...river, kind: 'road' });
    store.undo();
    expect(store.project.paths[0]).toEqual(river);
    store.undo();
    expect(store.project.paths[0]).toEqual({ ...original, kind: 'sea-route' });
    store.redo();
    expect(store.project.paths[0]).toEqual(river);

    const matches = new EditorStore();
    const p: StyledPath = { ...road(), lineStyle: 'dashed', color: mapThemePalette('coloured').seaRoute };
    matches.project.paths.push(p);
    select(matches);
    matches.selectPathKind('sea-route');
    expect(matches.project.paths[0]).toEqual({ kind: 'sea-route', width: p.width, geometry: p.geometry, points: p.points });
  });

  it('W3 style colour and move edits are isolated undoable no-ops and respect the Paths lock', () => {
    const store = editor();
    const first = road(), other = road(400);
    store.project.paths.push(structuredClone(first), structuredClone(other));
    select(store);
    expect(store.canUndo()).toBe(false);
    store.setPathLineStyle('dotted');
    const dotted = { ...first, lineStyle: 'dotted' };
    expect(store.project.paths).toEqual([dotted, other]);
    expect(store.project.paths[0].width).toBe(first.width);
    store.setPathLineStyle('dotted');
    store.undo();
    expect(store.project.paths).toEqual([first, other]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.paths).toEqual([dotted, other]);
    select(store);
    store.setPathColor('#654321');
    store.setPathColor('#654321');
    store.undo();
    expect(store.project.paths).toEqual([dotted, other]);
    store.redo();
    const colored = structuredClone(store.project.paths);
    store.selectPathAt({ x: 200, y: 100 });
    store.dragPath({ x: 250, y: 120 });
    store.setPathLineStyle('slashes');
    const moved = { ...colored[0], points: [{ x: 150, y: 120 }, { x: 350, y: 120 }] };
    expect(store.project.paths).toEqual([{ ...moved, lineStyle: 'slashes' }, other]);
    store.undo();
    expect(store.project.paths).toEqual([moved, other]);
    store.undo();
    expect(store.project.paths).toEqual(colored);
    store.redo();
    store.redo();
    select(store, { x: 250, y: 120 });
    store.selectPathAt({ x: 150, y: 120 });
    store.dragPath({ x: 160, y: 130 });
    store.endPathDrag();
    expect(store.project.paths[0]).toMatchObject({ color: '#654321', lineStyle: 'slashes', width: first.width,
      points: [{ x: 160, y: 130 }, { x: 350, y: 120 }] });
    store.undo();
    expect(store.project.paths).toEqual([{ ...moved, lineStyle: 'slashes' }, other]);
    store.setLayerLocked('paths', true);
    const locked = structuredClone(store.project.paths);
    const revision = store.documentRevision();
    store.setPathLineStyle('double');
    store.setPathColorMode('theme');
    store.setPathColor('#abcdef');
    store.selectPathKind('river');
    expect(store.project.paths).toEqual(locked);
    expect(store.documentRevision()).toBe(revision);
  });

  it('W3 colour inheritance uses original RGB rather than its Monochrome appearance', () => {
    const store = editor();
    const inherited: PlacedPath = { kind: 'road', width: 4, points: [{ x: 100, y: 100 }, { x: 300, y: 100 }] };
    store.project.paths.push(inherited);
    select(store);
    store.setPathColorMode('custom');
    expect(store.project.paths).toEqual([inherited]);
    expect(store.canUndo()).toBe(false);
    store.setPathColor('#123456');
    expect((store.project.paths[0] as StyledPath).color).toBe('#123456');
    store.setTheme('parchment');
    expect((store.project.paths[0] as StyledPath).color).toBe('#123456');
    store.setPathColor(mapThemePalette('parchment').road.toUpperCase());
    expect(store.project.paths[0]).not.toHaveProperty('color');
    store.setTheme('monochrome');
    const almostBlack = '#010000';
    expect(greyscaleColor(almostBlack)).toBe(mapThemePalette('monochrome').road);
    store.setPathColorMode('custom');
    store.setPathColor(almostBlack);
    expect((store.project.paths[0] as StyledPath).color).toBe(almostBlack);
    store.setPathColorMode('theme');
    expect(store.project.paths[0]).not.toHaveProperty('color');
    store.undo();
    expect((store.project.paths[0] as StyledPath).color).toBe(almostBlack);
    store.redo();
    expect(store.project.paths[0]).not.toHaveProperty('color');
  });

  it('W3 click drafts use current preferences and freehand strokes capture press-time preferences', () => {
    const store = editor();
    store.selectTool('draw-path');
    store.selectPathKind('road');
    store.addPathPoint({ x: 100, y: 100 });
    store.addPathPoint({ x: 300, y: 100 });
    store.setPathLineStyle('double');
    store.setPathColorMode('custom');
    store.setPathColor('#123456');
    expect(store.canUndo()).toBe(false);
    expect(typeof store.clickPathPreview).toBe('function');
    expect(store.clickPathPreview()).toMatchObject({ lineStyle: 'double', color: '#123456' });
    store.finishPath();
    expect(store.project.paths[0]).toMatchObject({ lineStyle: 'double', color: '#123456' });
    store.setFreehandEnabled(true);
    expect(store.beginFreehandPath({ x: 100, y: 300 }, { x: 100, y: 300 })).toBe(true);
    store.extendFreehandPath({ x: 300, y: 300 }, { x: 300, y: 300 });
    store.setPathLineStyle('dotted');
    store.setPathColor('#654321');
    expect(store.freehandPathPreview()).toMatchObject({ lineStyle: 'double', color: '#123456', geometry: 'linear' });
    store.finishFreehandPath({ x: 400, y: 300 }, { x: 400, y: 300 });
    expect(store.project.paths[1]).toMatchObject({ lineStyle: 'double', color: '#123456', geometry: 'linear' });
    store.beginFreehandPath({ x: 100, y: 500 }, { x: 100, y: 500 });
    store.extendFreehandPath({ x: 300, y: 500 }, { x: 300, y: 500 });
    expect(store.freehandPathPreview()).toMatchObject({ lineStyle: 'dotted', color: '#654321' });
    store.finishFreehandPath({ x: 400, y: 500 }, { x: 400, y: 500 });
    expect(store.project.paths[2]).toMatchObject({ lineStyle: 'dotted', color: '#654321' });
    store.undo();
    store.undo();
    store.undo();
    expect(store.project.paths).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.paths[0]).toMatchObject({ lineStyle: 'double', color: '#123456' });
  });
});
