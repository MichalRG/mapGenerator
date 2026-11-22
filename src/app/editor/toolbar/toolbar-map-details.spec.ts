import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { EditorStore, type MapDetailsChoice, type LabelEditing } from '../editor-store';
import { FileDownload } from '../file-download';
import { MapEditor } from '../map-editor/map-editor';
import { Toolbar } from './toolbar';
import { itemNotes, MAX_NOTE_DESCRIPTION_LENGTH } from '../../map/place-notes';
import {
  MAX_PROJECT_FILE_BYTES,
  parseProjectFile,
  serializeProject,
} from '../../map/project-file';
import { createMapProject, type MapProject } from '../../map/map-project';
import type { ToolId } from '../tools';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function button(root: HTMLElement, name: string): HTMLButtonElement {
  const found = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
    .find((el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name);
  if (!found) throw new Error(`M1 button ${name} missing`);
  return found;
}

function noteField(root: HTMLElement, name: string): HTMLInputElement | HTMLTextAreaElement | null {
  const label = Array.from(root.querySelectorAll<HTMLLabelElement>('label'))
    .find((el) => el.textContent?.trim() === name);
  const el = label?.control ?? root.querySelector(`[aria-label="${name}"]`);
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
}

async function waitFor(fixture: ComponentFixture<unknown>, predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 40; i++) {
    await settle(fixture);
    if (predicate()) return;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error('M1 deferred UI did not render');
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('M1 could not read saved project'));
    reader.readAsText(blob);
  });
}

function metadataProjectAtBytes(target: number): MapProject {
  const project = createMapProject({ width: 64, height: 64 });
  project.settings = { ...project.settings, ...{ description: 'Map lore' } };
  const emptyBytes = new Blob([serializeProject(project)]).size;
  const symbol = {
    kind: 'castle' as const, x: 20, y: 20, scale: 1,
    name: 'Keep', description: 'd'.repeat(MAX_NOTE_DESCRIPTION_LENGTH),
  };
  project.symbols.push({ ...symbol });
  const firstText = serializeProject(project);
  const firstFile = JSON.parse(firstText) as { symbols: { description?: string }[] };
  expect(firstFile.symbols[0].description).toBe(symbol.description);
  const firstBytes = new Blob([firstText]).size;
  project.symbols.push({ ...symbol });
  const nextBytes = new Blob([serializeProject(project)]).size - firstBytes;
  const count = 1 + Math.ceil((target - firstBytes) / nextBytes);
  project.symbols = Array.from({ length: count }, () => ({ ...symbol }));
  let excess = new Blob([serializeProject(project)]).size - target;
  for (let index = count - 1; excess > 0 && index >= 0; index--) {
    const removed = Math.min(excess, symbol.description.length - 1);
    project.symbols[index] = { ...symbol, ...{ description: symbol.description.slice(removed) } };
    excess -= removed;
  }
  expect(target).toBeGreaterThan(emptyBytes);
  expect(excess).toBe(0);
  expect(new Blob([serializeProject(project)]).size).toBe(target);
  return project;
}

