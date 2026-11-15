import {
  COORDINATE_PLACEHOLDER,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
  clampZoom,
  fitView,
  mapToCellIndex,
  mapToScreen,
  screenToMap,
  type Point,
} from '../map/coordinates';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { DEFAULT_BRUSH_RADIUS } from '../map/brush';
import { MAX_HISTORY } from '../map/history';
import type { CellRect } from '../map/map-project';
import { EditorStore } from './editor-store';
import { TOOLS, type ToolId } from './tools';

const DOT = '·';

interface Snapshot {
  terrain: Uint8Array;
  biome: Uint8Array;
}

function snapshot(store: EditorStore): Snapshot {
  return { terrain: new Uint8Array(store.project.terrain), biome: new Uint8Array(store.project.biome) };
}

function expectRasters(store: EditorStore, expected: Snapshot): void {
  expect(bytesEqual(store.project.terrain, expected.terrain)).toBe(true);
  expect(bytesEqual(store.project.biome, expected.biome)).toBe(true);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function stroke(store: EditorStore, tool: ToolId, radius: number, points: Point[]): void {
  store.selectTool(tool);
  store.setBrushRadius(radius);
  store.beginStroke(points[0]);
  for (const p of points.slice(1)) {
    store.extendStroke(p);
  }
  store.endStroke();
}

function distanceToSegment(cx: number, cy: number, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((cx - from.x) * dx + (cy - from.y) * dy) / len2;
  t = Math.min(1, Math.max(0, t));
  return Math.hypot(cx - (from.x + t * dx), cy - (from.y + t * dy));
}

/** Calls `check` for every cell with its centre distance from the segment. Returns offending cells. */
function badCells(
  store: EditorStore,
  from: Point,
  to: Point,
  check: (idx: number, distance: number) => boolean,
): number[] {
  const { columns, rows, cellSize } = store.project;
  const bad: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const d = distanceToSegment((col + 0.5) * cellSize, (row + 0.5) * cellSize, from, to);
      const idx = row * columns + col;
      if (!check(idx, d)) bad.push(idx);
      if (bad.length >= 5) return bad;
    }
  }
  return bad;
}

function collectRegions(store: EditorStore): { rects: CellRect[]; stop: () => void } {
  const rects: CellRect[] = [];
  const sub = store.regionChanged.subscribe((r) => rects.push(r));
  return { rects, stop: () => sub.unsubscribe() };
}

function changedIndices(store: EditorStore, before: Snapshot): number[] {
  const out: number[] = [];
  for (let i = 0; i < before.terrain.length; i++) {
    if (store.project.terrain[i] !== before.terrain[i] || store.project.biome[i] !== before.biome[i]) {
      out.push(i);
    }
  }
  return out;
}

function uncovered(store: EditorStore, indices: number[], rects: CellRect[]): number[] {
  const { columns } = store.project;
  return indices.filter((idx) => {
    const col = idx % columns;
    const row = Math.floor(idx / columns);
    return !rects.some(
      (r) => col >= r.minCol && col <= r.maxCol && row >= r.minRow && row <= r.maxRow,
    );
  });
}

describe('EditorStore initial state', () => {
  it('can be constructed outside an injection context', () => {
    expect(() => new EditorStore()).not.toThrow();
  });

  it('starts with an all-Sea 2048 x 2048 project', () => {
    const store = new EditorStore();
    const p = store.project;
    expect(p.width).toBe(2048);
    expect(p.height).toBe(2048);
    expect(p.columns).toBe(512);
    expect(p.rows).toBe(512);
    expect(p.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
    expect(p.biome.every((v) => v === BiomeCode.None)).toBe(true);
  });

  it('starts with the land tool, default radius and empty history', () => {
    const store = new EditorStore();
    expect(store.activeToolId()).toBe('land');
    expect(store.activeTool()).toBe(TOOLS.find((t) => t.id === 'land'));
    expect(store.brushRadius()).toBe(DEFAULT_BRUSH_RADIUS);
    expect(store.brushRadius()).toBe(32);
    expect(store.pointerMapPosition()).toBeNull();
    expect(store.coordinateText()).toBe('—');
    expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.statusText()).toBe(`Terrain brush: Land ${DOT} Size 32`);
  });

  it('gives each instance its own project and history', () => {
    const a = new EditorStore();
    const b = new EditorStore();
    expect(a.project).not.toBe(b.project);
    stroke(a, 'land', 32, [{ x: 1000, y: 1000 }]);
    expect(a.canUndo()).toBe(true);
    expect(b.canUndo()).toBe(false);
    expect(b.project.terrain.every((v) => v === TerrainCode.Sea)).toBe(true);
  });
});

