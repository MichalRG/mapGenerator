import type { Observable, Subscription } from 'rxjs';
import type { Point } from '../map/coordinates';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastlineLayers, countCoastalCells, type CoastlineLayers } from '../map/coastline-cap';
import { createMapProject, type MapProject } from '../map/map-project';
import type { MapTheme } from '../map/themes';
import {
  createCoastlineSchedule,
  defersStrokeCoastline,
  type CoastlineSchedule,
  type CoastlineSchedulePolicy,
} from './coastline-schedule';
import { EditorStore, type StrokeActivity } from './editor-store';
import type { FrameScheduler } from './frame-throttle';
import type { ToolId } from './tools';

// P1 DEBT D3b: when the coastline of a large grid is rebuilt around a stroke. The schedule is pure:
// the builder, the frame scheduler and the policy are injected. No timing is asserted.

const THEMES: readonly MapTheme[] = ['coloured', 'parchment', 'monochrome'];
const tid = (id: string): ToolId => id as unknown as ToolId;
const pt = (x: number, y: number): Point => ({ x, y });

interface FrameDouble extends FrameScheduler {
  waiting(): number;
  /** Fires every waiting frame once, oldest first. */
  fireAll(): void;
}

function frameDouble(): FrameDouble {
  const frames = new Map<number, () => void>();
  let next = 1;
  return {
    request(callback: () => void): number {
      const id = next++;
      frames.set(id, callback);
      return id;
    },
    cancel(id: number): void {
      frames.delete(id);
    },
    waiting(): number {
      return frames.size;
    },
    fireAll(): void {
      const batch = [...frames.entries()];
      frames.clear();
      for (const [, callback] of batch) callback();
    },
  };
}

interface UnitRig {
  schedule: CoastlineSchedule;
  frames: FrameDouble;
  policy: { stroking: boolean; defer: boolean };
  builds: MapTheme[];
}

function unitRig(theme: MapTheme = 'parchment'): UnitRig {
  const frames = frameDouble();
  const policy = { stroking: false, defer: true };
  const builds: MapTheme[] = [];
  const view: CoastlineSchedulePolicy = { strokeActive: () => policy.stroking, deferStrokes: () => policy.defer };
  const schedule = createCoastlineSchedule(
    () => {
      builds.push(theme);
    },
    frames,
    view,
  );
  return { schedule, frames, policy, builds };
}

describe('defersStrokeCoastline', () => {
  it('defers only grids above 262144 cells', () => {
    expect(defersStrokeCoastline(512, 512)).toBe(false);
    expect(defersStrokeCoastline(513, 512)).toBe(true);
    expect(defersStrokeCoastline(512, 513)).toBe(true);
    expect(defersStrokeCoastline(2048, 2048)).toBe(true);
    expect(defersStrokeCoastline(100, 100, 9999)).toBe(true);
    expect(defersStrokeCoastline(100, 100, 10000)).toBe(false);
  });
});

describe('createCoastlineSchedule on a deferring grid', () => {
  for (const theme of THEMES) {
    it(`runs no build during the frames of a stroke in ${theme}`, () => {
      const rig = unitRig(theme);
      rig.policy.stroking = true;
      for (let i = 0; i < 5; i++) {
        rig.schedule.regionChanged();
        rig.frames.fireAll();
      }
      expect(rig.builds).toEqual([]);
      expect(rig.frames.waiting()).toBe(0);
      expect(rig.schedule.pending).toBe(false);
      expect(rig.schedule.deferred).toBe(true);
    });
  }

  it('runs exactly one build on the frame after the stroke ends, and leaves nothing pending', () => {
    const rig = unitRig();
    rig.policy.stroking = true;
    rig.schedule.regionChanged();
    rig.schedule.regionChanged();
    rig.frames.fireAll();
    rig.policy.stroking = false;
    rig.schedule.strokeEnded();
    expect(rig.builds).toHaveLength(0);
    expect(rig.frames.waiting()).toBe(1);
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(1);
    expect(rig.schedule.deferred).toBe(false);
    expect(rig.frames.waiting()).toBe(0);
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(1);
  });

  it('schedules nothing when a stroke ends without a deferred change', () => {
    const rig = unitRig();
    rig.schedule.strokeEnded();
    expect(rig.frames.waiting()).toBe(0);
    expect(rig.builds).toHaveLength(0);
  });

  it('runs one build for a region change while no stroke is active', () => {
    const rig = unitRig();
    rig.schedule.regionChanged();
    rig.schedule.regionChanged();
    expect(rig.frames.waiting()).toBe(1);
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(1);
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(1);
  });

  it('drops a pending frame when a stroke change arrives, so its build never runs', () => {
    const rig = unitRig();
    rig.schedule.regionChanged();
    expect(rig.schedule.pending).toBe(true);
    rig.policy.stroking = true;
    rig.schedule.regionChanged();
    expect(rig.schedule.pending).toBe(false);
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(0);
  });

  it('clears the deferral on cancel, so a later stroke end runs no stale build', () => {
    const rig = unitRig();
    rig.policy.stroking = true;
    rig.schedule.regionChanged();
    expect(rig.schedule.deferred).toBe(true);
    rig.schedule.cancel();
    expect(rig.schedule.deferred).toBe(false);
    rig.policy.stroking = false;
    rig.schedule.strokeEnded();
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(0);
  });

  it('drops a pending frame on cancel', () => {
    const rig = unitRig();
    rig.schedule.regionChanged();
    rig.schedule.cancel();
    rig.frames.fireAll();
    expect(rig.builds).toHaveLength(0);
    expect(rig.schedule.pending).toBe(false);
  });
});

