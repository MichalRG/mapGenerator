import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { MAP_THEMES, setProjectTheme } from './themes';

function reopen(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('T1 biome texture project files', () => {
  it('T1 enabled ordinary detail and linear-path maps round-trip without changing version selection', () => {
    for (const theme of MAP_THEMES) {
      for (const kind of ['ordinary', 'detail', 'linear']) {
        const project = createMapProject({ width: 128, height: 128 });
        setProjectTheme(project, theme);
        Object.assign(project.settings, { biomeTextures: true });
        if (kind === 'detail')
          project.settings.detailOf = {
            parentTitle: 'World',
            x: 0,
            y: 0,
            width: 64,
            height: 64,
            scale: 2,
          };
        if (kind === 'linear')
          project.paths.push({
            kind: 'road',
            width: 2,
            geometry: 'linear',
            points: [
              { x: 8, y: 8 },
              { x: 96, y: 96 },
            ],
          });
        const text = serializeProject(project);
        const file = JSON.parse(text);
        expect(file.settings.biomeTextures, `${theme}, ${kind}`).toBe(true);
        expect(file.version).toBe(kind === 'ordinary' ? 3 : 4);
        const opened = reopen(text);
        expect(Reflect.get(opened.settings, 'biomeTextures')).toBe(true);
        expect(serializeProject(opened)).toBe(text);
      }
    }
  });

  it('T1 missing false and true texture flags open in valid versions one through four and false normalizes away', () => {
    for (const version of [1, 2, 3, 4]) {
      for (const enabled of [undefined, false, true]) {
        const source = createMapProject({ width: 128, height: 128 });
        const file = JSON.parse(serializeProject(source));
        file.version = version;
        if (version < 3) delete file.regions;
        if (enabled !== undefined) file.settings.biomeTextures = enabled;
        const opened = reopen(JSON.stringify(file));
        expect(Reflect.get(opened.settings, 'biomeTextures') === true).toBe(
          enabled === true,
        );
        const saved = JSON.parse(serializeProject(opened));
        expect(Object.hasOwn(saved.settings, 'biomeTextures')).toBe(
          enabled === true,
        );
        expect(saved.version).toBe(3);
        if (enabled !== true)
          expect(serializeProject(opened)).toBe(serializeProject(source));
      }
    }
  });
});
