import { visibleDetailArea, fitDetailArea, validateDetailOptions, type DetailOptions } from './detail-options';
import { createMapProject, MAX_MAP_DIMENSION } from './map-project';
import type { PlacedRegion } from './regions';
import { MAX_PROJECT_NAME_LENGTH } from './project-file';

describe('DT1 detail area contracts', () => {
  it('DT1 intersects the visible viewport before rounding and returns no area outside the world', () => {
    const world = createMapProject({ width: 256, height: 192 });
    expect(visibleDetailArea({ x: -21, y: -31, scale: 2 }, { width: 201, height: 161 }, world))
      .toEqual({ x: 10, y: 15, width: 101, height: 81 });
    expect(visibleDetailArea({ x: 21, y: 31, scale: 2 }, { width: 201, height: 161 }, world))
      .toEqual({ x: 0, y: 0, width: 90, height: 65 });
    expect(visibleDetailArea({ x: -500, y: -400, scale: 1 }, { width: 100, height: 100 }, world)).toBeNull();
  });

  it('DT1 fits the rendered cubic extrema rather than the larger control hull', () => {
    const world = createMapProject({ width: 256, height: 256 });
    const region: PlacedRegion = {
      kind: 'kingdom', color: 'gold', borderStyle: 'dashed',
      points: [{ x: 80, y: 80 }, { x: 176, y: 80 }, { x: 176, y: 176 }, { x: 80, y: 176 }],
    };
    // The horizontal cubic reaches y=68 at t=.5, although its two handles reach y=64.
    expect(fitDetailArea(region, world)).toEqual({ x: 68, y: 68, width: 120, height: 120 });
  });

  it('DT1 validates whole bounded areas titles scales and the exact result limit without repairing input', () => {
    const world = { width: MAX_MAP_DIMENSION, height: MAX_MAP_DIMENSION };
    const valid: DetailOptions = {
      area: { x: 0, y: 0, width: MAX_MAP_DIMENSION / 4, height: 64 },
      scale: 4, name: 'Coastal detail', addCoastlineDetail: false,
    };
    expect(validateDetailOptions(valid, world).ok).toBe(true);
    const invalid = [
      { value: { ...valid, area: { ...valid.area, x: -1 } }, field: 'x' },
      { value: { ...valid, area: { ...valid.area, y: 0.5 } }, field: 'y' },
      { value: { ...valid, area: { ...valid.area, width: undefined } }, field: 'width' },
      { value: { ...valid, area: { ...valid.area, height: 63 } }, field: 'height' },
      { value: { ...valid, area: { ...valid.area, x: MAX_MAP_DIMENSION } }, field: 'x' },
      { value: { ...valid, area: { ...valid.area, width: MAX_MAP_DIMENSION / 4 + 1 } }, field: 'width' },
      { value: { ...valid, scale: 3 }, field: 'scale' },
      { value: { ...valid, name: ' ' }, field: 'name' },
      { value: { ...valid, name: 'n'.repeat(MAX_PROJECT_NAME_LENGTH + 1) }, field: 'name' },
      { value: { ...valid, name: 'North\nCoast' }, field: 'name' },
    ];
    for (const { value, field } of invalid) {
      const result = validateDetailOptions(value, world);
      expect(result.ok, field).toBe(false);
      if (result.ok) throw new Error(`DT1 accepted invalid ${field}`);
      expect(result.reason.toLowerCase()).toContain(field);
      expect(result.reason).toContain('must be');
    }
    expect(valid.area.width).toBe(MAX_MAP_DIMENSION / 4);
  });
});