describe('EditorStore tool selection', () => {
  it('makes the selected tool the only active tool', () => {
    const store = new EditorStore();
    for (const tool of TOOLS) {
      store.selectTool(tool.id);
      expect(store.activeToolId()).toBe(tool.id);
      expect(store.activeTool()).toBe(tool);
    }
  });

  it('keeps the tool when the active tool is selected again', () => {
    const store = new EditorStore();
    store.selectTool('forest');
    store.selectTool('forest');
    expect(store.activeToolId()).toBe('forest');
  });

  it('ignores ids that are not tools without throwing', () => {
    const store = new EditorStore();
    store.selectTool('sand');
    for (const bad of ['bogus', 'none', '', 'toString', '__proto__', undefined, null, 5, {}]) {
      expect(() => store.selectTool(bad as unknown as ToolId)).not.toThrow();
      expect(store.activeToolId()).toBe('sand');
    }
  });

  it('never changes rasters or history', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 1000, y: 1000 }]);
    const before = snapshot(store);
    for (const tool of TOOLS) store.selectTool(tool.id);
    expectRasters(store, before);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
  });
});

describe('EditorStore status text', () => {
  it('reads Pan for the pan tool', () => {
    const store = new EditorStore();
    store.selectTool('pan');
    expect(store.statusText()).toBe('Pan');
  });

  it('reads the terrain brush format for land, water and sea', () => {
    const store = new EditorStore();
    for (const [id, label] of [
      ['land', 'Land'],
      ['water', 'Water'],
      ['sea', 'Sea'],
    ] as const) {
      store.selectTool(id);
      expect(store.statusText()).toBe(`Terrain brush: ${label} ${DOT} Size 32`);
    }
  });

  it('reads the biome brush format for every biome tool', () => {
    const store = new EditorStore();
    for (const tool of TOOLS.filter((t) => t.group === 'biome')) {
      store.selectTool(tool.id);
      expect(store.statusText()).toBe(`Biome brush: ${tool.label} ${DOT} Size 32`);
    }
    store.selectTool('grass');
    expect(store.statusText()).toBe(`Biome brush: Grass/Plains ${DOT} Size 32`);
  });

  it('follows the brush radius', () => {
    const store = new EditorStore();
    store.selectTool('forest');
    store.setBrushRadius(100);
    expect(store.statusText()).toBe(`Biome brush: Forest ${DOT} Size 100`);
    store.selectTool('pan');
    expect(store.statusText()).toBe('Pan');
  });
});

describe('EditorStore brush size', () => {
  it('accepts and normalizes valid values', () => {
    const store = new EditorStore();
    store.setBrushRadius('100');
    expect(store.brushRadius()).toBe(100);
    store.setBrushRadius(3);
    expect(store.brushRadius()).toBe(4);
    store.setBrushRadius(1000);
    expect(store.brushRadius()).toBe(256);
    store.setBrushRadius(12.6);
    expect(store.brushRadius()).toBe(13);
  });

  it('keeps the previous value for invalid input without throwing', () => {
    const store = new EditorStore();
    store.setBrushRadius(50);
    for (const bad of ['', '   ', 'abc', NaN, Infinity, -Infinity, null, undefined]) {
      expect(() => store.setBrushRadius(bad)).not.toThrow();
      expect(store.brushRadius()).toBe(50);
    }
  });
});

