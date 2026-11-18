import type { Subscription } from 'rxjs';
import { rasterizeSegment, resolveCell, type Brush } from '../map/brush';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import type { MapLayer } from '../map/layers';
import { createMapProject, type CellRect, type MapProject } from '../map/map-project';
import { EditorStore, type LayerLocking } from './editor-store';
import { ALL_TOOLS, type ToolId } from './tools';

/**
 * The per-cell terrain rule of locked Land and Water layers (P1 LAYERS L2, AC13, AC14, AC15). The area
 * of a Land cell is 'land', and the area of a Water or Sea cell is 'water'. During a stroke a cell
 * changes only when neither its current area nor the area of its result is locked. The expected rasters
 * come from the rule written out in this spec, not from the production code. The map is 64 x 48 units
 * (a 16 x 12 grid) and the brush is wide enough to cover every cell, so one press paints the whole map.
 * Rasters are compared byte by byte (owner rule 5).
 */

const tid = (id: string): ToolId => id as unknown as ToolId;
const COLUMNS = 16;
const ROWS = 12;
// Columns 0 to 4: Forest land. 5 to 9: Water. 10 to 15: Sea.
const LAND_COLUMNS = 5;
const WATER_END = 10;
const CENTRE: Point = { x: 32, y: 24 };

interface LockSet {
  land: boolean;
  water: boolean;
}

interface CellState {
  terrain: number;
  biome: number;
}

const COMBOS: Array<[string, LockSet]> = [
  ['nothing locked', { land: false, water: false }],
  ['Land locked', { land: true, water: false }],
  ['Water locked', { land: false, water: true }],
  ['both locked', { land: true, water: true }],
];

const area = (terrain: number): 'land' | 'water' => (terrain === TerrainCode.Land ? 'land' : 'water');

/** What a brush does to one cell when nothing is locked, from the owner's S1 rules. */
function unlockedResult(tool: string, cell: CellState): CellState {
  const isLand = cell.terrain === TerrainCode.Land;
  switch (tool) {
    case 'land':
      return isLand ? cell : { terrain: TerrainCode.Land, biome: BiomeCode.Grass };
    case 'water':
      return { terrain: TerrainCode.Water, biome: BiomeCode.None };
    case 'sea':
      return { terrain: TerrainCode.Sea, biome: BiomeCode.None };
    default: {
      // A biome tool: its id is the biome name, and only Land is repainted.
      const biome: Record<string, number> = { snow: BiomeCode.Snow, sand: BiomeCode.Sand, hills: BiomeCode.Hills };
      return isLand ? { terrain: cell.terrain, biome: biome[tool] } : cell;
    }
  }
}

/** The rule of AC13: a change is allowed only when neither the current nor the resulting area is locked. */
function expectedCell(tool: string, cell: CellState, locked: LockSet): CellState {
  const next = unlockedResult(tool, cell);
  if (next.terrain === cell.terrain && next.biome === cell.biome) return cell;
  return locked[area(cell.terrain)] || locked[area(next.terrain)] ? cell : next;
}

function fixture(): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLUMNS; col++) {
      const i = row * COLUMNS + col;
      if (col < LAND_COLUMNS) {
        project.terrain[i] = TerrainCode.Land;
        project.biome[i] = BiomeCode.Forest;
      } else if (col < WATER_END) {
        project.terrain[i] = TerrainCode.Water;
      }
    }
  }
  return project;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** The index of the first cell where two rasters differ, or -1. */
function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return i;
  }
  return -1;
}