describe('createCoastlineSchedule on a grid that does not defer', () => {
  it('runs one build per fired frame during a stroke', () => {
    const rig = unitRig();
    rig.policy.defer = false;
    rig.policy.stroking = true;
    for (let i = 0; i < 4; i++) {
      rig.schedule.regionChanged();
      rig.schedule.regionChanged();
      rig.frames.fireAll();
      expect(rig.builds).toHaveLength(i + 1);
    }
    expect(rig.schedule.deferred).toBe(false);
  });

  it('schedules nothing more when the stroke ends', () => {
    const rig = unitRig();
    rig.policy.defer = false;
    rig.policy.stroking = true;
    rig.schedule.regionChanged();
    rig.frames.fireAll();
    rig.policy.stroking = false;
    rig.schedule.strokeEnded();
    expect(rig.frames.waiting()).toBe(0);
    expect(rig.builds).toHaveLength(1);
  });
});

// ---- integration: a real store, real builders, an injected small threshold and cap ----------------

interface StoreRig {
  store: EditorStore;
  frames: FrameDouble;
  builds: () => number;
  held: () => CoastlineLayers | null;
  /** The full build of the current terrain with the rig's cap. */
  full: () => CoastlineLayers;
  stop: () => void;
}

function canon(value: unknown): string {
  return JSON.stringify(value, (_key: string, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));
}

type CellBox = readonly [number, number, number, number];

/** A 64 x 48-cell map (256 x 192 units) with Land boxes [minCol, minRow, maxCol, maxRow]. */
function mapWith(boxes: readonly CellBox[]): MapProject {
  const p = createMapProject({ width: 256, height: 192 });
  for (const [c0, r0, c1, r1] of boxes) {
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        p.terrain[row * p.columns + col] = TerrainCode.Land;
        p.biome[row * p.columns + col] = BiomeCode.Grass;
      }
    }
  }
  return p;
}

const DEFER_THRESHOLD = 100;

function storeRig(project: MapProject, theme: MapTheme, limit: number): StoreRig {
  const store = new EditorStore();
  store.loadProject(project);
  // The fixture grid must be one that the schedule defers with this threshold.
  expect(defersStrokeCoastline(project.columns, project.rows, DEFER_THRESHOLD)).toBe(true);
  const frames = frameDouble();
  let builds = 0;
  let held: CoastlineLayers | null = null;
  const activity = store as unknown as StrokeActivity;
  const schedule = createCoastlineSchedule(
    () => {
      builds++;
      held = buildCoastlineLayers(store.project, theme, undefined, limit);
    },
    frames,
    { strokeActive: () => activity.strokeActive(), deferStrokes: () => defersStrokeCoastline(store.project.columns, store.project.rows, DEFER_THRESHOLD) },
  );
  const subs: Subscription[] = [
    store.regionChanged.subscribe(() => schedule.regionChanged()),
    (activity.strokeEnded as Observable<void>).subscribe(() => schedule.strokeEnded()),
    store.projectReplaced.subscribe(() => schedule.cancel()),
  ];
  return {
    store,
    frames,
    builds: () => builds,
    held: () => held,
    full: () => buildCoastlineLayers(store.project, theme, undefined, limit),
    stop: () => subs.forEach((s: Subscription) => s.unsubscribe()),
  };
}

