import { createMapProject, type MapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { MAP_THEMES, setProjectTheme } from './themes';

function reopen(text: string): MapProject {
  const result = parseProjectFile(text);
  expect(result.ok, result.ok ? '' : result.error).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

describe('B2 Soft coast project contract', () => {
  it('B2 saves enabled coasts in every theme without changing ordinary or detail file versions', () => {
    for (const theme of MAP_THEMES) {
      for (const detail of [false, true]) {
        const project = createMapProject({ width: 128, height: 128 });
        setProjectTheme(project, theme);
        Object.assign(project.settings, { softCoast: true });
        if (detail) project.settings.detailOf = {
          parentTitle: 'World', x: 0, y: 0, width: 64, height: 64, scale: 2,
        };
        const text = serializeProject(project);
        const file = JSON.parse(text);
        expect(file.settings.softCoast, `${theme}, detail=${detail}`).toBe(true);
        expect(file.version).toBe(detail ? 4 : 3);
        const opened = reopen(text);
        expect(Reflect.get(opened.settings, 'softCoast')).toBe(true);
        expect(serializeProject(opened)).toBe(text);
      }
    }
  });

  it('B2 opens missing false and true Soft coast values in valid v1 through v4 files', () => {
    for (const version of [1, 2, 3, 4]) {
      for (const value of [undefined, false, true]) {
        const project = createMapProject({ width: 128, height: 128 });
        const file = JSON.parse(serializeProject(project));
        file.version = version;
        if (version < 3) delete file.regions;
        if (value !== undefined) file.settings.softCoast = value;
        const opened = reopen(JSON.stringify(file));
        const saved = JSON.parse(serializeProject(opened));
        expect(Object.hasOwn(opened.settings, 'softCoast')).toBe(value === true);
        expect(Object.hasOwn(saved.settings, 'softCoast')).toBe(value === true);
        if (value === true) expect(saved.settings.softCoast).toBe(true);
        else expect(serializeProject(opened)).toBe(serializeProject(project));
        expect(saved.version).toBe(3);
      }
    }
  });
});
