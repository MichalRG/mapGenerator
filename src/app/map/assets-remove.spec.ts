import { removeProjectAsset, type MapAsset } from './assets';
import { createMapProject, type MapProject } from './map-project';
import { serializeProject } from './project-file';

/** A1 T14 (AC34, AC38): the pure removal of one icon from a project, without any usage check. */

const asset = (id: string): MapAsset => ({ id, name: `Name ${id}`, data: `data:image/png;base64,${btoa(id)}` });
const slotOf = (p: MapProject): MapAsset[] | undefined => (p as unknown as { assets?: MapAsset[] }).assets;

function projectWith(ids: string[]): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  if (ids.length > 0) (project as unknown as { assets: MapAsset[] }).assets = ids.map(asset);
  return project;
}

describe('removeProjectAsset', () => {
  it('removes exactly the named icon and keeps the order of the others', () => {
    const project = projectWith(['icon-1', 'icon-2', 'icon-3']);
    expect(removeProjectAsset(project, 'icon-2')).toBe(true);
    expect(slotOf(project)).toEqual([asset('icon-1'), asset('icon-3')]);
    expect(removeProjectAsset(project, 'icon-1')).toBe(true);
    expect(slotOf(project)).toEqual([asset('icon-3')]);
  });

  it('removes the assets key with the last icon, so the saved file has no assets slot', () => {
    const project = projectWith(['icon-1']);
    expect(serializeProject(project).includes('"assets"')).toBe(true);
    expect(removeProjectAsset(project, 'icon-1')).toBe(true);
    expect('assets' in project).toBe(false);
    expect(serializeProject(project).includes('"assets"')).toBe(false);
  });

  it('removes nothing for ids that are not icons of the project, and changes nothing', () => {
    const project = projectWith(['icon-1', 'icon-2']);
    for (const id of ['icon-9', '', '__proto__', 'toString', 'constructor', 'hasOwnProperty', '0', 1, null, undefined, {}, ['icon-1']]) {
      expect(removeProjectAsset(project, id), String(id)).toBe(false);
    }
    expect(slotOf(project)).toEqual([asset('icon-1'), asset('icon-2')]);
  });

  it('returns false and creates no slot for a project without icons', () => {
    const project = projectWith([]);
    expect(removeProjectAsset(project, 'icon-1')).toBe(false);
    expect(removeProjectAsset(project, '__proto__')).toBe(false);
    expect('assets' in project).toBe(false);
  });

  it('leaves symbols, paths, labels, rasters and settings alone', () => {
    const project = projectWith(['icon-1', 'icon-2']);
    project.terrain[3] = 2;
    project.symbols.push({ kind: 'castle', x: 5, y: 5, scale: 1 });
    project.settings.name = 'Keep me';
    const terrain = project.terrain.slice();
    removeProjectAsset(project, 'icon-1');
    expect(project.symbols).toEqual([{ kind: 'castle', x: 5, y: 5, scale: 1 }]);
    expect(project.settings.name).toBe('Keep me');
    expect(Array.from(project.terrain)).toEqual(Array.from(terrain));
    expect(project.paths).toEqual([]);
    expect(project.labels).toEqual([]);
  });
});