const NO_CAP = 1_000_000;

/** Paints a stroke through the points, firing the frames in between, and ends it. */
function stroke(rig: StoreRig, tool: string, points: readonly Point[]): void {
  rig.store.selectTool(tid(tool));
  rig.store.beginStroke(points[0]);
  rig.frames.fireAll();
  for (const p of points.slice(1)) {
    rig.store.extendStroke(p);
    rig.frames.fireAll();
  }
  rig.store.endStroke();
}

function expectFinalBuild(rig: StoreRig): void {
  rig.frames.fireAll();
  const held = rig.held();
  expect(held).not.toBeNull();
  expect(canon(held)).toBe(canon(rig.full()));
}

describe('a stroke on a deferring grid ends with the full build of the final terrain', () => {
  let rig: StoreRig | null = null;
  afterEach(() => {
    rig?.stop();
    rig = null;
  });

  it('builds nothing during the stroke and once after it, in the middle of the map', () => {
    rig = storeRig(mapWith([[10, 10, 14, 14]]), 'parchment', NO_CAP);
    stroke(rig, 'land', [pt(120, 90), pt(140, 90), pt(160, 100)]);
    expect(rig.builds()).toBe(0);
    expectFinalBuild(rig);
    expect(rig.builds()).toBe(1);
  });

  it('runs no build while the stroke is open', () => {
    rig = storeRig(mapWith([]), 'parchment', NO_CAP);
    rig.store.selectTool(tid('land'));
    rig.store.beginStroke(pt(120, 90));
    rig.store.extendStroke(pt(150, 90));
    rig.frames.fireAll();
    rig.store.extendStroke(pt(180, 90));
    rig.frames.fireAll();
    expect(rig.builds()).toBe(0);
    rig.store.endStroke();
    rig.frames.fireAll();
    expect(rig.builds()).toBe(1);
  });

  it('matches a full build for strokes at each edge and each corner', () => {
    const spots: Point[] = [pt(0, 96), pt(255, 96), pt(128, 0), pt(128, 191), pt(0, 0), pt(255, 0), pt(0, 191), pt(255, 191)];
    for (const spot of spots) {
      rig = storeRig(mapWith([]), 'monochrome', NO_CAP);
      stroke(rig, 'land', [spot, pt(Math.min(255, spot.x + 6), Math.min(191, spot.y + 6))]);
      expectFinalBuild(rig);
      rig.stop();
    }
    rig = null;
  });

  it('matches a full build when a stroke merges two islands', () => {
    rig = storeRig(mapWith([[10, 22, 14, 26], [24, 22, 28, 26]]), 'parchment', NO_CAP);
    stroke(rig, 'land', [pt(56, 100), pt(80, 100), pt(100, 100)]);
    expectFinalBuild(rig);
    expect(rig.held()?.geometry.fillRings.length).toBe(1);
  });

  it('matches a full build when a stroke splits an island', () => {
    rig = storeRig(mapWith([[6, 22, 34, 26]]), 'parchment', NO_CAP);
    stroke(rig, 'sea', [pt(80, 60), pt(80, 100), pt(80, 140)]);
    expectFinalBuild(rig);
    expect(rig.held()?.geometry.fillRings.length).toBe(2);
  });

  it('matches a full build when a stroke erases an island', () => {
    rig = storeRig(mapWith([[20, 22, 22, 24]]), 'coloured', NO_CAP);
    stroke(rig, 'sea', [pt(84, 92)]);
    expectFinalBuild(rig);
    expect(rig.held()?.geometry.fringe.length).toBe(0);
  });

  it('matches a full build when a stroke crosses the cap and when another comes back under it', () => {
    const startCount = countCoastalCells(mapWith([[40, 5, 42, 7]]));
    const limit = startCount;
    rig = storeRig(mapWith([[40, 5, 42, 7]]), 'parchment', limit);
    expect(rig.full().capped).toBe(false);
    stroke(rig, 'land', [pt(60, 120), pt(70, 120)]);
    expect(countCoastalCells(rig.store.project)).toBeGreaterThan(limit);
    expectFinalBuild(rig);
    expect(rig.held()?.capped).toBe(true);
    expect(rig.held()?.look).toBeNull();
    stroke(rig, 'sea', [pt(60, 120), pt(70, 120)]);
    expect(countCoastalCells(rig.store.project)).toBeLessThanOrEqual(limit);
    expectFinalBuild(rig);
    expect(rig.held()?.capped).toBe(false);
    expect(rig.held()?.look).not.toBeNull();
  });

  it('runs one build for undo after a stroke and reflects the undone state', () => {
    rig = storeRig(mapWith([[10, 10, 14, 14]]), 'parchment', NO_CAP);
    stroke(rig, 'land', [pt(120, 90), pt(140, 90)]);
    rig.frames.fireAll();
    const before = rig.builds();
    rig.store.undo();
    rig.frames.fireAll();
    expect(rig.builds()).toBe(before + 1);
    expectFinalBuild(rig);
    rig.store.redo();
    rig.frames.fireAll();
    expect(rig.builds()).toBe(before + 2);
    expectFinalBuild(rig);
  });

  it('ends an open stroke on undo and runs one build that reflects the undone state', () => {
    rig = storeRig(mapWith([[10, 10, 14, 14]]), 'parchment', NO_CAP);
    rig.store.selectTool(tid('land'));
    rig.store.beginStroke(pt(120, 90));
    rig.store.extendStroke(pt(150, 90));
    rig.frames.fireAll();
    expect(rig.builds()).toBe(0);
    rig.store.undo();
    rig.frames.fireAll();
    expect(rig.builds()).toBe(1);
    expectFinalBuild(rig);
    expect(rig.builds()).toBe(1);
  });

  it('runs one build for a region change that comes from no stroke', () => {
    rig = storeRig(mapWith([[10, 10, 14, 14]]), 'parchment', NO_CAP);
    stroke(rig, 'land', [pt(120, 90)]);
    rig.frames.fireAll();
    const before = rig.builds();
    rig.store.undo();
    rig.frames.fireAll();
    rig.frames.fireAll();
    expect(rig.builds()).toBe(before + 1);
  });

  it('runs no stale build when the project is replaced during a stroke', () => {
    rig = storeRig(mapWith([[10, 10, 14, 14]]), 'parchment', NO_CAP);
    rig.store.selectTool(tid('land'));
    rig.store.beginStroke(pt(120, 90));
    rig.store.extendStroke(pt(150, 90));
    rig.store.loadProject(mapWith([[2, 2, 4, 4]]));
    rig.store.endStroke();
    rig.frames.fireAll();
    expect(rig.builds()).toBe(0);
  });
});

