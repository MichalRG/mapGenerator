import { MAP_GENERATOR_VERSION } from './generation-provenance';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

const PROVENANCE = {
  generatorVersion: MAP_GENERATOR_VERSION,
  options: {
    seed: 42, style: 'islands' as const, landAmount: 0.5, decorate: true, generator: 'world' as const,
    mountains: 'many' as const, mountainPasses: 'some' as const, coastline: 'rugged' as const,
    climatePreset: 'custom' as const, customShares: { plains: 10, forest: 20, desert: 30, swamp: 0, snow: 40 },
  },
};

function fileWith(generation: unknown, version?: number): string {
  const project = createMapProject({ width: 20, height: 4 });
  const file = JSON.parse(serializeProject(project)) as Record<string, unknown> & { settings: Record<string, unknown> };
  file.settings['generation'] = generation;
  if (version !== undefined) {
    file['version'] = version;
    // Regions arrived with version 3.
    if (version < 3) delete file['regions'];
  }
  return JSON.stringify(file);
}

describe('project file generation provenance', () => {
  it('round-trips provenance identically, as the last settings key', () => {
    const project = createMapProject({ width: 20, height: 4 });
    project.settings.description = 'A map';
    project.settings.generation = structuredClone(PROVENANCE);
    const text = serializeProject(project);
    const settings = (JSON.parse(text) as { settings: Record<string, unknown> }).settings;
    expect(Object.keys(settings).at(-1)).toBe('generation');
    const parsed = parseProjectFile(text);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.settings.generation).toEqual(PROVENANCE);
    expect(serializeProject(parsed.project)).toBe(text);
  });

  it('loads an old file without provenance', () => {
    const parsed = parseProjectFile(serializeProject(createMapProject({ width: 20, height: 4 })));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(Object.hasOwn(parsed.project.settings, 'generation')).toBe(false);
  });

  it('accepts provenance from file version 2 on', () => {
    expect(parseProjectFile(fileWith(PROVENANCE, 2)).ok).toBe(true);
  });

  it.each([
    ['a negative seed', { ...PROVENANCE, options: { ...PROVENANCE.options, seed: -1 } }],
    ['a missing seed', { generatorVersion: 1, options: { style: 'islands' } }],
    ['an unknown option', { ...PROVENANCE, options: { ...PROVENANCE.options, colour: 'red' } }],
    ['an unknown key', { ...PROVENANCE, when: 'today' }],
    ['a zero generator version', { ...PROVENANCE, generatorVersion: 0 }],
    ['a fractional generator version', { ...PROVENANCE, generatorVersion: 1.5 }],
    ['an array', []],
    ['null', null],
  ])('rejects %s', (_, generation) => {
    const result = parseProjectFile(fileWith(generation));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/^settings\.generation /);
  });

  it('rejects provenance in a version 1 file', () => {
    const result = parseProjectFile(fileWith(PROVENANCE, 1));
    expect(result).toEqual({ ok: false, error: 'settings has an unknown key "generation"' });
  });
});