describe('EditorStore terrain strokes with locked layers', () => {
  let store: EditorStore;
  let locks: LayerLocking;
  let rects: CellRect[];
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(fixture());
    store.setBrushRadius(256);
    locks = store as unknown as LayerLocking;
    rects = [];
    subscriptions.push(store.regionChanged.subscribe((r) => rects.push(r)));
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  function lockSet(set: LockSet): void {
    const layers: MapLayer[] = [];
    if (set.land) layers.push('land');
    if (set.water) layers.push('water');
    for (const id of layers) {
      expect(locks.setLayerLocked(id, true), `lock ${id}`).toBe(true);
      expect(locks.isLayerLocked(id), `${id} is locked`).toBe(true);
    }
  }

  /** One press that covers the whole map, then the release. */
  function wholeMapStroke(tool: string): void {
    store.selectTool(tid(tool));
    store.beginStroke(CENTRE);
    store.endStroke();
  }

  /** Whether every cell of the map matches the rule for one tool and lock set; the first mismatch is named. */
  function expectRule(source: MapProject, tool: string, locked: LockSet, label: string): void {
    for (let i = 0; i < source.terrain.length; i++) {
      const before = { terrain: source.terrain[i], biome: source.biome[i] };
      const want = expectedCell(tool, before, locked);
      const got = { terrain: store.project.terrain[i], biome: store.project.biome[i] };
      expect(got, `${label}: ${tool} on cell ${i} (col ${i % COLUMNS})`).toEqual(want);
    }
  }

  const TOOLS_UNDER_TEST = ['land', 'water', 'sea', 'snow', 'sand', 'hills'];

  for (const [name, set] of COMBOS) {
    it(`changes exactly the cells that the rule allows, for every brush, with ${name}`, () => {
      for (const tool of TOOLS_UNDER_TEST) {
        store.loadProject(fixture());
        store.setBrushRadius(256);
        locks = store as unknown as LayerLocking;
        lockSet(set);
        const source = fixture();
        wholeMapStroke(tool);
        expectRule(source, tool, set, name);
      }
    });
  }

  describe('the cases of the owner statement', () => {
    it('with nothing locked, the Land brush turns every Water and Sea cell into Grass land and keeps the Forest', () => {
      wholeMapStroke('land');
      for (let i = 0; i < store.project.terrain.length; i++) {
        const col = i % COLUMNS;
        expect(store.project.terrain[i], `cell ${i}`).toBe(TerrainCode.Land);
        expect(store.project.biome[i], `cell ${i}`).toBe(col < LAND_COLUMNS ? BiomeCode.Forest : BiomeCode.Grass);
      }
    });

    it('with Land locked, the Land brush and every biome brush change no cell', () => {
      lockSet({ land: true, water: false });
      const terrain = store.project.terrain.slice();
      const biome = store.project.biome.slice();
      for (const tool of ['land', 'snow', 'sand', 'hills']) {
        wholeMapStroke(tool);
        expect(firstDifference(store.project.terrain, terrain), `${tool} terrain`).toBe(-1);
        expect(firstDifference(store.project.biome, biome), `${tool} biome`).toBe(-1);
      }
      expect(store.canUndo()).toBe(false);
    });

    it('with Land locked, the Sea brush leaves every Land cell and still turns Water into Sea', () => {
      lockSet({ land: true, water: false });
      wholeMapStroke('sea');
      for (let i = 0; i < store.project.terrain.length; i++) {
        const col = i % COLUMNS;
        if (col < LAND_COLUMNS) {
          expect(store.project.terrain[i], `land cell ${i}`).toBe(TerrainCode.Land);
          expect(store.project.biome[i], `land cell ${i}`).toBe(BiomeCode.Forest);
        } else {
          expect(store.project.terrain[i], `water cell ${i}`).toBe(TerrainCode.Sea);
        }
      }
    });

    it('with Land locked, the Water brush leaves Land and still turns Sea into Water', () => {
      lockSet({ land: true, water: false });
      wholeMapStroke('water');
      for (let i = 0; i < store.project.terrain.length; i++) {
        const col = i % COLUMNS;
        expect(store.project.terrain[i], `cell ${i}`).toBe(col < LAND_COLUMNS ? TerrainCode.Land : TerrainCode.Water);
      }
    });

    it('with Water locked, the Water and Sea brushes change no cell', () => {
      lockSet({ land: false, water: true });
      const terrain = store.project.terrain.slice();
      for (const tool of ['water', 'sea']) {
        wholeMapStroke(tool);
        expect(firstDifference(store.project.terrain, terrain), tool).toBe(-1);
      }
      expect(store.canUndo()).toBe(false);
    });

    it('with Water locked, the Land brush leaves every Water and Sea cell, and biome brushes still repaint Land', () => {
      lockSet({ land: false, water: true });
      wholeMapStroke('land');
      for (let i = 0; i < store.project.terrain.length; i++) {
        const col = i % COLUMNS;
        expect(store.project.terrain[i], `cell ${i}`).toBe(col < LAND_COLUMNS ? TerrainCode.Land : col < WATER_END ? TerrainCode.Water : TerrainCode.Sea);
      }
      wholeMapStroke('snow');
      for (let i = 0; i < store.project.terrain.length; i++) {
        if (i % COLUMNS < LAND_COLUMNS) expect(store.project.biome[i], `cell ${i}`).toBe(BiomeCode.Snow);
      }
    });

    it('with both locked, no brush changes any cell', () => {
      lockSet({ land: true, water: true });
      const terrain = store.project.terrain.slice();
      const biome = store.project.biome.slice();
      for (const tool of TOOLS_UNDER_TEST) {
        wholeMapStroke(tool);
        expect(firstDifference(store.project.terrain, terrain), `${tool} terrain`).toBe(-1);
        expect(firstDifference(store.project.biome, biome), `${tool} biome`).toBe(-1);
      }
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('mixed strokes and undo', () => {
    it('is one undo step that restores exactly the changed cells and never touches the locked ones', () => {
      lockSet({ land: true, water: false });
      const terrain = store.project.terrain.slice();
      const biome = store.project.biome.slice();
      store.selectTool(tid('sea'));
      store.beginStroke(CENTRE);
      store.extendStroke({ x: 10, y: 10 });
      store.extendStroke({ x: 50, y: 40 });
      store.endStroke();
      expect(store.canUndo()).toBe(true);
      expect(firstDifference(store.project.terrain, terrain)).toBeGreaterThanOrEqual(0);
      for (let i = 0; i < terrain.length; i++) {
        if (i % COLUMNS < LAND_COLUMNS) expect(store.project.terrain[i], `locked land cell ${i}`).toBe(TerrainCode.Land);
      }
      store.undo();
      expect(firstDifference(store.project.terrain, terrain)).toBe(-1);
      expect(firstDifference(store.project.biome, biome)).toBe(-1);
      expect(store.canUndo()).toBe(false);
    });

    it('adds no step and emits no region when the stroke changes no cell', () => {
      lockSet({ land: true, water: false });
      rects.length = 0;
      store.selectTool(tid('land'));
      store.beginStroke(CENTRE);
      store.extendStroke({ x: 10, y: 10 });
      store.endStroke();
      expect(store.canUndo()).toBe(false);
      expect(rects).toEqual([]);
    });

    it('emits regions for the changed cells of a stroke that is partly blocked', () => {
      lockSet({ land: true, water: false });
      rects.length = 0;
      wholeMapStroke('sea');
      expect(rects.length).toBeGreaterThan(0);
      // The Land columns on the left are blocked, so no emitted region may start in them.
      for (const rect of rects) expect(rect.minCol, JSON.stringify(rect)).toBeGreaterThanOrEqual(LAND_COLUMNS);
    });

    it('undoes and redoes a stroke made before the lock, including the cells of a locked area', () => {
      wholeMapStroke('sea');
      const painted = store.project.terrain.slice();
      lockSet({ land: true, water: true });
      store.undo();
      expect(firstDifference(store.project.terrain, fixture().terrain)).toBe(-1);
      store.redo();
      expect(bytesEqual(store.project.terrain, painted)).toBe(true);
      expect([...locks.lockedLayers()]).toEqual(['land', 'water']);
    });
  });

  describe('strokes without a lock', () => {
    function referenceStroke(source: MapProject, brush: Brush, radius: number, points: Point[]): void {
      for (let k = 1; k < points.length; k++) {
        for (const idx of rasterizeSegment(source, points[k - 1], points[k], radius)) {
          const next = resolveCell(brush, source.terrain[idx], source.biome[idx]);
          source.terrain[idx] = next.terrain;
          source.biome[idx] = next.biome;
        }
      }
    }

    it('stay byte-identical to the brush rules over a multi-segment stroke', () => {
      const route: Point[] = [
        { x: 6, y: 8 },
        { x: 30, y: 20 },
        { x: 52, y: 12 },
        { x: 40, y: 40 },
      ];
      for (const tool of ['land', 'water', 'sea', 'forest']) {
        store.loadProject(fixture());
        store.setBrushRadius(10);
        const def = ALL_TOOLS.find((t) => t.id === tool);
        if (!def?.brush) throw new Error(`no brush for ${tool}`);
        const reference = fixture();
        // The first press paints a single point at the route start, and every later point a segment.
        referenceStroke(reference, def.brush, 10, [route[0], route[0]]);
        referenceStroke(reference, def.brush, 10, route);
        store.selectTool(tid(tool));
        store.beginStroke(route[0]);
        for (const p of route.slice(1)) store.extendStroke(p);
        store.endStroke();
        expect(bytesEqual(store.project.terrain, reference.terrain), `${tool} terrain`).toBe(true);
        expect(bytesEqual(store.project.biome, reference.biome), `${tool} biome`).toBe(true);
      }
    });
  });
});