describe('a stroke on a grid that does not defer', () => {
  it('runs one build per fired frame and the final held result equals a full build', () => {
    const project = mapWith([[10, 10, 14, 14]]);
    expect(defersStrokeCoastline(project.columns, project.rows)).toBe(false);
    const rig = storeRig(project, 'parchment', NO_CAP);
    // Same store, but a policy that keeps the live behaviour: rebuild the rig with a huge threshold.
    rig.stop();
    const store = rig.store;
    const frames = frameDouble();
    let builds = 0;
    let held: CoastlineLayers | null = null;
    const activity = store as unknown as StrokeActivity;
    const schedule = createCoastlineSchedule(
      () => {
        builds++;
        held = buildCoastlineLayers(store.project, 'parchment', undefined, NO_CAP);
      },
      frames,
      { strokeActive: () => activity.strokeActive(), deferStrokes: () => defersStrokeCoastline(store.project.columns, store.project.rows) },
    );
    const sub = store.regionChanged.subscribe(() => schedule.regionChanged());
    store.selectTool(tid('land'));
    store.beginStroke(pt(120, 90));
    frames.fireAll();
    expect(builds).toBe(1);
    store.extendStroke(pt(150, 90));
    store.extendStroke(pt(160, 90));
    frames.fireAll();
    expect(builds).toBe(2);
    store.endStroke();
    sub.unsubscribe();
    expect(canon(held)).toBe(canon(buildCoastlineLayers(store.project, 'parchment', undefined, NO_CAP)));
  });
});
