import { createMapProject, type MapProject } from './map-project';
import { setProjectGrid } from './map-grid';
import { setProjectMapScale, setProjectScaleBar } from './map-scale';
import { parseProjectFile, serializeProject } from './project-file';

function decorated(): MapProject {
  const project = createMapProject({ width: 256, height: 128 });
  setProjectMapScale(project, { distance: 512.5, unit: 'leagues' });
  setProjectScaleBar(project, true);
  setProjectGrid(project, { shape: 'hex', size: 64 });
  return project;
}

function withSettings(extra: Record<string, unknown>): string {
  const file = JSON.parse(serializeProject(createMapProject({ width: 256, height: 128 }))) as Record<string, unknown>;
  return JSON.stringify({ ...file, settings: { ...(file['settings'] as object), ...extra } });
}

function errorOf(text: string): string {
  const result = parseProjectFile(text);
  return result.ok ? '' : result.error;
}

describe('project file: map scale, scale bar and grid', () => {
  it('round-trips the scale, the scale bar and the grid', () => {
    const project = decorated();
    const result = parseProjectFile(serializeProject(project));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.settings.mapScale).toEqual({ distance: 512.5, unit: 'leagues' });
    expect(result.project.settings.scaleBar).toBe(true);
    expect(result.project.settings.grid).toEqual({ shape: 'hex', size: 64 });
    expect(result.project.settings).toEqual(project.settings);
  });

  it('writes none of the keys while they are off', () => {
    const settings = (JSON.parse(serializeProject(createMapProject({ width: 256, height: 128 }))) as { settings: object }).settings;
    expect(Object.keys(settings)).not.toContain('mapScale');
    expect(Object.keys(settings)).not.toContain('scaleBar');
    expect(Object.keys(settings)).not.toContain('grid');
  });

  it('rejects an unknown grid shape', () => {
    expect(errorOf(withSettings({ grid: { shape: 'tri', size: 64 } }))).toMatch(/^settings\.grid\.shape /);
  });

  it('rejects bad grid sizes and keys', () => {
    expect(errorOf(withSettings({ grid: { shape: 'square', size: 5 } }))).toMatch(/^settings\.grid\.size /);
    expect(errorOf(withSettings({ grid: { shape: 'square', size: 64.5 } }))).toMatch(/^settings\.grid\.size /);
    expect(errorOf(withSettings({ grid: { shape: 'square', size: 64, extra: 1 } }))).toMatch(/^settings\.grid has an unknown key/);
    expect(errorOf(withSettings({ grid: 'hex' }))).toBe('settings.grid must be an object');
  });

  it('rejects a bad scale and a non-boolean scale bar', () => {
    expect(errorOf(withSettings({ mapScale: { distance: 0, unit: 'km' } }))).toMatch(/^settings\.mapScale\.distance /);
    expect(errorOf(withSettings({ mapScale: { distance: 'abc', unit: 'km' } }))).toMatch(/^settings\.mapScale\.distance /);
    expect(errorOf(withSettings({ mapScale: { distance: 5, unit: '' } }))).toMatch(/^settings\.mapScale\.unit /);
    expect(errorOf(withSettings({ mapScale: { distance: 5, unit: 'x'.repeat(17) } }))).toMatch(/^settings\.mapScale\.unit /);
    expect(errorOf(withSettings({ scaleBar: 'yes' }))).toBe('settings.scaleBar must be a boolean');
  });

  it('drops a scale bar without a scale, and an explicit false', () => {
    for (const extra of [{ scaleBar: true }, { scaleBar: false, mapScale: { distance: 5, unit: 'km' } }]) {
      const result = parseProjectFile(withSettings(extra));
      expect(result.ok).toBe(true);
      if (result.ok) expect(Object.hasOwn(result.project.settings, 'scaleBar')).toBe(false);
    }
  });

  it('rejects the new keys in a version 1 file', () => {
    const file = JSON.parse(withSettings({ grid: { shape: 'square', size: 64 } })) as Record<string, unknown>;
    delete file['regions'];
    expect(errorOf(JSON.stringify({ ...file, version: 2 }))).toBe('');
    expect(errorOf(JSON.stringify({ ...file, version: 1 }))).toBe('settings has an unknown key "grid"');
  });
});
