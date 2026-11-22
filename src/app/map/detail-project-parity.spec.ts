import type { Point } from './coordinates';
import type { DetailOptions } from './detail-options';
import { buildDetailProject } from './detail-project';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { hitTestRegion } from './region-geometry';

const parityOptions: DetailOptions = {
  area: { x: 64, y: 64, width: 128, height: 128 },
  scale: 2, name: 'Parity coast', addCoastlineDetail: false,
};

function parityRectangle(left: number, top: number, right: number, bottom: number): Point[] {
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

function assertDetailParity(rings: Point[][], probes: { point: Point; filled: boolean }[]): void {
  const source = createMapProject({ width: 256, height: 256 });
  source.settings.detailOf = { parentTitle: 'Ancestor', x: 0, y: 0, width: 128, height: 128, scale: 2 };
  let offset = 0;
  source.regions.push({
    kind: 'kingdom', color: 'gold', borderStyle: 'solid', name: 'Twin shores',
    points: rings.flat(),
    ringStarts: rings.map((ring) => { const start = offset; offset += ring.length; return start; }),
  });
  const parsedSource = parseProjectFile(serializeProject(source));
  if (!parsedSource.ok) throw new Error(parsedSource.error);
  const before = serializeProject(parsedSource.project);
  for (const probe of probes) {
    expect(hitTestRegion(parsedSource.project.regions, probe.point, 16) >= 0).toBe(probe.filled);
  }
  const detail = buildDetailProject(parsedSource.project, parityOptions);
  const reopened = parseProjectFile(serializeProject(detail));
  if (!reopened.ok) throw new Error(reopened.error);
  expect(JSON.parse(serializeProject(reopened.project)).version).toBe(4);
  for (const probe of probes) {
    const point = {
      x: (probe.point.x - parityOptions.area.x) * parityOptions.scale,
      y: (probe.point.y - parityOptions.area.y) * parityOptions.scale,
    };
    expect(hitTestRegion(reopened.project.regions, point, 16) >= 0).toBe(probe.filled);
  }
  expect(serializeProject(parsedSource.project)).toBe(before);
}

describe('CL1 clipped detail region parity', () => {
  it('CL1 cancels reversed coincident interior rings while retaining a separate clipped piece', () => {
    const duplicate = parityRectangle(140, 140, 180, 180);
    assertDetailParity([
      parityRectangle(32, 70, 100, 120), duplicate, [...duplicate].reverse(),
    ], [
      { point: { x: 80, y: 95 }, filled: true },
      { point: { x: 120, y: 130 }, filled: false },
      { point: { x: 160, y: 160 }, filled: false },
    ]);
  });

  it('CL1 cancels differently subdivided coincident spans without refusing valid topology', () => {
    const duplicate = parityRectangle(140, 140, 180, 180);
    const split = [duplicate[0], { x: 160, y: 140 }, ...duplicate.slice(1)];
    assertDetailParity([
      parityRectangle(32, 70, 100, 120), duplicate, split.reverse(),
    ], [
      { point: { x: 80, y: 95 }, filled: true },
      { point: { x: 120, y: 130 }, filled: false },
      { point: { x: 160, y: 160 }, filled: false },
    ]);
  });

  it('CL1 retains odd coincident fill with mixed directions and a split edge', () => {
    const duplicate = parityRectangle(140, 140, 180, 180);
    const split = [duplicate[0], { x: 160, y: 140 }, ...duplicate.slice(1)];
    assertDetailParity([
      parityRectangle(32, 70, 100, 120), duplicate, [...duplicate].reverse(), split,
    ], [
      { point: { x: 80, y: 95 }, filled: true },
      { point: { x: 120, y: 130 }, filled: false },
      { point: { x: 160, y: 160 }, filled: true },
    ]);
  });

  it('CL1 preserves a crop-boundary hole and the adjacent filled shores', () => {
    assertDetailParity([
      parityRectangle(32, 32, 220, 220),
      parityRectangle(64, 100, 120, 160).reverse(),
    ], [
      { point: { x: 90, y: 130 }, filled: false },
      { point: { x: 90, y: 80 }, filled: true },
      { point: { x: 150, y: 130 }, filled: true },
      { point: { x: 90, y: 180 }, filled: true },
    ]);
  });
});
