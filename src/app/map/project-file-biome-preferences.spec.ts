import { BiomeCode } from './catalog';
import { buildDetailProject } from './detail-project';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';

const png = {
  name: 'Retained transparent texture',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};

describe('T3 sparse project preference contract', () => {
  it('T3 Save Open retains independent nondefault preferences including None and inactive modes without changing legacy versions', () => {
    const project = createMapProject({ width: 128, height: 128 });
    const legacy = JSON.parse(serializeProject(project));
    const looks = {
      [BiomeCode.None]: {
        mode: 'built-in',
        builtInVariant: 3,
        randomiseTexture: true,
      },
      [BiomeCode.Grass]: {
        mode: 'built-in',
        builtInVariant: 2,
        randomiseTexture: false,
      },
      [BiomeCode.Sand]: {
        mode: 'built-in',
        builtInVariant: 1,
        randomiseTexture: true,
      },
      [BiomeCode.Rocks]: {
        mode: 'built-in',
        builtInVariant: 1,
        randomiseTexture: false,
      },
      [BiomeCode.Forest]: {
        mode: 'manual',
        color: '#123456',
        builtInVariant: 3,
        randomiseTexture: true,
        png: { ...png },
      },
      [BiomeCode.Snow]: {
        mode: 'png',
        png: { ...png },
        builtInVariant: 2,
        randomiseTexture: true,
      },
      [BiomeCode.Swamp]: {
        mode: 'built-in',
        png: { ...png },
        builtInVariant: 1,
        randomiseTexture: false,
      },
    };
    Object.assign(project.settings, { biomeLooks: looks });
    const text = serializeProject(project);
    const saved = JSON.parse(text);
    expect(saved.settings.biomeLooks).toEqual({
      0: looks[BiomeCode.None],
      1: { mode: 'built-in', builtInVariant: 2 },
      2: { mode: 'built-in', randomiseTexture: true },
      4: looks[BiomeCode.Forest],
      5: looks[BiomeCode.Snow],
      6: { mode: 'built-in', png },
    });
    expect(saved.settings.biomeTextures).toBeUndefined();
    expect(saved.version).toBe(legacy.version);
    const opened = parseProjectFile(text);
    expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
    if (!opened.ok) throw new Error(opened.error);
    expect(serializeProject(opened.project)).toBe(text);
    for (const builtInVariant of [1, 2, 3])
      for (const randomiseTexture of [false, true]) {
        const file = {
          ...legacy,
          settings: {
            ...legacy.settings,
            biomeLooks: {
              0: { mode: 'built-in', builtInVariant, randomiseTexture },
              4: { mode: 'built-in', builtInVariant, randomiseTexture },
            },
          },
        };
        const result = parseProjectFile(JSON.stringify(file));
        expect(result.ok, JSON.stringify(file.settings.biomeLooks)).toBe(true);
        if (result.ok) {
          const preferences = {
            mode: 'built-in',
            ...(builtInVariant === 1 ? {} : { builtInVariant }),
            ...(randomiseTexture ? { randomiseTexture: true } : {}),
          };
          expect(
            JSON.parse(serializeProject(result.project)).settings.biomeLooks,
          ).toEqual(
            builtInVariant === 1 && !randomiseTexture
              ? undefined
              : { 0: preferences, 4: preferences },
          );
        }
      }
    const detail = buildDetailProject(opened.project, {
      area: { x: 16, y: 16, width: 64, height: 64 },
      scale: 2,
      name: 'Independent texture choices',
      addCoastlineDetail: false,
    });
    expect(detail.settings.biomeLooks).toEqual(saved.settings.biomeLooks);
    expect(detail.settings.biomeLooks).not.toBe(
      opened.project.settings.biomeLooks,
    );
    const inherited = detail.settings.biomeLooks!;
    Reflect.set(
      Reflect.get(inherited, String(BiomeCode.None)),
      'builtInVariant',
      2,
    );
    Reflect.set(
      Reflect.get(inherited, String(BiomeCode.Forest)).png,
      'name',
      'Changed detail only',
    );
    expect(serializeProject(opened.project)).toBe(text);
    for (const version of [1, 2, 3, 4]) {
      const old = { ...legacy, version };
      if (version < 3) delete old.regions;
      const result = parseProjectFile(JSON.stringify(old));
      expect(result.ok, `legacy version ${version}`).toBe(true);
      if (result.ok) expect(result.project.settings.biomeLooks).toBeUndefined();
    }
    for (const record of [
      { mode: 'built-in' },
      { mode: 'built-in', builtInVariant: 1 },
      { mode: 'built-in', randomiseTexture: false },
      { mode: 'built-in', builtInVariant: 1, randomiseTexture: false },
    ]) {
      Object.assign(project.settings, { biomeLooks: { 0: record, 4: record } });
      expect(
        JSON.parse(serializeProject(project)).settings.biomeLooks,
      ).toBeUndefined();
    }
    const oldChoices = {
      1: { mode: 'built-in', png },
      2: { mode: 'manual', color: '#abcdef', png },
      4: { mode: 'png', png },
    };
    const oldT2 = {
      ...legacy,
      settings: { ...legacy.settings, biomeLooks: oldChoices },
    };
    const result = parseProjectFile(JSON.stringify(oldT2));
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(
        JSON.parse(serializeProject(result.project)).settings.biomeLooks,
      ).toEqual(oldChoices);
  });
});
