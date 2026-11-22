import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MAX_ICON_FILE_BYTES, MAX_ICON_DATA_TOTAL, SVG_DATA_URL_PREFIX } from '../../map/assets';
import { encodeBase64 } from '../../map/base64';
import { createMapProject, type MapProject } from '../../map/map-project';
import { MAX_NOTE_DESCRIPTION_LENGTH } from '../../map/place-notes';
import { MAX_PROJECT_FILE_BYTES, serializeProject } from '../../map/project-file';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { MapEditor } from '../map-editor/map-editor';
import { Toolbar } from './toolbar';

const saveDiagnosticPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=';

function mixedSaveProject(): MapProject {
  const project = createMapProject({ width: 64, height: 64 });
  const svgPrefix = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><!--';
  const svgSuffix = '--></svg>';
  const overhead = new TextEncoder().encode(svgPrefix + svgSuffix).length;
  const svg = svgPrefix + 'a'.repeat(MAX_ICON_FILE_BYTES - overhead) + svgSuffix;
  const data = SVG_DATA_URL_PREFIX + encodeBase64(new TextEncoder().encode(svg));
  const count = Math.floor(MAX_ICON_DATA_TOTAL / data.length);
  project.assets = Array.from({ length: count }, (_unused, index) => ({
    id: `icon-${index + 1}`, name: `Unused icon ${index + 1}`, data,
  }));
  project.textures = { land: { name: 'Tiny paper', data: saveDiagnosticPng } };
  const description = '\u0001\u754c'.repeat(Math.floor(MAX_NOTE_DESCRIPTION_LENGTH / 2));
  const symbol = { kind: 'castle' as const, x: 20, y: 20, scale: 1, name: 'Keep', description };
  project.symbols.push({ ...symbol });
  const first = new Blob([serializeProject(project)]).size;
  project.symbols.push({ ...symbol });
  const increment = new Blob([serializeProject(project)]).size - first;
  const symbols = 1 + Math.ceil((MAX_PROJECT_FILE_BYTES + increment - first) / increment);
  project.symbols = Array.from({ length: symbols }, () => ({ ...symbol }));
  return project;
}

describe('CL1 oversized Save menu alert', () => {
  let fixture: ComponentFixture<MapEditor>;

  afterEach(() => {
    fixture?.destroy();
    vi.restoreAllMocks();
  });

  it('CL1 reports measured oversized Save bytes and ranks escaped notes above icons while excluding tiny textures', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    const store = fixture.debugElement.injector.get(EditorStore);
    const project = mixedSaveProject();
    store.loadProject(project);
    store.selectTool('land');
    store.beginStroke({ x: 4, y: 4 });
    store.endStroke();
    store.undo();
    const before = serializeProject(project), size = new Blob([before]).size;
    expect(size).toBeGreaterThan(MAX_PROJECT_FILE_BYTES);
    const withoutNotes: MapProject = {
      ...project, symbols: project.symbols.map(({ name: _name, description: _description, ...symbol }) => symbol),
    };
    const withoutIcons = { ...project, assets: undefined };
    const withoutTextures = { ...project, textures: undefined };
    const notesBytes = size - new Blob([serializeProject(withoutNotes)]).size;
    const iconsBytes = size - new Blob([serializeProject(withoutIcons)]).size;
    const texturesBytes = size - new Blob([serializeProject(withoutTextures)]).size;
    const noteCharacters = project.symbols.reduce((sum, item) => sum + (item.description?.length ?? 0) + (item.name?.length ?? 0), 0);
    expect(noteCharacters).toBeLessThan(iconsBytes);
    expect(notesBytes).toBeGreaterThan(iconsBytes);
    expect(iconsBytes).toBeGreaterThanOrEqual(size * 0.02);
    expect(texturesBytes).toBeLessThan(size * 0.02);
    expect(project.symbols.every((item) => item.kind !== 'custom')).toBe(true);
    const view = { ...store.view() }, undo = store.canUndo(), redo = store.canRedo();
    const toolbarElement = fixture.debugElement.query(By.directive(Toolbar));
    const download = vi.spyOn(toolbarElement.injector.get(FileDownload), 'download').mockImplementation(() => undefined);
    (toolbarElement.componentInstance as Toolbar).save();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const menu = root.querySelector<HTMLElement>('nav[aria-label="Menu bar"]');
    if (!menu) throw new Error('CL1 menu bar missing');
    expect(menu.textContent).toContain('Save');
    const alert = menu.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    const message = alert!.textContent ?? '';
    expect(message).toContain(`Could not save file: the project is ${(size / (1024 * 1024)).toFixed(1)} MiB`);
    expect(message).toContain(`above the ${(MAX_PROJECT_FILE_BYTES / (1024 * 1024)).toFixed(1)} MiB limit`);
    expect(message.indexOf('notes')).toBeGreaterThanOrEqual(0);
    expect(message.indexOf('imported icons')).toBeGreaterThan(message.indexOf('notes'));
    expect(message).not.toContain('imported textures');
    expect(download).not.toHaveBeenCalled();
    expect(store.project).toBe(project);
    expect(serializeProject(project)).toBe(before);
    expect(store.view()).toEqual(view);
    expect(store.canUndo()).toBe(undo);
    expect(store.canRedo()).toBe(redo);
  }, 60000);
});