describe('EditorStore view', () => {
  function sized(): EditorStore {
    const store = new EditorStore();
    store.setViewportSize(800, 600);
    return store;
  }

  it('resets the view to fit the whole map', () => {
    const store = sized();
    store.panBy(123, 45);
    store.resetView();
    expect(store.view()).toEqual(fitView(2048, 2048, 800, 600));
  });

  it('zooms in and out around the viewport centre by ZOOM_STEP', () => {
    const store = sized();
    store.resetView();
    const centre = { x: 400, y: 300 };
    const anchor = screenToMap(store.view(), centre);
    const scale = store.view().scale;

    store.zoomIn();
    expect(store.view().scale).toBeCloseTo(clampZoom(scale * ZOOM_STEP), 12);
    let back = mapToScreen(store.view(), anchor);
    expect(back.x).toBeCloseTo(centre.x, 6);
    expect(back.y).toBeCloseTo(centre.y, 6);

    store.zoomOut();
    expect(store.view().scale).toBeCloseTo(scale, 12);
    store.zoomOut();
    expect(store.view().scale).toBeCloseTo(clampZoom(scale / ZOOM_STEP), 12);
    back = mapToScreen(store.view(), anchor);
    expect(back.x).toBeCloseTo(centre.x, 6);
    expect(back.y).toBeCloseTo(centre.y, 6);
  });

  it('keeps the map point under the cursor fixed when zooming at a point', () => {
    const store = sized();
    store.resetView();
    const cursor = { x: 130, y: 70 };
    for (const factor of [ZOOM_STEP, 1 / ZOOM_STEP, 1.5, 0.8]) {
      const anchor = screenToMap(store.view(), cursor);
      store.zoomAt(cursor, factor);
      const back = mapToScreen(store.view(), anchor);
      expect(back.x).toBeCloseTo(cursor.x, 6);
      expect(back.y).toBeCloseTo(cursor.y, 6);
    }
  });

  it('multiplies the current scale by the factor', () => {
    const store = sized();
    store.resetView();
    const scale = store.view().scale;
    store.zoomAt({ x: 10, y: 10 }, 2);
    expect(store.view().scale).toBeCloseTo(scale * 2, 12);
  });

  it('stops exactly at the zoom limits', () => {
    const store = sized();
    for (let i = 0; i < 100; i++) store.zoomIn();
    expect(store.view().scale).toBe(MAX_ZOOM);
    store.zoomAt({ x: 1, y: 2 }, 5);
    expect(store.view().scale).toBe(MAX_ZOOM);
    for (let i = 0; i < 200; i++) store.zoomOut();
    expect(store.view().scale).toBe(MIN_ZOOM);
    expect(MIN_ZOOM).toBe(0.05);
    expect(MAX_ZOOM).toBe(16);
  });

  it('ignores invalid zoom factors and points', () => {
    const store = sized();
    store.resetView();
    const before = { ...store.view() };
    for (const factor of [NaN, Infinity, -Infinity, 0, -1, -1.25]) {
      store.zoomAt({ x: 100, y: 100 }, factor);
      expect(store.view()).toEqual(before);
    }
    store.zoomAt({ x: NaN, y: 100 }, 1.25);
    store.zoomAt({ x: 100, y: Infinity }, 1.25);
    expect(store.view()).toEqual(before);
  });

  it('pans by adding deltas and ignores non-finite deltas', () => {
    const store = sized();
    store.resetView();
    const before = { ...store.view() };
    store.panBy(10, -20);
    expect(store.view().x).toBeCloseTo(before.x + 10, 9);
    expect(store.view().y).toBeCloseTo(before.y - 20, 9);
    expect(store.view().scale).toBe(before.scale);
    const panned = { ...store.view() };
    store.panBy(NaN, NaN);
    store.panBy(Infinity, -Infinity);
    expect(store.view()).toEqual(panned);
  });

  it('never changes rasters or history', () => {
    const store = sized();
    stroke(store, 'land', 32, [{ x: 1000, y: 1000 }]);
    const before = snapshot(store);
    store.resetView();
    store.zoomIn();
    store.zoomOut();
    store.zoomAt({ x: 5, y: 5 }, 2);
    store.panBy(30, 30);
    expectRasters(store, before);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
  });

  it('does not notify region changes', () => {
    const store = sized();
    const { rects, stop } = collectRegions(store);
    store.resetView();
    store.zoomIn();
    store.panBy(1, 1);
    stop();
    expect(rects).toEqual([]);
  });
});

