import { TerrainCode } from './catalog';
import { buildCoastline, type CoastContour, type CoastlineGeometry } from './coastline';
import { generateLandmass } from './landmass';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';

// Full-size (512 x 512 cells) cases. No timing is asserted; every case has an explicit timeout
// because the machine can be heavily loaded.

const SLOW = 60000;

let generated: MapProject | null = null;

/** One 512 x 512-cell map from the generator with a fixed seed, copied into a project. Built once. */
function generatedProject(): MapProject {
  if (generated) return generated;
  const result = generateLandmass(
    { seed: 20261117, style: 'continents', landAmount: 0.4, decorate: false },
    { width: 2048, height: 2048 },
  );
  const project = createMapProject({ width: 2048, height: 2048 });
  expect(result.columns).toBe(512);
  expect(result.rows).toBe(512);
  project.terrain.set(result.terrain);
  project.biome.set(result.biome);
  generated = project;
  return project;
}

let builtGeometry: CoastlineGeometry | null = null;

function generatedGeometry(): CoastlineGeometry {
  if (!builtGeometry) builtGeometry = buildCoastline(generatedProject());
  return builtGeometry;
}

function insideRings(rings: readonly ArrayLike<number>[], x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings) {
    const n = ring.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = ring[2 * i];
      const yi = ring[2 * i + 1];
      const xj = ring[2 * j];
      const yj = ring[2 * j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function smoothnessProblems(geometry: CoastlineGeometry): string[] {
  const problems: string[] = [];
  const limit = Math.PI / 4 + 1e-9;
  geometry.contours.forEach((contour: CoastContour, index: number) => {
    const p = contour.points;
    const n = p.length / 2;
    const segments = contour.closed ? n : n - 1;
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % n;
      if (p[2 * i] === p[2 * j] && p[2 * i + 1] === p[2 * j + 1]) problems.push(`contour ${index}: points ${i} and ${j} are equal`);
    }
    const first = contour.closed ? 0 : 1;
    const last = contour.closed ? n - 1 : n - 2;
    for (let i = first; i <= last; i++) {
      const a = (i - 1 + n) % n;
      const b = (i + 1) % n;
      const d1x = p[2 * i] - p[2 * a];
      const d1y = p[2 * i + 1] - p[2 * a + 1];
      const d2x = p[2 * b] - p[2 * i];
      const d2y = p[2 * b + 1] - p[2 * i + 1];
      const angle = Math.atan2(Math.abs(d1x * d2y - d1y * d2x), d1x * d2x + d1y * d2y);
      if (!(angle <= limit)) problems.push(`contour ${index}: turn ${((angle * 180) / Math.PI).toFixed(1)} deg at point ${i}`);
    }
  });
  return problems.slice(0, 20);
}

function coordinateProblems(geometry: CoastlineGeometry): number {
  let bad = 0;
  const check = (values: ArrayLike<number>): void => {
    for (let i = 0; i + 1 < values.length; i += 2) {
      const x = values[i];
      const y = values[i + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > geometry.width || y > geometry.height) bad++;
    }
  };
  for (const c of geometry.contours) check(c.points);
  for (const r of geometry.fillRings) check(r);
  return bad;
}

describe('buildCoastline on a generated 512 x 512-cell map', () => {
  it('builds contours and fill rings for a generated continents map', () => {
    const project = generatedProject();
    let landCells = 0;
    for (let i = 0; i < project.terrain.length; i++) if (project.terrain[i] === TerrainCode.Land) landCells++;
    expect(landCells).toBeGreaterThan(1000);
    const geometry = generatedGeometry();
    expect(geometry.width).toBe(2048);
    expect(geometry.height).toBe(2048);
    expect(geometry.contours.length).toBeGreaterThan(0);
    expect(geometry.fillRings.length).toBeGreaterThan(0);
    expect(geometry.fringe.length).toBeGreaterThan(0);
  }, SLOW);

  it('never repeats a point or turns by more than 45 degrees on the generated map', () => {
    expect(smoothnessProblems(generatedGeometry())).toEqual([]);
  }, SLOW);

  it('gives only closed contours on the generated map, because its outer ring of cells is Sea', () => {
    const geometry = generatedGeometry();
    expect(geometry.contours.filter((c: CoastContour) => !c.closed)).toHaveLength(0);
  }, SLOW);

  it('keeps every coordinate of the generated map finite and inside the map', () => {
    expect(coordinateProblems(generatedGeometry())).toBe(0);
  }, SLOW);

  it('keeps sampled coastal cell centres on their side of the smoothed edge on the generated map', () => {
    const project = generatedProject();
    const geometry = generatedGeometry();
    const { columns, rows, terrain } = project;
    const coastal: number[] = [];
    for (let row = 1; row < rows - 1; row++) {
      for (let col = 1; col < columns - 1; col++) {
        const index = row * columns + col;
        const own = terrain[index] === TerrainCode.Land;
        let edge = false;
        for (let dy = -1; dy <= 1 && !edge; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((terrain[index + dy * columns + dx] === TerrainCode.Land) !== own) {
              edge = true;
              break;
            }
          }
        }
        if (edge) coastal.push(index);
      }
    }
    expect(coastal.length).toBeGreaterThan(200);
    const stride = Math.max(1, Math.floor(coastal.length / 150));
    const wrong: string[] = [];
    for (let k = 0; k < coastal.length; k += stride) {
      const index = coastal[k];
      const col = index % columns;
      const row = Math.floor(index / columns);
      const inside = insideRings(geometry.fillRings, (col + 0.5) * CELL_SIZE, (row + 0.5) * CELL_SIZE);
      if (inside !== (terrain[index] === TerrainCode.Land)) wrong.push(`${col},${row}`);
    }
    expect(wrong).toEqual([]);
  }, SLOW);

  it('gives the same geometry for a second build of the generated map', () => {
    const first = generatedGeometry();
    const second = buildCoastline(generatedProject());
    expect(second.contours.length).toBe(first.contours.length);
    expect(second.fillRings.length).toBe(first.fillRings.length);
    expect(second.fringe.length).toBe(first.fringe.length);
    for (let i = 0; i < first.contours.length; i += 17) {
      expect(second.contours[i].closed).toBe(first.contours[i].closed);
      expect(second.contours[i].points.length).toBe(first.contours[i].points.length);
      const a = first.contours[i].points;
      const b = second.contours[i].points;
      let same = true;
      for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) same = false;
      expect(same, `contour ${i}`).toBe(true);
    }
  }, SLOW);
});

describe('buildCoastline on a 512 x 512 checkerboard', () => {
  it('completes without throwing and gives one contour per non-Land cell', () => {
    const project = createMapProject({ width: 2048, height: 2048 });
    for (let row = 0; row < 512; row++) {
      for (let col = 0; col < 512; col++) {
        if ((col + row) % 2 === 0) project.terrain[row * 512 + col] = TerrainCode.Land;
      }
    }
    let geometry: CoastlineGeometry | null = null;
    expect(() => {
      geometry = buildCoastline(project);
    }).not.toThrow();
    const built = geometry as unknown as CoastlineGeometry;
    // 131072 non-Land cells: 130050 interior holes (closed) and 1022 on the frame (open).
    expect(built.contours).toHaveLength(131072);
    expect(built.contours.filter((c: CoastContour) => c.closed)).toHaveLength(130050);
  }, SLOW);
});
