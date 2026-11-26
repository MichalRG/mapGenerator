import { type PlacedLabel } from './labels';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

type BackgroundLabel = PlacedLabel & { background?: string };

function label(extra: Partial<BackgroundLabel> = {}): BackgroundLabel {
  return {
    text: 'Northmere',
    x: 32,
    y: 24,
    size: 20,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 0,
    ...extra,
  };
}

function open(labels: BackgroundLabel[]) {
  const file = JSON.parse(
    serializeProject(createMapProject({ width: 64, height: 48 })),
  );
  file.labels = labels;
  const result = parseProjectFile(JSON.stringify(file));
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('K1 public label background file contract', () => {
  it('K1 round-trips mixed backgrounds and writes only nondefault overrides', () => {
    const labels = [
      label(),
      label({ halo: false }),
      label({ background: 'halo' }),
      label({ halo: false, background: 'none' }),
      label({ halo: true, background: 'none', curve: 30 }),
      label({ halo: false, background: 'halo', curve: -30 }),
      label({ background: 'ribbon' }),
      label({ background: 'scroll', halo: false }),
      label({ background: 'plaque' }),
    ];
    const project = createMapProject({ width: 64, height: 48 });
    project.labels.push(...labels);
    const saved = JSON.parse(serializeProject(project));
    const legacy = JSON.parse(
      serializeProject(createMapProject({ width: 64, height: 48 })),
    );
    expect(saved.version).toBe(legacy.version);
    expect(
      saved.labels.map((entry: BackgroundLabel) => entry.background),
    ).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      'none',
      'halo',
      'ribbon',
      'scroll',
      'plaque',
    ]);
    const result = parseProjectFile(JSON.stringify(saved));
    expect(result.ok, result.ok ? '' : result.error).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.project.labels).toEqual(saved.labels);
    expect(serializeProject(result.project)).toBe(JSON.stringify(saved));
  });

  it('K1 accepts straight banners and explicit curved None or Halo without a version migration', () => {
    for (const background of ['ribbon', 'scroll', 'plaque'] as const) {
      for (const curve of [undefined, 0, -0]) {
        const project = open([label({ background, curve })]);
        expect(project.labels[0]).toMatchObject({ background, halo: true });
        expect(project.labels[0]).not.toHaveProperty('curve');
      }
    }
    for (const curve of [-180, -0.1, 0.1, 180]) {
      expect(
        open([label({ background: 'none', halo: true, curve })]).labels[0],
      ).toMatchObject({ background: 'none', halo: true, curve });
      expect(
        open([label({ background: 'halo', halo: false, curve })]).labels[0],
      ).toMatchObject({ background: 'halo', halo: false, curve });
    }
  });

  it('K1 legacy label files reopen with their original halo and no background field', () => {
    const project = open([label(), label({ halo: false, curve: -60 })]);
    expect(project.labels).toEqual([
      label(),
      label({ halo: false, curve: -60 }),
    ]);
    for (const entry of project.labels)
      expect(entry).not.toHaveProperty('background');
  });
});