describe('M1 toolbar and Properties activation', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let root: HTMLElement;
  let toolbar: Toolbar;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    root = fixture.nativeElement as HTMLElement;
    toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
  });

  afterEach(() => vi.restoreAllMocks());

  async function expectOversizedSaveRefused(project: MapProject): Promise<void> {
    store.loadProject(project);
    store.selectTool('land');
    store.beginStroke({ x: 4, y: 4 });
    store.endStroke();
    store.undo();
    expect(store.canRedo()).toBe(true);
    const before = serializeProject(store.project);
    const beforeView = { ...store.view() };
    const beforeUndo = store.canUndo();
    const beforeRedo = store.canRedo();
    expect(new Blob([before]).size).toBeGreaterThan(MAX_PROJECT_FILE_BYTES);
    const downloadService = fixture.debugElement.query(By.directive(Toolbar)).injector.get(FileDownload);
    const download = vi.spyOn(downloadService, 'download').mockImplementation(() => undefined);
    toolbar.save();
    await settle(fixture);
    const menu = root.querySelector<HTMLElement>('nav[aria-label="Menu bar"]');
    if (!menu) throw new Error('Menu bar missing');
    expect(button(menu, 'Save').textContent).toContain('Save');
    const alert = menu.querySelector('[role="alert"]')?.textContent;
    expect(alert).toContain('Could not save file:');
    expect(alert).toContain(`the project is ${(new Blob([before]).size / (1024 * 1024)).toFixed(1)} MiB`);
    expect(alert).toContain(`above the ${(MAX_PROJECT_FILE_BYTES / (1024 * 1024)).toFixed(1)} MiB limit`);
    expect(download).not.toHaveBeenCalled();
    expect(store.project).toBe(project);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(beforeUndo);
    expect(store.canRedo()).toBe(beforeRedo);
    expect(store.view()).toEqual(beforeView);
  }

  it('M1 saves aggregate metadata at the exact project byte limit as an openable file', async () => {
    store.loadProject(metadataProjectAtBytes(MAX_PROJECT_FILE_BYTES));
    const before = serializeProject(store.project);
    const downloadService = fixture.debugElement.query(By.directive(Toolbar)).injector.get(FileDownload);
    const download = vi.spyOn(downloadService, 'download').mockImplementation(() => undefined);
    toolbar.save();
    expect(download).toHaveBeenCalledOnce();
    const [blob] = download.mock.calls[0];
    expect(blob.size).toBe(MAX_PROJECT_FILE_BYTES);
    const saved = await readBlob(blob);
    expect(saved).toBe(before);
    const opened = parseProjectFile(saved);
    if (!opened.ok) throw new Error(opened.error);
    expect(serializeProject(opened.project)).toBe(before);
  });

  it('M1 refuses aggregate metadata one byte over the Save limit without changing the project', async () => {
    await expectOversizedSaveRefused(metadataProjectAtBytes(MAX_PROJECT_FILE_BYTES + 1));
  });

  it('M1 refuses UTF-8 metadata bytes over the Save limit even when the character count fits', async () => {
    const project = metadataProjectAtBytes(MAX_PROJECT_FILE_BYTES);
    const notes = itemNotes(project.symbols[0]);
    if (!notes.description) throw new Error('Sized metadata fixture has no description');
    project.symbols[0] = {
      ...project.symbols[0],
      ...{ description: '\u754c' + notes.description.slice(1) },
    };
    const text = serializeProject(project);
    expect(text.length).toBeLessThanOrEqual(MAX_PROJECT_FILE_BYTES);
    expect(new Blob([text]).size).toBeGreaterThan(MAX_PROJECT_FILE_BYTES);
    await expectOversizedSaveRefused(project);
  });

  it('M1 opens Map details from its accessible menu action', async () => {
    const menu = root.querySelector<HTMLElement>('nav[aria-label="Menu bar"]');
    if (!menu) throw new Error('Menu bar missing');
    const action = button(menu, 'Map details…');
    expect(action.compareDocumentPosition(button(menu, 'Undo')) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    action.click();
    await waitFor(fixture, () => root.querySelector('[role="dialog"]') !== null);
    const details = store as unknown as MapDetailsChoice;
    expect(details.mapDetailsOpen()).toBe(true);
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error('Map details dialog missing');
    expect(noteField(dialog, 'Title')?.value).toBe('Untitled map');
    expect(noteField(dialog, 'Description')).toBeInstanceOf(HTMLTextAreaElement);
    button(dialog, 'Close').click();
    await settle(fixture);
    expect(details.mapDetailsOpen()).toBe(false);
  });

  it('M1 activates note fields only for a selected symbol or label under Select tools', async () => {
    store.project.symbols.push({ kind: 'castle', x: 100, y: 100, scale: 1, ...{ name: 'Keep', description: 'Lore' } });
    store.project.labels.push({
      text: 'Visible text', x: 200, y: 200, size: 32, font: 'serif',
      bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0,
      ...{ name: 'Harbour', description: 'Label lore' },
    });
    const properties = root.querySelector<HTMLElement>('aside[aria-label="Properties"]');
    if (!properties) throw new Error('Properties panel missing');
    expect(properties.getAttribute('aria-label')).toBe('Properties');
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 100 });
    store.endSymbolDrag();
    await waitFor(fixture, () => noteField(properties, 'Name') !== null);
    expect(noteField(properties, 'Name')?.value).toBe('Keep');
    expect(noteField(properties, 'Description')?.value).toBe('Lore');
    store.selectTool('select-label');
    const labels = store as unknown as LabelEditing;
    labels.selectLabelAt({ x: 200, y: 200 });
    labels.endLabelDrag();
    await waitFor(fixture, () => noteField(properties, 'Name')?.value === 'Harbour');
    expect(noteField(properties, 'Description')?.value).toBe('Label lore');
    expect(noteField(properties, 'Name')?.closest('aside')).toBe(properties);
    for (const id of ['land', 'place-symbol', 'erase-symbol', 'draw-path', 'erase-path', 'add-label', 'erase-label', 'select-symbol', 'select-label']) {
      store.selectTool(id as unknown as ToolId);
      if (id === 'select-symbol') store.selectSymbolAt({ x: 900, y: 900 });
      if (id === 'select-label') labels.selectLabelAt({ x: 900, y: 900 });
      await settle(fixture);
      expect(properties.getAttribute('aria-label')).toBe('Properties');
      expect(noteField(properties, 'Name')).toBeNull();
      expect(noteField(properties, 'Description')).toBeNull();
    }
  });

  it('M1 saves a slugged metadata file and Open restores its values after New', async () => {
    const details = store as unknown as MapDetailsChoice;
    details.setMapTitle('Journey');
    details.setMapDescription('First\nSecond');
    store.project.symbols.push({ kind: 'castle', x: 100, y: 100, scale: 1, ...{ name: 'Keep', description: 'Lore' } });
    const downloadService = fixture.debugElement.query(By.directive(Toolbar)).injector.get(FileDownload);
    const download = vi.spyOn(downloadService, 'download').mockImplementation(() => undefined);
    toolbar.save();
    expect(download).toHaveBeenCalled();
    const [blob, filename] = download.mock.calls[0];
    expect(filename).toBe('journey.json');
    const text = await readBlob(blob);
    const result = parseProjectFile(text);
    if (!result.ok) throw new Error(result.error);
    expect(result.project.settings.name).toBe('Journey');
    expect(itemNotes(result.project.symbols[0])).toEqual({ name: 'Keep', description: 'Lore' });
    store.newProject();
    const file = new Blob([text]);
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
    await toolbar.openFile(file);
    await settle(fixture);
    expect(details.mapTitle()).toBe('Journey');
    expect(details.mapDescription()).toBe('First\nSecond');
    expect(itemNotes(store.project.symbols[0])).toEqual({ name: 'Keep', description: 'Lore' });
  });

  it('M1 reports malformed metadata through Open without replacing the edited project', async () => {
    const details = store as unknown as MapDetailsChoice;
    details.setMapTitle('Current realm');
    const before = serializeProject(store.project);
    const fileObject = JSON.parse(before) as { version: number; settings: Record<string, unknown> };
    fileObject.settings['description'] = 12;
    const text = JSON.stringify(fileObject);
    const file = new Blob([text]);
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
    await toolbar.openFile(file);
    await settle(fixture);
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('settings.description must be ');
    expect(serializeProject(store.project)).toBe(before);
    expect(details.mapTitle()).toBe('Current realm');
    expect(store.canUndo()).toBe(true);
  });
});
