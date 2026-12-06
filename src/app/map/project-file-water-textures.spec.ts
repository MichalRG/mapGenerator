import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { setProjectWaterTextureRandomise, setProjectWaterTextures } from './water-textures';

function reopen(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

function fileWith(waterTextures: unknown, version = 3): string {
  const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
  file.version = version;
  if (version < 3) delete file.regions;
  file.settings.waterTextures = waterTextures;
  return JSON.stringify(file);
}

describe('water textures in the project file', () => {
  it('round-trips the setting and leaves files without it unchanged', () => {
    const plain = createMapProject({ width: 128, height: 128 });
    const plainText = serializeProject(plain);
    expect(JSON.parse(plainText).settings.waterTextures).toBeUndefined();

    const project = createMapProject({ width: 128, height: 128 });
    setProjectWaterTextures(project, { sea: 'stipple', water: 'currents' });
    const text = serializeProject(project);
    expect(JSON.parse(text).settings.waterTextures).toEqual({ sea: 'stipple', water: 'currents' });
    const opened = reopen(text);
    expect(opened.settings.waterTextures).toEqual({ sea: 'stipple', water: 'currents' });
    expect(serializeProject(opened)).toBe(text);
  });

  it('opens and keeps a file with only one textured area', () => {
    for (const choice of [{ water: 'stipple' }, { sea: 'currents' }]) {
      const text = fileWith(choice);
      const opened = reopen(text);
      expect(opened.settings.waterTextures).toEqual(choice);
      expect(JSON.parse(serializeProject(opened)).settings.waterTextures).toEqual(choice);
    }
  });

  it('accepts the key in version 2 and later files', () => {
    for (const version of [2, 3]) {
      expect(reopen(fileWith({ sea: 'ripples', water: 'waves' }, version)).settings.waterTextures).toEqual({ sea: 'ripples', water: 'waves' });
    }
  });

  it('rejects invalid values like other settings', () => {
    const error = (text: string): string => {
      const result = parseProjectFile(text);
      expect(result.ok).toBe(false);
      return result.ok ? '' : result.error;
    };
    expect(error(fileWith({ sea: 'lava', water: 'waves' }))).toContain('settings.waterTextures.sea must be one of waves, ripples, currents, stipple');
    expect(error(fileWith({ sea: 'waves', water: 3 }))).toContain('settings.waterTextures.water must be one of');
    expect(error(fileWith({}))).toContain('settings.waterTextures must have a sea or a water key');
    expect(error(fileWith({ water: null }))).toContain('settings.waterTextures.water must be one of');
    expect(error(fileWith({ sea: 'waves', water: 'waves', deep: 'x' }))).toContain('settings.waterTextures has an unknown key');
    expect(error(fileWith('waves'))).toContain('settings.waterTextures must be an object');
    expect(error(fileWith({ sea: 'waves', water: 'waves' }, 1))).toContain('settings has an unknown key');
  });
});

describe('randomised water textures in the project file', () => {
  function fileWithRandomise(value: unknown, version = 3): string {
    const file = JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 })));
    file.version = version;
    if (version < 3) delete file.regions;
    file.settings.waterTextureRandomise = value;
    return JSON.stringify(file);
  }

  it('round-trips the setting and leaves files without it unchanged', () => {
    expect(JSON.parse(serializeProject(createMapProject({ width: 128, height: 128 }))).settings.waterTextureRandomise).toBeUndefined();
    const project = createMapProject({ width: 128, height: 128 });
    setProjectWaterTextures(project, { sea: 'waves' });
    setProjectWaterTextureRandomise(project, { sea: true });
    const text = serializeProject(project);
    expect(JSON.parse(text).settings.waterTextureRandomise).toEqual({ sea: true });
    const opened = reopen(text);
    expect(opened.settings.waterTextureRandomise).toEqual({ sea: true });
    expect(serializeProject(opened)).toBe(text);
  });

  it('drops false values and an all-off object', () => {
    expect(reopen(fileWithRandomise({ sea: false, water: true })).settings.waterTextureRandomise).toEqual({ water: true });
    expect(Object.hasOwn(reopen(fileWithRandomise({ sea: false })).settings, 'waterTextureRandomise')).toBe(false);
    expect(Object.hasOwn(reopen(fileWithRandomise({}, 2)).settings, 'waterTextureRandomise')).toBe(false);
  });

  it('rejects non-boolean values and unknown keys', () => {
    const error = (text: string): string => {
      const result = parseProjectFile(text);
      expect(result.ok).toBe(false);
      return result.ok ? '' : result.error;
    };
    expect(error(fileWithRandomise({ sea: 'yes' }))).toContain('settings.waterTextureRandomise.sea must be a boolean');
    expect(error(fileWithRandomise({ water: 1 }))).toContain('settings.waterTextureRandomise.water must be a boolean');
    expect(error(fileWithRandomise({ sea: true, deep: true }))).toContain('settings.waterTextureRandomise has an unknown key');
    expect(error(fileWithRandomise(true))).toContain('settings.waterTextureRandomise must be an object');
    expect(error(fileWithRandomise({ sea: true }, 1))).toContain('settings has an unknown key');
  });
});
