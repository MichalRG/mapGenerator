import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { REGION_COLOR_CATALOG, type PlacedRegion } from './regions';
import { greyscaleColor, mapThemePalette, setProjectTheme, type MapTheme } from './themes';

function region(extra: object = {}): PlacedRegion {
  return Object.assign({
    kind: 'province' as const, color: 'violet' as const, borderStyle: 'dashed' as const,
    points: [{ x: 4, y: 4 }, { x: 60, y: 4 }, { x: 60, y: 44 }, { x: 4, y: 44 }],
    name: 'North', description: 'Old lore',
  }, extra);
}

function saved(project: MapProject): { version: number; regions: Array<Record<string, unknown>> } {
  return JSON.parse(serializeProject(project));
}

function opened(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

function defaultBorder(theme: MapTheme): string {
  const raw = REGION_COLOR_CATALOG.find((entry) => entry.id === 'violet')!.fill;
  const swatch = theme === 'monochrome' ? greyscaleColor(raw) : raw;
  const ink = mapThemePalette(theme).ink;
  return '#' + [1, 3, 5].map((at) => Math.round(
    0.65 * parseInt(ink.slice(at, at + 2), 16) + 0.35 * parseInt(swatch.slice(at, at + 2), 16),
  ).toString(16).padStart(2, '0')).join('');
}

describe('RG1 project file contract', () => {
  it('RG1 saves sparse styles losslessly and validates versioned region fields with located errors', () => {
    const project = createMapProject({ width: 64, height: 48 });
    project.regions.push(region({ borderStyle: 'dotted', borderColor: '#192aB3', fillColor: '#f16429', borderWidth: 3.125, fillOpacity: 0 }));
    const text = serializeProject(project);
    expect(saved(project).regions[0]).toMatchObject({
      borderStyle: 'dotted', borderColor: '#192aB3', fillColor: '#f16429', borderWidth: 3.125, fillOpacity: 0,
    });
    expect(serializeProject(opened(text))).toBe(text);
    for (const version of [3, 4]) {
      for (const borderStyle of ['solid', 'dashed', 'dotted', 'dash-dot', 'none']) {
        for (const [borderWidth, fillOpacity] of [[1, 0], [32, 100], [3.125, 12.5]]) {
          const file = { ...JSON.parse(text), version,
            paths: version === 4 ? [{ kind: 'road', width: 2, geometry: 'linear',
              points: [{ x: 4, y: 4 }, { x: 60, y: 44 }] }] : [],
            regions: [region({
            borderStyle, borderWidth, fillOpacity, borderColor: '#aBc123', fillColor: '#1259a3',
          })] };
          const loaded = opened(JSON.stringify(file));
          expect(loaded.regions[0]).toMatchObject(file.regions[0]);
          expect(opened(serializeProject(loaded)).regions).toEqual(loaded.regions);
          if (version === 4) expect(saved(loaded).version).toBe(4);
        }
      }
    }

    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      setProjectTheme(project, theme);
      project.regions = [region()];
      const legacy = serializeProject(project);
      expect(saved(project).regions).toEqual([region()]);
      expect(serializeProject(opened(legacy))).toBe(legacy);
      Object.assign(project.regions[0], {
        borderColor: defaultBorder(theme).toUpperCase(),
        fillColor: REGION_COLOR_CATALOG.find((entry) => entry.id === 'violet')!.fill.toLowerCase(),
        borderWidth: 2, fillOpacity: 20,
      });
      const live = JSON.stringify(project.regions[0]);
      expect(serializeProject(project)).toBe(legacy);
      expect(JSON.stringify(project.regions[0])).toBe(live);
    }

    const violet = REGION_COLOR_CATALOG.find((entry) => entry.id === 'violet')!.fill;
    const grey = greyscaleColor(violet);
    expect(grey.toLowerCase()).not.toBe(violet.toLowerCase());
    project.regions = [region({ fillColor: grey, fillOpacity: 0 })];
    expect(saved(project).regions[0]).toMatchObject({ fillColor: grey, fillOpacity: 0 });
    const monoBorder = defaultBorder('monochrome');
    const sameGreyBorder = '#' + (parseInt(monoBorder.slice(1, 3), 16) + 1).toString(16).padStart(2, '0') + monoBorder.slice(3);
    expect(sameGreyBorder).not.toBe(monoBorder);
    expect(greyscaleColor(sameGreyBorder)).toBe(monoBorder);
    Object.assign(project.regions[0], { borderColor: sameGreyBorder });
    expect(saved(project).regions[0]).toHaveProperty('borderColor', sameGreyBorder);

    const base = { ...JSON.parse(text), regions: [region()] };
    const invalid: Array<[string, unknown]> = [
      ['borderStyle', 'zigzag'], ['borderStyle', null], ['extraStyle', true],
      ...['borderColor', 'fillColor'].flatMap((key): Array<[string, unknown]> =>
        [null, 123, '#abc', '#12345678', 'red', '#gg1234', ' #123456'].map((value) => [key, value])),
      ...[null, '', '2', true, 0, 0.99, 32.01].map((value): [string, unknown] => ['borderWidth', value]),
      ...[null, '', '20', false, -0.01, 100.01].map((value): [string, unknown] => ['fillOpacity', value]),
    ];
    for (const version of [3, 4]) {
      for (const [key, value] of invalid) {
        const result = parseProjectFile(JSON.stringify({ ...base, version, regions: [region({ [key]: value })] }));
        expect(result.ok, `${version} ${key} ${String(value)}`).toBe(false);
        if (!result.ok) {
          expect(result.error).toContain('regions[0]');
          expect(result.error).toContain(key);
        }
      }
      for (const key of ['borderWidth', 'fillOpacity']) {
        for (const literal of ['1e999', '-1e999']) {
          const raw = JSON.stringify({ ...base, version, regions: [region({ [key]: 7.125 })] })
            .replace(`"${key}":7.125`, `"${key}":${literal}`);
          const result = parseProjectFile(raw);
          expect(result.ok).toBe(false);
          if (!result.ok) expect(result.error).toContain(`regions[0].${key}`);
        }
      }
    }
    for (const version of [1, 2]) {
      const legacy = {
        format: 'fantasy-map-generator/project', version, width: 4, height: 4,
        cellSize: 4, columns: 1, rows: 1, terrain: 'AA==', biome: 'AA==',
        symbols: [], paths: [], labels: [], settings: { name: 'Legacy' },
      };
      expect(opened(JSON.stringify(legacy)).regions).toEqual([]);
    }
  });
});