describe('EditorStore pointer readout', () => {
  it('formats in-bounds positions', () => {
    const store = new EditorStore();
    store.setPointer({ x: 100.7, y: 5.2 });
    expect(store.pointerMapPosition()).toEqual({ x: 100.7, y: 5.2 });
    expect(store.coordinateText()).toBe('x: 100, y: 5');
  });

  it('shows the placeholder for out-of-bounds, invalid and null positions', () => {
    const store = new EditorStore();
    for (const p of [
      { x: -1, y: 10 },
      { x: 2048, y: 0 },
      { x: 0, y: 2048 },
      { x: NaN, y: 3 },
    ]) {
      store.setPointer(p);
      expect(store.coordinateText()).toBe('—');
    }
    store.setPointer({ x: 1, y: 1 });
    store.setPointer(null);
    expect(store.pointerMapPosition()).toBeNull();
    expect(store.coordinateText()).toBe('—');
  });

  it('never changes rasters or history', () => {
    const store = new EditorStore();
    const before = snapshot(store);
    const { rects, stop } = collectRegions(store);
    store.setPointer({ x: 500, y: 500 });
    stop();
    expectRasters(store, before);
    expect(store.canUndo()).toBe(false);
    expect(rects).toEqual([]);
  });
});

describe('EditorStore stroke lifecycle', () => {
  it('paints a single click', () => {
    const store = new EditorStore();
    store.setBrushRadius(32);
    store.beginStroke({ x: 1024, y: 1024 });
    const idx = mapToCellIndex(store.project, 1024, 1024);
    expect(store.project.terrain[idx]).toBe(TerrainCode.Land);
    store.endStroke();
    expect(store.canUndo()).toBe(true);
  });

  it('paints every cell within the brush radius and nothing else', () => {
    const store = new EditorStore();
    const p = { x: 1024, y: 1024 };
    stroke(store, 'land', 32, [p]);
    const bad = badCells(store, p, p, (idx, d) => {
      const land = store.project.terrain[idx] === TerrainCode.Land;
      if (d < 31.9) return land && store.project.biome[idx] === BiomeCode.Grass;
      if (d > 32.1) return !land && store.project.biome[idx] === BiomeCode.None;
      return true;
    });
    expect(bad).toEqual([]);
  });

  it('leaves no gaps in a fast drag', () => {
    const store = new EditorStore();
    store.selectTool('land');
    store.setBrushRadius(4);
    store.beginStroke({ x: 100, y: 1000 });
    store.extendStroke({ x: 1900, y: 1000 });
    store.endStroke();
    const { columns } = store.project;
    for (const row of [249, 250]) {
      for (let col = 26; col <= 473; col++) {
        expect(store.project.terrain[row * columns + col]).toBe(TerrainCode.Land);
      }
    }
    expect(store.project.terrain[251 * columns + 200]).toBe(TerrainCode.Sea);
    expect(store.project.terrain[248 * columns + 200]).toBe(TerrainCode.Sea);
  });

  it('paints a capsule around a multi-segment stroke', () => {
    const store = new EditorStore();
    const a = { x: 400, y: 400 };
    const b = { x: 900, y: 700 };
    stroke(store, 'land', 20, [a, b]);
    const bad = badCells(store, a, b, (idx, d) => {
      const land = store.project.terrain[idx] === TerrainCode.Land;
      if (d < 19.9) return land;
      if (d > 20.1) return !land;
      return true;
    });
    expect(bad).toEqual([]);
  });

  it('clips at the map edge', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 0, y: 0 }]);
    const { columns } = store.project;
    expect(store.project.terrain[0]).toBe(TerrainCode.Land);
    expect(store.project.terrain[columns - 1]).toBe(TerrainCode.Sea);
    expect(store.project.terrain[(store.project.rows - 1) * columns]).toBe(TerrainCode.Sea);
  });

  it('records a long stroke as exactly one undo entry', () => {
    const store = new EditorStore();
    const initial = snapshot(store);
    store.selectTool('land');
    store.setBrushRadius(16);
    store.beginStroke({ x: 200, y: 200 });
    for (let i = 1; i <= 20; i++) {
      store.extendStroke({ x: 200 + i * 50, y: 200 + i * 20 });
    }
    store.endStroke();
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.canUndo()).toBe(false);
    expectRasters(store, initial);
  });

  it('creates no entry for a stroke wholly outside the map', () => {
    const store = new EditorStore();
    const before = snapshot(store);
    const { rects, stop } = collectRegions(store);
    stroke(store, 'land', 32, [{ x: -500, y: -500 }, { x: -400, y: -300 }]);
    stop();
    expect(store.canUndo()).toBe(false);
    expectRasters(store, before);
    expect(rects).toEqual([]);
  });

  it('creates no entry for a biome brush on Sea', () => {
    const store = new EditorStore();
    const before = snapshot(store);
    stroke(store, 'forest', 64, [{ x: 1000, y: 1000 }, { x: 1200, y: 1000 }]);
    expect(store.canUndo()).toBe(false);
    expectRasters(store, before);
  });

  it('keeps the previous undo state when a stroke changes nothing', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 1000, y: 1000 }]);
    stroke(store, 'land', 32, [{ x: 1000, y: 1000 }]);
    store.undo();
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
  });

  it('does nothing for extendStroke or endStroke without an active stroke', () => {
    const store = new EditorStore();
    const before = snapshot(store);
    const { rects, stop } = collectRegions(store);
    expect(() => store.extendStroke({ x: 500, y: 500 })).not.toThrow();
    expect(() => store.endStroke()).not.toThrow();
    stop();
    expectRasters(store, before);
    expect(store.canUndo()).toBe(false);
    expect(rects).toEqual([]);
  });

  it('ignores extendStroke after the stroke has ended', () => {
    const store = new EditorStore();
    stroke(store, 'land', 16, [{ x: 500, y: 500 }]);
    const after = snapshot(store);
    store.extendStroke({ x: 1500, y: 1500 });
    expectRasters(store, after);
  });

  it('paints nothing with the pan tool', () => {
    const store = new EditorStore();
    store.selectTool('pan');
    const before = snapshot(store);
    const { rects, stop } = collectRegions(store);
    store.beginStroke({ x: 1000, y: 1000 });
    store.extendStroke({ x: 1200, y: 1000 });
    store.endStroke();
    stop();
    expectRasters(store, before);
    expect(store.canUndo()).toBe(false);
    expect(rects).toEqual([]);
  });

  it('ignores non-finite points', () => {
    const store = new EditorStore();
    const before = snapshot(store);
    store.beginStroke({ x: NaN, y: 100 });
    store.extendStroke({ x: 200, y: 200 });
    store.endStroke();
    expectRasters(store, before);
    expect(store.canUndo()).toBe(false);

    store.setBrushRadius(16);
    store.beginStroke({ x: 800, y: 800 });
    const mid = snapshot(store);
    store.extendStroke({ x: Infinity, y: 800 });
    store.extendStroke({ x: 800, y: NaN });
    expectRasters(store, mid);
    store.endStroke();
    expect(store.canUndo()).toBe(true);
  });

  it('ends an active stroke when a new one begins', () => {
    const store = new EditorStore();
    const initial = snapshot(store);
    store.setBrushRadius(16);
    store.beginStroke({ x: 400, y: 400 });
    store.beginStroke({ x: 1400, y: 1400 });
    store.endStroke();
    const both = snapshot(store);

    store.undo();
    expect(store.project.terrain[mapToCellIndex(store.project, 1400, 1400)]).toBe(TerrainCode.Sea);
    expect(store.project.terrain[mapToCellIndex(store.project, 400, 400)]).toBe(TerrainCode.Land);
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.canUndo()).toBe(false);
    expectRasters(store, initial);
    store.redo();
    store.redo();
    expectRasters(store, both);
  });
});

