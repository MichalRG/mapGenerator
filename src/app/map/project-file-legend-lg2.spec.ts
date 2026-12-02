import { legendValidationError, type MapLegend } from './map-legend';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

type Lg2Legend = MapLegend & {
  columns?: 'auto' | 1 | 2 | 3 | 4;
  titleSize?: number;
  entrySize?: number;
};

function legacy(): Lg2Legend {
  return {
    visible: true,
    style: 'aged',
    title: 'Key',
    titleFont: 'serif',
    x: 24,
    y: 24,
    width: 300,
    height: 160,
    entries: [{ kind: 'conifer', label: 'Forest' }],
  };
}
const mapSize = { width: 512, height: 256 };
function incoming(value: unknown): string {
  return JSON.stringify({
    ...JSON.parse(serializeProject(createMapProject(mapSize))),
    legend: value,
  });
}
function roundTrip(value: Lg2Legend): Lg2Legend {
  const parsed = parseProjectFile(incoming(value));
  expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
  if (!parsed.ok) throw new Error(parsed.error);
  expect(parsed.project.legend).toEqual(value);
  const saved = serializeProject(parsed.project);
  expect(JSON.parse(saved).legend).toEqual(value);
  const reopened = parseProjectFile(saved);
  expect(reopened.ok).toBe(true);
  if (!reopened.ok) throw new Error(reopened.error);
  expect(reopened.project.legend).toEqual(value);
  return reopened.project.legend!;
}

describe('LG2 public project contract', () => {
  it('LG2 off-map fractional positions and inclusive coordinate bounds round-trip', () => {
    for (const position of [
      { x: -350.25, y: -200.5 },
      { x: mapSize.width + 20.25, y: mapSize.height + 40.5 },
      { x: -1_000_000, y: -1_000_000 },
      { x: mapSize.width + 1_000_000, y: mapSize.height + 1_000_000 },
    ])
      roundTrip({ ...legacy(), ...position });
  });

  it('LG2 invalid coordinates report their axis without coercion', () => {
    for (const axis of ['x', 'y'] as const) {
      const extent = axis === 'x' ? mapSize.width : mapSize.height;
      for (const bad of [
        -1_000_000.25,
        extent + 1_000_000.25,
        NaN,
        Infinity,
        -Infinity,
        null,
        '24',
        {},
      ]) {
        const value = { ...legacy(), [axis]: bad };
        expect(
          legendValidationError(value, mapSize),
          `${axis}: ${String(bad)}`,
        ).toContain(`legend.${axis}`);
        const parsed = parseProjectFile(incoming(value));
        expect(parsed.ok).toBe(false);
        if (parsed.ok) throw new Error('Invalid coordinate accepted');
        expect(parsed.error).toContain(`legend.${axis}`);
      }
    }
  });

  it('LG2 explicit and independently omitted layout fields survive Save and Open', () => {
    for (const columns of ['auto', 1, 2, 3, 4] as const) {
      for (const sizes of [
        { titleSize: 8, entrySize: 96 },
        { titleSize: 96, entrySize: 8 },
        { titleSize: 30.25, entrySize: 22.75 },
      ])
        roundTrip({ ...legacy(), columns, ...sizes });
    }
    for (const fields of [
      {},
      { columns: 3 as const },
      { titleSize: 42.5 },
      { entrySize: 15.5 },
      { columns: 'auto' as const, titleSize: 32 },
      { columns: 2 as const, entrySize: 24 },
      { titleSize: 40, entrySize: 18 },
    ]) {
      const value = { ...legacy(), ...fields };
      const result = roundTrip(value);
      for (const field of ['columns', 'titleSize', 'entrySize'])
        expect(Object.hasOwn(result, field)).toBe(Object.hasOwn(value, field));
    }
    const text = serializeProject(createMapProject(mapSize));
    const parsed = parseProjectFile(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project).not.toHaveProperty('legend');
    expect(serializeProject(parsed.project)).toBe(text);
  });

  it('LG2 invalid optional fields identify the field and preserve strict legacy validation', () => {
    const invalid = {
      columns: [0, 5, 1.5, '1', 'Auto', '', null, {}, NaN, Infinity],
      titleSize: [7.99, 96.01, '30', '', null, {}, NaN, Infinity, -Infinity],
      entrySize: [7.99, 96.01, '22', '', null, {}, NaN, Infinity, -Infinity],
    };
    for (const [field, values] of Object.entries(invalid)) {
      for (const bad of values) {
        const value = { ...legacy(), [field]: bad };
        expect(
          legendValidationError(value, mapSize),
          `${field}: ${String(bad)}`,
        ).toContain(`legend.${field}`);
        const parsed = parseProjectFile(incoming(value));
        expect(parsed.ok).toBe(false);
        if (parsed.ok) throw new Error('Invalid layout field accepted');
        expect(parsed.error).toContain(`legend.${field}`);
      }
    }
    for (const field of Object.keys(legacy())) {
      const value: Record<string, unknown> = { ...legacy(), columns: 'auto' };
      delete value[field];
      expect(legendValidationError(value, mapSize)).toContain(
        `legend.${field}`,
      );
    }
    expect(
      legendValidationError({ ...legacy(), surprise: true }, mapSize),
    ).toMatch(/unknown.*surprise/i);
  });
});
