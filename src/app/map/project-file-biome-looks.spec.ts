import { BiomeCode } from './catalog';
import { buildDetailProject } from './detail-project';
import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { MAX_TEXTURE_FILE_BYTES, MAX_TEXTURE_NAME_LENGTH } from './textures';

const png = {
  name: 'Retained leaf',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};

function open(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('T2 biome look file contract', () => {
  it('T2 saves active and retained looks sparsely with textures off and keeps legacy versions and independent detail state', () => {
    const project = createMapProject({ width: 128, height: 128 });
    const legacy = serializeProject(project);
    const looks = {
      [BiomeCode.Forest]: { mode: 'manual', color: '#123456', png: { ...png } },
      [BiomeCode.Grass]: { mode: 'built-in', png: { ...png } },
      [BiomeCode.Sand]: { mode: 'png', png: { ...png } },
      [BiomeCode.Snow]: { mode: 'built-in' },
    };
    Object.assign(project.settings, { biomeLooks: looks });
    const text = serializeProject(project);
    const saved = JSON.parse(text);
    expect(saved.settings.biomeLooks).toEqual({
      [BiomeCode.Forest]: looks[BiomeCode.Forest],
      [BiomeCode.Grass]: looks[BiomeCode.Grass],
      [BiomeCode.Sand]: looks[BiomeCode.Sand],
    });
    expect(saved.settings.biomeTextures).toBeUndefined();
    expect(saved.version).toBe(JSON.parse(legacy).version);
    const reopened = open(text);
    expect(serializeProject(reopened)).toBe(text);
    for (const version of [1, 2, 3, 4]) {
      const oldFile = JSON.parse(legacy);
      oldFile.version = version;
      if (version < 3) delete oldFile.regions;
      expect(
        Reflect.get(open(JSON.stringify(oldFile)).settings, 'biomeLooks'),
      ).toBeUndefined();
    }
    const detail = buildDetailProject(reopened, {
      area: { x: 16, y: 16, width: 64, height: 64 },
      scale: 2,
      name: 'Independent looks',
      addCoastlineDetail: false,
    });
    expect(Reflect.get(detail.settings, 'biomeLooks')).toEqual(
      saved.settings.biomeLooks,
    );
    expect(
      Reflect.get(open(serializeProject(detail)).settings, 'biomeLooks'),
    ).toEqual(saved.settings.biomeLooks);
    const inherited = Reflect.get(
      detail.settings,
      'biomeLooks',
    ) as typeof looks;
    inherited[BiomeCode.Forest].color = '#abcdef';
    inherited[BiomeCode.Forest].png.name = 'Changed detail';
    expect(serializeProject(reopened)).toBe(text);
    Object.assign(project.settings, {
      biomeLooks: { [BiomeCode.Forest]: { mode: 'built-in' } },
    });
    expect(serializeProject(project)).toBe(legacy);
  });

  it('T2 rejects malformed active and inactive biome look fields with a located error', () => {
    const source = JSON.parse(
      serializeProject(createMapProject({ width: 128, height: 128 })),
    );
    const oversized = new Uint8Array(MAX_TEXTURE_FILE_BYTES + 1);
    oversized.set([137, 80, 78, 71, 13, 10, 26, 10]);
    let binary = '';
    for (const byte of oversized) binary += String.fromCharCode(byte);
    const malformed: unknown[] = [
      null,
      [],
      'manual',
      { 0: { mode: 'manual', color: '#123456' } },
      { 8: { mode: 'built-in' } },
      { '01': { mode: 'built-in' } },
      { Forest: { mode: 'built-in' } },
      { 2: null },
      { 2: { mode: 'unknown' } },
      { 2: { mode: 'built-in', extra: true } },
      { 2: { mode: 'built-in', color: '#123456' } },
      { 2: { mode: 'manual' } },
      ...['red', '#123', '#12345678', '#gg1122', 17, null].map((color) => ({
        2: { mode: 'manual', color },
      })),
      { 2: { mode: 'png' } },
      ...[
        null,
        { ...png, name: '' },
        { ...png, name: 'x'.repeat(MAX_TEXTURE_NAME_LENGTH + 1) },
        { ...png, unknown: true },
        { name: png.name, data: 'data:image/jpeg;base64,AAAA' },
        { name: png.name, data: 'data:image/png;base64,AAAA' },
        { name: png.name, data: 'data:image/png;base64,' + btoa(binary) },
      ].flatMap((asset) => [
        { 2: { mode: 'png', png: asset } },
        { 2: { mode: 'built-in', png: asset } },
      ]),
    ];
    for (const biomeLooks of malformed) {
      const result = parseProjectFile(
        JSON.stringify({
          ...source,
          settings: { ...source.settings, biomeLooks },
        }),
      );
      expect(result.ok, JSON.stringify(biomeLooks)).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/settings\.biomeLooks/);
        if (
          biomeLooks &&
          typeof biomeLooks === 'object' &&
          !Array.isArray(biomeLooks)
        ) {
          const field = Object.keys(biomeLooks)[0];
          expect(result.error, JSON.stringify(biomeLooks)).toContain(field);
        }
      }
    }
  });
});