describe('EditorStore paint rules', () => {
  it('paints Land as Grass on Sea', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 1024, y: 1024 }]);
    const idx = mapToCellIndex(store.project, 1024, 1024);
    expect(store.project.terrain[idx]).toBe(TerrainCode.Land);
    expect(store.project.biome[idx]).toBe(BiomeCode.Grass);
  });

  it('applies biome brushes only to Land cells', () => {
    const store = new EditorStore();
    const p = { x: 1024, y: 1024 };
    stroke(store, 'land', 32, [p]);
    stroke(store, 'forest', 64, [p]);
    const bad = badCells(store, p, p, (idx, d) => {
      const t = store.project.terrain[idx];
      const b = store.project.biome[idx];
      if (d < 31.9) return t === TerrainCode.Land && b === BiomeCode.Forest;
      if (d > 32.1) return t === TerrainCode.Sea && b === BiomeCode.None;
      return true;
    });
    expect(bad).toEqual([]);
  });

  it('supports every biome brush on Land', () => {
    const store = new EditorStore();
    const p = { x: 1024, y: 1024 };
    stroke(store, 'land', 64, [p]);
    const idx = mapToCellIndex(store.project, 1024, 1024);
    const expected: [ToolId, number][] = [
      ['sand', BiomeCode.Sand],
      ['rocks', BiomeCode.Rocks],
      ['snow', BiomeCode.Snow],
      ['swamp', BiomeCode.Swamp],
      ['hills', BiomeCode.Hills],
      ['grass', BiomeCode.Grass],
    ];
    for (const [tool, biome] of expected) {
      stroke(store, tool, 16, [p]);
      expect(store.project.biome[idx]).toBe(biome);
      expect(store.project.terrain[idx]).toBe(TerrainCode.Land);
    }
  });

  it('removes land and resets the biome with Water and Sea', () => {
    const store = new EditorStore();
    const p = { x: 1024, y: 1024 };
    stroke(store, 'land', 32, [p]);
    stroke(store, 'water', 16, [p]);
    const bad = badCells(store, p, p, (idx, d) => {
      const t = store.project.terrain[idx];
      const b = store.project.biome[idx];
      if (d < 15.9) return t === TerrainCode.Water && b === BiomeCode.None;
      if (d > 16.1 && d < 31.9) return t === TerrainCode.Land && b === BiomeCode.Grass;
      if (d > 32.1) return t === TerrainCode.Sea && b === BiomeCode.None;
      return true;
    });
    expect(bad).toEqual([]);

    stroke(store, 'sea', 24, [p]);
    const idx = mapToCellIndex(store.project, 1024, 1024);
    expect(store.project.terrain[idx]).toBe(TerrainCode.Sea);
    expect(store.project.biome[idx]).toBe(BiomeCode.None);
  });

  it('paints Land over Water as Grass', () => {
    const store = new EditorStore();
    const p = { x: 600, y: 600 };
    stroke(store, 'water', 32, [p]);
    stroke(store, 'land', 16, [p]);
    const idx = mapToCellIndex(store.project, 600, 600);
    expect(store.project.terrain[idx]).toBe(TerrainCode.Land);
    expect(store.project.biome[idx]).toBe(BiomeCode.Grass);
  });
});

describe('EditorStore regionChanged', () => {
  it('covers every cell changed by a paint step', () => {
    const store = new EditorStore();
    store.selectTool('land');
    store.setBrushRadius(32);
    const { rects, stop } = collectRegions(store);

    const initial = snapshot(store);
    store.beginStroke({ x: 1024, y: 1024 });
    const afterDab = changedIndices(store, initial);
    expect(afterDab.length).toBeGreaterThan(0);
    expect(uncovered(store, afterDab, rects)).toEqual([]);

    rects.length = 0;
    const beforeSegment = snapshot(store);
    store.extendStroke({ x: 1300, y: 1100 });
    const changed = changedIndices(store, beforeSegment);
    expect(changed.length).toBeGreaterThan(0);
    expect(rects.length).toBeGreaterThan(0);
    expect(uncovered(store, changed, rects)).toEqual([]);
    store.endStroke();
    stop();
  });

  it('emits non-inverted rects inside the grid', () => {
    const store = new EditorStore();
    const { rects, stop } = collectRegions(store);
    stroke(store, 'land', 32, [{ x: 0, y: 0 }, { x: 2047, y: 2047 }]);
    stop();
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) {
      expect(r.minCol).toBeGreaterThanOrEqual(0);
      expect(r.minRow).toBeGreaterThanOrEqual(0);
      expect(r.maxCol).toBeLessThanOrEqual(511);
      expect(r.maxRow).toBeLessThanOrEqual(511);
      expect(r.minCol).toBeLessThanOrEqual(r.maxCol);
      expect(r.minRow).toBeLessThanOrEqual(r.maxRow);
    }
  });

  it('emits nothing for steps that change nothing', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 1000, y: 1000 }]);
    const { rects, stop } = collectRegions(store);
    store.selectTool('land');
    store.beginStroke({ x: 1000, y: 1000 });
    store.extendStroke({ x: 1000, y: 1000 });
    store.endStroke();
    stop();
    expect(rects).toEqual([]);
  });

  it('keeps the rect for a small stroke far smaller than the grid', () => {
    const store = new EditorStore();
    const { rects, stop } = collectRegions(store);
    stroke(store, 'land', 32, [{ x: 1024, y: 1024 }]);
    stop();
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) {
      expect(r.maxCol - r.minCol + 1).toBeLessThan(40);
      expect(r.maxRow - r.minRow + 1).toBeLessThan(40);
    }
  });

  it('covers the cells changed by undo and redo', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 1000, y: 1000 }, { x: 1400, y: 1200 }]);
    const painted = snapshot(store);
    const { rects, stop } = collectRegions(store);

    store.undo();
    const undone = changedIndices(store, painted);
    expect(undone.length).toBeGreaterThan(0);
    expect(rects.length).toBeGreaterThan(0);
    expect(uncovered(store, undone, rects)).toEqual([]);

    rects.length = 0;
    const cleared = snapshot(store);
    store.redo();
    const redone = changedIndices(store, cleared);
    expect(redone.length).toBeGreaterThan(0);
    expect(uncovered(store, redone, rects)).toEqual([]);
    stop();
  });

  it('emits nothing for undo or redo with empty stacks', () => {
    const store = new EditorStore();
    const { rects, stop } = collectRegions(store);
    store.undo();
    store.redo();
    stop();
    expect(rects).toEqual([]);
  });
});

describe('EditorStore undo and redo', () => {
  function threeStrokes(store: EditorStore): void {
    stroke(store, 'land', 48, [{ x: 600, y: 600 }, { x: 900, y: 650 }]);
    stroke(store, 'forest', 24, [{ x: 700, y: 610 }]);
    stroke(store, 'water', 16, [{ x: 600, y: 600 }]);
  }

  it('restores the initial rasters after undoing every stroke and the painted ones after redo', () => {
    const store = new EditorStore();
    const initial = snapshot(store);
    threeStrokes(store);
    const painted = snapshot(store);

    for (let i = 0; i < 3; i++) {
      expect(store.canUndo()).toBe(true);
      store.undo();
    }
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
    expectRasters(store, initial);

    for (let i = 0; i < 3; i++) {
      expect(store.canRedo()).toBe(true);
      store.redo();
    }
    expect(store.canRedo()).toBe(false);
    expect(store.canUndo()).toBe(true);
    expectRasters(store, painted);
  });

  it('clears redo when a new stroke follows an undo', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 500, y: 500 }]);
    store.undo();
    expect(store.canRedo()).toBe(true);
    stroke(store, 'land', 32, [{ x: 1500, y: 1500 }]);
    expect(store.canRedo()).toBe(false);
    store.redo();
    expect(store.canUndo()).toBe(true);
  });

  it('does nothing on empty stacks and does not throw', () => {
    const store = new EditorStore();
    const before = snapshot(store);
    expect(() => store.undo()).not.toThrow();
    expect(() => store.redo()).not.toThrow();
    expectRasters(store, before);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  });

  it('ends an active stroke before undoing', () => {
    const store = new EditorStore();
    const initial = snapshot(store);
    store.selectTool('land');
    store.beginStroke({ x: 800, y: 800 });
    store.extendStroke({ x: 900, y: 900 });
    store.undo();
    expectRasters(store, initial);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);

    store.extendStroke({ x: 1500, y: 1500 });
    expectRasters(store, initial);

    store.redo();
    expect(store.canRedo()).toBe(false);
    expect(store.project.terrain[mapToCellIndex(store.project, 800, 800)]).toBe(TerrainCode.Land);
  });

  it('ends an active stroke before redoing', () => {
    const store = new EditorStore();
    stroke(store, 'land', 32, [{ x: 300, y: 300 }]);
    store.undo();
    store.beginStroke({ x: 1500, y: 1500 });
    store.redo();
    // The pending stroke is committed first, which clears the redo entry, so redo changes nothing.
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
    expect(store.project.terrain[mapToCellIndex(store.project, 300, 300)]).toBe(TerrainCode.Sea);
  });

  it('caps history at MAX_HISTORY entries', () => {
    expect(MAX_HISTORY).toBe(100);
    const store = new EditorStore();
    const p = { x: 1024, y: 1024 };
    for (let i = 0; i < 105; i++) {
      stroke(store, i % 2 === 0 ? 'land' : 'water', 4, [p]);
    }
    let undone = 0;
    while (store.canUndo() && undone < 500) {
      store.undo();
      undone++;
    }
    expect(undone).toBe(100);
  });
});
